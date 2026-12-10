// 와그 마케팅 파트너에서 상품 주소를 제휴 링크(https://www.waug.com/r/xxxx)로 바꾼다.
// 화면: https://partners.waug.com/ko/marketing/dashboard
//   - 입력칸 "와그 상품 URL 입력" → "링크 생성" 버튼 → 아래 "생성된 링크 내역" 표에 새 링크가 생김
//   - 들어가면 프로모션 팝업이 뜰 수 있음 ("닫기")

export const WAUG_DASHBOARD = 'https://partners.waug.com/ko/marketing/dashboard';
const SHORT_LINK_RE = /https:\/\/www\.waug\.com\/r\/[A-Za-z0-9]+/g;

export class LoginRequiredError extends Error {
  constructor(site) {
    super(`${site} 로그인이 필요합니다. tools/picks/open-login-browser.sh 로 전용 크롬을 열어 다시 로그인해 주세요.`);
    this.code = 'LOGIN_REQUIRED';
  }
}

// 와그 상품 주소를 한국어 정식 주소로 맞춘다: https://www.waug.com/ko/activities/109041
export const normalizeWaugUrl = (input) => {
  const u = new URL(String(input).trim());
  if (!/(^|\.)waug\.com$/.test(u.hostname)) throw new Error(`와그 주소가 아닙니다: ${input}`);
  const m = u.pathname.match(/\/activities\/(\d+)/);
  if (!m) throw new Error(`와그 상품 번호를 찾지 못했습니다: ${input}`);
  return `https://www.waug.com/ko/activities/${m[1]}`;
};

const shortLinksOnPage = async (page) => {
  const text = await page.evaluate(() => document.body.innerText);
  return new Set(text.match(SHORT_LINK_RE) || []);
};

// 화면 전체를 덮는 반투명 배경(팝업 뒤판). 닫혀도 투명해진 채 남아 있을 수 있어서,
// "뒤판이 있나"가 아니라 "버튼이 실제로 눌리는가"로 판단한다.
const OVERLAY = 'div[class*="waug-pos_fixed"][class*="waug-z_1000"]';

// 진짜로 누르지 않고 "지금 누르면 눌리는지"만 확인 (가리는 게 있으면 실패)
const isClickable = (button) => button.click({ trial: true, timeout: 1500 }).then(() => true).catch(() => false);

// 프로모션 팝업은 페이지가 뜬 뒤 늦게 나타날 수 있다. 잠깐 기다렸다가, 버튼이 눌릴 때까지 치운다.
// "오늘은 안 볼래요"를 먼저 눌러 다음 실행에서는 안 뜨게 한다.
const dismissPopups = async (page, button, { waitForAppearMs = 0 } = {}) => {
  const overlay = page.locator(OVERLAY).first();
  // 이미 눌리면 팝업을 기다리지 않는다 ("오늘은 안 볼래요"를 한 번 누르면 보통 더 안 뜬다)
  if (await isClickable(button)) return;
  if (waitForAppearMs > 0) {
    await overlay.waitFor({ state: 'visible', timeout: waitForAppearMs }).catch(() => {});
    await page.waitForTimeout(500); // 팝업이 다 펼쳐질 때까지
  }
  const attempts = [
    () => page.getByText('오늘은 안 볼래요').first().click({ timeout: 2000 }),
    () => page.getByText('닫기', { exact: true }).first().click({ timeout: 2000 }),
    () => page.keyboard.press('Escape'),
    () => overlay.click({ position: { x: 5, y: 5 }, timeout: 2000 }), // 뒤판 빈 곳 클릭
  ];
  for (const attempt of attempts) {
    if (await isClickable(button)) return;
    await attempt().catch(() => {});
    await page.waitForTimeout(700);
  }
  if (!(await isClickable(button))) throw new Error('와그 화면의 팝업이 링크 생성 버튼을 계속 가리고 있습니다.');
};

export const convertWaugLink = async (page, productUrl, { timeoutMs = 20000 } = {}) => {
  const target = normalizeWaugUrl(productUrl);
  await page.goto(WAUG_DASHBOARD, { waitUntil: 'domcontentloaded' });

  const input = page.getByPlaceholder(/와그 상품 URL/);
  const ready = await input.waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
  if (!ready || !page.url().includes('partners.waug.com')) throw new LoginRequiredError('와그');

  // "링크 생성" 버튼은 주소를 넣기 전엔 꺼져 있다. 그래서 먼저 넣고, 그다음 팝업을 치운다.
  // (입력칸 채우기는 팝업에 가려져도 된다)
  const button = page.getByRole('button', { name: '링크 생성' });
  await page.waitForTimeout(1000); // 표가 다 그려질 때까지
  const before = await shortLinksOnPage(page);

  await input.fill(target);
  await dismissPopups(page, button, { waitForAppearMs: 5000 });
  try {
    await button.click({ timeout: 3000 });
  } catch {
    // 확인한 직후에 팝업이 늦게 뜬 경우
    await dismissPopups(page, button, { waitForAppearMs: 1000 });
    await button.click({ timeout: 3000 });
  }

  // 새로 생긴 링크가 화면 어딘가(표 맨 위 또는 결과 창)에 나타날 때까지 기다린다
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await page.waitForTimeout(1000);
    const fresh = [...(await shortLinksOnPage(page))].filter((l) => !before.has(l));
    if (fresh.length > 0) return { productUrl: target, affiliateUrl: fresh[0] };
  }
  throw new Error(`와그 링크 생성 후 ${timeoutMs / 1000}초 안에 새 링크가 보이지 않았습니다 (이미 만든 상품이면 새 줄이 안 생길 수 있음).`);
};
