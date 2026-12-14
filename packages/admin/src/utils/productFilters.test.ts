import { Product } from '@tourstream/shared';
import {
  applyRefinements,
  applyTab,
  buildTaxonomy,
  countTabs,
  effectiveSort,
  parseQuery,
  sortProducts,
  toSearch,
} from './productFilters';
import { canPublish, publishReadiness } from './productStatus';

// @types/jest 가 없어서 운영 빌드의 타입 검사가 멈추지 않게 이 파일 안에서만 이름을 알려 준다 (api.locations.test.ts와 같은 방식)
declare const describe: (name: string, fn: () => void) => void;
declare const it: (name: string, fn: () => unknown) => void;
declare const expect: any;

const IMG = 'https://img.example.com/a.jpg';
const make = (over: Partial<Product>): Product => ({
  id: '1',
  name: '상품',
  description: '설명',
  images: [IMG],
  categories: [],
  locations: [],
  tags: [],
  isRecommended: false,
  isAvailable: true,
  publishStatus: 'published',
  views: 0,
  partnerLinks: [{ partner: '마이리얼트립', url: 'https://myrealtrip.com/p/1', source: 'api' }],
  ...over,
});

const products: Product[] = [
  make({ id: '1', name: '오사카 유니버설', categories: ['테마파크'], locations: ['오사카'], views: 50, updatedAt: '2026-12-01T00:00:00Z' }),
  make({ id: '2', name: '도쿄 디즈니 초안', publishStatus: 'draft', isAvailable: false, categories: ['테마파크'], locations: ['도쿄'], images: [], updatedAt: '2026-12-10T00:00:00Z' }),
  make({
    id: '3',
    name: '방콕 투어',
    categories: ['투어'],
    locations: ['방콕'],
    views: 5,
    isRecommended: true,
    partnerLinks: [
      { partner: 'KLOOK', url: 'https://klook.com/a', source: 'manual', price: 10000 },
      { partner: 'KKday', url: 'https://kkday.com/a', source: 'manual' },
    ],
  }),
  make({ id: '10', name: '링크 없는 숨김', publishStatus: 'hidden', isAvailable: false, partnerLinks: [], locations: ['교토'] }),
  make({ id: '4', name: '예전 비활성', publishStatus: undefined, isAvailable: false }),
];

const ctx = {
  categories: buildTaxonomy([{ name: '액티비티', children: ['테마파크', '투어'] }]),
  locations: buildTaxonomy([{ name: '일본', children: ['오사카', '도쿄', '교토'] }, { name: '태국', children: ['방콕'] }]),
};
const q = (search: string) => parseQuery(new URLSearchParams(search));
const ids = (list: Product[]) => list.map((p) => p.id);

describe('상품 목록 조건', () => {
  it('주소 ↔ 조건을 그대로 주고받고, 잘못된 값은 버린다', () => {
    const query = q('tab=draft&cat=테마파크&flags=no_image,bogus&partners=2%2B&sort=name&page=3&size=50');
    expect(query).toMatchObject({ tab: 'draft', cat: '테마파크', flags: ['no_image'], partners: '2+', sort: 'name', page: 3, size: 50 });
    expect(parseQuery(new URLSearchParams(toSearch(query).slice(1)))).toEqual(query);
    expect(q('tab=nope&size=7&page=-1')).toMatchObject({ tab: 'all', size: 20, page: 1 });
    expect(toSearch(q(''))).toBe('');
  });

  it('탭은 공개 상태별, 예전 비활성은 분류 필요', () => {
    expect(countTabs(products)).toEqual({ all: 5, published: 2, draft: 1, hidden: 1, needs_classification: 1 });
    expect(ids(applyTab(products, 'draft'))).toEqual(['2']);
    expect(ids(applyTab(products, 'needs_classification'))).toEqual(['4']);
  });

  it('대분류·국가를 고르면 그 아래 소분류·지역 상품도 나온다', () => {
    expect(ids(applyRefinements(products, q('cat=액티비티'), ctx))).toEqual(['1', '2', '3']);
    expect(ids(applyRefinements(products, q('cat=투어'), ctx))).toEqual(['3']);
    expect(ids(applyRefinements(products, q('loc=일본'), ctx))).toEqual(['1', '2', '10']);
    expect(ids(applyRefinements(products, q('loc=태국'), ctx))).toEqual(['3']);
  });

  it('판매처·판매처 수·조건 칩', () => {
    expect(ids(applyRefinements(products, q('partner=KLOOK'), ctx))).toEqual(['3']);
    expect(ids(applyRefinements(products, q('partners=0'), ctx))).toEqual(['10']);
    expect(ids(applyRefinements(products, q('partners=2%2B'), ctx))).toEqual(['3']);
    expect(ids(applyRefinements(products, q('flags=no_image'), ctx))).toEqual(['2']);
    expect(ids(applyRefinements(products, q('flags=recommended'), ctx))).toEqual(['3']);
    expect(ids(applyRefinements(products, q('flags=api'), ctx))).toEqual(['1', '2', '4']);
    expect(ids(applyRefinements(products, q('flags=manual_only'), ctx))).toEqual(['3']);
    expect(ids(applyRefinements(products, q('flags=no_price'), ctx))).toEqual(['1', '2', '10', '4']);
    expect(ids(applyRefinements(products, q('flags=not_ready'), ctx))).toEqual(['2', '10']);
  });

  it('검색은 이름·태그·상품번호(#번호)로', () => {
    expect(ids(applyRefinements(products, q('q=유니버설'), ctx))).toEqual(['1']);
    expect(ids(applyRefinements(products, q('q=%2310'), ctx))).toEqual(['10']);
  });

  it('정렬: 초안 탭 기본은 최근 수정 순, 번호는 숫자로', () => {
    expect(effectiveSort(q('tab=draft'))).toBe('updated');
    expect(effectiveSort(q(''))).toBe('default');
    expect(ids(sortProducts(products, 'updated')).slice(0, 2)).toEqual(['2', '1']);
    expect(ids(sortProducts(products, 'id-desc'))).toEqual(['10', '4', '3', '2', '1']);
    expect(ids(sortProducts(products, 'views-desc'))[0]).toBe('1');
  });
});

describe('공개 준비', () => {
  it('서버와 같은 필수 3가지(이름·실제 사진·https 링크)를 본다', () => {
    expect(canPublish(products[0])).toBe(true);
    expect(canPublish(products[1])).toBe(false); // 사진 없음
    expect(canPublish(make({ images: ['https://via.placeholder.com/300'] }))).toBe(false);
    expect(canPublish(make({ partnerLinks: [{ partner: 'A', url: 'http://a.com/x', source: 'manual' }] }))).toBe(false);
    const missing = publishReadiness(make({ name: ' ', categories: [] })).filter((i) => !i.ok).map((i) => i.key);
    expect(missing).toEqual(['name', 'categories', 'locations']);
  });
});
