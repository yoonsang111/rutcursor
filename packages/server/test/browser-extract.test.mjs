import assert from 'node:assert/strict';
import { normalizeBrowserItem, normalizeBrowserBatch, toNumber } from '../src/browserExtract.js';

// 상품번호를 주소에서 뽑는다
{
  const r = normalizeBrowserItem({ url: 'https://www.kkday.com/ko/product/12156-osaka', name: '오사카 패스', price: '28,178' }, { partner: 'kkday' });
  assert.equal(r.sellerProductId, '12156');
  assert.equal(r.price, 28178);
  assert.equal(r.currency, 'KRW');
  assert.equal(r.status, 'review_pending');
}

// 두 가격이 붙어 읽힌 것은 버린다 (17604 + 36894)
assert.equal(toNumber('1,760,436,894'), null);
assert.equal(toNumber('0'), null);
assert.equal(toNumber('리뷰 7,722개'), 7722, '숫자만 남긴다 — 어느 숫자를 읽을지는 뽑는 쪽 책임');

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
assert.equal(normalizeBrowserItem({ url: 'https://www.waug.com/ko/activities/103594', name: '고베', price: 1512, fromPrice: true }, { partner: 'waug' }).fromPrice, true);

// 사진은 https 만, 5장까지
{
  const r = normalizeBrowserItem({
    url: 'https://www.kkday.com/ko/product/12156-x', name: '패스', price: 100,
    imageUrls: ['http://a/1.jpg', 'https://a/2.jpg', 'https://a/3.jpg', 'https://a/4.jpg', 'https://a/5.jpg', 'https://a/6.jpg', 'https://a/7.jpg'],
  }, { partner: 'kkday' });
  assert.deepEqual(r.imageUrls, ['https://a/2.jpg', 'https://a/3.jpg', 'https://a/4.jpg', 'https://a/5.jpg', 'https://a/6.jpg']);
}

// 묶음 처리에서 못 쓰는 것만 조용히 빠진다
assert.equal(normalizeBrowserBatch([
  { url: 'https://www.kkday.com/ko/product/1-a', name: '쓸 수 있는 상품' },
  { url: 'https://www.kkday.com/ko/deals/b', name: '상품 주소가 아닌 것' },
], { partner: 'kkday' }).length, 1);

console.log('browser-extract: 10가지 통과');
