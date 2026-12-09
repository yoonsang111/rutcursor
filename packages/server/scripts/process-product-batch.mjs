import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { comparePartnerCandidate, sameSellerProductPage } from '../src/partnerCandidate.js';
import { isPausedAutomationPartner } from '../src/partnerAutomationPolicy.js';
import { observeRegisteredPrices } from './collect-partner-products.mjs';

const partners = {
  myrealtrip: '마이리얼트립', klook: 'KLOOK', kkday: 'KKday',
  tripcom: '트립닷컴', waug: '와그', yanolja: '야놀자',
};
const domains = {
  myrealtrip: 'myrealtrip.com', klook: 'klook.com', kkday: 'kkday.com',
  tripcom: 'trip.com', waug: 'waug.com', yanolja: 'yanolja.com',
};
const text = (value) => typeof value === 'string' ? value.trim() : '';
const normalize = (value) => text(value).normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();
const hash = (value) => createHash('sha256').update(value).digest('hex');
const isHttps = (value, host) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      (!host || url.hostname === host || url.hostname.endsWith('.' + host));
  } catch {
    return false;
  }
};

function draftLink(observation) {
  const { partner, originalUrl, affiliateUrl, resolvedUrl } = observation;
  if (partner === 'yanolja') return originalUrl;
  if (['waug', 'tripcom'].includes(partner) && observation.affiliateIssuer !== 'dashboard') {
    throw new Error('official_dashboard_link_required');
  }
  const domain = partner === 'myrealtrip' && isHttps(affiliateUrl, 'myrealt.rip')
    ? 'myrealt.rip' : domains[partner];
  if (!isHttps(affiliateUrl, domain) || affiliateUrl === originalUrl) throw new Error('affiliate_link_missing');
  const original = new URL(originalUrl);
  const resolved = isHttps(resolvedUrl, domains[partner]) ? new URL(resolvedUrl) : null;
  // 날짜·옵션 조건을 비교 대상에서 제외하지 않는다. 경로 일치는 링크 목적지 확인일 뿐이다.
  if (!sameSellerProductPage(original, resolved)) {
    throw new Error('affiliate_destination_unverified');
  }
  return affiliateUrl;
}

function prepare(observation) {
  const { partner, originalUrl, externalId, name, country, region, category } = observation;
  if (!Object.hasOwn(partners, partner) || !isHttps(originalUrl, domains[partner]) ||
      !text(externalId) || text(externalId).length > 120 ||
      ![name, country, region, category].every((value) => text(value) && text(value).length <= 250)) {
    throw new Error('incomplete_product_evidence');
  }
  const link = {
    partner: partners[partner], url: draftLink(observation), externalId: text(externalId),
    source: partner === 'myrealtrip' && observation.source === 'api' ? 'api' : 'manual',
  };
  const checkedAt = Date.parse(observation.priceCheckedAt);
  if (typeof observation.price === 'number' && Number.isFinite(observation.price) && observation.price > 0 &&
      observation.price <= 10000000000 && /^[A-Z]{3}$/.test(text(observation.priceCurrency)) &&
      Number.isFinite(checkedAt) && checkedAt <= Date.now() &&
      text(observation.priceConditions) && text(observation.priceConditions).length <= 200) {
    Object.assign(link, {
      price: observation.price,
      priceCurrency: observation.priceCurrency,
      priceCheckedAt: new Date(checkedAt).toISOString(),
      priceConditions: text(observation.priceConditions),
      ...(text(observation.priceDisplay) && text(observation.priceDisplay).length <= 100
        ? { priceDisplay: text(observation.priceDisplay) } : {}),
    });
  }
  const images = partner !== 'yanolja' && observation.imageUseApproved === true && Array.isArray(observation.images)
    ? observation.images.filter((value) => isHttps(value)).slice(0, 5) : [];
  return { link, images };
}

export async function processProductBatch(config, { request, fetchPage = fetch, apply = false, applyPrices = false }) {
  const { observations = [], priceSources = [], priceProductIds = [], verifiedPrices = [] } = config;
  if (!Array.isArray(observations) || observations.length > 10 ||
      !Array.isArray(verifiedPrices) || verifiedPrices.length > 10 ||
      !Array.isArray(priceSources) || !Array.isArray(priceProductIds) || priceProductIds.length > 10) {
    throw new Error('상품 후보와 가격 확인 대상은 한 번에 10건까지 지정합니다');
  }
  if (priceSources.length && !priceProductIds.length) throw new Error('가격을 확인할 등록 상품 ID를 지정해야 합니다');

  const existing = (await request('GET', '/products')).body;
  if (!Array.isArray(existing)) throw new Error('상품 목록 응답이 배열이 아닙니다');
  const byId = new Map(existing.map((item) => [String(item.id), item]));
  const existingNames = new Set(existing.map((item) => normalize(item.name)));
  const existingLinks = new Set(existing.flatMap((item) => (item.partnerLinks || [])
    .filter((link) => link.externalId).map((link) => normalize(link.partner) + ':' + link.externalId)));
  const actions = [];
  const exceptions = [];
  const seoulDay = (time) => Math.floor((time + 9 * 3600000) / 86400000);
  const today = seoulDay(Date.now());
  const savedToday = existing.filter((item) =>
    seoulDay(Date.parse(item.discovery?.batchRegisteredAt)) === today,
  ).length;
  let drafts = 0;
  for (const [index, observation] of observations.entries()) {
    if (isPausedAutomationPartner(observation?.partner)) {
      actions.push({ index, status: 'partner_paused' });
      continue;
    }
    try {
      const { link, images } = prepare(observation);
      const marker = normalize(link.partner) + ':' + link.externalId;
      if (existingLinks.has(marker)) {
        actions.push({ index, status: 'already_registered' });
        continue;
      }

      if (observation.existingProductId) {
        const target = byId.get(String(observation.existingProductId));
        if (!target) throw new Error('existing_product_not_found');
        if ((target.partnerLinks || []).some((entry) => normalize(entry.partner) === normalize(link.partner))) {
          throw new Error('seller_already_linked');
        }
        const comparison = comparePartnerCandidate(observation.reference, observation.offer);
        if (comparison.decision === 'mismatch') {
          exceptions.push({ index, reason: 'offer_scope_mismatch', fields: comparison.conflicts });
          continue;
        }
        const candidate = {
          partner: link.partner, externalId: link.externalId, url: link.url,
          evidenceUrl: observation.originalUrl, reference: observation.reference, offer: observation.offer,
          offerEvidence: {
            ...(link.price !== undefined ? {
              price: link.price, currency: link.priceCurrency, checkedAt: link.priceCheckedAt,
              conditions: link.priceConditions,
              // 판매처 화면에 적힌 문구('45,000원부터')를 승인 화면에서 봐야 한다.
              // 여기서 안 보내면 대표님은 '부터' 를 모른 채 승인한다. (코덱스 7차 지적)
              display: link.priceDisplay,
            } : {}),
            // 목적지는 확인됐다. 다만 '누가' 확인했는지를 남긴다 — 사람이 브라우저로
            // 보고 적어 준 것과 코드가 직접 받아 본 것은 믿음의 무게가 다르다.
            // (클로드 — 코덱스 3차 검수 2026-12-09)
            destinationVerified: true,
            verifiedBy: observation.linkCheckedVia === 'browser' ? 'human' : observation.linkCheckedVia === 'ok' ? 'machine' : 'unknown',
            resolvedUrl: observation.resolvedUrl || observation.originalUrl,
            ...(text(observation.evidence) ? { evidence: text(observation.evidence).slice(0, 40) } : {}),
            ...(text(observation.detailCheckedVia) ? { detailCheckedVia: text(observation.detailCheckedVia).slice(0, 40) } : {}),
            ...(text(observation.linkCheckedVia) ? { linkCheckedVia: text(observation.linkCheckedVia).slice(0, 40) } : {}),
            ...(text(observation.observedVia) ? { observedVia: text(observation.observedVia).slice(0, 40) } : {}),
          ...(text(observation.detailCheckedAt) ? { detailCheckedAt: text(observation.detailCheckedAt) } : {}),
            ...(text(observation.linkCheckedAt) ? { linkCheckedAt: text(observation.linkCheckedAt) } : {}),
          },
        };
        if (apply) await request('POST', '/products/' + encodeURIComponent(target.id) + '/partner-candidates', candidate, true);
        actions.push({ index, status: apply ? 'candidate_pending' : 'would_stage_candidate', productId: target.id });
        if (comparison.missing.length) exceptions.push({ index, reason: 'offer_scope_missing', fields: comparison.missing });
        continue;
      }

      if (existingNames.has(normalize(observation.name))) {
        exceptions.push({ index, reason: 'name_already_registered_check_existing' });
        continue;
      }
      if (drafts + savedToday >= 5) {
        exceptions.push({ index, reason: 'draft_batch_limit' });
        continue;
      }
      const body = {
        clientRequestId: observation.partner === 'myrealtrip'
          ? 'discover-mrt-' + hash(link.externalId)
          : 'partner-draft-' + hash(marker),
        publishStatus: 'draft',
        name: text(observation.name),
        description: text(observation.description) || [observation.country, observation.region, observation.name].map(text).join(' · '),
        categories: [text(observation.category)],
        locations: [text(observation.country), text(observation.region)],
        tags: ['partner-discovery'],
        images,
        partnerLinks: [link],
        discovery: {
          provider: observation.partner,
          batchRegisteredAt: new Date().toISOString(),
          originalUrl: observation.originalUrl,
          affiliate: observation.partner === 'yanolja' ? 'direct' : 'destination_checked_attribution_unverified',
          option: 'review_pending',
          // 어디서 본 값이고 어떻게 확인했는지. 관리자가 초안만 보고도 알 수 있어야 한다.
          // (클로드 추가 — 코덱스 2차 검수 2026-12-09)
          ...(text(observation.observedVia) ? { observedVia: text(observation.observedVia).slice(0, 40) } : {}),
          ...(text(observation.detailCheckedAt) ? { detailCheckedAt: text(observation.detailCheckedAt) } : {}),
          ...(text(observation.linkCheckedAt) ? { linkCheckedAt: text(observation.linkCheckedAt) } : {}),
          ...(text(observation.detailCheckedVia) ? { detailCheckedVia: text(observation.detailCheckedVia).slice(0, 40) } : {}),
          ...(text(observation.linkCheckedVia) ? { linkCheckedVia: text(observation.linkCheckedVia).slice(0, 40) } : {}),
          // machine_checked = 코드가 직접 받아 확인 / human_reported = 사람이 화면을 보고 적어 준 주장
          ...(text(observation.evidence) ? { evidence: text(observation.evidence).slice(0, 40) } : {}),
          // 사진을 실었다면 그 권리를 누가 확인했는지 남긴다
          ...(images.length ? { imageUseApprovedBy: text(observation.imageUseApprovedBy) || 'unrecorded' } : {}),
        },
      };
      const response = apply ? await request('POST', '/products', body) : null;
      actions.push({ index, status: response ? response.status === 201 ? 'draft_created' : 'already_registered' : 'would_create_draft',
        ...(response ? { productId: response.body.id } : {}) });
      if (link.price === undefined) exceptions.push({ index, reason: 'price_evidence_missing' });
      if (!images.length) exceptions.push({ index, reason: 'approved_image_missing' });
      drafts += 1;
      existingLinks.add(marker);
      existingNames.add(normalize(observation.name));
    } catch (error) {
      exceptions.push({ index, reason: error.message });
    }
  }

  const selected = priceProductIds.map((id) => byId.get(String(id))).filter(Boolean);
  for (const id of priceProductIds) {
    if (!byId.has(String(id))) exceptions.push({ productId: id, reason: 'existing_product_not_found' });
  }
  let prices = [];
  if (priceSources.length) {
    try {
      prices = await observeRegisteredPrices({ registeredProducts: selected, sources: priceSources }, fetchPage);
    } catch {
      exceptions.push({ reason: 'price_observation_configuration_error' });
    }
  }
  for (const price of prices) {
    if (price.status === 'partner_paused') continue;
    exceptions.push({ productId: price.productId, partner: price.partner, reason: price.status });
  }
  for (const evidence of verifiedPrices) {
    if (isPausedAutomationPartner(evidence?.partner)) {
      actions.push({ productId: evidence.productId, status: 'partner_paused' });
      continue;
    }
    const productId = String(evidence?.productId ?? '');
    try {
      const product = byId.get(productId);
      const partner = partners[evidence?.partner];
      const links = (product?.partnerLinks || []).filter((link) =>
        normalize(link.partner) === normalize(partner) && link.url === evidence.url);
      const [link] = links;
      if (!partner || links.length !== 1 || link.source === 'api' || !isHttps(evidence.evidenceUrl, domains[evidence.partner])) {
        throw new Error('registered_manual_link_unverified');
      }
      const currentUrl = new URL(link.url);
      const observedUrl = new URL(evidence.evidenceUrl);
      if (!sameSellerProductPage(currentUrl, observedUrl)) {
        throw new Error('price_product_url_unverified');
      }
      const comparison = comparePartnerCandidate(evidence.reference, evidence.offer);
      const checkedAt = Date.parse(evidence.checkedAt);
      if (comparison.decision !== 'matches_supplied_facts' ||
          typeof link.price !== 'number' || link.price !== evidence.previousPrice ||
          !link.priceCheckedAt || link.priceCheckedAt !== evidence.previousCheckedAt ||
          !link.priceConditions || link.priceConditions !== evidence.priceConditions ||
          link.priceCurrency !== evidence.currency || typeof evidence.price !== 'number' ||
          !Number.isFinite(evidence.price) || evidence.price <= 0 || evidence.price > 10000000000 ||
          !Number.isFinite(checkedAt) || checkedAt <= Date.parse(link.priceCheckedAt) || checkedAt > Date.now()) {
        throw new Error('price_evidence_mismatch_or_stale');
      }
      if (evidence.price < link.price / 2 || evidence.price > link.price * 2) {
        throw new Error('price_change_requires_review');
      }
      if (applyPrices) {
        const { body } = await request('PUT', '/products/' + encodeURIComponent(productId) + '/partner-prices', {
          baseRev: Number(product.rev) || 0,
          updates: [{
            partner, url: link.url, price: evidence.price,
            priceCurrency: evidence.currency, priceConditions: evidence.priceConditions,
            priceCheckedAt: new Date(checkedAt).toISOString(),
          }],
        }, true);
        byId.set(productId, body);
      }
      actions.push({ productId, partner, status: applyPrices ? 'price_updated' : 'would_update_price' });
    } catch (error) {
      exceptions.push({ productId, reason: error.message });
    }
  }
  return { mode: apply || applyPrices ? 'apply' : 'preview', actions, prices, exceptions };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const browserInput = process.argv[2] === '--browser-stdin';
    let config;
    if (browserInput) {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of process.stdin) {
        bytes += chunk.length;
        if (bytes > 256 * 1024) throw new Error('브라우저 상품 자료가 너무 큽니다');
        chunks.push(chunk);
      }
      const observations = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!Array.isArray(observations)) throw new Error('브라우저 상품 자료는 JSON 배열이어야 합니다');
      config = { observations };
    } else {
      config = JSON.parse(await readFile(process.argv[2], 'utf8'));
    }
    const base = new URL(process.env.API_BASE_URL);
    if (!((!browserInput && base.origin === 'https://api.tourstream.kr' && process.env.ALLOW_PRODUCTION_BATCH === '1') ||
          (base.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(base.hostname))) ||
        !['/api', '/api/'].includes(base.pathname) || base.username || base.password || base.search || base.hash) {
      throw new Error('API_BASE_URL은 로컬 API 또는 명시적으로 승인된 TOURSTREAM API여야 합니다');
    }
    const officeKey = text(process.env.OFFICE_API_KEY);
    const adminKey = text(process.env.ADMIN_API_KEY);
    if (!officeKey) throw new Error('초안 전용 OFFICE_API_KEY가 필요합니다');
    const request = async (method, path, body, admin = false) => {
      if (admin && !adminKey) throw new Error('admin_write_key_missing');
      const response = await fetch(base.href.replace(/\/$/, '') + path, {
        method, redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { 'X-Admin-Key': admin ? adminKey : officeKey, 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body),
      });
      if (!response.ok) throw new Error('tourstream_http_' + response.status);
      return { status: response.status, body: await response.json() };
    };
    const report = await processProductBatch(config, {
      request, apply: process.env.APPLY_PRODUCT_BATCH === '1',
      applyPrices: !browserInput && process.env.APPLY_VERIFIED_PRICES === '1',
    });
    console.log(JSON.stringify(report, null, 2));
    if (report.exceptions.some(({ reason }) => /^tourstream_http_|^admin_write_key_missing$|^stopped$|^price_observation_configuration_error$/.test(reason))) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
