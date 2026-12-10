// 로그인해 둔 전용 크롬 프로필을 자동화로 연다.
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

export const PROFILE_DIR = process.env.PICKS_PROFILE_DIR || path.join(os.homedir(), 'tourstream-chrome-profile');

export const openProfile = async ({ headless = true } = {}) =>
  chromium.launchPersistentContext(PROFILE_DIR, {
    channel: 'chrome', // 맥북에 설치된 진짜 크롬 (따로 브라우저를 내려받지 않는다)
    headless,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    viewport: { width: 1440, height: 900 },
    // Playwright 는 기본으로 가짜 키체인을 써서, 사람이 로그인해 둔 쿠키를 못 읽는다. 진짜 키체인을 쓰게 한다.
    ignoreDefaultArgs: ['--use-mock-keychain', '--password-store=basic'],
  });
