import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useCategories } from '../context/CategoryContext';
import { MainCategory, SubCategory } from '@tourstream/shared';
import { Button, ButtonLink, Card, Field, PageHeader, inputClass, selectClass } from '../components/ui';
import { useToast } from '../components/feedback';

export default function CategoryFormPage() {
  const { id } = useParams<{ id?: string }>();
  const [searchParams] = useSearchParams();
  const type = searchParams.get('type') as 'main' | 'sub' | null;
  const navigate = useNavigate();
  const {
    mainCategories,
    subCategories,
    addMainCategory,
    addSubCategory,
    updateMainCategory,
    updateSubCategory,
  } = useCategories();

  const isEdit = !!id;
  const categoryType = type || (isEdit ? (subCategories.find(s => s.id === id) ? 'sub' : 'main') : 'main');
  const isSubCategory = categoryType === 'sub';

  const mainCategory = isEdit && isSubCategory
    ? subCategories.find(s => s.id === id)
    : isEdit
    ? mainCategories.find(m => m.id === id)
    : null;

  const [formData, setFormData] = useState({
    name: '',
    mainCategoryId: '',
  });
  const [errors, setErrors] = useState<{ name?: string; mainCategoryId?: string }>({});
  const toast = useToast();

  useEffect(() => {
    if (mainCategory) {
      if (isSubCategory) {
        const sub = mainCategory as SubCategory;
        setFormData({ name: sub.name, mainCategoryId: sub.mainCategoryId });
      } else {
        const main = mainCategory as MainCategory;
        setFormData({ name: main.name, mainCategoryId: '' });
      }
    }
  }, [mainCategory, isSubCategory]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const nextErrors: typeof errors = {};
    if (isSubCategory && !formData.mainCategoryId) nextErrors.mainCategoryId = '대분류를 골라 주세요.';
    if (!formData.name.trim()) nextErrors.name = '이름을 입력해 주세요.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    const name = formData.name.trim();

    const problem = isEdit && id
      ? (isSubCategory ? updateSubCategory(id, name) : updateMainCategory(id, name))
      : (isSubCategory ? addSubCategory(name, formData.mainCategoryId) : addMainCategory(name));
    if (problem) {
      setErrors({ name: problem });
      return;
    }

    toast.success(`${isSubCategory ? '소분류' : '대분류'} '${name}'을(를) ${isEdit ? '저장' : '등록'}했어요`);
    navigate('/categories');
  };

  const kind = isSubCategory ? '소분류' : '대분류';
  return (
    <div className="max-w-2xl">
      <PageHeader
        back={<Link to="/categories" className="text-sm text-gray-500 hover:text-gray-800">← 카테고리</Link>}
        title={`${kind} ${isEdit ? '수정' : '등록'}`}
        description={isSubCategory ? '소분류는 대분류 아래에 들어가요.' : '대분류는 손님 화면의 큰 메뉴가 돼요.'}
      />
      <form onSubmit={handleSubmit} noValidate>
        <Card>
          <div className="space-y-5">
            {isSubCategory &&
              (mainCategories.length > 0 ? (
                <Field label="대분류" htmlFor="category-main" required error={errors.mainCategoryId} hint={isEdit ? '등록한 뒤에는 대분류를 바꿀 수 없어요.' : undefined}>
                  <select
                    id="category-main"
                    value={formData.mainCategoryId}
                    onChange={(e) => { setFormData({ ...formData, mainCategoryId: e.target.value }); setErrors({ ...errors, mainCategoryId: undefined }); }}
                    className={selectClass('w-full')}
                    disabled={isEdit}
                  >
                    <option value="">대분류를 고르세요</option>
                    {mainCategories.map((main) => (
                      <option key={main.id} value={main.id}>
                        {main.name}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : (
                <div className="rounded-lg border border-yellow-200 bg-yellow-50 p-4">
                  <p className="text-sm text-yellow-800">대분류가 아직 없어요. 먼저 대분류를 등록해 주세요.</p>
                  <ButtonLink to="/categories/new?type=main" size="sm" className="mt-3">
                    대분류 등록하기
                  </ButtonLink>
                </div>
              ))}
            <Field label={`${kind} 이름`} htmlFor="category-name" required error={errors.name}>
              <input
                id="category-name"
                type="text"
                value={formData.name}
                onChange={(e) => { setFormData({ ...formData, name: e.target.value }); setErrors({ ...errors, name: undefined }); }}
                className={inputClass(!!errors.name)}
                placeholder={isSubCategory ? '예: 테마파크' : '예: 투어·액티비티'}
                autoFocus
              />
            </Field>
          </div>
          <div className="mt-6 flex gap-2 border-t border-gray-100 pt-5">
            <Button type="submit" variant="primary" disabled={isSubCategory && mainCategories.length === 0}>
              {isEdit ? '저장' : '등록'}
            </Button>
            <Button onClick={() => navigate('/categories')}>취소</Button>
          </div>
        </Card>
      </form>
    </div>
  );
}
