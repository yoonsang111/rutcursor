// 판매처 상품 상세 페이지에서 설명을 쓸 재료(본문 글자)를 모은다.
// 글자를 그대로 쓰지 않는다: 설명은 describe.mjs 가 여러 판매처 내용을 합쳐 새로 쓴다.

const MAX_CHARS = 7000; // 판매처 하나당 재료 길이 (메뉴·후기 등 잡음이 섞여도 AI 가 걸러낸다)

export const readDetail = async (page, url) => {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(4000);
  // "더보기"로 접힌 상품 소개를 펼친다 (있으면)
  for (const label of ['더보기', '상세정보 더보기', '펼치기', '자세히 보기', 'Read more']) {
    const btn = page.getByRole('button', { name: label }).first();
    if (await btn.isVisible().catch(() => false)) await btn.click({ timeout: 2000 }).catch(() => {});
  }
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, 1600).catch(() => {});
    await page.waitForTimeout(700);
  }
  return page.evaluate((max) => {
    const html = document.documentElement.outerHTML.slice(0, 5000);
    if (/captcha-delivery\.com|datadome|cf-challenge/i.test(html)) return { blocked: true, title: document.title };
    const root = document.querySelector('main') || document.body;
    const seen = new Set();
    const lines = (root.innerText || '')
      .split('\n')
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter((l) => l.length >= 2 && !seen.has(l) && seen.add(l));
    return { title: document.title, text: lines.join('\n').slice(0, max) };
  }, MAX_CHARS);
};
