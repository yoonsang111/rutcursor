// 같은 날짜의 성인 요금 읽기. 목록의 "부터" 가격은 유아 요금 + 앱 쿠폰인 경우가 있어 비교에 못 쓴다 (2026-12-24 와그·여기어때).
// 화면이 날짜를 고를 때 받아 오는 옵션 데이터를 읽는다. 예약·결제·장바구니는 누르지 않는다.
// 와그·여기어때는 전체를 읽고, 마이리얼트립·줌줌투어·NOL 은 옵션 데이터가 어디에 있는지 1개씩 살펴본다.
import { openPage } from './browser.mjs';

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
  console.log(`AROW ${JSON.stringify(row)}`);
  await page.waitForTimeout(300);
};
const zoomzoom = async () => {
  const page = await ctx.newPage();
  await page.goto('https://www.zoomzoomtour.com/tour/15435', { waitUntil: 'domcontentloaded' });
  let shown = false;
  for (const id of ZZ) {
    await dateLoop(page, '줌줌투어', id, {
      url: (d) => `/api/zoomzoom/product/${id}/price?date=${d}&currencyCode=KRW`,
      parse: (j) => {
        if (!shown && j.data) { shown = true; console.log(`모양 줌줌 ${JSON.stringify(j).slice(0, 2600)}`); }
        const won = (p) => p?.salesPrice?.paymentPrice ?? p?.price?.salesPrice?.paymentPrice ?? p?.paymentPrice;
        return (j.data?.subproducts || []).map((s) => {
          const a = (s.priceTypes || []).find((t) => /성인|어른|대인|1인|인원/.test(t.name)) || s.priceTypes?.[0];
          return a && { name: s.description?.name, who: a.name, price: won(a) ?? won(a.prices?.[0]) ?? won(s) ?? null, more: won(a) ? undefined : JSON.stringify(a).slice(0, 260) };
        }).filter(Boolean);
      },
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
  let shown = false;
  for (const n of NOL) {
    const id = n[0] === '@' ? full.get(n.slice(1)) : n;
    if (!id) { console.log(`AROW ${JSON.stringify({ site: 'NOL', id: n.slice(1), opts: [], error: '번호 못 찾음' })}`); continue; }
    await dateLoop(page, 'NOL', id.slice(0, 8), {
      url: (d) => `/tna/api/tour-api/tna-product/externals/products/${id}/sales/${d}`,
      parse: (j) => {
        if (!shown && !j.error) { shown = true; console.log(`모양 NOL ${JSON.stringify(j).replace(/"(description|guide|content)":"[^"]{80,}?"/g, '"$1":"…"').slice(0, 3500)}`); }
        const items = Array.isArray(j) ? j : j.items || j.data?.items || j.data || j.content || j.sales || [];
        const num = (o) => { const m = JSON.stringify(o || '').match(/"(?:salePrice|sellingPrice|discountedPrice|finalPrice|price|amount|value)":\s*(\d{4,7})/g); return m ? m.slice(0, 4).join(' ') : null; };
        return (Array.isArray(items) ? items : []).map((it) => {
          const o = (it.options || []).find((x) => /성인|어른|대인|인원|1인/.test(x.name)) || it.options?.[0];
          const { name, description, booking, ...rest } = o || {};
          return { name: it.name, who: name, price: null, more: num(o) || JSON.stringify(rest).slice(0, 260) };
        });
      },
    });
  }
  await page.close();
};
// 마이리얼트립: 예약 버튼은 누르지 않고, 페이지 데이터에 날짜·옵션 가격이 들어 있는지만 본다
const mrtProbe = async () => {
  const page = await ctx.newPage();
  await page.goto('https://experiences.myrealtrip.com/products/3441574', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  const html = (await page.content()).replace(/\\"/g, '"');
  console.log(`마이리얼트립 페이지 데이터: ${[...new Set([...html.matchAll(/.{0,90}"[A-Za-z]*(?:[oO]ption|[uU]nit|[mM]inPrice|[sS]alePrice)[A-Za-z]*"\s*:.{0,140}/g)].map((m) => m[0]))].slice(0, 12).join('\n   ')}`);
  console.log(`  링크: ${(await page.evaluate(() => [...document.querySelectorAll('a[href*="option"],a[href*="reserv"],a[href*="order"]')].map((a) => a.href))).slice(0, 5).join(' ')}`);
  await page.close();
};
try {
  const r = await Promise.allSettled([zoomzoom(), nol(), mrtProbe(), ...(process.env.ALL ? [waug(), yeogi()] : [])]);
  r.filter((x) => x.status === 'rejected').forEach((x) => console.log(`실패 ${line(x.reason)}`));
} finally {
  await session.close();
}
