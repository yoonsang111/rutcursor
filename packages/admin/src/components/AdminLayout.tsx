import React, { useEffect, useMemo } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useProducts } from '../context/ProductContext';
import { useConfirm } from './feedback';
import { buttonClass, cx } from './ui';
import { publishStatusOf } from '../utils/productStatus';

// 저장하지 않은 입력이 있는 화면이 로그아웃 전에 확인을 받을 수 있게 하는 표시
let hasUnsavedChanges = false;

export const useUnsavedChangesGuard = (dirty: boolean) => {
  useEffect(() => {
    hasUnsavedChanges = dirty;
    return () => {
      hasUnsavedChanges = false;
    };
  }, [dirty]);
};

interface NavItem {
  to: string;
  label: string;
  icon: string;
  match: (pathname: string, search: URLSearchParams) => boolean;
  count?: number;
  countTone?: 'blue' | 'amber';
  child?: boolean;
}

const ICONS = {
  dashboard: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6',
  products: 'M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4',
  draft: 'M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z',
  warning: 'M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z',
  category: 'M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z',
  location: 'M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0zM15 11a3 3 0 11-6 0 3 3 0 016 0z',
};

const NavIcon: React.FC<{ d: string }> = ({ d }) => (
  <svg className="h-4 w-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d={d} />
  </svg>
);

export const AdminLayout: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const { logout, readOnly } = useAuth();
  const { products } = useProducts();

  const counts = useMemo(() => {
    let draft = 0;
    let needs = 0;
    for (const p of products) {
      const s = publishStatusOf(p);
      if (s === 'draft') draft++;
      if (s === 'needs_classification') needs++;
    }
    return { draft, needs };
  }, [products]);

  const search = new URLSearchParams(location.search);
  const onProducts = (p: string) => p === '/products' || (p.startsWith('/products/') && p !== '/products/new');
  const items: NavItem[] = [
    { to: '/', label: '대시보드', icon: ICONS.dashboard, match: (p) => p === '/' },
    { to: '/products', label: '상품', icon: ICONS.products, match: (p, s) => onProducts(p) && !['draft', 'needs_classification'].includes(s.get('tab') || '') },
    { to: '/products?tab=draft', label: '초안', icon: ICONS.draft, match: (p, s) => p === '/products' && s.get('tab') === 'draft', count: counts.draft, countTone: 'blue', child: true },
    ...(counts.needs > 0
      ? [{ to: '/products?tab=needs_classification', label: '분류 필요', icon: ICONS.warning, match: (p: string, s: URLSearchParams) => p === '/products' && s.get('tab') === 'needs_classification', count: counts.needs, countTone: 'amber' as const, child: true }]
      : []),
    { to: '/categories', label: '카테고리', icon: ICONS.category, match: (p) => p.startsWith('/categories') },
    { to: '/locations', label: '지역', icon: ICONS.location, match: (p) => p.startsWith('/locations') },
  ];

  const handleLogout = async () => {
    if (hasUnsavedChanges && !(await confirm({ title: '저장하지 않은 내용이 있어요', message: '로그아웃하면 입력한 내용이 사라져요. 그래도 나갈까요?', confirmLabel: '로그아웃', tone: 'danger' }))) {
      return;
    }
    logout();
    navigate('/login');
  };

  const renderLink = (item: NavItem, compact = false) => {
    const active = item.match(location.pathname, search);
    return (
      <Link
        key={item.to}
        to={item.to}
        aria-current={active ? 'page' : undefined}
        className={cx(
          'flex items-center gap-2.5 rounded-lg text-sm transition-colors',
          compact ? 'px-3 py-1.5 whitespace-nowrap' : item.child ? 'py-1.5 pl-9 pr-3' : 'px-3 py-2',
          active ? 'bg-blue-50 font-semibold text-blue-700' : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900',
        )}
      >
        {(!item.child || compact) && <NavIcon d={item.icon} />}
        <span className="flex-1">{item.label}</span>
        {!!item.count && (
          <span className={cx('rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none', item.countTone === 'amber' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-700')}>
            {item.count.toLocaleString()}
          </span>
        )}
      </Link>
    );
  };

  return (
    <div className="min-h-screen bg-gray-50">
      {readOnly && (
        <div role="alert" className="bg-yellow-100 px-4 py-2 text-center text-sm text-yellow-900">
          서버가 복구 중이라 읽기만 가능해요. 저장·수정·삭제는 할 수 없어요 ({readOnly})
        </div>
      )}
      <header className="sticky top-0 z-30 border-b border-gray-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1920px] items-center justify-between px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600">
              <span className="text-sm font-bold text-white">TS</span>
            </div>
            <span className="hidden text-base font-bold text-gray-900 sm:inline">TourStream Admin</span>
          </Link>
          <div className="flex items-center gap-2">
            <Link to="/products/new" className={buttonClass('primary', 'sm', 'lg:hidden')}>
              + 상품 등록
            </Link>
            <button type="button" onClick={handleLogout} className={buttonClass('ghost', 'sm')}>
              로그아웃
            </button>
          </div>
        </div>
        {/* 좁은 화면: 가로 메뉴 */}
        <nav className="flex gap-1 overflow-x-auto border-t border-gray-100 px-3 py-2 lg:hidden" aria-label="주 메뉴">
          {items.map((item) => renderLink(item, true))}
        </nav>
      </header>

      <div className="mx-auto flex max-w-[1920px] gap-6 px-4 py-6 sm:px-6">
        <aside className="hidden w-56 flex-shrink-0 lg:block">
          <nav className="sticky top-20 space-y-4" aria-label="주 메뉴">
            <Link to="/products/new" className={buttonClass('primary', 'md', 'w-full')}>
              + 상품 등록
            </Link>
            <div className="space-y-0.5">{items.map((item) => renderLink(item))}</div>
          </nav>
        </aside>

        <main className="min-w-0 flex-1">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
