import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Product, PublishStatus } from '@tourstream/shared';
import { useProducts } from '../context/ProductContext';
import { useCategories } from '../context/CategoryContext';
import { useLocations } from '../context/LocationContext';
import { migrateProductsFromLocalStorage } from '../utils/migrateFromLocalStorage';
import { storage } from '../utils/storage';
import { api } from '../utils/api';
import { Badge, Button, ButtonLink, EmptyState, PageHeader, Spinner, cx, inputClass, selectClass } from '../components/ui';
import { errorMessage, useConfirm, useToast } from '../components/feedback';
import {
  BOOKING_LABEL,
  BOOKINGS,
  FLAG_LABEL,
  FLAGS,
  Flag,
  PAGE_SIZES,
  ProductQuery,
  SORT_LABEL,
  SORTS,
  Tab,
  applyRefinements,
  applyTab,
  buildTaxonomy,
  countTabs,
  effectiveSort,
  hasRefinements,
  parseQuery,
  partnerCountOf,
  sortProducts,
  toSearch,
} from '../utils/productFilters';
import {
  STATUS_META,
  SITE_URL,
  canPublish,
  firstImage,
  formatRelative,
  linkedPartners,
  publishReadiness,
  publishStatusOf,
  rememberProductListSearch,
} from '../utils/productStatus';

const AUTO_REFRESH_MS = 60000;
const FOCUS_REFRESH_MIN_GAP_MS = 5000;

const TAB_LABEL: Record<Tab, string> = {
  all: '전체',
  published: '공개',
  draft: '초안',
  hidden: '숨김',
  needs_classification: '분류 필요',
};
const TAB_HELP: Partial<Record<Tab, string>> = {
  draft: '작성·검수 중인 상품이에요. 관리자만 볼 수 있어요. 공개에 필요한 항목이 다 채워지면 바로 공개할 수 있어요.',
  hidden: '정보 오류 등으로 공개를 멈춘 상품이에요. 판매처가 다시 팔아도 자동으로 공개되지 않아요.',
  needs_classification: "예전 '비활성' 상품을 옮길 때 초안인지 숨김인지 근거가 없었던 상품이에요. 하나씩 정해 주세요.",
};

const STATUS_ACTION_LABEL: Record<Exclude<PublishStatus, 'needs_classification'>, string> = {
  published: '공개했어요',
  draft: '초안으로 바꿨어요',
  hidden: '숨겼어요',
};

interface BusyState {
  label: string;
  done: number;
  total: number;
}

export default function ProductListPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const confirm = useConfirm();
  const { products, refreshProducts } = useProducts();
  const { mainCategories, getSubCategoriesByMain } = useCategories();
  const { countries, getRegionsByCountry } = useLocations();

  const [searchParams, setSearchParams] = useSearchParams();
  const query = useMemo(() => parseQuery(searchParams), [searchParams]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isMigrating, setIsMigrating] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<BusyState | null>(null);
  const [searchInput, setSearchInput] = useState(query.q);

  // 지금 조건을 기억해 두었다가, 수정 화면에서 돌아올 때 같은 조건으로
  useEffect(() => {
    rememberProductListSearch(location.search);
  }, [location.search]);

  const updateQuery = useCallback(
    (patch: Partial<ProductQuery>, { keepPage = false } = {}) => {
      const next = { ...parseQuery(searchParams), ...patch };
      if (!keepPage) next.page = 1;
      setSearchParams(toSearch(next), { replace: true });
    },
    [searchParams, setSearchParams],
  );

  // 검색어는 입력이 멈추면 주소에 반영 (글자마다 목록을 다시 그리지 않게)
  useEffect(() => {
    if (searchInput === query.q) return;
    const t = window.setTimeout(() => updateQuery({ q: searchInput.trim() }), 250);
    return () => window.clearTimeout(t);
  }, [searchInput, query.q, updateQuery]);
  // 뒤로가기 등으로 주소가 바뀌면 입력칸도 맞춤
  useEffect(() => {
    setSearchInput(query.q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.q]);

  // 탭이 바뀌면 선택 해제 (보이지 않는 상품이 선택된 채 남지 않게)
  useEffect(() => {
    setSelected(new Set());
  }, [query.tab]);

  const taxonomy = useMemo(
    () => ({
      categories: buildTaxonomy(mainCategories.map((m) => ({ name: m.name, children: getSubCategoriesByMain(m.id).map((s) => s.name) }))),
      locations: buildTaxonomy(countries.map((c) => ({ name: c.name, children: getRegionsByCountry(c.id).map((r) => r.name) }))),
    }),
    [mainCategories, getSubCategoriesByMain, countries, getRegionsByCountry],
  );

  // 분류 목록에 없는 값(예전 이름 등)도 고를 수 있게
  const orphanCategories = useMemo(
    () => Array.from(new Set(products.flatMap((p) => p.categories || []))).filter((c) => !taxonomy.categories.has(c)).sort(),
    [products, taxonomy],
  );
  const orphanLocations = useMemo(
    () => Array.from(new Set(products.flatMap((p) => p.locations || []))).filter((l) => !taxonomy.locations.has(l)).sort(),
    [products, taxonomy],
  );
  const partnerOptions = useMemo(() => {
    const count = new Map<string, number>();
    for (const p of products) for (const l of linkedPartners(p)) if (l.partner.trim()) count.set(l.partner.trim(), (count.get(l.partner.trim()) || 0) + 1);
    return Array.from(count.entries()).sort((a, b) => b[1] - a[1]);
  }, [products]);

  const refined = useMemo(() => applyRefinements(products, query, taxonomy), [products, query, taxonomy]);
  const tabCounts = useMemo(() => countTabs(refined), [refined]);
  const filtered = useMemo(() => sortProducts(applyTab(refined, query.tab), effectiveSort(query)), [refined, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / query.size));
  const currentPage = Math.min(query.page, totalPages);
  const paged = filtered.slice((currentPage - 1) * query.size, currentPage * query.size);

  const selectedProducts = useMemo(() => filtered.filter((p) => selected.has(p.id)), [filtered, selected]);
  const pageAllSelected = paged.length > 0 && paged.every((p) => selected.has(p.id));
  const pageSomeSelected = paged.some((p) => selected.has(p.id));
  const headerCheckbox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (headerCheckbox.current) headerCheckbox.current.indeterminate = pageSomeSelected && !pageAllSelected;
  }, [pageSomeSelected, pageAllSelected]);

  const toggleOne = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const togglePage = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (pageAllSelected) paged.forEach((p) => next.delete(p.id));
      else paged.forEach((p) => next.add(p.id));
      return next;
    });

  // ---- 자동 새로고침 (선택·일괄 작업 중에는 멈춤) ----
  const pauseRef = useRef(false);
  pauseRef.current = isMigrating || !!busy || selected.size > 0;

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await refreshProducts();
    setIsRefreshing(false);
  };

  useEffect(() => {
    let mounted = true;
    (async () => {
      setIsRefreshing(true);
      await refreshProducts();
      if (mounted) setIsRefreshing(false);
    })();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible' && !pauseRef.current) refreshProducts();
    }, AUTO_REFRESH_MS);
    let lastFocusRefresh = Date.now();
    const onFocus = () => {
      if (pauseRef.current) return;
      const now = Date.now();
      if (now - lastFocusRefresh >= FOCUS_REFRESH_MIN_GAP_MS) {
        lastFocusRefresh = now;
        refreshProducts();
      }
    };
    window.addEventListener('focus', onFocus);
    return () => {
      mounted = false;
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshProducts]);

  // ---- 일괄·개별 작업 ----
  // 불러온 저장 번호(baseRev)를 같이 보내서, 그사이 다른 곳에서 바뀌었으면 서버가 거절(409)한다.
  const runEach = async (label: string, targets: Product[], work: (p: Product) => Promise<unknown>) => {
    const failures: string[] = [];
    setBusy({ label, done: 0, total: targets.length });
    for (let i = 0; i < targets.length; i++) {
      const p = targets[i];
      try {
        await work(p);
      } catch (error) {
        failures.push(`${p.name || '(이름 없음)'} #${p.id} — ${errorMessage(error, '알 수 없는 오류')}`);
      }
      setBusy({ label, done: i + 1, total: targets.length });
    }
    await refreshProducts();
    setBusy(null);
    setSelected(new Set());
    const succeeded = targets.length - failures.length;
    if (failures.length) {
      await confirm({
        title: `${succeeded}개 완료 · ${failures.length}개 실패`,
        message: '실패한 상품은 그대로예요. 새로고침한 뒤 다시 시도하거나 수정 화면에서 확인해 주세요.',
        details: failures,
        confirmLabel: '확인',
        cancelLabel: null,
      });
    }
    return succeeded;
  };

  const changeStatus = async (targets: Product[], status: Exclude<PublishStatus, 'needs_classification'>) => {
    let list = targets.filter((p) => publishStatusOf(p) !== status);
    if (list.length === 0) {
      toast.info(`이미 모두 '${STATUS_META[status].label}' 상태예요.`);
      return;
    }
    let skipped: Product[] = [];
    if (status === 'published') {
      skipped = list.filter((p) => !canPublish(p));
      list = list.filter((p) => canPublish(p));
    }
    const one = list.length === 1 && skipped.length === 0 ? list[0] : null;
    const titles: Record<typeof status, string> = {
      published: one ? `'${one.name}'을(를) 공개할까요?` : `${list.length}개 상품을 공개할까요?`,
      draft: one ? `'${one.name}'을(를) 초안으로 바꿀까요?` : `${list.length}개 상품을 초안으로 바꿀까요?`,
      hidden: one ? `'${one.name}'을(를) 숨길까요?` : `${list.length}개 상품을 숨길까요?`,
    };
    const messages: Record<typeof status, string> = {
      published: '손님 화면에 바로 보여요. 검색용 페이지·CDN은 메인 사이트 다시 빌드가 끝나면 반영돼요.',
      draft: '손님 화면에서 빠지고 관리자만 볼 수 있어요.',
      hidden: "삭제되지 않고 손님 화면에서만 빠져요. 판매처가 다시 팔아도 자동으로 공개되지 않아요.\n다시 보이게 하려면 공개 상태를 '공개'로 바꿔 주세요.",
    };
    if (list.length === 0) {
      await confirm({
        title: '공개할 수 있는 상품이 없어요',
        message: '아래 상품은 공개에 필요한 항목(이름·실제 사진·https 판매처 링크)이 비어 있어요.',
        details: skipped.map((p) => `${p.name || '(이름 없음)'} #${p.id} — ${publishReadiness(p).filter((i) => i.required && !i.ok).map((i) => i.label).join(', ')}`),
        cancelLabel: null,
      });
      return;
    }
    const ok = await confirm({
      title: titles[status],
      message: messages[status],
      details: skipped.length ? skipped.map((p) => `건너뜀: ${p.name || '(이름 없음)'} #${p.id} (공개 필수 항목 비어 있음)`) : undefined,
      confirmLabel: { published: '공개하기', draft: '초안으로 바꾸기', hidden: '숨기기' }[status],
      tone: status === 'hidden' ? 'danger' : 'primary',
    });
    if (!ok) return;
    const done = await runEach(STATUS_ACTION_LABEL[status], list, (p) => api.updateProduct(p.id, { publishStatus: status, baseRev: Number(p.rev) || 0 }));
    if (done > 0) toast.success(`${done}개 상품을 ${STATUS_ACTION_LABEL[status]}`, skipped.length ? `${skipped.length}개는 공개 필수 항목이 비어 있어 건너뛰었어요.` : undefined);
  };

  const setRecommended = async (targets: Product[], value: boolean) => {
    const list = targets.filter((p) => !!p.isRecommended !== value);
    if (list.length === 0) {
      toast.info(value ? '이미 모두 추천 상품이에요.' : '추천 상품이 없어요.');
      return;
    }
    const done = await runEach(value ? '추천 지정' : '추천 해제', list, (p) => api.updateProduct(p.id, { isRecommended: value, baseRev: Number(p.rev) || 0 }));
    if (done > 0) toast.success(`${done}개 상품을 추천${value ? '으로 지정했어요' : '에서 뺐어요'}`);
  };

  const deleteProducts = async (targets: Product[]) => {
    const one = targets.length === 1 ? targets[0] : null;
    const ok = await confirm({
      title: one ? `'${one.name}'을(를) 삭제할까요?` : `${targets.length}개 상품을 삭제할까요?`,
      message: "삭제하면 되돌릴 수 없어요. 손님 화면에서만 빼려면 '숨기기'를 써 주세요.",
      details: one ? undefined : targets.map((p) => `${p.name || '(이름 없음)'} #${p.id}`),
      confirmLabel: '영구 삭제',
      tone: 'danger',
    });
    if (!ok) return;
    const done = await runEach('삭제', targets, async (p) => {
      await api.deleteProduct(p.id);
      storage.saveDeletedProduct(p); // 번호 재사용 방지
    });
    if (done > 0) toast.success(`${done}개 상품을 삭제했어요`);
  };

  // ---- 예전 로컬 데이터 옮기기 (남아 있을 때만 보임) ----
  const localProducts = storage.getProducts();
  const hasLocalProducts = localProducts.length > 0 && products.length === 0;
  const handleMigrate = async () => {
    const ok = await confirm({
      title: `로컬 상품 ${localProducts.length}개를 서버로 옮길까요?`,
      message: '서버에 없는 상품만 옮겨요. 자세한 기록은 브라우저 콘솔에서 볼 수 있어요.',
      confirmLabel: '옮기기',
    });
    if (!ok) return;
    setIsMigrating(true);
    try {
      const count = await migrateProductsFromLocalStorage();
      if (count === 0) toast.info('옮길 상품이 없어요', '이미 모든 상품이 서버에 있어요.');
      else {
        toast.success(`${count}개 상품을 서버로 옮겼어요`);
        await refreshProducts();
      }
    } catch (error) {
      toast.error('옮기지 못했어요', errorMessage(error, '브라우저 콘솔을 확인해 주세요.'));
    } finally {
      setIsMigrating(false);
    }
  };

  // ---- 화면 ----
  const isDraftTab = query.tab === 'draft';
  const isClassifyTab = query.tab === 'needs_classification';

  const activeChips: Array<{ label: string; clear: Partial<ProductQuery> }> = [];
  if (query.q) activeChips.push({ label: `검색: ${query.q}`, clear: { q: '' } });
  if (query.cat) activeChips.push({ label: `카테고리: ${query.cat}`, clear: { cat: '' } });
  if (query.loc) activeChips.push({ label: `지역: ${query.loc}`, clear: { loc: '' } });
  if (query.partner) activeChips.push({ label: `판매처: ${query.partner}`, clear: { partner: '' } });
  if (query.partners) activeChips.push({ label: `판매처 수: ${query.partners === '2+' ? '2곳 이상' : `${query.partners}곳`}`, clear: { partners: '' } });
  if (query.booking) activeChips.push({ label: `예약: ${BOOKING_LABEL[query.booking]}`, clear: { booking: '' } });
  for (const f of query.flags) activeChips.push({ label: FLAG_LABEL[f], clear: { flags: query.flags.filter((x) => x !== f) } });

  const toggleFlag = (flag: Flag) => {
    const has = query.flags.includes(flag);
    let flags = has ? query.flags.filter((f) => f !== flag) : [...query.flags, flag];
    // 서로 반대인 조건은 함께 걸 수 없음
    const opposite: Partial<Record<Flag, Flag>> = { ready: 'not_ready', not_ready: 'ready', api: 'manual_only', manual_only: 'api' };
    if (!has && opposite[flag]) flags = flags.filter((f) => f !== opposite[flag]);
    updateQuery({ flags });
  };

  const onRowClick = (e: React.MouseEvent, product: Product) => {
    const target = e.target as HTMLElement;
    if (target.closest('a,button,input,label,select')) return;
    if (window.getSelection()?.toString()) return; // 글자를 드래그해 고르는 중이면 이동하지 않음
    navigate(`/products/${product.id}`);
  };

  return (
    <div>
      <PageHeader
        title="상품"
        description="탭·필터·정렬 조건은 주소에 남아서, 수정하고 돌아와도 그대로예요."
        actions={
          <>
            <Button size="sm" onClick={handleRefresh} loading={isRefreshing}>
              새로고침
            </Button>
            <ButtonLink to="/products/new" variant="primary" size="sm">
              + 상품 등록
            </ButtonLink>
          </>
        }
      />

      {hasLocalProducts && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-900">
          <span className="flex-1">이 브라우저에 예전 방식으로 저장된 상품 {localProducts.length}개가 있어요.</span>
          <Button size="sm" onClick={handleMigrate} loading={isMigrating}>
            서버로 옮기기
          </Button>
        </div>
      )}

      {/* 상태 탭 */}
      <div className="mb-4 flex gap-1 overflow-x-auto border-b border-gray-200" role="tablist" aria-label="공개 상태">
        {(['all', 'published', 'draft', 'hidden', 'needs_classification'] as Tab[]).map((tab) => {
          if (tab === 'needs_classification' && tabCounts[tab] === 0 && query.tab !== tab) return null;
          const active = query.tab === tab;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => updateQuery({ tab, sort: '' })}
              className={cx(
                '-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm transition-colors',
                active ? 'border-blue-600 font-semibold text-blue-700' : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-800',
              )}
            >
              {TAB_LABEL[tab]}
              <span className={cx('rounded-full px-2 py-0.5 text-xs tabular-nums', active ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-600')}>
                {tabCounts[tab].toLocaleString()}
              </span>
            </button>
          );
        })}
      </div>
      {TAB_HELP[query.tab] && <p className="-mt-1 mb-4 text-xs text-gray-500">{TAB_HELP[query.tab]}</p>}

      {/* 필터 */}
      <div className="mb-4 space-y-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-[240px] flex-1">
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="상품명·설명·태그·판매처 상품명·상품번호로 검색"
              aria-label="상품 검색"
              className={inputClass(false, 'pl-9')}
            />
            <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z" />
            </svg>
          </div>
          <select value={query.cat} onChange={(e) => updateQuery({ cat: e.target.value })} aria-label="카테고리" className={selectClass('max-w-[200px]')}>
            <option value="">카테고리: 전체</option>
            {mainCategories.map((main) => (
              <optgroup key={main.id} label={main.name}>
                <option value={main.name}>{main.name} 전체</option>
                {getSubCategoriesByMain(main.id).map((sub) => (
                  <option key={sub.id} value={sub.name}>
                    {sub.name}
                  </option>
                ))}
              </optgroup>
            ))}
            {orphanCategories.length > 0 && (
              <optgroup label="분류표에 없는 값">
                {orphanCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <select value={query.loc} onChange={(e) => updateQuery({ loc: e.target.value })} aria-label="지역" className={selectClass('max-w-[200px]')}>
            <option value="">지역: 전체</option>
            {countries.map((country) => (
              <optgroup key={country.id} label={country.name}>
                <option value={country.name}>{country.name} 전체</option>
                {getRegionsByCountry(country.id).map((region) => (
                  <option key={region.id} value={region.name}>
                    {region.name}
                  </option>
                ))}
              </optgroup>
            ))}
            {orphanLocations.length > 0 && (
              <optgroup label="지역표에 없는 값">
                {orphanLocations.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <select value={query.partner} onChange={(e) => updateQuery({ partner: e.target.value })} aria-label="판매처" className={selectClass('max-w-[180px]')}>
            <option value="">판매처: 전체</option>
            {partnerOptions.map(([name, n]) => (
              <option key={name} value={name}>
                {name} ({n})
              </option>
            ))}
          </select>
          <select value={query.partners} onChange={(e) => updateQuery({ partners: e.target.value as ProductQuery['partners'] })} aria-label="판매처 수" className={selectClass()}>
            <option value="">판매처 수: 전체</option>
            <option value="0">0곳 (링크 없음)</option>
            <option value="1">1곳</option>
            <option value="2+">2곳 이상</option>
          </select>
          <select value={query.booking} onChange={(e) => updateQuery({ booking: e.target.value as ProductQuery['booking'] })} aria-label="예약 상태" className={selectClass()}>
            <option value="">예약 상태: 전체</option>
            {BOOKINGS.map((b) => (
              <option key={b} value={b}>
                {BOOKING_LABEL[b]}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-gray-500">조건</span>
          {FLAGS.map((flag) => {
            const on = query.flags.includes(flag);
            return (
              <button
                key={flag}
                type="button"
                aria-pressed={on}
                onClick={() => toggleFlag(flag)}
                className={cx(
                  'rounded-full border px-3 py-1 text-xs transition-colors',
                  on ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400',
                )}
              >
                {FLAG_LABEL[flag]}
              </button>
            );
          })}
          <div className="ml-auto flex items-center gap-2">
            <label htmlFor="product-sort" className="text-xs text-gray-500">
              정렬
            </label>
            <select id="product-sort" value={effectiveSort(query)} onChange={(e) => updateQuery({ sort: e.target.value as ProductQuery['sort'] }, { keepPage: false })} className={selectClass('py-1.5')}>
              {SORTS.map((s) => (
                <option key={s} value={s}>
                  {SORT_LABEL[s]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3">
            {activeChips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => updateQuery(chip.clear)}
                className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-xs text-gray-700 hover:bg-gray-200"
                aria-label={`${chip.label} 조건 빼기`}
              >
                {chip.label}
                <span aria-hidden="true" className="text-gray-400">×</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                updateQuery({ q: '', cat: '', loc: '', partner: '', partners: '', booking: '', flags: [] });
              }}
              className="text-xs font-medium text-blue-600 hover:underline"
            >
              조건 모두 지우기
            </button>
          </div>
        )}
      </div>

      {/* 일괄 작업 */}
      {(selected.size > 0 || busy) && (
        <div className="sticky top-16 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 shadow-sm">
          {busy ? (
            <span className="flex items-center gap-2 text-sm text-blue-900">
              <Spinner /> {busy.label} 중… {busy.done}/{busy.total}
            </span>
          ) : (
            <>
              <span className="text-sm font-semibold text-blue-900">{selectedProducts.length}개 선택</span>
              {selectedProducts.length < filtered.length && (
                <button type="button" className="text-xs text-blue-700 hover:underline" onClick={() => setSelected(new Set(filtered.map((p) => p.id)))}>
                  조건에 맞는 {filtered.length}개 모두 선택
                </button>
              )}
              <button type="button" className="text-xs text-gray-600 hover:underline" onClick={() => setSelected(new Set())}>
                선택 해제
              </button>
              <div className="ml-auto flex flex-wrap gap-1.5">
                <Button size="sm" variant="primary" onClick={() => changeStatus(selectedProducts, 'published')}>
                  공개
                </Button>
                <Button size="sm" onClick={() => changeStatus(selectedProducts, 'draft')}>
                  초안으로
                </Button>
                <Button size="sm" onClick={() => changeStatus(selectedProducts, 'hidden')}>
                  숨기기
                </Button>
                <Button size="sm" onClick={() => setRecommended(selectedProducts, true)}>
                  추천 지정
                </Button>
                <Button size="sm" onClick={() => setRecommended(selectedProducts, false)}>
                  추천 해제
                </Button>
                <Button size="sm" variant="dangerGhost" onClick={() => deleteProducts(selectedProducts)}>
                  삭제
                </Button>
              </div>
            </>
          )}
        </div>
      )}

      {/* 목록 */}
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        {filtered.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left">
              <thead className="border-b border-gray-200 bg-gray-50 text-xs font-medium text-gray-500">
                <tr>
                  <th className="w-10 px-4 py-3">
                    <input ref={headerCheckbox} type="checkbox" checked={pageAllSelected} onChange={togglePage} aria-label="이 쪽 상품 모두 선택" className="h-4 w-4 rounded border-gray-300" />
                  </th>
                  <th className="px-2 py-3">상품</th>
                  <th className="w-[200px] px-3 py-3">판매처</th>
                  <th className="w-[170px] px-3 py-3">상태</th>
                  {isDraftTab ? <th className="w-[220px] px-3 py-3">공개 준비</th> : <th className="w-[80px] px-3 py-3 text-right">조회수</th>}
                  <th className="w-[90px] px-3 py-3">수정</th>
                  <th className="w-[210px] px-4 py-3 text-right">작업</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {paged.map((product) => {
                  const status = publishStatusOf(product);
                  const img = firstImage(product);
                  const partners = linkedPartners(product);
                  const partnerCount = partnerCountOf(product);
                  const readiness = publishReadiness(product);
                  const missingRequired = readiness.filter((i) => i.required && !i.ok);
                  const missingOptional = readiness.filter((i) => !i.required && !i.ok);
                  const isSelected = selected.has(product.id);
                  return (
                    <tr key={product.id} onClick={(e) => onRowClick(e, product)} className={cx('cursor-pointer align-top transition-colors', isSelected ? 'bg-blue-50/60' : 'hover:bg-gray-50')}>
                      <td className="px-4 py-3">
                        <input type="checkbox" checked={isSelected} onChange={() => toggleOne(product.id)} aria-label={`${product.name} 선택`} className="h-4 w-4 rounded border-gray-300" />
                      </td>
                      <td className="px-2 py-3">
                        <div className="flex gap-3">
                          {img ? (
                            <img src={img} alt="" loading="lazy" className="h-12 w-12 flex-shrink-0 rounded-lg border border-gray-200 object-cover" />
                          ) : (
                            <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-lg border border-dashed border-gray-300 bg-gray-50 text-[10px] text-gray-400">사진 없음</div>
                          )}
                          <div className="min-w-0">
                            <Link to={`/products/${product.id}`} className="line-clamp-2 text-sm font-medium text-gray-900 hover:text-blue-700 hover:underline" title={product.name}>
                              {product.name || '(이름 없음)'}
                            </Link>
                            <p className="mt-0.5 truncate text-xs text-gray-500" title={`${product.categories.join(', ')} · ${product.locations.join(', ')}`}>
                              <span className="font-mono text-gray-400">#{product.id}</span>
                              {product.categories.length > 0 && ` · ${product.categories.slice(0, 2).join(', ')}${product.categories.length > 2 ? ` +${product.categories.length - 2}` : ''}`}
                              {product.locations.length > 0 && ` · ${product.locations.slice(0, 2).join(', ')}${product.locations.length > 2 ? ` +${product.locations.length - 2}` : ''}`}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        {partnerCount === 0 ? (
                          <Badge tone="red">링크 없음</Badge>
                        ) : (
                          <div className="flex flex-wrap gap-1" title={partners.map((l) => l.partner || '(이름 없음)').join(', ')}>
                            {partners.slice(0, 3).map((l, i) => (
                              <Badge key={i} tone={l.source === 'api' ? 'cyan' : 'gray'}>
                                {l.partner || '이름 없음'}
                              </Badge>
                            ))}
                            {partnerCount > 3 && <Badge>+{partnerCount - 3}</Badge>}
                            {partnerCount === 1 && status === 'published' && <Badge tone="orange" title="가격 비교가 안 돼요">1곳뿐</Badge>}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1">
                          <Badge tone={STATUS_META[status].tone}>{STATUS_META[status].label}</Badge>
                          {product.isRecommended && <Badge tone="violet">추천</Badge>}
                          {product.visibilitySync?.state === 'pending' && (
                            <Badge tone="yellow" title="서버 주소에는 바로 반영됐어요. 검색용 페이지·CDN은 메인 사이트 다시 빌드가 끝나야 반영돼요">
                              {product.visibilitySync.to === 'published' ? '공개 반영 중' : '숨김 반영 중'}
                            </Badge>
                          )}
                          {status === 'published' && product.bookable === 'none' && (
                            <Badge tone="orange" title="모든 판매처의 판매 중지가 확인됨 — 손님 목록에서 빠지고 상세는 안내만">
                              판매처 모두 중지
                            </Badge>
                          )}
                        </div>
                      </td>
                      {isDraftTab ? (
                        <td className="px-3 py-3 text-xs">
                          {missingRequired.length === 0 ? (
                            <span className="font-medium text-green-700">✓ 공개 가능</span>
                          ) : (
                            <span className="text-red-600">필수: {missingRequired.map((i) => i.label).join(', ')}</span>
                          )}
                          {missingOptional.length > 0 && <p className="mt-0.5 text-gray-500">권장: {missingOptional.map((i) => i.label).join(', ')}</p>}
                        </td>
                      ) : (
                        <td className="px-3 py-3 text-right text-sm tabular-nums text-gray-700">{(product.views || 0).toLocaleString()}</td>
                      )}
                      <td className="px-3 py-3 text-xs text-gray-500" title={product.updatedAt ? new Date(product.updatedAt).toLocaleString('ko-KR') : '수정 기록 없음 (이전 상품)'}>
                        {formatRelative(product.updatedAt) || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-nowrap justify-end gap-1 whitespace-nowrap">
                          {isDraftTab && missingRequired.length === 0 && (
                            <Button size="xs" variant="primary" disabled={!!busy} onClick={() => changeStatus([product], 'published')}>
                              공개
                            </Button>
                          )}
                          {isClassifyTab && (
                            <Button size="xs" disabled={!!busy} onClick={() => changeStatus([product], 'draft')}>
                              초안으로
                            </Button>
                          )}
                          {(status === 'published' || status === 'needs_classification') && (
                            <Button size="xs" disabled={!!busy} onClick={() => changeStatus([product], 'hidden')} title="삭제하지 않고 공개 상태를 '숨김'으로 바꿔요">
                              숨기기
                            </Button>
                          )}
                          {status === 'published' && (
                            <a href={`${SITE_URL}/product/${product.id}`} target="_blank" rel="noreferrer" className="inline-flex h-7 items-center rounded-lg px-2 text-xs text-gray-500 hover:bg-gray-100" title="손님 화면에서 보기">
                              보기↗
                            </a>
                          )}
                          <Button size="xs" variant="dangerGhost" disabled={!!busy} onClick={() => deleteProducts([product])}>
                            삭제
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title={products.length === 0 ? '등록된 상품이 없어요' : '조건에 맞는 상품이 없어요'}
            description={products.length > 0 && (hasRefinements(query) || query.tab !== 'all') ? '조건을 바꾸거나 지워 보세요.' : undefined}
            action={
              products.length === 0 ? (
                <ButtonLink to="/products/new" variant="primary">
                  첫 상품 등록하기
                </ButtonLink>
              ) : hasRefinements(query) ? (
                <Button
                  onClick={() => {
                    setSearchInput('');
                    updateQuery({ q: '', cat: '', loc: '', partner: '', partners: '', booking: '', flags: [] });
                  }}
                >
                  조건 모두 지우기
                </Button>
              ) : undefined
            }
          />
        )}
      </div>

      {filtered.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-gray-600">
          <div className="flex items-center gap-2">
            <span>
              총 <b className="text-gray-900">{filtered.length.toLocaleString()}</b>개 · {currentPage}/{totalPages}쪽
            </span>
            <select value={query.size} onChange={(e) => updateQuery({ size: Number(e.target.value) })} aria-label="한 쪽에 보일 개수" className={selectClass('py-1 text-xs')}>
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}개씩
                </option>
              ))}
            </select>
          </div>
          <Pagination current={currentPage} total={totalPages} onChange={(page) => updateQuery({ page }, { keepPage: true })} />
        </div>
      )}
    </div>
  );
}

const Pagination: React.FC<{ current: number; total: number; onChange: (page: number) => void }> = ({ current, total, onChange }) => {
  if (total <= 1) return null;
  const start = Math.max(1, Math.min(current - 2, total - 4));
  const end = Math.min(total, start + 4);
  const pages = Array.from({ length: end - start + 1 }, (_, i) => start + i);
  const btn = 'h-8 min-w-[2rem] rounded-lg border px-2 text-xs disabled:opacity-40 disabled:cursor-not-allowed';
  return (
    <nav className="flex flex-wrap gap-1" aria-label="쪽 이동">
      <button type="button" className={cx(btn, 'border-gray-300 bg-white hover:bg-gray-50')} onClick={() => onChange(1)} disabled={current <= 1} aria-label="처음">
        «
      </button>
      <button type="button" className={cx(btn, 'border-gray-300 bg-white hover:bg-gray-50')} onClick={() => onChange(current - 1)} disabled={current <= 1} aria-label="이전">
        ‹
      </button>
      {pages.map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(n)}
          aria-current={n === current ? 'page' : undefined}
          className={cx(btn, n === current ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 bg-white hover:bg-gray-50')}
        >
          {n}
        </button>
      ))}
      <button type="button" className={cx(btn, 'border-gray-300 bg-white hover:bg-gray-50')} onClick={() => onChange(current + 1)} disabled={current >= total} aria-label="다음">
        ›
      </button>
      <button type="button" className={cx(btn, 'border-gray-300 bg-white hover:bg-gray-50')} onClick={() => onChange(total)} disabled={current >= total} aria-label="끝">
        »
      </button>
    </nav>
  );
};
