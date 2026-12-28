// 같은 날짜의 성인 요금 읽기. 목록의 "부터" 가격은 유아 요금 + 앱 쿠폰인 경우가 있어 비교에 못 쓴다 (2026-12-24 와그·여기어때).
// 화면이 날짜를 고를 때 받아 오는 옵션 데이터를 읽는다. 예약·결제·장바구니는 누르지 않는다.
// 비교 가격 규칙(성인 1인, 쿠폰 적용 전)은 adult-price.mjs 한 곳에 있다.
import { openPage } from './browser.mjs';
import { waugAdult, yeogiAdult, zoomzoomAdult, nolAdult } from './adult-price.mjs';

const DATES = ['2027-01-19', '2027-01-20', '2027-01-21', '2027-01-23']; // 앞에서부터, 판매하는 첫 날짜
const WAUG = [137656, 123865, 135439, 153676, 134756, 124942, 137248, 137475, 134627, 155406, 155410, 149664, 128971, 128995, 128752, 128748, 141378, 153044, 153010, 109449, 102891, 140163, 140172, 154840, 154835, 139573, 147369, 133558, 146131, 110592, 115605];
const ZZ = [15435, 15488, 15519, 22111, 15656, 15926, 966, 970, 2683, 19693, 7472, 15196, 15547, 19104, 15195, 19107, 2298, 21041, 2780, 2347, 2409, 2900, 19109, 21319, 21584, 21228, 451, 450, 15918, 2865, 19255, 2860, 2856];
const NOL = ['05d9d3bf-a104-4575-9fa2-1f42f1a41acf', 'f492e498-8c6e-4b52-b0a2-f7303619ca03', '7c2b704e-4598-4f8f-996f-c48d86e25833', 'c2cf24f7-724e-474c-abb1-2d4cd1ded833', '111db4a1-a225-406f-90a8-b199cf4ff623', '@abc7f57e', '82f38299-4e79-4b54-816b-fa573c16b584', '16329cde-aa35-437f-a82a-07deac4467a1', '9bdca1d4-8c80-4777-b297-cbb751ec1fc7', 'a4615697-3c4c-4f4f-9bdc-afb05b3d3a56', '@faa65a64', '@dd7cb9cd', '@cae7f685', '@db83e678', '@6267d8ba', '@742c3bb4', '@bbbae10c'];
const YEOGI = [2838, 2500, 2493, 2489, 2491, 42, 40, 1509, 1478, 1523, 1211, 1060, 1136, 1221, 1219, 3832, 3815, 3831, 3837, 3834, 3833, 3836, 131, 3861, 2684, 3862, 2807, 2759, 2808, 2707, 2699, 1337, 1344, 1319, 1439, 1443, 1458, 1464, 1426];
const line = (e) => String(e.message).split('\n')[0];
const session = await openPage();
const ctx = session.page.context();

const getJson = (page, url) => page.evaluate(async (u) => {
  const r = await fetch(u, { headers: { accept: 'application/json' } });
  return r.ok ? r.json() : { error: r.status };
}, url);

const waug = async () => {
  const page = await ctx.newPage();
  await page.goto(`https://www.waug.com/ko/activities/${WAUG[0]}`, { waitUntil: 'domcontentloaded' });
  for (const id of WAUG) await dateLoop(page, '와그', id, { url: (d) => `/universal/internal-api/v1/goods/${id}/calendar/${d}?locale=ko_KR&currency=KRW`, parse: waugAdult });
  await page.close();
};
const yeogi = async () => {
  const page = await ctx.newPage();
  await page.goto('https://www.yeogi.com/experience', { waitUntil: 'domcontentloaded' });
  for (const id of YEOGI) await dateLoop(page, '여기어때', id, { url: (d) => `/experience/api/guide-tour/products/${id}/options?size=30&date=${d}&page=1`, parse: yeogiAdult });
  await page.close();
};
const dateLoop = async (page, site, id, load) => {
  let row = { site, id, opts: [] };
  for (const d of DATES) {
    try {
      const j = await getJson(page, load.url(d));
      row = { site, id, date: d, opts: load.parse(j), error: j.error };
      if (!row.opts.length && !j.error && d === DATES.at(-1)) row.raw = JSON.stringify(j).slice(0, 500);
    } catch (e) {
      row.error = line(e);
    }
    if (row.opts?.length) break;
    await page.waitForTimeout(300);
  }
  if (load.after) row.opts = await load.after(row.opts, row.date);
  console.log(`AROW ${JSON.stringify(row)}`);
  await page.waitForTimeout(300);
};
const zoomzoom = async () => {
  const page = await ctx.newPage();
  await page.goto('https://www.zoomzoomtour.com/tour/15435', { waitUntil: 'domcontentloaded' });
  for (const id of ZZ) {
    await dateLoop(page, '줌줌투어', id, {
      url: (d) => `/api/zoomzoom/product/${id}/price?date=${d}&currencyCode=KRW`,
      parse: zoomzoomAdult,
    });
  }
  await page.close();
};
const nol = async () => {
  const page = await ctx.newPage();
  const base = 'https://tour.yanolja.com/tna/products';
  // 앞 8자리만 아는 상품은 검색 화면에서 전체 번호를 찾는다
  const full = new Map();
  for (const q of ['시드니 포트스테판 투어', '시드니 블루마운틴 투어', '멜버른 필립아일랜드 투어', '찐투어']) {
    if (NOL.filter((n) => n[0] === '@').every((n) => full.has(n.slice(1)))) break;
    await page.goto(`${base}?keyword=${encodeURIComponent(q)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);
    for (let i = 0; i < 5; i++) { await page.mouse.wheel(0, 1800); await page.waitForTimeout(600); }
    for (const h of await page.evaluate(() => [...document.querySelectorAll('a[href*="/tna/products/"]')].map((a) => a.href))) {
      const m = h.match(/products\/([0-9a-f]{8})(-[0-9a-f-]{27})/);
      if (m) full.set(m[1], m[1] + m[2]);
    }
  }
  for (const n of NOL) {
    const id = n[0] === '@' ? full.get(n.slice(1)) : n;
    if (!id) { console.log(`AROW ${JSON.stringify({ site: 'NOL', id: n.slice(1), opts: [], error: '번호 못 찾음' })}`); continue; }
    await dateLoop(page, 'NOL', id.slice(0, 8), {
      url: (d) => `/tna/api/tour-api/tna-product/externals/products/${id}/sales/${d}`,
      parse: (j) => {
        return j.body?.items || [];
      },
      // 요금은 옵션 하나씩 따로 받아 온다
      after: async (items, d) => {
        const out = [];
        for (const it of items.slice(0, 7)) {
          const r = await getJson(page, `/tna/api/tour-api/tna-product/externals/v2/products/${id}/items/${it.id}?startDate=${d}&endDate=${d}&withDailyPrimaryPrice=false&date=${d}`).catch((e) => ({ error: line(e) }));
          const o = nolAdult(it.name, r);
          if (o) out.push(o);
          await page.waitForTimeout(250);
        }
        return out;
      },
    });
  }
  await page.close();
};
// 줌줌투어에서 성인 1명을 골랐을 때의 합계가 어느 가격인지, 마이리얼트립 옵션 화면을 예약 버튼 없이 열 수 있는지 확인
const check = async () => {
  const page = await ctx.newPage();
  try {
    await page.goto('https://www.zoomzoomtour.com/tour/15435', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(4000);
    await page.locator('button:visible').filter({ hasText: /^\s*옵션 선택하기\s*$/ }).first().click({ timeout: 5000 });
    await page.waitForTimeout(2500);
    const box = page.getByText('성인 (최대 10명)').first();
    const plus = await box.evaluateHandle((el) => { let n = el; while (n && n.querySelectorAll('button').length < 2) n = n.parentElement; return n?.querySelectorAll('button')[1]; });
    await plus.asElement().click({ timeout: 4000 });
    await page.waitForTimeout(1500);
    const t = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ');
    const i = t.lastIndexOf('성인 (최대 10명)');
    console.log(`줌줌 합계: ${t.slice(i, i + 330)}`);
  } catch (e) { console.log(`줌줌 합계 실패 ${line(e)}`); }
  for (const u of ['https://experiences.myrealtrip.com/products/3441574/options', 'https://experiences.myrealtrip.com/products/3441574/option']) {
    const calls = [];
    const on = async (r) => { if (/json/.test(r.headers()['content-type'] || '') && /myrealtrip/.test(r.url())) { const t = await r.text().catch(() => ''); if (/성인|option/i.test(t)) calls.push(`${r.request().method()} ${r.url().slice(0, 200)} ${t.slice(Math.max(0, t.indexOf('성인') - 200), t.indexOf('성인') + 300)}`); } };
    page.on('response', on);
    const r = await page.goto(u, { waitUntil: 'domcontentloaded' }).catch((e) => console.log(line(e)));
    await page.waitForTimeout(4000);
    console.log(`마이리얼트립 ${r?.status()} ${page.url()} | ${(await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 700)}`);
    calls.slice(0, 5).forEach((c) => console.log(`   ${c}`));
    page.off('response', on);
  }
  await page.close();
};
try {
  const r = await Promise.allSettled((process.env.TOUR_SITES || 'waug yeogi zoomzoom nol').split(/\s+/).map((k) => ({ waug, yeogi, zoomzoom, nol, check })[k]?.()));
  r.filter((x) => x.status === 'rejected').forEach((x) => console.log(`실패 ${line(x.reason)}`));
} finally {
  await session.close();
}
