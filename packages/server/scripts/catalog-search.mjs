// 쌓아 둔 목록에서 찾는다. 판매처에 다시 요청하지 않는다.
//
//   node scripts/catalog-search.mjs "로마 콜로세움 입장권"
//   node scripts/catalog-search.mjs "콜로세움" --partner klook --city 로마 --limit 3
//   node scripts/catalog-search.mjs --city 로마 --limit 10          검색어 없이 지역만
//   JSON=1 node scripts/catalog-search.mjs "콜로세움" --limit 3     다음 단계가 읽을 형식
//
// 돌려주는 것은 적은 수의 구조화된 줄이다. 코덱스가 이것만 읽고 후보를 고르면 되고,
// 브라우저를 다시 열거나 긴 화면 글을 읽을 필요가 없다.
//
// 끝내는 값: 0 = 결과 있음, 1 = 결과 없음 (코덱스가 "먼저 수집해야 한다"를 알 수 있게)
import { readCatalog, searchCatalog } from '../src/productCatalog.js';

const DATA_DIR = process.env.DATA_DIR || '/var/www/api/data/production';
const argv = process.argv.slice(2);

const flag = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null;
};
const query = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--'))).join(' ').trim();

let catalog;
try {
  catalog = readCatalog(DATA_DIR);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const total = Object.keys(catalog.items).length;
if (!total) {
  console.error(`목록이 비어 있습니다. 먼저 수집해 주세요: node scripts/catalog-collect.mjs <설정.json>`);
  process.exit(1);
}

const limitRaw = flag('limit');
const rows = searchCatalog(catalog, {
  query,
  partner: flag('partner'),
  country: flag('country'),
  city: flag('city'),
  category: flag('category'),
  limit: limitRaw ? Number(limitRaw) : 5,
});

if (process.env.JSON === '1') {
  console.log(JSON.stringify({ mode: 'catalog_search', query, total, found: rows.length, results: rows }, null, 1));
} else {
  console.log(`목록 ${total}건 중 ${rows.length}건 (마지막 수집 ${catalog.updatedAt || '없음'})\n`);
  for (const r of rows) {
    const price = Number.isFinite(r.price) ? `${r.price.toLocaleString('ko-KR')} ${r.currency || ''}`.trim() : '가격 미확인';
    console.log(`  [${r.partner}] ${r.name}`);
    console.log(`     ${price}  ·  ${[r.country, r.city, r.category].filter(Boolean).join(' / ') || '지역 미지정'}  ·  맞춤 ${Math.round(r.score * 100)}%`);
    console.log(`     상품번호 ${r.sellerProductId || '없음'}  ·  확인 ${String(r.checkedAt).slice(0, 10)}`);
    console.log(`     ${r.url}`);
  }
  if (!rows.length) console.log('  (맞는 것이 없습니다. 검색어를 줄이거나 먼저 수집해 주세요)');
}
process.exitCode = rows.length ? 0 : 1;
