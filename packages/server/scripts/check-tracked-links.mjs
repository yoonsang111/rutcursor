// 제휴 링크 변환 규칙 검사. 네트워크를 쓰지 않는다.
//   node scripts/check-tracked-links.mjs
import assert from 'node:assert/strict';
import { getPartnerIntegration } from '../src/integrations/index.js';

const link = async (key, url) => (await getPartnerIntegration(key).createTrackedLink(url));

// ── KLOOK: ?aid 를 붙이고, 트래킹 안 되는 s.klook.com 은 www 로 바꾼다 ─────
{
  const u = new URL(await link('klook', 'https://www.klook.com/ko/activity/892-usj-ticket-osaka/'));
  assert.equal(u.searchParams.get('aid'), '65706');
  const s = new URL(await link('klook', 'https://s.klook.com/ko/activity/892-usj/'));
  assert.equal(s.hostname, 'www.klook.com', 's.klook.com 은 트래킹되지 않아 www 로 바꿔야 한다');
}

// ── KKday ───────────────────────────────────────────────────────────────────
{
  const u = new URL(await link('kkday', 'https://www.kkday.com/ko/product/18618-usj-express'));
  assert.equal(u.searchParams.get('cid'), '19400');
}

// ── GetYourGuide ────────────────────────────────────────────────────────────
{
  const u = new URL(await link('getyourguide', 'https://www.getyourguide.com/milan-l139/bernina-t228559/'));
  assert.equal(u.searchParams.get('partner_id'), 'VJL0VMO');
  assert.equal(u.searchParams.get('utm_medium'), 'online_publisher');
  // 이미 발급된 단축 링크는 그대로 둔다 (우리가 만들 수 없는 값이라 건드리면 깨진다)
  assert.equal(await link('getyourguide', 'https://gyg.me/5RuLB92e'), 'https://gyg.me/5RuLB92e');
}

// ── 트립닷컴 ────────────────────────────────────────────────────────────────
{
  const u = new URL(await link('tripcom', 'https://kr.trip.com/travel-guide/attraction/osaka/usj-81012'));
  assert.equal(u.searchParams.get('Allianceid'), '5017790');
  assert.equal(u.searchParams.get('SID'), '92571095');
  // 운영 링크에 이미 붙어 있는 trip_sub3 같은 값은 지우지 않는다
  const keep = new URL(await link('tripcom', 'https://kr.trip.com/x?Allianceid=5017790&SID=92571095&trip_sub3=D6076632'));
  assert.equal(keep.searchParams.get('trip_sub3'), 'D6076632');
}

// ── 공통: 원래 주소의 다른 파라미터와 경로를 잃지 않는다 ────────────────────
for (const [key, url] of [
  ['klook', 'https://www.klook.com/ko/activity/892-x/?spm=abc&date=2026-01-01'],
  ['kkday', 'https://www.kkday.com/ko/product/18618-x?lang=ko'],
  ['getyourguide', 'https://www.getyourguide.com/x-l1/y-t2/?ranking_uuid=zz'],
  ['tripcom', 'https://kr.trip.com/x?curr=KRW'],
]) {
  const before = new URL(url);
  const after = new URL(await link(key, url));
  assert.equal(after.pathname, before.pathname, `${key}: 경로가 바뀌면 안 된다`);
  for (const [k, v] of before.searchParams) {
    assert.equal(after.searchParams.get(k), v, `${key}: 원래 파라미터 ${k} 를 잃으면 안 된다`);
  }
}

console.log('OK — 링크 변환 4개 파트너, 원래 주소 보존까지 통과');
