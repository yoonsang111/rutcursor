// 확인: 목록의 "부터" 가격이 어떤 옵션 가격인지 본다. 페이지 데이터와 응답(JSON)에서 이름·가격이 함께 든 묶음을 찍는다 (읽기만).
import { openPage } from './browser.mjs';

const Y = `https://www.yeogi.com/experience/detail/${encodeURIComponent('투어-시드니-')}`;
const W = 'https://www.waug.com/ko/activities/';
const queue = ['p2838', 'p42', 'p2807', 'p2493', 'p604'].map((i) => Y + i).concat([123865, 153676, 155406, 140163, 139573, 115605, 153010, 137248, 134756].map((i) => W + i));
const session = await openPage();
const ctx = session.page.context();
try {
  await Promise.all([1, 2, 3, 4].map(async () => {
    const page = await ctx.newPage();
    let bodies = [];
    page.on('response', async (r) => {
      if (/json/.test(r.headers()['content-type'] || '') && /yeogi|waug|goodchoice/.test(r.url())) bodies.push([r.url(), await r.text().catch(() => '')]);
    });
    while (queue.length) {
      const url = queue.shift();
      bodies = [];
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
        await page.waitForTimeout(3000);
        for (let i = 0; i < 5; i++) {
          await page.mouse.wheel(0, 1800);
          await page.waitForTimeout(350);
        }
        const { h1, html, seen } = await page.evaluate(() => ({
          h1: document.querySelector('h1')?.innerText.slice(0, 50),
          html: [...document.scripts].map((s) => s.textContent).join('\n'),
          seen: [...new Set((document.body.innerText.match(/[^\n]{0,50}\n?[^\n]{0,30}[\d,]{5,}\s?원[^\n]{0,20}/g) || []).map((x) => x.replace(/\s+/g, ' ').trim()))].slice(0, 8),
        }));
        const out = new Set();
        for (const t of [html.replace(/\\"/g, '"'), ...bodies.filter(([u]) => /option|ticket|price|detail|product/i.test(u) && !/cards|recommend|banner|search|similar/i.test(u)).map((b) => b[1])]) {
          for (const m of t.matchAll(/"((?:option|ticket|unit|item|type|sku|price|package)?_?(?:name|title|label))"\s*:\s*"([^"]{2,60})"[^{}\[\]]{0,400}?"(\w*(?:price|amount)\w*)"\s*:\s*"?(\d{2,7})/gi)) out.add(`${m[2]} → ${m[3]}=${m[4]}`);
        }
        console.log(`\n◆ ${decodeURIComponent(url).split('/').at(-1)} ${h1}\n   화면: ${seen.join(' ‖ ')}\n   데이터: ${[...out].slice(0, 14).join(' ‖ ')}\n   응답: ${[...new Set(bodies.map(([u]) => u.replace(/^https:\/\/[^/]+/, '').slice(0, 90)))].filter((u) => /option|price|product|detail|sched/i.test(u)).slice(0, 6).join(' , ')}`);
      } catch (e) {
        console.log(`\n◆ ${url} 실패: ${String(e.message).split('\n')[0]}`);
      }
    }
    await page.close().catch(() => {});
  }));
} finally {
  await session.close();
}
