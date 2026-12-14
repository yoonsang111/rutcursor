import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

export interface HomeBannerSlide {
  key: string;
  to: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  /** 사진이 있으면 사진, 없으면 background 색을 깐다 */
  image?: string;
  background?: string;
}

/**
 * 홈 맨 위 큰 배너. 첫 화면이 검색창 하나뿐이면 허전해 보여서, 사진 한 장으로 분위기를 만든다.
 * 좌우로 밀어 넘길 수 있고(스크롤 스냅), 가만히 두면 5초마다 다음 장으로 넘어간다.
 */
export function HomeBanner({ slides }: { slides: HomeBannerSlide[] }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const pausedRef = useRef(false);

  // 손으로 넘겼을 때 아래 점을 맞춘다
  const onScroll = () => {
    const el = trackRef.current;
    if (!el) return;
    const next = Math.round(el.scrollLeft / el.clientWidth);
    if (next !== index) setIndex(next);
  };

  const goTo = (i: number) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  };

  useEffect(() => {
    if (slides.length < 2) return;
    const timer = window.setInterval(() => {
      if (pausedRef.current) return;
      goTo((index + 1) % slides.length);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [index, slides.length]);

  if (slides.length === 0) return null;

  return (
    <section
      className="px-5 md:px-6 pt-4"
      onMouseEnter={() => (pausedRef.current = true)}
      onMouseLeave={() => (pausedRef.current = false)}
      onTouchStart={() => (pausedRef.current = true)}
    >
      <div className="relative rounded-2xl overflow-hidden">
        <div
          ref={trackRef}
          onScroll={onScroll}
          className="flex overflow-x-auto snap-x snap-mandatory hide-scrollbar"
        >
          {slides.map((slide, i) => (
            <Link
              key={slide.key}
              to={slide.to}
              className="relative flex-none w-full snap-start aspect-[16/10] md:aspect-[1152/340]"
              style={{ background: slide.background || "#1e293b" }}
              aria-label={`${slide.title} — ${slide.subtitle}`}
            >
              {slide.image && (
                <img
                  src={slide.image}
                  alt=""
                  loading={i === 0 ? "eager" : "lazy"}
                  className="absolute inset-0 w-full h-full object-cover"
                />
              )}
              <span className="absolute inset-0 bg-gradient-to-t md:bg-gradient-to-r from-black/70 via-black/30 to-transparent" />
              <span className="absolute left-5 right-5 bottom-5 md:left-11 md:right-auto md:bottom-auto md:top-1/2 md:-translate-y-1/2 md:max-w-[520px]">
                <span className="inline-block px-2.5 py-1 rounded-full bg-white/20 backdrop-blur text-[11.5px] md:text-[13px] font-bold text-white">
                  {slide.eyebrow}
                </span>
                <span className="block mt-2 md:mt-3 text-[22px] md:text-[36px] font-extrabold leading-[1.25] tracking-[-0.04em] text-white whitespace-pre-line">
                  {slide.title}
                </span>
                <span className="block mt-1 md:mt-2 text-[13px] md:text-base font-medium text-white/80">{slide.subtitle}</span>
              </span>
            </Link>
          ))}
        </div>

        {slides.length > 1 && (
          <div className="absolute right-3 top-3 md:top-auto md:right-6 md:bottom-5 px-2.5 py-1 rounded-full bg-black/40 text-[11.5px] md:text-xs font-medium text-white tabular-nums">
            {index + 1} / {slides.length}
          </div>
        )}
      </div>

      {slides.length > 1 && (
        <div className="hidden md:flex justify-center gap-1.5 mt-3">
          {slides.map((slide, i) => (
            <button
              key={slide.key}
              type="button"
              onClick={() => goTo(i)}
              aria-label={`${i + 1}번째 배너`}
              className={`h-1.5 rounded-full transition-all ${i === index ? "w-5 bg-slate-900" : "w-1.5 bg-slate-300"}`}
            />
          ))}
        </div>
      )}
    </section>
  );
}
