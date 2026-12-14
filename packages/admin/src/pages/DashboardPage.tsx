import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Product } from '@tourstream/shared';
import { useProducts } from '../context/ProductContext';
import { Badge, Card, PageHeader, cx } from '../components/ui';
import { canPublish, firstImage, formatRelative, linkedPartners, publishStatusOf, STATUS_META } from '../utils/productStatus';

interface Task {
  label: string;
  help: string;
  count: number;
  to: string;
  tone: 'amber' | 'orange' | 'red' | 'blue' | 'green';
}

const TASK_TONE: Record<Task['tone'], string> = {
  amber: 'bg-amber-100 text-amber-800',
  orange: 'bg-orange-100 text-orange-700',
  red: 'bg-red-100 text-red-700',
  blue: 'bg-blue-100 text-blue-700',
  green: 'bg-green-100 text-green-700',
};

const ProductRow: React.FC<{ product: Product; right: React.ReactNode }> = ({ product, right }) => {
  const status = STATUS_META[publishStatusOf(product)];
  const img = firstImage(product);
  return (
    <li>
      <Link to={`/products/${product.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-gray-50">
        {img ? (
          <img src={img} alt="" className="h-9 w-9 flex-shrink-0 rounded-md border border-gray-200 object-cover" />
        ) : (
          <div className="h-9 w-9 flex-shrink-0 rounded-md border border-dashed border-gray-300 bg-gray-50" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-gray-900">{product.name || '(이름 없음)'}</p>
          <p className="text-xs text-gray-500">#{product.id}</p>
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
        <span className="w-16 text-right text-xs text-gray-500">{right}</span>
      </Link>
    </li>
  );
};

export default function DashboardPage() {
  const { products } = useProducts();

  const stats = useMemo(() => {
    const by = { published: 0, draft: 0, hidden: 0, needs_classification: 0 };
    let noBookable = 0;
    let noLink = 0;
    let singlePartner = 0;
    let noImage = 0;
    let syncPending = 0;
    let readyDrafts = 0;
    for (const p of products) {
      const s = publishStatusOf(p);
      by[s]++;
      const partners = linkedPartners(p).length;
      if (s === 'published' && p.bookable === 'none') noBookable++;
      if (partners === 0) noLink++;
      if (s === 'published' && partners === 1) singlePartner++;
      if (!firstImage(p)) noImage++;
      if (p.visibilitySync?.state === 'pending') syncPending++;
      if (s === 'draft' && canPublish(p)) readyDrafts++;
    }
    return { by, noBookable, noLink, singlePartner, noImage, syncPending, readyDrafts };
  }, [products]);

  const kpis = [
    { label: '전체 상품', value: products.length, to: '/products', accent: 'text-gray-900' },
    { label: '공개', value: stats.by.published, to: '/products?tab=published', accent: 'text-green-700' },
    { label: '초안', value: stats.by.draft, to: '/products?tab=draft', accent: 'text-blue-700' },
    { label: '숨김', value: stats.by.hidden, to: '/products?tab=hidden', accent: 'text-gray-600' },
  ];

  const tasks: Task[] = [
    { label: '공개할 수 있는 초안', help: '이름·사진·https 판매처 링크가 모두 있어요. 검수 후 공개해 주세요', count: stats.readyDrafts, to: '/products?tab=draft&flags=ready', tone: 'blue' },
    { label: '분류 필요', help: '예전 비활성 상품이에요. 초안인지 숨김인지 정해 주세요', count: stats.by.needs_classification, to: '/products?tab=needs_classification', tone: 'amber' },
    { label: '공개 중 · 판매처 모두 중지', help: '손님 목록에서 빠지고 상세에는 안내만 보여요', count: stats.noBookable, to: '/products?tab=published&booking=none', tone: 'orange' },
    { label: '판매처 링크 없음', help: '예약 버튼이 없는 상품이에요', count: stats.noLink, to: '/products?partners=0', tone: 'red' },
    { label: '공개 중 · 판매처 1곳뿐', help: '가격 비교가 안 돼요. 판매처를 더 붙여 보세요', count: stats.singlePartner, to: '/products?tab=published&partners=1', tone: 'orange' },
    { label: '사진 없음', help: '실제 상품 사진이 없으면 공개할 수 없어요', count: stats.noImage, to: '/products?flags=no_image', tone: 'red' },
    { label: '공개·숨김 반영 중', help: '검색용 페이지·CDN이 다시 빌드되기를 기다리는 중이에요', count: stats.syncPending, to: '/products?flags=sync_pending', tone: 'blue' },
  ];

  const recent = useMemo(
    () =>
      products
        .filter((p) => p.updatedAt)
        .sort((a, b) => Date.parse(b.updatedAt!) - Date.parse(a.updatedAt!))
        .slice(0, 6),
    [products],
  );
  const topViewed = useMemo(
    () =>
      products
        .filter((p) => publishStatusOf(p) === 'published')
        .sort((a, b) => (b.views || 0) - (a.views || 0))
        .slice(0, 6),
    [products],
  );

  return (
    <div>
      <PageHeader title="대시보드" description="상품 현황과 지금 손봐야 할 상품을 한눈에 봐요. 카드를 누르면 해당 목록으로 이동해요." />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <Link key={kpi.label} to={kpi.to} className="group rounded-xl border border-gray-200 bg-white p-5 shadow-sm transition hover:border-blue-300 hover:shadow">
            <p className="text-sm text-gray-500">{kpi.label}</p>
            <p className={cx('mt-1 text-3xl font-bold tabular-nums', kpi.accent)}>{kpi.value.toLocaleString()}</p>
            <p className="mt-2 text-xs text-gray-400 group-hover:text-blue-600">목록 보기 →</p>
          </Link>
        ))}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 2xl:grid-cols-3">
        <Card title="확인이 필요한 상품" description="숫자가 0이 아닌 항목부터 처리해 주세요" className="2xl:col-span-2" bodyClassName="p-2">
          <ul className="divide-y divide-gray-100">
            {tasks.map((task) => (
              <li key={task.label}>
                <Link to={task.to} className={cx('flex items-center gap-4 rounded-lg px-3 py-3 hover:bg-gray-50', task.count === 0 && 'opacity-60')}>
                  <span className={cx('flex h-9 min-w-[2.75rem] items-center justify-center rounded-lg px-2 text-sm font-bold tabular-nums', task.count === 0 ? TASK_TONE.green : TASK_TONE[task.tone])}>
                    {task.count === 0 ? '✓' : task.count.toLocaleString()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-gray-900">{task.label}</span>
                    <span className="block text-xs text-gray-500">{task.help}</span>
                  </span>
                  <span className="text-gray-300" aria-hidden="true">›</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <div className="space-y-6">
          {recent.length > 0 && (
            <Card title="최근 수정한 상품" bodyClassName="p-2">
              <ul>
                {recent.map((p) => (
                  <ProductRow key={p.id} product={p} right={formatRelative(p.updatedAt)} />
                ))}
              </ul>
            </Card>
          )}
          <Card title="조회수 많은 공개 상품" bodyClassName="p-2">
            {topViewed.length > 0 ? (
              <ul>
                {topViewed.map((p) => (
                  <ProductRow key={p.id} product={p} right={`${(p.views || 0).toLocaleString()}회`} />
                ))}
              </ul>
            ) : (
              <p className="px-3 py-4 text-sm text-gray-500">공개 상품이 없어요.</p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
