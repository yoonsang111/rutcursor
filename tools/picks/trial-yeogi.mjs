// 여기어때 해외 투어 시험: 목록 화면을 열 때 화면이 받아 오는 검색 데이터에서 상품을 모으고, 상세 화면 2개에서 운영사 자리를 확인한다.
// 읽기만 한다. 상품 카드가 <a> 가 아니라 링크 모양으로는 못 찾는다 (2026-12-24).
// 사용법: node trial-yeogi.mjs
import { openPage } from './browser.mjs';

const KEYWORDS = ['시드니', '멜버른', '오지나라', '지그재그', '놀러와', '무한투어', '찐투어', '방송인', '대한관광', '고호주', '조이투어'];
const COURSE = /그레이트\s?오션|남극바다|필립\s?(아일랜드|섬)|펭귄|퍼핑|블루\s?마운틴|포트\s?(스테판|스티븐)|헌터\s?(밸리|벨리)|울릉공|키아마/;
const line = (e) => String(e.message).split('\n')[0];
const session = await openPage();
const ctx = session.page.context();
const items = new Map();
// 응답 모양을 몰라도 되게: 이름·번호가 든 객체 배열을 찾는다
const findList = (o, depth = 0) => {
  if (!o || typeof o !== 'object' || depth > 6) return null;
  if (Array.isArray(o)) return o.length && typeof o[0] === 'object' && Object.keys(o[0]).some((k) => /uid|id$/i.test(k)) && JSON.stringify(o[0]).length > 200 ? o : null;
  for (const v of Object.values(o)) {
    const r = findList(v, depth + 1);
    if (r) return r;
  }
  return null;
};
const queue = [...KEYWORDS];
try {
  await Promise.all([1, 2, 3].map(async () => {
    const page = await ctx.newPage();
    let got = [];
    page.on('response', async (r) => {
      if (!/guide-tour\/search\?/.test(r.url())) return;
      const list = findList(await r.json().catch(() => null)) || [];
      got.push(...list);
    });
    while (queue.length) {
      const k = queue.shift();
      got = [];
      const city = k === '시드니' ? '&searchType=CITY&id=80112' : '&searchType=KEYWORD&id=0';
      try {
        await page.goto(`https://www.yeogi.com/experience/list?keyword=${encodeURIComponent(k)}${city}`, { waitUntil: 'domcontentloaded', timeout: 25000 });
        await page.waitForTimeout(3500);
        let before = -1;
        for (let i = 0; i < 14 && before !== got.length; i++) {
          before = got.length;
          for (let j = 0; j < 4; j++) {
            await page.mouse.wheel(0, 3000);
            await page.waitForTimeout(350);
          }
        }
        const count = await page.evaluate(() => (document.body.innerText.match(/검색 결과 [\d,]+개/) || [''])[0]);
        console.log(`여기어때 "${k}": 화면 ${count} · 받은 ${got.length}개`);
        for (const x of got) items.set(JSON.stringify(x.uid ?? x.productUid ?? x.id ?? x), x);
      } catch (e) {
        console.log(`여기어때 "${k}" 실패: ${line(e)}`);
      }
    }
    await page.close().catch(() => {});
  }));
  console.log(`모은 상품 ${items.size}개`);
  // 상세 화면에서 판매자 확인: "판매자 정보 / OO의 다른 상품"
  const AVOID = /입장권|단독|프라이빗|VIP|스냅|헬리콥터|스카이\s?다이빙/i;
  const todo = [...items.values()].filter((x) => COURSE.test(x.productName) && !AVOID.test(x.productName) && x.tourTypeCode !== 'PRIVATE').slice(0, 75);
  console.log(`상세로 볼 상품 ${todo.length}개`);
  await Promise.all([1, 2, 3, 4].map(async () => {
    const page = await ctx.newPage();
    while (todo.length) {
      const x = todo.shift();
      const url = `https://www.yeogi.com/experience/detail/${x.slug}`;
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
        await page.getByText('판매자 정보').first().waitFor({ state: 'attached', timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(800);
        const d = await page.evaluate(() => {
          const t = document.body.innerText;
          return {
            seller: (t.match(/([^\n]{2,40})의 다른 상품/) || [])[1] || (t.match(/\n가이드\s*\n+([^\n]{2,40})\n+가이드에게 문의/) || [])[1] || null,
            meet: [...new Set(t.match(/\d[\d-]* ?(?:Little )?(?:Bourke|Russell|Pitt|Wheat|Flinders|George)/gi) || [])].slice(0, 3),
          };
        });
        console.log(`ROW ${JSON.stringify({ site: '여기어때', ...d, card: x.priceSection?.salePrice, coupon: x.priceSection?.finalPrice, name: x.productName, hours: x.durationLabel, url })}`);
      } catch (e) {
        console.log(`못 읽음 ${x.productName}: ${line(e)}`);
      }
    }
    await page.close().catch(() => {});
  }));
} finally {
  await session.close();
}
