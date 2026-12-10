// 정찰: 트립닷컴 제휴 대시보드 → "제휴 링크" 화면으로 들어가 입력칸·버튼을 적어 온다.
// 링크 변환 코드를 화면에 맞춰 만들기 위한 일회성 도구. 아무것도 만들거나 바꾸지 않는다.
import fs from 'node:fs';
import { openPage } from './browser.mjs';

const DASHBOARD = 'https://kr.trip.com/partners/dashboard';
fs.mkdirSync('out', { recursive: true });

const dumpElements = (page) =>
  page.evaluate(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
    };
    const pick = (el) => ({
      tag: el.tagName.toLowerCase(),
      type: el.getAttribute('type') || undefined,
      name: el.getAttribute('name') || undefined,
      id: el.id || undefined,
      placeholder: el.getAttribute('placeholder') || undefined,
      ariaLabel: el.getAttribute('aria-label') || undefined,
      text: (el.innerText || el.value || '').trim().slice(0, 80) || undefined,
      disabled: el.disabled || undefined,
    });
    return {
      fields: [...document.querySelectorAll('input, textarea, select')].filter(visible).map(pick),
      buttons: [...document.querySelectorAll('button, [role="button"], a.ant-btn')].filter(visible).map(pick),
      headings: [...document.querySelectorAll('h1, h2, h3, h4')].filter(visible).map((h) => h.innerText.trim()).filter(Boolean),
    };
  });

const closeModals = async (page) => {
  for (let i = 0; i < 3; i++) {
    const close = page.locator('[aria-label="Close"], [aria-label="close"], .ant-modal-close, [class*="close"]').first();
    if (await close.isVisible().catch(() => false)) await close.click({ timeout: 2000 }).catch(() => {});
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(500);
  }
};

let session;
try {
  session = await openPage();
  const { page } = session;
  await page.goto(DASHBOARD, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  console.log(`대시보드 주소: ${page.url()}`);
  if (!/partners/.test(page.url()) || /login|signin/i.test(page.url())) {
    await page.screenshot({ path: 'out/tripcom-login.png', fullPage: true });
    throw Object.assign(new Error('트립닷컴 로그인이 필요합니다. 전용 크롬의 트립닷컴 탭에서 메일 인증번호로 로그인해 주세요.'), { code: 'LOGIN_REQUIRED' });
  }
  await closeModals(page);
  await page.screenshot({ path: 'out/tripcom-1-dashboard.png' });

  // 왼쪽 메뉴는 링크가 아니라 버튼이라, 대시보드에서 찾은 딥링크 만들기 주소 후보에 직접 들어가 본다.
  const candidates = [
    'https://kr.trip.com/partners/tools/deeplink/create',
    'https://kr.trip.com/partners/tools/deeplink/create?toolId=D21943161',
    'https://kr.trip.com/partners/tools/deeplink',
  ];
  for (const [i, url] of candidates.entries()) {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(4000);
    await closeModals(page);
    console.log(`\n════ 후보 ${i + 1}: ${url}`);
    console.log(`실제 주소: ${page.url()}`);
    await page.screenshot({ path: `out/tripcom-candidate-${i + 1}.png`, fullPage: true });
    const elements = await dumpElements(page);
    fs.writeFileSync(`out/tripcom-candidate-${i + 1}.json`, JSON.stringify({ url: page.url(), ...elements }, null, 2));
    console.log('── 제목 ──');
    elements.headings.forEach((h) => console.log(`  ${h}`));
    console.log('── 입력칸 ──');
    elements.fields.forEach((f) => console.log(`  ${JSON.stringify(f)}`));
    console.log('── 버튼 ──');
    elements.buttons.forEach((b) => console.log(`  ${JSON.stringify(b)}`));
  }
  console.log('\n✅ 정찰 완료 (화면 캡처는 Artifacts → tripcom-inspect)');
} catch (err) {
  console.error(`❌ ${err.code === 'LOGIN_REQUIRED' ? '로그인 필요' : '정찰 실패'}: ${err.message}`);
  await session?.page.screenshot({ path: 'out/tripcom-failure.png', fullPage: true }).catch(() => {});
  process.exitCode = 1;
} finally {
  await session?.close();
}
