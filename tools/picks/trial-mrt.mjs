// 마이리얼트립 투어 옵션 가격 읽기 시험. 운영 서버의 관리자 조회 기능(GET)만 쓴다. 등록·수정은 하지 않는다.
// 서버가 "오늘 + 7일" 가격을 돌려준다. 로그가 공개라 가격과 옵션 이름만 찍는다.
const BASE = process.env.API_BASE_URL;
const KEY = process.env.ADMIN_API_KEY;
if (!KEY) {
  console.error('ADMIN_API_KEY 가 비어 있습니다 (main 에서만 쓸 수 있습니다).');
  process.exit(1);
}
const IDS = [3441574, 3441578, 3441573, 3441585, 3441579, 3441583, 3441088, 3442348, 3442336, 3442346, 3456594, 3522455, 3456608, 3456596, 3456595, 3456601, 3444367, 3914610, 3848253, 3149962, 3149960, 3149982, 3149971];
const get = async (path, id) => {
  const r = await fetch(`${BASE}/admin/${path}?partner=myrealtrip&externalId=${id}`, { headers: { 'x-admin-key': KEY }, signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${r.status} ${j.error || ''}`);
  return j;
};
console.log(`날짜 ${new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)}`);
let failed = 0;
for (const id of IDS) {
  try {
    const { options } = await get('partner-options', id);
    console.log(`MROW ${JSON.stringify({ id, options })}`);
    if (id === IDS[0]) {
      const { detail } = await get('partner-detail', id);
      const money = {};
      const walk = (o, p) => { if (o && typeof o === 'object') Object.entries(o).forEach(([k, v]) => walk(v, `${p}.${k}`)); else if (/price|discount|coupon/i.test(p)) money[p.slice(1)] = String(o).slice(0, 80); };
      walk(detail, '');
      console.log(`가격 항목 ${JSON.stringify(money)}`);
    }
  } catch (e) {
    failed++;
    console.log(`실패 ${id} ${e.message}`);
    if (/^(401|403)/.test(e.message)) break;
  }
  await new Promise((r) => setTimeout(r, 400));
}
if (failed) process.exitCode = 1;
