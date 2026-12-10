// 수집한 상품 목록을 쌓아 두는 곳.
//
// collect-partner-products.mjs 는 결과를 화면에 뿌릴 뿐 저장하지 않는다. 그래서 같은 상품을
// 찾을 때마다 판매처에 다시 요청하게 된다. 요청이 늘면 판매처에 민폐이고, 읽어 들이는 글이
// 많아져 모델 비용도 커진다. 그래서 한 번 본 것은 여기에 쌓아 두고 다음부터는 여기서 찾는다.
//
// 저장 형식은 JSON 한 파일이다. 이 저장소는 DB 없이 JSON 으로 돌아가고 있어 같은 방식을 쓴다.
// 열쇠는 '판매처 + 판매처 상품번호'다. 번호가 없으면 주소를 열쇠로 쓴다.
//
// 지켜야 할 것:
//   - 수집에 실패했다고 기존 목록을 빈 값으로 덮지 않는다.
//   - 가격·이름을 임의로 만들지 않는다. 확인 못 한 값은 비워 둔다.
//   - 쓰는 도중 끊겨도 파일이 깨지지 않게 임시 파일에 쓰고 바꿔치기한다.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const CATALOG_VERSION = 1;

export const catalogPath = (dataDir) => path.join(dataDir, 'cache', 'partner-catalog.json');

const blank = () => ({ version: CATALOG_VERSION, updatedAt: null, items: {} });

export const readCatalog = (dataDir) => {
  const file = catalogPath(dataDir);
  if (!fs.existsSync(file)) return blank();
  // 읽다가 깨진 파일을 만나면 빈 값으로 넘어가지 않는다. 그대로 두고 멈춘다.
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
      typeof parsed.items !== 'object' || parsed.items === null || Array.isArray(parsed.items)) {
    throw new Error(`목록 파일의 형식이 올바르지 않습니다: ${file}`);
  }
  // 형식이 바뀌면 멈춘다. 읽는 쪽과 쓰는 쪽이 다른 집에 살게 되어, 번호가 어긋난 채
  // 조용히 돌면 값이 엉뚱한 칸으로 들어간다. 조용히 틀리느니 멈추는 게 낫다.
  const version = parsed.version ?? CATALOG_VERSION;
  if (version !== CATALOG_VERSION) {
    throw new Error(
      `보관함 형식이 다릅니다 (파일 ${version}, 이 코드 ${CATALOG_VERSION}): ${file}\n` +
      '형식.md 를 보고 맞추거나, 쌓는 쪽과 읽는 쪽의 코드를 같은 번호로 맞춰 주세요.');
  }
  return { version, updatedAt: parsed.updatedAt ?? null, items: parsed.items };
};

export const writeCatalog = (dataDir, catalog) => {
  const file = catalogPath(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // 임시 파일 이름은 실행마다 다르게 한다. 같은 이름이면 두 실행이 서로의 임시 파일을 뭉갠다.
  const tmp = `${file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify({ ...catalog, version: CATALOG_VERSION, updatedAt: new Date().toISOString() }, null, 1), 'utf8');
    fs.renameSync(tmp, file);
  } catch (error) {
    try { fs.unlinkSync(tmp); } catch {}
    throw error;
  }
  return file;
  // ponytail: 읽기~쓰기 사이에 다른 실행이 끼어들면 늦게 쓴 쪽이 이긴다.
  // 지금은 사람이 명령을 하나씩 돌리는 구조라 그대로 둔다. 예약 실행을 겹쳐 돌릴 때
  // 잠금이 필요하다 — 서버의 writerLock.js 는 서버가 떠 있으면 못 잡으니 별도 잠금이어야 한다.
};

export const itemKey = ({ partner, sellerProductId, url }) => {
  const p = String(partner || '').trim().toLowerCase();
  if (!p) return null;
  const id = String(sellerProductId ?? '').trim();
  if (id) return `${p}:id:${id}`;
  const u = String(url || '').trim();
  return u ? `${p}:url:${u}` : null;
};

// 수집 결과 한 건을 목록에 넣을 수 있는 모양으로 바꾼다.
// status 가 review_pending 인 것만 쓸모가 있다 (수집기가 "사람이 확인할 자료"로 표시한 것).
export const toCatalogItem = (result, context = {}) => {
  if (!result || result.status !== 'review_pending') return null;
  const key = itemKey(result);
  if (!key || !result.name) return null;
  return {
    key,
    partner: result.partner,
    sellerProductId: result.sellerProductId ?? null,
    name: String(result.name).trim(),
    url: result.url,
    // 가격은 수집기가 하나로 확정한 것만 들어온다. 범위·복수 가격은 애초에 비어 온다.
    price: Number.isFinite(result.price) ? result.price : null,
    currency: result.currency ?? null,
    // 판매처가 "부터"를 붙였으면 옵션 중 가장 싼 값이라는 뜻이다. 이걸 잃으면
    // 선택 옵션 가격을 대표가로 잘못 싣게 된다.
    fromPrice: result.fromPrice === true,
    priceDisplay: result.priceDisplay ?? null,
    statedAvailability: result.statedAvailability ?? null,
    // 손님을 보낼 제휴 링크. 이게 없으면 등록이 거절된다 (affiliate_link_missing).
    // 판매처마다 만드는 법이 다르다:
    //   klook/kkday  주소에 제휴 번호를 붙인다 (열쇠 불필요)
    //   yanolja      원본 주소를 그대로 쓴다
    //   myrealtrip   서버의 /api/admin/partner-link 가 MyLink 를 발급한다
    //   waug/tripcom 제휴 대시보드에서 사람이 발급한다 — affiliateIssuer: 'dashboard'
    // 발급하지 못했으면 비워 둔다. 원본 주소를 넣지 않는다 (등록 쪽이 같으면 거절한다).
    affiliateUrl: result.affiliateUrl ?? null,
    // 그 링크를 실제로 열었을 때 도착한 곳. 등록 쪽이 '근거로 본 상품 페이지'와
    // 비교해 같은 상품인지 확인한다. 안 열어 봤으면 비워 둔다.
    resolvedUrl: result.resolvedUrl ?? null,
    // 누가 발급했는지. 대시보드 발급은 'dashboard' 여야 waug/tripcom 이 통과한다.
    affiliateIssuer: result.affiliateIssuer ?? null,
    // 어디서 본 값인지. 'browser' = 사람이 연 화면에서 읽은 것.
    source: result.source ?? context.source ?? null,
    imageUrls: Array.isArray(result.imageUrls) ? result.imageUrls.slice(0, 5) : [],
    country: context.country ?? null,
    city: context.city ?? null,
    category: context.category ?? null,
    keyword: context.keyword ?? null,
    authorizationReference: context.authorizationReference ?? null,
    checkedAt: result.checkedAt ?? new Date().toISOString(),
  };
};

// 들어온 것들을 목록에 합친다. 기존 항목은 덮어쓰되, 새로 온 값이 비어 있으면 예전 값을 지키지 않는다
// — 지운 것인지 못 읽은 것인지 알 수 없기 때문이다. 대신 '언제 봤는지'를 갱신하고 가격 이력을 남긴다.
export const mergeIntoCatalog = (catalog, items, { keepHistory = 20 } = {}) => {
  const summary = { 새로: 0, 갱신: 0, 그대로: 0, 건너뜀: 0 };
  for (const item of items) {
    if (!item?.key) { summary.건너뜀 += 1; continue; }
    const cur = catalog.items[item.key];
    const priceChanged = cur && Number.isFinite(cur.price) && Number.isFinite(item.price) && cur.price !== item.price;
    const next = {
      ...item,
      // 지역·분류는 수집할 때 사람이 지정한 값이라, 이번에 안 넣었으면 예전 것을 지킨다
      country: item.country ?? cur?.country ?? null,
      city: item.city ?? cur?.city ?? null,
      category: item.category ?? cur?.category ?? null,
      keywords: [...new Set([...(cur?.keywords || []), ...(item.keyword ? [item.keyword] : [])])],
      firstSeenAt: cur?.firstSeenAt ?? item.checkedAt,
      priceHistory: priceChanged
        ? [...(cur.priceHistory || []).slice(-(keepHistory - 1)), { at: cur.checkedAt, price: cur.price, currency: cur.currency }]
        : cur?.priceHistory ?? [],
    };
    delete next.keyword;
    if (!cur) summary.새로 += 1;
    else if (cur.name !== next.name || cur.price !== next.price) summary.갱신 += 1;
    else summary.그대로 += 1;
    catalog.items[item.key] = next;
  }
  return summary;
};

// ── 로컬 검색 ───────────────────────────────────────────────────────────────
// 판매처에 다시 묻지 않고 쌓아 둔 목록에서 찾는다.
const normalize = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const tokens = (s) => new Set(normalize(s).replace(/[^가-힣a-z0-9]+/g, ' ').split(' ').filter((w) => w.length >= 2));

export const scoreItem = (item, queryTokens) => {
  if (!queryTokens.size) return 0;
  const name = tokens(item.name);
  let hit = 0;
  for (const t of queryTokens) if (name.has(t)) hit += 1;
  return hit / queryTokens.size;
};

export const searchCatalog = (catalog, { query = '', partner = null, country = null, city = null, category = null, limit = 5, minScore = 0.34 } = {}) => {
  const q = tokens(query);
  // 검색어를 줬는데 쓸 수 있는 낱말이 하나도 없으면(예: 한 글자 "로") 멈춘다.
  // 그냥 두면 전체 목록이 맞춤 100%로 나와 안 맞는 상품을 고르게 된다.
  if (String(query ?? '').trim() && !q.size) {
    throw new Error('검색어가 너무 짧습니다. 두 글자 이상인 낱말을 넣어 주세요.');
  }
  const eq = (a, b) => !b || normalize(a) === normalize(b);
  const rows = Object.values(catalog.items)
    .filter((it) => eq(it.partner, partner) && eq(it.country, country) && eq(it.city, city) && eq(it.category, category))
    .map((it) => ({ item: it, score: q.size ? scoreItem(it, q) : 1 }))
    .filter((r) => (q.size ? r.score >= minScore : true))
    .sort((a, b) => b.score - a.score || String(a.item.name).length - String(b.item.name).length);
  const n = Number.isInteger(limit) && limit > 0 && limit <= 50 ? limit : 5;
  return rows.slice(0, n).map(({ item, score }) => ({
    // 열쇠를 같이 준다. 판매처+상품번호로 다시 찾으면 상품번호가 없는 것끼리 섞인다.
    key: item.key,
    partner: item.partner,
    sellerProductId: item.sellerProductId,
    name: item.name,
    url: item.url,
    price: item.price,
    currency: item.currency,
    statedAvailability: item.statedAvailability,
    country: item.country,
    city: item.city,
    category: item.category,
    checkedAt: item.checkedAt,
    score: Math.round(score * 100) / 100,
  }));
};
