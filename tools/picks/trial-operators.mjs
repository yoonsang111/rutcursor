// 운영사 이름으로 찾는 2차 시험: 운영사(+코스)로 검색 → 상세 페이지의 판매자 이름 확인 → 맞는 투어의 조건 줄만 로그에 남긴다.
// 재는 것: 같은 운영사의 같은 투어가 판매처 2곳 이상에 실제로 몇 개나 있는지.
// 읽기만 한다: 등록, 제휴 링크 변환, Claude 호출을 하지 않는다.
// 저장소가 공개라 실행 기록도 공개다: 본문 전체나 후기는 찍지 않고 조건이 적힌 짧은 줄만 찍는다.
// 사용법: node trial-operators.mjs [설정파일=trial-operators.json]
import fs from 'node:fs';
import { openPage } from './browser.mjs';
import { SITES, searchSite } from './search.mjs';
import { readPrice } from './detail.mjs';

const cfg = JSON.parse(fs.readFileSync(process.argv[2] || 'trial-operators.json', 'utf8'));
const squash = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
const hasAny = (text, words) => words.some((w) => squash(text).includes(squash(w)));
const firstLine = (err) => String(err.message).split('\n')[0];

// 판매자 이름이 들어 있는 자리 (2026-12-23 첫 시험에서 확인)
const SELLER_RE = {
  myrealtrip: '\\\\?"partner\\\\?"\\s*:\\s*(?:\\{[^{}]{0,200}?\\\\?"name\\\\?"\\s*:\\s*)?\\\\?"([^"\\\\]{2,80})',
  waug: '\\\\?"seller\\\\?"\\s*:\\s*\\{[^{}]{0,200}?\\\\?"name\\\\?"\\s*:\\s*\\\\?"([^"\\\\]{2,80})',
  tripcom: '\\\\?"vendorName\\\\?"\\s*:\\s*\\\\?"([^"\\\\]{2,80})',
  nol: '\\\\?"supplierPartner\\\\?"\\s*:\\s*(?:\\{[^{}]{0,200}?\\\\?"name\\\\?"\\s*:\\s*)?\\\\?"([^"\\\\]{2,80})',
};

const readTour = async (page, url, sellerRe) => {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(3500);
  const price = await readPrice(page);
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, 1600).catch(() => {});
    await page.waitForTimeout(400);
  }
  for (const label of ['더보기', '더 보기', '상세정보 더보기', '상품 설명 더보기', '펼치기', '자세히 보기']) {
    for (const btn of (await page.getByRole('button', { name: label }).all().catch(() => [])).slice(0, 4)) {
      if (await btn.isVisible().catch(() => false)) await btn.click({ timeout: 1500 }).catch(() => {});
    }
  }
  await page.waitForTimeout(800);
  return {
    price: price?.price,
    priceFrom: price?.from,
    ...(await page.evaluate((re) => {
      const html = document.documentElement.outerHTML;
      if (/captcha-delivery\.com|datadome|cf-challenge/i.test(html.slice(0, 5000))) return { blocked: true };
      const m = html.match(new RegExp(re));
      const seen = new Set();
      const text = (document.body.innerText || '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && !seen.has(l) && seen.add(l)).join('\n');
      const ld = [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent).filter((t) => /"(Product|TouristTrip|Offer)"/.test(t)).join('\n');
      // 후기·답글로 보이는 줄은 뺀다
      const REVIEW = /가이드님|후기|리뷰|재밌|재미있|추천|감사|즐거웠|행복|ㅎㅎ|ㅠㅠ|!!|했어요|였어요|했습니다|유용해요|^\d{4}\.\s?\d{1,2}\.\s?\d{1,2}/;
      const lines = text.split('\n').filter((l) => !REVIEW.test(l));
      const HEAD = /소요|\d+\s*시간|포함|집합|집결|미팅|만나는|출발\s*시|종료|코스|일정|옵션|한국어|최소\s*(인원|출발)|\d{1,2}:\d{2}|\d{1,3}(,\d{3})+\s*원/;
      const facts = [];
      let left = 0;
      for (const l of lines) {
        if (HEAD.test(l)) left = 4;
        if (left > 0 && l.length <= 110 && facts.length < 60) facts.push(l);
        left -= 1;
      }
      const offers = [...ld.matchAll(/"(lowPrice|highPrice|price|priceCurrency)"\s*:\s*"?([\w.]+)/g)].slice(0, 6).map((x) => `${x[1]}=${x[2]}`).join(' ');
      return { seller: m ? m[1] : null, text, nonReview: lines.join('\n'), facts, offers };
    }, sellerRe)),
  };
};

const runSite = async (context, siteKey) => {
  const site = SITES[siteKey];
  const page = await context.newPage();
  const out = [];
  const log = (l) => out.push(l);
  const cache = new Map(); // 같은 상품을 두 번 열지 않는다
  try {
    for (const op of cfg.operators) {
      const found = new Map();
      const queries = op.names.flatMap((n) => [n, ...op.courses.map((c) => `${n} ${c}`)]);
      const course = (it) => hasAny(it.name, [...op.courses, ...op.aliases]);
      for (const q of queries) {
        try {
          const { items } = await searchSite(page, siteKey, q, { isRelevant: course, log: () => {} });
          for (const it of items) if (course(it) && !hasAny(it.name, cfg.avoid) && !found.has(it.externalId)) found.set(it.externalId, it);
        } catch (err) {
          log(`  검색 실패 "${q}": ${firstLine(err)}`);
        }
      }
      // 이름에 운영사가 적힌 것부터 연다
      const list = [...found.values()].sort((a, b) => hasAny(b.name, op.aliases) - hasAny(a.name, op.aliases)).slice(0, cfg.perOperator);
      log(`\n━━ ${site.name} · ${op.names[0]}: 후보 ${found.size}개 중 ${list.length}개 읽음`);
      for (const it of list) {
        let d = cache.get(it.externalId);
        if (!d) {
          try {
            d = await readTour(page, it.url, SELLER_RE[siteKey]);
          } catch (err) {
            d = { error: firstLine(err) };
          }
          cache.set(it.externalId, d);
        }
        if (d.blocked) {
          log('  🤖 로봇 확인 화면 — 이 판매처는 여기서 멈춤');
          return out;
        }
        if (d.error) {
          log(`  못 읽음 ${it.name} (${d.error})`);
          continue;
        }
        const mine = hasAny(d.seller, op.aliases);
        const hint = !mine && hasAny(`${it.name}\n${d.text}`, op.aliases); // 판매자는 다르지만 글에 운영사가 나옴
        log(`  ${mine ? '✔' : hint ? '△' : '✘'} [${d.seller || '판매자 없음'}] ${it.name} | ${it.price || d.price || '?'}원 | ${it.url}`);
        if ((mine || hint) && !d.printed) {
          d.printed = true;
          log(`     판매가 ${it.price || '?'} · 상세 ${d.price || '?'} (${d.priceFrom || '-'})${d.offers ? ` · 데이터 ${d.offers}` : ''}`);
          if (hint) log(`     운영사가 나온 곳: ${hasAny(it.name, op.aliases) ? '상품명' : hasAny(d.nonReview, op.aliases) ? '상품 설명' : '후기'}`);
          d.facts.forEach((l) => log(`     · ${l}`));
        }
      }
    }
  } finally {
    await page.close().catch(() => {});
  }
  return out;
};

const session = await openPage();
try {
  // 판매처마다 탭 하나씩 동시에 (한 판매처 안에서는 차례로)
  const results = await Promise.allSettled(cfg.sites.map((s) => runSite(session.page.context(), s)));
  results.forEach((r, i) => console.log(`\n████ ${SITES[cfg.sites[i]].name} ████\n${r.status === 'fulfilled' ? r.value.join('\n') : `실패: ${firstLine(r.reason)}`}`));
} finally {
  await session.close();
}
