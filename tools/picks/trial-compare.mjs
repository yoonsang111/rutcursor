// 투어 6곳 비교 시험 (KLOOK·줌줌투어·마이리얼트립·와그·NOL·여기어때).
// 코스 이름과 운영사 이름으로 모두 검색 → 상세 페이지의 판매자 이름·가격·집합 장소를 ROW 한 줄(JSON)로 찍는다. 묶기는 로그를 보고 한다.
// 읽기만 하고 버튼은 누르지 않는다 (와그는 첫 '더보기' 가 후기 화면으로 넘어간다, 2026-12-24). 저장소가 공개라 후기·본문은 찍지 않는다.
// 사용법: node trial-compare.mjs   (COMPARE_SITES="yeogi nol" 이면 일부만)
import { openPage, openTabWithoutAutomation } from './browser.mjs';
import { SITES, searchSite, readOpenedSearch } from './search.mjs';
import { readPrice } from './detail.mjs';

const COURSES = ['시드니 블루마운틴', '시드니 포트스테판', '시드니 헌터밸리', '시드니 울릉공', '멜버른 그레이트오션로드', '멜버른 필립아일랜드', '멜버른 퍼핑빌리'];
const OPERATORS = ['지그재그투어', '놀러와 시드니', '호주무한투어', '오지나라투어', '찐투어'];
const COURSE = /그레이트\s?오션|남극바다|필립\s?(아일랜드|섬)|펭귄|퍼핑|블루\s?마운틴|포트\s?(스테판|스티븐)|헌터\s?(밸리|벨리)|울릉공|키아마/;
const HINT = /방송인|찐|오지나라|지그재그|놀러와|무한|보법|에겐|다이렉트 선셋|뉴 ?포트|스포츠스타|k-?pop|한국|한인|독점/i;
const AVOID = /입장권|단독|프라이빗|VIP|렌터카|유심|스냅|헬리콥터|스카이\s?다이빙|픽업 ?투어/i;
const ZZ = 'https://www.zoomzoomtour.com';
const YEOGI_CITY = ['https://www.yeogi.com/experience/list?keyword=시드니&searchType=CITY&id=80112', 'https://www.yeogi.com/experience/list?keyword=멜버른'];
const MAX = { myrealtrip: 45, waug: 50, nol: 45, zoomzoom: 45, yeogi: 45, klook: 6 };
const KLOOK_Q = ['시드니 한국어 가이드 투어', '멜버른 한국어 가이드 투어'];
const KLOOK_DONE = /activity\/(206209|206037|196948|167648|23811|228065|118112|161793)/; // 이미 읽은 것
const NAMES = { zoomzoom: '줌줌투어', yeogi: '여기어때' };
const only = (process.env.COMPARE_SITES || '').split(/\s+/).filter(Boolean);
const on = (s) => !only.length || only.includes(s);
const line = (e) => String(e.message).split('\n')[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nm = (s) => NAMES[s] || SITES[s].name;

const Q = '\\\\?"';
const nameIn = (key) => `${Q}${key}${Q}\\s*:\\s*(?:\\{[^{}]{0,200}?${Q}name${Q}\\s*:\\s*)?${Q}([^"\\\\]{2,80})`;
const SELLER = { myrealtrip: nameIn('partner'), waug: nameIn('seller'), nol: nameIn('supplierPartner'), zoomzoom: nameIn('partnerName'), yeogi: nameIn('(?:partnerName|sellerName|supplierName|vendorName|guideName|partner|supplier)'), klook: null };

const readTour = async (tab, site, url) => {
  await tab.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await tab.waitForTimeout(3000);
  for (let i = 0; i < 6; i++) {
    await tab.mouse.wheel(0, 1700).catch(() => {});
    await tab.waitForTimeout(300);
  }
  const price = await readPrice(tab);
  const d = await tab.evaluate(({ re, probe }) => {
    const html = document.documentElement.outerHTML;
    if (/captcha-delivery\.com|cf-challenge/i.test(html.slice(0, 5000))) return { blocked: true };
    const text = document.body.innerText || '';
    const uniq = (xs, n) => [...new Set(xs.map((x) => x.replace(/\s+/g, ' ').trim()))].slice(0, n);
    const op = text.match(/운영업체:\s*([^\n]{2,60})/) || (re && html.match(new RegExp(re)));
    return {
      seller: op ? op[1].trim() : null,
      h1: document.querySelector('h1')?.innerText.trim().slice(0, 110),
      hours: (text.match(/\d+(?:\.\d+)?\s*시간(?:\s*\d+\s*분)?(?=\s*(?:소요|이용|$))/m) || text.match(/\d+\s*시간/) || [])[0],
      meet: uniq(text.match(/\d[\d-]* ?(?:Little )?(?:Bourke|Russell|Pitt|Wheat|Flinders|Spencer|Elizabeth|George|Swanston)/gi) || [], 3),
      times: uniq(text.match(/[^\n]{0,14}(?:0?[5-9]|1[0-5])[:시]\s?\d{2}[^\n]{0,10}/g) || [], 3),
      offers: uniq([...html.matchAll(/"(lowPrice|highPrice|price)"\s*:\s*"?(\d+(?:\.\d+)?)/g)].map((m) => `${m[1]}=${m[2]}`), 5),
      ...(probe
        ? { probe: uniq([...html.matchAll(/\\?"([A-Za-z_]*(?:partner|seller|supplier|vendor|provider|company|guide|host)[A-Za-z_]*)\\?"\s*:\s*\\?"([^"\\]{2,50})/gi)].map((m) => `${m[1]}=${m[2]}`), 14), near: uniq(text.match(/(?:판매자|가이드|파트너|운영|제공)[^\n]{0,20}\n[^\n]{2,40}/g) || [], 8) }
        : {}),
    };
  }, { re: SELLER[site], probe: site === 'yeogi' });
  return { ...d, detail: price?.price };
};

const pickList = (site, items) => {
  const m = new Map();
  for (const it of items) if (COURSE.test(it.name) && !AVOID.test(it.name) && !m.has(it.externalId)) m.set(it.externalId, it);
  const list = [...m.values()].sort((a, b) => HINT.test(b.name) - HINT.test(a.name));
  console.log(`■ ${nm(site)}: 후보 ${list.length}개 중 ${Math.min(list.length, MAX[site])}개 읽음`);
  return list.slice(0, MAX[site]);
};

const linkCards = async (page, re, make) => {
  for (let i = 0; i < 10; i++) {
    await page.mouse.wheel(0, 2000).catch(() => {});
    await page.waitForTimeout(350);
  }
  const xs = await page.evaluate((src) => [...document.querySelectorAll('a[href]')].map((a) => [a.href, a.innerText]).filter(([h, t]) => new RegExp(src).test(h) && t.trim()), re.source);
  return xs.map(([h, t]) => {
    const amounts = [...t.matchAll(/([\d,]{4,})\s*\n?\s*원/g)].map((m) => Number(m[1].replace(/,/g, ''))).filter((n) => n >= 1000);
    return { externalId: h.match(re)[1], name: t.replace(/\s+/g, ' ').trim().slice(0, 130), price: amounts.length ? Math.min(...amounts) : undefined, url: make(h) };
  });
};

const collect = async (ctx, site) => {
  const out = [];
  if (SITES[site]) {
    const queue = [...COURSES.map((c) => `${c} 투어`), ...OPERATORS];
    await Promise.all([1, 2].map(async () => {
      const page = await ctx.newPage();
      while (queue.length) {
        const q = queue.shift();
        try {
          const { items } = await searchSite(page, site, q, { isRelevant: (it) => COURSE.test(it.name), log: () => {} });
          console.log(`  ${nm(site)} "${q}": ${items.length}개, 코스 맞음 ${items.filter((it) => COURSE.test(it.name)).length}개`);
          out.push(...items);
        } catch (e) {
          console.log(`  ${nm(site)} "${q}" 검색 실패: ${line(e)}`);
        }
      }
      await page.close().catch(() => {});
    }));
    return out;
  }
  const page = await ctx.newPage();
  const urls = site === 'zoomzoom' ? ['zone/63', 'zone/75', 's/63', 's/75'].map((u) => `${ZZ}/${u}`) : [...YEOGI_CITY, ...[...OPERATORS, ...COURSES.map((c) => c.split(' ')[1])].map((k) => `https://www.yeogi.com/experience/list?keyword=${encodeURIComponent(k)}`)];
  const cards = () => (site === 'zoomzoom' ? linkCards(page, /\/tour\/(\d+)/, (h) => `${ZZ}/tour/${h.match(/\/tour\/(\d+)/)[1]}`) : linkCards(page, /\/experience\/detail\/.*-p(\d+)/, (h) => h.split('?')[0]));
  for (const u of urls) {
    try {
      await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForTimeout(2500);
      const xs = await cards();
      console.log(`  ${nm(site)} ${decodeURIComponent(u).slice(-45)}: ${xs.length}개, 코스 맞음 ${xs.filter((x) => COURSE.test(x.name)).length}개`);
      out.push(...xs);
    } catch (e) {
      console.log(`  ${nm(site)} ${u} 실패: ${line(e)}`);
    }
  }
  if (site === 'zoomzoom') {
    for (const c of COURSES) {
      try {
        const box = page.locator('input[placeholder*="어디로"]:visible').first();
        await box.click({ timeout: 4000 });
        await box.fill(c.split(' ')[1]);
        await page.waitForTimeout(1000);
        await box.press('Enter');
        await page.waitForTimeout(3000);
        out.push(...(await cards()));
      } catch (e) {
        console.log(`  줌줌투어 "${c}" 실패: ${line(e)}`);
      }
    }
  }
  await page.close().catch(() => {});
  return out;
};

const readAll = async (ctx, site, items) => {
  const queue = pickList(site, items);
  let stop = false;
  await Promise.all(Array.from({ length: site === 'klook' ? 1 : 3 }, async () => {
    const tab = await ctx.newPage();
    while (queue.length && !stop) {
      const it = queue.shift();
      try {
        const d = await readTour(tab, site, it.url);
        if (d.blocked) {
          stop = true;
          console.log(`🤖 ${nm(site)} 로봇 확인 — 여기서 멈춤 (남은 ${queue.length + 1}개)`);
          break;
        }
        console.log(`ROW ${JSON.stringify({ site: nm(site), seller: d.seller, card: it.price, ...d, name: d.h1 && d.h1.length > 8 ? d.h1 : it.name, url: it.url, h1: undefined })}`);
      } catch (e) {
        console.log(`못 읽음 ${nm(site)} ${it.name}: ${line(e)}`);
      }
      if (site === 'klook') await sleep(5000);
    }
    await tab.close().catch(() => {});
  }));
};

// KLOOK 검색 탭은 자동화 연결 전에 연다 (trial-pick 과 같은 방식)
const klookItems = [];
if (on('klook')) {
  for (const q of KLOOK_Q) {
    let s;
    try {
      await openTabWithoutAutomation(SITES.klook.searchUrls(q)[0]);
      await sleep(9000);
      s = await openPage();
      const tabs = s.page.context().pages().filter((p) => p !== s.page && p.url().includes('klook.com'));
      if (!tabs.length) throw new Error('탭 없음');
      const { items } = await readOpenedSearch(tabs.at(-1), 'klook');
      for (const t of tabs) await t.close().catch(() => {});
      console.log(`  KLOOK "${q}": ${items.length}개 · ${items.map((it) => it.name.slice(0, 40)).join(' | ')}`);
      if (!items.length) break;
      klookItems.push(...items.filter((it) => !KLOOK_DONE.test(it.url)));
    } catch (e) {
      console.log(`  KLOOK "${q}" 실패: ${line(e)}`);
    } finally {
      await s?.close();
    }
  }
}
const session = await openPage();
const ctx = session.page.context();
try {
  await Promise.all(['klook', 'zoomzoom', 'myrealtrip', 'waug', 'nol', 'yeogi'].filter(on).map(async (site) => {
    try {
      await readAll(ctx, site, site === 'klook' ? klookItems : await collect(ctx, site));
    } catch (e) {
      console.log(`${nm(site)} 실패: ${line(e)}`);
    }
  }));
} finally {
  await session.close();
}
