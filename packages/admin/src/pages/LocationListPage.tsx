import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLocations } from '../context/LocationContext';
import { useProducts } from '../context/ProductContext';
import { Badge, Button, ButtonLink, Chevron, EmptyState, PageHeader, inputClass } from '../components/ui';
import { useConfirm, useToast } from '../components/feedback';

export default function LocationListPage() {
  const { countries, regions, deleteCountry, deleteRegion, getRegionsByCountry, fillMissingEnglishNames } = useLocations();
  const { products } = useProducts();
  const confirm = useConfirm();
  const toast = useToast();

  const [searchKeyword, setSearchKeyword] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [filling, setFilling] = useState(false);

  // 영어 이름이 비어 있는 곳. 이 숫자가 0이 되면 아래 안내가 사라진다.
  const missingCount =
    countries.filter((c) => !String(c.englishName || '').trim()).length + regions.filter((r) => !String(r.englishName || '').trim()).length;

  const usage = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) for (const l of p.locations || []) map.set(l, (map.get(l) || 0) + 1);
    return map;
  }, [products]);

  /*
    영어 이름은 주소가 된다 (/region/osaka). 전에는 이 칸이 없어서 코드가 한글을
    소리나는 대로 옮겼고 /country/dokil 같은 주소가 나왔다. 임시로 적어 둔 표를
    데이터로 한 번만 옮긴다. 옮기고 나면 이 버튼은 사라진다.
  */
  const handleFill = async () => {
    const preview = await fillMissingEnglishNames({ dryRun: true });
    if (!preview.ok) {
      toast.error('채울 수 없어요', preview.error);
      return;
    }
    if (preview.filled.length === 0) {
      await confirm({
        title: preview.noMap.length > 0 ? '자동으로 채울 수 있는 곳이 없어요' : '모두 채워져 있어요',
        message: preview.noMap.length > 0 ? '아래는 직접 입력해 주세요.' : undefined,
        details: preview.noMap.slice(0, 50),
        cancelLabel: null,
      });
      return;
    }
    const ok = await confirm({
      title: `${preview.filled.length}곳의 영어 이름을 채울까요?`,
      message: `이미 입력된 곳은 건드리지 않아요.${preview.noMap.length > 0 ? `\n표에 없어 못 채우는 ${preview.noMap.length}곳은 직접 입력해야 해요.` : ''}`,
      details: preview.filled.slice(0, 50),
      confirmLabel: '채우기',
    });
    if (!ok) return;
    setFilling(true);
    const result = await fillMissingEnglishNames();
    setFilling(false);
    if (result.ok) toast.success(`${result.filled.length}곳을 채웠어요`);
    else toast.error('저장하지 못했어요', result.error);
  };

  const keyword = searchKeyword.trim().toLowerCase();
  const filteredCountries = countries.filter(
    (country) => country.name.toLowerCase().includes(keyword) || getRegionsByCountry(country.id).some((r) => r.name.toLowerCase().includes(keyword)),
  );

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const handleDelete = async (id: string, name: string, isCountry: boolean) => {
    const used = usage.get(name) || 0;
    const ok = await confirm({
      title: `'${name}' ${isCountry ? '국가' : '지역'}을(를) 삭제할까요?`,
      message: used > 0 ? `이 ${isCountry ? '국가' : '지역'}를 쓰는 상품이 ${used}개 있어요. 상품에는 이름이 그대로 남지만, 지역표에서는 사라져요.` : '삭제하면 되돌릴 수 없어요.',
      confirmLabel: '삭제',
      tone: 'danger',
    });
    if (!ok) return;
    if (isCountry) {
      if (!deleteCountry(id)) {
        toast.error('지역이 있는 국가는 삭제할 수 없어요', '지역을 먼저 삭제해 주세요.');
        return;
      }
    } else deleteRegion(id);
    toast.success(`'${name}'을(를) 삭제했어요`);
  };

  const usageLink = (name: string) => {
    const n = usage.get(name) || 0;
    return n > 0 ? (
      <Link to={`/products?loc=${encodeURIComponent(name)}`} onClick={(e) => e.stopPropagation()} className="text-xs text-blue-600 hover:underline">
        상품 {n}개
      </Link>
    ) : (
      <span className="text-xs text-gray-400">상품 없음</span>
    );
  };

  const thumb = (src: string | undefined, alt: string, size: string) =>
    src ? (
      <img src={src} alt={alt} className={`${size} flex-shrink-0 rounded-md border border-gray-200 object-cover`} onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
    ) : (
      <div className={`${size} flex-shrink-0 rounded-md border border-dashed border-gray-300 bg-gray-50`} title="대표 이미지 없음" />
    );

  return (
    <div>
      <PageHeader
        title="지역"
        description="국가를 누르면 지역이 펼쳐져요. 이름 옆 숫자를 누르면 그 지역 상품만 볼 수 있어요."
        actions={
          <>
            <ButtonLink to="/locations/new?type=region" size="sm">
              + 지역
            </ButtonLink>
            <ButtonLink to="/locations/new?type=country" variant="primary" size="sm">
              + 국가
            </ButtonLink>
          </>
        }
      />

      {missingCount > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <div className="min-w-[240px] flex-1">
            <p className="text-sm font-bold text-amber-900">영어 이름이 비어 있는 곳 {missingCount}곳</p>
            <p className="mt-1 text-xs leading-relaxed text-amber-800">
              영어 이름이 주소가 됩니다. 비어 있으면 한글 발음으로 주소가 만들어지고(<code className="font-mono">/country/dokil</code>), 그런 주소는 검색엔진에 올라가지 않습니다.
            </p>
          </div>
          <Button onClick={handleFill} loading={filling} className="border-amber-600 bg-amber-600 text-white hover:bg-amber-700">
            영어 이름 자동 채우기
          </Button>
        </div>
      )}

      <input type="search" value={searchKeyword} onChange={(e) => setSearchKeyword(e.target.value)} placeholder="국가·지역 이름으로 검색" aria-label="지역 검색" className={inputClass(false, 'mb-4 max-w-md')} />

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        {filteredCountries.length > 0 ? (
          <ul className="divide-y divide-gray-100">
            {filteredCountries.map((country) => {
              const regionsList = getRegionsByCountry(country.id);
              const open = expanded.has(country.id) || (!!keyword && regionsList.some((r) => r.name.toLowerCase().includes(keyword)));
              const filteredRegs = regionsList.filter((r) => !keyword || r.name.toLowerCase().includes(keyword) || country.name.toLowerCase().includes(keyword));
              return (
                <li key={country.id}>
                  <div className="flex cursor-pointer items-center gap-3 px-5 py-3 hover:bg-gray-50" onClick={() => toggle(country.id)}>
                    <Chevron open={open} />
                    {thumb(country.image, `${country.name} 이미지`, 'h-9 w-9')}
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="truncate text-sm font-semibold text-gray-900">{country.name}</span>
                      {country.englishName ? <span className="font-mono text-xs text-gray-400">/{country.englishName}</span> : <Badge tone="amber">영어 이름 없음</Badge>}
                      <span className="text-xs text-gray-500">지역 {regionsList.length}개</span>
                      {usageLink(country.name)}
                    </div>
                    <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                      <ButtonLink to={`/locations/${country.id}?type=country`} size="xs" variant="ghost">
                        수정
                      </ButtonLink>
                      <Button
                        size="xs"
                        variant="dangerGhost"
                        onClick={() => handleDelete(country.id, country.name, true)}
                        disabled={regionsList.length > 0}
                        title={regionsList.length > 0 ? '지역이 있어 삭제할 수 없어요' : undefined}
                      >
                        삭제
                      </Button>
                    </div>
                  </div>
                  {open && (
                    <div className="border-t border-gray-100 bg-gray-50/60">
                      {filteredRegs.length > 0 ? (
                        <ul className="divide-y divide-gray-100">
                          {filteredRegs.map((region) => (
                            <li key={region.id} className="flex items-center gap-3 py-2.5 pl-12 pr-5">
                              {thumb(region.image, `${region.name} 이미지`, 'h-7 w-7')}
                              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
                                <span className="truncate text-sm text-gray-800">{region.name}</span>
                                {region.englishName ? <span className="font-mono text-xs text-gray-400">/{region.englishName}</span> : <Badge tone="amber">영어 이름 없음</Badge>}
                                {usageLink(region.name)}
                              </div>
                              <ButtonLink to={`/locations/${region.id}?type=region`} size="xs" variant="ghost">
                                수정
                              </ButtonLink>
                              <Button size="xs" variant="dangerGhost" onClick={() => handleDelete(region.id, region.name, false)}>
                                삭제
                              </Button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="py-3 pl-12 text-sm text-gray-500">{keyword ? '검색 결과가 없어요.' : '등록된 지역이 없어요.'}</p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            title={keyword ? '검색 결과가 없어요' : '등록된 국가가 없어요'}
            action={!keyword ? <ButtonLink to="/locations/new?type=country" variant="primary">국가 등록하기</ButtonLink> : undefined}
          />
        )}
      </div>
    </div>
  );
}
