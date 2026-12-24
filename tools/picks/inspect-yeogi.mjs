// 정찰: 여기어때 해외 투어 목록에서 상품이 어떻게 들어 있는지 확인한다 (읽기만). 화면 글자 앞부분·링크 모양·데이터 요청 주소를 찍는다.
// 사용법: node inspect-yeogi.mjs
import { openPage } from './browser.mjs';

const session = await openPage();
const ctx = session.page.context();
const show = async (label, open) => {
  const page = await ctx.newPage();
  const calls = [];
  page.on('response', (r) => /json/.test(r.headers()['content-type'] || '') && /experience|tour|search|product|offer/i.test(r.url()) && calls.push(`${r.status()} ${r.url().slice(0, 200)}`));
  try {
    await open(page);
    for (let i = 0; i < 6; i++) {
      await page.mouse.wheel(0, 1500);
      await page.waitForTimeout(400);
    }
    const d = await page.evaluate(() => {
      const t = document.body.innerText;
      return {
        url: decodeURIComponent(location.href),
        title: document.title,
        글자: t.length,
        본문: t.replace(/\s+/g, ' ').slice(0, 900),
        링크: [...new Set([...document.querySelectorAll('a[href*="experience"]')].map((a) => decodeURIComponent(a.getAttribute('href')).slice(0, 110)))].slice(0, 12),
        html상품: (document.documentElement.outerHTML.match(/experience\/detail/g) || []).length,
      };
    });
    console.log(`\n■ ${label}\n${JSON.stringify(d, null, 1)}\n요청: ${calls.slice(0, 8).join('\n      ')}`);
  } catch (e) {
    console.log(`\n■ ${label} 실패: ${String(e.message).split('\n')[0]}`);
  } finally {
    await page.close().catch(() => {});
  }
};
try {
  await Promise.all([
    show('시드니 목록', async (p) => {
      await p.goto('https://www.yeogi.com/experience/list?keyword=%EC%8B%9C%EB%93%9C%EB%8B%88&searchType=CITY&id=80112', { waitUntil: 'domcontentloaded' });
      await p.waitForTimeout(9000);
    }),
    show('검색창에 오지나라투어', async (p) => {
      await p.goto('https://www.yeogi.com/experience', { waitUntil: 'domcontentloaded' });
      await p.waitForTimeout(4000);
      const box = p.locator('input[placeholder*="가이드명"]').first();
      await box.click({ timeout: 5000 });
      await box.pressSequentially('오지나라', { delay: 80 });
      await p.waitForTimeout(2500);
      await box.press('Enter');
      await p.waitForTimeout(7000);
    }),
  ]);
} finally {
  await session.close();
}
