// catalog-verify.mjs 를 진짜로 실행해서 확인한다.
// 코덱스 2차 검수(2026-12-09)가 "브라우저 경로와 옛 가격 글자 혼합을 잡는 검사가 없다"
// 고 지적한 자리다. 판매처에 요청하지 않는 경우만 다룬다 (대기로 끝나는 길).
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const here = path.dirname(new URL(import.meta.url).pathname);
const script = path.join(here, '..', 'scripts', 'catalog-verify.mjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-'));
const now = () => new Date().toISOString();

const base = () => ({
  partner: 'kkday',
  originalUrl: 'https://www.kkday.com/ko/product/591701',
  externalId: '591701',
  name: '로마 콜로세움 입장권', country: '이탈리아', region: '로마', category: '티켓/입장권',
  // 쌓아 둔 옛 값 — 새 가격과 섞이면 안 된다
  price: 17604, priceCurrency: 'KRW', priceCheckedAt: '2026-11-01T00:00:00Z',
  priceDisplay: '17,604원부터', fromPrice: true, observedVia: 'browser',
  liveFromBrowser: {
    url: 'https://www.kkday.com/ko/product/591701', sellerProductId: '591701',
    price: 139891, currency: 'KRW', fromPrice: true, priceDisplay: '139,891원부터',
    statedAvailability: 'InStock', checkedAt: now(),
  },
  linkFromBrowser: {
    openedUrl: 'https://www.kkday.com/ko/product/591701?cid=19400',
    resolvedUrl: 'https://www.kkday.com/ko/product/591701?cid=19400',
  },
});

const run = (observation) => {
  const file = path.join(dir, `${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(file, JSON.stringify({ observations: [observation] }), 'utf8');
  let out = '';
  try { out = execFileSync(process.execPath, [script, file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (error) { out = error.stdout || '{"observations":[]}'; }
  const verified = JSON.parse(out).observations;
  const pendFile = file.replace(/\.json$/, '') + '.pending.json';
  const pending = fs.existsSync(pendFile) ? JSON.parse(fs.readFileSync(pendFile, 'utf8')).pending : [];
  return { verified, pending };
};

test('옛 가격 글자가 새 가격과 섞이지 않는다 (고객 화면에 보이는 값)', () => {
  const { verified } = run(base());
  assert.equal(verified.length, 1);
  const v = verified[0];
  assert.equal(v.price, 139891);
  assert.equal(v.priceDisplay, '139,891원부터', '옛 "17,604원부터" 가 남으면 고객이 틀린 값을 본다');
  assert.equal(v.priceConditions, '판매처 표시 최저가 (옵션에 따라 올라감)');
});

test('브라우저 값은 사람 주장으로 표시한다', () => {
  const v = run(base()).verified[0];
  assert.equal(v.evidence, 'human_reported');
  assert.equal(v.detailCheckedVia, 'browser');
  assert.equal(v.linkCheckedVia, 'browser');
});

test('주장을 지어내면 막힌다', () => {
  const cases = [
    ['제휴 주소가 아닌 원본을 열었다고 함', (o) => { o.linkFromBrowser.openedUrl = o.originalUrl; }, 'browser_link_not_the_affiliate_url'],
    ['다른 상품을 보고 적음', (o) => { o.liveFromBrowser.url = 'https://www.kkday.com/ko/product/999999'; }, 'browser_detail_url_mismatch'],
    ['상품번호를 안 적음', (o) => { delete o.liveFromBrowser.sellerProductId; }, 'browser_detail_id_missing'],
    ['다른 상품번호를 적음', (o) => { o.liveFromBrowser.sellerProductId = '999999'; }, 'product_id_mismatch'],
    ['미래 시각', (o) => { o.liveFromBrowser.checkedAt = new Date(Date.now() + 3600000).toISOString(); }, 'browser_detail_time_invalid'],
    ['오래된 값', (o) => { o.liveFromBrowser.checkedAt = '2026-12-01T00:00:00Z'; }, 'browser_detail_stale'],
    ['닿은 곳이 다른 상품', (o) => { o.linkFromBrowser.resolvedUrl = 'https://www.kkday.com/ko/product/999999'; }, 'affiliate_destination_unverified'],
  ];
  for (const [label, mutate, expected] of cases) {
    const o = base(); mutate(o);
    const { verified, pending } = run(o);
    assert.equal(verified.length, 0, `${label}: 통과하면 안 된다`);
    assert.equal(pending[0]?.verifyStatus, expected, label);
  }
});

test('주소가 깨져 있어도 그 한 건만 대기하고 전체가 멈추지 않는다', () => {
  const o = base(); o.originalUrl = '엉터리주소';
  const { verified, pending } = run(o);
  assert.equal(verified.length, 0);
  assert.equal(pending.length, 1);
});

test('상세를 아예 안 적으면 통과시키지 않는다', () => {
  const o = base(); delete o.liveFromBrowser;
  const { verified, pending } = run(o);
  assert.equal(verified.length, 0);
  assert.equal(pending[0].verifyStatus, 'detail_check_skipped');
});

test('와그·트립닷컴은 대시보드로 보낸다', () => {
  for (const [partner, url] of [['waug', 'https://www.waug.com/ko/activities/103594'], ['tripcom', 'https://kr.trip.com/things-to-do/detail/61779269']]) {
    const o = { ...base(), partner, originalUrl: url, externalId: '1' };
    o.liveFromBrowser = { ...o.liveFromBrowser, url, sellerProductId: '1' };
    const { verified, pending } = run(o);
    assert.equal(verified.length, 0, partner);
    assert.equal(pending[0].verifyStatus, 'needs_dashboard', partner);
  }
});

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
