// 확인: 날짜를 고르면 옵션·가격이 어디에 나오는지 본다. 날짜·옵션 펼치기까지만 하고 예약·결제·장바구니는 누르지 않는다.
import { openPage } from './browser.mjs';

const Y = `https://www.yeogi.com/experience/detail/${encodeURIComponent('투어-시드니-')}`;
const W = 'https://www.waug.com/ko/activities/';
const session = await openPage();
const ctx = session.page.context();
const FORBID = /예약하기|결제|구매|장바구니|바로|문의|로그인|찜/;
const snap = (page) => page.evaluate(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const c = (s) => (s || '').replace(/\s+/g, ' ').trim();
  return {
    url: decodeURIComponent(location.pathname),
    버튼: [...new Set([...document.querySelectorAll('button,[role="button"]')].filter(vis).map((b) => c(b.innerText || b.getAttribute('aria-label')).slice(0, 35)).filter(Boolean))].slice(0, 60),
    날짜근처: (document.body.innerText.match(/(?:날짜|옵션|인원|상품 선택)[^\n]{0,30}(?:\n[^\n]{0,50}){0,7}/g) || []).map((x) => c(x)).slice(0, 6),
  };
});
try {
  await Promise.all([Y + 'p42', Y + 'p2838', W + '153676', W + '140163'].map(async (url) => {
    const page = await ctx.newPage();
    const out = [];
    let calls = [];
    page.on('response', async (r) => {
      if (/json|component/.test(r.headers()['content-type'] || '') && /yeogi|waug|goodchoice/.test(r.url())) calls.push(`${r.request().method()} ${r.url().slice(0, 170)} :: ${(await r.text().catch(() => '')).slice(0, 700)}`);
    });
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForTimeout(5000);
      out.push(`① ${JSON.stringify(await snap(page))}`);
      calls = [];
      const opener = page.locator('button:visible, [role="button"]:visible').filter({ hasText: /날짜|옵션 ?(선택|보기)|일정 선택|상품 선택/ }).first();
      if (await opener.count()) {
        const t = await opener.innerText();
        if (!FORBID.test(t)) {
          await opener.click({ timeout: 4000 });
          await page.waitForTimeout(2500);
          out.push(`② "${t.slice(0, 30)}" 누름 ${JSON.stringify(await snap(page))}`);
        }
      }
      // 달력의 날짜: 활성화된 숫자 버튼 중 뒤쪽 하나
      const days = page.locator('button:visible:not([disabled]), td:visible, [role="gridcell"]:visible').filter({ hasText: /^\s*(2[6-9]|30)(\s|$|\D)/ });
      out.push(`달력 후보 ${await days.count()}`);
      if (await days.count()) {
        await days.nth(Math.min(2, (await days.count()) - 1)).click({ timeout: 4000 });
        await page.waitForTimeout(3500);
        out.push(`③ 날짜 고른 뒤 ${JSON.stringify(await snap(page))}`);
      }
      out.push(...calls.slice(0, 8).map((x) => `   응답 ${x}`));
    } catch (e) {
      out.push(`실패 ${String(e.message).split('\n')[0]}`);
    }
    console.log(`\n◆ ${decodeURIComponent(url)}\n${out.join('\n')}`);
    await page.close().catch(() => {});
  }));
} finally {
  await session.close();
}
