import assert from 'node:assert/strict';
import { normalizeBrowserItem, normalizeBrowserBatch, toNumber, productIdFromUrl } from '../src/browserExtract.js';

// 상품번호를 주소에서 뽑는다
{
  const r = normalizeBrowserItem({ url: 'https://www.kkday.com/ko/product/12156-osaka', name: '오사카 패스', price: '28,178', currency: 'KRW' }, { partner: 'kkday' });
  assert.equal(r.sellerProductId, '12156');
  assert.equal(r.price, 28178);
  assert.equal(r.currency, 'KRW');
  assert.equal(r.status, 'review_pending');
}

// 숫자가 둘이면 가격이 아니다 — 크기로만 거르면 "1,000 2,000" 이 빠져나간다
assert.equal(toNumber('17,604 36,894'), null);
assert.equal(toNumber('1,000 2,000'), null, '작은 두 가격이 붙은 것도 걸러야 한다');
assert.equal(toNumber('2개 59,000원'), null, '개수와 가격이 섞인 줄은 버린다');
assert.equal(toNumber('12.50'), null, '소수는 통화 단위가 갈려 확정하지 않는다');
assert.equal(toNumber('0'), null);
assert.equal(toNumber('₩45,000'), 45000);
assert.equal(toNumber('45000원'), 45000);

// 통화가 안 보이면 상품 자체를 버린다 — 원화로 단정하면 엔화가 원화가 된다
assert.equal(normalizeBrowserItem({ url: 'https://www.kkday.com/ko/product/12156-x', name: '패스', price: 28178 }, { partner: 'kkday' }), null);

// 밖에서 준 상품번호가 주소의 번호와 다르면 버린다
assert.equal(normalizeBrowserItem({ url: 'https://www.kkday.com/ko/product/12156-x', name: '패스', externalId: '99999' }, { partner: 'kkday' }), null);
assert.equal(normalizeBrowserItem({ url: 'https://www.kkday.com/ko/product/12156-x', name: '패스', externalId: '12156' }, { partner: 'kkday' }).sellerProductId, '12156');

// 가격이 없으면 가격 칸 자체를 만들지 않는다 (0원으로 만들지 않는다)
{
  const r = normalizeBrowserItem({ url: 'https://www.klook.com/ko/activity/892-usj/', name: 'USJ 입장권' }, { partner: 'klook' });
  assert.equal('price' in r, false);
  assert.equal('currency' in r, false);
}

// 이름이나 상품번호가 없으면 버린다
assert.equal(normalizeBrowserItem({ url: 'https://www.klook.com/ko/activity/892-x/', name: '' }, { partner: 'klook' }), null);
assert.equal(normalizeBrowserItem({ url: 'https://www.klook.com/ko/activity/892-x/', name: '가' }, { partner: 'klook' }), null, '한 글자 이름은 잘려 읽힌 것으로 본다');
assert.equal(normalizeBrowserItem({ url: 'https://www.klook.com/ko/deals/summer', name: '여름 기획전' }, { partner: 'klook' }), null, '상품 주소가 아니면 버린다');
assert.equal(normalizeBrowserItem({ url: 'http://www.klook.com/ko/activity/892-x/', name: 'USJ' }, { partner: 'klook' }), null, 'https 가 아니면 버린다');
assert.equal(normalizeBrowserItem({ url: 'https://www.klook.com/ko/activity/892-x/', name: 'USJ' }, { partner: '모르는곳' }), null);

// "부터" 표시는 그대로 남긴다 (옵션 중 최저가라는 뜻)
assert.equal(normalizeBrowserItem({ url: 'https://www.waug.com/ko/activities/103594', name: '고베 티켓', price: 1512, currency: 'KRW', fromPrice: true }, { partner: 'waug' }).fromPrice, true);

// 사진은 https 만, 5장까지
{
  const r = normalizeBrowserItem({
    url: 'https://www.kkday.com/ko/product/12156-x', name: '패스', price: 100, currency: 'KRW',
    imageUrls: ['http://a/1.jpg', 'https://a/2.jpg', 'https://a/3.jpg', 'https://a/4.jpg', 'https://a/5.jpg', 'https://a/6.jpg', 'https://a/7.jpg'],
  }, { partner: 'kkday' });
  assert.deepEqual(r.imageUrls, ['https://a/2.jpg', 'https://a/3.jpg', 'https://a/4.jpg', 'https://a/5.jpg', 'https://a/6.jpg']);
}

// 묶음 처리에서 못 쓰는 것만 조용히 빠진다
assert.equal(normalizeBrowserBatch([
  { url: 'https://www.kkday.com/ko/product/1-a', name: '쓸 수 있는 상품' },
  { url: 'https://www.kkday.com/ko/deals/b', name: '상품 주소가 아닌 것' },
], { partner: 'kkday' }).length, 1);

// ── 코덱스 3차 검수: 주소가 '그 판매처 집' 인지도 봐야 한다 ──────────────
// 길만 보면 다른 사이트 주소가 그 판매처 상품인 척 들어온다.
assert.equal(productIdFromUrl('https://www.kkday.com/ko/product/591701', 'kkday'), '591701');
assert.equal(productIdFromUrl('https://www.kkday.com/ko/product/12156-osaka/', 'kkday'), '12156');
assert.equal(productIdFromUrl('https://evil.com/ko/product/591701', 'kkday'), null, '다른 집 주소는 거부');
assert.equal(productIdFromUrl('https://evil.com/?x=/ko/product/591701', 'kkday'), null, '길이 물음표 뒤에 숨어 있어도 거부');
assert.equal(productIdFromUrl('https://www.kkday.com.evil.com/ko/product/1', 'kkday'), null, '집 이름을 앞에 붙여도 거부');
assert.equal(productIdFromUrl('http://www.kkday.com/ko/product/591701', 'kkday'), null, 'https 아니면 거부');
assert.equal(productIdFromUrl('https://u:p@www.kkday.com/ko/product/1', 'kkday'), null, '아이디·비밀번호가 박힌 주소는 거부');
assert.equal(productIdFromUrl('https://www.kkday.com/ko/product/productlist/search?keyword=x', 'kkday'), null, '검색 주소 거부');
assert.equal(productIdFromUrl('https://www.kkday.com/ko/deals/summer', 'kkday'), null, '기획전 주소 거부');
assert.equal(productIdFromUrl('https://www.klook.com/ko/activity/892-usj/', 'klook'), '892');
assert.equal(productIdFromUrl('https://kr.trip.com/things-to-do/detail/61779269', 'tripcom'), '61779269');
assert.equal(productIdFromUrl('https://www.waug.com/ko/activities/103594', 'waug'), '103594');

// 그 검사가 실제로 묶음 처리에서도 걸러지는지
assert.equal(normalizeBrowserItem({ url: 'https://evil.com/ko/product/591701', name: '가짜 상품' }, { partner: 'kkday' }), null);

console.log('browser-extract: 30가지 통과');

for (const [partner, url, id] of [
  ['klook', 'https://www.klook.com/en-AU/activity/123-test', '123'],
  ['tripcom', 'https://kr.trip.com/travel-guide/attraction/rome/colosseum-12345', '12345'],
  ['yanolja', 'https://nol.yanolja.com/ticket/products/Y6001364', 'Y6001364'],
]) assert.equal(normalizeBrowserItem({ url, name: '테스트 상품' }, { partner })?.sellerProductId, id);
assert.equal(normalizeBrowserItem({ url: 'https://nol.co.kr/ticket/products/Y6001364', name: '테스트 상품' }, { partner: 'yanolja' }), null);
assert.equal(normalizeBrowserItem({ url: 'https://evil.com/ko/product/591701', name: '테스트 상품' }, { partner: 'kkday' }), null);
