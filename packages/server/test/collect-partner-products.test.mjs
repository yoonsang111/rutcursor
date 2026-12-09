import assert from 'node:assert/strict';
import test from 'node:test';
import { collectAcrossPartners, collectPartnerProducts, manualCollectionReview, observeRegisteredPrices, searchAndCollectPartnerProducts } from '../scripts/collect-partner-products.mjs';

const origin = 'https://www.klook.com';
const first = origin + '/activity/123/';
const second = origin + '/activity/456/';
const settings = { partner: 'klook', origin, authorizationReference: 'fixture-only', urls: [first] };
const offer = { '@type': 'Offer', price: '12000', priceCurrency: 'KRW' };
const product = {
  '@type': 'Product', url: first, name: '테스트 전망대 입장권',
  productID: '123', image: '/images/ticket.jpg', offers: offer,
};
const html = (data) => new Response(
  '<script type="application/ld+json">' + JSON.stringify(data) + '</script>',
  { headers: { 'content-type': 'text/html; charset=utf-8' } },
);

test('상품 페이지의 구조화 데이터를 검증 대기 자료로 수집한다', async () => {
  const [result] = await collectPartnerProducts(settings, async (url, options) => {
    assert.equal(url, first);
    assert.equal(options.redirect, 'manual');
    return html({ '@graph': [product, { ...product, url: second }] });
  });
  assert.equal(result.status, 'review_pending');
  assert.equal(result.name, product.name);
  assert.equal(result.sellerProductId, '123');
  assert.equal(result.price, 12000);
  assert.equal(result.currency, 'KRW');
  assert.deepEqual(result.imageUrls, [origin + '/images/ticket.jpg']);
});

test('가격 범위, 복수 가격, 불명확한 금액은 단일 가격으로 저장하지 않는다', async () => {
  for (const offers of [
    { '@type': 'AggregateOffer', lowPrice: 3000, priceCurrency: 'KRW' },
    [offer, { ...offer, price: 5000 }],
    { ...offer, price: '12,000원부터' },
    { ...offer, price: true },
  ]) {
    const [result] = await collectPartnerProducts(settings, async () => html({ ...product, offers }));
    assert.equal(result.status, 'review_pending');
    assert.equal(result.price, undefined);
  }
});

test('다른 옵션 주소를 같은 상품으로 사용하지 않는다', async () => {
  const [result] = await collectPartnerProducts(settings, async () => html({
    ...product, url: first + '?option=adult',
  }));
  assert.equal(result.status, 'no_unambiguous_product');
});

test('허용 근거가 없거나 다른 출처가 섞이면 요청 전에 거절한다', async () => {
  const unreachable = () => assert.fail('판매처 요청이 없어야 합니다');
  await assert.rejects(collectPartnerProducts({ ...settings, authorizationReference: '' }, unreachable), /허용 근거/);
  await assert.rejects(collectPartnerProducts({ ...settings, urls: [first, 'https://www.kkday.com/'] }, unreachable), /승인된 출처/);
});

test('차단, 요청 제한, 이동, 사람 확인 화면에서 다음 상품 요청을 중단한다', async () => {
  for (const makeResponse of [
    () => new Response(null, { status: 403 }),
    () => new Response(null, { status: 429 }),
    () => new Response(null, { status: 302, headers: { Location: second } }),
    () => new Response('<title>Verify you are human</title>', { headers: { 'content-type': 'text/html' } }),
  ]) {
    const seen = [];
    const results = await collectPartnerProducts({ ...settings, urls: [first, second] }, async (url) => {
      seen.push(url);
      return makeResponse();
    });
    assert.deepEqual(seen, [first]);
    assert.equal(results[0].status, 'stopped');
  }
});

const searchSettings = {
  ...settings,
  keyword: '오사카 전망대 & 패스',
  search: {
    url: origin + '/search?lang=ko',
    authorizationReference: 'search-fixture-only',
    parameter: 'q',
    productPathPrefix: '/activity/',
  },
};

test('상품명으로 검색하고 같은 판매처의 상품 주소만 상세 수집에 넘긴다', async () => {
  const seen = [];
  const results = await searchAndCollectPartnerProducts(searchSettings, async (href) => {
    seen.push(href);
    const url = new URL(href);
    if (url.pathname === '/search') {
      assert.equal(url.searchParams.get('q'), searchSettings.keyword);
      assert.equal(url.searchParams.get('lang'), 'ko');
      return html({ '@type': 'ItemList', itemListElement: [
        { '@type': 'ListItem', item: { url: '/activity/123/' } },
        { url: first + '#details' },
        { url: origin + '/account/private/' },
        { url: 'https://www.kkday.com/activity/789/' },
      ] });
    }
    assert.equal(href, first);
    return html(product);
  });
  assert.equal(seen.length, 2);
  assert.equal(results[0].price, 12000);
  assert.equal(results[0].status, 'review_pending');
});

test('한 판매처에서 차단되면 그 판매처를 중단하고 다른 판매처를 계속한다', async () => {
  const { search } = searchSettings;
  const otherOrigin = 'https://www.kkday.com';
  const otherUrl = otherOrigin + '/product/456/';
  const calls = [];
  const results = await collectAcrossPartners({
    keyword: '전망대',
    sources: [
      searchSettings,
      { partner: 'kkday', origin: otherOrigin, authorizationReference: 'detail-fixture-only',
        search: { ...search, url: otherOrigin + '/search', productPathPrefix: '/product/' } },
    ],
  }, async (url) => {
    calls.push(url);
    if (url.startsWith(origin)) return new Response(null, { status: 429 });
    if (url === otherUrl) return html({ ...product, url: otherUrl });
    return html({ '@type': 'ItemList', itemListElement: [{ url: otherUrl }] });
  });
  assert.equal(calls.length, 3);
  assert.equal(results.find((item) => item.partner === 'klook').httpStatus, 429);
  assert.equal(results.find((item) => item.partner === 'kkday').status, 'review_pending');
  assert.equal(results.find((item) => item.partner === 'waug').status, 'source_not_configured');
});

test('사람 확인이 필요한 판매처도 보관 자료를 찾고 이전 가격의 확인일을 유지한다', async () => {
  const calls = [];
  const results = await collectAcrossPartners({
    keyword: '테스트 전망대 입장권',
    sources: [searchSettings],
    savedProducts: [
      { partner: 'klook', name: '테스트 전망대 입장권', url: first,
        price: 12000, currency: 'KRW', priceCheckedAt: '2026-01-01T00:00:00.000Z' },
      { partner: 'klook', name: '테스트 전망대 야간권', url: second },
    ],
  }, async (url) => {
    calls.push(url);
    return new Response('<title>Verify you are human</title>', { headers: { 'content-type': 'text/html' } });
  });
  const [candidate] = results.filter((item) => item.pool === 'saved_catalog');
  assert.equal(calls.length, 1);
  assert.equal(candidate.url, first);
  assert.equal(candidate.price, undefined);
  assert.deepEqual(candidate.previousPrice, { amount: 12000, currency: 'KRW', checkedAt: '2026-01-01T00:00:00.000Z' });
  assert.deepEqual(manualCollectionReview(results).find((item) => item.partner === 'klook'),
    { partner: 'klook', reason: 'browser_handoff_required' });
});

test('등록 링크 다섯 건을 검색 없이 확인하고 가격과 링크를 변경하지 않는다', async () => {
  const kkOrigin = 'https://www.kkday.com';
  const klookUrl = origin + '/activity/15699/';
  const kkTicket = kkOrigin + '/ko/product/592675?cid=19400';
  const kkTour = kkOrigin + '/ko/product/591588?cid=19400';
  const waugOrigin = 'https://www.waug.com';
  const waugShort = waugOrigin + '/r/example';
  const tripOrigin = 'https://kr.trip.com';
  const tripUrl = tripOrigin + '/travel-guide/attraction/rome/colosseum-100366';
  const entries = [
    ['1', 'KLOOK', klookUrl, '15699', 36800],
    ['2', 'KKday', kkTicket, '592675', 40481],
    ['3', 'KKday', kkTour, '591588', 112501],
    ['4', '와그', waugShort, '122631', 13367],
    ['5', '트립닷컴', tripUrl, '100366', 56944],
  ];
  const registeredProducts = entries.map(([id, partner, url, externalId, price]) => ({
    id, partnerLinks: [{ partner, url, externalId, price, priceCurrency: 'KRW', priceCheckedAt: '2026-12-08T00:00:00Z' }],
  }));
  const originalProducts = structuredClone(registeredProducts);
  const sources = [
    ['klook', origin], ['kkday', kkOrigin], ['waug', waugOrigin], ['tripcom', tripOrigin],
  ].map(([partner, origin]) => ({ partner, origin, authorizationReference: 'fixture-only' }));
  const calls = [];
  const fetchFixture = async (url, options) => {
    calls.push(url);
    assert.equal(options.redirect, 'manual');
    if (url === kkTicket) return new Response(null, { status: 403 });
    if (url === waugShort) return new Response(null, {
      status: 302, headers: { Location: waugOrigin + '/ko/activities/122631' },
    });
    const price = url === klookUrl ? 38000 : 57;
    return html({
      ...product, url, productID: url === klookUrl ? '15699' : '100366',
      offers: { ...offer, price, priceCurrency: url === tripUrl ? 'USD' : 'KRW' },
    });
  };
  for (let run = 0; run < 2; run++) {
    const results = await observeRegisteredPrices({ registeredProducts, sources }, fetchFixture);
    const byId = new Map(results.map((row) => [row.productId, row]));
    assert.equal(results.length, 5);
    assert.equal(byId.get('1').observedPrice, 38000);
    assert.equal(byId.get('1').previousPrice, 36800);
    assert.equal(byId.get('1').status, 'offer_basis_unverified');
    assert.equal(byId.get('2').httpStatus, 403);
    assert.equal(byId.get('3').status, 'not_checked_after_stop');
    assert.equal(byId.get('4').httpStatus, 302);
    assert.equal(byId.get('5').status, 'currency_unverified_or_different');
    assert.deepEqual(registeredProducts, originalProducts);
  }
  assert.deepEqual(calls, [klookUrl, kkTicket, waugShort, tripUrl, klookUrl, kkTicket, waugShort, tripUrl]);
});

test('제휴 식별값이 붙은 저장 URL에서도 같은 상세 상품을 확인하되 날짜 조건은 유지한다', async () => {
  const origin = 'https://www.kkday.com';
  const canonical = origin + '/ko/product/592675';
  const source = { partner: 'kkday', origin, authorizationReference: 'fixture-only' };
  const fetchFixture = async () => html({ ...product, url: canonical, offers: offer });
  const [tracked] = await collectPartnerProducts({ ...source, urls: [canonical + '?cid=19400'] }, fetchFixture);
  assert.equal(tracked.price, 12000);
  const [dated] = await collectPartnerProducts({ ...source, urls: [canonical + '?cid=19400&date=2027-01-01'] }, fetchFixture);
  assert.equal(dated.status, 'no_unambiguous_product');
});

test('삭제된 상세 링크만 표시하고 다음 상품의 판매 상태와 오래된 가격도 확인한다', async () => {
  const checkedAt = new Date(Date.now() - 9 * 86400000).toISOString();
  const registeredProducts = [
    { id: '1', partnerLinks: [{ partner: 'KLOOK', url: first, price: 12000, priceCurrency: 'KRW', priceCheckedAt: checkedAt }] },
    { id: '2', partnerLinks: [{ partner: 'KLOOK', url: second, price: 14000, priceCurrency: 'KRW', priceCheckedAt: checkedAt }] },
  ];
  const results = await observeRegisteredPrices({
    registeredProducts, sources: [settings],
  }, async (url) => url === first
    ? new Response(null, { status: 410 })
    : html({ ...product, url: second, offers: { ...offer, availability: 'https://schema.org/OutOfStock' } }));
  assert.equal(results[0].status, 'page_missing');
  assert.equal(results[0].httpStatus, 410);
  assert.equal(results[1].statedAvailability, 'OutOfStock');
  assert.equal(results[1].previousPriceAge, 'stale');
  assert.equal(registeredProducts[1].partnerLinks[0].price, 14000);
});

test('보류된 판매처는 설정에 있어도 조회하거나 수동 검토 목록에 넣지 않는다', async () => {
  const failIfCalled = () => assert.fail('보류된 판매처는 요청하면 안 됩니다');
  const sources = [{ partner: 'getyourguide' }, { partner: 'coupang' }];
  const results = await collectAcrossPartners({ keyword: '콜로세움', sources }, failIfCalled);
  for (const { partner } of sources) {
    assert.deepEqual(results.find((row) => row.partner === partner), { partner, status: 'partner_paused' });
  }
  assert.ok(manualCollectionReview(results).every((row) => !sources.some((source) => source.partner === row.partner)));
  assert.deepEqual(await observeRegisteredPrices({ registeredProducts: [], sources }, failIfCalled),
    sources.map(({ partner }) => ({ partner, status: 'partner_paused' })));
  assert.deepEqual(await collectPartnerProducts(sources[0], failIfCalled),
    [{ partner: 'getyourguide', status: 'partner_paused' }]);
});

test('야놀자에서는 원본 주소와 가격 자료를 가져오고 이미지나 재고정보를 붙이지 않는다', async () => {
  const origin = 'https://tour.yanolja.com';
  const url = origin + '/tna/products/fixture';
  const [found] = await collectPartnerProducts({
    partner: 'yanolja', origin, authorizationReference: 'fixture-only', urls: [url],
  }, async () => html({ ...product, url, offers: { ...offer, availability: 'https://schema.org/InStock' } }));
  assert.equal(found.url, url);
  assert.equal(found.price, 12000);
  assert.equal(found.currency, 'KRW');
  assert.equal(found.imageUrls, undefined);
  assert.equal(found.statedAvailability, undefined);
});

test('일괄 등록에서 와그·트립닷컴의 공식 발급 근거를 요구한다', async () => {
  const { processProductBatch } = await import('../scripts/process-product-batch.mjs');
  const base = {
    name: '콜로세움 입장권', country: '이탈리아', region: '로마', category: '티켓/입장권',
    externalId: '123',
  };
  const rawTrip = 'https://kr.trip.com/travel-guide/attraction/rome/colosseum-123';
  const rawWaug = 'https://www.waug.com/ko/activities/123';
  const report = await processProductBatch({
    observations: [
      { ...base, partner: 'tripcom', originalUrl: rawTrip, resolvedUrl: rawTrip,
        affiliateUrl: 'https://www.trip.com/t/issued' },
      { ...base, partner: 'waug', originalUrl: rawWaug, resolvedUrl: rawWaug,
        affiliateUrl: 'https://www.waug.com/r/issued' },
      { ...base, partner: 'tripcom', originalUrl: rawTrip, resolvedUrl: rawTrip,
        affiliateUrl: 'https://www.trip.com/t/issued', affiliateIssuer: 'dashboard' },
      { ...base, partner: 'getyourguide' },
    ],
  }, { request: async (method) => {
    assert.equal(method, 'GET', '미리보기에는 저장 요청이 없어야 합니다');
    return { body: [] };
  } });
  assert.deepEqual(report.exceptions.slice(0, 2).map(({ reason }) => reason),
    ['official_dashboard_link_required', 'official_dashboard_link_required']);
  assert.deepEqual(report.actions.map(({ status }) => status), ['would_create_draft', 'partner_paused']);
});
