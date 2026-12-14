import { Product, PublishStatus } from '@tourstream/shared';
import type { BadgeTone } from '../components/ui';

// 공개 상태 (이전 전 데이터: 활성 = 공개, 비활성 = 분류 필요)
export const publishStatusOf = (p: { publishStatus?: string; isAvailable?: boolean }): PublishStatus =>
  (p.publishStatus || (p.isAvailable === false ? 'needs_classification' : 'published')) as PublishStatus;

export const STATUS_META: Record<PublishStatus, { label: string; tone: BadgeTone }> = {
  published: { label: '공개', tone: 'green' },
  draft: { label: '초안', tone: 'blue' },
  hidden: { label: '숨김', tone: 'gray' },
  needs_classification: { label: '분류 필요', tone: 'amber' },
};

const PLACEHOLDER_IMAGE = /placeholder|placehold\.(co|it)|dummyimage\.com|fakeimg\.pl|placekitten\.com|no[-_]?image/i;

const isWebUrl = (value: string | undefined, protocols: string[]) => {
  try {
    const url = new URL(String(value || ''));
    return protocols.includes(url.protocol) && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname);
  } catch {
    return false;
  }
};

export const isRealImage = (src: string | undefined) =>
  !!src && src.trim() !== '' && !PLACEHOLDER_IMAGE.test(src) && (src.startsWith('data:image/') || isWebUrl(src, ['https:', 'http:']));

export const firstImage = (p: Pick<Product, 'images'>) => (p.images || []).find(isRealImage);

export const linkedPartners = (p: Pick<Product, 'partnerLinks'>) => (p.partnerLinks || []).filter((l) => l.url && l.url.trim() !== '');

export const hasPrice = (p: Product) =>
  (typeof p.price === 'number' && p.price > 0) || linkedPartners(p).some((l) => typeof l.price === 'number' && l.price > 0);

// 공개하려면 채워야 하는 것. 서버 검사(publishProblems)와 같은 3가지 + 손님 화면에 필요한 분류 정보
export interface ReadinessItem {
  key: 'name' | 'images' | 'partnerLinks' | 'description' | 'categories' | 'locations';
  label: string;
  ok: boolean;
  required: boolean; // true = 서버가 공개를 막음
}

export const publishReadiness = (p: {
  name?: string;
  description?: string;
  images?: string[];
  partnerLinks?: Array<{ url?: string }>;
  categories?: string[];
  locations?: string[];
}): ReadinessItem[] => [
  { key: 'name', label: '상품 이름', ok: !!String(p.name || '').trim(), required: true },
  { key: 'images', label: '실제 상품 사진', ok: (p.images || []).some(isRealImage), required: true },
  { key: 'partnerLinks', label: 'https 판매처 링크', ok: (p.partnerLinks || []).some((l) => isWebUrl(l?.url, ['https:'])), required: true },
  { key: 'description', label: '설명', ok: !!String(p.description || '').trim(), required: false },
  { key: 'categories', label: '카테고리', ok: (p.categories || []).some((c) => c && c !== '미분류'), required: false },
  { key: 'locations', label: '지역', ok: (p.locations || []).some((l) => l && l !== '기타'), required: false },
];

export const canPublish = (p: Parameters<typeof publishReadiness>[0]) => publishReadiness(p).every((i) => !i.required || i.ok);

export const formatDate = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('ko-KR', { year: '2-digit', month: '2-digit', day: '2-digit' });
};

export const formatRelative = (iso?: string) => {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const diff = Date.now() - ms;
  const min = Math.round(diff / 60000);
  if (min < 1) return '방금';
  if (min < 60) return `${min}분 전`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours}시간 전`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}일 전`;
  return formatDate(iso);
};

// 상품 목록 주소(?tab=draft&...)를 기억해 두고, 수정 화면에서 돌아갈 때 같은 조건으로 돌아간다
const LIST_SEARCH_KEY = 'tourstream_admin_product_list_search';
export const rememberProductListSearch = (search: string) => {
  try {
    sessionStorage.setItem(LIST_SEARCH_KEY, search);
  } catch {
    // 저장 못 해도 기능에는 문제 없음
  }
};
export const productListPath = () => {
  try {
    return `/products${sessionStorage.getItem(LIST_SEARCH_KEY) || ''}`;
  } catch {
    return '/products';
  }
};

// 손님 사이트 주소 (공개 상품 미리보기 링크용)
export const SITE_URL = (process.env.REACT_APP_SITE_URL || 'https://tourstream.kr').replace(/\/$/, '');
