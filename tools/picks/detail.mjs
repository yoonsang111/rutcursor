// 판매처 상품 상세 페이지에서 설명을 쓸 재료(본문 글자)를 모은다.
// 글자를 그대로 쓰지 않는다: 설명은 describe.mjs 가 여러 판매처 내용을 합쳐 새로 쓴다.

const MAX_CHARS = 7000; // 판매처 하나당 재료 길이 (메뉴·후기 등 잡음이 섞여도 AI 가 걸러낸다)

// 상세 페이지의 대표 가격("부터" 가격). 검색 카드에 가격이 없는 판매처(NOL 등)를 채운다.
// 1) 구조화 데이터(JSON-LD offers, meta 가격) 2) 화면 위쪽 글자의 "N원" 중 앞의 몇 개 가운데 가장 싼 값.
// 쿠폰·적립·포인트 줄은 뺀다. 1,000원 미만·1,000만원 넘는 값은 잡음으로 본다.
const pagePrice = () => {
  const ok = (n) => Number.isFinite(n) && n >= 1000 && n <= 10000000;
  const num = (v) => Number(String(v).replace(/[^0-9.]/g, ''));
  const found = [];
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) return o.forEach(walk);
    const cur = String(o.priceCurrency || 'KRW').toUpperCase();
    if (cur === 'KRW') for (const k of ['lowPrice', 'price']) if (o[k] != null && ok(num(o[k]))) found.push(num(o[k]));
    Object.values(o).forEach(walk);
  };
  document.querySelectorAll('script[type="application/ld+json"]').forEach((sc) => {
    try { walk(JSON.parse(sc.textContent)); } catch { /* 무시 */ }
  });
  if (found.length) return { price: Math.min(...found), from: '구조화 데이터' };
  const meta = document.querySelector('meta[property="product:price:amount"], meta[property="og:price:amount"], [itemprop="price"]');
  const mv = meta && num(meta.getAttribute('content') || meta.textContent);
  if (ok(mv)) return { price: mv, from: 'meta' };
  const root = document.querySelector('main') || document.body;
  const lines = (root.innerText || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 150);
  const prices = [];
  for (const l of lines) {
    if (/쿠폰|적립|포인트|마일리지|캐시백|최대\s*\d|할인\s*받/.test(l)) continue;
    const m = l.match(/(?:₩\s*)?(\d{1,3}(?:,\d{3})+|\d{4,8})\s*원|₩\s*(\d{1,3}(?:,\d{3})+|\d{4,8})/);
    const v = m && num(m[1] || m[2]);
    if (ok(v)) prices.push(v);
    if (prices.length >= 3) break;
  }
  return prices.length ? { price: Math.min(...prices), from: '화면 글자' } : null;
};

export const readPrice = (page) => page.evaluate(pagePrice).catch(() => null);

// 가격만 필요할 때 (2등 후보 등): 페이지를 열고 가격만 읽는다
export const readPriceAt = async (page, url) => {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(4000);
  return readPrice(page);
};

export const readDetail = async (page, url) => {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(4000);
  // "더보기"로 접힌 상품 소개를 펼친다 (있으면)
  const priceInfo = await readPrice(page); // 스크롤·펼치기 전, 위쪽 대표 가격
  for (const label of ['더보기', '상세정보 더보기', '펼치기', '자세히 보기', 'Read more']) {
    const btn = page.getByRole('button', { name: label }).first();
    if (await btn.isVisible().catch(() => false)) await btn.click({ timeout: 2000 }).catch(() => {});
  }
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, 1600).catch(() => {});
    await page.waitForTimeout(700);
  }
  const d = await page.evaluate((max) => {
    const html = document.documentElement.outerHTML.slice(0, 5000);
    if (/captcha-delivery\.com|datadome|cf-challenge/i.test(html)) return { blocked: true, title: document.title };
    const root = document.querySelector('main') || document.body;
    const seen = new Set();
    const lines = (root.innerText || '')
      .split('\n')
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter((l) => l.length >= 2 && !seen.has(l) && seen.add(l));
    return { title: document.title, text: lines.join('\n').slice(0, max) };
  }, MAX_CHARS);
  return { ...d, ...(priceInfo ? { price: priceInfo.price, priceFrom: priceInfo.from } : {}) };
};
