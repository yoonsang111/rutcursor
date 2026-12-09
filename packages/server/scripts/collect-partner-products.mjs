import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { isPausedAutomationPartner } from '../src/partnerAutomationPolicy.js';
import { sameSellerProductPage } from '../src/partnerCandidate.js';

const PARTNER_DOMAINS = {
  klook: 'klook.com',
  kkday: 'kkday.com',
  tripcom: 'trip.com',
  getyourguide: 'getyourguide.com',
  waug: 'waug.com',
  coupang: 'coupang.com',
  yanolja: 'yanolja.com',
};
const MAX_BYTES = 2 * 1024 * 1024;

function httpsUrl(value, base) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value, base);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url : null;
  } catch {
    return null;
  }
}

const isType = (value, type) => [value?.['@type']].flat().some(
  (name) => name === type || name === 'https://schema.org/' + type || name === 'http://schema.org/' + type,
);

function schemaNodes(value) {
  if (Array.isArray(value)) return value.flatMap(schemaNodes);
  if (!value || typeof value !== 'object') return [];
  return [value, ...schemaNodes(value['@graph'])];
}

function readSchema(html) {
  const nodes = [];
  for (const [, attrs, json] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (!/\stype\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json(?=\s|$))/i.test(attrs)) continue;
    try {
      nodes.push(...schemaNodes(JSON.parse(json)));
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  return nodes;
}

function parseProduct(html, url) {
  const products = readSchema(html).filter((node) => isType(node, 'Product'));
  const samePage = (value) => sameSellerProductPage(url, httpsUrl(value, url));
  const matching = products.filter((product) => samePage(product.url));
  const candidates = matching.length ? matching : products.filter(
    (product) => products.length === 1 && product.url === undefined,
  );
  if (candidates.length !== 1 || typeof candidates[0].name !== 'string' || !candidates[0].name.trim()) return null;

  const product = candidates[0];
  const offers = [product.offers].flat().filter(Boolean);
  const [offer] = offers;
  // 여러 권종이나 가격 범위를 단일 가격으로 바꾸지 않는다.
  const rawPrice = offer?.price;
  const price = typeof rawPrice === 'number' ||
    (typeof rawPrice === 'string' && /^\d+(\.\d+)?$/.test(rawPrice.trim()))
    ? Number(rawPrice) : NaN;
  const priceFields = offers.length === 1 && isType(offer, 'Offer') &&
    (!offer.url || samePage(offer.url)) && Number.isFinite(price) && price > 0 &&
    typeof offer.priceCurrency === 'string' && /^[A-Z]{3}$/.test(offer.priceCurrency)
    ? { price, currency: offer.priceCurrency } : {};
  const images = [...new Set([product.image].flat().map((image) =>
    httpsUrl(typeof image === 'string' ? image : image?.contentUrl || image?.url, url)?.href,
  ).filter(Boolean))].slice(0, 5);
  const availability = offers.length === 1 && isType(offer, 'Offer') && (!offer.url || samePage(offer.url))
    ? String(offer.availability || '').replace(/^https?:\/\/schema.org\//, '')
    : '';
  const statedAvailability = ['InStock', 'LimitedAvailability', 'SoldOut', 'OutOfStock', 'Discontinued'].includes(availability)
    ? availability : undefined;
  const id = product.productID ?? product.sku;
  return {
    name: product.name.trim(),
    ...(typeof id === 'string' && id.trim() ? { sellerProductId: id.trim() } : {}),
    imageUrls: images,
    ...(statedAvailability ? { statedAvailability } : {}),
    ...priceFields,
  };
}

async function readHtml(response) {
  if (!response.body) return '';
  const decoder = new TextDecoder();
  let bytes = 0;
  let html = '';
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > MAX_BYTES) throw new Error('response_too_large');
    html += decoder.decode(chunk, { stream: true });
  }
  return html + decoder.decode();
}

function approvedOrigin({ partner, origin, authorizationReference }) {
  const allowedOrigin = httpsUrl(origin);
  const domain = typeof partner === 'string' && Object.hasOwn(PARTNER_DOMAINS, partner) && PARTNER_DOMAINS[partner];
  if (!domain || !allowedOrigin || allowedOrigin.href !== allowedOrigin.origin + '/' ||
      !(allowedOrigin.hostname === domain || allowedOrigin.hostname.endsWith('.' + domain)) ||
      typeof authorizationReference !== 'string' || !authorizationReference.trim()) {
    throw new Error('판매처, 허용된 HTTPS 출처, 이용 허용 근거가 필요합니다');
  }
  return allowedOrigin;
}

async function fetchHtml(url, fetchPage) {
  try {
    const response = await fetchPage(url.href, {
      headers: { Accept: 'text/html', 'User-Agent': 'TourStreamProductCollector/1.0' },
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok || !/^text\/html\b/i.test(response.headers.get('content-type') || '')) {
      await response.body?.cancel();
      const status = [404, 410].includes(response.status) ? 'page_missing' : 'stopped';
      return { status, httpStatus: response.status };
    }
    const html = await readHtml(response);
    if (/<title[^>]*>[^<]*(captcha|access denied|just a moment|verify you are human)/i.test(html) ||
        /<form\b[^>]*(challenge-form|captcha)/i.test(html)) {
      return { status: 'stopped', reason: 'access_challenge' };
    }
    return { html };
  } catch {
    return { status: 'stopped', reason: 'request_or_response_error' };
  }
}

export async function collectPartnerProducts(config, fetchPage = fetch) {
  const { partner, urls } = config;
  if (isPausedAutomationPartner(partner)) return [{ partner, status: 'partner_paused' }];
  const allowedOrigin = approvedOrigin(config);
  if (!Array.isArray(urls) || urls.length < 1 || urls.length > 10) {
    throw new Error('상품 주소 1~10개가 필요합니다');
  }

  const targets = urls.map((value) => httpsUrl(value));
  if (targets.some((url) => url?.origin !== allowedOrigin.origin)) throw new Error('모든 상품 주소는 승인된 출처에 속해야 합니다');

  const results = [];
  for (const url of [...new Map(targets.map((target) => {
    target.hash = '';
    return [target.href, target];
  })).values()]) {
    const result = { partner, url: url.href };
    const page = await fetchHtml(url, fetchPage);
    if (page.status) {
      results.push({ ...result, ...page });
      if (page.status === 'stopped') break;
      continue;
    }
    const product = parseProduct(page.html, url);
    // 야놀자에서는 상품 식별과 원본 주소 및 표시 가격만 보관한다.
    if (product && partner === 'yanolja') {
      delete product.imageUrls;
      delete product.statedAvailability;
    }
    results.push(product
      ? { ...result, ...product, status: 'review_pending', checkedAt: new Date().toISOString() }
      : { ...result, status: 'no_unambiguous_product' });
  }
  return results;
}

// 검색과 상세 수집은 각각 허용 근거를 확인한다. 검색 결과는 매칭 증거가 아니다.
export async function searchAndCollectPartnerProducts(config, fetchPage = fetch) {
  const { partner, keyword, search } = config;
  if (isPausedAutomationPartner(partner)) return [{ partner, status: 'partner_paused' }];
  const origin = approvedOrigin(config);
  const searchUrl = httpsUrl(search?.url);
  const prefix = search?.productPathPrefix;
  if (typeof keyword !== 'string' || !keyword.trim() || keyword.length > 200 ||
      typeof search?.authorizationReference !== 'string' || !search.authorizationReference.trim() ||
      typeof search.parameter !== 'string' || !/^[a-zA-Z0-9_.-]{1,40}$/.test(search.parameter) ||
      typeof prefix !== 'string' || !/^\/(?:[a-z0-9_-]+\/)+$/i.test(prefix) || searchUrl?.origin !== origin.origin) {
    throw new Error('검색어, 검색 허용 근거, 같은 출처의 검색 주소와 상품 경로가 필요합니다');
  }
  searchUrl.searchParams.set(search.parameter, keyword.trim());
  const page = await fetchHtml(searchUrl, fetchPage);
  if (page.status) return [{ partner, stage: 'search', ...page }];

  return collectSearchResults(config, searchUrl, page.html, fetchPage);
}

async function collectSearchResults(config, searchUrl, html, fetchPage) {
  const { partner, search } = config;
  const prefix = search.productPathPrefix;
  const nodes = readSchema(html);
  const listed = nodes.filter((node) => isType(node, 'ItemList')).flatMap((list) =>
    Array.isArray(list.itemListElement) ? list.itemListElement : [],
  );
  const urls = new Set();
  for (const entry of [...listed, ...nodes.filter((node) => isType(node, 'Product'))]) {
    const item = entry?.item ?? entry;
    const url = httpsUrl(typeof item === 'string' ? item : item?.url ?? entry?.url, searchUrl);
    if (url?.origin !== searchUrl.origin || !url.pathname.startsWith(prefix) ||
        url.pathname === prefix || url.pathname === searchUrl.pathname) continue;
    url.hash = '';
    urls.add(url.href);
    if (urls.size === 3) break;
  }
  if (!urls.size) return [{ partner, stage: 'search', status: 'no_product_urls' }];

  return collectPartnerProducts({ ...config, urls: [...urls] }, fetchPage);
}

const normalizeName = (value) => typeof value === 'string'
  ? value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
  : '';

function savedCandidates(partner, keyword, savedProducts) {
  const domain = PARTNER_DOMAINS[partner];
  const query = normalizeName(keyword);
  if (!query) return [];
  const candidates = new Map();
  for (const entry of savedProducts) {
    if (entry?.partner !== partner || normalizeName(entry.name) !== query) continue;
    const url = httpsUrl(entry.url);
    if (!url || !(url.hostname === domain || url.hostname.endsWith('.' + domain))) continue;
    url.hash = '';
    if (candidates.has(url.href)) continue;
    const checkedAt = Date.parse(entry.priceCheckedAt ?? entry.checkedAt);
    const previousPrice = Number.isFinite(checkedAt) && checkedAt <= Date.now() &&
      typeof entry.price === 'number' && Number.isFinite(entry.price) && entry.price > 0 &&
      typeof entry.currency === 'string' && /^[A-Z]{3}$/.test(entry.currency)
      ? { amount: entry.price, currency: entry.currency, checkedAt: new Date(checkedAt).toISOString() }
      : undefined;
    candidates.set(url.href, {
      partner, url: url.href, name: entry.name,
      pool: 'saved_catalog', status: 'review_pending',
      ...(previousPrice ? { previousPrice } : {}),
    });
    if (candidates.size === 3) break;
  }
  return [...candidates.values()];
}

export async function collectAcrossPartners({ keyword, sources = [], savedProducts = [] }, fetchPage = fetch) {
  if (!Array.isArray(sources) || !Array.isArray(savedProducts) ||
      (!sources.length && !savedProducts.length) || sources.length > Object.keys(PARTNER_DOMAINS).length) {
    throw new Error('허용된 판매처 목록이 필요합니다');
  }
  const configured = new Map(sources.map((source) => [source.partner, source]));
  if (configured.size !== sources.length || [...configured.keys()].some((key) => !Object.hasOwn(PARTNER_DOMAINS, key))) {
    throw new Error('판매처가 중복되거나 지원 목록에 없습니다');
  }
  const results = [];
  for (const partner of Object.keys(PARTNER_DOMAINS)) {
    if (isPausedAutomationPartner(partner)) {
      results.push({ partner, status: 'partner_paused' });
      continue;
    }
    const source = configured.get(partner);
    let live;
    try {
      live = !source ? [{ partner, status: 'source_not_configured' }]
        : await searchAndCollectPartnerProducts({ ...source, keyword }, fetchPage);
    } catch {
      live = [{ partner, stage: 'search', status: 'configuration_error' }];
    }
    results.push(...live);
    if (!live.some((result) => result.status === 'review_pending')) {
      results.push(...savedCandidates(partner, keyword, savedProducts));
    }
  }
  return results;
}

function keywordFromPicks(log, now = Date.now()) {
  const entries = Array.isArray(log) ? log : log.entries;
  if (!Array.isArray(entries)) throw new Error('상품 후보 로그에서 날짜별 목록을 찾지 못했습니다');
  const latest = entries.filter((entry) =>
    typeof entry?.date === 'string' && Array.isArray(entry.items) && entry.items.length,
  ).sort((left, right) => right.date.localeCompare(left.date))[0];
  const names = [...new Set((latest?.items || []).map((item) => item?.name)
    .filter((name) => typeof name === 'string' && name.trim()).map((name) => name.trim()))];
  if (!names.length) throw new Error('상품 후보 로그에 검색할 상품명이 없습니다');
  const seoulDay = Math.floor((now + 9 * 3600000) / 86400000);
  return names[seoulDay % names.length];
}

export function manualCollectionReview(results) {
  const partners = new Set(results.map((result) => result.partner));
  return [...partners].flatMap((partner) => {
    const entries = results.filter((result) => result.partner === partner);
    if (entries.some((result) => result.status === 'partner_paused' ||
      (result.status === 'review_pending' && Number.isFinite(result.price)))) return [];
    const challenge = entries.some((result) => result.reason === 'access_challenge');
    const reason = challenge ? 'browser_handoff_required'
      : entries.some((result) => result.status === 'review_pending') ? 'current_price_unconfirmed'
      : entries.some((result) => result.status === 'stopped') ? 'source_stopped' : 'source_or_product_missing';
    return [{ partner, reason }];
  });
}

const REGISTERED_PARTNER_KEYS = {
  '케이케이데이': 'kkday',
  '클룩': 'klook',
  '트립닷컴': 'tripcom',
  '와그': 'waug',
  '쿠팡': 'coupang',
  '야놀자': 'yanolja',
  nol: 'yanolja',
};

// 운영 가격 갱신과 분리된 읽기 전용 관측. 다른 권종의 가격은 변경안으로 내보내지 않는다.
export async function observeRegisteredPrices({ registeredProducts, sources, staleAfterDays = 7 }, fetchPage = fetch) {
  if (!Array.isArray(registeredProducts) || !Array.isArray(sources) || sources.length === 0 ||
      !Number.isInteger(staleAfterDays) || staleAfterDays < 1 || staleAfterDays > 90) {
    throw new Error('등록 상품 목록과 허용된 상세 조회 출처가 필요합니다');
  }
  if (new Set(sources.map((source) => source.partner)).size !== sources.length) throw new Error('판매처 조회 설정이 중복됩니다');
  const paused = sources.filter((source) => isPausedAutomationPartner(source.partner));
  const configured = new Map(sources.filter((source) => !isPausedAutomationPartner(source.partner))
    .map((source) => [source.partner, { source, origin: approvedOrigin(source).origin }]));

  const candidates = registeredProducts.flatMap((product) => (
    Array.isArray(product?.partnerLinks) ? product.partnerLinks : []
  ).map((link) => {
    const name = normalizeName(link?.partner);
    const partner = REGISTERED_PARTNER_KEYS[name] || name;
    const url = httpsUrl(link?.url);
    if (url) url.hash = '';
    return { product, link, partner, url };
  })).filter(({ partner }) => configured.has(partner));
  if (candidates.length > 10) throw new Error('이번 가격 확인에 사용할 등록 판매처 링크를 10개 이하로 지정하세요');

  const results = paused.map(({ partner }) => ({ partner, status: 'partner_paused' }));
  for (const [partner, { source, origin }] of configured) {
    const links = candidates.filter((entry) => entry.partner === partner);
    const urls = links.filter((entry) => entry.url?.origin === origin).map((entry) => entry.url.href);
    const observed = urls.length ? await collectPartnerProducts({ ...source, urls }, fetchPage) : [];
    const byUrl = new Map(observed.map((observation) => [observation.url, observation]));
    for (const { product, link, url } of links) {
      const previousTimestamp = Date.parse(link.priceCheckedAt);
      const result = {
        productId: product.id,
        partner,
        url: link.url,
        previousPrice: link.price,
        previousCurrency: link.priceCurrency,
        previousCheckedAt: link.priceCheckedAt,
        previousPriceAge: !Number.isFinite(previousTimestamp) ? 'unknown'
          : Date.now() - previousTimestamp > staleAfterDays * 86400000 ? 'stale' : 'recent',
      };
      const observation = byUrl.get(url?.href);
      if (observation?.statedAvailability) result.statedAvailability = observation.statedAvailability;
      if (!observation) {
        results.push({ ...result, status: url?.origin === origin ? 'not_checked_after_stop' : 'origin_not_approved' });
      } else if (observation.status !== 'review_pending') {
        results.push({ ...result, status: observation.status, reason: observation.reason, httpStatus: observation.httpStatus });
      } else if (!Number.isFinite(observation.price)) {
        results.push({ ...result, status: 'price_unconfirmed' });
      } else {
        const differentId = link.externalId && observation.sellerProductId &&
          String(link.externalId) !== observation.sellerProductId;
        const storedCurrency = String(link.priceCurrency || '').toUpperCase();
        const status = differentId ? 'product_id_mismatch'
          : storedCurrency !== observation.currency ? 'currency_unverified_or_different'
          : 'offer_basis_unverified';
        results.push({
          ...result, status,
          observedPrice: observation.price,
          observedCurrency: observation.currency,
          observedAt: observation.checkedAt,
        });
      }
    }
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const config = JSON.parse(await readFile(process.argv[2], 'utf8'));
    if (config.registeredProductsFile) {
      const products = JSON.parse(await readFile(config.registeredProductsFile, 'utf8'));
      const selected = Array.isArray(products) && Array.isArray(config.productIds)
        ? products.filter((product) => config.productIds.map(String).includes(String(product.id)))
        : products;
      const observations = await observeRegisteredPrices({ registeredProducts: selected, sources: config.sources, staleAfterDays: config.staleAfterDays });
      console.log(JSON.stringify({ mode: 'registered_price_observation', observations }, null, 2));
      if (!observations.some((row) => Number.isFinite(row.observedPrice)) ||
          observations.some((row) => ['stopped', 'not_checked_after_stop'].includes(row.status))) process.exitCode = 1;
    } else {
      if (config.sources && config.picksFile && !config.keyword) {
        config.keyword = keywordFromPicks(JSON.parse(await readFile(config.picksFile, 'utf8')));
      }
      if (config.savedProductsFile) config.savedProducts = JSON.parse(await readFile(config.savedProductsFile, 'utf8'));
      const results = await (config.sources || config.savedProducts ? collectAcrossPartners(config)
        : config.search ? searchAndCollectPartnerProducts(config)
        : collectPartnerProducts(config));
      console.log(JSON.stringify(config.sources || config.savedProducts
        ? { results, manualReview: manualCollectionReview(results) }
        : results, null, 2));
      if (!results.some((result) => result.status === 'review_pending') ||
          results.some((result) => ['stopped', 'configuration_error'].includes(result.status))) process.exitCode = 1;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
