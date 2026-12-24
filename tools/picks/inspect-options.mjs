// 확인: 날짜를 고르면 옵션·가격이 어디에 나오는지 본다. 날짜·옵션 펼치기까지만 하고 예약·결제·장바구니는 누르지 않는다.
import { openPage } from './browser.mjs';

const Y = `https://www.yeogi.com/experience/detail/${encodeURIComponent('투어-시드니-')}`;
const W = 'https://www.waug.com/ko/activities/';
const session = await openPage();
const ctx = session.page.context();
const lines = (page) => page.evaluate(() => document.body.innerText.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && l.length < 90));
try {
  await Promise.all([Y + 'p42', Y + 'p2838', W + '153676', W + '140163'].map(async (url) => {
    const page = await ctx.newPage();
    const out = [];
    let calls = [];
    page.on('response', async (r) => {
      if (/json|component/.test(r.headers()['content-type'] || '') && /yeogi|waug|goodchoice/.test(r.url())) calls.push(`${r.request().method()} ${r.url().slice(0, 170)} :: ${(await r.text().catch(() => '')).slice(0, 1800)}`);
    });
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForTimeout(5000);
      calls = [];
      const before = new Set(await lines(page));
      const popup = ctx.waitForEvent('page', { timeout: 5000 }).catch(() => null);
      const opener = page.getByText('옵션 선택', { exact: true }).filter({ visible: true });
      out.push(`'옵션 선택' ${await opener.count()}개`);
      await opener.last().click({ timeout: 5000 });
      const p = (await popup) || page;
      await p.waitForTimeout(3000);
      out.push(`② ${decodeURIComponent(p.url())}\n   새 글자: ${(await lines(p)).filter((l) => !before.has(l)).slice(0, 60).join(' | ')}`);
      const mid = new Set(await lines(p));
      const days = p.locator('button:visible:not([disabled]), td:visible, [role="gridcell"]:visible, [class*="day" i]:visible').filter({ hasText: /^\s*(9|1[2-6])(\s|$|[^\d])/ });
      out.push(`달력 후보 ${await days.count()}: ${(await days.allInnerTexts()).slice(0, 8).map((x) => x.replace(/\s+/g, ' ')).join(',')}`);
      if (await days.count()) {
        await days.last().click({ timeout: 4000 });
        await p.waitForTimeout(3500);
        out.push(`③ 날짜 고른 뒤 새 글자: ${(await lines(p)).filter((l) => !mid.has(l)).slice(0, 60).join(' | ')}`);
      }
      out.push(...calls.filter((x) => !/popular-keywords|v5\/calendars|banner/.test(x)).slice(0, 8).map((x) => `   응답 ${x}`));
      if (p !== page) await p.close();
    } catch (e) {
      out.push(`실패 ${String(e.message).split('\n')[0]}`);
    }
    console.log(`\n◆ ${decodeURIComponent(url)}\n${out.join('\n')}`);
    await page.close().catch(() => {});
  }));
} finally {
  await session.close();
}
