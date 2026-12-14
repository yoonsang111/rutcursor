import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { V2HomeHero, HomeTab } from "../components/V2HomeHero";
import { ProductCard, ProductCardSkeleton } from "../components/ProductCard";
import { CategoryTile } from "../components/CategoryTile";
import { HomeBanner, HomeBannerSlide } from "../components/HomeBanner";
import { useV2Coupons } from "../hooks/useV2Coupons";
import { formatDiscount } from "../utils/coupons";
import { Product } from "../data";
import { useV2Products } from "../hooks/useV2Products";
import { useRecentlyViewed } from "../hooks/useRecentlyViewed";
import { useV2Seo } from "../hooks/useV2Seo";
import { flagSrc, partnerLogoSrc } from "../brand";
import { getCountrySlug, getRegionSlug } from "../utils/urlSlugs";

const PARTNER_STRIP = ["마이리얼트립", "KLOOK", "KKday", "와그", "GetYourGuide", "트립닷컴"];

// 인기순. 여러 구역이 같은 기준을 쓴다
const byPopularity = (a: Product, b: Product) => b.popularityScore - a.popularityScore || b.views - a.views;

// "기타" 처럼 장소가 아닌 묶음은 배너·주제 줄에 내세우지 않는다
const isRealRegion = (name: string) => Boolean(name) && name !== "기타";

/** 주제별 상품 한 줄. 좌우로 밀어 본다. */
function ProductRow({
  title,
  moreTo,
  products,
  countryNameById,
}: {
  title: string;
  moreTo: string;
  products: Product[];
  countryNameById: Map<string, string>;
}) {
  if (products.length === 0) return null;
  return (
    <section className="pt-5">
      <div className="px-5 md:px-6 flex items-baseline justify-between mb-3.5">
        <h2 className="text-[19px] md:text-[22px] font-bold tracking-[-0.035em] text-slate-900">{title}</h2>
        <Link to={moreTo} className="text-[12.5px] md:text-sm text-slate-400 hover:text-brand transition-colors">
          더보기 &rsaquo;
        </Link>
      </div>
      <div className="flex gap-2.5 md:gap-4 overflow-x-auto hide-scrollbar px-5 md:px-6 pb-1 snap-x scroll-px-5 md:scroll-px-6">
        {products.map((product) => (
          <div key={product.id} className="w-[148px] md:w-[218px] flex-none snap-start">
            <ProductCard product={product} countryName={countryNameById.get(product.countryId)} dense />
          </div>
        ))}
      </div>
    </section>
  );
}

export default function V2HomePage() {
  const { items, categories, countries, getRegionImage, loading } = useV2Products();
  const [tab, setTab] = useState<HomeTab>("tour");
  const { recentIds, clear: clearRecent } = useRecentlyViewed();
  const { coupons } = useV2Coupons();

  // 본 순서 그대로. 그사이 숨겨지거나 지워진 상품은 빠진다
  const recentProducts = useMemo(() => {
    const byId = new Map(items.map((p) => [p.id, p]));
    return recentIds.map((id) => byId.get(id)).filter((p): p is (typeof items)[number] => Boolean(p)).slice(0, 10);
  }, [recentIds, items]);

  const countryNameById = useMemo(() => new Map(countries.map((c) => [c.id, c.name])), [countries]);

  const topCountries = useMemo(
    () =>
      countries
        .map((country) => ({ ...country, productCount: items.filter((item) => item.countryId === country.id).length }))
        .filter((country) => country.productCount > 0)
        .sort((a, b) => b.productCount - a.productCount)
        .slice(0, 9),
    [countries, items],
  );

  const homeCategories = useMemo(
    () =>
      categories
        .map((category) => ({ ...category, productCount: items.filter((item) => item.categoryId === category.id).length }))
        .filter((category) => category.productCount > 0)
        .sort((a, b) => b.productCount - a.productCount)
        // 4개로 끊는 이유: 아래 칸이 모바일 4칸 / PC 2칸이라 4개면 어느 쪽에서도 빈칸이 안 남는다
        .slice(0, 4),
    [categories, items],
  );

  const flaggedPopular = items.filter((p) => p.isPopular);
  const popularPool = flaggedPopular.length > 0 ? flaggedPopular : items;
  // 한 지역이 줄을 다 차지하면(예: 오사카 유니버설만 줄줄이) 단조로워 보여서, 지역마다 3개까지만 넣는다.
  // 그래도 10개가 안 차면 남은 상품으로 채운다.
  const popularProducts = useMemo(() => {
    const sorted = popularPool.slice().sort(byPopularity);
    const perRegion = new Map<string, number>();
    const picked: Product[] = [];
    const skipped: Product[] = [];
    sorted.forEach((p) => {
      const n = perRegion.get(p.region) || 0;
      if (n < 3) {
        perRegion.set(p.region, n + 1);
        picked.push(p);
      } else skipped.push(p);
    });
    // PC는 한 줄 5개라 10개(2줄), 모바일 2칸에서도 빈칸이 안 남는다
    return [...picked, ...skipped].slice(0, 10);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const recommendedProducts = items
    .filter((p) => p.isRecommended)
    .slice()
    .sort((a, b) => b.popularityScore - a.popularityScore || b.views - a.views)
    // PC 한 줄 5개를 채우려고 5개까지 받고, PC가 아니면 아래 칸에서 5번째를 숨겨 4개만 보여 준다
    .slice(0, 5);

  /*
    인기 여행지역. 원래 이 자리는 "가격 차이 TOP" 이었는데,
    판매처가 올리는 대표가가 아동권·외화로 섞여 들어와 차이 숫자를 믿을 수 없었다.
    지역별 상품 수는 우리가 직접 세는 값이라 틀릴 수가 없어 이쪽으로 바꿨다.
  */
  const topRegions = useMemo(() => {
    const byRegion = new Map<string, { name: string; countryId: string; count: number; image?: string }>();
    items.forEach((product) => {
      const name = product.region;
      if (!name) return;
      const hit = byRegion.get(name);
      if (hit) hit.count += 1;
      else byRegion.set(name, { name, countryId: product.countryId, count: 1, image: product.image });
    });
    return Array.from(byRegion.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 6)
      .map((region) => ({
        ...region,
        // 지역 전용 사진이 있으면 그걸, 없으면 그 지역 첫 상품 사진을 쓴다
        image: getRegionImage(region.countryId, region.name) || region.image,
      }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, countries]);

  // 주제별 줄: 상품이 많은 지역 둘, 상품이 많은 카테고리 하나
  const themedRows = useMemo(() => {
    const rows: { key: string; title: string; moreTo: string; products: Product[] }[] = [];
    topRegions
      .filter((r) => isRealRegion(r.name))
      .slice(0, 2)
      .forEach((region) => {
        rows.push({
          key: `region-${region.name}`,
          title: `${region.name} 인기 BEST`,
          moreTo: `/region/${getRegionSlug(region.name)}`,
          products: items.filter((p) => p.region === region.name).sort(byPopularity).slice(0, 10),
        });
      });
    const topCategory = homeCategories[0];
    if (topCategory) {
      rows.push({
        key: `category-${topCategory.id}`,
        title: `${topCategory.name} 모아보기`,
        moreTo: `/category/${topCategory.id}`,
        products: items.filter((p) => p.categoryId === topCategory.id).sort(byPopularity).slice(0, 10),
      });
    }
    return rows.filter((row) => row.products.length >= 3);
  }, [topRegions, homeCategories, items]);

  // 맨 위 배너: 인기 지역 사진 + 할인코드 안내
  const bannerSlides = useMemo(() => {
    const regionSlides: HomeBannerSlide[] = topRegions
      .filter((r) => isRealRegion(r.name) && r.image)
      .slice(0, 3)
      .map((region, i) => ({
        key: `region-${region.name}`,
        to: `/region/${getRegionSlug(region.name)}`,
        eyebrow: i === 0 ? "지금 가장 많이 찾는 여행지" : "인기 여행지",
        title: `${region.name} 입장권·패스\n최저가 한 번에 비교`,
        subtitle: `${region.count}개 상품, 판매처별 가격을 나란히 보여 드려요`,
        image: region.image,
      }));
    const slides = [...regionSlides];
    if (coupons.length > 0) {
      // 두 번째 자리에 넣어 사진 사이에 색 있는 장이 끼게 한다
      slides.splice(Math.min(1, slides.length), 0, {
        key: "coupons",
        to: "/coupons",
        eyebrow: "할인코드",
        title: "판매처 할인코드\n한 곳에 모았어요",
        subtitle: `지금 쓸 수 있는 코드 ${coupons.length}개`,
        background: "linear-gradient(120deg, #1d4ed8 0%, #3470F5 55%, #60a5fa 100%)",
      });
    }
    return slides;
  }, [topRegions, coupons.length]);

  useV2Seo({
    // 정적 셸(generate-seo-route-shells.mjs)과 같은 값이어야 한다.
    // 다르면 JS를 실행하는 검색엔진이 마운트 후의 값을 보게 되어 셸의 SEO 문구가 무효가 된다.
    title: "일본·해외 입장권 교통패스 가격 비교 | 클룩·마이리얼트립·KKday | TourStream",
    description:
      "오사카·도쿄 등 일본 여행 입장권부터 교통패스·전망대·테마파크까지, 클룩·마이리얼트립·KKday 가격을 한 번에 비교하고 합리적으로 예약하세요.",
    canonicalPath: "/",
    ogType: "website",
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: "TourStream",
        url: "https://tourstream.kr/",
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [{ "@type": "ListItem", position: 1, name: "홈", item: "https://tourstream.kr/" }],
      },
    ],
  });

  return (
    // 구역을 끊는 회색 띠가 보이려면 바탕이 흰색이어야 한다 (레이아웃 기본 바탕은 연회색)
    <div className="flex flex-col w-full max-w-[1200px] mx-auto bg-white">
      <V2HomeHero tab={tab} onTabChange={setTab} />

      {/* 항공권 탭에서는 검색창 하나만 둔다 (아래 티켓 내용은 항공권과 상관이 없다) */}
      {tab === "tour" && (
        <>
      <HomeBanner slides={bannerSlides} />

      {/* 나라 바로가기 — 누르면 그 나라 화면으로 간다 */}
      <div className="flex gap-4 md:gap-5 px-5 md:px-6 pt-5 pb-5 overflow-x-auto hide-scrollbar">
        <Link to="/products" className="flex-none w-[56px] md:w-[76px] text-center">
          <span className="flex items-center justify-center w-[56px] h-[38px] md:w-[76px] md:h-[51px] rounded-[10px] md:rounded-xl text-[12px] md:text-[14px] font-bold border bg-slate-100 text-slate-500 border-black/[.07]">
            전체
          </span>
          <span className="block mt-1.5 text-[11.5px] md:text-[13.5px] font-medium tracking-[-0.02em] text-slate-900">전체</span>
        </Link>

        {topCountries.map((country) => {
          const flag = flagSrc(country.name);
          return (
            <Link key={country.id} to={`/country/${getCountrySlug(country)}`} className="flex-none w-[56px] md:w-[76px] text-center group">
              {flag ? (
                // 칸을 국기와 같은 3:2 로 두면 잘리지도, 빈자리가 남지도 않는다
                <span className="block w-[56px] h-[38px] md:w-[76px] md:h-[51px] rounded-[10px] md:rounded-xl border border-black/[.07] overflow-hidden transition-[box-shadow] group-hover:ring-2 group-hover:ring-slate-900">
                  <img src={flag} alt="" width={76} height={51} loading="lazy" className="w-full h-full object-cover" />
                </span>
              ) : (
                <span className="flex items-center justify-center w-[56px] h-[38px] md:w-[76px] md:h-[51px] rounded-[10px] md:rounded-xl bg-slate-100 text-[12px] md:text-[14px] font-bold text-slate-500 border border-black/[.07] group-hover:ring-2 group-hover:ring-slate-900">
                  {country.name.slice(0, 2)}
                </span>
              )}
              <span className="block mt-1.5 text-[11.5px] md:text-[13.5px] font-medium tracking-[-0.02em] text-slate-900 truncate">
                {country.name}
              </span>
            </Link>
          );
        })}
      </div>

      {/* 할인코드 — 판매처마다 흩어진 코드를 홈에서 바로 보여 준다 */}
      {coupons.length > 0 && (
        <section className="pb-6">
          <div className="px-5 md:px-6 flex items-baseline justify-between mb-3">
            <h2 className="text-[17px] md:text-[20px] font-bold tracking-[-0.035em] text-slate-900">지금 쓸 수 있는 할인코드</h2>
            <Link to="/coupons" className="text-[12.5px] md:text-sm text-slate-400 hover:text-brand transition-colors">
              전체 {coupons.length}개 &rsaquo;
            </Link>
          </div>
          <div className="flex gap-2.5 md:gap-3 overflow-x-auto hide-scrollbar px-5 md:px-6">
            {coupons.slice(0, 8).map((coupon) => {
              const logo = partnerLogoSrc(coupon.partner);
              return (
                <Link
                  key={coupon.id}
                  to="/coupons"
                  className="flex-none w-[210px] md:w-[240px] flex items-center gap-3 p-3 rounded-xl border border-slate-100 bg-gradient-to-br from-white to-blue-50/60 hover:border-brand/40 transition-colors"
                >
                  <span className="flex-none w-[54px] h-[54px] rounded-lg bg-brand-tint flex flex-col items-center justify-center">
                    {logo ? (
                      <img src={logo} alt="" width={20} height={20} className="w-5 h-5 rounded object-contain bg-white" />
                    ) : (
                      <span className="text-[9px] font-extrabold text-brand">{coupon.partner}</span>
                    )}
                    <span className="mt-0.5 text-[13px] font-extrabold text-brand leading-none truncate max-w-[50px]">
                      {formatDiscount(coupon.discount)}
                    </span>
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[11.5px] font-medium text-slate-400">{coupon.partner}</span>
                    <span className="block text-[13px] font-bold text-slate-900 leading-snug line-clamp-2">{coupon.label}</span>
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* 판매처 띠 */}
      <div className="px-5 md:px-6 pb-6">
        <div className="relative overflow-hidden rounded-[10px] md:rounded-xl bg-gradient-to-r from-brand to-[#3470F5] px-[18px] md:px-11 py-[18px] md:py-7">
          <div className="absolute -right-6 -top-7 w-[118px] h-[118px] md:w-[290px] md:h-[290px] md:-right-16 md:-top-20 rounded-full bg-white/[.08]" />
          {/* 넓은 화면에서는 글과 로고를 좌우로 벌린다. 세로로 쌓으면 오른쪽이 비어 띠가 쓸데없이 두꺼워진다. */}
          <div className="relative md:flex md:items-center md:justify-between md:gap-8">
            <div className="text-base md:text-[26px] font-bold tracking-[-0.035em] text-white">7개 판매처, 한 번에 비교</div>
            <div className="mt-3 md:mt-0 flex gap-2 md:gap-2.5">
              {PARTNER_STRIP.map((name) => {
                const src = partnerLogoSrc(name);
                return src ? (
                  <img
                    key={name}
                    src={src}
                    alt={name}
                    width={38}
                    height={38}
                    loading="lazy"
                    className="w-[26px] h-[26px] md:w-[38px] md:h-[38px] rounded-md md:rounded-[9px] object-contain bg-white"
                  />
                ) : null;
              })}
            </div>
          </div>
        </div>
      </div>

      {/* 주간 인기 */}
      <section className="px-5 md:px-6">
        <div className="flex items-baseline justify-between mb-3.5">
          <h2 className="text-[19px] md:text-[22px] font-bold tracking-[-0.035em] text-slate-900">주간 인기</h2>
          <Link to="/products" className="text-[12.5px] md:text-sm text-slate-400 hover:text-brand transition-colors">
            전체 {items.length}개 &rsaquo;
          </Link>
        </div>

        {loading ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-x-[11px] gap-y-6 md:gap-x-5 md:gap-y-[34px] lg:gap-x-4 lg:gap-y-8">
            {[0, 1, 2, 3, 4].map((i) => (
              <ProductCardSkeleton key={i} dense />
            ))}
          </div>
        ) : popularProducts.length === 0 ? (
          <div className="py-8 text-sm text-slate-400">보여 드릴 인기 상품이 없습니다.</div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-x-[11px] gap-y-6 md:gap-x-5 md:gap-y-[34px] lg:gap-x-4 lg:gap-y-8">
            {popularProducts.map((product) => (
              <ProductCard key={product.id} product={product} countryName={countryNameById.get(product.countryId)} dense />
            ))}
          </div>
        )}
      </section>

      {/* 주제별 줄 */}
      {themedRows.length > 0 && (
        <>
          <div className="h-2.5 bg-slate-100 mt-8" />
          {themedRows.map((row) => (
            <ProductRow key={row.key} title={row.title} moreTo={row.moreTo} products={row.products} countryNameById={countryNameById} />
          ))}
        </>
      )}

      {/* 인기 여행지역 + 카테고리 — 넓은 화면에서는 위 상품 5칸 격자에 맞춰 3칸 + 2칸으로 나란히 둔다 (타일 폭 = 상품 카드 폭) */}
      {(topRegions.length > 0 || homeCategories.length > 0) && (
        <>
          <div className="h-2.5 bg-slate-100 mt-8" />
          <section className="px-5 md:px-6 pt-5 lg:grid lg:grid-cols-5 lg:gap-x-4 lg:items-start">
            {topRegions.length > 0 && (
            <div className="lg:col-span-3">
              <h2 className="text-[19px] md:text-[22px] font-bold tracking-[-0.035em] text-slate-900 mb-3.5">인기 여행지역</h2>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-x-2.5 gap-y-3 lg:gap-x-4 lg:gap-y-4">
                {topRegions.map((region) => (
                  <Link
                    key={region.name}
                    to={`/region/${getRegionSlug(region.name)}`}
                    className="relative block overflow-hidden rounded-[10px] md:rounded-xl aspect-[16/10] lg:aspect-[14/13] bg-slate-100 group"
                  >
                    {region.image && (
                      <img
                        src={region.image}
                        alt=""
                        loading="lazy"
                        className="absolute inset-0 w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                      />
                    )}
                    {/* 어떤 사진이 와도 글씨가 읽히도록 아래쪽을 어둡게 깐다 */}
                    <span className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-transparent" />
                    <span className="absolute left-3 bottom-2.5 right-3">
                      <span className="block text-[15px] md:text-[17px] font-bold tracking-[-0.03em] text-white drop-shadow-sm truncate">
                        {region.name}
                      </span>
                      <span className="block text-[11.5px] md:text-xs font-medium text-white/75">{region.count}개</span>
                    </span>
                  </Link>
                ))}
              </div>
            </div>
            )}

            {homeCategories.length > 0 && (
            <div className="mt-7 lg:mt-0 lg:col-span-2">
              {/* 좁은 화면에서는 두 묶음 사이를 회색 띠로 끊는다 */}
              <div className="h-2.5 bg-slate-100 -mx-5 md:-mx-6 mb-5 lg:hidden" />
              <h2 className="text-[19px] md:text-[22px] font-bold tracking-[-0.035em] text-slate-900 mb-3.5">카테고리</h2>
              <div className="grid grid-cols-4 lg:grid-cols-2 gap-x-2.5 gap-y-4 lg:gap-x-4">
                {homeCategories.map((category) => (
                  <CategoryTile
                    key={category.id}
                    to={`/category/${category.id}`}
                    name={category.name}
                    count={category.productCount}
                  />
                ))}
              </div>
            </div>
            )}
          </section>
        </>
      )}

      {/* 최근 본 상품 — 본 적 없으면 줄 자체가 나오지 않는다 */}
      {recentProducts.length > 0 && (
        <>
          <div className="h-2.5 bg-slate-100 mt-7" />
          <section className="pt-5">
            <div className="px-5 md:px-6 flex items-baseline justify-between mb-3.5">
              <h2 className="text-[19px] md:text-[22px] font-bold tracking-[-0.035em] text-slate-900">최근 본 상품</h2>
              <button
                type="button"
                onClick={clearRecent}
                className="text-[12.5px] md:text-sm text-slate-400 hover:text-brand transition-colors"
              >
                기록 지우기
              </button>
            </div>
            <div className="flex gap-2.5 md:gap-4 overflow-x-auto hide-scrollbar px-5 md:px-6 pb-1">
              {recentProducts.map((product) => (
                <div key={product.id} className="w-[124px] md:w-[260px] lg:w-[218px] flex-none">
                  <ProductCard product={product} countryName={countryNameById.get(product.countryId)} dense />
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {/* 추천 상품 */}
      {recommendedProducts.length > 0 && (
        <>
          <div className="h-2.5 bg-slate-100 mt-7" />
          <section className="px-5 md:px-6 pt-5">
            <h2 className="text-[19px] md:text-[22px] font-bold tracking-[-0.035em] text-slate-900 mb-3.5">추천 상품</h2>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-x-[11px] gap-y-6 md:gap-x-5 md:gap-y-[34px] lg:gap-x-4 lg:gap-y-8 max-lg:[&>*:nth-child(n+5)]:hidden">
              {recommendedProducts.map((product) => (
                <ProductCard key={product.id} product={product} countryName={countryNameById.get(product.countryId)} dense />
              ))}
            </div>
          </section>
        </>
      )}

      <div className="px-6 pt-8 pb-10 flex justify-center">
        <Link to="/products" className="flex items-center gap-1 text-sm font-bold text-slate-500 hover:text-brand transition-colors">
          전체 상품 보기 <ChevronRight className="w-4 h-4" />
        </Link>
      </div>
        </>
      )}
    </div>
  );
}
