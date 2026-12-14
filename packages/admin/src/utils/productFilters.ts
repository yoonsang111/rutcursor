import { Product } from '@tourstream/shared';
import { canPublish, firstImage, hasPrice, linkedPartners, publishStatusOf } from './productStatus';

// 상품 목록의 탭·필터·정렬. 모두 주소(?tab=draft&cat=...)에 담겨서 새로고침·뒤로가기·링크 공유에도 그대로 남는다.

export const TABS = ['all', 'published', 'draft', 'hidden', 'needs_classification'] as const;
export type Tab = (typeof TABS)[number];

export const FLAGS = ['recommended', 'no_image', 'no_price', 'api', 'manual_only', 'sync_pending', 'ready', 'not_ready'] as const;
export type Flag = (typeof FLAGS)[number];
export const FLAG_LABEL: Record<Flag, string> = {
  recommended: '추천',
  no_image: '사진 없음',
  no_price: '가격 없음',
  api: 'API 연동',
  manual_only: '직접 입력만',
  sync_pending: '반영 중',
  ready: '공개 가능',
  not_ready: '공개 전 채울 것 있음',
};

export const SORTS = ['default', 'updated', 'id-desc', 'views-desc', 'views-asc', 'name', 'partners-desc'] as const;
export type SortKey = (typeof SORTS)[number];
export const SORT_LABEL: Record<SortKey, string> = {
  default: '기본 순서',
  updated: '최근 수정 순',
  'id-desc': '최근 등록 순',
  'views-desc': '조회수 많은 순',
  'views-asc': '조회수 적은 순',
  name: '이름 순',
  'partners-desc': '판매처 많은 순',
};

export const PARTNER_COUNTS = ['0', '1', '2+'] as const;
export type PartnerCount = (typeof PARTNER_COUNTS)[number] | '';
export const BOOKINGS = ['none', 'available', 'unknown'] as const;
export type Booking = (typeof BOOKINGS)[number] | '';
export const BOOKING_LABEL: Record<(typeof BOOKINGS)[number], string> = {
  none: '판매처 모두 중지',
  available: '예약 가능',
  unknown: '확인 안 됨',
};
export const PAGE_SIZES = [20, 50, 100] as const;

export interface ProductQuery {
  tab: Tab;
  q: string;
  cat: string;
  loc: string;
  partner: string;
  partners: PartnerCount;
  booking: Booking;
  flags: Flag[];
  sort: SortKey | '';
  page: number;
  size: number;
}

const pick = <T extends string>(value: string | null, allowed: readonly T[], fallback: T | ''): T | '' =>
  value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

export const parseQuery = (params: URLSearchParams): ProductQuery => {
  const size = Number(params.get('size'));
  const page = Number(params.get('page'));
  return {
    tab: (pick(params.get('tab'), TABS, 'all') || 'all') as Tab,
    q: params.get('q') || '',
    cat: params.get('cat') || '',
    loc: params.get('loc') || '',
    partner: params.get('partner') || '',
    partners: pick(params.get('partners'), PARTNER_COUNTS, ''),
    booking: pick(params.get('booking'), BOOKINGS, ''),
    flags: (params.get('flags') || '')
      .split(',')
      .filter((f): f is Flag => (FLAGS as readonly string[]).includes(f)),
    sort: pick(params.get('sort'), SORTS, ''),
    page: Number.isInteger(page) && page > 1 ? page : 1,
    size: (PAGE_SIZES as readonly number[]).includes(size) ? size : PAGE_SIZES[0],
  };
};

export const toSearch = (q: ProductQuery) => {
  const params = new URLSearchParams();
  if (q.tab !== 'all') params.set('tab', q.tab);
  if (q.q) params.set('q', q.q);
  if (q.cat) params.set('cat', q.cat);
  if (q.loc) params.set('loc', q.loc);
  if (q.partner) params.set('partner', q.partner);
  if (q.partners) params.set('partners', q.partners);
  if (q.booking) params.set('booking', q.booking);
  if (q.flags.length) params.set('flags', q.flags.join(','));
  if (q.sort) params.set('sort', q.sort);
  if (q.page > 1) params.set('page', String(q.page));
  if (q.size !== PAGE_SIZES[0]) params.set('size', String(q.size));
  const s = params.toString();
  return s ? `?${s}` : '';
};

// 탭을 뺀 나머지 조건이 하나라도 걸려 있는지
export const hasRefinements = (q: ProductQuery) => !!(q.q || q.cat || q.loc || q.partner || q.partners || q.booking || q.flags.length);

// 정렬 기본값: 초안은 최근 수정한 것부터 (작업 중인 것을 바로 이어서), 나머지는 서버 순서
export const effectiveSort = (q: ProductQuery): SortKey => q.sort || (q.tab === 'draft' ? 'updated' : 'default');

// 대분류(국가)를 고르면 그 아래 소분류(지역) 상품도 함께 나오도록, 이름 → 함께 맞출 이름들
export type Taxonomy = Map<string, Set<string>>;
export const buildTaxonomy = (groups: Array<{ name: string; children: string[] }>): Taxonomy => {
  const map: Taxonomy = new Map();
  for (const g of groups) {
    map.set(g.name, new Set([g.name, ...g.children]));
    for (const child of g.children) if (!map.has(child)) map.set(child, new Set([child]));
  }
  return map;
};

const matchesTaxonomy = (values: string[], selected: string, taxonomy: Taxonomy) => {
  if (!selected) return true;
  const names = taxonomy.get(selected) || new Set([selected]);
  return values.some((v) => names.has(v));
};

export const partnerCountOf = (p: Product) => linkedPartners(p).length;

export const matchesSearch = (p: Product, keyword: string) => {
  const k = keyword.trim().toLowerCase().replace(/^#/, '');
  if (!k) return true;
  if (String(p.id) === k) return true;
  return (
    (p.name || '').toLowerCase().includes(k) ||
    (p.description || '').toLowerCase().includes(k) ||
    (p.tags || []).some((t) => t.toLowerCase().includes(k)) ||
    (p.partnerLinks || []).some((l) => (l.sellerProductName || '').toLowerCase().includes(k))
  );
};

const matchesFlag = (p: Product, flag: Flag) => {
  switch (flag) {
    case 'recommended':
      return !!p.isRecommended;
    case 'no_image':
      return !firstImage(p);
    case 'no_price':
      return !hasPrice(p);
    case 'api':
      return linkedPartners(p).some((l) => l.source === 'api');
    case 'manual_only':
      return linkedPartners(p).length > 0 && linkedPartners(p).every((l) => l.source !== 'api');
    case 'sync_pending':
      return p.visibilitySync?.state === 'pending';
    case 'ready':
      return canPublish(p);
    case 'not_ready':
      return !canPublish(p);
    default:
      return true;
  }
};

export interface FilterContext {
  categories: Taxonomy;
  locations: Taxonomy;
}

// 탭을 뺀 조건으로 거른 목록 (탭별 개수를 세는 데도 씀)
export const applyRefinements = (products: Product[], q: ProductQuery, ctx: FilterContext) =>
  products.filter((p) => {
    if (!matchesSearch(p, q.q)) return false;
    if (!matchesTaxonomy(p.categories || [], q.cat, ctx.categories)) return false;
    if (!matchesTaxonomy(p.locations || [], q.loc, ctx.locations)) return false;
    if (q.partner && !linkedPartners(p).some((l) => l.partner.trim() === q.partner)) return false;
    if (q.partners) {
      const n = partnerCountOf(p);
      if (q.partners === '0' && n !== 0) return false;
      if (q.partners === '1' && n !== 1) return false;
      if (q.partners === '2+' && n < 2) return false;
    }
    if (q.booking) {
      const b = p.bookable || 'unknown';
      if (b !== q.booking) return false;
    }
    return q.flags.every((f) => matchesFlag(p, f));
  });

export const applyTab = (products: Product[], tab: Tab) => (tab === 'all' ? products : products.filter((p) => publishStatusOf(p) === tab));

export const countTabs = (products: Product[]): Record<Tab, number> => {
  const counts: Record<Tab, number> = { all: products.length, published: 0, draft: 0, hidden: 0, needs_classification: 0 };
  for (const p of products) counts[publishStatusOf(p)]++;
  return counts;
};

const idNumber = (p: Product) => {
  const n = Number(p.id);
  return Number.isFinite(n) ? n : 0;
};

export const sortProducts = (products: Product[], sort: SortKey) => {
  if (sort === 'default') return products;
  const list = [...products];
  switch (sort) {
    case 'updated':
      list.sort((a, b) => (Date.parse(b.updatedAt || '') || 0) - (Date.parse(a.updatedAt || '') || 0) || idNumber(b) - idNumber(a));
      break;
    case 'id-desc':
      list.sort((a, b) => idNumber(b) - idNumber(a) || String(b.id).localeCompare(String(a.id)));
      break;
    case 'views-desc':
      list.sort((a, b) => (b.views || 0) - (a.views || 0));
      break;
    case 'views-asc':
      list.sort((a, b) => (a.views || 0) - (b.views || 0));
      break;
    case 'name':
      list.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko'));
      break;
    case 'partners-desc':
      list.sort((a, b) => partnerCountOf(b) - partnerCountOf(a));
      break;
  }
  return list;
};
