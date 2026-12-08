// 검증 대기(review:'pending') 판매처가 손님에게 새어 나가지 않는지 검사. 네트워크 없이 돈다.
//   node scripts/check-partner-review.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// 진짜 서버를 임시 데이터 폴더로 띄워서 검사한다 (운영 데이터는 건드리지 않는다)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-review-'));
const PORT = 3199;

const product = {
  id: '900001',
  name: '검사용 상품',
  isAvailable: true,
  description: '검사용 상품입니다. 여러 판매처 가격을 비교해보세요.',
  images: ['https://example.com/photo.jpg'],   // 서버가 공개 상품에 사진을 요구한다
  categories: ['티켓/입장권'],
  locations: ['일본', '오사카'],
  partnerLinks: [
    { partner: 'KLOOK', url: 'https://www.klook.com/ko/activity/1-x/?aid=65706', source: 'manual', price: 30000, priceCurrency: 'KRW', priceConditions: '판매처 표시 가격', priceCheckedAt: '2026-12-01T00:00:00.000Z' },
    { partner: '와그', url: 'https://www.waug.com/ko/activities/103594', source: 'manual', price: 1512, priceCurrency: 'KRW', priceConditions: '판매처 표시 가격', priceCheckedAt: '2026-12-01T00:00:00.000Z', review: 'pending', note: '제휴 링크 미변환' },
  ],
};
fs.writeFileSync(path.join(dir, 'products.json'), JSON.stringify([product], null, 2));
fs.writeFileSync(path.join(dir, 'categories.json'), JSON.stringify({ mainCategories: ['티켓/입장권'], subCategories: [] }, null, 2));
fs.writeFileSync(path.join(dir, 'locations.json'), JSON.stringify({ countries: [{ id: 'c1', name: '일본' }], regions: [{ id: 'r1', name: '오사카', countryId: 'c1' }] }, null, 2));
fs.writeFileSync(path.join(dir, 'counter.json'), JSON.stringify({ lastId: 900001 }, null, 2));

const entry = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/index.js');
const server = spawn(process.execPath, [entry], {
  env: { ...process.env, DATA_DIR: dir, ADMIN_API_KEY: 'test-key', PORT: String(PORT), PUBLIC_API_URL: `http://127.0.0.1:${PORT}`, CORS_ORIGIN: 'http://localhost' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let logs = '';
server.stdout.on('data', (d) => { logs += d; });
server.stderr.on('data', (d) => { logs += d; });
const base = `http://127.0.0.1:${PORT}/api`;
// 뜰 때까지 기다린다
for (let i = 0; i < 60; i++) {
  try { if ((await fetch(`${base}/products`)).ok) break; } catch {}
  await new Promise((r) => setTimeout(r, 250));
  if (i === 59) { console.error(logs); throw new Error('서버가 뜨지 않았습니다'); }
}
const done = (ok) => { server.kill(); fs.rmSync(dir, { recursive: true, force: true }); if (!ok) console.error(logs); };
process.on('uncaughtException', (e) => { done(false); throw e; });
const get = async (p, admin) => (await fetch(base + p, admin ? { headers: { 'X-Admin-Key': 'test-key' } } : undefined)).json();

// ① 손님 응답에서 검증 대기 판매처가 빠진다
{
  const list = await get('/products');
  const p = (list.products ?? list).find((x) => String(x.id) === '900001');
  const partners = (p.partnerLinks || []).map((l) => l.partner);
  assert.deepEqual(partners, ['KLOOK'], '검증 대기 판매처가 손님 응답에 나오면 안 된다');
  assert.ok(!JSON.stringify(p).includes('waug.com'), '검증 대기 판매처의 주소가 새면 안 된다');
  assert.ok(!JSON.stringify(p).includes('1512'), '검증 대기 판매처의 가격이 새면 안 된다');
}

// ② 관리자에게는 보인다
{
  const one = await get('/products/900001', true);
  const partners = (one.partnerLinks || []).map((l) => l.partner);
  assert.ok(partners.includes('와그'), '관리실에서는 검증 대기 판매처가 보여야 한다');
  const waug = one.partnerLinks.find((l) => l.partner === '와그');
  assert.equal(waug.review, 'pending');
  assert.equal(waug.note, '제휴 링크 미변환');
}

// ③ 저장할 때 검증 상태가 지켜진다 — 판매처만 다시 보내도 'pending' 이 풀리면 안 된다
{
  const cur = await get('/products/900001', true);
  const body = {
    ...cur,
    partnerLinks: cur.partnerLinks.map((l) => ({ partner: l.partner, url: l.url, source: l.source })), // review 를 안 보냄
  };
  const res = await fetch(`${base}/products/900001`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Admin-Key': 'test-key' }, body: JSON.stringify(body),
  });
  assert.ok(res.ok, `저장 실패 ${res.status} ${await res.text()}`);
  const after = await get('/products/900001', true);
  const waug = after.partnerLinks.find((l) => l.partner === '와그');
  assert.equal(waug.review, 'pending', 'review 를 안 보냈는데 검증 대기가 풀렸다');
  const pub = (await get('/products')).find?.((x) => String(x.id) === '900001') ?? ((await get('/products')).products || []).find((x) => String(x.id) === '900001');
  assert.deepEqual((pub.partnerLinks || []).map((l) => l.partner), ['KLOOK'], '저장 뒤에도 손님에게는 안 보여야 한다');
}

// ④ 승인하면 손님에게 보인다
{
  const cur = await get('/products/900001', true);
  const body = {
    ...cur,
    partnerLinks: cur.partnerLinks.map((l) => (l.partner === '와그' ? { ...l, review: 'approved' } : l)),
  };
  const res = await fetch(`${base}/products/900001`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Admin-Key': 'test-key' }, body: JSON.stringify(body),
  });
  assert.ok(res.ok, `승인 저장 실패 ${res.status} ${await res.text()}`);
  const list = await get('/products');
  const p = (list.products ?? list).find((x) => String(x.id) === '900001');
  assert.ok((p.partnerLinks || []).some((l) => l.partner === '와그'), '승인했으면 손님에게 보여야 한다');
}

// ⑤ 검증 대기뿐인 상품은 '예약 가능'으로 보이지 않는다
{
  const only = { ...product, id: '900002', partnerLinks: [{ ...product.partnerLinks[1] }] };
  const list = JSON.parse(fs.readFileSync(path.join(dir, 'products.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'products.json'), JSON.stringify([...list, only], null, 2));
  const res = await get('/products');
  const p = (res.products ?? res).find((x) => String(x.id) === '900002');
  if (p) {
    assert.deepEqual(p.partnerLinks || [], [], '검증 대기뿐이면 판매처가 하나도 안 보여야 한다');
    assert.notEqual(p.bookable, 'available', '검증 대기뿐인데 예약 가능으로 보이면 안 된다');
  }
}

done(true);
console.log('OK — 검증 대기 판매처 5가지 경우 모두 통과');
