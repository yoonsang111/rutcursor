// buildProductJsonLd 의 가격 정보(Offer / AggregateOffer) 검사
import assert from "assert";
import { buildProductJsonLd } from "../generate-seo-route-shells.mjs";

const base = { id: 1, name: "테스트 상품", description: "설명", categories: ["티켓/입장권"] };

// 1) 판매처 2곳 이상 → AggregateOffer, 가격대와 개수가 나온다
const many = buildProductJsonLd({
  ...base,
  partnerLinks: [
    { partner: "마이리얼트립", url: "https://a.example/1", price: 1529 },
    { partner: "KLOOK", url: "https://b.example/1", price: 7500 },
    { partner: "KKday", url: "https://c.example/1" }, // 가격 없음 → 세지 않는다
    { partner: "트립닷컴", price: 3000 }, // 주소 없음(판매중지) → 세지 않는다
    { partner: "해외사이트", url: "https://d.example/1", price: 20, priceCurrency: "USD" }, // 원화 아님
  ],
}).offers;
assert.strictEqual(many["@type"], "AggregateOffer");
assert.strictEqual(many.offerCount, 2);
assert.strictEqual(many.lowPrice, 1529);
assert.strictEqual(many.highPrice, 7500);
assert.strictEqual(many.price, undefined, "가격대를 알릴 때 단일 price 는 빠져야 한다");
assert.strictEqual(many.offers.length, 2);
assert.deepStrictEqual(many.offers.map((o) => o.seller.name), ["마이리얼트립", "KLOOK"]);
assert.strictEqual(many.offers[0].url, "https://a.example/1");

// 2) 판매처 1곳 → 예전처럼 Offer 하나
const one = buildProductJsonLd({
  ...base,
  partnerLinks: [{ partner: "KLOOK", url: "https://b.example/1", price: 7500 }],
}).offers;
assert.strictEqual(one["@type"], "Offer");
assert.strictEqual(one.price, 7500);
assert.strictEqual(one.offerCount, undefined);

// 3) 가격 없음 → 가격 정보를 아예 넣지 않는다 (0원으로 알리지 않기)
const none = buildProductJsonLd({ ...base, partnerLinks: [{ partner: "KKday", url: "https://c.example/1" }] });
assert.strictEqual(none.offers, undefined);

// 4) 모든 판매처 중지 확인 → 품절로 알린다
const sold = buildProductJsonLd({
  ...base,
  bookable: "none",
  partnerLinks: [
    { partner: "마이리얼트립", url: "https://a.example/1", price: 1529 },
    { partner: "KLOOK", url: "https://b.example/1", price: 7500 },
  ],
}).offers;
assert.strictEqual(sold.availability, "https://schema.org/OutOfStock");
assert.ok(sold.offers.every((o) => o.availability === "https://schema.org/OutOfStock"));

console.log("OK — 가격 정보 4가지 경우 모두 통과");
