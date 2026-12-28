// 투어 비교 가격 규칙: 같은 날짜·같은 옵션의 "성인 1인, 쿠폰 적용 전 판매가" (대표 결정 2026-12-28).
// - price  : 순위를 매기는 가격. 판매처가 누구에게나 바로 깎아 주는 할인은 반영하고, 쿠폰은 반영하지 않는다.
// - coupon : 쿠폰 적용가 (판매처가 알려 줄 때만). 참고로만 보여 주고 순위에는 쓰지 않는다.
// 목록의 "부터" 가격은 유아 요금이거나 쿠폰 적용가일 수 있어 쓰지 않는다 (와그·여기어때에서 확인, 2026-12-24).
// 성인 요금을 못 찾으면 다른 나이 요금으로 대신하지 않고 그 옵션을 뺀다.
const CHILD = /유아|아동|어린이|소아|청소년|영아|경로|시니어|infant|child/i;
const pickAdult = (list, nameOf) => {
  const ok = list.filter((x) => !/^\s*(유아|아동|어린이|소아|청소년|영아|경로|시니어|infant|child)/i.test(nameOf(x) || ''));
  return ok.find((x) => /성인|어른|대인|adult/i.test(nameOf(x) || '')) || ok.find((x) => /1인|인원/.test(nameOf(x) || '') && !CHILD.test(nameOf(x)));
};
const won = (n) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Math.round(Number(n)) : null);
const row = (option, price, coupon) => {
  const p = won(price);
  const c = won(coupon);
  return p ? { option: String(option || '').trim(), price: p, ...(c && c < p ? { coupon: c } : {}) } : null;
};

export const waugAdult = (j) => (j?.data?.optionList || []).map((o) => {
  const a = pickAdult(o.optionItemList || [], (i) => i.optionItemName);
  return a && row(o.optionName, a.price);
}).filter(Boolean);

export const yeogiAdult = (j) => {
  const types = j?.data?.ticketTypes || [];
  // 요금 종류가 "인원" 하나뿐인 상품은 요금에 종류 번호가 없다. 종류도 요금도 하나일 때만 그 요금을 쓴다.
  const priceOf = (group, uid) => (group.timeSlots || []).map((s) => {
    const ps = s.ticketPrices || [];
    return ps.find((p) => p.optionItemAgeUid === uid) || (types.length === 1 && ps.length === 1 ? ps[0] : null);
  }).find(Boolean);
  const make = (name, p) => p && row(name, p.salePrice - (p.discountAmount || 0), p.finalPrice);
  const groups = j?.data?.skuGroups || [];
  const adult = pickAdult(types, (t) => t.optionItemName);
  // "성인/아동" 이 요금 종류가 아니라 옵션 이름으로 올라온 상품이 있다 (놀러와 남부 2489)
  const byAge = groups.filter((g) => /^\s*(성인|아동|유아|어린이|소아)\s*$/.test(g.skuGroupName || ''));
  const use = byAge.length ? byAge.filter((g) => /성인/.test(g.skuGroupName)) : groups;
  return adult ? use.map((g) => make(g.skuGroupName, priceOf(g, adult.optionItemUid))).filter(Boolean) : [];
};

export const zoomzoomAdult = (j) => (j?.data?.subproducts || []).map((s) => {
  const name = s.description?.name || '';
  if (/가족\s?요금/.test(name)) return null; // 여러 명 묶음 요금은 1인 가격이 아니다
  const a = pickAdult(s.priceTypes || [], (t) => t.name);
  if (!a) return null;
  const one = (s.prices || [])
    .flatMap((g) => [...(g.prices || []), ...(g.timeEntries || []).flatMap((t) => t.prices || [])])
    .find((p) => p.subproductPriceTypeId === a.id && p.quantity === 1);
  return one ? row(name, one.prices?.salesPrice?.paymentPrice ?? one.prices?.retailPrice?.paymentPrice) : null;
}).filter(Boolean);

// NOL 은 옵션(item) 하나씩 요금을 따로 받아 온다
export const nolAdult = (itemName, j) => {
  const found = [];
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    if (!Array.isArray(o) && Array.isArray(o.prices) && o.name) found.push(o);
    Object.values(o).forEach(walk);
  };
  walk(j);
  const p = pickAdult(found, (o) => o.name)?.prices[0];
  return p ? row(itemName, p.sales, p.appliedCoupon?.sales ?? p.appliedCoupon) : null;
};

// rows: [{ site, price, coupon? }] → 쿠폰 전 가격이 가장 싼 판매처 (같은 값이면 모두)
export const cheapest = (rows) => {
  const ok = rows.filter((r) => won(r.price));
  const min = Math.min(...ok.map((r) => r.price));
  return ok.filter((r) => r.price === min).map((r) => r.site);
};
