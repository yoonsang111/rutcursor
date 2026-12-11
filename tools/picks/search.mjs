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
    // 첫 실행에서 6초 안에 아무것도 안 그려졌다(빈 화면). 오래 기다리고, 다른 검색 주소도 시도한다.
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
    // 검색하면 숙소 탭이 기본이라 "해외투어티켓" 탭으로 옮긴다 (2026-12-11 맥북 확인)
    searchUrls: (q) => [`https://nol.yanolja.com/search/result?keyword=${enc(q)}`],
    prepare: async (page) => {
      await page.getByText('해외투어티켓', { exact: true }).first().click({ timeout: 8000 });
      await page.waitForTimeout(3000);
    },
    // 상품 주소 모양이 아직 확인되지 않아 넓게 잡는다: 숙소(/stay/)가 아닌 nol 주소 중 번호가 있는 것
    productRe: /nol\.yanolja\.com\/(?!stay\/)(?:[a-zA-Z-]+\/)+((?:[A-Z]+-)?\d{4,}|[0-9a-f]{8}-[0-9a-f-]{20,})/,
    normalize: (u) => u.split('#')[0],
  },
};

// 페이지 안에서 실행: 상품 주소 모양의 링크마다 카드(링크를 품은 덩어리)를 찾아 글자·사진을 읽는다
const collectCards = (page, reSource, reFlags) =>
  page.evaluate(
    ({ reSource, reFlags }) => {
      const re = new RegExp(reSource, reFlags);
      const priceRe = /(?:₩|KRW)\s?([\d,]{3,})|([\d,]{3,})\s?원/;
      const out = new Map();
      for (const a of document.querySelectorAll('a[href]')) {
        const href = a.href;
        if (!re.test(href)) continue;
        // 가격이 보이는 가장 작은 조상까지 올라간다 (너무 크면 멈춤)
        let card = a;
        for (let i = 0; i < 8 && card.parentElement; i++) {
          if (priceRe.test(card.innerText || '') && (card.innerText || '').length < 600) break;
          card = card.parentElement;
        }
        const text = (card.innerText || a.innerText || '').trim();
        if (text.length > 800) continue; // 카드를 못 찾고 목록 전체까지 올라간 경우
        const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
        // 가격: 줄을 합쳐(“최저 / 68,163 / 원”처럼 쪼개진 것 대비) 원화 금액을 모두 모은 뒤 가장 낮은 값(할인가).
        // “2,490원 절약”, “할인”, “적립” 같은 금액은 뺀다.
        const joined = lines.join(' ');
        const amountRe = /(?:₩|KRW)\s?([\d,]{3,})|([\d,]{3,})\s?원(?!\s?(?:절약|할인|적립|쿠폰|off))/g;
        const amounts = [...joined.matchAll(amountRe)]
          .map((m) => Number((m[1] || m[2]).replace(/,/g, '')))
          .filter((n) => Number.isFinite(n) && n >= 1000);
        const price = amounts.length ? Math.min(...amounts) : undefined;
        // 이름: 가격·평점·짧은 꼬리표를 뺀 줄 중 가장 긴 것
        const name =
          (a.getAttribute('title') || '').trim() ||
          lines
            .filter((l) => !priceRe.test(l) && l.length >= 6 && !/^[\d.,()★☆\s+%]+$/.test(l))
            .sort((x, y) => y.length - x.length)[0] ||
          '';
        const img = card.querySelector('img');
        const image = img ? img.currentSrc || img.src || img.getAttribute('data-src') || '' : '';
        if (!out.has(href)) out.set(href, { href, name, price, image, text: text.slice(0, 200) });
      }
      return [...out.values()];
    },
    { reSource, reFlags },
  );

// 결과가 없을 때 원인을 보려고 남기는 정보
const describeEmpty = (page) =>
  page.evaluate(() => ({
    title: document.title,
    url: location.href,
    anchors: document.querySelectorAll('a[href]').length,
    sampleHrefs: [...new Set([...document.querySelectorAll('a[href]')].map((a) => a.href).filter((h) => /\d{4,}|[0-9a-f]{8}-/.test(h)))].slice(0, 12),
    bodyStart: document.body.innerText.slice(0, 300).replace(/\s+/g, ' '),
  }));

export const searchSite = async (page, siteKey, keyword, { log = console.log } = {}) => {
  const site = SITES[siteKey];
  for (const url of site.searchUrls(keyword)) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    } catch (err) {
      log(`  [${site.name}] 열기 실패 ${url}: ${err.message.split('\n')[0]}`);
      continue;
    }
    if (site.prepare) {
      try {
        await site.prepare(page);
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
    for (let waited = 0; waited < 15000 && (await countLinks().catch(() => 0)) === 0; waited += 1000) {
      await page.waitForTimeout(1000);
    }
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, 1500).catch(() => {});
      await page.waitForTimeout(1200);
    }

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
        name: c.name,
        price: Number.isFinite(c.price) && c.price >= 1000 ? c.price : undefined, // 1000원 미만은 할인액 등 잡음
        image: /^https?:/.test(c.image) ? c.image : undefined,
        url: site.normalize(c.href, id, m),
      });
    }
    if (items.length > 0) return { searchUrl: page.url(), items };
    log(`  [${site.name}] 상품 카드 0개 (${url})`);
    log(`    화면: ${JSON.stringify(await describeEmpty(page))}`);
  }
  return { searchUrl: null, items: [] };
};

// ── 같은 상품 고르기 ─────────────────────────────────────────────────────────────
// 판매처마다 이름이 달라서 규칙으로 고른다.
//   must  : 이름에 반드시 있어야 하는 말 (띄어쓰기 무시) 예) ['바나힐']
//   prefer: 있으면 가점 예) ['입장권', '티켓', '케이블카']
//   avoid : 있으면 감점 (다른 종류의 상품) 예) ['투어', '전세', '차량', '야간']
const squash = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();

export const scoreItem = (item, { must = [], prefer = [], avoid = [] }) => {
  const n = squash(item.name);
  if (!must.every((w) => n.includes(squash(w)))) return -Infinity;
  let score = 0;
  prefer.forEach((w) => n.includes(squash(w)) && (score += 2));
  avoid.forEach((w) => n.includes(squash(w)) && (score -= 3));
  if (item.price) score += 0.5; // 가격을 읽은 카드가 정보가 확실하다
  return score;
};

export const pickBest = (items, rules) =>
  items
    .map((it) => ({ ...it, score: scoreItem(it, rules) }))
    .filter((it) => it.score > 0) // 감점이 더 큰 것(다른 종류 상품)은 고르지 않는다
    .sort((a, b) => b.score - a.score || (a.price || Infinity) - (b.price || Infinity));
