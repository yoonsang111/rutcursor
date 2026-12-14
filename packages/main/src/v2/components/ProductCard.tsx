import React from "react";
import { Link } from "react-router-dom";
import { Star, Heart } from "lucide-react";
import { Product } from "../data";
import { priceSpread, won, partnerLogoSrc } from "../brand";
import { useFavorites } from "../hooks/useFavorites";

interface ProductCardProps {
  product: Product;
  countryName?: string;
  /** PC 한 줄 5개(홈)처럼 카드가 좁을 때: 넓은 화면에서 글자를 한 단계 줄인다 */
  dense?: boolean;
}

/**
 * 목록용 상품 카드. 사진(지역 꼬리표)이 위, 이름·별점·최저가·비교 판매처가 아래.
 */
export function ProductCard({ product, countryName, dense = false }: ProductCardProps) {
  const spread = priceSpread(product);
  const hasRating = product.rating > 0 && product.reviews > 0;
  // 사진 위 꼬리표: 지역이 있으면 지역, 없으면 나라
  const place = product.region || countryName || "";
  const { isFavorite, toggleFavorite } = useFavorites();
  const favorite = isFavorite(product.id);
  const sellers = product.partnerLinks.filter((l) => l.url && l.state !== "stopped");
  const logos = sellers.map((l) => ({ name: l.name, src: partnerLogoSrc(l.name) })).filter((l) => l.src);

  return (
    // 하트는 링크 '안'이 아니라 '옆'에 둔다. 링크 안에 버튼을 넣으면 눌렀을 때 상품 화면으로 넘어가 버린다.
    <div className="group relative">
      <Link to={`/product/${product.id}`} className="block">
        <div className="relative w-full aspect-[4/3] rounded-xl overflow-hidden bg-slate-100">
          <img
            src={product.image}
            alt={product.name}
            width={320}
            height={240}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
          />
          {place && (
            <span className="absolute left-2 bottom-2 max-w-[calc(100%-16px)] truncate px-2 py-[3px] rounded-md bg-black/45 backdrop-blur-[2px] text-[11px] font-semibold text-white">
              {place}
            </span>
          )}
        </div>

        <div className={`mt-2 text-[13.5px] md:text-[15px] ${dense ? "lg:text-[14px]" : ""} font-semibold leading-[1.4] tracking-[-0.03em] text-slate-900 line-clamp-2`}>
          {product.name}
        </div>

        {/* 제목·별점·가격은 붙여 둔다. 제목 높이를 2줄로 고정하면 한 줄짜리 제목 아래가 휑해져서 고정하지 않는다 */}
        {hasRating && (
          <div className="mt-0.5 flex items-center gap-1 text-[11.5px] md:text-xs text-slate-400">
            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
            <span className="font-semibold text-slate-700">{product.rating.toFixed(1)}</span>
            <span>({product.reviews.toLocaleString("ko-KR")})</span>
          </div>
        )}

        {/*
          값은 "최저 ○○원~" 하나만. 예전처럼 다른 판매처 값을 취소선·할인율로 보여 주면
          정가에서 깎아 주는 것처럼 읽혀서 뺐다. 판매처마다 최저 옵션가라 '~'를 붙인다.
        */}
        <div className="mt-0.5 flex items-baseline gap-1">
          {spread.low !== undefined ? (
            <>
              <span className="text-[12px] font-medium text-slate-500">최저</span>
              <span className={`text-[16.5px] md:text-[19px] ${dense ? "lg:text-[17px]" : ""} font-bold tracking-[-0.035em] text-slate-900`}>
                {won(spread.low)}~
              </span>
            </>
          ) : (
            <span className="text-[13px] font-medium text-slate-400">가격 비교하기</span>
          )}
        </div>

        {sellers.length > 0 && (
          <div className="mt-1 flex items-center gap-1.5">
            {logos.length > 0 && (
              <span className="flex flex-none">
                {logos.slice(0, 3).map((l, i) => (
                  <img
                    key={l.name}
                    src={l.src}
                    alt=""
                    width={18}
                    height={18}
                    className={`w-[18px] h-[18px] rounded-[5px] object-cover bg-white ring-[1.5px] ring-white ${i > 0 ? "-ml-1" : ""}`}
                  />
                ))}
              </span>
            )}
            <span className="min-w-0 truncate text-[11.5px] md:text-xs text-slate-500">{sellers.length}곳 비교</span>
          </div>
        )}
      </Link>

      <button
        type="button"
        onClick={() => toggleFavorite(product.id)}
        aria-pressed={favorite}
        aria-label={favorite ? `${product.name} 찜 빼기` : `${product.name} 찜하기`}
        title={favorite ? "찜 빼기" : "찜하기"}
        className="absolute right-0.5 top-0.5 w-11 h-11 flex items-center justify-center rounded-full text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        <Heart className={`w-[22px] h-[22px] drop-shadow ${favorite ? "fill-[#FF3B46] text-[#FF3B46]" : "fill-black/20"}`} />
      </button>
    </div>
  );
}

/** 데이터가 오기 전 자리를 잡아 두는 회색 카드 (도착 시 화면 밀림 방지) */
export function ProductCardSkeleton(_props: { dense?: boolean } = {}) {
  return (
    <div>
      <div className="w-full aspect-[4/3] rounded-xl bg-slate-100" />
      <div className="mt-2 h-[38px] md:h-[42px] rounded bg-slate-100" />
      <div className="mt-0.5 h-[17px] w-2/5 rounded bg-slate-100" />
      <div className="mt-0.5 h-[25px] w-1/2 rounded bg-slate-100" />
      <div className="mt-1 h-[18px] w-1/3 rounded bg-slate-100" />
    </div>
  );
}
