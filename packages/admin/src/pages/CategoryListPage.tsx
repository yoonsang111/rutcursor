import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCategories } from '../context/CategoryContext';
import { useProducts } from '../context/ProductContext';
import { Button, ButtonLink, Chevron, EmptyState, PageHeader, inputClass } from '../components/ui';
import { useConfirm, useToast } from '../components/feedback';

export default function CategoryListPage() {
  const { mainCategories, deleteMainCategory, deleteSubCategory, updateMainCategory, updateSubCategory, getSubCategoriesByMain } = useCategories();
  const { products } = useProducts();
  const confirm = useConfirm();
  const toast = useToast();

  const [searchKeyword, setSearchKeyword] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // 카테고리 이름 → 그 이름을 쓰는 상품 수
  const usage = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) for (const c of p.categories || []) map.set(c, (map.get(c) || 0) + 1);
    return map;
  }, [products]);

  const keyword = searchKeyword.trim().toLowerCase();
  const filteredMainCategories = mainCategories.filter(
    (cat) => cat.name.toLowerCase().includes(keyword) || getSubCategoriesByMain(cat.id).some((sub) => sub.name.toLowerCase().includes(keyword)),
  );

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const startEdit = (id: string, name: string) => {
    setEditingId(id);
    setEditName(name);
  };

  const saveEdit = (id: string, isMain: boolean, oldName: string) => {
    const name = editName.trim();
    if (!name) {
      toast.error('이름을 입력해 주세요');
      return;
    }
    const problem = isMain ? updateMainCategory(id, name) : updateSubCategory(id, name);
    if (problem) {
      toast.error(problem);
      return;
    }
    setEditingId(null);
    setEditName('');
    if (name !== oldName) {
      const used = usage.get(oldName) || 0;
      toast.success(`'${oldName}' → '${name}'로 바꿨어요`, used > 0 ? `이 이름을 쓰던 상품 ${used}개는 상품 정보에 예전 이름이 남아 있어요. 필요하면 상품에서도 바꿔 주세요.` : undefined);
    }
  };

  const handleDelete = async (id: string, name: string, isMain: boolean) => {
    const used = usage.get(name) || 0;
    const ok = await confirm({
      title: `'${name}' ${isMain ? '대분류' : '소분류'}를 삭제할까요?`,
      message: used > 0 ? `이 카테고리를 쓰는 상품이 ${used}개 있어요. 상품에는 이름이 그대로 남지만, 분류표에서는 사라져요.` : '삭제하면 되돌릴 수 없어요.',
      confirmLabel: '삭제',
      tone: 'danger',
    });
    if (!ok) return;
    if (isMain) {
      if (!deleteMainCategory(id)) {
        toast.error('소분류가 있는 대분류는 삭제할 수 없어요', '소분류를 먼저 삭제해 주세요.');
        return;
      }
    } else deleteSubCategory(id);
    toast.success(`'${name}'을(를) 삭제했어요`);
  };

  const usageLink = (name: string) => {
    const n = usage.get(name) || 0;
    return n > 0 ? (
      <Link to={`/products?cat=${encodeURIComponent(name)}`} onClick={(e) => e.stopPropagation()} className="text-xs text-blue-600 hover:underline">
        상품 {n}개
      </Link>
    ) : (
      <span className="text-xs text-gray-400">상품 없음</span>
    );
  };

  const editRow = (id: string, isMain: boolean, oldName: string) => (
    <div className="flex flex-1 items-center gap-2" onClick={(e) => e.stopPropagation()}>
      <input
        type="text"
        value={editName}
        onChange={(e) => setEditName(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') saveEdit(id, isMain, oldName);
          if (e.key === 'Escape') setEditingId(null);
        }}
        className={inputClass(false, 'max-w-xs py-1.5')}
        aria-label="새 이름"
        autoFocus
      />
      <Button size="sm" variant="primary" onClick={() => saveEdit(id, isMain, oldName)}>
        저장
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
        취소
      </Button>
    </div>
  );

  return (
    <div>
      <PageHeader
        title="카테고리"
        description="대분류를 누르면 소분류가 펼쳐져요. 이름 옆 숫자를 누르면 그 카테고리 상품만 볼 수 있어요."
        actions={
          <>
            <ButtonLink to="/categories/new?type=sub" size="sm">
              + 소분류
            </ButtonLink>
            <ButtonLink to="/categories/new?type=main" variant="primary" size="sm">
              + 대분류
            </ButtonLink>
          </>
        }
      />

      <input type="search" value={searchKeyword} onChange={(e) => setSearchKeyword(e.target.value)} placeholder="카테고리 이름으로 검색" aria-label="카테고리 검색" className={inputClass(false, 'mb-4 max-w-md')} />

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        {filteredMainCategories.length > 0 ? (
          <ul className="divide-y divide-gray-100">
            {filteredMainCategories.map((main) => {
              const subs = getSubCategoriesByMain(main.id);
              const open = expanded.has(main.id) || (!!keyword && subs.some((s) => s.name.toLowerCase().includes(keyword)));
              const filteredSubs = subs.filter((sub) => !keyword || sub.name.toLowerCase().includes(keyword) || main.name.toLowerCase().includes(keyword));
              return (
                <li key={main.id}>
                  <div className="flex cursor-pointer items-center gap-3 px-5 py-3.5 hover:bg-gray-50" onClick={() => editingId !== main.id && toggle(main.id)}>
                    <Chevron open={open} />
                    {editingId === main.id ? (
                      editRow(main.id, true, main.name)
                    ) : (
                      <>
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="text-sm font-semibold text-gray-900">{main.name}</span>
                          <span className="text-xs text-gray-500">소분류 {subs.length}개</span>
                          {usageLink(main.name)}
                        </div>
                        <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                          <Button size="xs" variant="ghost" onClick={() => startEdit(main.id, main.name)}>
                            이름 바꾸기
                          </Button>
                          <Button
                            size="xs"
                            variant="dangerGhost"
                            onClick={() => handleDelete(main.id, main.name, true)}
                            disabled={subs.length > 0}
                            title={subs.length > 0 ? '소분류가 있어 삭제할 수 없어요' : undefined}
                          >
                            삭제
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                  {open && (
                    <div className="border-t border-gray-100 bg-gray-50/60">
                      {filteredSubs.length > 0 ? (
                        <ul className="divide-y divide-gray-100">
                          {filteredSubs.map((sub) => (
                            <li key={sub.id} className="flex items-center gap-3 py-2.5 pl-12 pr-5">
                              {editingId === sub.id ? (
                                editRow(sub.id, false, sub.name)
                              ) : (
                                <>
                                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
                                    <span className="text-sm text-gray-800">{sub.name}</span>
                                    {usageLink(sub.name)}
                                  </div>
                                  <Button size="xs" variant="ghost" onClick={() => startEdit(sub.id, sub.name)}>
                                    이름 바꾸기
                                  </Button>
                                  <Button size="xs" variant="dangerGhost" onClick={() => handleDelete(sub.id, sub.name, false)}>
                                    삭제
                                  </Button>
                                </>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="py-3 pl-12 text-sm text-gray-500">{keyword ? '검색 결과가 없어요.' : '등록된 소분류가 없어요.'}</p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            title={keyword ? '검색 결과가 없어요' : '등록된 대분류가 없어요'}
            action={!keyword ? <ButtonLink to="/categories/new?type=main" variant="primary">대분류 등록하기</ButtonLink> : undefined}
          />
        )}
      </div>
    </div>
  );
}
