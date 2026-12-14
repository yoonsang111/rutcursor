// 이미 등록된 상품에 빠진 판매처 링크만 덧붙이는 일회성 스크립트 (예: 와그 로그인이 풀려 빠진 와그 링크).
// 입력: FILL_DIR 의 JSON 파일들 (맥북 trial-pick 결과 형식: { productId?, name, links: { waug: {...} | [...] } })
// - 상품은 상품 번호(productId)로, 없으면 이름으로 찾는다 (임시저장 포함). 없으면 건너뜀.
// - 그 판매처 링크가 이미 하나라도 있으면 건너뜀 (사람이 넣거나 고른 것을 건드리지 않음).
// - 기존 판매처는 정체(판매처·주소·외부번호)만 다시 보내 서버가 저장된 가격·상품명 등을 그대로 둔다.
// 사용법: ADMIN_API_KEY=... FILL_DIR=out/fill node scripts/fill-partner-links.mjs   (DRY_RUN=1 이면 계획만)
import fs from 'fs';
import path from 'path';

const API_BASE_URL = (process.env.API_BASE_URL || 'https://api.tourstream.kr/api').replace(/\/$/, '');
const ADMIN_API_KEY = process.env.ADMIN_API_KEY || '';
const FILL_DIR = process.env.FILL_DIR || 'out/fill';
const DRY_RUN = process.env.DRY_RUN === '1';

const PARTNER_NAME_BY_KEY = { myrealtrip: '마이리얼트립', klook: 'KLOOK', kkday: 'KKday', tripcom: '트립닷컴', waug: '와그', nol: 'NOL' };
const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, '');
const isHttpUrl = (s) => typeof s === 'string' && /^https?:\/\//i.test(s.trim());

if (!ADMIN_API_KEY) {
  console.error('[fill-links] ADMIN_API_KEY 환경변수가 필요합니다.');
  process.exit(1);
}
const headers = { 'Content-Type': 'application/json', 'X-Admin-Key': ADMIN_API_KEY };

// 마이리얼트립 제휴 링크는 운영 서버가 마이리얼트립 API(mylink)로 만든다 (register-daily-picks 와 같음). 실패하면 원래 주소로.
const myrealtripLink = async (url) => {
  if (DRY_RUN || /myrealtrip\.com\/mylink|mrt\.im|myrealt\.rip/i.test(url)) return url;
  try {
    const res = await fetch(`${API_BASE_URL}/admin/partner-link`, { method: 'POST', headers, body: JSON.stringify({ partner: 'myrealtrip', url }) });
    if (!res.ok) throw new Error(`${res.status} ${(await res.text().catch(() => '')).slice(0, 120)}`);
    const data = await res.json();
    return isHttpUrl(data?.url) ? data.url : url;
  } catch (error) {
    console.warn(`  ! 마이리얼트립 제휴 링크 변환 실패, 원래 주소로 덧붙임: ${url} (${error.message})`);
    return url;
  }
};

const toLink = async (key, info) => {
  if (!info || !isHttpUrl(info.url)) return null;
  const price = Number(info.price);
  const url = String(info.url).trim();
  return {
    partner: PARTNER_NAME_BY_KEY[key] || key,
    url: key === 'myrealtrip' ? await myrealtripLink(url) : url,
    // 연동번호가 있는 것(마이리얼트립)은 'api' 로 둬야 가격 자동 갱신 배치가 집어간다
    source: info.externalId ? 'api' : 'manual',
    ...(info.externalId ? { externalId: String(info.externalId) } : {}),
    ...(info.matchedName ? { sellerProductName: String(info.matchedName).slice(0, 300) } : {}),
    ...(Number.isFinite(price) && price > 0
      ? { price, priceCurrency: 'KRW', priceConditions: '판매처 표시 가격', priceCheckedAt: new Date().toISOString(), ...(info.priceDisplay ? { priceDisplay: info.priceDisplay } : {}) }
      : {}),
  };
};

const files = fs.existsSync(FILL_DIR) ? fs.readdirSync(FILL_DIR).filter((f) => f.endsWith('.json')).sort() : [];
console.log(`[fill-links] 결과 파일 ${files.length}개${DRY_RUN ? ' (DRY RUN)' : ''}`);
const res = await fetch(`${API_BASE_URL}/products`, { headers: { 'X-Admin-Key': ADMIN_API_KEY } });
if (!res.ok) throw new Error(`GET /products 실패 (${res.status})`);
const products = await res.json();

let updated = 0;
let failed = 0;
for (const f of files) {
  const item = JSON.parse(fs.readFileSync(path.join(FILL_DIR, f), 'utf8'));
  const product = item.productId
    ? products.find((p) => String(p.id) === String(item.productId))
    : products.find((p) => norm(p.name) === norm(item.name));
  if (!product) {
    console.log(`  - ${item.name}: 운영에 없음 (건너뜀)`);
    continue;
  }
  const current = Array.isArray(product.partnerLinks) ? product.partnerLinks : [];
  const add = [];
  for (const [key, value] of Object.entries(item.links || {})) {
    const partner = PARTNER_NAME_BY_KEY[key] || key;
    if (current.some((l) => l.partner === partner)) {
      console.log(`  - ${item.name}: ${partner} 링크가 이미 있음 (건너뜀)`);
      continue;
    }
    for (const v of Array.isArray(value) ? value : [value]) {
      const link = await toLink(key, v);
      if (link) add.push(link);
    }
  }
  if (!add.length) {
    if (!Object.keys(item.links || {}).length) console.log(`  - ${item.name}: 새로 찾은 링크 없음`);
    continue;
  }
  const keep = current.map((l) => ({ partner: l.partner, url: l.url, source: l.source === 'api' ? 'api' : 'manual', ...(l.externalId ? { externalId: l.externalId } : {}) }));
  const body = { partnerLinks: [...keep, ...add], ...(product.rev != null ? { baseRev: product.rev } : {}) };
  if (item.rules) console.log(`  (요청 파일 없이 새로 만든 규칙: 꼭 ${JSON.stringify(item.rules.must)} · 검색어 ${item.rules.keyword})`);
  const label = add.map((l) => `${l.partner} ${l.price ? `${l.price.toLocaleString('ko-KR')}원` : '가격 없음'}`).join(', ');
  if (DRY_RUN) {
    console.log(`  ✓ (계획) ${item.name} [id ${product.id}] + ${label}`);
    continue;
  }
  const put = await fetch(`${API_BASE_URL}/products/${encodeURIComponent(product.id)}`, { method: 'PUT', headers, body: JSON.stringify(body) });
  if (put.ok) {
    updated += 1;
    console.log(`  ✓ ${item.name} [id ${product.id}] + ${label}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${item.name} [id ${product.id}]: ${put.status} ${(await put.text().catch(() => '')).slice(0, 200)}`);
  }
}
console.log(`[fill-links] 완료 - 덧붙임 ${updated}, 실패 ${failed}`);
if (failed) process.exit(1);
