// 같은 날짜의 성인 요금 읽기. 목록의 "부터" 가격은 유아 요금 + 앱 쿠폰인 경우가 있어 비교에 못 쓴다 (2026-12-24 와그·여기어때).
// 화면이 날짜를 고를 때 받아 오는 옵션 데이터를 읽는다. 예약·결제·장바구니는 누르지 않는다.
// 와그·여기어때는 전체를 읽고, 마이리얼트립·줌줌투어·NOL 은 옵션 데이터가 어디에 있는지 1개씩 살펴본다.
import { openPage } from './browser.mjs';

const DATES = ['2027-01-19', '2027-01-20', '2027-01-21', '2027-01-23']; // 앞에서부터, 판매하는 첫 날짜
const WAUG = [137656, 123865, 135439, 153676, 134756, 124942, 137248, 137475, 134627, 155406, 155410, 149664, 128971, 128995, 128752, 128748, 141378, 153044, 153010, 109449, 102891, 140163, 140172, 154840, 154835, 139573, 147369, 133558, 146131, 110592, 115605];
const YEOGI = [2838, 2500, 2493, 2489, 2491, 42, 40, 1509, 1478, 1523, 1211, 1060, 1136, 1221, 1219, 3832, 3815, 3831, 3837, 3834, 3833, 3836, 131, 3861, 2684, 3862, 2807, 2759, 2808, 2707, 2699, 1337, 1344, 1319, 1439, 1443, 1458, 1464, 1426];
const line = (e) => String(e.message).split('\n')[0];
const session = await openPage();
const ctx = session.page.context();

const getJson = (page, url) => page.evaluate(async (u) => {
  const r = await fetch(u, { headers: { accept: 'application/json' } });
  return r.ok ? r.json() : { error: r.status };
}, url);
const ADULT = /성인|어른|대인|adult|1인|인원/i;

const waug = async () => {
  const page = await ctx.newPage();
  await page.goto(`https://www.waug.com/ko/activities/${WAUG[0]}`, { waitUntil: 'domcontentloaded' });
  for (const id of WAUG) {
    let row = null;
    for (const d of DATES) {
      const j = await getJson(page, `/universal/internal-api/v1/goods/${id}/calendar/${d}?locale=ko_KR&currency=KRW`).catch((e) => ({ error: line(e) }));
      const opts = (j.data?.optionList || []).map((o) => {
        const its = o.optionItemList || [];
        const a = its.find((i) => /성인|어른|대인|adult/i.test(i.optionItemName)) || its.find((i) => ADULT.test(i.optionItemName)) || its[0];
        return a && { name: o.optionName, who: a.optionItemName, price: Math.round(a.price), low: Math.min(...its.map((i) => Math.round(i.price))) };
      }).filter(Boolean);
      row = { site: '와그', id, date: d, opts, error: j.error };
      if (opts.length) break;
      await page.waitForTimeout(300);
    }
    console.log(`AROW ${JSON.stringify(row)}`);
    await page.waitForTimeout(300);
  }
  await page.close();
};
const yeogi = async () => {
  const page = await ctx.newPage();
  await page.goto('https://www.yeogi.com/experience', { waitUntil: 'domcontentloaded' });
  for (const id of YEOGI) {
    let row = null;
    for (const d of DATES) {
      const j = await getJson(page, `/experience/api/guide-tour/products/${id}/options?size=30&date=${d}&page=1`).catch((e) => ({ error: line(e) }));
      const types = j.data?.ticketTypes || [];
      const adult = types.find((t) => /성인|어른|대인/.test(t.optionItemName)) || types.find((t) => ADULT.test(t.optionItemName)) || types[0];
      const opts = (j.data?.skuGroups || []).flatMap((g) => (g.timeSlots || []).slice(0, 1).map((s) => {
        const a = (s.ticketPrices || []).find((p) => p.optionItemAgeUid === adult?.optionItemUid) || s.ticketPrices?.[0];
        return a && { name: g.skuGroupName, who: adult?.optionItemName, base: a.salePrice, disc: a.discountAmount, coupon: a.couponAmount, price: a.finalPrice };
      })).filter(Boolean);
      row = { site: '여기어때', id, date: d, opts, error: j.error };
      if (opts.length) break;
      await page.waitForTimeout(300);
    }
    console.log(`AROW ${JSON.stringify(row)}`);
    await page.waitForTimeout(300);
  }
  await page.close();
};
const probe = async (name, url) => {
  const page = await ctx.newPage();
  const calls = [];
  page.on('response', async (r) => {
    if (!/json/.test(r.headers()['content-type'] || '')) return;
    const t = await r.text().catch(() => '');
    if (/성인|option|price/i.test(t) && !/analytics|braze|amplitude|review/i.test(r.url())) calls.push({ u: `${r.request().method()} ${r.url()} ${(r.request().postData() || '').slice(0, 300)}`, t });
  });
  const out = [`\n◆ ${name} ${url}`];
  const lines = () => page.evaluate(() => document.body.innerText.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && l.length < 80));
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page.waitForTimeout(5000);
    const before = new Set(await lines());
    const opener = page.locator('button:visible, a:visible, [role="button"]:visible').filter({ hasText: /^\s*(옵션 ?선택(하기)?|날짜 ?선택(하기)?|상품 ?선택(하기)?|일정 ?선택|옵션 ?보기|날짜 및 인원 선택)\s*$/ });
    out.push(`여는 버튼 ${JSON.stringify((await opener.allInnerTexts()).slice(0, 5))}`);
    if (await opener.count()) {
      await opener.first().click({ timeout: 4000 });
      await page.waitForTimeout(3500);
    }
    out.push(`새 글자: ${(await lines()).filter((l) => !before.has(l)).slice(0, 50).join(' | ')}`);
    out.push(`성인 근처: ${((await page.evaluate(() => document.body.innerText)).match(/[^\n]*(?:\n[^\n]*){0,1}성인(?:[^\n]*\n){1,3}/g) || []).slice(0, 6).map((x) => x.replace(/\s+/g, ' ')).join(' ‖ ').slice(0, 900)}`);
    out.push(`버튼: ${[...new Set((await page.locator('button:visible').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim().slice(0, 25)))].filter(Boolean).slice(0, 45).join(' , ')}`);
    calls.sort((a, b) => /성인/.test(b.t) - /성인/.test(a.t));
    for (const c of calls.slice(0, 6)) out.push(`  응답 ${c.u.slice(0, 420)}\n     ${(/성인/.test(c.t) ? c.t.slice(Math.max(0, c.t.indexOf('성인') - 350), c.t.indexOf('성인') + 350) : c.t.slice(0, 250)).replace(/\s+/g, ' ')}`);
  } catch (e) {
    out.push(`실패 ${line(e)}`);
  }
  console.log(out.join('\n'));
  await page.close().catch(() => {});
};
try {
  const r = await Promise.allSettled([
    waug(), yeogi(),
    probe('마이리얼트립', 'https://experiences.myrealtrip.com/products/3441574'),
    probe('줌줌투어', 'https://www.zoomzoomtour.com/tour/15435'),
    probe('NOL', 'https://tour.yanolja.com/tna/products/05d9d3bf-a104-4575-9fa2-1f42f1a41acf'),
  ]);
  r.filter((x) => x.status === 'rejected').forEach((x) => console.log(`실패 ${line(x.reason)}`));
} finally {
  await session.close();
}
