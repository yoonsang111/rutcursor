// 트립닷컴 제휴 플랫폼에서 상품 주소를 제휴 링크로 바꾼다.
// 화면: https://kr.trip.com/partners/tools/deeplink/create
//   - 상품 주소 칸(textarea "입력하세요") + Trip_Sub1 칸(#view-form-common-ouid) → "제휴 링크 생성"
//   - 만들면 주소가 ?toolId=D... 로 바뀌고 "링크 복사" 버튼이 생긴다. 결과 링크는 그 버튼이 복사하는 글자.
// 만들 때마다 트립닷컴 쪽에 Ad ID(D...)가 하나씩 생긴다.

// Trip_Sub1 은 필수. 따로 안 정하면 이 값을 쓴다.
export const DEFAULT_SUB1 = 'tourstream';

export const TRIPCOM_CREATE = 'https://kr.trip.com/partners/tools/deeplink/create';

export class LoginRequiredError extends Error {
  constructor() {
    super('트립닷컴 로그인이 필요합니다. 전용 크롬의 트립닷컴 탭에서 메일 인증번호로 로그인해 주세요.');
    this.code = 'LOGIN_REQUIRED';
  }
}

// 트립닷컴 상품 주소를 한국 사이트·원화·한국어로 맞춘다 (sg./uk./www. → kr.)
export const normalizeTripcomUrl = (input) => {
  const u = new URL(String(input).trim());
  if (!/(^|\.)trip\.com$/.test(u.hostname)) throw new Error(`트립닷컴 주소가 아닙니다: ${input}`);
  u.hostname = 'kr.trip.com';
  // 다른 사람 제휴값이 섞여 오면 지운다 (우리 값은 플랫폼이 붙인다)
  ['Allianceid', 'SID', 'trip_sub1', 'trip_sub3', 'allianceid', 'sid'].forEach((k) => u.searchParams.delete(k));
  u.searchParams.set('curr', 'KRW');
  u.searchParams.set('locale', 'ko-KR');
  return u.toString();
};

// "링크 복사"가 클립보드에 넣는 글자를 가로챈다 (실제 클립보드는 건드리지 않아도 된다)
const captureCopies = (page) =>
  page.evaluate(() => {
    window.__copied = [];
    const orig = navigator.clipboard?.writeText?.bind(navigator.clipboard);
    if (navigator.clipboard) {
      navigator.clipboard.writeText = async (text) => {
        window.__copied.push(String(text));
        try { await orig?.(text); } catch {}
      };
    }
    document.addEventListener('copy', (e) => {
      const fromEvent = e.clipboardData?.getData('text/plain');
      const fromSelection = String(window.getSelection() || '');
      const t = fromEvent || fromSelection;
      if (t) window.__copied.push(t);
    }, true);
  });

const closeModals = async (page) => {
  for (let i = 0; i < 2; i++) {
    const close = page.locator('.ant-modal-close, [aria-label="Close"], [aria-label="close"]').first();
    if (await close.isVisible().catch(() => false)) await close.click({ timeout: 2000 }).catch(() => {});
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(300);
  }
};

// 막혔을 때 화면 상태를 로그로 남긴다 (캡처 없이 원인을 알 수 있게)
const describeScreen = (page) =>
  page.evaluate(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
    };
    const texts = (sel) =>
      [...document.querySelectorAll(sel)].filter(visible).map((e) => e.innerText.trim().replace(/\s+/g, ' ')).filter(Boolean);
    return {
      url: location.href,
      errors: texts('[class*="explain"], [role="alert"], .ant-message, .ant-notification, [class*="toast"]').slice(0, 10),
      erroredItems: texts('[class*="has-error"], [class*="hasError"]').slice(0, 10),
      dialogs: texts('[role="dialog"], .ant-modal, [class*="modal"], [class*="Modal"]').map((t) => t.slice(0, 300)).slice(0, 5),
      buttons: texts('button').slice(0, 30),
      fields: [...document.querySelectorAll('textarea, input[type="text"]')].filter(visible).map((e) => ({
        id: e.id || undefined,
        value: (e.value || '').slice(0, 150),
      })),
    };
  });

const isAffiliateLink = (s) => /trip\.com/.test(s) && /Allianceid=|trip_sub|\/t\//i.test(s);

export const convertTripcomLink = async (page, productUrl, { sub1 = '', timeoutMs = 20000 } = {}) => {
  const target = normalizeTripcomUrl(productUrl);
  await page.goto(TRIPCOM_CREATE, { waitUntil: 'domcontentloaded' });

  const urlBox = page.locator('textarea[placeholder="입력하세요"]').first();
  const ready = await urlBox.waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
  if (!ready || !page.url().includes('/partners/')) throw new LoginRequiredError();
  await closeModals(page);

  // 화면이 자동 입력(fill)을 값으로 받아들이지 않아 "트립닷컴 URL" 칸이 오류가 났다.
  // 사람처럼 한 글자씩 치고, Tab 으로 칸을 벗어나 화면이 값을 확정하게 한다.
  const typeInto = async (locator, text) => {
    await locator.click();
    await locator.fill('');
    await locator.pressSequentially(text, { delay: 5 });
    await locator.press('Tab');
  };
  await typeInto(urlBox, target);
  // Trip_Sub1 은 필수 칸(*)이다
  await typeInto(page.locator('#view-form-common-ouid'), sub1 || DEFAULT_SUB1);
  // 버튼을 누른 뒤 서버와 주고받은 내용·새 탭을 기록한다 (결과가 어디로 오는지 확인용)
  const traffic = [];
  const onResponse = async (res) => {
    const req = res.request();
    if (!['xhr', 'fetch'].includes(req.resourceType())) return;
    const body = await res.text().catch(() => '');
    traffic.push({ method: req.method(), url: res.url().slice(0, 200), status: res.status(), body: body.slice(0, 500) });
  };
  const newTabs = [];
  const onNewPage = (p) => newTabs.push(p);
  page.on('response', onResponse);
  page.context().on('page', onNewPage);

  const createBtn = page.getByRole('button', { name: '제휴 링크 생성' });
  await createBtn.scrollIntoViewIfNeeded().catch(() => {});
  await createBtn.click({ timeout: 5000 });

  // 만들어지면 주소에 toolId 가 붙고 "링크 복사" 버튼이 생긴다
  await page.waitForURL(/toolId=D\d+/, { timeout: timeoutMs }).catch(() => {});
  const copyBtn = page.getByRole('button', { name: '링크 복사' });
  const appeared = await copyBtn.waitFor({ timeout: 5000 }).then(() => true).catch(() => false);
  page.off('response', onResponse);
  page.context().off('page', onNewPage);
  if (!appeared) {
    const screen = await describeScreen(page);
    const tabs = newTabs.map((p) => p.url());
    for (const p of newTabs) await p.close().catch(() => {});
    throw new Error(
      `"제휴 링크 생성" 뒤에 "링크 복사" 버튼이 나오지 않았습니다.\n` +
        `화면 상태:\n${JSON.stringify(screen, null, 2)}\n` +
        `새로 열린 탭: ${JSON.stringify(tabs)}\n` +
        `버튼 누른 뒤 서버 통신 ${traffic.length}건:\n${JSON.stringify(traffic, null, 2)}`,
    );
  }
  const toolId = new URL(page.url()).searchParams.get('toolId') || undefined;

  await captureCopies(page);
  await copyBtn.click();
  await page.waitForTimeout(800);
  const copied = await page.evaluate(() => window.__copied || []);
  const affiliateUrl = copied.map((s) => s.trim()).find(isAffiliateLink);
  if (!affiliateUrl) {
    throw new Error(`링크는 만들어졌지만(${toolId}) 복사된 글자에서 제휴 링크를 찾지 못했습니다: ${JSON.stringify(copied).slice(0, 300)}`);
  }
  return { productUrl: target, affiliateUrl, toolId };
};
