import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../utils/api";
import { Category, Country, Product } from "../data";
import { registerRegionEnglishNames } from "../utils/urlSlugs";

type RawPartnerLink = {
  partner?: string;
  url?: string;
  source?: string;
  price?: number | string;
  priceCurrency?: string;
  priceConditions?: string;
  priceDisplay?: string;
  availability?: { state?: string; checkedAt?: string; stale?: boolean; dates?: string[]; pax?: string[]; options?: string[] };
};

type RawProduct = {
  id?: string;
  name?: string;
  description?: string;
  categories?: string[];
  locations?: string[];
  partnerLinks?: RawPartnerLink[];
  images?: string[];
  tags?: string[];
  price?: number | string;
  minPrice?: number | string;
  salePrice?: number | string;
  rating?: number | string;
  reviewCount?: number | string;
  views?: number;
  recentViews7d?: number | string;
  recentViews30d?: number | string;
  isRecommended?: boolean;
  [key: string]: any;
};

type RawMainCategory = {
  id?: string;
  name?: string;
};

type RawSubCategory = {
  id?: string;
  name?: string;
  mainCategoryId?: string;
};

type RawCategoriesResponse = {
  mainCategories?: RawMainCategory[];
  subCategories?: RawSubCategory[];
};

type RawCountry = {
  id?: string;
  name?: string;
  image?: string;
};

type RawRegion = {
  id?: string;
  name?: string;
  countryId?: string;
  image?: string;
};

type RawLocationsResponse = {
  countries?: RawCountry[];
  regions?: RawRegion[];
};

type CachedV2Data = {
  items: Product[]; // 일반 목록·추천에 쓰는 상품 (모든 판매처 판매 중지 상품 제외)
  allItems: Product[]; // 상세 페이지용 (판매 중지 상품도 안내를 위해 포함)
  categories: Category[];
  countries: Country[];
  regionImageByKey: Record<string, string>;
  // 상품 목록 요청이 실패했나. 실패를 "상품 0개"로 다루면 모든 화면이 noindex·404 를 내보내서
  // (검색엔진 렌더러가 API 를 못 받은 순간 그 페이지가 색인에서 빠진다) 따로 알린다.
  failed: boolean;
};

const COUNTRY_IMAGE_MAP: Record<string, string> = {
  일본: "https://images.unsplash.com/photo-1540959733332-eab4deabeeaf?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080",
  프랑스: "https://images.unsplash.com/photo-1431274172761-fca41d930114?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080",
  태국: "https://images.unsplash.com/photo-1528181304800-259b08848526?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080",
  베트남: "https://images.unsplash.com/photo-1528127269322-539801943592?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080",
  한국: "https://images.unsplash.com/photo-1538485399081-7191377e8241?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080",
  대만: "https://images.unsplash.com/photo-1531581141141-1f88f63a9dbf?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080",
  홍콩: "https://images.unsplash.com/photo-1506973035872-a4f23ef7b97e?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080",
  싱가포르: "https://images.unsplash.com/photo-1525625293386-3f8f99389edd?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080",
  미국: "https://images.unsplash.com/photo-1491557345352-5929e343eb89?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080",
  이탈리아: "https://images.unsplash.com/photo-1516483638261-f4dbaf036963?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080",
};
const COUNTRY_ENGLISH_MAP: Record<string, string> = {
  일본: "Japan",
  프랑스: "France",
  태국: "Thailand",
  베트남: "Vietnam",
  한국: "Korea",
  대만: "Taiwan",
  홍콩: "Hong Kong",
  싱가포르: "Singapore",
  미국: "United States",
  이탈리아: "Italy",
};
const COUNTRY_NAME_CANDIDATES = new Set([
  "일본",
  "프랑스",
  "태국",
  "베트남",
  "한국",
  "대만",
  "홍콩",
  "싱가포르",
  "미국",
  "이탈리아",
  "중국",
  "마카오",
]);

const DEFAULT_IMAGE =
  "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080";
const DEFAULT_COUNTRY_IMAGE =
  "https://images.unsplash.com/photo-1469474968028-56623f02e42e?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080";

// 캐시가 이 시간(ms)보다 오래되면, 캐시를 먼저 보여준 뒤 백그라운드에서 최신 데이터로 조용히 갱신한다.
// (없으면 세션 내내 최초 로드 시점 데이터만 계속 보여주게 됨 - 어드민에서 상품을 바꿔도 새로고침 전까진 안 보이는 문제)
const STALE_MS = 30_000;

let cachedData: CachedV2Data | null = null;
let cachedAt = 0;
let inflightPromise: Promise<CachedV2Data> | null = null;

function normalizeName(value?: string) {
  return (value || "").trim().toLowerCase().replace(/\s+/g, "");
}

function hashString(value: string) {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

function slugify(value?: string) {
  const source = (value || "").trim().toLowerCase();
  const cleaned = source
    .normalize("NFKC")
    .replace(/[^a-z0-9ㄱ-ㅎㅏ-ㅣ가-힣\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
  if (cleaned) return cleaned;
  if (source) return `id-${hashString(source)}`;
  return "unknown";
}

function inferCategoryIconName(name: string) {
  if (name.includes("티켓") || name.includes("패스")) return "Ticket";
  if (name.includes("투어")) return "Map";
  if (name.includes("액티비티")) return "PersonStanding";
  if (name.includes("해양") || name.includes("수중")) return "Waves";
  if (name.includes("클래스")) return "BookOpen";
  if (name.includes("스파") || name.includes("마사지")) return "Flower2";
  return "Tag";
}

function buildCategories(raw: RawCategoriesResponse): {
  categories: Category[];
  mainNameToId: Map<string, string>;
  subNameToMainId: Map<string, string>;
} {
  const mains = Array.isArray(raw.mainCategories) ? raw.mainCategories : [];
  const subs = Array.isArray(raw.subCategories) ? raw.subCategories : [];

  const categories: Category[] = mains
    .filter((main) => (main.name || "").trim() !== "")
    .map((main) => {
      const id = (main.id || "").trim() || slugify(main.name);
      const name = (main.name || "").trim() || "미분류";
      return { id, name, iconName: inferCategoryIconName(name) };
    });

  const mainNameToId = new Map<string, string>();
  categories.forEach((cat) => mainNameToId.set(normalizeName(cat.name), cat.id));

  const subNameToMainId = new Map<string, string>();
  subs.forEach((sub) => {
    const subName = normalizeName(sub.name);
    if (!subName) return;
    const mappedMainId = (sub.mainCategoryId || "").trim();
    if (mappedMainId) subNameToMainId.set(subName, mappedMainId);
  });

  return { categories, mainNameToId, subNameToMainId };
}

function deriveCategoriesFromProducts(products: RawProduct[]) {
  const counts = new Map<string, number>();
  products.forEach((product) => {
    const categories = Array.isArray(product.categories) ? product.categories : [];
    categories.forEach((category) => {
      const name = String(category || "").trim();
      if (!name) return;
      counts.set(name, (counts.get(name) || 0) + 1);
    });
  });

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([name]) => ({
      id: slugify(name),
      name,
      iconName: inferCategoryIconName(name),
    })) satisfies Category[];
}

function buildCountries(raw: RawLocationsResponse): {
  countries: Country[];
  countryNameToId: Map<string, string>;
  regionNameToCountryId: Map<string, string>;
  regionsByCountryId: Map<string, string[]>;
  regionImageByKey: Record<string, string>;
} {
  const rawCountries = Array.isArray(raw.countries) ? raw.countries : [];
  const rawRegions = Array.isArray(raw.regions) ? raw.regions : [];

  const countries: Country[] = rawCountries
    .filter((country) => (country.name || "").trim() !== "")
    .map((country) => {
      const name = (country.name || "").trim();
      const id = (country.id || "").trim() || slugify(name);
      const regions = rawRegions
        .filter((region) => ((region.countryId || "").trim() || "") === id)
        .map((region) => (region.name || "").trim())
        .filter(Boolean);

      return {
        id,
        name,
        englishName: COUNTRY_ENGLISH_MAP[name] || name,
        image: (country.image || "").trim() || COUNTRY_IMAGE_MAP[name] || DEFAULT_COUNTRY_IMAGE,
        regionCount: regions.length,
        productCount: 0,
        regions,
      };
    });

  const countryNameToId = new Map<string, string>();
  countries.forEach((country) => countryNameToId.set(normalizeName(country.name), country.id));

  const regionNameToCountryId = new Map<string, string>();
  rawRegions.forEach((region) => {
    const regionName = normalizeName(region.name);
    if (!regionName) return;
    const countryId = (region.countryId || "").trim();
    if (countryId) regionNameToCountryId.set(regionName, countryId);
  });

  const regionsByCountryId = new Map<string, string[]>();
  countries.forEach((country) => {
    regionsByCountryId.set(country.id, country.regions);
  });

  const regionImageByKey: Record<string, string> = {};
  rawRegions.forEach((region) => {
    const countryId = (region.countryId || "").trim();
    const regionName = (region.name || "").trim();
    const regionImage = (region.image || "").trim();
    if (!countryId || !regionName || !regionImage) return;
    regionImageByKey[`${countryId}::${normalizeName(regionName)}`] = regionImage;
  });

  // 관리자에 입력한 영어 이름을 주소 만드는 쪽에 넘긴다. 없으면 slugMap.json 이 받아 준다.
  registerRegionEnglishNames(
    rawRegions
      .map((region) => [(region.name || "").trim(), String((region as { englishName?: string }).englishName || "").trim()])
      .filter((pair): pair is [string, string] => Boolean(pair[0] && pair[1])),
  );

  return { countries, countryNameToId, regionNameToCountryId, regionsByCountryId, regionImageByKey };
}

function deriveCountriesFromProducts(products: RawProduct[]) {
  const regionsByCountry = new Map<string, Set<string>>();
  const countryOrder: string[] = [];

  products.forEach((product) => {
    const locations = (Array.isArray(product.locations) ? product.locations : []).map((loc) => String(loc || "").trim()).filter(Boolean);
    if (locations.length === 0) return;

    let countryName = locations[0];
    if (!COUNTRY_NAME_CANDIDATES.has(countryName)) {
      const foundCountry = locations.find((loc) => COUNTRY_NAME_CANDIDATES.has(loc));
      if (foundCountry) countryName = foundCountry;
    }

    if (!regionsByCountry.has(countryName)) {
      regionsByCountry.set(countryName, new Set());
      countryOrder.push(countryName);
    }

    const countryRegions = regionsByCountry.get(countryName)!;
    locations
      .filter((loc) => loc !== countryName)
      .forEach((region) => countryRegions.add(region));
  });

  return countryOrder.map((countryName) => {
    const id = slugify(countryName);
    const regions = Array.from(regionsByCountry.get(countryName) || []);
    return {
      id,
      name: countryName,
      englishName: COUNTRY_ENGLISH_MAP[countryName] || countryName,
      image: COUNTRY_IMAGE_MAP[countryName] || DEFAULT_COUNTRY_IMAGE,
      regionCount: regions.length,
      productCount: 0,
      regions,
    };
  }) satisfies Country[];
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const numeric = Number(value.replace(/[^\d.-]/g, ""));
    if (Number.isFinite(numeric)) return numeric;
  }
  return null;
}

function inferImage(raw: RawProduct): string {
  if (Array.isArray(raw.images)) {
    const found = raw.images.find((img) => typeof img === "string" && img.trim() !== "");
    if (found) return found;
  }
  if (typeof raw.image === "string" && raw.image.trim() !== "") return raw.image;
  return DEFAULT_IMAGE;
}

const PARTNER_STATES = ["available", "partial", "stopped", "unknown"] as const;
type PartnerState = (typeof PARTNER_STATES)[number];

// 가격 비교·최저가에 쓰는 가격: 0보다 크고 원화(통화가 비어 있는 예전 가격은 원화로 등록됨)인 것만
function comparablePrice(link: RawPartnerLink): number | undefined {
  const price = toNumber(link.price);
  if (price === null || price <= 0) return undefined;
  const currency = (link.priceCurrency || "KRW").toUpperCase();
  return currency === "KRW" ? price : undefined;
}

function inferPartners(raw: RawProduct, fallbackUrl: string): Product["partnerLinks"] {
  const links = Array.isArray(raw.partnerLinks) ? raw.partnerLinks : [];
  const partners = links
    .map((link) => {
      const url = typeof link.url === "string" ? link.url.trim() : "";
      const price = comparablePrice(link);
      const foreign = toNumber(link.price);
      const a = link.availability || {};
      const state: PartnerState = PARTNER_STATES.includes(a.state as PartnerState) ? (a.state as PartnerState) : "unknown";
      const soldOut = [...(a.dates || []), ...(a.pax || []), ...(a.options || [])].filter(Boolean).join(" · ");
      return {
        name: (link.partner || "").trim() || "파트너",
        url,
        price,
        // 원화가 아닌 가격은 비교하지 않고 통화와 함께 그대로 보여 줌
        priceDisplay: price !== undefined && typeof link.priceDisplay === "string" && link.priceDisplay.trim() ? link.priceDisplay.trim().replace(/원\s*~$/, "원부터")
          : price === undefined && foreign !== null && foreign > 0 && link.priceCurrency ? `${link.priceCurrency.toUpperCase()} ${foreign.toLocaleString()}부터` : undefined,
        priceNote: typeof link.priceConditions === "string" && link.priceConditions.trim() ? link.priceConditions.trim() : undefined,
        state,
        checkedAt: typeof a.checkedAt === "string" ? a.checkedAt : undefined,
        stale: Boolean(a.stale),
        soldOutNote: state === "partial" && soldOut ? soldOut : undefined,
      };
    })
    // 예약 주소가 있는 판매처 + 판매 중지가 확인된 판매처(버튼을 막고 '판매 중지'로 보여 줌)
    .filter((p) => p.url !== "" || p.state === "stopped");

  // 판매처 정보가 아예 없는 예전 상품만 공식 링크로 대신한다 (모두 판매 중지된 상품은 대신 링크로 보내지 않음)
  if (partners.length === 0) return [{ name: "공식 링크", url: fallbackUrl }];

  // 예약할 수 있는 판매처 먼저: 가격 있는 곳은 가격 순, 가격 모르는 곳은 뒤, 판매 중지는 맨 뒤
  const open = partners.filter((p) => p.state !== "stopped");
  const priced = open.filter((p) => p.price !== undefined).sort((a, b) => a.price! - b.price!);
  const unpriced = open.filter((p) => p.price === undefined);
  return [...priced, ...unpriced, ...partners.filter((p) => p.state === "stopped")];
}

function inferPartnerMinPrice(links: RawPartnerLink[] | undefined): number | null {
  if (!Array.isArray(links)) return null;
  const prices = links
    .filter((link) => typeof link.url === "string" && link.url.trim() !== "") // 판매 중지 판매처(주소 없음) 가격은 빼고
    .map(comparablePrice)
    .filter((price): price is number => price !== undefined);
  if (prices.length === 0) return null;
  return Math.min(...prices);
}

function dedupeProducts(items: Product[]) {
  const bestByKey = new Map<string, Product>();

  items.forEach((item) => {
    const key = [
      normalizeName(item.name),
      normalizeName(item.categoryId),
      normalizeName(item.countryId),
      normalizeName(item.region),
      normalizeName(item.partnerLinks[0]?.url || item.url),
    ].join("|");

    const existing = bestByKey.get(key);
    if (!existing) {
      bestByKey.set(key, item);
      return;
    }

    const itemScore = Number(item.popularityScore || 0);
    const existingScore = Number(existing.popularityScore || 0);
    if (itemScore > existingScore || (itemScore === existingScore && item.views > existing.views)) {
      bestByKey.set(key, item);
    }
  });

  return Array.from(bestByKey.values());
}

function inferCategoryId(
  categories: string[],
  mainNameToId: Map<string, string>,
  subNameToMainId: Map<string, string>,
  fallbackCategoryId: string,
) {
  for (const category of categories) {
    const normalized = normalizeName(category);
    if (!normalized) continue;
    if (mainNameToId.has(normalized)) return mainNameToId.get(normalized)!;
    if (subNameToMainId.has(normalized)) return subNameToMainId.get(normalized)!;
  }
  return fallbackCategoryId;
}

function inferCountryId(
  locations: string[],
  countryNameToId: Map<string, string>,
  regionNameToCountryId: Map<string, string>,
  fallbackCountryId: string,
) {
  for (const location of locations) {
    const normalized = normalizeName(location);
    if (!normalized) continue;
    if (countryNameToId.has(normalized)) return countryNameToId.get(normalized)!;
    if (regionNameToCountryId.has(normalized)) return regionNameToCountryId.get(normalized)!;
  }
  return fallbackCountryId;
}

function inferRegion(locations: string[], countryId: string, regionsByCountryId: Map<string, string[]>) {
  const regions = regionsByCountryId.get(countryId) || [];
  for (const location of locations) {
    if (regions.includes(location)) return location;
  }
  if (regions.length > 0) return regions[0];
  return locations.find((loc) => (loc || "").trim() !== "") || "미정";
}

function toV2Product(
  raw: RawProduct,
  mainNameToId: Map<string, string>,
  subNameToMainId: Map<string, string>,
  fallbackCategoryId: string,
  countryNameToId: Map<string, string>,
  regionNameToCountryId: Map<string, string>,
  fallbackCountryId: string,
  regionsByCountryId: Map<string, string[]>,
): Product {
  const id = String(raw.id || `p-${Math.random().toString(36).slice(2, 9)}`);
  const locations = (Array.isArray(raw.locations) ? raw.locations : []).map((loc) => String(loc || "").trim()).filter(Boolean);
  const categories = (Array.isArray(raw.categories) ? raw.categories : []).map((cat) => String(cat || "").trim()).filter(Boolean);
  const fallbackUrl = raw.partnerLinks?.find((link) => link?.url)?.url || "https://tourstream.kr";
  const countryId = inferCountryId(locations, countryNameToId, regionNameToCountryId, fallbackCountryId);
  const categoryId = inferCategoryId(categories, mainNameToId, subNameToMainId, fallbackCategoryId);
  const views = Math.max(0, Number(raw.views || 0));
  const recentViews7d = Math.max(0, Number(raw.recentViews7d || 0));
  const recentViews30d = Math.max(0, Number(raw.recentViews30d || 0));
  const popularityScore = views + recentViews30d * 3 + recentViews7d * 5;

  return {
    id,
    name: raw.name || "이름 없는 상품",
    description: raw.description || "상품 설명이 없습니다.",
    countryId,
    region: inferRegion(locations, countryId, regionsByCountryId),
    categoryId,
    // 가격 = 판매처의 원화 가격 중 최저 (상품 칸의 예전 가격은 쓰지 않음 — 통화·확인 시각이 없는 값). 없으면 0 = '판매처에서 확인'
    price: inferPartnerMinPrice(raw.partnerLinks) ?? 0,
    views,
    recentViews7d,
    recentViews30d,
    popularityScore,
    rating: Math.max(0, toNumber(raw.rating) || 0),
    reviews: Math.max(0, toNumber(raw.reviewCount) || 0),
    image: inferImage(raw),
    url: fallbackUrl,
    partnerLinks: inferPartners(raw, fallbackUrl),
    tags: (Array.isArray(raw.tags) ? raw.tags : []).map((tag) => String(tag || "").trim()).filter(Boolean),
    isPopular: popularityScore >= 20 || Boolean(raw.isRecommended),
    isRecommended: Boolean(raw.isRecommended),
    bookable: raw.bookable === "none" ? "none" : raw.bookable === "available" ? "available" : "unknown",
  };
}

async function runV2ProductsFetch(): Promise<CachedV2Data> {
  const [productsResult, categoriesResult, locationsResult] = await Promise.allSettled([
    api.getProducts(),
    api.getCategories(),
    api.getLocations(),
  ]);

  // 공개 API는 '공개' 상품만 보낸다 (초안·숨김은 오지 않음). 예전 서버 호환으로 isAvailable도 한 번 더 거른다
  const rawProducts =
    productsResult.status === "fulfilled" && Array.isArray(productsResult.value)
      ? (productsResult.value as RawProduct[]).filter((p) => p.isAvailable !== false)
      : [];

  const rawCategories =
    categoriesResult.status === "fulfilled"
      ? (categoriesResult.value as RawCategoriesResponse)
      : ({ mainCategories: [], subCategories: [] } as RawCategoriesResponse);

  const rawLocations =
    locationsResult.status === "fulfilled"
      ? (locationsResult.value as RawLocationsResponse)
      : ({ countries: [], regions: [] } as RawLocationsResponse);

  const { categories, mainNameToId, subNameToMainId } = buildCategories(rawCategories);
  const { countries, countryNameToId, regionNameToCountryId, regionsByCountryId, regionImageByKey } = buildCountries(rawLocations);

  const finalCategories = categories.length > 0 ? categories : deriveCategoriesFromProducts(rawProducts);
  const finalCountries = countries.length > 0 ? countries : deriveCountriesFromProducts(rawProducts);

  const finalMainNameToId =
    categories.length > 0
      ? mainNameToId
      : new Map<string, string>(finalCategories.map((category) => [normalizeName(category.name), category.id]));

  const finalCountryNameToId =
    countries.length > 0
      ? countryNameToId
      : new Map<string, string>(finalCountries.map((country) => [normalizeName(country.name), country.id]));

  const finalRegionNameToCountryId =
    countries.length > 0
      ? regionNameToCountryId
      : new Map<string, string>(
          finalCountries.flatMap((country) => country.regions.map((region) => [normalizeName(region), country.id] as [string, string])),
        );

  const finalRegionsByCountryId =
    countries.length > 0
      ? regionsByCountryId
      : new Map<string, string[]>(finalCountries.map((country) => [country.id, country.regions]));

  const fallbackCategoryId = finalCategories[0]?.id || "uncategorized";
  // 국가를 못 찾았을 때 목록의 첫 국가로 넣으면 엉뚱한 나라로 분류된다.
  // (locations가 '기타'인 상품들이 전부 베트남으로 잡혀 구글 검색결과 빵부스러기에
  //  "tourstream.kr › 베트남"으로 노출되던 문제) 모르면 비워두는 편이 맞다.
  const fallbackCountryId = "";

  const mappedItems = rawProducts.map((raw) =>
    toV2Product(
      raw,
      finalMainNameToId,
      subNameToMainId,
      fallbackCategoryId,
      finalCountryNameToId,
      finalRegionNameToCountryId,
      fallbackCountryId,
      finalRegionsByCountryId,
    ),
  );

  const allItems = dedupeProducts(mappedItems);
  // 모든 판매처의 판매 중지가 확인된 상품은 일반 목록·추천·개수에서 뺀다 (상세 주소는 안내용으로 allItems에 남김)
  const listable = mappedItems.filter((item) => item.bookable !== "none");
  const adminProductCountByCountryId = listable.reduce((acc, item) => {
    acc.set(item.countryId, (acc.get(item.countryId) || 0) + 1);
    return acc;
  }, new Map<string, number>());

  const items = allItems.filter((item) => item.bookable !== "none");
  const countriesWithCounts = finalCountries.map((country) => ({
    ...country,
    productCount: adminProductCountByCountryId.get(country.id) || 0,
  }));

  const failed = productsResult.status !== "fulfilled" || !Array.isArray(productsResult.value);
  return { items, allItems, categories: finalCategories, countries: countriesWithCounts, regionImageByKey, failed };
}

function fetchFreshV2Products(): Promise<CachedV2Data> {
  if (!inflightPromise) {
    inflightPromise = runV2ProductsFetch().then(
      (result) => {
        // 실패한 결과(빈 목록)는 저장하지 않는다. 저장하면 다음 화면들도 "상품 없음"으로 판단한다
        if (result.failed) {
          inflightPromise = null;
          return result;
        }
        cachedData = result;
        cachedAt = Date.now();
        inflightPromise = null;
        return result;
      },
      (error) => {
        inflightPromise = null; // 실패해도 다음 시도(탭 복귀·재연결)가 다시 받게
        throw error;
      },
    );
  }
  return inflightPromise;
}

export function useV2Products() {
  const [items, setItems] = useState<Product[]>(cachedData?.items || []);
  const [allItems, setAllItems] = useState<Product[]>(cachedData?.allItems || []);
  const [categories, setCategories] = useState<Category[]>(cachedData?.categories || []);
  const [countries, setCountries] = useState<Country[]>(cachedData?.countries || []);
  const [regionImageByKey, setRegionImageByKey] = useState<Record<string, string>>(cachedData?.regionImageByKey || {});
  const [loading, setLoading] = useState(!cachedData);

  const incrementProductView = useCallback(async (id: string) => {
    const result = await api.incrementProductView(id);
    const nextViews = Math.max(0, Number(result?.views || 0));
    const nextRecent7d = Math.max(0, Number(result?.recentViews7d || 0));
    const nextRecent30d = Math.max(0, Number(result?.recentViews30d || 0));
    const nextPopularity = nextViews + nextRecent30d * 3 + nextRecent7d * 5;
    if (!nextViews) return;

    const bump = (item: Product) =>
      item.id === id
        ? {
            ...item,
            views: nextViews,
            recentViews7d: nextRecent7d,
            recentViews30d: nextRecent30d,
            popularityScore: nextPopularity,
            isPopular: item.isRecommended || nextPopularity >= 20,
          }
        : item;
    setItems((prev) => prev.map(bump));
    setAllItems((prev) => prev.map(bump));
    if (cachedData) {
      cachedData = { ...cachedData, items: cachedData.items.map(bump), allItems: cachedData.allItems.map(bump) };
    }
  }, []);

  const applyResult = useCallback((result: CachedV2Data) => {
    setItems(result.items);
    setAllItems(result.allItems);
    setCategories(result.categories);
    setCountries(result.countries);
    setRegionImageByKey(result.regionImageByKey);
  }, []);

  const refreshIfStale = useCallback(() => {
    if (Date.now() - cachedAt > STALE_MS) {
      fetchFreshV2Products()
        .then((result) => {
          if (!result.failed) applyResult(result);
        })
        .catch(() => {});
    }
  }, [applyResult]);

  // 탭으로 돌아오거나(다른 탭·앱에서), 뒤로 가기로 돌아오거나, 인터넷이 다시 연결되면 매번 공개 목록을 새로 받음
  // (숨긴 상품 카드가 열어 둔 목록에 남지 않게). focus와 visibilitychange가 같이 오는 경우를 위해 2초 안의 반복은 한 번으로
  useEffect(() => {
    let last = 0;
    const onReturn = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 2000) return;
      last = Date.now();
      fetchFreshV2Products()
        .then((result) => {
          if (result.failed) return;
          applyResult(result);
          setLoading(false);
        })
        .catch(() => {});
    };
    document.addEventListener("visibilitychange", onReturn);
    for (const name of ["focus", "pageshow", "online"]) window.addEventListener(name, onReturn);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      for (const name of ["focus", "pageshow", "online"]) window.removeEventListener(name, onReturn);
    };
  }, [applyResult]);

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (cachedData) {
        if (active) {
          setItems(cachedData.items);
          setAllItems(cachedData.allItems);
          setCategories(cachedData.categories);
          setCountries(cachedData.countries);
          setRegionImageByKey(cachedData.regionImageByKey);
          setLoading(false);
        }
        refreshIfStale();
        return;
      }

      // 상품 목록을 못 받았으면 "불러오는 중"으로 두고 몇 번 다시 시도한다.
      // 실패를 "상품 0개"로 끝내면 화면들이 noindex·404 를 내보내 검색 색인에서 빠진다.
      const RETRY_DELAYS_MS = [2000, 5000, 10000];
      for (let attempt = 0; ; attempt += 1) {
        const loaded = await fetchFreshV2Products().catch(() => null);
        if (!active) return;
        if (loaded && !loaded.failed) {
          applyResult(loaded);
          setLoading(false);
          return;
        }
        if (attempt >= RETRY_DELAYS_MS.length) return;
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
        if (!active) return;
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [applyResult, refreshIfStale]);

  const byId = useMemo(() => {
    // 상세 페이지는 판매 중지 상품도 찾아야 해서 allItems 기준 (안내용)
    const map = new Map<string, Product>();
    allItems.forEach((item) => map.set(item.id, item));
    return map;
  }, [allItems]);

  const categoryById = useMemo(() => {
    const map = new Map<string, Category>();
    categories.forEach((item) => map.set(item.id, item));
    return map;
  }, [categories]);

  const countryById = useMemo(() => {
    const map = new Map<string, Country>();
    countries.forEach((item) => map.set(item.id, item));
    return map;
  }, [countries]);

  const getRegionImage = (countryId: string | undefined, regionName: string | undefined) => {
    if (!regionName) return undefined;
    const normalizedRegion = normalizeName(regionName);
    if (!normalizedRegion) return undefined;

    if (countryId) {
      const directKey = `${countryId}::${normalizedRegion}`;
      if (regionImageByKey[directKey]) return regionImageByKey[directKey];
    }

    for (const country of countries) {
      const key = `${country.id}::${normalizedRegion}`;
      if (regionImageByKey[key]) return regionImageByKey[key];
    }
    return undefined;
  };

  return { items, byId, categories, countries, categoryById, countryById, getRegionImage, incrementProductView, loading };
}
