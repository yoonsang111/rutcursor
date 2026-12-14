import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useProducts } from '../context/ProductContext';
import { useCategories } from '../context/CategoryContext';
import { useLocations } from '../context/LocationContext';
import { Product, PartnerLink, PartnerAvailability, PublishStatus } from '@tourstream/shared';
import { api } from '../utils/api';
import { useUnsavedChangesGuard } from '../components/AdminLayout';
import { Badge, Button, Card, Chevron, Field, PageHeader, buttonClass, cx, inputClass } from '../components/ui';
import { errorMessage, useConfirm, useToast } from '../components/feedback';
import { SITE_URL, STATUS_META, formatRelative, isRealImage, productListPath, publishReadiness } from '../utils/productStatus';

const KNOWN_PARTNER_NAMES = ['마이리얼트립', 'KLOOK', 'KKday', '와그', 'NOL', 'GetYourGuide', '트립닷컴', '쿠팡'];

// API 연동으로 검색 가능한 파트너 목록. 나중에 파트너가 늘어나면 여기에만 추가하면 됨.
const PARTNER_API_OPTIONS = [{ key: 'myrealtrip', label: '마이리얼트립' }];

// KLOOK/KKday는 검색 API는 없지만, URL에 고정 파라미터만 붙이면 트래킹 링크가 되어서
// 서버가 상품 저장 시 파트너명을 보고 자동으로 변환해줌 (어드민에서 따로 버튼 누를 필요 없음).

const emptyPartnerLink = (): PartnerLink => ({ partner: '', url: '', source: 'manual' });

const LEAVE_MESSAGE = '저장하지 않은 변경 내용이 있어요. 그래도 나갈까요?';

// 오류가 있을 때 화면을 옮겨 줄 순서 (위에서 아래로)
const ERROR_ORDER = ['name', 'description', 'price', 'rating', 'reviewCount', 'categories', 'locations', 'partnerLinks'];

// 공개 상태 안내 (손님에게 보일지). 판매처 예약 가능 여부와는 따로 정함
const PUBLISH_OPTIONS: Array<{ value: Exclude<PublishStatus, 'needs_classification'>; label: string; help: string }> = [
  { value: 'draft', label: '초안', help: '작성·수집·검수 중. 관리자만 볼 수 있어요' },
  { value: 'published', label: '공개', help: '손님에게 보여요. 이름·실제 사진·https 판매처 링크가 있어야 해요' },
  { value: 'hidden', label: '숨김', help: '정보 오류 등으로 공개를 멈춰요. 판매처가 다시 팔아도 자동으로 공개되지 않아요' },
];
const AVAILABILITY_LABEL: Record<string, string> = { '': '기록 안 함', available: '예약 가능', unavailable: '예약 불가', unknown: '확인 못 함' };
const UNAVAILABLE_REASONS: Record<string, string> = { temporary_soldout: '일시 품절', sales_stopped: '판매 중지', sales_ended: '판매 종료 (근거 필요)' };
const UNKNOWN_REASONS: Record<string, string> = { not_checked: '아직 확인 안 함', access_failed: '접근 실패', captcha: 'CAPTCHA', price_missing: '가격 누락', other: '기타' };
const splitList = (text: string) => text.split(',').map((v) => v.trim()).filter(Boolean);
const MAX_IMAGE_FILE_BYTES = 5 * 1024 * 1024;
// 공개 준비 항목 → 화면에서 옮겨 갈 칸
const READINESS_TARGET: Record<string, string> = {
  name: 'field-name',
  description: 'field-description',
  images: 'section-images',
  partnerLinks: 'field-partnerLinks',
  categories: 'field-categories',
  locations: 'field-locations',
};
const readFileAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('읽기 실패')));
    reader.onerror = () => reject(new Error('읽기 실패'));
    reader.readAsDataURL(file);
  });

interface PartnerSearchResult {
  externalId: string;
  name: string;
  price?: number;
  priceDisplay?: string;
  url: string;
  thumbnail?: string;
  rating?: number;
  reviewCount?: number;
}

interface PartnerSearchState {
  index: number;
  partnerKey: string;
  keyword: string;
  results: PartnerSearchResult[];
  loading: boolean;
  error: string;
}

const parseOptionalNumber = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
};

function buildFormStateFromProduct(product: Product) {
  const images = Array.isArray(product.images) ? product.images : [];
  const categories = Array.isArray(product.categories) ? product.categories : [];
  const locations = Array.isArray(product.locations) ? product.locations : [];
  const tags = Array.isArray(product.tags) ? product.tags : [];
  return {
    name: product.name || '',
    description: product.description || '',
    price: product.price !== undefined ? String(product.price) : '',
    rating: product.rating !== undefined ? String(product.rating) : '',
    reviewCount: product.reviewCount !== undefined ? String(product.reviewCount) : '',
    images: images.length > 0 ? images : [''],
    categories,
    locations,
    tags,
    isRecommended: Boolean(product.isRecommended),
    isAvailable: product.isAvailable !== false,
    publishStatus: (product.publishStatus || (product.isAvailable === false ? 'needs_classification' : 'published')) as PublishStatus,
    partnerLinks: Array.isArray(product.partnerLinks) && product.partnerLinks.length > 0
      ? product.partnerLinks
      : [emptyPartnerLink()],
    baseRev: Number(product.rev) || 0, // 불러온 저장 번호 — 저장할 때 보내서, 그사이 바뀌었으면 서버가 거절(409)
  };
}

export default function ProductFormPage() {
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const { addProduct, updateProduct, getProduct } = useProducts();
  const { mainCategories, getSubCategoriesByMain } = useCategories();
  const { countries, getRegionsByCountry } = useLocations();
  const toast = useToast();
  const confirm = useConfirm();
  const formRef = useRef<HTMLFormElement>(null);
  const [saving, setSaving] = useState(false);
  const [imageUrlInput, setImageUrlInput] = useState('');

  const isEdit = !!id;
  const product = id ? getProduct(id) : null;

  const [formData, setFormData] = useState({
    name: '',
    description: '',
    price: '',
    rating: '',
    reviewCount: '',
    images: [''],
    categories: [] as string[],
    locations: [] as string[],
    tags: [] as string[],
    isRecommended: false,
    isAvailable: false,
    publishStatus: 'draft' as PublishStatus, // 새 상품은 초안으로 시작 (검수 후 공개)
    partnerLinks: [emptyPartnerLink()] as PartnerLink[],
    baseRev: 0,
  });

  const [tagInput, setTagInput] = useState('');
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(formData));
  const isDirty = JSON.stringify(formData) !== savedSnapshot || tagInput.trim() !== '';
  // 로그아웃 버튼 확인은 AdminLayout이 이 표시를 보고 처리한다.
  useUnsavedChangesGuard(isDirty);

  // 칸별 오류 글씨 (칸 이름 → 안내 문구). submit은 저장 실패 안내
  const [errors, setErrors] = useState<Record<string, string>>({});
  const clearError = (key: string) =>
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const { [key]: _removed, ...rest } = prev;
      return rest;
    });

  const [categorySearch, setCategorySearch] = useState('');
  const [locationSearch, setLocationSearch] = useState('');
  const [expandedMainCategories, setExpandedMainCategories] = useState<Set<string>>(new Set());
  const [expandedCountries, setExpandedCountries] = useState<Set<string>>(new Set());
  const [partnerSearch, setPartnerSearch] = useState<PartnerSearchState | null>(null);

  useEffect(() => {
    if (product) {
      const next = buildFormStateFromProduct(product);
      setFormData(next);
      setSavedSnapshot(JSON.stringify(next));
    }
  }, [product, id]);

  // 목록 로드 전에 상세 URL로 진입한 경우 등: 컨텍스트에 없으면 API에서 직접 로드
  useEffect(() => {
    if (!isEdit || !id || product) return;
    let cancelled = false;
    (async () => {
      try {
        const p = (await api.getProduct(id)) as Product;
        if (!cancelled && p) {
          const next = buildFormStateFromProduct(p);
          setFormData(next);
          setSavedSnapshot(JSON.stringify(next));
        }
      } catch {
        // 컨텍스트 동기화 후에도 없으면 사용자가 저장 시도 시 서버 메시지로 안내
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isEdit, id, product]);

  // 바뀐 내용이 있는데 탭을 닫거나 새로고침하면 브라우저 확인창을 띄운다.
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  // BrowserRouter에서는 useBlocker를 쓸 수 없어서, 앱 안의 링크 클릭과 브라우저 뒤로가기를 직접 막고 확인한다.
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;
  // 뒤로가기 확인용으로 쌓아 둔 기록은 항상 최대 한 칸만 유지한다.
  const guardPushedRef = useRef(false);
  // 보호용 기록의 위치(idx)와, 취소 후 되돌아오는 이동 중에 생기는 popstate를 무시하기 위한 표시.
  const guardIdxRef = useRef<number | null>(null);
  const restoringRef = useRef(false);
  // 보호용 기록을 처음 쌓을 때의 입력 화면 주소. idx 없는 이전 기록에 도착한 뒤 취소해도 이 주소로 돌아온다.
  const guardUrlRef = useRef<string | null>(null);
  const pushGuardEntry = (url?: string) => {
    if (!url) guardUrlRef.current = window.location.href;
    const state = window.history.state as { idx?: number } | null;
    const idx = typeof state?.idx === 'number' ? state.idx + 1 : null;
    window.history.pushState({ ...(state ?? {}), ...(idx !== null ? { idx } : {}), productFormGuard: true }, '', url ?? window.location.href);
    guardIdxRef.current = idx;
  };

  useEffect(() => {
    if (!isDirty) return;
    const onClickCapture = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const target = e.target as Element | null;
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return; // 로그아웃 버튼은 AdminLayout이 따로 묻는다
      if ((anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (!window.confirm(LEAVE_MESSAGE)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    if (!guardPushedRef.current) {
      pushGuardEntry();
      guardPushedRef.current = true;
    }
    document.addEventListener('click', onClickCapture, true);
    return () => document.removeEventListener('click', onClickCapture, true);
  }, [isDirty]);

  useEffect(() => {
    const onPopState = (e: PopStateEvent) => {
      if (restoringRef.current) {
        restoringRef.current = false;
        e.stopImmediatePropagation();
        return;
      }
      if (!guardPushedRef.current) return;
      if (isDirtyRef.current && !window.confirm(LEAVE_MESSAGE)) {
        // 라우터가 먼저 이동하지 못하게 막고, 여러 칸 이동했더라도 보호용 기록 위치로 되돌아온다.
        e.stopImmediatePropagation();
        const state = window.history.state as { idx?: number; productFormGuard?: boolean } | null;
        const delta = guardIdxRef.current !== null && typeof state?.idx === 'number' ? guardIdxRef.current - state.idx : 0;
        if (delta !== 0) {
          restoringRef.current = true;
          window.history.go(delta);
        } else if (!state?.productFormGuard) {
          pushGuardEntry(guardUrlRef.current ?? undefined);
        }
        return;
      }
      guardPushedRef.current = false;
      // 보호용 기록 바로 아래(같은 입력 화면)에 도착했을 때만 한 칸 더 뒤로 간다.
      // 여러 칸 뒤로 이동해 이미 다른 화면에 도착했다면 사용자가 고른 위치에 그대로 둔다.
      const landed = window.history.state as { idx?: number } | null;
      const alreadyPast = guardIdxRef.current !== null && typeof landed?.idx === 'number' && landed.idx < guardIdxRef.current - 1;
      if (!alreadyPast) window.history.back();
    };
    // 캡처 단계에서 받아야 라우터보다 먼저 취소를 처리할 수 있다.
    window.addEventListener('popstate', onPopState, true);
    return () => window.removeEventListener('popstate', onPopState, true);
  }, []);

  const handleCancel = async () => {
    if (isDirty && !(await confirm({ title: '저장하지 않은 변경 내용이 있어요', message: '그래도 나갈까요? 입력한 내용은 사라져요.', confirmLabel: '나가기', cancelLabel: '계속 편집', tone: 'danger' }))) return;
    // 이탈 확인용으로 쌓아 둔 기록 한 칸을 덮어써서 뒤로가기 기록이 어지러워지지 않게 한다.
    navigate(productListPath(), { replace: guardPushedRef.current });
  };

  // Ctrl/⌘ + S = 저장
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        formRef.current?.requestSubmit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const partnerLinks = formData.partnerLinks
      .map((link) => ({ ...link, partner: link.partner.trim(), url: link.url.trim() }))
      .filter((link) => link.url !== '');

    // 문제가 있는 칸마다 바로 아래에 빨간 글씨로 알려 준다 (알림창 대신)
    const nextErrors: Record<string, string> = {};
    if (!formData.name.trim()) nextErrors.name = '상품명을 입력해주세요.';
    if (!formData.description.trim()) nextErrors.description = '설명을 입력해주세요.';
    if (formData.categories.length === 0) nextErrors.categories = '카테고리를 최소 1개 이상 선택해주세요.';
    if (formData.locations.length === 0) nextErrors.locations = '지역을 최소 1개 이상 선택해주세요.';
    if (partnerLinks.length === 0) nextErrors.partnerLinks = '예약 URL을 최소 1개 이상 입력해주세요.';

    const checkNumber = (key: string, raw: string, label: string, opts: { max?: number; integer?: boolean }) => {
      const t = raw.trim();
      if (!t) return;
      const n = Number(t);
      if (!Number.isFinite(n) || n < 0 || (opts.max !== undefined && n > opts.max)) {
        nextErrors[key] = opts.max !== undefined ? `${label}은(는) 0~${opts.max} 사이 숫자로 입력해주세요.` : `${label}은(는) 0 이상 숫자로 입력해주세요.`;
      } else if (opts.integer && !Number.isInteger(n)) {
        nextErrors[key] = `${label}은(는) 소수점 없는 정수로 입력해주세요.`;
      } else if (!opts.integer && Math.abs(n * 10 - Math.round(n * 10)) > 1e-9) {
        nextErrors[key] = `${label}은(는) 소수점 한 자리까지만 입력할 수 있어요.`;
      }
    };
    checkNumber('price', formData.price, '대표 가격', { integer: true });
    checkNumber('rating', formData.rating, '평점', { max: 5 });
    checkNumber('reviewCount', formData.reviewCount, '리뷰 수', { integer: true });

    // 숫자 칸에 '-', '1e'처럼 숫자가 될 수 없는 글자를 넣으면 브라우저는 값을 빈 칸('')으로 넘긴다.
    // noValidate라 브라우저가 저장을 막아 주지 않으므로, 그대로 두면 '빈 칸 = 지우기'로 처리되어
    // 기존 숫자가 지워진다. 그래서 칸 자체의 badInput 상태를 직접 보고 칸별 오류로 알려 준다.
    const formEl = e.currentTarget as HTMLFormElement;
    formEl.querySelectorAll<HTMLInputElement>('input[type="number"][data-error-key]').forEach((el) => {
      const key = el.dataset.errorKey;
      if (!key || !el.validity.badInput) return;
      nextErrors[key] = key.startsWith('partnerPrice-')
        ? '가격은 숫자만 입력해주세요. 모르면 비워 두세요.'
        : `${el.dataset.errorLabel ?? '이 칸'}에 숫자가 아닌 글자가 있어요. 숫자만 입력하거나 비워 두세요.`;
    });
    // 판매처 가격: noValidate 전에는 min="0"·step="1" 기본 검증이 소수·음수를 막았다.
    // 그 검증을 여기서 대신한다 (저장되는 판매처, 즉 예약 URL이 있는 줄만).
    // 음수는 입력 즉시 '가격 없음'으로 바뀌어 조용히 지워지므로 칸 자체의 상태로도 확인한다.
    formData.partnerLinks.forEach((link, i) => {
      const key = `partnerPrice-${i}`;
      if (!link.url.trim() || nextErrors[key]) return;
      const el = formEl.querySelector<HTMLInputElement>(`input[data-error-key="${key}"]`);
      const decimal = (typeof link.price === 'number' && !Number.isInteger(link.price)) || !!el?.validity.stepMismatch;
      const negative = !!el?.validity.rangeUnderflow;
      if (negative) nextErrors[key] = '가격은 0 이상 숫자로 입력해주세요. 모르면 비워 두세요.';
      else if (decimal) nextErrors[key] = '가격은 소수점 없는 정수로 입력해주세요.';
    });
    formData.partnerLinks.forEach((link, i) => {
      const u = link.url.trim();
      if (!u) return;
      let ok = false;
      try {
        const parsed = new URL(u);
        ok = parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        ok = false;
      }
      if (!ok) nextErrors[`partnerUrl-${i}`] = 'http:// 또는 https://로 시작하는 올바른 주소를 입력해주세요.';
    });

    setErrors(nextErrors);
    const firstErrorKey = ERROR_ORDER.find((k) => nextErrors[k])
      ?? Object.keys(nextErrors).find((k) => k.startsWith('partnerUrl-') || k.startsWith('partnerPrice-'));
    if (firstErrorKey) {
      // 이동 대상 id는 오류가 없어도 늘 화면에 있는 칸 묶음에 달려 있다.
      // 그래도 오류 글씨가 그려진 뒤에 위치를 잡도록 다음 화면 그리기 때 이동한다.
      // 판매처 가격 칸의 오류는 그 판매처 묶음(field-partnerUrl-N)으로 이동한다.
      const targetId = `field-${firstErrorKey.replace(/^partnerPrice-/, 'partnerUrl-')}`;
      window.requestAnimationFrame(() => {
        document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      return;
    }

    const productData: Omit<Product, 'id' | 'views'> = {
      name: formData.name,
      description: formData.description,
      // 빈 칸 = 지우기(null). 서버는 칸을 안 보내면 그대로 두기 때문에 지울 때는 null을 보냄
      price: formData.price.trim() === '' ? null : parseOptionalNumber(formData.price),
      rating: formData.rating.trim() === '' ? null : parseOptionalNumber(formData.rating),
      reviewCount: formData.reviewCount.trim() === '' ? null : parseOptionalNumber(formData.reviewCount),
      images: formData.images.filter(img => img.trim() !== ''),
      categories: formData.categories,
      locations: formData.locations,
      tags: formData.tags,
      isRecommended: formData.isRecommended,
      isAvailable: formData.publishStatus === 'published',
      // '분류 필요'는 관리자가 정하기 전까지 그대로 둔다 (서버가 받는 값은 초안·공개·숨김)
      ...(formData.publishStatus !== 'needs_classification' ? { publishStatus: formData.publishStatus } : {}),
      partnerLinks,
    } as any;

    setSaving(true);
    try {
      if (isEdit && id) {
        await updateProduct(id, { ...productData, baseRev: formData.baseRev } as any);
      } else {
        await addProduct(productData);
      }
      setSavedSnapshot(JSON.stringify(formData));
      toast.success(isEdit ? '상품을 저장했어요' : '상품을 등록했어요', `${formData.name} · ${STATUS_META[formData.publishStatus].label}`);
      // 이탈 확인용으로 쌓아 둔 기록 한 칸을 덮어써서 뒤로가기 기록이 어지러워지지 않게 한다.
      navigate(productListPath(), { replace: guardPushedRef.current });
    } catch (error: any) {
      console.error('상품 저장 실패:', error);
      // 저장 버튼 바로 위에 보여 준다
      setErrors((prev) => ({ ...prev, submit: errorMessage(error, '상품 저장에 실패했습니다. 다시 시도해주세요.') }));
    } finally {
      setSaving(false);
    }
  };

  // ---- 사진 ----
  const realImages = formData.images.filter((img) => img.trim() !== '');
  const setImages = (images: string[]) => setFormData((prev) => ({ ...prev, images: images.length ? images : [''] }));
  const addImageFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const added: string[] = [];
    const tooBig: string[] = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      if (file.size > MAX_IMAGE_FILE_BYTES) {
        tooBig.push(file.name);
        continue;
      }
      try {
        added.push(await readFileAsDataUrl(file));
      } catch {
        tooBig.push(file.name);
      }
    }
    if (tooBig.length) toast.error('일부 사진을 넣지 못했어요', `5MB 이하 이미지 파일만 넣을 수 있어요: ${tooBig.join(', ')}`);
    if (added.length) setFormData((prev) => ({ ...prev, images: [...prev.images.filter((i) => i.trim() !== ''), ...added] }));
  };
  const addImageUrl = () => {
    const url = imageUrlInput.trim();
    if (!url) return;
    setFormData((prev) => ({ ...prev, images: [...prev.images.filter((i) => i.trim() !== ''), url] }));
    setImageUrlInput('');
  };
  const removeImage = (index: number) => setImages(realImages.filter((_, i) => i !== index));
  const moveImage = (index: number, delta: number) => {
    const next = [...realImages];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setImages(next);
  };

  const readiness = publishReadiness({ ...formData, images: realImages });
  const missingRequired = readiness.filter((i) => i.required && !i.ok);
  const scrollTo = (targetId: string) => document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const addTag = () => {
    if (tagInput.trim() && !formData.tags.includes(tagInput.trim())) {
      setFormData({ ...formData, tags: [...formData.tags, tagInput.trim()] });
      setTagInput('');
    }
  };

  const removeTag = (tag: string) => {
    setFormData({ ...formData, tags: formData.tags.filter(t => t !== tag) });
  };

  // 판매처 예약 상태 바꾸기. 확인 시각은 '상태를 바꿨을 때'와 '지금 다시 확인함'을 눌렀을 때만 지금으로 (범위·근거 문구만 고치면 예전 확인 시각 유지 — 예전 확인을 최신처럼 보이지 않게)
  // 확인 시각이 없던 기록도 문구만 고치면 '확인 시각 없음' 그대로 (수정 시각 updatedAt만 남김)
  // ('지금 다시 확인함'은 patch.checkedAt = 'now'로 알림)
  const updateAvailability = (index: number, patch: Partial<PartnerAvailability> | null) => {
    const partnerLinks = formData.partnerLinks.map((link, i) => {
      if (i !== index) return link;
      if (patch === null) {
        const { availability, ...rest } = link;
        return rest;
      }
      const prev = link.availability || { status: 'unknown' as const };
      const reconfirm = patch.checkedAt === 'now';
      const statusChanged = patch.status !== undefined && patch.status !== prev.status;
      const next: PartnerAvailability = { ...prev, ...patch, checkedAt: prev.checkedAt };
      const now = new Date().toISOString();
      next.updatedAt = now;
      if (statusChanged || reconfirm) {
        next.checkedAt = now;
        next.source = '관리자 직접 확인';
      }
      return { ...link, availability: next };
    });
    setFormData({ ...formData, partnerLinks });
  };

  const addPartnerLink = () => {
    setFormData({ ...formData, partnerLinks: [...formData.partnerLinks, emptyPartnerLink()] });
  };

  const removePartnerLink = (index: number) => {
    setFormData({ ...formData, partnerLinks: formData.partnerLinks.filter((_, i) => i !== index) });
  };

  // 가격 값을 새로 넣으면 그때가 가격 확인 시각 (통화가 없으면 원화). 0·빈 값은 가격 없음 → 통화·조건·확인 시각도 지움
  const updatePartnerLink = (index: number, field: 'partner' | 'url' | 'price' | 'priceCurrency' | 'priceConditions', value: string) => {
    const partnerLinks = formData.partnerLinks.map((link, i) => {
      if (i !== index) return link;
      // 주소를 바꾸면 예전 판매처 상품명은 맞지 않으니 지운다고 서버에 알림 (빈 글자 = 삭제)
      if (field === 'url' && link.sellerProductName) return { ...link, url: value, sellerProductName: '' };
      if (field === 'price') {
        const parsed = parseOptionalNumber(value);
        if (parsed === undefined || parsed <= 0) {
          // 가격을 비우면 '삭제'를 서버에 알림 (null) — 칸을 빼면 서버는 예전 가격을 그대로 둠
          const { priceCurrency, priceConditions, priceCheckedAt, priceDisplay, ...rest } = link;
          return { ...rest, price: null };
        }
        // 새 가격 = 새 확인: 통화·조건(없으면 빈 글자)·확인 시각을 함께
        return { ...link, price: parsed, priceCurrency: link.priceCurrency || 'KRW', priceConditions: link.priceConditions ?? '', priceCheckedAt: new Date().toISOString() };
      }
      // 통화·조건을 바꾸는 것도 새 확인 (지금 확인한 것으로)
      if (field === 'priceCurrency') return { ...link, priceCurrency: value.trim().toUpperCase(), priceConditions: link.priceConditions ?? '', priceCheckedAt: new Date().toISOString() };
      if (field === 'priceConditions') return { ...link, priceConditions: value, priceCheckedAt: new Date().toISOString() };
      return { ...link, [field]: value };
    });
    setFormData({ ...formData, partnerLinks });
  };

  const openPartnerSearch = (index: number, partnerKey: string) => {
    setPartnerSearch({ index, partnerKey, keyword: formData.partnerLinks[index]?.partner || '', results: [], loading: false, error: '' });
  };

  const closePartnerSearch = () => setPartnerSearch(null);

  const runPartnerSearch = async () => {
    if (!partnerSearch || !partnerSearch.keyword.trim()) return;
    setPartnerSearch({ ...partnerSearch, loading: true, error: '' });
    try {
      const results = await api.searchPartnerProducts(partnerSearch.partnerKey, partnerSearch.keyword.trim());
      setPartnerSearch((prev) => (prev ? { ...prev, results, loading: false } : prev));
    } catch (error: any) {
      setPartnerSearch((prev) => (prev ? { ...prev, loading: false, error: error?.message || '검색에 실패했습니다' } : prev));
    }
  };

  const selectPartnerSearchResult = async (result: PartnerSearchResult) => {
    if (!partnerSearch) return;
    const { index, partnerKey } = partnerSearch;
    const partnerLabel = PARTNER_API_OPTIONS.find((option) => option.key === partnerKey)?.label || partnerKey;

    let trackedUrl = result.url;
    try {
      trackedUrl = await api.createPartnerTrackedLink(partnerKey, result.url);
    } catch (error) {
      console.error('[ProductFormPage] 추적 링크 생성 실패, 원본 URL 사용:', error);
    }

    const partnerLinks = formData.partnerLinks.map((link, i) =>
      i === index
        ? {
            partner: partnerLabel,
            url: trackedUrl,
            source: 'api' as const,
            externalId: result.externalId,
            sellerProductName: result.name,
            // 판매처 검색으로 찾은 가격 = 지금 확인한 가격 묶음 (원화, 판매처 표시 가격)
            ...(result.price !== undefined && result.price !== null && result.price > 0
              ? { price: result.price, priceCurrency: 'KRW', priceConditions: '판매처 표시 가격', priceCheckedAt: new Date().toISOString(), priceDisplay: result.priceDisplay }
              : { price: null }),
            updatedAt: new Date().toISOString(),
          }
        : link,
    );

    // 아직 이미지를 하나도 안 넣었으면 검색 결과의 썸네일을 기본값으로 채워줌 (직접 입력한 이미지는 덮어쓰지 않음)
    const hasImage = formData.images.some((img) => img.trim() !== '');
    const images = !hasImage && result.thumbnail ? [result.thumbnail] : formData.images;

    setFormData({ ...formData, partnerLinks, images });
    closePartnerSearch();
  };

  const disconnectPartnerApi = (index: number) => {
    const partnerLinks = formData.partnerLinks.map((link, i) => {
      if (i !== index) return link;
      // 연동 해제 = 외부 번호·가격을 지운다고 서버에 명시 (칸을 빼면 서버는 같은 판매처의 예전 값을 그대로 둠)
      const { source, externalId, price, priceDisplay, priceCurrency, priceConditions, priceCheckedAt, updatedAt, ...rest } = link;
      return { ...rest, source: 'manual' as const, externalId: '', price: null };
    });
    setFormData({ ...formData, partnerLinks });
  };

  const toggleCategory = (category: string) => {
    clearError('categories');
    if (formData.categories.includes(category)) {
      setFormData({ ...formData, categories: formData.categories.filter(c => c !== category) });
    } else {
      setFormData({ ...formData, categories: [...formData.categories, category] });
    }
  };

  const toggleLocation = (location: string) => {
    clearError('locations');
    if (formData.locations.includes(location)) {
      setFormData({ ...formData, locations: formData.locations.filter(l => l !== location) });
    } else {
      setFormData({ ...formData, locations: [...formData.locations, location] });
    }
  };

  const toggleMainCategory = (mainId: string) => {
    const newExpanded = new Set(expandedMainCategories);
    if (newExpanded.has(mainId)) {
      newExpanded.delete(mainId);
    } else {
      newExpanded.add(mainId);
    }
    setExpandedMainCategories(newExpanded);
  };

  const toggleCountry = (countryId: string) => {
    const newExpanded = new Set(expandedCountries);
    if (newExpanded.has(countryId)) {
      newExpanded.delete(countryId);
    } else {
      newExpanded.add(countryId);
    }
    setExpandedCountries(newExpanded);
  };

  // 검색 필터링된 카테고리
  const filteredMainCategories = useMemo(() => {
    if (!categorySearch.trim()) return mainCategories;
    
    const searchLower = categorySearch.toLowerCase();
    return mainCategories.filter(main => {
      const mainMatch = main.name.toLowerCase().includes(searchLower);
      const subs = getSubCategoriesByMain(main.id);
      const subMatch = subs.some(sub => sub.name.toLowerCase().includes(searchLower));
      return mainMatch || subMatch;
    });
  }, [mainCategories, categorySearch, getSubCategoriesByMain]);

  // 검색 필터링된 국가
  const filteredCountries = useMemo(() => {
    if (!locationSearch.trim()) return countries;
    
    const searchLower = locationSearch.toLowerCase();
    return countries.filter(country => {
      const countryMatch = country.name.toLowerCase().includes(searchLower);
      const regs = getRegionsByCountry(country.id);
      const regionMatch = regs.some(region => region.name.toLowerCase().includes(searchLower));
      return countryMatch || regionMatch;
    });
  }, [countries, locationSearch, getRegionsByCountry]);

  const statusMeta = STATUS_META[formData.publishStatus];
  const errorCount = Object.keys(errors).filter((k) => k !== 'submit').length;

  const saveBox = (
    <div className="space-y-2">
      {errors.submit && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{errors.submit}</p>}
      {!errors.submit && errorCount > 0 && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">빨간 글씨로 표시된 칸 {errorCount}곳을 확인해 주세요.</p>
      )}
      {isDirty && errorCount === 0 && !errors.submit && <p className="text-xs text-amber-600">● 저장하지 않은 변경 내용이 있어요</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" className="flex-1" loading={saving}>
          {isEdit ? '저장' : '등록'}
        </Button>
        <Button onClick={handleCancel}>취소</Button>
      </div>
      <p className="hidden text-center text-[11px] text-gray-400 xl:block">Ctrl/⌘ + S 로도 저장할 수 있어요</p>
    </div>
  );

  return (
    <div>
      <PageHeader
        back={
          <Link to={productListPath()} className="text-sm text-gray-500 hover:text-gray-800">
            ← 상품 목록
          </Link>
        }
        title={
          <span className="flex flex-wrap items-center gap-2">
            {isEdit ? formData.name || '상품 수정' : '상품 등록'}
            {isEdit && <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>}
          </span>
        }
        description={
          isEdit
            ? [`#${id}`, product?.views !== undefined ? `조회수 ${product.views.toLocaleString()}` : '', product?.updatedAt ? `${formatRelative(product.updatedAt)} 수정` : ''].filter(Boolean).join(' · ')
            : '새 상품은 초안으로 시작해요. 내용을 채우고 검수한 뒤 공개로 바꿔 주세요.'
        }
        actions={
          isEdit && formData.publishStatus === 'published' ? (
            <a href={`${SITE_URL}/product/${id}`} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'sm')}>
              손님 화면에서 보기 ↗
            </a>
          ) : undefined
        }
      />

      <form ref={formRef} onSubmit={handleSubmit} noValidate className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          {/* 기본 정보 */}
          <Card id="section-basic" title="기본 정보">
            <div className="space-y-5">
              <Field id="field-name" label="상품명" htmlFor="product-name" required error={errors.name}>
                <input
                  id="product-name"
                  type="text"
                  value={formData.name}
                  onChange={(e) => { setFormData({ ...formData, name: e.target.value }); clearError('name'); }}
                  className={inputClass(!!errors.name)}
                  aria-invalid={!!errors.name}
                  placeholder="예: 오사카 유니버설 스튜디오 재팬 입장권"
                />
              </Field>
              <Field id="field-description" label="설명" htmlFor="product-description" required error={errors.description} hint={`${formData.description.length.toLocaleString()}자`}>
                <textarea
                  id="product-description"
                  value={formData.description}
                  onChange={(e) => { setFormData({ ...formData, description: e.target.value }); clearError('description'); }}
                  rows={5}
                  className={inputClass(!!errors.description)}
                  aria-invalid={!!errors.description}
                />
              </Field>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <Field id="field-price" label="대표 가격 (원)" htmlFor="product-price" error={errors.price} hint="모르면 비워 두세요">
                  <input
                    id="product-price"
                    type="number"
                    min="0"
                    step="1"
                    value={formData.price}
                    data-error-key="price"
                    data-error-label="대표 가격"
                    onChange={(e) => { setFormData({ ...formData, price: e.target.value }); clearError('price'); }}
                    className={inputClass(!!errors.price)}
                    aria-invalid={!!errors.price}
                    placeholder="예: 55000"
                  />
                </Field>
                <Field id="field-rating" label="평점 (선택)" htmlFor="product-rating" error={errors.rating}>
                  <input
                    id="product-rating"
                    type="number"
                    min="0"
                    max="5"
                    step="0.1"
                    value={formData.rating}
                    data-error-key="rating"
                    data-error-label="평점"
                    onChange={(e) => { setFormData({ ...formData, rating: e.target.value }); clearError('rating'); }}
                    className={inputClass(!!errors.rating)}
                    aria-invalid={!!errors.rating}
                    placeholder="예: 4.8"
                  />
                </Field>
                <Field id="field-reviewCount" label="리뷰 수 (선택)" htmlFor="product-reviewCount" error={errors.reviewCount} hint="평점은 리뷰 수도 있어야 화면에 표시돼요">
                  <input
                    id="product-reviewCount"
                    type="number"
                    min="0"
                    step="1"
                    value={formData.reviewCount}
                    data-error-key="reviewCount"
                    data-error-label="리뷰 수"
                    onChange={(e) => { setFormData({ ...formData, reviewCount: e.target.value }); clearError('reviewCount'); }}
                    className={inputClass(!!errors.reviewCount)}
                    aria-invalid={!!errors.reviewCount}
                    placeholder="예: 186"
                  />
                </Field>
              </div>
            </div>
          </Card>

          {/* 사진 */}
          <Card id="section-images" title="사진" description="첫 번째 사진이 대표 사진이에요. 화살표로 순서를 바꿀 수 있어요.">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
              {realImages.map((src, index) => (
                <div key={`${index}-${src.slice(0, 40)}`} className="group relative overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
                  <img src={src} alt={`사진 ${index + 1}`} className="aspect-[4/3] w-full object-cover" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
                  <div className="absolute left-1.5 top-1.5 flex gap-1">
                    {index === 0 && <Badge tone="blue">대표</Badge>}
                    {!isRealImage(src) && <Badge tone="red" title="placeholder·잘못된 주소는 공개에 쓸 수 없어요">사용 불가</Badge>}
                  </div>
                  <div className="flex items-center justify-between gap-1 border-t border-gray-200 bg-white px-1.5 py-1">
                    <div className="flex gap-0.5">
                      <button type="button" onClick={() => moveImage(index, -1)} disabled={index === 0} className="h-6 w-6 rounded text-gray-500 hover:bg-gray-100 disabled:opacity-30" aria-label={`사진 ${index + 1} 앞으로`}>‹</button>
                      <button type="button" onClick={() => moveImage(index, 1)} disabled={index === realImages.length - 1} className="h-6 w-6 rounded text-gray-500 hover:bg-gray-100 disabled:opacity-30" aria-label={`사진 ${index + 1} 뒤로`}>›</button>
                    </div>
                    {!src.startsWith('data:') && (
                      <a href={src} target="_blank" rel="noreferrer" className="truncate text-[10px] text-gray-400 hover:text-gray-600" title={src}>원본↗</a>
                    )}
                    <button type="button" onClick={() => removeImage(index)} className="h-6 rounded px-1.5 text-xs text-red-600 hover:bg-red-50" aria-label={`사진 ${index + 1} 삭제`}>삭제</button>
                  </div>
                </div>
              ))}
              <label className="flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-gray-300 bg-white text-gray-500 transition-colors hover:border-blue-400 hover:text-blue-600">
                <span className="text-2xl leading-none">+</span>
                <span className="text-xs">사진 파일 추가</span>
                <span className="text-[10px] text-gray-400">여러 장 한 번에 · 5MB 이하</span>
                <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { addImageFiles(e.target.files); e.target.value = ''; }} />
              </label>
            </div>
            <div className="mt-4 flex gap-2">
              <input
                type="url"
                value={imageUrlInput}
                onChange={(e) => setImageUrlInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && (e.preventDefault(), addImageUrl())}
                className={inputClass(false, 'flex-1')}
                placeholder="또는 이미지 주소(https://…)를 붙여 넣고 Enter"
                aria-label="이미지 주소"
              />
              <Button onClick={addImageUrl} disabled={!imageUrlInput.trim()}>주소 추가</Button>
            </div>
          </Card>

          {/* 카테고리 · 지역 */}
          <Card id="section-taxonomy" title="카테고리 · 지역" description="대분류·국가 옆 화살표로 펼쳐서 소분류·지역을 고를 수 있어요.">
            <div className="grid grid-cols-1 gap-6 2xl:grid-cols-2">
              <TreePicker
                id="field-categories"
                label="카테고리"
                searchId="category-search"
                search={categorySearch}
                onSearch={setCategorySearch}
                groups={filteredMainCategories.map((main) => ({ id: main.id, name: main.name, children: getSubCategoriesByMain(main.id) }))}
                expanded={expandedMainCategories}
                onToggleExpand={toggleMainCategory}
                selected={formData.categories}
                onToggle={toggleCategory}
                childUnit="소분류"
                emptyText="등록된 카테고리가 없습니다."
                error={errors.categories}
                tone="blue"
              />
              <TreePicker
                id="field-locations"
                label="지역"
                searchId="location-search"
                search={locationSearch}
                onSearch={setLocationSearch}
                groups={filteredCountries.map((country) => ({ id: country.id, name: country.name, children: getRegionsByCountry(country.id) }))}
                expanded={expandedCountries}
                onToggleExpand={toggleCountry}
                selected={formData.locations}
                onToggle={toggleLocation}
                childUnit="지역"
                emptyText="등록된 지역이 없습니다."
                error={errors.locations}
                tone="green"
              />
            </div>
          </Card>

          {/* 판매처 링크 */}
          <Card title={<span>판매처 링크 <span className="text-red-500">*</span></span>} description="손님이 예약하러 가는 주소예요. 2곳 이상이면 가격 비교가 돼요.">
        <div id="field-partnerLinks" className="scroll-mt-20 space-y-3">
          <datalist id="known-partner-names">
            {KNOWN_PARTNER_NAMES.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <div className="space-y-3">
            {formData.partnerLinks.map((link, index) => (
              <div key={index} id={`field-partnerUrl-${index}`} className="scroll-mt-20 border border-gray-200 rounded-lg p-3 space-y-2 bg-gray-50/40">
                {link.source === 'api' ? (
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-gray-900">{link.partner}</span>
                        <span className="text-[10px] bg-cyan-100 text-cyan-700 px-1.5 py-0.5 rounded-sm font-bold">API 연동됨</span>
                      </div>
                      <div className="text-xs text-gray-500 mt-0.5">
                        {link.priceDisplay || (link.price != null ? `${link.price.toLocaleString()}원` : '가격 정보 없음')}
                      </div>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => disconnectPartnerApi(index)}
                        className="px-3 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 text-xs"
                      >
                        연동 해제
                      </button>
                      <button
                        type="button"
                        onClick={() => removePartnerLink(index)}
                        className="px-3 py-2 bg-red-100 text-red-700 rounded-lg hover:bg-red-200 text-xs"
                      >
                        삭제
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        list="known-partner-names"
                        value={link.partner}
                        onChange={(e) => updatePartnerLink(index, 'partner', e.target.value)}
                        className="w-40 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-xs"
                        placeholder="판매처 이름"
                        aria-label={`판매처 ${index + 1} 이름`}
                      />
                      <input
                        type="url"
                        value={link.url}
                        onChange={(e) => { updatePartnerLink(index, 'url', e.target.value); clearError(`partnerUrl-${index}`); clearError('partnerLinks'); }}
                        className={`flex-1 px-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${errors[`partnerUrl-${index}`] ? 'border-red-500' : 'border-gray-300'}`}
                        placeholder="예약 주소 (https://…)"
                        aria-label={`판매처 ${index + 1} 예약 주소`}
                        aria-invalid={!!errors[`partnerUrl-${index}`]}
                      />
                      <button
                        type="button"
                        onClick={() => removePartnerLink(index)}
                        className="px-3 py-2 bg-red-100 text-red-700 rounded-lg hover:bg-red-200 text-xs shrink-0"
                      >
                        삭제
                      </button>
                    </div>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={link.price != null ? String(link.price) : ''}
                      data-error-key={`partnerPrice-${index}`}
                      onChange={(e) => { updatePartnerLink(index, 'price', e.target.value); clearError(`partnerPrice-${index}`); }}
                      className={`w-48 px-3 py-2 border rounded-lg ${errors[`partnerPrice-${index}`] ? 'border-red-500' : 'border-gray-300'} focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-xs`}
                      aria-invalid={!!errors[`partnerPrice-${index}`]}
                      placeholder="가격(선택) - 모르면 비워 두기"
                      aria-label={`판매처 ${index + 1} 가격`}
                    />
                    {errors[`partnerPrice-${index}`] && <p className="text-xs text-red-600">{errors[`partnerPrice-${index}`]}</p>}
                    {errors[`partnerUrl-${index}`] && <p className="text-xs text-red-600">{errors[`partnerUrl-${index}`]}</p>}
                    {(link.price ?? 0) > 0 && (
                      <div className="flex gap-2 flex-wrap items-center">
                        <select aria-label="통화" value={link.priceCurrency || 'KRW'} onChange={(e) => updatePartnerLink(index, 'priceCurrency', e.target.value)} className="px-2 py-1 border border-gray-300 rounded-md text-xs bg-white">
                          {['KRW', 'JPY', 'USD', 'TWD', 'THB', 'VND', 'EUR', 'CNY'].map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                        <input aria-label="가격 조건" value={link.priceConditions || ''} onChange={(e) => updatePartnerLink(index, 'priceConditions', e.target.value)} placeholder="가격 조건 (예: 성인 1인, 2인 이상)" className="flex-1 min-w-[180px] px-2 py-1 border border-gray-300 rounded-md text-xs" />
                        <span className="text-[11px] text-gray-500">{link.priceCheckedAt ? `${new Date(link.priceCheckedAt).toLocaleString('ko-KR')} 가격 확인` : '가격 확인 시각 모름'}</span>
                      </div>
                    )}
                    <div className="flex gap-2 flex-wrap">
                      {PARTNER_API_OPTIONS.map((option) => (
                        <button
                          key={option.key}
                          type="button"
                          onClick={() => openPartnerSearch(index, option.key)}
                          className="px-3 py-1.5 bg-cyan-50 text-cyan-700 rounded-lg hover:bg-cyan-100 text-xs font-medium"
                        >
                          {option.label} API로 검색해서 연결
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {partnerSearch?.index === index && (
                  <div className="mt-2 border border-cyan-200 bg-cyan-50/50 rounded-lg p-3 space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={partnerSearch.keyword}
                        onChange={(e) => setPartnerSearch({ ...partnerSearch, keyword: e.target.value })}
                        onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && (e.preventDefault(), runPartnerSearch())}
                        className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-xs"
                        placeholder="검색 키워드 (예: 오사카 유니버설 스튜디오)"
                      />
                      <button
                        type="button"
                        onClick={runPartnerSearch}
                        disabled={partnerSearch.loading}
                        className="px-3 py-2 bg-cyan-600 text-white rounded-lg hover:bg-cyan-700 text-xs disabled:opacity-50"
                      >
                        {partnerSearch.loading ? '검색 중...' : '검색'}
                      </button>
                      <button
                        type="button"
                        onClick={closePartnerSearch}
                        className="px-3 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 text-xs"
                      >
                        닫기
                      </button>
                    </div>
                    {partnerSearch.error && <p className="text-xs text-red-600">{partnerSearch.error}</p>}
                    {partnerSearch.results.length > 0 && (
                      <div className="space-y-1.5 max-h-64 overflow-y-auto">
                        {partnerSearch.results.map((result) => (
                          <button
                            key={result.externalId}
                            type="button"
                            onClick={() => selectPartnerSearchResult(result)}
                            className="w-full flex items-center justify-between gap-2 p-2 bg-white border border-gray-200 rounded-lg hover:border-cyan-300 text-left"
                          >
                            <span className="text-xs text-gray-800 truncate">{result.name}</span>
                            <span className="text-xs font-semibold text-gray-900 shrink-0">
                              {result.priceDisplay || (result.price !== undefined ? `${result.price.toLocaleString()}원` : '-')}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {link.url.trim() !== '' && (
                  <div className="border-t border-gray-100 pt-2 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold text-gray-700">예약 가능 여부</span>
                      <select
                        aria-label="판매처 예약 가능 여부"
                        value={link.availability?.status || ''}
                        onChange={(e) => {
                          const status = e.target.value as PartnerAvailability['status'] | '';
                          if (!status) return updateAvailability(index, null);
                          updateAvailability(index, status === 'unavailable'
                            ? { status, reason: link.availability?.reason && UNAVAILABLE_REASONS[link.availability.reason] ? link.availability.reason : 'temporary_soldout', scope: link.availability?.scope || { whole: false, dates: [], options: [] } }
                            : status === 'unknown' ? { status, reason: 'not_checked' } : { status, reason: undefined }); // 범위·근거는 남겨 둠
                        }}
                        className="px-2 py-1 border border-gray-300 rounded-md text-xs bg-white"
                      >
                        {Object.entries(AVAILABILITY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                      {link.availability?.status === 'unavailable' && (
                        <select aria-label="예약 불가 이유" value={link.availability.reason || 'temporary_soldout'} onChange={(e) => updateAvailability(index, { reason: e.target.value })} className="px-2 py-1 border border-gray-300 rounded-md text-xs bg-white">
                          {Object.entries(UNAVAILABLE_REASONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      )}
                      {link.availability?.status === 'unknown' && (
                        <select aria-label="확인 못 한 이유" value={link.availability.reason || 'not_checked'} onChange={(e) => updateAvailability(index, { reason: e.target.value })} className="px-2 py-1 border border-gray-300 rounded-md text-xs bg-white">
                          {Object.entries(UNKNOWN_REASONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      )}
                      {link.availability?.checkedAt && (
                        <span className="text-[11px] text-gray-500">{new Date(link.availability.checkedAt).toLocaleString('ko-KR')} 확인 · {link.availability.source}</span>
                      )}
                      {link.availability && (
                        <button type="button" onClick={() => updateAvailability(index, { checkedAt: 'now' })} className="px-2 py-1 border border-gray-300 rounded-md text-[11px] bg-white hover:bg-gray-50">
                          지금 다시 확인함
                        </button>
                      )}
                    </div>
                    {(link.availability?.status === 'unavailable' || link.availability?.status === 'available' || link.availability?.status === 'unknown') && (
                      <div className="space-y-1.5 pl-1">
                        <label className="flex items-center gap-1.5 text-[11px] text-gray-700">
                          <input type="checkbox" checked={Boolean(link.availability.scope?.whole)} onChange={(e) => updateAvailability(index, { scope: { ...link.availability!.scope, whole: e.target.checked } })} />
                          {link.availability.status === 'unavailable'
                            ? '상품 전체가 예약 불가 (특정 날짜·옵션만 품절이면 체크하지 말고 아래에 적어 주세요)'
                            : link.availability.status === 'available'
                              ? '상품 전체 기준으로 예약 가능을 확인 (특정 날짜·옵션만 확인했으면 체크하지 말고 아래에 적어 주세요)'
                              : '상품 전체를 확인하려 했음 (특정 날짜·옵션만 확인하려 했으면 아래에 적어 주세요)'}
                        </label>
                        {!link.availability.scope?.whole && (
                          <div className="flex flex-wrap gap-2">
                            <input aria-label="날짜 범위" placeholder={link.availability.status === 'unavailable' ? '품절 날짜 (쉼표로: 2026-12-24, 2026-12-25)' : '확인한 날짜 (쉼표로)'} defaultValue={(link.availability.scope?.dates || []).join(', ')} onBlur={(e) => updateAvailability(index, { scope: { ...link.availability!.scope, dates: splitList(e.target.value) } })} className="flex-1 min-w-[200px] px-2 py-1 border border-gray-300 rounded-md text-xs" />
                            <input aria-label="옵션·인원 범위" placeholder={link.availability.status === 'unavailable' ? '품절 옵션·인원 (쉼표로: 성인, 4/7)' : '확인한 옵션·인원 (쉼표로)'} defaultValue={(link.availability.scope?.options || []).join(', ')} onBlur={(e) => updateAvailability(index, { scope: { ...link.availability!.scope, options: splitList(e.target.value) } })} className="flex-1 min-w-[160px] px-2 py-1 border border-gray-300 rounded-md text-xs" />
                          </div>
                        )}
                        {link.availability.reason === 'sales_ended' && (
                          <input aria-label="판매 종료 근거" placeholder="판매 종료 근거 (판매처 공지·안내 문구) — 없으면 '판매 중지'로" defaultValue={link.availability.evidence || ''} onBlur={(e) => updateAvailability(index, { evidence: e.target.value.trim() })} className="w-full px-2 py-1 border border-gray-300 rounded-md text-xs" />
                        )}
                      </div>
                    )}
                  </div>
                )}
                {link.sellerProductName && (
                  <p className="text-xs text-gray-600 border-t border-gray-100 pt-2">
                    <span className="text-gray-400">판매처 상품명 · </span>{link.sellerProductName}
                  </p>
                )}
              </div>
            ))}
          </div>
          <Button size="sm" onClick={addPartnerLink}>
            + 판매처 추가
          </Button>
          {errors.partnerLinks && <p className="text-xs text-red-600" role="alert">{errors.partnerLinks}</p>}
        </div>

          </Card>

          {/* 태그 */}
          <Card title="태그" description="검색에 쓰여요. 입력 후 Enter">
            <div className="flex gap-2">
              <input
                id="product-tag"
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && (e.preventDefault(), addTag())}
                className={inputClass(false, 'flex-1')}
                placeholder="예: 테마파크"
                aria-label="태그"
              />
              <Button onClick={addTag} disabled={!tagInput.trim()}>추가</Button>
            </div>
            {formData.tags.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {formData.tags.map((tag) => (
                  <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-3 py-1 text-xs text-gray-700">
                    {tag}
                    <button type="button" onClick={() => removeTag(tag)} className="text-gray-400 hover:text-gray-700" aria-label={`${tag} 태그 빼기`}>×</button>
                  </span>
                ))}
              </div>
            )}
          </Card>

          {/* 좁은 화면: 저장 버튼을 아래에 고정 */}
          <div className="sticky bottom-0 z-10 -mx-4 border-t border-gray-200 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 xl:hidden">{saveBox}</div>
        </div>

        {/* 오른쪽: 공개 상태 · 공개 준비 · 저장 */}
        <aside className="order-first space-y-4 xl:order-none xl:sticky xl:top-20 xl:self-start">
          <Card title="공개 상태" bodyClassName="space-y-3 px-5 py-4">
            {formData.publishStatus === 'needs_classification' && (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-800">
                분류 필요: 예전 '비활성' 상품을 옮길 때 초안인지 숨김인지 근거가 없었어요. 손님에게는 보이지 않아요. 아래에서 골라 주세요.
              </p>
            )}
            <fieldset className="space-y-2">
              <legend className="sr-only">공개 상태</legend>
              {PUBLISH_OPTIONS.map((option) => {
                const checked = formData.publishStatus === option.value;
                return (
                  <label key={option.value} className={cx('flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 transition-colors', checked ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-gray-300')}>
                    <input
                      type="radio"
                      name="publishStatus"
                      value={option.value}
                      checked={checked}
                      onChange={() => setFormData({ ...formData, publishStatus: option.value })}
                      className="mt-0.5"
                    />
                    <span className="text-xs text-gray-600">
                      <b className="block text-sm text-gray-900">{option.label}</b>
                      {option.help}
                    </span>
                  </label>
                );
              })}
            </fieldset>
            {formData.publishStatus === 'published' && missingRequired.length > 0 && (
              <p className="rounded-md bg-red-50 px-2.5 py-2 text-xs text-red-700">공개하려면 {missingRequired.map((i) => i.label).join(', ')}이(가) 필요해요. 이대로 저장하면 서버가 거절해요.</p>
            )}
            <label className="flex cursor-pointer items-center gap-2 border-t border-gray-100 pt-3 text-sm text-gray-800">
              <input
                type="checkbox"
                checked={formData.isRecommended}
                onChange={(e) => setFormData({ ...formData, isRecommended: e.target.checked })}
                className="h-4 w-4 rounded border-gray-300"
              />
              추천 상품으로 표시
            </label>
          </Card>

          <Card title="공개 준비" description={missingRequired.length === 0 ? '공개에 필요한 항목이 다 있어요' : `필수 항목 ${missingRequired.length}개가 비어 있어요`} bodyClassName="px-3 py-3">
            <ul className="space-y-0.5">
              {readiness.map((item) => (
                <li key={item.key}>
                  <button type="button" onClick={() => scrollTo(READINESS_TARGET[item.key])} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-gray-50">
                    <span className={cx('flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-[11px] font-bold', item.ok ? 'bg-green-100 text-green-700' : item.required ? 'bg-red-100 text-red-600' : 'bg-gray-100 text-gray-500')}>
                      {item.ok ? '✓' : item.required ? '!' : '–'}
                    </span>
                    <span className={cx('flex-1', item.ok ? 'text-gray-500' : 'text-gray-900')}>{item.label}</span>
                    <span className="text-[11px] text-gray-400">{item.required ? '공개 필수' : '저장 필수'}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>

          <div className="hidden rounded-xl border border-gray-200 bg-white p-4 shadow-sm xl:block">{saveBox}</div>
        </aside>
      </form>
    </div>
  );
}

interface TreeGroup {
  id: string;
  name: string;
  children: Array<{ id: string; name: string }>;
}

// 카테고리(대분류 → 소분류)·지역(국가 → 지역) 고르기. 검색어가 있으면 맞는 항목을 펼쳐서 보여 준다.
const TreePicker: React.FC<{
  id: string;
  label: string;
  searchId: string;
  search: string;
  onSearch: (v: string) => void;
  groups: TreeGroup[];
  expanded: Set<string>;
  onToggleExpand: (id: string) => void;
  selected: string[];
  onToggle: (name: string) => void;
  childUnit: string;
  emptyText: string;
  error?: string;
  tone: 'blue' | 'green';
}> = ({ id, label, searchId, search, onSearch, groups, expanded, onToggleExpand, selected, onToggle, childUnit, emptyText, error, tone }) => {
  const keyword = search.trim().toLowerCase();
  return (
    <div id={id} className="scroll-mt-20">
      <label htmlFor={searchId} className="mb-1.5 block text-sm font-medium text-gray-800">
        {label}
        <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>
        <span className="ml-2 text-xs font-normal text-gray-500">{selected.length}개 선택</span>
      </label>
      <input id={searchId} type="search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder={`${label} 검색…`} className={inputClass(false, 'mb-2')} />
      <div className={cx('max-h-80 overflow-y-auto rounded-lg border p-2', error ? 'border-red-400' : 'border-gray-200')}>
        {groups.length > 0 ? (
          <ul className="space-y-0.5">
            {groups.map((group) => {
              const children = group.children.filter((c) => !keyword || c.name.toLowerCase().includes(keyword) || group.name.toLowerCase().includes(keyword));
              const open = expanded.has(group.id) || (!!keyword && children.length > 0);
              const selectedChildren = group.children.filter((c) => selected.includes(c.name)).length;
              return (
                <li key={group.id}>
                  <div className="flex items-center gap-1 rounded-md hover:bg-gray-50">
                    <button type="button" onClick={() => onToggleExpand(group.id)} className="flex h-7 w-7 items-center justify-center rounded" aria-label={`${group.name} ${open ? '접기' : '펼치기'}`} aria-expanded={open} disabled={group.children.length === 0}>
                      <Chevron open={open} className={group.children.length === 0 ? 'opacity-0' : ''} />
                    </button>
                    <label className="flex flex-1 cursor-pointer items-center gap-2 py-1 pr-2">
                      <input type="checkbox" checked={selected.includes(group.name)} onChange={() => onToggle(group.name)} className="h-4 w-4 rounded border-gray-300" />
                      <span className="text-sm font-medium text-gray-900">{group.name}</span>
                      {group.children.length > 0 && (
                        <span className="text-xs text-gray-400">
                          {selectedChildren > 0 ? `${selectedChildren}/` : ''}
                          {group.children.length}개 {childUnit}
                        </span>
                      )}
                    </label>
                  </div>
                  {open && children.length > 0 && (
                    <ul className="mb-1 ml-8 grid grid-cols-1 gap-x-2 sm:grid-cols-2">
                      {children.map((child) => (
                        <li key={child.id}>
                          <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-gray-50">
                            <input type="checkbox" checked={selected.includes(child.name)} onChange={() => onToggle(child.name)} className="h-4 w-4 rounded border-gray-300" />
                            <span className="text-xs text-gray-700">{child.name}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-2 py-3 text-xs text-gray-500">{keyword ? '검색 결과가 없어요.' : emptyText}</p>
        )}
      </div>
      {selected.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {selected.map((name) => (
            <span key={name} className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs', tone === 'blue' ? 'bg-blue-50 text-blue-700' : 'bg-green-50 text-green-700')}>
              {name}
              <button type="button" onClick={() => onToggle(name)} className="opacity-60 hover:opacity-100" aria-label={`${name} 빼기`}>×</button>
            </span>
          ))}
        </div>
      )}
      {error && <p className="mt-1.5 text-xs text-red-600" role="alert">{error}</p>}
    </div>
  );
};
