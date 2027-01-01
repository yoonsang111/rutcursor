// 투어 1개 등록 준비: 성인 1인·쿠폰 적용 전 가격, 사진, 설명, 와그 제휴 링크를 모아 docs/picks 형식으로 찍는다. 등록은 하지 않는다.
// 사용법: node prepare-tour.mjs
import fs from 'node:fs';
import { openPage } from './browser.mjs';
import { waugAdult, nolAdult, cheapest } from './adult-price.mjs';
import { loadExisting, pageKey } from './existing.mjs';
import { writeDescription } from './describe.mjs';
import { convertWaugLink } from './waug.mjs';

const TOUR = {
  name: '시드니 블루마운틴 투어 (페더데일 동물원 포함, 놀러와 시드니)',
  destination: '시드니, 호주',
  destinationEn: 'sydney, australia',
  category: '투어/액티비티',
  keyword: '시드니 블루마운틴 투어',
  operator: /놀러와/,
  option: '실속',
  label: '페더데일 포함·시닉월드 불포함',
  mrt: '3441574',
  waug: '137656',
  nol: '05d9d3bf-a104-4575-9fa2-1f42f1a41acf',
};
const DATE = process.env.TOUR_DATE || '2027-01-19';
const url = {
  myrealtrip: `https://experiences.myrealtrip.com/products/${TOUR.mrt}`,
  waug: `https://www.waug.com/ko/activities/${TOUR.waug}`,
  nol: `https://tour.yanolja.com/tna/products/${TOUR.nol}`,
};
const SITE = { myrealtrip: '마이리얼트립', waug: '와그', nol: 'NOL' };
const session = await openPage();
const ctx = session.page.context();
const getJson = (page, u) => page.evaluate(async (x) => (await fetch(x, { headers: { accept: 'application/json' } })).json(), u);

// 버튼을 누르지 않고 읽는다 (와그는 첫 '더보기' 가 후기 화면으로 넘어간다)
const read = async (key) => {
  const page = await ctx.newPage();
  try {
    await page.goto(url[key], { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(3500);
    for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 1600); await page.waitForTimeout(350); }
    const d = await page.evaluate(() => ({
      title: document.querySelector('h1')?.innerText.trim() || document.title,
      image: document.querySelector('meta[property="og:image"]')?.content,
      html: document.documentElement.outerHTML.replace(/\\"/g, '"'),
      text: [...new Set((document.querySelector('main') || document.body).innerText.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length > 1))].join('\n').slice(0, 7000),
    }));
    let price;
    if (key === 'waug') price = waugAdult(await getJson(page, `/universal/internal-api/v1/goods/${TOUR.waug}/calendar/${DATE}?locale=ko_KR&currency=KRW`)).find((o) => o.option.includes(TOUR.option));
    if (key === 'nol') {
      const base = '/tna/api/tour-api/tna-product/externals';
      const it = (await getJson(page, `${base}/products/${TOUR.nol}/sales/${DATE}`)).body.items.find((x) => x.name.includes(TOUR.option));
      price = nolAdult(it.name, await getJson(page, `${base}/v2/products/${TOUR.nol}/items/${it.id}?startDate=${DATE}&endDate=${DATE}&withDailyPrimaryPrice=false&date=${DATE}`));
    }
    if (key === 'myrealtrip') {
      // 쿠폰 할인 전 "부터" 가격 = 성인·시닉월드 불포함 옵션 (2026-12-28 서버 옵션 조회로 확인, 91,353원 일치)
      const m = d.html.match(/"title":"옵션 선택","price":(\{[^{}]*\})/);
      const p = m && JSON.parse(m[1]);
      const n = (s) => Number(String(s || '').replace(/[^0-9]/g, ''));
      if (p) price = { option: '성인, 시닉월드 불포함', price: n(p.originalPrice || p.salePrice), ...(p.originalPrice ? { coupon: n(p.salePrice) } : {}) };
    }
    return { key, operatorOk: TOUR.operator.test(d.html), price, title: d.title, image: d.image, text: d.text };
  } finally {
    await page.close();
  }
};
try {
  const [existing, ...rows] = await Promise.all([loadExisting(), ...Object.keys(url).map(read)]);
  for (const r of rows) console.log(`${SITE[r.key]}: 운영사 ${r.operatorOk ? '확인' : '불일치'} · ${JSON.stringify(r.price)} · 본문 ${r.text.length}자 · ${r.title}`);
  const dup = Object.values(url).filter((u) => existing.pages.has(pageKey(u)));
  const near = existing.names.filter((n) => /블루\s?마운틴/.test(n));
  console.log(`겹침: 같은 주소 ${JSON.stringify(dup)} / 비슷한 이름 ${JSON.stringify(near)} (기존 ${existing.names.length}개)`);
  if (rows.some((r) => !r.operatorOk || !r.price?.price) || dup.length || near.includes(TOUR.name)) throw new Error('가격·운영사를 못 읽었거나 겹쳐서 멈춤');
  const w = writeDescription({ name: TOUR.name, destination: TOUR.destination, keyword: TOUR.keyword, details: rows.map((r) => ({ site: SITE[r.key], matchedName: r.title, text: r.text })) });
  const aff = await convertWaugLink(session.page, url.waug);
  const links = Object.fromEntries(rows.map((r) => [r.key, {
    url: r.key === 'waug' ? aff.affiliateUrl : url[r.key],
    productUrl: url[r.key],
    price: r.price.price,
    priceDisplay: `${r.price.price.toLocaleString('ko-KR')}원`,
    priceConditions: `성인 1인 · ${TOUR.label} · ${DATE} 이용 · 쿠폰 적용 전${r.price.coupon ? ` (쿠폰 적용 시 ${r.price.coupon.toLocaleString('ko-KR')}원)` : ''}`,
    siteProductId: { myrealtrip: TOUR.mrt, waug: TOUR.waug, nol: TOUR.nol }[r.key], // externalId 를 넣으면 가격 갱신이 쿠폰가로 덮어쓴다
    matchedName: r.title,
  }]));
  const item = { name: TOUR.name, destination: TOUR.destination, destinationEn: TOUR.destinationEn, category: TOUR.category, images: rows.map((r) => r.image).filter(Boolean), links, ...w };
  console.log(`최저가 ${cheapest(rows.map((r) => ({ site: SITE[r.key], price: r.price.price })))}`);
  fs.mkdirSync('out', { recursive: true });
  fs.writeFileSync('out/tour.json', JSON.stringify(item, null, 2));
  console.log(`TOURJSON ${JSON.stringify(item)}`);
} finally {
  await session.close();
}
