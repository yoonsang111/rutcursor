// 상품 1건 발굴 시험: 판매처마다 검색 → 같은 상품 고르기 → (convert 면) 제휴 링크 변환.
// 결과는 로그와 out/pick.json (추천 로그의 item 형식) 으로 남긴다. 등록은 하지 않는다.
// 사용법: node trial-pick.mjs [설정파일=trial.json]
import fs from 'node:fs';
import { openPage } from './browser.mjs';
import { SITES, searchSite, pickBest } from './search.mjs';
import { convertWaugLink } from './waug.mjs';
import { convertTripcomLink } from './tripcom.mjs';
import { PARTNER_INTEGRATIONS } from '../../packages/server/src/integrations/index.js';

const cfg = JSON.parse(fs.readFileSync(process.argv[2] || 'trial.json', 'utf8'));
const won = (n) => (Number.isFinite(n) ? `${n.toLocaleString('ko-KR')}원` : '가격 못 읽음');
fs.mkdirSync('out', { recursive: true });

const convert = async (page, siteKey, url) => {
  switch (siteKey) {
    case 'klook':
    case 'kkday':
      return { url: await PARTNER_INTEGRATIONS[siteKey].createTrackedLink(url) };
    case 'waug':
      return { url: (await convertWaugLink(page, url)).affiliateUrl };
    case 'tripcom': {
      const r = await convertTripcomLink(page, url);
      return { url: r.affiliateUrl, note: `Ad ID ${r.toolId}` };
    }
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

const session = await openPage();
const { page } = session;
const results = {};
try {
  for (const siteKey of cfg.sites) {
    const site = SITES[siteKey];
    console.log(`\n━━ ${site.name} ━━`);
    let found;
    try {
      found = await searchSite(page, siteKey, cfg.keyword, {
        isRelevant: (it) => cfg.must.every((w) => it.name.replace(/\s+/g, '').includes(w.replace(/\s+/g, ''))),
      });
    } catch (err) {
      console.log(`  ❌ 검색 실패: ${err.message.split('\n')[0]}`);
      continue;
    }
    const ranked = pickBest(found.items, cfg);
    console.log(`  검색 결과 ${found.items.length}개, 조건 맞는 것 ${ranked.length}개`);
    ranked.slice(0, 3).forEach((it, i) =>
      console.log(`  ${i === 0 ? '▶' : ' '} [${it.score}] ${it.name} | ${won(it.price)} | ${it.url}`),
    );
    if (ranked.length === 0) {
      found.items.slice(0, 5).forEach((it) => console.log(`    (조건 밖) ${it.name} | ${won(it.price)}`));
      continue;
    }
    const best = ranked[0];
    if (!best.price) console.log(`    (가격 못 읽음 — 카드 글자: ${best.cardText})`);
    const entry = { url: best.url, price: best.price, externalId: best.externalId, name: best.name, image: best.image };
    if (cfg.convert) {
      try {
        const c = await convert(page, siteKey, best.url);
        entry.affiliateUrl = c.url;
        console.log(`  🔗 제휴 링크: ${c.url}${c.note ? ` (${c.note})` : ''}`);
      } catch (err) {
        entry.convertError = err.message.split('\n')[0];
        console.log(`  ❌ 변환 실패: ${entry.convertError}`);
      }
    }
    results[siteKey] = entry;
  }
} finally {
  await session.close();
}

// 추천 로그(docs/daily-tour-picks-log.json)의 item 형식으로 정리
const item = {
  name: cfg.name,
  destination: cfg.destination,
  category: cfg.category,
  images: Object.values(results).map((r) => r.image).filter(Boolean).slice(0, 5),
  links: Object.fromEntries(
    Object.entries(results).map(([k, r]) => [
      k,
      {
        url: r.affiliateUrl || r.url,
        productUrl: r.url,
        ...(r.price ? { price: r.price, priceDisplay: `${r.price.toLocaleString('ko-KR')}원~` } : {}),
        externalId: r.externalId,
        matchedName: r.name,
      },
    ]),
  ),
};
fs.writeFileSync('out/pick.json', JSON.stringify(item, null, 2));

console.log('\n━━ 요약 ━━');
for (const k of cfg.sites) {
  const r = results[k];
  console.log(`  ${SITES[k].name.padEnd(6)} ${r ? `✅ ${won(r.price)} · ${r.name}` : '— 못 찾음'}`);
}
const prices = Object.values(results).map((r) => r.price).filter(Boolean);
if (prices.length) console.log(`  최저가: ${won(Math.min(...prices))} / 사진 ${item.images.length}장`);
