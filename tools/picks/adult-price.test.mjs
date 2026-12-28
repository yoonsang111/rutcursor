// node --test adult-price.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { waugAdult, yeogiAdult, zoomzoomAdult, nolAdult, cheapest } from './adult-price.mjs';

test('와그: 유아 요금이 더 싸도 성인 요금을 쓴다', () => {
  const list = [{ optionItemName: '유아', price: 29379 }, { optionItemName: '어린이', price: 56660 }, { optionItemName: '성인(13세 이상)', price: 60437 }];
  assert.deepEqual(waugAdult({ data: { optionList: [{ optionName: 'A', optionItemList: list }] } }), [{ option: 'A', price: 60437 }]);
  assert.deepEqual(waugAdult({ data: { optionList: [{ optionName: 'A', optionItemList: list.slice(0, 2) }] } }), []);
});
test('여기어때: 즉시 할인은 빼고 쿠폰은 따로 둔다', () => {
  const j = { data: { ticketTypes: [{ optionItemUid: 2, optionItemName: '유아' }, { optionItemUid: 1, optionItemName: '성인' }], skuGroups: [{ skuGroupName: '시티', timeSlots: [{ ticketPrices: [{ optionItemAgeUid: 2, salePrice: 35000, finalPrice: 22050 }, { optionItemAgeUid: 1, salePrice: 90000, discountAmount: 27000, couponAmount: 6300, finalPrice: 56700 }] }] }] } };
  assert.deepEqual(yeogiAdult(j), [{ option: '시티', price: 63000, coupon: 56700 }]);
});
test('여기어때: 나이가 옵션 이름인 상품은 성인 옵션만', () => {
  const g = (n, p) => ({ skuGroupName: n, timeSlots: [{ ticketPrices: [{ optionItemAgeUid: null, salePrice: p, finalPrice: p }] }] });
  assert.deepEqual(yeogiAdult({ data: { ticketTypes: [{ optionItemUid: 9, optionItemName: '인원' }], skuGroups: [g('유아', 34300), g('성인', 120000)] } }), [{ option: '성인', price: 120000 }]);
});
test('줌줌투어: 가족 요금을 빼고 할인 표시가 없으면 정가', () => {
  const s = (name, sale) => ({ description: { name }, priceTypes: [{ id: 1, name: '성인' }], prices: [{ prices: [{ subproductPriceTypeId: 1, quantity: 2, prices: {} }, { subproductPriceTypeId: 1, quantity: 1, prices: { ...(sale ? { salesPrice: { paymentPrice: sale } } : {}), retailPrice: { paymentPrice: 69598 } } }] }] });
  assert.deepEqual(zoomzoomAdult({ data: { subproducts: [s('1인 요금', 66118), s('세가족요금(성인2+아동1)', 185131), s('기본')] } }), [{ option: '1인 요금', price: 66118 }, { option: '기본', price: 69598 }]);
});
test('NOL: 쿠폰가가 아니라 판매가', () => {
  const j = { body: { options: [{ name: '유아', prices: [{ sales: 31350 }] }, { name: '성인', prices: [{ display: 79245, sales: 73149, appliedCoupon: { sales: 71149 } }] }] } };
  assert.deepEqual(nolAdult('실속', j), { option: '실속', price: 73149, coupon: 71149 });
});
test('순위는 쿠폰 전 가격으로', () => {
  assert.deepEqual(cheapest([{ site: '줌줌투어', price: 61986 }, { site: '여기어때', price: 63000, coupon: 56700 }]), ['줌줌투어']);
  assert.deepEqual(cheapest([{ site: 'a', price: 5 }, { site: 'b', price: 5 }]), ['a', 'b']);
});
