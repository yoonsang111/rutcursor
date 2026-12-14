// 판매처별 상품 검색 (맥북 전용 크롬으로 검색 화면을 열어 상품 카드를 모은다).
//
// 판매처마다 화면 디자인이 다르고 자주 바뀌므로, 카드를 클래스 이름이 아니라
// "상품 주소 모양"으로 찾는다 (예: 클룩은 /activity/숫자). 그 링크를 품은 가장 작은
// 덩어리를 카드로 보고, 그 안에서 이름·원화 가격·사진을 읽는다.
// 모든 주소는 한국어·원화 주소로 맞춰 돌려준다.

const enc = encodeURIComponent;

export const SITES = {
  myrealtrip: {
    name: '마이리얼트립',
    // 투어·티켓 검색. 제휴 링크는 등록 단계에서 운영 서버 API(mylink)로 만든다.
    // experiences.../search 는 404 (2026-12-11 맥북 확인)
    searchUrls: (q) => [`https://www.myrealtrip.com/search?q=${enc(q)}`],
    productRe: /(?:experiences\.myrealtrip\.com\/products\/(\d+))|(?:myrealtrip\.com\/offers\/(\d+))/,
    normalize: (u, id) =>
      u.includes('/offers/') ? `https://www.myrealtrip.com/offers/${id}` : `https://experiences.myrealtrip.com/products/${id}`,
  },
  klook: {
    name: 'KLOOK',
    // 자동 조작으로 열면 DataDome 캡차가 뜬다(사람이 열면 안 뜸, 2026-12-11).
    // 그래서 자동 조작 없이 탭을 연 뒤 읽기만 한다 (trial-pick 의 openWithoutAutomation).
    openWithoutAutomation: true,
    searchUrls: (q) => [`https://www.klook.com/ko/search/result/?query=${enc(q)}`, `https://www.klook.com/ko/search/?query=${enc(q)}`],
    productRe: /klook\.com\/(?:[a-z-]+\/)?activity\/(\d+)(-[^/?#]*)?/,
    normalize: (u, id, m) => `https://www.klook.com/ko/activity/${id}${m[2] || ''}/`,
  },
  kkday: {
    name: 'KKday',
    searchUrls: (q) => [
      `https://www.kkday.com/ko/product/productlist?keyword=${enc(q)}`,
      `https://www.kkday.com/ko/search?keyword=${enc(q)}`,
    ],
    productRe: /kkday\.com\/(?:[a-z-]+\/)?product\/(\d+)(-[^/?#]*)?/,
    normalize: (u, id, m) => `https://www.kkday.com/ko/product/${id}${m[2] || ''}?currency=KRW`,
  },
  waug: {
    name: '와그',
    searchUrls: (q) => [`https://www.waug.com/ko/search?keyword=${enc(q)}`],
    productRe: /waug\.com\/(?:[a-z-]+\/)?activities\/(\d+)/,
    normalize: (u, id) => `https://www.waug.com/ko/activities/${id}`,
  },
  tripcom: {
    name: '트립닷컴',
    searchUrls: (q) => [`https://kr.trip.com/things-to-do/list?keyword=${enc(q)}&curr=KRW&locale=ko-KR`],
    productRe: /trip\.com\/things-to-do\/detail\/(\d+)/,
    normalize: (u, id) => `https://kr.trip.com/things-to-do/detail/${id}/?curr=KRW&locale=ko-KR`,
  },
  nol: {
    name: 'NOL',
    // 투어·티켓 목록 주소에 keyword 를 넣어도 무시되고 추천 목록(삿포로 스시 등)이 나왔다 (2026-12-11).
    // 다른 이름의 검색어 칸을 시도하고, 안 되면 사람처럼 검색창에 입력 → 엔터 → "해외투어티켓" 탭.
    // 상품 주소: https://tour.yanolja.com/tna/products/<uuid>
    searchUrls: (q) => [
      // 대표가 확인해 준 투어·티켓 검색 주소 (2026-12-11)
      `https://tour.yanolja.com/tna/products?keyword=${enc(q)}`,
      `https://nol.yanolja.com/discovery/list/search/PRODUCT_CATEGORY_GLOBAL_TNA?query=${enc(q)}`,
      `https://nol.yanolja.com/discovery/list/search/PRODUCT_CATEGORY_GLOBAL_TNA?searchKeyword=${enc(q)}`,
      {
        url: `https://nol.yanolja.com/discovery/s/search?keyword=${enc(q)}`,
        prepare: async (page) => {
          const box = page.locator('input[type="search"], input[type="text"]').first();
          await box.click({ timeout: 5000 });
          await box.fill(q);
          await box.press('Enter');
          await page.waitForTimeout(4000);
          await page.getByText('해외투어티켓', { exact: true }).first().click({ timeout: 8000 });
          await page.waitForTimeout(3000);
        },
      },
    ],
    productRe: /tour\.yanolja\.com\/tna\/products\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/,
    normalize: (u, id) => `https://tour.yanolja.com/tna/products/${id}`,
    // 카드 이름 끝에 분류·도시가 붙는다 ("…입장권티켓∙입장권 · 오사카"). 분류의 '티켓'·'입장권'이
    // 모든 상품에 가점을 줘서 버스 같은 다른 상품이 뽑혔다 (2026-12-11 가이유칸) → 떼어낸다.
    cleanName: (n) =>
      n
        .replace(/(티켓∙입장권|교통편의\/이동|액티비티|투어|클래스|스파∙마사지|공연∙전시|숙박|기타)?\s*·\s*[^·]{1,20}$/, '')
        .trim(),
    // 떼어낸 분류는 따로 점수에 쓴다 (티켓∙입장권이면 가점, 교통이면 감점)
    kindOf: (n) => (n.match(/(티켓∙입장권|교통편의\/이동|액티비티|투어|클래스|스파∙마사지|공연∙전시|숙박|기타)\s*·\s*[^·]{1,20}$/) || [])[1],
  },
};

// 페이지 안에서 실행: 상품 주소 모양의 링크마다 카드(링크를 품은 덩어리)를 찾아 글자·사진을 읽는다
const collectCards = (page, reSource, reFlags) =>
  page.evaluate(
    ({ reSource, reFlags }) => {
      const re = new RegExp(reSource, reFlags);
      const priceRe = /(?:₩|KRW|원)\s?[\d,]{3,}|[\d,]{3,}\s?원/;
      const SEARCH_HEAD = /검색\s*결과|에 대한 결과|search results?\b|\d[\d,]*\s*개의\s*상품/i;
      const out = new Map();
      for (const a of document.querySelectorAll('a[href]')) {
        const href = a.href;
        if (!re.test(href)) continue;
        // 카드 = 이 상품 링크만 품은 가장 큰 덩어리. 다른 상품 링크가 섞이기 직전까지 올라간다.
        const idOf = (h) => {
          const m = h.match(re);
          return m ? m[1] || m[2] || h : null;
        };
        const myId = idOf(href);
        let card = a;
        for (let i = 0; i < 12 && card.parentElement && card.parentElement !== document.body; i++) {
          const p = card.parentElement;
          const ids = new Set([...p.querySelectorAll('a[href]')].map((x) => idOf(x.href)).filter(Boolean));
          if (ids.size > 1 || (ids.size === 1 && !ids.has(myId))) break;
          // 검색 결과가 하나뿐이면 다른 상품 링크가 없어 화면 머리(“‘시부야 스카이’에 대한 검색 결과”)까지 올라갔다
          // (2026-12-13 와그). 페이지 제목·검색 결과 머리가 섞이기 직전에서 멈춘다.
          if (p.querySelector('h1') || (SEARCH_HEAD.test(p.innerText || '') && !SEARCH_HEAD.test(card.innerText || ''))) break;
          card = p;
        }
        const text = (card.innerText || a.innerText || '').trim();
        if (text.length > 1500) continue; // 카드를 못 찾고 목록 전체까지 올라간 경우
        const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
        // 가격: 줄을 합쳐(“최저 / 68,163 / 원”처럼 쪼개진 것 대비) 원화 금액을 모두 모은 뒤 가장 낮은 값(할인가).
        // “2,490원 절약”, “할인”, “적립” 같은 금액은 뺀다.
        const joined = lines.join(' ');
        // KKday 는 “원 4,527 부터”처럼 '원'이 숫자 앞에 온다.
        const amountRe = /(?:₩|KRW|원)\s?([\d,]{3,})(?!\s?원)|([\d,]{3,})\s?원(?!\s?(?:절약|할인|적립|쿠폰|off))/g;
        const amounts = [...joined.matchAll(amountRe)]
          .filter((m) => !(m[1] && /^\s?(?:절약|할인|적립|쿠폰|off)/.test(joined.slice(m.index + m[0].length))))
          .map((m) => Number((m[1] || m[2]).replace(/,/g, '')))
          .filter((n) => Number.isFinite(n) && n >= 1000);
        const price = amounts.length ? Math.min(...amounts) : undefined;
        // 이름: 가격·평점·짧은 꼬리표를 뺀 줄 중 가장 긴 것
        // 평점·예약 수 줄(“★ 4.6 (36.9K) • 2M+ 명의 선택”)은 이름이 아니다.
        const isMeta = (l) => /^[★☆]|명의 선택|^\d(?:\.\d)?\s*\(/.test(l) || SEARCH_HEAD.test(l);
        const heading = [...card.querySelectorAll('h1,h2,h3,h4,h5,[class*="title" i]')]
          .map((h) => (h.innerText || '').trim().split('\n')[0].trim())
          .find((t) => t.length >= 6 && !priceRe.test(t) && !isMeta(t));
        const name =
          (a.getAttribute('title') || '').trim() ||
          heading ||
          lines
            .filter((l) => !priceRe.test(l) && l.length >= 6 && !/^[\d.,()★☆\s+%]+$/.test(l) && !isMeta(l))
            .sort((x, y) => y.length - x.length)[0] ||
          '';
        const img = card.querySelector('img');
        const image = img ? img.currentSrc || img.src || img.getAttribute('data-src') || '' : '';
        if (!out.has(href)) out.set(href, { href, name, price, image, text: text.replace(/\s+/g, ' ').slice(0, 300) });
      }
      return [...out.values()];
    },
    { reSource, reFlags },
  );

// 결과가 없거나 적을 때 원인을 보려고 남기는 정보
const describeEmpty = (page) =>
  page.evaluate(() => {
    const html = document.documentElement.outerHTML;
    // 상품 번호처럼 보이는 속성 (카드가 <a> 가 아니라 클릭으로 이동하는 경우 대비)
    const prodAttrs = new Set();
    for (const el of document.querySelectorAll('*')) {
      for (const at of el.attributes) {
        if (/prod|item|gid|activity/i.test(at.name) && /\d{3,}/.test(at.value)) prodAttrs.add(`${at.name}=${at.value.slice(0, 40)}`);
        if (prodAttrs.size >= 8) break;
      }
      if (prodAttrs.size >= 8) break;
    }
    return {
      title: document.title,
      url: location.href,
      anchors: document.querySelectorAll('a[href]').length,
      iframes: [...document.querySelectorAll('iframe')].map((f) => f.src.slice(0, 80)).slice(0, 3),
      sampleHrefs: [...new Set([...document.querySelectorAll('a[href]')].map((a) => a.href).filter((h) => /\d{4,}|[0-9a-f]{8}-/.test(h)))].slice(0, 8),
      prodAttrs: [...prodAttrs],
      bodyStart: document.body ? document.body.innerText.slice(0, 300).replace(/\s+/g, ' ') : '',
      htmlLength: html.length,
      htmlStart: html.replace(/\s+/g, ' ').slice(0, 400),
    };
  });

// isRelevant: 찾던 상품인지 (예: 이름에 '바나힐'). 관련 상품이 하나도 없으면 다음 검색 방법을 시도한다.
export const searchSite = async (page, siteKey, keyword, { log = console.log, isRelevant = () => true } = {}) => {
  const site = SITES[siteKey];
  const all = [];
  for (const entry of site.searchUrls(keyword)) {
    const url = typeof entry === 'string' ? entry : entry.url;
    const prepare = typeof entry === 'string' ? site.prepare : entry.prepare || site.prepare;
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    } catch (err) {
      log(`  [${site.name}] 열기 실패 ${url}: ${err.message.split('\n')[0]}`);
      continue;
    }
    await readyPage(page, site, prepare, log);
    const items = await readItems(page, site, siteKey);
    for (const it of items) if (!all.some((x) => x.externalId === it.externalId)) all.push(it);
    const relevant = items.filter(isRelevant).length;
    if (items.length >= 3 && relevant > 0) return { searchUrl: page.url(), items: all };
    log(`  [${site.name}] 상품 카드 ${items.length}개, 찾던 상품 ${relevant}개 (${url} → ${page.url()})`);
    if (await reportBlocked(page, site, log)) break; // 같은 사이트의 다른 주소도 똑같이 막힌다
    log(`    화면: ${JSON.stringify(await describeEmpty(page))}`);
  }
  return { searchUrl: null, items: all };
};

// 이미 검색 결과가 열려 있는 탭에서 읽기만 한다 (자동 조작 없이 연 탭용)
export const readOpenedSearch = async (page, siteKey, { log = console.log } = {}) => {
  const site = SITES[siteKey];
  await readyPage(page, site, null, log, 30000); // 봇 확인 화면이 스스로 넘어갈 시간을 넉넉히
  const items = await readItems(page, site, siteKey);
  if (items.length === 0) {
    log(`  [${site.name}] 상품 카드 0개 (${page.url()})`);
    if (!(await reportBlocked(page, site, log))) log(`    화면: ${JSON.stringify(await describeEmpty(page))}`);
  }
  return { searchUrl: page.url(), items };
};

const reportBlocked = async (page, site, log) => {
  const blocked = await page
    .evaluate(() => /captcha-delivery\.com|datadome|cf-challenge|captcha/i.test(document.documentElement.outerHTML.slice(0, 5000)))
    .catch(() => false);
  if (blocked) log(`    🤖 ${site.name} 가 로봇 확인(캡차)을 띄웠습니다.`);
  return blocked;
};

const readyPage = async (page, site, prepare, log, maxWaitMs = 15000) => {
    if (prepare) {
      try {
        await prepare(page);
      } catch (err) {
        log(`  [${site.name}] 준비 단계 실패: ${err.message.split('\n')[0]}`);
      }
    }
    // 목록이 늦게 그려지는 사이트가 많다: 상품 링크가 나타날 때까지 최대 15초 기다리고,
    // 스크롤하면서 늦게 붙는 카드까지 모은다.
    const countLinks = () =>
      page.evaluate(
        ({ src, flags }) => [...document.querySelectorAll('a[href]')].filter((a) => new RegExp(src, flags).test(a.href)).length,
        { src: site.productRe.source, flags: site.productRe.flags },
      );
    for (let waited = 0; waited < maxWaitMs && (await countLinks().catch(() => 0)) === 0; waited += 1000) {
      await page.waitForTimeout(1000);
    }
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, 1500).catch(() => {});
      await page.waitForTimeout(1200);
    }
};

const readItems = async (page, site, siteKey) => {

    const raw = await collectCards(page, site.productRe.source, site.productRe.flags);
    const items = [];
    const seen = new Set();
    for (const c of raw) {
      const m = c.href.match(site.productRe);
      if (!m) continue;
      const id = m[1] || m[2] || c.href;
      if (seen.has(id)) continue;
      seen.add(id);
      items.push({
        site: siteKey,
        externalId: String(id),
        name: site.cleanName ? site.cleanName(c.name) : c.name,
        ...(site.kindOf && site.kindOf(c.name) ? { kind: site.kindOf(c.name) } : {}),
        price: Number.isFinite(c.price) && c.price >= 1000 ? c.price : undefined, // 1000원 미만은 할인액 등 잡음
        image: /^https?:/.test(c.image) ? c.image : undefined,
        url: site.normalize(c.href, id, m),
        cardText: c.text, // 가격을 못 읽었을 때 형식을 보려고 남긴다
      });
    }
    return items;
};

// ── 같은 상품 고르기 ─────────────────────────────────────────────────────────────
// 판매처마다 이름이 달라서 규칙으로 고른다.
//   must  : 이름에 반드시 있어야 하는 말 (띄어쓰기 무시) 예) ['바나힐']
//   prefer: 있으면 가점 예) ['입장권', '티켓', '케이블카']
//   avoid : 있으면 감점 (다른 종류의 상품) 예) ['투어', '전세', '차량', '야간']
const squash = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();

// 입장권·체험 요청에 끼어드는 교통·숙박·통신 상품. 요청에 없어도 언제나 감점한다
// (요청의 must·prefer·keyword 에 들어 있는 말은 빼고). 예) 가이유칸 → "간사이 리무진 버스 … 덴포잔(가이유칸)"
const ALWAYS_AVOID = ['버스', '리무진', '공항', '픽업', '샌딩', '렌터카', '렌트카', '택시', '교통편', '패스트트랙', '유심', 'esim', '와이파이', '호텔', '숙박', '리조트'];

export const scoreItem = (item, { must = [], prefer = [], avoid = [], keyword = '' }) => {
  const n = squash(item.name);
  if (!must.every((w) => n.includes(squash(w)))) return -Infinity;
  let score = 0;
  prefer.forEach((w) => n.includes(squash(w)) && (score += 2));
  const wanted = squash([...must, ...prefer, keyword].join(' '));
  const avoidAll = [...new Set([...avoid, ...ALWAYS_AVOID.filter((w) => !wanted.includes(squash(w)))])];
  avoidAll.forEach((w) => n.includes(squash(w)) && (score -= 3));
  if (item.price) score += 0.5; // 가격을 읽은 카드가 정보가 확실하다
  if (item.kind === '티켓∙입장권') score += 1; // NOL 분류
  else if (item.kind && /교통|숙박/.test(item.kind)) score -= 3;
  return score;
};

// 등록하려는 상품명(rules.name)과 겹치는 낱말 수. 예) '다낭 바나힐 입장권 (왕복 케이블카·골든브릿지)'
export const nameOverlap = (item, name) => {
  const n = squash(item.name);
  const words = [...new Set(String(name || '').split(/[^0-9A-Za-z가-힣]+/).filter((w) => w.length >= 2))];
  return words.filter((w) => n.includes(squash(w))).length;
};

// 순서: 점수 → (동점이면) 등록할 상품명과 겹치는 낱말이 많은 것 → (그래도 같으면) 사이트 검색 결과 순서.
// 가격은 순서에 쓰지 않는다: 싼 것을 먼저 고르면 패스·옵션 같은 딸린 상품이 뽑히기 쉽다.
export const pickBest = (items, rules) =>
  items
    .map((it, order) => ({ ...it, order, score: scoreItem(it, rules), overlap: nameOverlap(it, rules.name) }))
    .filter((it) => it.score > 0) // 감점이 더 큰 것(다른 종류 상품)은 고르지 않는다
    .sort((a, b) => b.score - a.score || b.overlap - a.overlap || a.order - b.order);
