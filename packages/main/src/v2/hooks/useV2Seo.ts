import { useEffect } from "react";
import { useLocation } from "react-router-dom";

type V2SeoConfig = {
  title: string;
  description: string;
  canonicalPath?: string;
  robots?: string;
  ogImage?: string;
  ogType?: "website" | "article" | "product";
  jsonLd?: Array<Record<string, unknown>>;
};

const DEFAULT_ROBOTS = "index, follow";
const BASE_URL = "https://tourstream.kr";

const upsertMeta = (nameOrProperty: "name" | "property", key: string, content: string) => {
  const selector = `meta[${nameOrProperty}="${key}"]`;
  let tag = document.head.querySelector(selector) as HTMLMetaElement | null;
  if (!tag) {
    tag = document.createElement("meta");
    tag.setAttribute(nameOrProperty, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute("content", content);
};

const upsertCanonical = (href: string) => {
  let canonical = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!canonical) {
    canonical = document.createElement("link");
    canonical.setAttribute("rel", "canonical");
    document.head.appendChild(canonical);
  }
  canonical.setAttribute("href", href);
};

export const useV2Seo = (config: V2SeoConfig) => {
  const location = useLocation();

  useEffect(() => {
    const canonical = config.canonicalPath
      ? `${BASE_URL}${config.canonicalPath}`
      : `${BASE_URL}${location.pathname}${location.search}`;
    const robots = config.robots || DEFAULT_ROBOTS;
    const ogType = config.ogType || "website";
    // 상품 이미지가 base64 data URI로 저장된 경우가 있는데, SNS·검색엔진 크롤러는
    // data URI를 가져갈 수 없어 공유 썸네일이 비어 버린다. 그럴 땐 로고로 대체한다.
    const configImage = config.ogImage && !config.ogImage.startsWith("data:") ? config.ogImage : "";
    const ogImage = configImage || `${BASE_URL}/logo512.png`;

    document.title = config.title;
    upsertCanonical(canonical);
    upsertMeta("name", "description", config.description);
    upsertMeta("name", "robots", robots);
    upsertMeta("property", "og:title", config.title);
    upsertMeta("property", "og:description", config.description);
    upsertMeta("property", "og:url", canonical);
    upsertMeta("property", "og:type", ogType);
    upsertMeta("property", "og:image", ogImage);
    upsertMeta("name", "twitter:card", "summary_large_image");
    upsertMeta("name", "twitter:title", config.title);
    upsertMeta("name", "twitter:description", config.description);
    upsertMeta("name", "twitter:image", ogImage);

    // 내가 전에 심은 것 + 정적 SEO 껍데기가 심어 둔 "같은 종류"를 먼저 치운다.
    // 안 치우면 한 페이지에 Product 가 둘 남아 가격을 서로 다르게 말한다
    // (껍데기는 AggregateOffer 로 "2,787~39,200원", 여기는 Offer 로 "2,787원").
    // 화면 안에서 다른 상품으로 이동했을 때 이전 상품 것이 남던 문제도 같이 막힌다.
    // Organization·WebSite 처럼 내가 다시 심지 않는 종류는 건드리지 않는다.
    const typeNamesOf = (value: unknown): string[] =>
      (Array.isArray(value) ? value : [value]).map((item) => String((item as { "@type"?: unknown })?.["@type"] ?? ""));
    const myTypes = new Set((config.jsonLd || []).flatMap((schema) => typeNamesOf(schema)).filter(Boolean));
    document.head.querySelectorAll('script[type="application/ld+json"]').forEach((node) => {
      if (node.getAttribute("data-v2-seo") === "true") {
        node.remove();
        return;
      }
      try {
        if (typeNamesOf(JSON.parse(node.textContent || "")).some((name) => myTypes.has(name))) node.remove();
      } catch {
        // 읽을 수 없는 건 남의 것일 수 있으니 그대로 둔다
      }
    });
    (config.jsonLd || []).forEach((schema) => {
      const script = document.createElement("script");
      script.type = "application/ld+json";
      script.setAttribute("data-v2-seo", "true");
      script.textContent = JSON.stringify(schema);
      document.head.appendChild(script);
    });

    return () => {
      const scripts = document.head.querySelectorAll('script[type="application/ld+json"][data-v2-seo="true"]');
      scripts.forEach((node) => node.remove());
    };
  }, [config, location.pathname, location.search]);
};
