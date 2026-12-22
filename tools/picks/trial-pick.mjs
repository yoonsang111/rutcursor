// 상품 1건 발굴 시험: 판매처마다 검색 → 같은 상품 고르기 → (convert 면) 제휴 링크 변환.
// 결과는 로그와 out/pick.json (추천 로그의 item 형식) 으로 남긴다. 등록은 하지 않는다.
// 사용법: node trial-pick.mjs [설정파일=trial.json]
import fs from 'node:fs';
import { openPage, openTabWithoutAutomation } from './browser.mjs';
import { SITES, searchSite, readOpenedSearch, pickBest } from './search.mjs';
import { convertWaugLink } from './waug.mjs';
import { convertTripcomLink } from './tripcom.mjs';
import { readDetail, readPriceAt } from './detail.mjs';
import { writeDescription } from './describe.mjs';
import { verifyCandidates } from './verify.mjs';
import { PARTNER_INTEGRATIONS } from '../../packages/server/src/integrations/index.js';

const cfg = JSON.parse(fs.readFileSync(process.argv[2] || 'trial.json', 'utf8'));
// 실제 발굴(run-requests)은 변환을 항상 켠다
if (process.env.PICK_CONVERT === '1') cfg.convert = true;
// 상세 페이지를 읽어 설명·태그를 새로 쓴다 (맥북의 Claude Code 사용)
if (process.env.PICK_DESCRIBE === '1') cfg.describe = true;
const OUT_FILE = process.env.PICK_OUT || 'out/pick.json';
const won = (n) => (Number.isFinite(n) ? `${n.toLocaleString('ko-KR')}원` : '가격 못 읽음');
fs.mkdirSync('out', { recursive: true });

const withFreshTab = async (page, fn) => {
  const tab = await page.context().newPage();
  try {
    return await fn(tab);
  } finally {
    await tab.close().catch(() => {});
  }
};

const convert = async (page, siteKey, url) => {
  switch (siteKey) {
    case 'klook':
    case 'kkday':
      return { url: await PARTNER_INTEGRATIONS[siteKey].createTrackedLink(url) };
    // 제휴 사이트 변환은 검색에 쓰던 탭이 아니라 새 탭에서 한다 (단독 시험과 같은 조건 — 2026-12-11 트립닷컴이 검색 탭에서만 실패)
    case 'waug':
      return withFreshTab(page, async (tab) => ({ url: (await convertWaugLink(tab, url)).affiliateUrl }));
    case 'tripcom':
      return withFreshTab(page, async (tab) => {
        const r = await convertTripcomLink(tab, url);
        return { url: r.affiliateUrl, note: `Ad ID ${r.toolId}` };
      });
    case 'myrealtrip':
      return { url, note: '제휴 링크는 등록 단계에서 운영 서버 API(mylink)로 만든다' };
    case 'nol':
      return { url, note: '변환 필요 없음' };
    default:
      return { url };
  }
};

console.log(`검색어: ${cfg.keyword} / 고르기 규칙: 꼭 ${JSON.stringify(cfg.must)} · 가점 ${JSON.stringify(cfg.prefer)} · 감점 ${JSON.stringify(cfg.avoid)}`);
console.log(`제휴 링크 변환: ${cfg.convert ? '함' : '안 함 (검색·고르기만)'}`);

const isRelevant = (it) => cfg.must.every((w) => it.name.replace(/\s+/g, '').includes(w.replace(/\s+/g, '')));

// 봇 차단이 센 사이트(클룩)는 자동화 연결을 맺기 전에, 사람이 연 것처럼 탭을 먼저 연다.
// 그 탭은 나중에 읽기만 하고 닫는다.
const preopened = new Set();
for (const siteKey of cfg.sites) {
  const site = SITES[siteKey];
  if (!site.openWithoutAutomation) continue;
  const first = site.searchUrls(cfg.keyword)[0];
  const url = typeof first === 'string' ? first : first.url;
  try {
    await openTabWithoutAutomation(url);
    preopened.add(siteKey);
    console.log(`(${site.name}: 자동 조작 없이 검색 탭을 열었습니다 → ${url})`);
  } catch (err) {
    console.log(`(${site.name}: 탭 열기 실패 — ${err.message.split('\n')[0]})`);
  }
}
if (preopened.size) await new Promise((r) => setTimeout(r, 12000)); // 사람처럼 천천히, 화면이 다 뜰 때까지

// 미리 연 탭은 이미 맺은 자동화 연결(session)에서 찾는다. 두 번째 연결을 새로 맺으면 크롬이 늦게 답해
// 시간 초과가 났다 (2026-12-11 #16 클룩).
const searchPreopened = async (siteKey, page) => {
  const first = SITES[siteKey].searchUrls(cfg.keyword)[0];
  const host = new URL(typeof first === 'string' ? first : first.url).hostname.replace(/^www\./, '');
  const tabs = page.context().pages().filter((p) => p !== page && p.url().includes(host));
  const tab = tabs.at(-1); // 가장 최근에 연 탭
  if (!tab) throw new Error(`미리 연 ${host} 탭을 찾지 못했습니다`);
  try {
    return await readOpenedSearch(tab, siteKey);
  } finally {
    for (const t of tabs) await t.close().catch(() => {}); // 예전 실행에서 남은 탭까지 정리
  }
};

const session = await openPage();
const { page } = session;
const results = {};
const details = [];
let written = null; // 새로 쓴 설명·태그
let stopCode = 0; // 75 = 대기(다음 실행에 다시), 76 = 건너뜀
try {
  for (const siteKey of cfg.sites) {
    const site = SITES[siteKey];
    console.log(`\n━━ ${site.name} ━━`);
    let found;
    try {
      found = preopened.has(siteKey)
        ? await searchPreopened(siteKey, page)
        : await searchSite(page, siteKey, cfg.keyword, { isRelevant });
    } catch (err) {
      console.log(`  ❌ 검색 실패: ${err.message.split('\n')[0]}`);
      continue;
    }
    const ranked = pickBest(found.items, cfg);
    console.log(`  검색 결과 ${found.items.length}개, 조건 맞는 것 ${ranked.length}개`);
    ranked.slice(0, 3).forEach((it, i) =>
      console.log(`  ${i === 0 ? '▶' : ' '} [${it.score}점·이름 ${it.overlap}·${it.order + 1}번째] ${it.name} | ${won(it.price)} | ${it.url}`),
    );
    if (ranked.length === 0) {
      found.items.slice(0, 5).forEach((it) => console.log(`    (조건 밖) ${it.name} | ${won(it.price)}`));
      continue;
    }
    // 사람이 확인해 고정한 상품(trial.json 의 pin: {사이트: 상품번호})이 검색 결과에 있으면 그것을 쓴다.
    const pinId = cfg.pin?.[siteKey];
    if (pinId) {
      const pinned = found.items.find((it) => String(it.externalId) === String(pinId));
      if (pinned) {
        const i = ranked.findIndex((it) => it.externalId === pinned.externalId);
        const p = i >= 0 ? ranked.splice(i, 1)[0] : { ...pinned, score: 0 };
        ranked.unshift(p);
        console.log(`  📌 고정한 상품 사용: ${p.name} | ${won(p.price)}`);
      } else {
        console.log(`  📌 고정한 상품(${pinId})이 이번 검색 결과에 없어 규칙대로 골랐습니다 — 확인 필요`);
      }
    }
    const best = ranked[0];
    // 1등과 점수가 같은 2등이 있으면 둘 다 등록한다. 사람이 검수하면서 하나를 지운다.
    const tie = !pinId && ranked[1] && ranked[1].score === best.score;
    const picks = tie ? [best, ranked[1]] : [best];
    const entries = [];
    for (const [i, it] of picks.entries()) {
      if (!it.price) console.log(`    (가격 못 읽음 — 카드 글자: ${it.cardText})`);
      entries.push({ url: it.url, price: it.price, externalId: it.externalId, name: it.name, image: it.image });
    }
    const r2 = ranked[1];
    results[siteKey] = {
      ...entries[0],
      candidates: entries,
      ...(r2 ? { runnerUp: { name: r2.name, price: r2.price, url: r2.url, tie } } : {}),
    };
  }
  // 검색 카드에 가격이 없던 후보(NOL 등)는 상세 페이지에서 가격을 읽는다.
  // 1등은 설명용 상세 읽기 때 함께 읽으므로(설명을 쓸 때) 여기서는 그 밖의 후보만.
  const needPrice = Object.entries(results).flatMap(([k, r]) =>
    r.candidates.map((c, i) => ({ k, r, c, i })).filter(({ c, i }) => !c.price && !(cfg.describe && i === 0)),
  );
  if (needPrice.length) console.log('\n━━ 가격 보충 (상세 페이지) ━━');
  for (const { k, r, c, i } of needPrice) {
    try {
      const p = await withFreshTab(page, (tab) => readPriceAt(tab, c.url));
      if (p) {
        c.price = p.price;
        if (i === 0) r.price = p.price;
        if (i === 1 && r.runnerUp) r.runnerUp.price = p.price;
      }
      console.log(`  ${SITES[k].name}${i ? ' 2등' : ''}: ${p ? `${won(p.price)} (${p.from})` : '못 읽음'}`);
    } catch (err) {
      console.log(`  ${SITES[k].name}${i ? ' 2등' : ''}: 못 읽음 (${err.message.split('\n')[0]})`);
    }
  }
  // 빠진 링크 채우기(fill-links)에서는 제휴 링크를 만들기 전에 같은 상품인지 Claude Code 로 확인한다
  if (cfg.verify && Object.keys(results).length) {
    console.log('\n━━ 같은 상품 확인 ━━');
    try {
      const siteNames = Object.fromEntries(Object.keys(SITES).map((k) => [k, SITES[k].name]));
      const v = verifyCandidates({ name: cfg.name, destination: cfg.destination, sellers: cfg.sellers || [], siteNames }, results);
      v.lines.forEach((l) => console.log(l));
      for (const r of Object.values(results)) delete r.runnerUp; // 판매처마다 1개만 남았다
    } catch (err) {
      stopCode = err.code === 'USAGE_LIMIT' ? 75 : 76;
      console.log(`  ⏸️ ${err.message} — 확인 안 된 링크는 붙이지 않습니다`);
    }
  }
  if (cfg.describe) {
    console.log('\n━━ 상세 페이지 읽기 ━━');
    for (const [siteKey, r] of Object.entries(results)) {
      try {
        const d = await withFreshTab(page, (tab) => readDetail(tab, r.url));
        if (d.blocked) console.log(`  ${SITES[siteKey].name}: 🤖 로봇 확인 화면이라 못 읽음`);
        else {
          details.push({ site: SITES[siteKey].name, matchedName: r.name, title: d.title, text: d.text });
          console.log(`  ${SITES[siteKey].name}: ${d.text.length}자`);
          if (!r.candidates[0].price && d.price) {
            r.candidates[0].price = r.price = d.price;
            console.log(`    💰 검색 카드에 없던 가격을 상세 페이지에서 읽음: ${won(d.price)} (${d.priceFrom})`);
          }
        }
      } catch (err) {
        console.log(`  ${SITES[siteKey].name}: 못 읽음 (${err.message.split('\n')[0]})`);
      }
    }
    // 설명을 제휴 링크보다 먼저 쓴다: 사용량 부족 등으로 멈춰도 와그 링크·트립닷컴 Ad ID 가 헛되이 생기지 않게
    if (details.length >= 2) {
      try {
        written = writeDescription({ name: cfg.name, destination: cfg.destination, keyword: cfg.keyword, details });
        console.log(`\n━━ 설명 (상세 페이지 ${details.length}곳 바탕) ━━\n${written.description}\n\n태그(${written.tags.length}): ${written.tags.join(', ')}`);
      } catch (err) {
        if (cfg.description) console.log(`\n⚠️ 설명 쓰기 실패, 요청 파일의 설명을 씁니다: ${err.message}`);
        else {
          if (err.code === 'USAGE_LIMIT') {
            stopCode = 75; // 대기: 사용량이 차면 다음 실행에서 다시
            console.log(`\n⏸️ 설명 쓰기 실패 (Claude 사용량 부족) — 등록하지 않고 다음 실행 때 다시 합니다: ${err.message}`);
          } else {
            // 사용량이 아닌 실패(예: "받은 자료가 이 상품과 맞지 않아 쓸 수 없음")는 다시 해도 같다.
            // 대기로 두면 이 요청에 막혀 남은 요청까지 하루 넘게 멈췄다 (2026-12-14 무에타이) → 건너뛴다.
            stopCode = 77;
            console.log(`\n⏭️ 설명 쓰기 실패 — 이 요청은 건너뜁니다: ${err.message}`);
          }
        }
      }
    } else if (cfg.description) {
      console.log(`\n⚠️ 상세 페이지를 ${details.length}곳만 읽어 요청 파일의 설명을 씁니다`);
    } else {
      stopCode = 76; // 건너뜀: 설명을 쓸 재료가 없음
      console.log(`\n⏭️ 상세 페이지를 ${details.length}곳만 읽어 설명을 쓸 수 없습니다`);
    }
  }
  if (cfg.convert && !stopCode) {
    console.log('\n━━ 제휴 링크 만들기 ━━');
    for (const [siteKey, r] of Object.entries(results)) {
      for (const [i, entry] of r.candidates.entries()) {
        try {
          const c = await convert(page, siteKey, entry.url);
          entry.affiliateUrl = c.url;
          console.log(`  ${SITES[siteKey].name} ${i ? '2등 ' : ''}🔗 ${c.url}${c.note ? ` (${c.note})` : ''}`);
        } catch (err) {
          entry.convertError = err.message.split('\n')[0];
          console.log(`  ${SITES[siteKey].name} ${i ? '2등 ' : ''}❌ 변환 실패: ${err.message}`); // 자세한 원인까지 남긴다
        }
      }
    }
  }
} finally {
  await session.close();
}

// 추천 로그(docs/daily-tour-picks-log.json)의 item 형식으로 정리
const item = {
  name: cfg.name,
  destination: cfg.destination,
  ...(cfg.destinationEn ? { destinationEn: cfg.destinationEn } : {}),
  category: cfg.category,
  ...(cfg.description ? { description: cfg.description } : {}),
  ...(Array.isArray(cfg.tags) ? { tags: cfg.tags } : {}),
  images: Object.values(results).map((r) => r.image).filter(Boolean).slice(0, 5),
  links: Object.fromEntries(
    Object.entries(results).map(([k, r]) => {
      // 변환이 필요한 곳(와그·트립닷컴)에서 변환이 실패한 링크는 제휴 링크가 아니므로 등록하지 않는다
      const usable = r.candidates.filter((c) => !c.convertError);
      if (usable.length === 0) return [k, null];
      const links = usable.map((c) => ({
        url: c.affiliateUrl || c.url,
        productUrl: c.url,
        ...(c.price ? { price: c.price, priceDisplay: `${c.price.toLocaleString('ko-KR')}원~` } : {}),
        // 연동번호(externalId)는 가격 자동 갱신 API가 있는 마이리얼트립만 넘긴다. 나머지는 상품 번호만 기록.
        ...(k === 'myrealtrip' ? { externalId: c.externalId } : { siteProductId: c.externalId }),
        matchedName: c.name,
      }));
      // 후보가 둘이면 배열로 넘긴다 (등록 스크립트가 같은 판매처 링크 2개로 등록)
      return [k, links.length > 1 ? links : links[0]];
    }).filter(([, v]) => v),
  ),
};
if (written) {
  item.description = written.description;
  item.tags = written.tags;
}
if (!stopCode) fs.writeFileSync(OUT_FILE, JSON.stringify(item, null, 2)); // 멈춘 경우 결과 파일을 만들지 않는다

console.log('\n━━ 요약 ━━');
for (const k of cfg.sites) {
  const r = results[k];
  console.log(`  ${SITES[k].name.padEnd(6)} ${r ? `✅ ${won(r.price)} · ${r.name}` : '— 못 찾음'}`);
  if (r?.runnerUp) console.log(`  ${''.padEnd(6)}    2등: ${won(r.runnerUp.price)} · ${r.runnerUp.name}${r.runnerUp.tie ? '  ⚠️ 1등과 점수 같음 → 둘 다 등록, 검수 때 하나 삭제' : ''}`);
}
const prices = Object.values(results).map((r) => r.price).filter(Boolean);
if (prices.length) console.log(`  최저가: ${won(Math.min(...prices))} / 사진 ${item.images.length}장`);
if (stopCode) process.exit(stopCode);
