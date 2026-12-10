// 로컬 검색으로 고른 후보를 초안 배치가 읽는 모양으로 바꾼다.
//
//   node scripts/catalog-to-batch.mjs klook:id:1324 klook:id:1456 > batch.json
//   node scripts/catalog-to-batch.mjs --search "콜로세움" --limit 2 > batch.json
//   node scripts/catalog-to-batch.mjs --search "콜로세움" --limit 2 --images-approved
//
// 그다음은 기존 배치가 그대로 처리한다 (미리보기가 기본값):
//   API_BASE_URL=http://localhost:3102/api OFFICE_API_KEY=... \
//     node scripts/process-product-batch.mjs batch.json
//   실제 저장은 APPLY_PRODUCT_BATCH=1 을 붙일 때만.
//
// 이 명령은 목록에 '쌓아 둔 값'만 옮긴다. 가격·옵션·판매 가능 여부의 최신 확인은
// 배치가 상세 페이지에서 다시 한다. 쌓아 둔 가격이 오래됐으면 여기서 알려 준다.
//
// 사진은 기본적으로 넘기지 않는다. 판매처 사진을 쓸 권리가 확인된 경우에만
// --images-approved 를 붙인다 (배치도 imageUseApproved 가 참일 때만 받는다).
import { readCatalog, searchCatalog } from '../src/productCatalog.js';

// 보관함을 읽는 쪽도 같은 곳을 본다. 운영 경로를 기본값으로 두지 않는다.
const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), 'packages/server/data/catalog');
const STALE_DAYS = Number(process.env.STALE_DAYS || 7);
const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null; };
const has = (n) => argv.includes(`--${n}`);

const catalog = readCatalog(DATA_DIR);
const all = Object.values(catalog.items);

// 고르는 방법 두 가지: 열쇠를 직접 주거나, 검색으로 고르거나
const keys = argv.filter((a) => !a.startsWith('--') && a.includes(':') && argv[argv.indexOf(a) - 1]?.startsWith('--') !== true);
let picked;
if (keys.length) {
  picked = keys.map((k) => all.find((it) => it.key === k)).filter(Boolean);
  const missing = keys.filter((k) => !all.some((it) => it.key === k));
  if (missing.length) { console.error(`목록에 없는 열쇠: ${missing.join(', ')}`); process.exit(1); }
} else if (flag('search')) {
  const found = searchCatalog(catalog, { query: flag('search'), partner: flag('partner'), city: flag('city'), limit: Number(flag('limit') || 3) });
  // 열쇠로 고른다. 판매처+상품번호로 찾으면 상품번호가 없는 것(주소가 열쇠인 것)끼리
  // 섞여서, 검색으로 본 상품과 배치에 넣는 상품이 달라질 수 있다.
  picked = found.map((r) => all.find((it) => it.key === r.key)).filter(Boolean);
} else {
  console.error('후보 열쇠를 적거나 --search 를 주세요. 사용법은 파일 맨 위 주석을 보세요.');
  process.exit(1);
}

if (!picked.length) { console.error('고른 후보가 없습니다.'); process.exit(1); }
// 배치가 한 번에 10건까지만 받는다
if (picked.length > 10) { console.error(`한 번에 10건까지입니다 (${picked.length}건 골랐습니다).`); process.exit(1); }

const imagesApproved = has('images-approved');
const notes = [];
const observations = picked.map((it) => {
  const ageDays = (Date.now() - Date.parse(it.checkedAt)) / 86400000;
  if (ageDays > STALE_DAYS) notes.push(`${it.key}: 쌓아 둔 가격이 ${Math.round(ageDays)}일 지났습니다 — 배치가 상세에서 다시 확인합니다`);
  if (!Number.isFinite(it.price)) notes.push(`${it.key}: 쌓아 둔 가격이 없습니다 — 가격 없이 초안으로 들어갑니다`);
  if (it.fromPrice) notes.push(`${it.key}: "부터" 가격입니다 — 옵션에 따라 올라갑니다. 가격 조건에 적었습니다`);
  // 비어 있으면 배치가 거절한다. 거기서 알게 되면 왜 막혔는지 찾기 어려우니 여기서 먼저 말한다.
  if (!it.affiliateUrl && it.partner !== 'yanolja') notes.push(`${it.key}: 제휴 링크가 없습니다 — 발급해서 보관함에 넣어야 등록됩니다`);
  if (it.source === 'browser' && imagesApproved) notes.push(`${it.key}: 화면에서 읽은 사진을 우리 사이트에 다시 싣습니다. 판매처가 사진 사용을 허용했는지 확인하셨나요?`);
  return {
    partner: it.partner,
    originalUrl: it.url,
    externalId: it.sellerProductId,
    name: it.name,
    country: it.country,
    region: it.city,
    category: it.category,
    ...(Number.isFinite(it.price) && it.currency ? {
      price: it.price,
      priceCurrency: it.currency,
      priceCheckedAt: it.checkedAt,
      // "부터" 표시는 옵션 중 가장 싼 값이라는 뜻이다. 그냥 '표시 가격'이라고 적으면
      // 선택 옵션 가격이 대표가로 실린다.
      priceConditions: it.fromPrice ? '판매처 표시 최저가 (옵션에 따라 올라감)' : '판매처 표시 가격',
      ...(it.priceDisplay ? { priceDisplay: it.priceDisplay } : {}),
    } : {}),
    ...(it.fromPrice ? { fromPrice: true } : {}),
    // 손님을 보낼 제휴 링크. 없으면 배치가 affiliate_link_missing 으로 거절한다.
    // 비어 있을 때 원본 주소로 대신 채우지 않는다 — 배치가 둘이 같으면 거절하고,
    // 채워 넣으면 수수료가 안 붙는 링크를 붙여 놓고 붙은 줄 알게 된다.
    ...(it.affiliateUrl ? { affiliateUrl: it.affiliateUrl } : {}),
    ...(it.resolvedUrl ? { resolvedUrl: it.resolvedUrl } : {}),
    ...(it.affiliateIssuer ? { affiliateIssuer: it.affiliateIssuer } : {}),
    // 어디서 본 값인지 끝까지 들고 간다. 'browser' = 사람이 연 화면에서 읽은 것.
    ...(it.source ? { observedVia: it.source } : {}),
    // 사진 사용 권리가 확인된 경우에만. 배치도 이 값이 참일 때만 받는다.
    imageUseApproved: imagesApproved,
    ...(imagesApproved && it.imageUrls?.length ? { images: it.imageUrls } : {}),
  };
});

const incomplete = observations.filter((o) => ![o.externalId, o.name, o.country, o.region, o.category].every((v) => String(v ?? '').trim()));
for (const o of incomplete) notes.push(`${o.partner}:${o.externalId}: 국가·지역·분류 중 빈 값이 있어 배치가 거절합니다 — 수집 설정에 채워 주세요`);

console.log(JSON.stringify({ observations }, null, 1));
if (notes.length) console.error('\n확인할 것:\n' + notes.map((n) => `  - ${n}`).join('\n'));
process.exitCode = incomplete.length ? 1 : 0;
