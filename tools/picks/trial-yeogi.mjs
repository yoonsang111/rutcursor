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
let sample;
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
        sample ||= got[0];
        for (const x of got) items.set(JSON.stringify(x.uid ?? x.productUid ?? x.id ?? x), x);
      } catch (e) {
        console.log(`여기어때 "${k}" 실패: ${line(e)}`);
      }
    }
    await page.close().catch(() => {});
  }));
  console.log(`모은 상품 ${items.size}개\n모양: ${JSON.stringify(sample).slice(0, 2500)}`);
  // 문자열·숫자만 남긴 한 줄 (사진·긴 설명 제외)
  const flat = (o, p = '') => Object.entries(o || {}).flatMap(([k, v]) => (v && typeof v === 'object' ? (Array.isArray(v) ? [] : flat(v, `${p}${k}.`)) : v === null || v === '' || /^https?:|\.(jpg|png|webp)/i.test(String(v)) || String(v).length > 130 ? [] : [[p + k, v]]));
  for (const x of items.values()) if (COURSE.test(JSON.stringify(x))) console.log(`YROW ${JSON.stringify(Object.fromEntries(flat(x)))}`);
  // 상세 화면: 카드를 눌러 주소와 운영사 자리를 본다
  const page = await ctx.newPage();
  for (const [k, name] of [['오지나라', '오지나라투어'], ['시드니', '블루마운틴']]) {
    try {
      await page.goto(`https://www.yeogi.com/experience/list?keyword=${encodeURIComponent(k)}&searchType=KEYWORD&id=0`, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForTimeout(4000);
      const popup = ctx.waitForEvent('page', { timeout: 6000 }).catch(() => null);
      await page.getByText(new RegExp(name)).filter({ visible: true }).nth(1).click({ timeout: 5000 });
      const p = (await popup) || page;
      await p.waitForTimeout(4500);
      console.log(`\n상세 ${decodeURIComponent(p.url())}`);
      console.log(await p.evaluate(() => {
        const uniq = (xs, n) => [...new Set(xs.map((x) => x.replace(/\s+/g, ' ').trim()))].slice(0, n).join('\n');
        const html = document.documentElement.outerHTML;
        return `${uniq([...html.matchAll(/\\?"([A-Za-z_]*(?:partner|seller|supplier|vendor|provider|company|guide|host|agency)[A-Za-z_]*)\\?"\s*:\s*\\?"([^"\\]{2,50})/gi)].map((m) => `${m[1]}=${m[2]}`), 20)}\n-- 화면\n${uniq(document.body.innerText.match(/(?:판매자|가이드|파트너|여행사|상호)[^\n]{0,25}\n+[^\n]{2,50}/g) || [], 12)}`;
      }));
      if (p !== page) await p.close();
    } catch (e) {
      console.log(`상세 ${k} 실패: ${line(e)}`);
    }
  }
} finally {
  await session.close();
}
