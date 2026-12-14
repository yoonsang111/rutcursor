import React from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Menu, X, Search, TrendingUp, Plane, Heart, Ticket } from "lucide-react";

interface LayoutV2Props {
  children: React.ReactNode;
}

const NAV_LINKS = [
  { to: "/products", label: "전체 상품", icon: Search },
  { to: "/popular", label: "인기 상품", icon: TrendingUp },
  { to: "/coupons", label: "할인코드", icon: Ticket },
  { to: "/flights", label: "항공권", icon: Plane },
  { to: "/favorites", label: "찜한 상품", icon: Heart },
];

// 머리줄 바로가기 (예전 홈 맨 위 "투어·티켓 / 항공권" 탭 자리)
const HEADER_TABS = [
  { to: "/", label: "투어·티켓", match: (path: string) => path !== "/flights" && !path.startsWith("/coupons") },
  { to: "/flights", label: "항공권", match: (path: string) => path === "/flights" },
];

/** 머리줄 검색창. 어느 화면에서든 상품 검색으로 보낸다. */
function HeaderSearch({ className = "" }: { className?: string }) {
  const [keyword, setKeyword] = React.useState("");
  const navigate = useNavigate();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = keyword.trim();
    navigate(q ? `/products?q=${encodeURIComponent(q)}` : "/products");
    setKeyword("");
  };
  return (
    <form
      role="search"
      onSubmit={submit}
      className={`flex items-center gap-2 h-10 md:h-11 px-3.5 md:px-4 rounded-full bg-slate-100 focus-within:bg-white focus-within:ring-1 focus-within:ring-slate-300 transition-colors ${className}`}
    >
      <Search className="w-4 h-4 md:w-[18px] md:h-[18px] text-slate-400 flex-shrink-0" />
      <input
        value={keyword}
        onChange={(e) => setKeyword(e.target.value)}
        placeholder="가고싶은 여행지를 검색해보세요"
        aria-label="상품 검색"
        className="w-full min-w-0 bg-transparent text-[13.5px] md:text-sm outline-none placeholder:text-slate-400"
      />
    </form>
  );
}

const LayoutV2: React.FC<LayoutV2Props> = ({ children }) => {
  const location = useLocation();
  const [menuOpen, setMenuOpen] = React.useState(false);
  // 상품 목록은 자기 검색창이 있고, 항공권 화면에서는 상품 검색창이 항공권 검색과 헷갈려서 숨긴다
  const hideSearch = location.pathname === "/products" || location.pathname === "/flights";
  const menuRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    window.scrollTo(0, 0);
    setMenuOpen(false);
  }, [location.pathname]);

  React.useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // 본문 양옆 여백까지 전부 흰색. 구역은 회색 바탕이 아니라 h-2.5 회색 띠로만 끊는다.
  return (
    <div
      className="min-h-screen bg-white flex flex-col font-sans text-slate-900 selection:bg-blue-100 selection:text-brand"
      style={{ fontFamily: "'Pretendard Variable', Pretendard, sans-serif" }}
    >
      <header className="sticky top-0 z-50 bg-white/80 backdrop-blur-xl border-b border-white/20 shadow-[0_4px_30px_rgba(0,0,0,0.03)]">
        <div className="max-w-[1200px] mx-auto px-5 md:px-6 h-14 md:h-20 flex items-center justify-between gap-4 md:gap-8">
          <Link to="/" className="flex items-center relative z-10" aria-label="TourStream 홈">
            {/* 로고는 화면 최상단이라 지연 로딩하면 잠깐 비어 보인다. eager + 높은 우선순위로 받는다. */}
            <img
              src="/logo-wordmark.png"
              alt="TourStream"
              width={600}
              height={138}
              loading="eager"
              decoding="async"
              fetchPriority="high"
              className="h-7 md:h-8 w-auto"
            />
          </Link>

          {/* 넓은 화면: 로고 옆에 검색창 */}
          {!hideSearch && <HeaderSearch className="hidden md:flex flex-1 max-w-[460px]" />}

          <nav className="flex items-center gap-0.5 md:gap-1 ml-auto">
            {HEADER_TABS.map(({ to, label, match }) => {
              const active = match(location.pathname);
              return (
                <Link
                  key={to}
                  to={to}
                  aria-current={active ? "page" : undefined}
                  className={`px-2.5 md:px-3 h-9 flex items-center rounded-full text-[14px] md:text-[15px] font-bold tracking-[-0.03em] transition-colors ${
                    active ? "text-slate-900" : "text-slate-400 hover:text-slate-700"
                  }`}
                >
                  {label}
                </Link>
              );
            })}
          </nav>

          <div className="relative -mr-2 md:mr-0" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="메뉴 열기"
              className="w-11 h-11 flex items-center justify-center text-slate-600 hover:bg-slate-100 rounded-full transition-colors"
            >
              {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            {menuOpen && (
              <div className="absolute top-full right-0 mt-2 w-48 bg-white rounded-2xl shadow-xl border border-slate-100 py-2 z-50">
                {NAV_LINKS.map(({ to, label, icon: Icon }) => (
                  <Link
                    key={to}
                    to={to}
                    className="flex items-center gap-2.5 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 hover:text-brand transition-colors"
                  >
                    <Icon className="w-4 h-4" />
                    {label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 좁은 화면: 검색창을 머리줄 둘째 줄에 */}
        {!hideSearch && (
          <div className="md:hidden px-5 pb-2.5">
            <HeaderSearch />
          </div>
        )}
      </header>

      <main className="flex-1 w-full mx-auto pb-20">{children}</main>

      <footer className="bg-white border-t border-slate-100/80 pt-12 pb-12 mt-auto">
        <div className="max-w-[1200px] mx-auto px-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-8">
            <div className="space-y-6">
              <img src="/logo-wordmark.png" alt="TourStream" width={600} height={138} loading="lazy" decoding="async" className="h-6 w-auto" />
              <div className="text-[13px] text-slate-500 space-y-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-semibold text-slate-700">주식회사 알유티</span>
                  <span className="w-[1px] h-3 bg-slate-300 hidden sm:block" />
                  <span>대표자: 이윤상</span>
                  <span className="w-[1px] h-3 bg-slate-300 hidden sm:block" />
                  <span>사업자등록번호: 885-81-03412</span>
                </div>
                <p>주소: 인천광역시 남동구 논고개로 123번길 45, 4층 403-P35호(논현동)</p>
              </div>
              <div className="flex items-center gap-4 text-[13px] font-semibold">
                <Link to="/terms" className="text-slate-500 hover:text-brand transition-colors">
                  이용약관
                </Link>
                <Link to="/privacy" className="text-slate-500 hover:text-brand transition-colors">
                  개인정보처리방침
                </Link>
              </div>
            </div>
            <div className="text-[13px] text-slate-400">
              <p>© 2026 TOURSTREAM Inc. All rights reserved.</p>
            </div>
          </div>
          <p className="mt-8 pt-6 border-t border-slate-100 text-[12px] text-slate-400">
            TourStream은 파트너사 링크를 통한 예약 시 일정액의 수수료를 받을 수 있습니다. 이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.
          </p>
        </div>
      </footer>
    </div>
  );
};

export default LayoutV2;
