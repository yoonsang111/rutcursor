// 목록 저장소와 로컬 검색 검사. 네트워크를 쓰지 않는다.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { readCatalog, writeCatalog, toCatalogItem, mergeIntoCatalog, searchCatalog, itemKey, catalogPath } from '../src/productCatalog.js';

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ts-catalog-'));
const collected = (over = {}) => ({
  partner: 'klook', url: 'https://www.klook.com/ko/activity/12345-colosseum/',
  name: '로마 콜로세움 입장권', sellerProductId: '12345', price: 45000, currency: 'KRW',
  statedAvailability: 'InStock', imageUrls: ['https://www.klook.com/a.jpg'],
  status: 'review_pending', checkedAt: '2026-12-09T00:00:00.000Z', ...over,
});

test('검증 대기 자료만 목록에 넣는다', () => {
  assert.ok(toCatalogItem(collected()));
  // 수집기가 멈췄거나 상품을 특정하지 못한 것은 넣지 않는다
  assert.equal(toCatalogItem(collected({ status: 'stopped' })), null);
  assert.equal(toCatalogItem(collected({ status: 'no_unambiguous_product' })), null);
  assert.equal(toCatalogItem(collected({ name: undefined })), null);
});

test('가격을 확인하지 못했으면 비워 둔다 (임의로 만들지 않는다)', () => {
  const item = toCatalogItem(collected({ price: undefined, currency: undefined }));
  assert.equal(item.price, null);
  assert.equal(item.currency, null);
});

test('열쇠는 판매처+상품번호, 번호가 없으면 주소', () => {
  assert.equal(itemKey({ partner: 'klook', sellerProductId: '12345' }), 'klook:id:12345');
  assert.equal(itemKey({ partner: 'klook', url: 'https://x/y' }), 'klook:url:https://x/y');
  assert.equal(itemKey({ partner: '', url: 'https://x/y' }), null);
});

test('같은 상품을 다시 넣어도 늘어나지 않고, 가격이 바뀌면 이력을 남긴다', () => {
  const catalog = { version: 1, updatedAt: null, items: {} };
  const ctx = { country: '이탈리아', city: '로마', category: '티켓/입장권', keyword: '콜로세움' };
  const a = mergeIntoCatalog(catalog, [toCatalogItem(collected(), ctx)]);
  assert.deepEqual([a.새로, a.갱신, a.그대로], [1, 0, 0]);

  const b = mergeIntoCatalog(catalog, [toCatalogItem(collected(), ctx)]);
  assert.deepEqual([b.새로, b.갱신, b.그대로], [0, 0, 1]);
  assert.equal(Object.keys(catalog.items).length, 1, '같은 상품이 두 번 쌓이면 안 된다');

  const c = mergeIntoCatalog(catalog, [toCatalogItem(collected({ price: 47000, checkedAt: '2026-12-10T00:00:00.000Z' }), ctx)]);
  assert.deepEqual([c.새로, c.갱신], [0, 1]);
  const saved = catalog.items['klook:id:12345'];
  assert.equal(saved.price, 47000);
  assert.deepEqual(saved.priceHistory, [{ at: '2026-12-09T00:00:00.000Z', price: 45000, currency: 'KRW' }]);
  assert.equal(saved.firstSeenAt, '2026-12-09T00:00:00.000Z', '처음 본 시각은 그대로 둔다');
});

test('지역·분류는 이번에 안 넣으면 예전 값을 지킨다', () => {
  const catalog = { version: 1, updatedAt: null, items: {} };
  mergeIntoCatalog(catalog, [toCatalogItem(collected(), { country: '이탈리아', city: '로마' })]);
  mergeIntoCatalog(catalog, [toCatalogItem(collected(), {})]);
  const saved = catalog.items['klook:id:12345'];
  assert.equal(saved.country, '이탈리아');
  assert.equal(saved.city, '로마');
});

test('검색어·판매처·지역으로 걸러내고 개수를 지킨다', () => {
  const catalog = { version: 1, updatedAt: null, items: {} };
  const rome = { country: '이탈리아', city: '로마', category: '티켓/입장권' };
  mergeIntoCatalog(catalog, [
    toCatalogItem(collected(), rome),
    toCatalogItem(collected({ sellerProductId: '2', name: '로마 바티칸 박물관 입장권' }), rome),
    toCatalogItem(collected({ sellerProductId: '3', name: '로마 콜로세움 지하 투어', partner: 'kkday', url: 'https://www.kkday.com/ko/product/3-x' }), rome),
    toCatalogItem(collected({ sellerProductId: '4', name: '파리 루브르 입장권' }), { country: '프랑스', city: '파리' }),
  ]);
  assert.equal(Object.keys(catalog.items).length, 4);

  const colosseum = searchCatalog(catalog, { query: '콜로세움' });
  assert.ok(colosseum.length >= 2 && colosseum.every((r) => r.name.includes('콜로세움')));

  assert.deepEqual(searchCatalog(catalog, { query: '콜로세움', partner: 'kkday' }).map((r) => r.sellerProductId), ['3']);
  assert.equal(searchCatalog(catalog, { city: '파리' }).length, 1);
  assert.equal(searchCatalog(catalog, { query: '로마', limit: 1 }).length, 1, '개수 지정을 지켜야 한다');
  assert.equal(searchCatalog(catalog, { query: '전혀없는말' }).length, 0);
});

test('검색 결과에는 다음 단계에 필요한 것만 담는다', () => {
  const catalog = { version: 1, updatedAt: null, items: {} };
  mergeIntoCatalog(catalog, [toCatalogItem(collected(), { country: '이탈리아', city: '로마' })]);
  const [row] = searchCatalog(catalog, { query: '콜로세움' });
  assert.deepEqual(Object.keys(row).sort(), [
    'category', 'checkedAt', 'city', 'country', 'currency', 'key', 'name',
    'partner', 'price', 'score', 'sellerProductId', 'statedAvailability', 'url',
  ]);
  // 사진 주소·수집 근거 같은 큰 값은 검색 결과에 넣지 않는다 (읽는 양을 줄이는 게 목적)
  assert.equal(row.imageUrls, undefined);
});

test('파일로 저장하고 다시 읽어도 같다', () => {
  const dir = tmpDir();
  try {
    const catalog = { version: 1, updatedAt: null, items: {} };
    mergeIntoCatalog(catalog, [toCatalogItem(collected(), { city: '로마' })]);
    writeCatalog(dir, catalog);
    const again = readCatalog(dir);
    assert.equal(Object.keys(again.items).length, 1);
    assert.equal(again.items['klook:id:12345'].name, '로마 콜로세움 입장권');
    assert.ok(again.updatedAt, '저장 시각이 남아야 한다');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('목록 파일이 깨져 있으면 빈 값으로 넘어가지 않고 멈춘다', () => {
  const dir = tmpDir();
  try {
    fs.mkdirSync(path.join(dir, 'cache'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'cache', 'partner-catalog.json'), '{"items": 3}', 'utf8');
    assert.throws(() => readCatalog(dir), /형식이 올바르지 않습니다/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('없는 파일을 읽으면 빈 목록을 돌려준다', () => {
  const dir = tmpDir();
  try {
    const c = readCatalog(dir);
    assert.deepEqual(c.items, {});
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ── 코덱스 검수(2026-12-09)에서 빠져 있던 사례 ─────────────────────────────
test('"부터" 표시와 출처를 잃지 않는다 — 옵션 가격이 대표가로 실리면 안 된다', () => {
  const it = toCatalogItem({
    partner: 'kkday', url: 'https://www.kkday.com/ko/product/1', name: '패스',
    sellerProductId: '1', price: 17604, currency: 'KRW', fromPrice: true,
    priceDisplay: '17,604원부터', source: 'browser', status: 'review_pending',
  }, {});
  assert.equal(it.fromPrice, true);
  assert.equal(it.priceDisplay, '17,604원부터');
  assert.equal(it.source, 'browser');
});

test('검색어를 줬는데 쓸 수 있는 낱말이 없으면 전체를 돌려주지 않는다', () => {
  const catalog = { items: { a: { key: 'a', partner: 'kkday', name: '로마 콜로세움 입장권', price: 1, currency: 'KRW' } } };
  // 한 글자는 낱말로 안 친다 → 예전에는 전체가 맞춤 100% 로 나왔다
  assert.throws(() => searchCatalog(catalog, { query: '로' }), /너무 짧/);
  // 검색어를 아예 안 준 것(지역만 보기)은 그대로 전체를 돌려준다
  assert.equal(searchCatalog(catalog, { query: '' }).length, 1);
});

test('목록 파일이 배열이면 받지 않는다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-arr-'));
  fs.mkdirSync(path.join(dir, 'cache'), { recursive: true });
  fs.writeFileSync(catalogPath(dir), JSON.stringify({ items: [] }), 'utf8');
  assert.throws(() => readCatalog(dir), /형식이 올바르지 않습니다/);
  fs.writeFileSync(catalogPath(dir), JSON.stringify([1, 2]), 'utf8');
  assert.throws(() => readCatalog(dir), /형식이 올바르지 않습니다/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('검색 결과에 열쇠가 담긴다 — 상품번호가 없는 것끼리 섞이지 않게', () => {
  // 코덱스 3차 검수: 판매처+상품번호로 다시 찾으면 번호가 null 인 것 둘이 섞인다.
  const mk = (url, name) => toCatalogItem(
    { partner: 'waug', url, name, sellerProductId: null, status: 'review_pending' },
    { city: '로마', category: '티켓/입장권' });
  const catalog = { items: {} };
  mergeIntoCatalog(catalog, [mk('https://www.waug.com/a', '로마 콜로세움 입장권 가'), mk('https://www.waug.com/b', '로마 콜로세움 입장권 나')]);
  const rows = searchCatalog(catalog, { query: '콜로세움 입장권', limit: 5 });
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].key, rows[1].key, '열쇠가 서로 달라야 한다');
  for (const r of rows) {
    assert.ok(r.key, '검색 결과에 열쇠가 있어야 한다');
    assert.equal(Object.values(catalog.items).find((it) => it.key === r.key).name, r.name, '열쇠로 찾으면 같은 상품이어야 한다');
  }
});

test('진짜로 동시에 써도 파일이 깨지지 않는다 (별도 프로세스 8개)', async () => {
  // 코덱스 2차 검수(2026-12-09): 앞선 검사는 같은 프로세스에서 순서대로 불렀을 뿐이라
  // 고치기 전 코드에서도 통과했다. 실제로 프로세스를 겹쳐 돌린다.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-race-'));
  const here = path.dirname(new URL(import.meta.url).pathname);
  const src = JSON.stringify(path.join(here, '..', 'src', 'productCatalog.js'));
  const code = (i) => `import { writeCatalog } from ${src};
const big = { key: 'k${i}', name: '가'.repeat(20000) };
for (let n = 0; n < 40; n += 1) writeCatalog(${JSON.stringify(dir)}, { items: { ['k${i}_' + n]: big } });`;
  await Promise.all(Array.from({ length: 8 }, (_, i) =>
    new Promise((done, fail) => {
      const child = spawn(process.execPath, ['--input-type=module', '-e', code(i)], { stdio: 'ignore' });
      child.on('exit', (c) => (c === 0 ? done() : fail(new Error('쓰기 프로세스가 실패했습니다: ' + c))));
    })));
  // 깨졌으면 여기서 던진다. 마지막에 쓴 쪽이 이기는 것은 알려진 한계라 개수는 따지지 않는다.
  const after = readCatalog(dir);
  assert.equal(typeof after.items, 'object');
  assert.equal(fs.readdirSync(path.join(dir, 'cache')).filter((f) => f.endsWith('.tmp')).length, 0, '임시 파일이 남으면 안 된다');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('검색 CLI가 고른 상품과 배치 CLI의 상품이 같다', () => {
  const dir = tmpDir();
  try {
    const catalog = {items:{}};
    const ctx = {country:'이탈리아', city:'로마', category:'티켓'};
    mergeIntoCatalog(catalog, [toCatalogItem(collected({partner:'waug', sellerProductId:null, url:'https://www.waug.com/a', name:'로마 콜로세움 투어'}),ctx), toCatalogItem(collected({partner:'waug', sellerProductId:null, url:'https://www.waug.com/b', name:'로마 콜로세움 입장권'}),ctx)]);
    writeCatalog(dir,catalog);
    const env = {...process.env, DATA_DIR:dir, JSON:'1'};
    const root = path.join(path.dirname(new URL(import.meta.url).pathname),'..');
    const search = JSON.parse(execFileSync(process.execPath,[path.join(root,'scripts/catalog-search.mjs'),'콜로세움 입장권','--limit','1'],{env,encoding:'utf8'}));
    let output; try { output = execFileSync(process.execPath,[process.env.TEST_BATCH_SCRIPT || path.join(root,'scripts/catalog-to-batch.mjs'),'--search','콜로세움 입장권','--limit','1'],{env,encoding:'utf8',stdio:['ignore','pipe','pipe']}); } catch (e) { output = e.stdout; }
    const batch = JSON.parse(output);
    assert.equal(batch.observations[0].originalUrl, search.results[0].url);
    assert.equal(batch.observations[0].name, search.results[0].name);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});

// 제휴 링크가 보관함을 건너오지 못해 등록이 전부 막혔다 (5건 중 4건).
// 칸이 아예 없어서, 코덱스가 발급해도 전달할 자리가 없었다.
test('제휴 링크 세 칸이 보관함을 건너간다', () => {
  const item = toCatalogItem({
    status: 'review_pending', partner: 'klook', sellerProductId: '1324',
    name: '콜로세움 입장권', url: 'https://www.klook.com/ko/activity/1324-x/',
    affiliateUrl: 'https://www.klook.com/ko/activity/1324-x/?aid=65706',
    resolvedUrl: 'https://www.klook.com/ko/activity/1324-x/',
    affiliateIssuer: 'parameter',
  }, {});
  assert.equal(item.affiliateUrl, 'https://www.klook.com/ko/activity/1324-x/?aid=65706');
  assert.equal(item.resolvedUrl, 'https://www.klook.com/ko/activity/1324-x/');
  assert.equal(item.affiliateIssuer, 'parameter');
});

// 못 받았으면 비워 둔다. 원본 주소로 대신 채우면 수수료가 안 붙는 링크를
// 붙여 놓고 붙은 줄 알게 된다.
test('제휴 링크를 못 받으면 빈 채로 둔다', () => {
  const item = toCatalogItem({
    status: 'review_pending', partner: 'waug', sellerProductId: '122631',
    name: '콜로세움 통합권', url: 'https://www.waug.com/ko/activities/122631',
  }, {});
  assert.equal(item.affiliateUrl, null);
  assert.equal(item.resolvedUrl, null);
  assert.equal(item.affiliateIssuer, null);
});
