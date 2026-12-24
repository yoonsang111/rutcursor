// 판매자 확인: 와그·KLOOK 에서 코스로 검색해 한국어 투어의 상세 페이지를 열고 판매자 이름·가격만 찍는다 (운영사 이름 검색으로는 못 찾는 상품용).
// 읽기만 하고 버튼을 누르지 않는다. KLOOK 이 로봇 확인을 띄우면 바로 멈춘다.
// 사용법: node trial-sellers.mjs
import { openPage, openTabWithoutAutomation } from './browser.mjs';
import { SITES, searchSite, readOpenedSearch } from './search.mjs';
import { readPrice } from './detail.mjs';

const WAUG_Q = ['멜버른 그레이트 오션로드 투어', '멜버른 필립아일랜드 투어', '멜버른 퍼핑빌리 투어', '멜버른 소그룹 방송인'];
const KLOOK_Q = ['멜버른 그레이트 오션로드 한국어 투어', '멜버른 필립아일랜드 한국어 투어', '시드니 블루마운틴 한국어 투어', '시드니 포트스테판 한국어 투어'];
const COURSE = /그레이트\s?오션|필립\s?(아일랜드|섬)|퍼핑\s?빌리|블루\s?마운틴|포트\s?(스테판|스티븐)/;
const KOREAN = /한국|한인|방송인|찐|오지나라|지그재그|놀러와|무한|조이/;
const AVOID = /입장권|단독|프라이빗|렌터카|유심|공항|스냅|헬리콥터|스카이다이빙/;
const KLOOK_MAX = 14;
const line = (e) => String(e.message).split('\n')[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const readSeller = async (tab, siteKey, it) => {
  await tab.goto(it.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await tab.waitForTimeout(3000);
  if (siteKey === 'klook') {
    for (let i = 0; i < 8; i++) {
      await tab.mouse.wheel(0, 1600).catch(() => {});
      await tab.waitForTimeout(400);
    }
  }
  const price = await readPrice(tab);
  const d = await tab.evaluate(() => {
    const html = document.documentElement.outerHTML;
    const text = document.body.innerText || '';
    const pick = (re, s) => (s.match(re) || [])[1]?.trim();
    return {
      blocked: /captcha-delivery\.com|cf-challenge/i.test(html.slice(0, 5000)),
      seller: pick(/\\?"seller\\?"\s*:\s*\{[^{}]{0,200}?\\?"name\\?"\s*:\s*\\?"([^"\\]{2,80})/, html),
      operator: pick(/운영업체:\s*([^\n]{2,60})/, text),
      merchant: pick(/판매자 상세정보\s*\n+\s*([^\n]{2,60})/, text),
      korean: /한국어/.test(text),
      meet: [...new Set(text.match(/[^\n]{0,30}(?:Bourke|Russell|Pitt|Wheat)[^\n]{0,40}/g) || [])].slice(0, 2),
    };
  });
  return { ...d, price: it.price || price?.price };
};
const report = (site, it, d) =>
  console.log(`▶ [${site}] ${d.operator || d.seller || d.merchant || '판매자 못 찾음'}${d.merchant && d.operator ? ` / ${d.merchant}` : ''} | ${d.price || '?'}원 | ${it.name} | ${it.url}${d.meet.length ? ` | ${d.meet.join(' ; ')}` : ''}`);

// KLOOK 검색 탭은 자동화 연결 전에 연다 (trial-pick 과 같은 방식)
const klook = new Map();
for (const q of KLOOK_Q) {
  await openTabWithoutAutomation(SITES.klook.searchUrls(q)[0]);
  await sleep(9000);
  const s = await openPage();
  try {
    const tabs = s.page.context().pages().filter((p) => p !== s.page && p.url().includes('klook.com'));
    if (!tabs.length) throw new Error('탭 없음');
    const { items } = await readOpenedSearch(tabs.at(-1), 'klook');
    for (const t of tabs) await t.close().catch(() => {});
    const hits = items.filter((it) => COURSE.test(it.name) && !AVOID.test(it.name));
    console.log(`KLOOK "${q}": ${items.length}개, 코스 맞음 ${hits.length}개, 한국어 표시 ${hits.filter((it) => KOREAN.test(it.name)).length}개`);
    hits.forEach((it) => klook.set(it.externalId, it));
    if (!items.length) break;
  } catch (e) {
    console.log(`KLOOK "${q}" 실패: ${line(e)}`);
  } finally {
    await s.close();
  }
}

const session = await openPage();
const ctx = session.page.context();
try {
  const klookJob = async () => {
    const list = [...klook.values()].sort((a, b) => KOREAN.test(b.name) - KOREAN.test(a.name));
    list.slice(KLOOK_MAX).forEach((it) => console.log(`  (KLOOK 안 읽음) ${it.name}`));
    const tab = await ctx.newPage();
    for (const it of list.slice(0, KLOOK_MAX)) {
      try {
        const d = await readSeller(tab, 'klook', it);
        if (d.blocked) {
          console.log('🤖 KLOOK 로봇 확인 — 여기서 멈춤');
          break;
        }
        report('KLOOK', it, d);
      } catch (e) {
        console.log(`KLOOK 못 읽음 ${it.name}: ${line(e)}`);
      }
    }
    await tab.close().catch(() => {});
  };
  const waugJob = async () => {
    const found = new Map();
    for (const q of WAUG_Q) {
      const { items } = await searchSite(session.page, 'waug', q, { isRelevant: (it) => COURSE.test(it.name), log: () => {} });
      const hits = items.filter((it) => COURSE.test(it.name) && !AVOID.test(it.name));
      console.log(`와그 "${q}": ${items.length}개, 코스 맞음 ${hits.length}개`);
      hits.forEach((it) => found.set(it.externalId, it));
    }
    const queue = [...found.values()];
    console.log(`와그 읽을 상품 ${queue.length}개`);
    await Promise.all([1, 2, 3].map(async () => {
      const tab = await ctx.newPage();
      while (queue.length) {
        const it = queue.shift();
        try {
          report('와그', it, await readSeller(tab, 'waug', it));
        } catch (e) {
          console.log(`와그 못 읽음 ${it.name}: ${line(e)}`);
        }
      }
      await tab.close().catch(() => {});
    }));
  };
  await Promise.all([klookJob(), waugJob()]);
} finally {
  await session.close();
}
