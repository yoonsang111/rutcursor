// 확인: 지나치게 싼 투어가 '예약금만 결제 + 잔금 현지 지불' 상품인지 본다. 결제 안내 문구만 짧게 찍는다 (읽기만).
import { openPage } from './browser.mjs';

const Y = 'https://www.yeogi.com/experience/detail/';
const W = 'https://www.waug.com/ko/activities/';
const M = 'https://experiences.myrealtrip.com/products/';
const queue = [
  ...['p2838', 'p2489', 'p42', 'p1478', 'p2807', 'p819', 'p604', 'p2959', 'p2960', 'p1211'].map((i) => `${Y}${encodeURIComponent('투어-시드니-')}${i}`),
  ...[123865, 153676, 137656, 155406, 140163, 139573, 115605, 153010, 153042, 137248, 134756, 124942, 137475, 119237].map((i) => W + i),
  ...[3410092, 3860531, 3861009].map((i) => M + i),
  'https://kr.trip.com/things-to-do/detail/103422385/?curr=KRW&locale=ko-KR',
];
const session = await openPage();
const ctx = session.page.context();
try {
  await Promise.all([1, 2, 3, 4].map(async () => {
    const page = await ctx.newPage();
    while (queue.length) {
      const url = queue.shift();
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
        await page.waitForTimeout(4500);
        const d = await page.evaluate(() => {
          const ls = document.body.innerText.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && l.length < 130);
          const RE = /예약금|잔금|잔액|현지\s?(결제|지불|납부)|현장\s?(결제|지불|납부)|현금|AUD|\$\s?\d{2,}|\d{2,}\s?불|계약금|보증금/;
          return { h1: document.querySelector('h1')?.innerText.slice(0, 60) || document.title.slice(0, 60), hits: [...new Set(ls.filter((l) => RE.test(l)))].slice(0, 9) };
        });
        console.log(`\n◆ ${decodeURIComponent(url).replace(/\?.*/, '')} | ${d.h1}\n${d.hits.map((h) => `   ${h}`).join('\n') || '   (문구 없음)'}`);
      } catch (e) {
        console.log(`\n◆ ${url} 실패: ${String(e.message).split('\n')[0]}`);
      }
    }
    await page.close().catch(() => {});
  }));
} finally {
  await session.close();
}
