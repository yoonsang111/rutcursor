// 판매처 목록을 수집해 저장소에 쌓는다. 상품을 등록할 때마다 코드를 고칠 필요가 없게,
// 무엇을 수집할지는 전부 설정 파일로 받는다.
//
//   node scripts/catalog-collect.mjs <설정.json>
//   DRY_RUN=1 node scripts/catalog-collect.mjs <설정.json>     저장하지 않고 결과만 보여줌
//
// 설정 파일 (예: config/catalog/rome-tickets.json)
//   {
//     "country": "이탈리아", "city": "로마", "category": "티켓/입장권",
//     "keyword": "로마 콜로세움 입장권",
//     "sources": [
//       { "partner": "klook", "origin": "https://www.klook.com",
//         "authorizationReference": "어디서 허용을 확인했는지 — 비우면 거절됨",
//         "urls": ["https://www.klook.com/ko/activity/..../"] },
//
//       // 마이리얼트립은 공식 API 로 받는다. 제휴 계약으로 받은 창구라 허용 근거를 따로 묻지 않는다.
//       { "partner": "myrealtrip", "api": true, "keyword": "로마 입장권", "size": 20 }
//     ]
//   }
//
// 수집은 collect-partner-products.mjs 를 그대로 쓴다. 허용 근거가 없거나 CAPTCHA 가 뜨면
// 거기서 멈추고 'stopped' 로 돌려준다. 이 명령은 그 결과를 저장소에 합칠 뿐이다.
//
// 끝내는 값: 0 = 한 건이라도 쌓임, 1 = 쌓은 것 없음 또는 중단됨 (코덱스가 이어갈지 판단)
import fs from 'node:fs';
import path from 'node:path';
import { collectPartnerProducts } from './collect-partner-products.mjs';
import { getPartnerIntegration } from '../src/integrations/index.js';
import { readCatalog, writeCatalog, toCatalogItem, mergeIntoCatalog } from '../src/productCatalog.js';

// 위치를 안 주면 운영 자료를 건드린다. 기본값을 수집 전용 폴더로 바꿨다.
const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), 'packages/server/data/catalog');
const DRY = process.env.DRY_RUN === '1';

const file = process.argv[2];
if (!file || !fs.existsSync(file)) {
  console.error('설정 파일이 필요합니다. 사용법은 이 파일 맨 위 주석을 보세요.');
  process.exit(1);
}
const config = JSON.parse(fs.readFileSync(file, 'utf8'));
const sources = Array.isArray(config.sources) ? config.sources : [];
if (!sources.length) {
  console.error('설정에 sources 가 비어 있습니다.');
  process.exit(1);
}

const context = {
  country: config.country ?? null,
  city: config.city ?? null,
  category: config.category ?? null,
  keyword: config.keyword ?? null,
};

// 마이리얼트립 공식 API 로 받은 것을 수집 결과와 같은 모양으로 바꾼다.
// 가격은 API 가 하나로 주는 salePrice 만 쓴다. 범위·복수 가격은 애초에 오지 않는다.
const fromMyrealtripApi = async (source) => {
  const integration = getPartnerIntegration('myrealtrip');
  const found = await integration.search(String(source.keyword ?? '').trim());
  const now = new Date().toISOString();
  return found.slice(0, Number(source.size) > 0 ? Number(source.size) : 20).map((x) => ({
    partner: 'myrealtrip',
    url: x.url,
    name: x.name,
    sellerProductId: x.externalId ? String(x.externalId) : null,
    price: Number.isFinite(Number(x.price)) && Number(x.price) > 0 ? Number(x.price) : undefined,
    currency: Number(x.price) > 0 ? 'KRW' : undefined,
    imageUrls: x.thumbnail ? [x.thumbnail] : [],
    status: 'review_pending',
    checkedAt: now,
  }));
};

const collected = [];
const problems = [];
for (const source of sources) {
  // 공식 API 경로로 실제로 들어간 경우에만 그 문구를 근거로 쓴다.
  // source.api 만 보고 붙이면, 다른 판매처가 api:true 를 달았을 때 실제 근거가 지워진다.
  const viaOfficialApi = source.partner === 'myrealtrip' && source.api === true;
  let results;
  try {
    results = viaOfficialApi
      ? await fromMyrealtripApi(source)
      : await collectPartnerProducts(source, fetch);
  } catch (error) {
    problems.push({ partner: source.partner, status: 'configuration_error', reason: error.message });
    continue;
  }
  for (const r of results) {
    const item = toCatalogItem(r, {
      ...context,
      keyword: source.keyword ?? context.keyword,
      authorizationReference: viaOfficialApi ? '공식 API (제휴 계약)' : (source.authorizationReference ?? null),
      source: viaOfficialApi ? 'official_api' : 'server_fetch',
    });
    if (item) collected.push(item);
    else problems.push({ partner: r.partner, url: r.url, status: r.status, reason: r.reason, httpStatus: r.httpStatus });
  }
}

// 한 건도 못 모았으면 기존 목록을 건드리지 않는다 (빈 결과로 덮지 않는다)
if (!collected.length) {
  console.log(JSON.stringify({ mode: 'catalog_collect', saved: 0, problems, note: '수집한 것이 없어 기존 목록을 건드리지 않았습니다' }, null, 1));
  process.exit(1);
}

const catalog = readCatalog(DATA_DIR);
const before = Object.keys(catalog.items).length;
const summary = mergeIntoCatalog(catalog, collected);
let saved = null;
if (!DRY) saved = writeCatalog(DATA_DIR, catalog);

console.log(JSON.stringify({
  mode: 'catalog_collect',
  dryRun: DRY,
  context,
  collected: collected.length,
  summary,
  catalogBefore: before,
  catalogAfter: Object.keys(catalog.items).length,
  savedTo: saved,
  problems,
}, null, 1));
process.exitCode = problems.some((p) => ['stopped', 'configuration_error'].includes(p.status)) ? 1 : 0;
