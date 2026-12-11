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

const isAffiliateLink = (s) =>
  /trip\.com/i.test(s) && (/Allianceid=|trip_sub/i.test(s) || (/\/(t|w|s)\/[A-Za-z0-9]+/.test(s) && !String(s).includes('?')));

// 단축 링크: 쿼리(?) 없이 짧은 주소 (예: https://kr.trip.com/t/abc123)
const isShortLink = (s) => !String(s).includes('?') && String(s).length < 80;

const URL_RE = /https?:\/\/[^\s"'<>\\]*trip\.com[^\s"'<>\\]*/gi;
// 서버 응답(JSON)은 / 가 \/ 로 적혀 올 수 있다
const extractLinks = (text = '') => String(text).replace(/\\\//g, '/').match(URL_RE) || [];
const toolIdFrom = (url) => {
  try {
    return new URL(url).searchParams.get('toolId') || undefined;
  } catch {
    return undefined;
  }
};

// 화면 글자·입력칸 값·링크 주소에서 트립닷컴 주소와 Ad ID(D숫자)를 모은다
const findLinksOnPage = async (page) => {
  const { text, values } = await page.evaluate(() => ({
    text: document.body.innerText,
    values: [
      ...[...document.querySelectorAll('input, textarea')].map((e) => e.value || ''),
      ...[...document.querySelectorAll('a[href]')].map((a) => a.href),
    ],
  }));
  const links = [...extractLinks(text), ...values.flatMap(extractLinks)];
  const ids = (text.match(/새로운\s*제휴\s*링크[\s\S]{0,400}/) || [''])[0].match(/D\d{6,}/);
  return { links, toolId: ids ? ids[0] : undefined };
};

// shorten: "단축된 링크로 만들기" 체크 여부. 대표 결정(2026-12-11)으로 기본은 하지 않는다(긴 링크로도 추적 동일).
export const convertTripcomLink = async (page, productUrl, { sub1 = '', timeoutMs = 20000, shorten = false } = {}) => {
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

  // 만들어지면 같은 화면 아래에 "새로운 제휴링크" 칸이 생긴다.
  // 거기서 "단축된 링크로 만들기"를 체크한 뒤 복사 버튼을 눌러, 복사되는 짧은 링크를 쓴다.
  // 복사로 못 얻으면 칸에 적힌 링크·서버 응답 속 링크를 쓴다 (짧은 링크 우선).
  await captureCopies(page);
  // "새로운 제휴링크" 제목과 복사 버튼을 함께 품은 칸 (제목만 있는 작은 칸을 잡지 않게)
  const section = page
    .locator('div, section')
    .filter({ hasText: /새로운\s*제휴\s*링크/ })
    .filter({ has: page.getByText(/복사/) })
    .last();
  let affiliateUrl;
  let toolId;
  let triedCopy = false;
  let shortChecked = false;
  let shortHint = [];
  const sectionShown = await section.waitFor({ state: 'visible', timeout: timeoutMs }).then(() => true).catch(() => false);
  if (sectionShown) {
    // 단축 링크 체크: 이름에 "단축"이 붙은 체크박스 → "단축" 글자(라벨) 순으로, 화면 전체에서 찾는다
    const named = page.getByRole('checkbox', { name: /단축/ }).first();
    if (shorten && (await named.count()) > 0) {
      await named.check({ force: true, timeout: 3000 }).then(() => (shortChecked = true)).catch(() => {});
    }
    if (shorten && !shortChecked) {
      const label = page.getByText(/단축/).last();
      if ((await label.count()) > 0) {
        await label.click({ timeout: 3000 }).then(() => (shortChecked = true)).catch(() => {});
      }
    }
    if (shorten && !shortChecked) {
      shortHint = await page.evaluate(() =>
        [...document.querySelectorAll('label, span, div')]
          .map((e) => e.innerText?.trim())
          .filter((t) => t && /단축|short/i.test(t) && t.length < 60)
          .slice(0, 5),
      );
    }
    // 짧은 링크로 바뀔 때까지 기다린다: 칸의 글자가 바뀌거나 최대 10초
    if (shortChecked) {
      const beforeText = await section.innerText().catch(() => '');
      const until = Date.now() + 10000;
      while (Date.now() < until) {
        await page.waitForTimeout(500);
        const now = await section.innerText().catch(() => '');
        if (now !== beforeText) {
          await page.waitForTimeout(500);
          break;
        }
      }
    }

    await page.evaluate(() => (window.__copied = []));
    triedCopy = true;
    const copyCtl = section.getByRole('button', { name: /복사/ }).or(section.getByText(/복사/)).last();
    await copyCtl.click({ timeout: 3000 }).catch(() => (triedCopy = false));
    await page.waitForTimeout(1000);
  }
  const copied = await page.evaluate(() => window.__copied || []);
  const found = await findLinksOnPage(page);
  const fromTraffic = traffic.flatMap((t) => extractLinks(t.body));
  // 복사 버튼이 실제로 복사한 주소를 1순위로 쓴다 (단축 링크는 도메인이 다를 수 있어 모양으로 거르지 않는다)
  const copiedUrl = [...copied].reverse().map((x) => x.trim()).find((x) => /^https?:\/\/\S+$/.test(x));
  const candidates = [...found.links, ...fromTraffic].map((x) => x.trim()).filter(isAffiliateLink);
  // 우리 꼬리표(trip_sub1)가 제대로 붙은 링크를 우선한다. 복사 버튼은 trip_sub1 이 빈 주소를 줄 때가 있다(2026-12-11).
  const wantSub1 = sub1 || DEFAULT_SUB1;
  const hasOurSub1 = (x) => /[?&]trip_sub1=([^&]*)/i.exec(x)?.[1] === encodeURIComponent(wantSub1);
  affiliateUrl = candidates.find(hasOurSub1) || copiedUrl || candidates.find(isShortLink) || candidates[0];
  // 그래도 긴 주소에 trip_sub1 이 비어 있으면 직접 채운다 (트립닷컴이 붙여 주는 값과 같은 칸)
  if (affiliateUrl && affiliateUrl.includes('?') && !hasOurSub1(affiliateUrl)) {
    try {
      const u = new URL(affiliateUrl);
      u.searchParams.set('trip_sub1', wantSub1);
      affiliateUrl = u.toString();
    } catch {}
  }
  toolId = found.toolId || toolIdFrom(page.url());
  page.off('response', onResponse);
  page.context().off('page', onNewPage);
  if (!affiliateUrl) {
    const screen = await describeScreen(page);
    const tabs = newTabs.map((p) => p.url());
    for (const p of newTabs) await p.close().catch(() => {});
    const sectionText = await section.innerText().catch(() => '(새로운 제휴링크 칸 없음)');
    throw new Error(
      `"제휴 링크 생성" 뒤에 제휴 링크를 찾지 못했습니다.\n` +
        `새로운 제휴링크 칸 글자:\n${sectionText.slice(0, 600)}\n` +
        `새 칸 나타남: ${sectionShown ? '예' : '아니오'} / 단축 체크: ${shortChecked ? '함' : '못 함'} / 복사 시도: ${triedCopy ? '함' : '못 함'} / 복사된 글자: ${JSON.stringify(await page.evaluate(() => window.__copied || []))}\n` +
        `화면 상태:\n${JSON.stringify(screen, null, 2)}\n` +
        `새로 열린 탭: ${JSON.stringify(tabs)}\n` +
        `버튼 누른 뒤 서버 통신 ${traffic.length}건:\n${JSON.stringify(traffic, null, 2)}`,
    );
  }
  return { productUrl: target, affiliateUrl, toolId, isShort: isShortLink(affiliateUrl), shortChecked, shortHint, copied, pageLinks: candidates };
};
