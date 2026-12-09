// 사람이 연 브라우저 화면에서 뽑아 온 상품을 저장소에 쌓는다.
//
//   node scripts/catalog-ingest-browser.mjs 받아온.json --partner kkday --city 오사카 --country 일본 --category 티켓/입장권
//   cat 받아온.json | node scripts/catalog-ingest-browser.mjs - --partner kkday --city 오사카
//   DRY_RUN=1 ... 저장하지 않고 결과만
//
// 서버가 직접 요청하는 catalog-collect.mjs 와 다른 길이다. 거기서는 프로그램이 판매처에
// 요청하므로 이용 허용 근거를 요구한다. 여기서는 사람이 자기 브라우저로 연 화면을
// 읽을 뿐이라 그 요구가 적용되지 않는다. 대신 출처를 'browser' 로 남겨 구분한다.
//
// 받는 모양 (브라우저에서 뽑은 배열):
//   [{ "url": "https://...", "name": "...", "externalId": "12156",
//      "price": 28178, "fromPrice": true, "image": "https://..." }, ...]
import fs from 'node:fs';
import { normalizeBrowserBatch } from '../src/browserExtract.js';
import { readCatalog, writeCatalog, toCatalogItem, mergeIntoCatalog } from '../src/productCatalog.js';

const DATA_DIR = process.env.DATA_DIR || '/var/www/api/data/production';
const DRY = process.env.DRY_RUN === '1';
const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null; };

const file = argv.find((a) => !a.startsWith('--') && argv[argv.indexOf(a) - 1]?.startsWith('--') !== true);
if (!file) { console.error('받아온 JSON 파일(또는 -)이 필요합니다. 사용법은 파일 맨 위 주석을 보세요.'); process.exit(1); }

const readStdin = async () => {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 2 * 1024 * 1024) throw new Error('받아온 자료가 너무 큽니다 (2MB 넘음)');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
};

const partner = flag('partner');
if (!partner) { console.error('--partner 가 필요합니다 (klook / kkday / waug / tripcom / myrealtrip / yanolja).'); process.exit(1); }

let text;
try { text = file === '-' ? await readStdin() : fs.readFileSync(file, 'utf8'); }
catch (error) { console.error(error.message); process.exit(1); }

let incoming;
try { incoming = JSON.parse(text); } catch { console.error('JSON 을 읽지 못했습니다.'); process.exit(1); }
const list = Array.isArray(incoming) ? incoming : incoming.items ?? [];

const normalized = normalizeBrowserBatch(list, { partner });
const dropped = list.length - normalized.length;

// 한 건도 못 쓰면 기존 목록을 건드리지 않는다
if (!normalized.length) {
  console.log(JSON.stringify({ mode: 'catalog_ingest_browser', saved: 0, received: list.length, dropped,
    note: '쓸 수 있는 것이 없어 기존 목록을 건드리지 않았습니다 (이름이나 상품번호가 없는 자료)' }, null, 1));
  process.exit(1);
}

const context = {
  country: flag('country') ?? null,
  city: flag('city') ?? null,
  category: flag('category') ?? null,
  keyword: flag('keyword') ?? null,
  // 이건 권한 증빙이 아니라 '어디서 봤는지'다. 화면을 보는 것과, 그 값을 우리 사이트에
  // 다시 싣는 것은 다른 문제다. 저장은 여기서 막지 않고(사람이 자기 화면을 본 것이므로),
  // 재게시는 뒤 단계에서 사람이 판단한다 — 배치가 비공개 초안으로만 저장하고,
  // 공개는 사람이 손으로 하기 때문이다.
  authorizationReference: null,
  source: 'browser',
};

const items = normalized.map((r) => toCatalogItem(r, context)).filter(Boolean);
// 변환까지 끝났는데 0건이면 기존 목록을 건드리지 않는다
if (!items.length) {
  console.log(JSON.stringify({ mode: 'catalog_ingest_browser', saved: 0, received: list.length,
    note: '목록에 넣을 수 있는 것이 없어 기존 목록을 건드리지 않았습니다' }, null, 1));
  process.exit(1);
}
const catalog = readCatalog(DATA_DIR);
const before = Object.keys(catalog.items).length;
const summary = mergeIntoCatalog(catalog, items);
const saved = DRY ? null : writeCatalog(DATA_DIR, catalog);

console.log(JSON.stringify({
  mode: 'catalog_ingest_browser',
  dryRun: DRY,
  partner,
  context: { ...context, authorizationReference: undefined },
  received: list.length,
  usable: items.length,
  dropped,
  summary,
  catalogBefore: before,
  catalogAfter: Object.keys(catalog.items).length,
  savedTo: saved,
  ...(dropped ? { note: `${dropped}건은 이름이나 상품번호가 없어 버렸습니다 (값을 임의로 만들지 않습니다)` } : {}),
}, null, 1));
