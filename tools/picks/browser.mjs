// 로그인해 둔 상품 발굴 전용 크롬을 쓴다.
//
// 기본: 항상 켜 둔 전용 크롬(open-login-browser.sh 로 연 것)에 접속한다.
//   사람이 로그인한 그 창을 그대로 쓰므로 크롬을 끌 필요가 없고, 키체인 문제도 없다.
//   접속 통로는 맥북 안(127.0.0.1)에서만 열린다.
// 예비: 전용 크롬이 꺼져 있으면 같은 프로필로 크롬을 직접 띄운다(창 없이).
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';

export const PROFILE_DIR = process.env.PICKS_PROFILE_DIR || path.join(os.homedir(), 'tourstream-chrome-profile');
export const CDP_URL = process.env.PICKS_CDP_URL || 'http://127.0.0.1:9222';

const tryConnect = async () => {
  try {
    return await chromium.connectOverCDP(CDP_URL, { timeout: 5000 });
  } catch {
    return null;
  }
};

// { page, close } 를 돌려준다. close 는 이 작업이 연 것만 닫는다 (켜 둔 전용 크롬은 그대로 둔다).
export const openPage = async () => {
  const browser = await tryConnect();
  if (browser) {
    const context = browser.contexts()[0];
    const page = await context.newPage();
    console.log('[browser] 켜져 있는 전용 크롬에 접속했습니다.');
    return {
      page,
      close: async () => {
        await page.close().catch(() => {});
        // connectOverCDP 로 붙은 경우 browser.close() 는 연결만 끊고 크롬은 끄지 않는다
        await browser.close().catch(() => {});
      },
    };
  }

  console.log('[browser] 전용 크롬이 꺼져 있어 같은 프로필로 직접 띄웁니다.');
  try {
    const context = await chromium.launchPersistentContext(PROFILE_DIR, {
      channel: 'chrome',
      headless: true,
      locale: 'ko-KR',
      timezoneId: 'Asia/Seoul',
      viewport: { width: 1440, height: 900 },
      // Playwright 기본값(가짜 키체인)이면 사람이 로그인해 둔 쿠키를 못 읽는다
      ignoreDefaultArgs: ['--use-mock-keychain', '--password-store=basic'],
    });
    const page = context.pages()[0] || (await context.newPage());
    return { page, close: () => context.close() };
  } catch (err) {
    if (/ProcessSingleton|SingletonLock/.test(err.message)) {
      throw new Error(
        '전용 크롬이 켜져 있지만 접속 통로 없이 열려 있습니다. 전용 크롬을 ⌘+Q 로 끈 뒤 open-login-browser.sh 로 다시 열어 주세요.',
      );
    }
    throw err;
  }
};

// 자동 조작 없이 전용 크롬에 새 탭으로 주소를 연다 (맥 open 명령 = 사람이 연 것과 같은 방식).
// 봇 차단(DataDome 등)이 페이지를 열 때 자동 조작 흔적을 보고 막는 사이트용.
// 반드시 자동화 연결(openPage)이 없을 때 부른다.
export const openTabWithoutAutomation = async (url) => {
  await promisify(execFile)('open', ['-na', 'Google Chrome', '--args', `--user-data-dir=${PROFILE_DIR}`, url]);
};

// 이미 열려 있는 탭 중 주소가 맞는 것을 자동화로 붙잡는다 (읽기·닫기용)
export const attachToTab = async (urlPart) => {
  const browser = await chromium.connectOverCDP(CDP_URL, { timeout: 5000 });
  const context = browser.contexts()[0];
  const page = context.pages().find((p) => p.url().includes(urlPart));
  return {
    page,
    close: async () => {
      if (page) await page.close().catch(() => {});
      await browser.close().catch(() => {});
    },
  };
};
