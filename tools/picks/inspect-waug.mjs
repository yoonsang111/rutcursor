// 와그 상세 페이지에서 상품 설명이 안 읽히는 원인 확인: 단계마다 주소·글자 수·제목/설명 유무를 찍는다 (읽기만, 후기 글은 찍지 않음).
// 사용법: node inspect-waug.mjs <상품번호> [상품번호…]
import { openPage } from './browser.mjs';

const snap = (page) =>
  page.evaluate(() => {
    const t = document.body.innerText || '';
    const has = (w) => t.includes(w);
    return {
      url: location.pathname + location.search + location.hash,
      글자: t.length,
      제목: [...document.querySelectorAll('h1,h2,h3')].map((h) => h.innerText.trim().replace(/\s+/g, ' ').slice(0, 40)).filter(Boolean).slice(0, 14),
      낱말: ['상품 설명', '상품 소개', '이용 안내', '포함 사항', '포함사항', '불포함', '미팅', '집합', '소요', '취소'].filter(has),
      iframe: [...document.querySelectorAll('iframe')].map((f) => (f.src || 'src없음').slice(0, 60)).slice(0, 5),
      대화창: document.querySelectorAll('[role="dialog"]').length,
      더보기: [...document.querySelectorAll('button,a,[role="button"]')]
        .filter((b) => /더\s?보기|펼치기|자세히/.test(b.innerText || ''))
        .map((b) => `${b.tagName}:${b.innerText.trim().replace(/\s+/g, ' ').slice(0, 30)}${b.offsetParent ? '' : '(안 보임)'}`)
        .slice(0, 12),
      html에설명: /포함\s?사항|불포함/.test(document.documentElement.outerHTML),
    };
  });

const session = await openPage();
try {
  for (const id of process.argv.slice(2)) {
    const page = await session.page.context().newPage();
    try {
      console.log(`\n████ 와그 ${id} ████`);
      await page.goto(`https://www.waug.com/ko/activities/${id}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(4000);
      console.log('① 연 직후', JSON.stringify(await snap(page), null, 1));
      for (let i = 0; i < 8; i++) {
        await page.mouse.wheel(0, 1600);
        await page.waitForTimeout(400);
      }
      console.log('② 스크롤 뒤', JSON.stringify(await snap(page), null, 1));
      // 시험과 같은 방식으로 첫 '더보기' 를 누른다
      const btn = page.getByRole('button', { name: '더보기' }).first();
      if (await btn.isVisible().catch(() => false)) {
        const around = await btn.evaluate((b) => (b.closest('section,article') || b.parentElement?.parentElement || b).innerText.trim().replace(/\s+/g, ' ').slice(0, 60));
        await btn.click({ timeout: 2000 }).catch((e) => console.log(`누르기 실패: ${e.message.split('\n')[0]}`));
        await page.waitForTimeout(2000);
        console.log(`③ 첫 '더보기'(${around}) 누른 뒤`, JSON.stringify(await snap(page), null, 1));
      } else console.log("③ 보이는 '더보기' 버튼 없음");
    } finally {
      await page.close().catch(() => {});
    }
  }
} finally {
  await session.close();
}
