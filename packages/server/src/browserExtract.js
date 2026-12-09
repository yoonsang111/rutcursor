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

export const PARTNER_URL_PATTERNS = {
  // [전체 정규식, 상품번호 자리]
  // 슬러그(뒤에 붙는 영문 이름)는 있을 때도 있고 없을 때도 있다.
  // KKday 검색 결과는 /ko/product/572315 처럼 슬러그가 없다 (2026-12-09 실제 화면 확인).
  klook: /\/(?:[a-z-]+\/)?activity\/(\d+)(?:-[^/?#]*)?(?:[/?#]|$)/,
  kkday: /\/(?:[a-z-]+\/)?product\/(\d+)(?:-[^/?#]*)?(?:[/?#]|$)/,
  waug: /\/(?:[a-z-]+\/)?activities\/(\d+)/,
  tripcom: /\/things-to-do\/detail\/(\d+)/,
  myrealtrip: /\/products\/(\d+)/,
  yanolja: /\/products?\/(\d+)/,
};

const MAX_PRICE = 100_000_000;   // 이보다 크면 두 가격이 붙어 읽힌 것 (17,604 + 36,894)

export const toNumber = (value) => {
  const n = Number(String(value ?? '').replace(/[^\d]/g, ''));
  return Number.isFinite(n) && n > 0 && n <= MAX_PRICE ? n : null;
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
  const pattern = PARTNER_URL_PATTERNS[p];
  const url = String(raw?.url ?? '').trim();
  if (!p || !pattern || !/^https:\/\//.test(url)) return null;
  const m = url.match(pattern);
  const id = String(raw?.externalId ?? raw?.sellerProductId ?? (m ? m[1] : '')).trim();
  const name = String(raw?.name ?? '').trim();
  if (!id || name.length < 2) return null;

  const price = toNumber(raw?.price);
  return {
    partner: p,
    url,
    name,
    sellerProductId: id,
    ...(price ? { price, currency: String(raw?.currency ?? 'KRW').toUpperCase() } : {}),
    // 판매처가 "부터"를 붙여 보여 주면 옵션 중 가장 싼 값이라는 뜻이다. 그대로 남긴다.
    ...(raw?.fromPrice === true ? { fromPrice: true } : {}),
    ...(raw?.statedAvailability ? { statedAvailability: String(raw.statedAvailability) } : {}),
    imageUrls: Array.isArray(raw?.imageUrls) ? raw.imageUrls.filter((u) => /^https:\/\//.test(String(u))).slice(0, 5)
      : /^https:\/\//.test(String(raw?.image ?? '')) ? [raw.image] : [],
    status: 'review_pending',
    checkedAt: now,
  };
};

export const normalizeBrowserBatch = (items, options = {}) =>
  (Array.isArray(items) ? items : []).map((x) => normalizeBrowserItem(x, options)).filter(Boolean);
