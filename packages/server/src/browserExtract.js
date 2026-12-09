// 사람이 연 브라우저 화면에서 상품을 뽑아내는 규칙.
//
// 서버가 직접 요청하는 경로(collect-partner-products.mjs)와 다른 길이다.
// 거기서는 프로그램이 판매처에 요청하므로 이용 허용 근거를 요구한다.
// 여기서는 사람이 자기 브라우저로 연 화면을 읽을 뿐이라 그 요구가 적용되지 않는다.
//
// 다만 '화면을 보는 것'과 '그 값을 저장해 우리 사이트에 다시 게시하는 것'은 별개다.
// 재게시 권한은 판매처별로 따로 확인한다 (카탈로그에는 출처를 남긴다).
//
// 화면 구조는 빌드마다 바뀌는 해시 클래스(data-v-83bd83cf)가 섞여 있어 못 믿는다.
// 대신 바뀌지 않는 것을 기준으로 삼는다: 상품 주소의 모양, 그리고 가격 전용 칸.

// 판매처별로 '어느 집 주소인지'와 '상품 페이지 길인지'를 둘 다 본다.
// 길만 보면 다른 사이트 주소(https://딴곳.com/?x=/ko/product/591701)가 들어온다.
// 정규식은 pathname 에만, 처음부터 끝까지 맞춰 쓴다.
export const PARTNER_URL_RULES = {
  // 슬러그(뒤에 붙는 영문 이름)는 있을 때도 없을 때도 있다.
  // KKday 검색 결과는 /ko/product/572315 처럼 슬러그가 없다 (2026-12-09 실제 화면 확인).
  klook: { hosts: ['klook.com'], path: /^\/(?:[a-zA-Z-]+\/)?activity\/(\d+)(?:-[^/]*)?\/?$/ },
  kkday: { hosts: ['kkday.com'], path: /^\/(?:[a-z-]+\/)?product\/(\d+)(?:-[^/]*)?\/?$/ },
  waug: { hosts: ['waug.com'], path: /^\/(?:[a-z-]+\/)?activities\/(\d+)\/?$/ },
  tripcom: { hosts: ['trip.com'], path: /^\/(?:things-to-do\/detail\/(\d+)|travel-guide\/attraction\/[^/]+\/[^/]+-(\d+))\/?$/ },
  myrealtrip: { hosts: ['myrealtrip.com'], path: /^\/(?:[a-z-]+\/)?(?:offers|products)\/(\d+)\/?$/ },
  yanolja: { hosts: ['yanolja.com'], path: /^\/ticket\/products\/(Y\d+)\/?$/ },
};

// 주소에서 판매처 상품번호를 뽑는다. 집도 길도 맞아야 한다.
export const productIdFromUrl = (value, partner) => {
  const rule = PARTNER_URL_RULES[String(partner ?? '').trim().toLowerCase()];
  if (!rule) return null;
  let url;
  try { url = new URL(String(value)); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (!rule.hosts.some((h) => host === h || host.endsWith('.' + h))) return null;
  const m = url.pathname.match(rule.path);
  return m ? (m[1] || m[2]) : null;
};

// 가격은 '숫자 하나'일 때만 받는다. 두 숫자가 붙어 읽히면(할인가 + 정가) 버린다.
// 크기로만 거르면 안 된다 — "1,000 2,000" 은 10002000 이 되어 1억을 안 넘는다.
// 그래서 글자 모양을 먼저 본다.
const PRICE_SHAPE = /^\d{1,3}(?:,\d{3})*$|^\d+$/;

export const toNumber = (value) => {
  const raw = String(value ?? '')
    .replace(/[₩¥$€£]/g, '')
    .replace(/원|KRW|JPY|USD|EUR/gi, '')
    .trim();
  // 숫자 덩어리가 둘 이상이면 가격이 아니다 (할인가+정가, 범위, "2개 59,000원")
  const chunks = raw.match(/\d[\d,.]*/g) || [];
  if (chunks.length !== 1) return null;
  const only = chunks[0];
  // 소수점은 통화 단위가 달라 뜻이 갈린다 (12.50 유로). 확정하지 않고 비운다.
  if (only.includes('.')) return null;
  if (!PRICE_SHAPE.test(only)) return null;
  const n = Number(only.replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
};

// 판매가를 찾는다. 할인 상품은 '파는 값'과 '할인 전 값'이 같이 있어 붙여 읽으면 안 된다.
// priceSelectors 는 판매처마다 다르므로 밖에서 넘긴다. 없으면 "원 / 숫자" 줄 차례로 읽는다.
export const priceFromText = (lines, { currencyWord = '원' } = {}) => {
  const i = lines.indexOf(currencyWord);
  return i >= 0 ? toNumber(lines[i + 1]) : null;
};

// 브라우저에서 뽑아 온 한 건을 카탈로그가 받을 수 있는 모양으로 바꾼다.
// 이름이나 상품번호가 없으면 버린다. 값을 임의로 만들지 않는다.
export const normalizeBrowserItem = (raw, { partner, now = new Date().toISOString() } = {}) => {
  const p = String(partner ?? raw?.partner ?? '').trim().toLowerCase();
  const url = String(raw?.url ?? '').trim();
  // 상품 주소에서 번호를 못 뽑으면 받지 않는다. 밖에서 준 번호로 때우면
  // 상품 페이지가 아닌 주소(기획전·검색)나 다른 사이트 주소가 번호를 달고 들어온다.
  const fromUrl = productIdFromUrl(url, p);
  if (!fromUrl) return null;
  // 번호를 두 칸에 서로 다르게 주면 어느 쪽이 맞는지 알 수 없다.
  const given = [raw?.externalId, raw?.sellerProductId].map((v) => String(v ?? '').trim()).filter(Boolean);
  if (new Set(given).size > 1) return null;
  if (given[0] && given[0] !== fromUrl) return null;
  const id = fromUrl;
  const name = String(raw?.name ?? '').trim();
  if (!id || name.length < 2) return null;

  const price = toNumber(raw?.price);
  // 통화는 화면에서 본 것만 쓴다. 안 보이면 비운다 — 원화로 단정하면 엔화 가격이 원화가 된다.
  const currency = String(raw?.currency ?? '').trim().toUpperCase();
  if (price && !/^[A-Z]{3}$/.test(currency)) return null;
  return {
    partner: p,
    url,
    name,
    sellerProductId: id,
    ...(price ? { price, currency } : {}),
    // 판매처가 화면에 보여 준 글자 그대로. 나중에 사람이 대조할 수 있게 남긴다.
    ...(raw?.priceDisplay ? { priceDisplay: String(raw.priceDisplay).slice(0, 80) } : {}),
    // 판매처가 "부터"를 붙여 보여 주면 옵션 중 가장 싼 값이라는 뜻이다. 그대로 남긴다.
    ...(raw?.fromPrice === true ? { fromPrice: true } : {}),
    ...(raw?.statedAvailability ? { statedAvailability: String(raw.statedAvailability) } : {}),
    imageUrls: Array.isArray(raw?.imageUrls) ? raw.imageUrls.filter((u) => /^https:\/\//.test(String(u))).slice(0, 5)
      : /^https:\/\//.test(String(raw?.image ?? '')) ? [raw.image] : [],
    status: 'review_pending',
    source: 'browser',
    checkedAt: now,
  };
};

export const normalizeBrowserBatch = (items, options = {}) =>
  (Array.isArray(items) ? items : []).map((x) => normalizeBrowserItem(x, options)).filter(Boolean);
