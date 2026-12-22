// 매일 아침 루틴이 커밋하는 docs/daily-tour-picks-log.json 의 티켓들을
// 운영 API에 "임시저장(isAvailable: false)" 상품으로 등록하는 스크립트.
// 카테고리/국가/지역이 없으면 먼저 등록한다. 같은 이름의 상품이 이미 있으면 건너뛰므로 여러 번 실행해도 안전.
//
// 사용법:
//   ADMIN_API_KEY=... node scripts/register-daily-picks.mjs
//   DRY_RUN=1 ADMIN_API_KEY=... node scripts/register-daily-picks.mjs   (등록 없이 계획만 출력)
//
// 환경변수:
//   ADMIN_API_KEY  (필수) 쓰기 API 인증 키
//   API_BASE_URL   기본 https://api.tourstream.kr/api
//   PICKS_FILE     기본 <repo>/docs/daily-tour-picks-log.json
//   PICKS_DIR      기본 <repo>/docs/picks  (맥북 발굴 결과: 파일 하나 = { date, source, items: [...] })
//   DRY_RUN        1이면 실제 등록 안 함

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const API_BASE_URL = (process.env.API_BASE_URL || 'https://api.tourstream.kr/api').replace(/\/$/, '');
const ADMIN_API_KEY = process.env.ADMIN_API_KEY || '';
const PICKS_FILE = process.env.PICKS_FILE || path.resolve(__dirname, '../../../docs/daily-tour-picks-log.json');
const PICKS_DIR = process.env.PICKS_DIR || path.resolve(__dirname, '../../../docs/picks');
const DRY_RUN = process.env.DRY_RUN === '1';

const DEFAULT_CATEGORY = '티켓/입장권';
const SOURCE_TAG = 'daily-pick';

// 루틴 JSON의 links 키 → 사이트에서 쓰는 파트너 표시명
const PARTNER_NAME_BY_KEY = {
  myrealtrip: '마이리얼트립',
  klook: 'KLOOK',
  kkday: 'KKday',
  tripcom: '트립닷컴',
  waug: '와그',
  nol: 'NOL',
  getyourguide: 'GetYourGuide',
};

if (!ADMIN_API_KEY) {
  console.error('[register-picks] ADMIN_API_KEY 환경변수가 필요합니다.');
  process.exit(1);
}
if (!fs.existsSync(PICKS_FILE) && !fs.existsSync(PICKS_DIR)) {
  console.error(`[register-picks] 픽 로그 파일도 발굴 폴더도 없습니다: ${PICKS_FILE}, ${PICKS_DIR}`);
  process.exit(1);
}

const authHeaders = { 'Content-Type': 'application/json', 'X-Admin-Key': ADMIN_API_KEY };

// 관리자 키로 조회: 서버가 공개 목록에서 비활성(임시저장) 상품을 숨겨도 중복 검사에 포함되게
const apiGet = async (p) => {
  const res = await fetch(`${API_BASE_URL}${p}`, { headers: { 'X-Admin-Key': ADMIN_API_KEY } });
  if (!res.ok) throw new Error(`GET ${p} 실패 (${res.status})`);
  return res.json();
};

const apiPost = async (p, body) => {
  if (DRY_RUN) return { dryRun: true };
  const res = await fetch(`${API_BASE_URL}${p}`, { method: 'POST', headers: authHeaders, body: JSON.stringify(body) });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`POST ${p} 실패 (${res.status}) ${text.slice(0, 200)}`);
  }
  return res.json();
};

// 마이리얼트립 제휴 링크는 운영 서버가 마이리얼트립 API(mylink)로 만든다. 실패하면 원래 주소로 등록하고 알린다.
const myrealtripLink = async (url) => {
  if (DRY_RUN || /myrealtrip\.com\/mylink|mrt\.im|myrealt\.rip/i.test(url)) return url;
  try {
    const res = await fetch(`${API_BASE_URL}/admin/partner-link`, { method: 'POST', headers: authHeaders, body: JSON.stringify({ partner: 'myrealtrip', url }) });
    if (!res.ok) throw new Error(`${res.status} ${(await res.text().catch(() => '')).slice(0, 120)}`);
    const data = await res.json();
    return isHttpUrl(data?.url) ? data.url : url;
  } catch (error) {
    console.warn(`  ! 마이리얼트립 제휴 링크 변환 실패, 원래 주소로 등록: ${url} (${error.message})`);
    return url;
  }
};

const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, '');
const isHttpUrl = (s) => typeof s === 'string' && /^https?:\/\//i.test(s.trim());

// "프라하, 체코" → { region: '프라하', country: '체코' }. 콤마 없으면 전체를 지역으로.
const parseDestination = (destination = '') => {
  const parts = String(destination).split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) return { region: parts[0], country: parts[parts.length - 1] };
  return { region: parts[0] || '', country: '' };
};

// 주소에 쓸 영어 이름: "tokyo, japan" → { region: 'tokyo', country: 'japan' }. 형식이 아니면 비운다
const toEnglishSlug = (v) => {
  const slug = String(v || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) ? slug : '';
};
const parseDestinationEn = (destinationEn = '') => {
  const parts = String(destinationEn).split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) return { region: toEnglishSlug(parts[0]), country: toEnglishSlug(parts[parts.length - 1]) };
  return { region: toEnglishSlug(parts[0]), country: '' };
};

// 사이트가 주소를 만들 때 쓰는 영어 이름 표. 여기 있는 이름과 겹치는 영어 이름은 넣지 않는다 (페이지가 겹친다)
const SLUG_MAP_FILE = path.resolve(__dirname, '../../main/src/v2/data/slugMap.json');
const slugMap = fs.existsSync(SLUG_MAP_FILE) ? JSON.parse(fs.readFileSync(SLUG_MAP_FILE, 'utf8')) : { countries: {}, regions: {} };

// 루틴이 아직 안 넣어준 필드는 최소한의 값으로 채운다 (나중에 루틴이 채우면 그걸 우선 사용)
const buildProductFromPick = (item, date) => {
  const parsed = parseDestination(item.destination);
  const country = String(item.country || parsed.country || '').trim();
  const region = String(item.region || parsed.region || '').trim();
  const category = String(item.category || DEFAULT_CATEGORY).trim();

  const description =
    String(item.description || '').trim() ||
    `${[country, region].filter(Boolean).join(' ')} ${item.name} — 여러 예약 사이트 가격을 비교해보세요.`.trim();

  const tags = Array.from(
    new Set(
      [
        ...(Array.isArray(item.tags) ? item.tags : []),
        region,
        country,
        SOURCE_TAG,
        `${SOURCE_TAG}:${date}`,
      ]
        .map((t) => String(t || '').trim())
        .filter(Boolean),
    ),
  );

  // links 는 두 가지 형태를 받는다.
  //   "klook": "https://..."                                   ← 주소만 (지금까지 쓰던 형태)
  //   "myrealtrip": { url, price, externalId, priceDisplay }    ← 가격·연동번호까지
  //   "klook": [ {...}, {...} ]                                 ← 같은 판매처 후보 여러 개 (검수 때 골라 지운다)
  // 연동번호(externalId)가 있어야 가격 자동 갱신 배치가 그 링크를 집어간다.
  // 없으면 등록은 되지만 가격이 영영 그대로라, 발굴한 값을 버리지 않고 같이 넘긴다.
  const partnerLinks = Object.entries(item.links || {})
    .flatMap(([key, value]) => (Array.isArray(value) ? value.map((v) => [key, v]) : [[key, value]]))
    .map(([key, value]) => {
      const info = typeof value === 'string' ? { url: value } : value || {};
      if (!isHttpUrl(info.url)) return null;
      const price = Number(info.price);
      const hasPrice = Number.isFinite(price) && price > 0;
      return {
        partner: PARTNER_NAME_BY_KEY[key] || key,
        url: String(info.url).trim(),
        // 판매처 API 로 가져온 것만 'api' 로 둔다 (가격 갱신 대상이 된다)
        source: info.externalId ? 'api' : 'manual',
        ...(info.externalId ? { externalId: String(info.externalId) } : {}),
        // 판매처 상품명: 같은 판매처 후보가 둘일 때 관리자 화면에서 사이트에 안 들어가고 고를 수 있게
        ...(info.matchedName ? { sellerProductName: String(info.matchedName).slice(0, 300) } : {}),
        ...(hasPrice
          ? {
              price,
              priceCurrency: 'KRW',
              priceConditions: info.priceConditions || '판매처 표시 가격',
              priceCheckedAt: new Date().toISOString(),
              ...(info.priceDisplay ? { priceDisplay: info.priceDisplay } : {}),
            }
          : {}),
      };
    })
    .filter(Boolean);

  return {
    name: String(item.name || '').trim(),
    description,
    categories: [category],
    locations: [country, region].filter(Boolean),
    tags,
    // 발굴할 때 판매처가 준 사진이 있으면 쓴다. 비워 두면 상품 화면이 빈 칸으로 나간다.
    images: (Array.isArray(item.images) ? item.images : []).filter(isHttpUrl).slice(0, 5),
    partnerLinks,
    isRecommended: false,
    isAvailable: false, // 임시저장 - 어드민이 검토 후 활성화
    country,
    region,
    category,
  };
};

const main = async () => {
  const days = [];
  if (fs.existsSync(PICKS_FILE)) {
    const log = JSON.parse(fs.readFileSync(PICKS_FILE, 'utf8'));
    days.push(...(Array.isArray(log) ? log : Array.isArray(log.entries) ? log.entries : []));
  }
  if (fs.existsSync(PICKS_DIR)) {
    for (const f of fs.readdirSync(PICKS_DIR).filter((f) => f.endsWith('.json')).sort()) {
      const day = JSON.parse(fs.readFileSync(path.join(PICKS_DIR, f), 'utf8'));
      days.push(day);
    }
  }
  const picks = days.flatMap((day) => (Array.isArray(day.items) ? day.items.map((item) => ({ item, date: day.date })) : []));
  console.log(`[register-picks] 픽 로그: ${days.length}일치, 항목 ${picks.length}개${DRY_RUN ? ' (DRY RUN)' : ''}`);

  const [products, categoriesRes, locationsRes] = await Promise.all([
    apiGet('/products'),
    apiGet('/categories'),
    apiGet('/locations'),
  ]);

  const existingNames = new Set((Array.isArray(products) ? products : []).map((p) => norm(p.name)));
  const mainCategories = Array.isArray(categoriesRes?.mainCategories) ? [...categoriesRes.mainCategories] : [];
  const subCategories = Array.isArray(categoriesRes?.subCategories) ? [...categoriesRes.subCategories] : [];
  const countries = Array.isArray(locationsRes?.countries) ? [...locationsRes.countries] : [];
  const regions = Array.isArray(locationsRes?.regions) ? [...locationsRes.regions] : [];

  let categoriesChanged = false;
  let locationsChanged = false;
  const now = Date.now();
  let seq = 0;

  const ensureCategory = (name) => {
    if (mainCategories.some((c) => norm(c.name) === norm(name))) return;
    mainCategories.push({ id: `main_cat_${now}_${seq++}`, name });
    categoriesChanged = true;
    console.log(`  + 카테고리 등록 예정: ${name}`);
  };

  /*
    영어 이름(englishName)도 같이 저장한다. 없으면 사이트가 한글을 소리나는 대로 옮긴 주소
    (/region/gwam)를 만들고 사이트맵에서 뺀다 — 새 도시가 들어올 때마다 그런 곳이 쌓였다.
    - 비어 있을 때만 채운다. 관리자가 넣은 값은 건드리지 않는다.
    - 다른 곳이 이미 쓰는 영어 이름이면 넣지 않는다 (같은 주소를 두 곳이 가지면 한쪽 페이지가 사라진다).
  */
  const englishTaken = (list, mapTable, english, selfName) =>
    list.some((x) => norm(x.name) !== norm(selfName) && toEnglishSlug(x.englishName) === english) ||
    Object.entries(mapTable || {}).some(([name, slug]) => norm(name) !== norm(selfName) && slug === english);

  const fillEnglish = (record, list, mapTable, english, label) => {
    if (!english || String(record.englishName || '').trim()) return;
    if (mapTable?.[record.name]) return; // 표에 이미 있으면 사이트가 그 값을 쓴다
    if (englishTaken(list, mapTable, english, record.name)) {
      console.log(`  ! ${label} ${record.name}: 영어 이름 ${english} 는 다른 곳이 쓰고 있어 넣지 않음 (관리자에서 확인)`);
      return;
    }
    record.englishName = english;
    locationsChanged = true;
    console.log(`  + ${label} 영어 이름: ${record.name} → ${english}`);
  };

  const ensureLocation = (country, region, english = {}) => {
    if (!country) return;
    let c = countries.find((x) => norm(x.name) === norm(country));
    if (!c) {
      c = { id: `country_${now}_${seq++}`, name: country };
      countries.push(c);
      locationsChanged = true;
      console.log(`  + 국가 등록 예정: ${country}`);
    }
    fillEnglish(c, countries, slugMap.countries, english.country, '국가');
    if (!region) return;
    let r = regions.find((x) => x.countryId === c.id && norm(x.name) === norm(region));
    if (!r) {
      r = { id: `region_${now}_${seq++}`, name: region, countryId: c.id };
      regions.push(r);
      locationsChanged = true;
      console.log(`  + 지역 등록 예정: ${country} > ${region}`);
    }
    fillEnglish(r, regions, slugMap.regions, english.region, '지역');
  };

  const toCreate = [];
  const skipped = [];
  for (const { item, date } of picks) {
    const product = buildProductFromPick(item, date);
    if (!product.name) {
      skipped.push({ name: '(이름 없음)', reason: '상품명 없음' });
      continue;
    }
    if (existingNames.has(norm(product.name))) {
      skipped.push({ name: product.name, reason: '이미 등록됨' });
      continue;
    }
    if (product.partnerLinks.length === 0) {
      skipped.push({ name: product.name, reason: '유효한 파트너 링크 없음' });
      continue;
    }
    existingNames.add(norm(product.name)); // 같은 실행 내 중복 방지
    for (const link of product.partnerLinks) {
      if (link.partner === PARTNER_NAME_BY_KEY.myrealtrip) link.url = await myrealtripLink(link.url);
    }
    ensureCategory(product.category);
    ensureLocation(product.country, product.region, parseDestinationEn(item.destinationEn));
    toCreate.push(product);
  }

  if (categoriesChanged) {
    await apiPost('/categories', { mainCategories, subCategories });
    console.log('[register-picks] 카테고리 저장 완료');
  }
  if (locationsChanged) {
    await apiPost('/locations', { countries, regions });
    console.log('[register-picks] 국가/지역 저장 완료');
  }

  let created = 0;
  let failed = 0;
  for (const product of toCreate) {
    const { country, region, category, ...payload } = product;
    try {
      const saved = await apiPost('/products', payload);
      created += 1;
      console.log(`  ✓ ${DRY_RUN ? '(계획) ' : ''}${payload.name} [${category} / ${country} ${region}] 파트너 ${payload.partnerLinks.length}곳${saved?.id ? ` → id ${saved.id}` : ''}`);
    } catch (error) {
      failed += 1;
      console.error(`  ✗ ${payload.name}: ${error.message}`);
    }
  }

  skipped.forEach((s) => console.log(`  - 건너뜀: ${s.name} (${s.reason})`));
  console.log(`[register-picks] 완료 - 등록 ${created}, 건너뜀 ${skipped.length}, 실패 ${failed}`);
  if (failed > 0) process.exit(1);
};

main().catch((error) => {
  console.error('[register-picks] 오류:', error.message);
  process.exit(1);
});
