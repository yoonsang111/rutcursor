// 투어 운영사 확인 시험: 코스마다 판매처 검색 → 상위 몇 개의 상세 페이지 → 운영사·조건이 적힌 글자를 로그에 찍는다.
// 재는 것: 판매처가 운영사 이름을 보여 주는지, 같은 운영사의 투어가 2곳 이상에서 잡히는지.
// 읽기만 한다: 등록, 제휴 링크 변환, Claude 호출을 하지 않는다.
// 사용법: node trial-tours.mjs [설정파일=trial-tours.json]
import fs from 'node:fs';
import { openPage, openTabWithoutAutomation } from './browser.mjs';
import { SITES, searchSite, readOpenedSearch } from './search.mjs';
import { readPrice } from './detail.mjs';

const cfg = JSON.parse(fs.readFileSync(process.argv[2] || 'trial-tours.json', 'utf8'));
if (process.env.TOUR_SITES) cfg.sites = process.env.TOUR_SITES.split(/\s+/).filter((s) => SITES[s]); // 일부 판매처만
const squash = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
const firstLine = (err) => String(err.message).split('\n')[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const searchUrl = (siteKey, keyword) => {
  const first = SITES[siteKey].searchUrls(keyword)[0];
  return typeof first === 'string' ? first : first.url;
};

// 상세 페이지에서 운영사 후보와 조건 줄을 뽑는다. detail.mjs 와 달리 앞 7,000자에서 자르지 않는다.
const readTour = async (page, url) => {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(4000);
  const price = await readPrice(page);
  for (let i = 0; i < 10; i++) {
    await page.mouse.wheel(0, 1600).catch(() => {});
    await page.waitForTimeout(500);
  }
  for (const label of ['더보기', '상세정보 더보기', '상품 설명 더보기', '펼치기', '자세히 보기', '판매자 정보', '파트너 정보']) {
    const btn = page.getByRole('button', { name: label }).first();
    if (await btn.isVisible().catch(() => false)) await btn.click({ timeout: 2000 }).catch(() => {});
  }
  await page.waitForTimeout(1000);
  return {
    price: price?.price,
    ...(await page.evaluate(() => {
      const html = document.documentElement.outerHTML;
      if (/captcha-delivery\.com|datadome|cf-challenge/i.test(html.slice(0, 5000))) return { blocked: true };
      const lines = (document.body.innerText || '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
      const around = (re, before, after, max) => {
        const out = [];
        lines.forEach((l, i) => {
          if (out.length < max && re.test(l)) out.push(lines.slice(Math.max(0, i - before), i + after + 1).join(' / ').slice(0, 260));
        });
        return [...new Set(out)];
      };
      // 화면 데이터(JSON)에 든 판매자·공급사 이름
      const data = new Map();
      const re = /\\?"([A-Za-z_]*(?:supplier|merchant|seller|operator|vendor|provider|partner|guide|brand|company)[A-Za-z_]*)\\?"\s*:\s*(?:\{[^{}]{0,200}?\\?"name\\?"\s*:\s*)?\\?"([^"\\]{2,80})\\?"/gi;
      for (const m of html.matchAll(re)) {
        if (/^(https?:|\/|true|false|null|\d+$)/i.test(m[2])) continue;
        // 화면 번역 문구(와그의 msg_…·term_… 등)는 운영사가 아닌데 자리를 다 채웠다 (2026-12-23 첫 시험)
        if (/^(msg|term|btn|label|title|activity|company_info|partnership|brand_?story)_?|_(title|msg|guide|desc|text|label)$/i.test(m[1])) continue;
        const k = `${m[1]}=${m[2]}`;
        data.set(k, (data.get(k) || 0) + 1);
        if (data.size >= 25) break;
      }
      return {
        title: document.title,
        length: lines.join('\n').length,
        images: document.images.length,
        head: lines.slice(0, 200).filter((l) => l.length > 8).slice(0, 14).join(' / ').slice(0, 700),
        operator: around(/운영사|판매자|공급|제공\s*(업체|사)|주최|현지\s*(업체|여행사|파트너)|상호|파트너|여행사|operator|operated|supplier|merchant|provided by|pty|tours\b/i, 1, 2, 10),
        data: [...data.keys()],
        // 이름이 아니라 번호·객체로 들어 있는 경우를 보려고 원문도 조금 남긴다
        raw: [...new Set([...html.matchAll(/\\?"(?:tour_?)?(?:provider|supplier|partner|vendor|seller|operator)s?(?:_?(?:id|name|info|title|nickname))?\\?"\s*:.{0,120}/gi)].map((m) => m[0].replace(/\s+/g, ' ')))].slice(0, 6),
        terms: around(/소요\s*시간|총\s*\d+\s*시간|\d+\s*시간|가이드|한국어|집합|미팅|픽업|출발\s*시간|포함|불포함|최소\s*(인원|출발)/, 0, 1, 16),
      };
    })),
  };
};

const total = {};
const bump = (site, key) => {
  total[site] ??= { found: 0, read: 0, blocked: 0, failed: 0 };
  total[site][key] += 1;
};
const blockedSites = new Set(); // 상세 페이지에서 로봇 확인이 뜬 판매처는 더 열지 않는다

for (const course of cfg.courses) {
  console.log(`\n████ ${course.id} · ${course.keyword} ████`);
  // 클룩은 자동화 연결 전에 검색 탭을 먼저 연다 (trial-pick 과 같은 방식)
  const preopened = new Set();
  for (const siteKey of cfg.sites.filter((s) => SITES[s].openWithoutAutomation)) {
    try {
      await openTabWithoutAutomation(searchUrl(siteKey, course.keyword));
      preopened.add(siteKey);
    } catch (err) {
      console.log(`(${SITES[siteKey].name}: 탭 열기 실패 — ${firstLine(err)})`);
    }
  }
  if (preopened.size) await sleep(12000);

  const matches = (it) => course.any.some((w) => squash(it.name).includes(squash(w)));
  const session = await openPage();
  try {
    for (const siteKey of cfg.sites) {
      const site = SITES[siteKey];
      let items = [];
      try {
        if (preopened.has(siteKey)) {
          const host = new URL(searchUrl(siteKey, course.keyword)).hostname.replace(/^www\./, '');
          const tabs = session.page.context().pages().filter((p) => p !== session.page && p.url().includes(host));
          if (!tabs.length) throw new Error('미리 연 탭을 찾지 못함');
          try {
            ({ items } = await readOpenedSearch(tabs.at(-1), siteKey));
          } finally {
            for (const t of tabs) await t.close().catch(() => {});
          }
        } else ({ items } = await searchSite(session.page, siteKey, course.keyword, { isRelevant: matches, log: () => {} }));
      } catch (err) {
        console.log(`\n━━ ${site.name}: 검색 실패 (${firstLine(err)})`);
        continue;
      }
      const hits = items.filter((it) => matches(it) && !cfg.avoid.some((w) => squash(it.name).includes(squash(w))));
      console.log(`\n━━ ${site.name}: 검색 ${items.length}개, 코스 맞음 ${hits.length}개`);
      hits.slice(cfg.perSite, cfg.perSite + 8).forEach((it) => console.log(`   (안 읽음) ${it.name}`));
      for (const it of hits.slice(0, cfg.perSite)) {
        bump(site.name, 'found');
        console.log(`\n▶ [${site.name}] ${it.name}\n  ${it.url}`);
        if (blockedSites.has(siteKey)) {
          bump(site.name, 'blocked');
          console.log('  🤖 앞에서 로봇 확인이 떠서 열지 않음');
          continue;
        }
        const tab = await session.page.context().newPage();
        try {
          const d = await readTour(tab, it.url);
          if (d.blocked) {
            blockedSites.add(siteKey);
            bump(site.name, 'blocked');
            console.log('  🤖 로봇 확인 화면이라 못 읽음');
            continue;
          }
          bump(site.name, 'read');
          console.log(`  가격 ${it.price || d.price || '?'} · 글자 ${d.length} · 이미지 ${d.images}\n  머리: ${d.head}`);
          console.log(`  데이터: ${d.data.join(' | ') || '없음'}`);
          d.raw.forEach((l) => console.log(`  원문: ${l}`));
          d.operator.forEach((l) => console.log(`  운영사? ${l}`));
          d.terms.forEach((l) => console.log(`  조건: ${l}`));
        } catch (err) {
          bump(site.name, 'failed');
          console.log(`  못 읽음 (${firstLine(err)})`);
        } finally {
          await tab.close().catch(() => {});
        }
      }
    }
  } finally {
    await session.close();
  }
}
console.log(`\n━━ 합계 ━━\n${JSON.stringify(total, null, 2)}`);
