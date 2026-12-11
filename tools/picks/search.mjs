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
    searchUrls: (q) => [`https://experiences.myrealtrip.com/search?keyword=${enc(q)}`, `https://www.myrealtrip.com/search?q=${enc(q)}`],
    productRe: /(?:experiences\.myrealtrip\.com\/products\/(\d+))|(?:myrealtrip\.com\/offers\/(\d+))/,
    normalize: (u, id) =>
      u.includes('/offers/') ? `https://www.myrealtrip.com/offers/${id}` : `https://experiences.myrealtrip.com/products/${id}`,
  },
  klook: {
    name: 'KLOOK',
    searchUrls: (q) => [`https://www.klook.com/ko/search/result/?query=${enc(q)}`],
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
    // 상품 주소 모양이 확인되지 않아 넓게 잡는다 (첫 실행 로그로 좁힌다)
    searchUrls: (q) => [`https://nol.yanolja.com/search?keyword=${enc(q)}`, `https://nol.yanolja.com/search/result?keyword=${enc(q)}`],
    productRe: /(?:nol\.yanolja\.com|travel\.interpark\.com)\/(?:[a-z-]+\/)*(?:leisure|tna|products?|tour|ticket)\/(?:[a-z-]+\/)*([0-9a-f-]{5,})/i,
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
    // 목록이 늦게 그려지는 사이트가 많다: 조금 기다리고 한 번 내려 본다
    await page.waitForTimeout(4000);
    await page.mouse.wheel(0, 2500).catch(() => {});
    await page.waitForTimeout(2000);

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
    .filter((it) => it.score > -Infinity)
    .sort((a, b) => b.score - a.score || (a.price || Infinity) - (b.price || Infinity));
