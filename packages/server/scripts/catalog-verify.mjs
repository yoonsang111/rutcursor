// 고른 후보만 실제 페이지에서 확인하고 제휴 링크를 붙인다.
//
//   node scripts/catalog-verify.mjs batch.json > verified.json
//
// 하는 일:
//   1) 상세 페이지에서 지금 가격·통화·판매 가능 여부를 다시 읽는다 (쌓아 둔 값을 믿지 않는다)
//   2) 제휴 링크를 만든다 — 규칙이 있는 판매처만 (klook ?aid= / kkday ?cid= / 마이리얼트립 mylink)
//   3) 그 링크를 따라가 '같은 상품 페이지'에 닿는지 확인한다 (resolvedUrl)
//
// 와그·트립닷컴은 공식 제휴 대시보드에서만 링크가 나온다. 여기서는 만들지 않고
// needs_dashboard 로 표시해 돌려준다 — 코덱스가 그 단계만 이어서 하면 된다.
//
// 끝내는 값: 0 = 전부 확인됨, 1 = 한 건이라도 확인 못 함 (코덱스가 무엇을 이어갈지 판단)
import fs from 'node:fs';
import { getPartnerIntegration } from '../src/integrations/index.js';
import { collectPartnerProducts } from './collect-partner-products.mjs';
import { sameSellerProductPage } from '../src/partnerCandidate.js';
import { isPausedAutomationPartner } from '../src/partnerAutomationPolicy.js';

// 주소에 파라미터를 붙여 링크를 만들 수 있는 판매처. 나머지는 대시보드에서 발급한다.
const RULE_BASED = new Set(['klook', 'kkday', 'tripcom', 'getyourguide']);
const DASHBOARD_ONLY = new Set(['waug', 'tripcom']);   // 대표 확인(2026-12-07): 이 둘은 대시보드 발급

const file = process.argv[2];
if (!file || !fs.existsSync(file)) { console.error('배치 입력 파일이 필요합니다 (catalog-to-batch.mjs 가 만든 것).'); process.exit(1); }
const input = JSON.parse(fs.readFileSync(file, 'utf8'));
const observations = Array.isArray(input.observations) ? input.observations : [];
if (!observations.length) { console.error('observations 가 비어 있습니다.'); process.exit(1); }

// 상세를 다시 읽을 때 쓸 허용 근거. 수집 때와 같은 근거를 그대로 전달한다.
const authorizationReference = process.env.AUTHORIZATION_REFERENCE || input.authorizationReference;

const verified = [];
const pending = [];

for (const o of observations) {
  const partner = o.partner;
  if (isPausedAutomationPartner(partner)) { pending.push({ ...o, verifyStatus: 'partner_paused' }); continue; }

  // ── 1) 상세에서 지금 값을 다시 읽는다 ─────────────────────────────────────
  let live = null;
  if (authorizationReference) {
    try {
      const origin = new URL(o.originalUrl).origin;
      const [r] = await collectPartnerProducts({ partner, origin, authorizationReference, urls: [o.originalUrl] }, fetch);
      live = r;
    } catch (error) {
      live = { status: 'configuration_error', reason: error.message };
    }
  }
  if (live && live.status !== 'review_pending') {
    // 멈췄으면 더 가지 않는다. 캡차·차단이면 코덱스가 사람 손으로 이어가야 한다.
    pending.push({ ...o, verifyStatus: live.status, verifyReason: live.reason, httpStatus: live.httpStatus });
    continue;
  }
  if (live && live.sellerProductId && String(live.sellerProductId) !== String(o.externalId)) {
    pending.push({ ...o, verifyStatus: 'product_id_mismatch', observed: live.sellerProductId });
    continue;
  }

  // ── 2) 제휴 링크 ──────────────────────────────────────────────────────────
  if (DASHBOARD_ONLY.has(partner)) {
    pending.push({
      ...o,
      verifyStatus: 'needs_dashboard',
      note: `${partner} 는 공식 제휴 대시보드에서 링크를 발급해야 합니다. 발급한 주소를 affiliateUrl 로, affiliateIssuer 를 "dashboard" 로 채워 주세요.`,
      ...(live?.price ? { livePrice: live.price, livePriceCurrency: live.currency, livePriceCheckedAt: live.checkedAt } : {}),
    });
    continue;
  }
  if (!RULE_BASED.has(partner) && partner !== 'myrealtrip' && partner !== 'yanolja') {
    pending.push({ ...o, verifyStatus: 'no_link_rule' });
    continue;
  }

  let affiliateUrl = null;
  if (partner === 'yanolja') {
    affiliateUrl = o.originalUrl;   // 야놀자는 원본 주소를 그대로 쓴다
  } else {
    try {
      affiliateUrl = await getPartnerIntegration(partner === 'tripcom' ? 'tripcom' : partner).createTrackedLink(o.originalUrl);
    } catch (error) {
      pending.push({ ...o, verifyStatus: 'link_creation_failed', verifyReason: error.message });
      continue;
    }
  }
  if (!affiliateUrl || affiliateUrl === o.originalUrl) {
    pending.push({ ...o, verifyStatus: 'affiliate_link_same_as_original' });
    continue;
  }

  // ── 3) 링크를 따라가 같은 상품에 닿는지 ───────────────────────────────────
  let resolvedUrl = null;
  let reach = 'not_checked';
  try {
    const res = await fetch(affiliateUrl, { redirect: 'follow', signal: AbortSignal.timeout(15000) });
    resolvedUrl = res.url || null;
    reach = res.ok ? 'ok' : `http_${res.status}`;
    await res.body?.cancel();
  } catch (error) {
    reach = 'request_failed';
  }
  const same = resolvedUrl ? sameSellerProductPage(new URL(o.originalUrl), new URL(resolvedUrl)) : false;
  if (!same) {
    pending.push({ ...o, verifyStatus: 'affiliate_destination_unverified', affiliateUrl, resolvedUrl, reach });
    continue;
  }

  verified.push({
    ...o,
    affiliateUrl,
    resolvedUrl,
    // 상세에서 다시 읽은 값이 있으면 그것을 쓴다 (쌓아 둔 값보다 최신이다)
    ...(live?.price ? {
      price: live.price, priceCurrency: live.currency,
      priceCheckedAt: live.checkedAt, priceConditions: o.priceConditions || '판매처 표시 가격',
    } : {}),
    ...(live?.statedAvailability ? { statedAvailability: live.statedAvailability } : {}),
  });
}

console.log(JSON.stringify({ observations: verified }, null, 1));
if (pending.length) {
  console.error('\n이어서 확인해야 하는 것:');
  for (const p of pending) console.error(`  - [${p.partner}] ${String(p.name).slice(0, 40)} — ${p.verifyStatus}${p.verifyReason ? ` (${p.verifyReason})` : ''}`);
  console.error(`\n전체: 확인됨 ${verified.length}건 · 대기 ${pending.length}건`);
  fs.writeFileSync(file.replace(/\.json$/, '') + '.pending.json', JSON.stringify({ pending }, null, 1), 'utf8');
  console.error(`대기 목록: ${file.replace(/\.json$/, '')}.pending.json`);
}
process.exitCode = pending.length ? 1 : 0;
