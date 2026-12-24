// 정찰: 줌줌투어를 판매처로 쓸 수 있는지 확인한다 (읽기만). 첫 화면·제휴 안내 링크·검색 결과·상품 주소 모양·상세 페이지 구성을 찍는다.
// 저장소가 공개라 후기 글이나 본문 전체는 찍지 않는다.
// 사용법: node inspect-zoomzoom.mjs <검색어> [검색어…]
import { openPage } from './browser.mjs';

const HOMES = ['https://www.zoomzoomtour.com/', 'https://zoomzoomtour.com/'];
const line = (e) => String(e.message).split('\n')[0];
const look = (page) =>
  page.evaluate(() => {
    const clean = (s) => (s || '').trim().replace(/\s+/g, ' ');
    const links = [...document.querySelectorAll('a[href]')].map((a) => ({ h: a.href, t: clean(a.innerText).slice(0, 90) }));
    const uniq = (xs) => [...new Map(xs.map((x) => [x.h, x])).values()];
    return {
      url: location.href,
      title: document.title,
      글자: (document.body.innerText || '').length,
      로봇확인: /captcha|datadome|cf-challenge/i.test(document.documentElement.outerHTML.slice(0, 5000)),
      입력칸: [...document.querySelectorAll('input')].map((i) => `${i.type}|${i.placeholder}|${i.name}`).slice(0, 8),
      제휴: uniq(links.filter((l) => /제휴|파트너|affiliate|partner/i.test(l.t + l.h))).slice(0, 8),
      숫자주소: uniq(links.filter((l) => /\d{2,}|[0-9a-f]{8}-/.test(l.h) && l.t)).slice(0, 14),
      그밖: uniq(links.filter((l) => !/\d{2,}/.test(l.h) && l.t)).slice(0, 25).map((l) => `${l.t.slice(0, 20)} → ${l.h}`),
      사업자: clean((document.body.innerText.match(/(?:상호|주식회사|\(주\)|통신판매)[^\n]{0,100}/g) || []).slice(0, 4).join(' | ')),
    };
  });

const session = await openPage();
const { page } = session;
try {
  let home = null;
  for (const u of HOMES) {
    try {
      await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await page.waitForTimeout(4000);
      home = page.url();
      break;
    } catch (e) {
      console.log(`열기 실패 ${u}: ${line(e)}`);
    }
  }
  if (!home) throw new Error('줌줌투어 첫 화면을 열지 못했습니다');
  console.log('① 첫 화면', JSON.stringify(await look(page), null, 1));
  for (const q of process.argv.slice(2)) {
    try {
      await page.goto(home, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await page.waitForTimeout(3000);
      let box = page.locator('input[type="search"]:visible, input[type="text"]:visible, input:not([type]):visible').first();
      if (!(await box.isVisible().catch(() => false))) {
        await page.locator('[class*="search" i]:visible, [aria-label*="검색"]:visible').first().click({ timeout: 4000 });
        await page.waitForTimeout(1500);
        box = page.locator('input:visible').first();
      }
      await box.click({ timeout: 4000 });
      await box.fill(q);
      await page.waitForTimeout(1500);
      await box.press('Enter');
      await page.waitForTimeout(5000);
      const r = await look(page);
      delete r.그밖;
      console.log(`② 검색 "${q}"`, JSON.stringify(r, null, 1));
    } catch (e) {
      console.log(`② 검색 "${q}" 실패: ${line(e)}`);
    }
  }
} finally {
  await session.close();
}
