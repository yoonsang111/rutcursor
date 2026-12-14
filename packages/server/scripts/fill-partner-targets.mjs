// 빠진 판매처 링크를 채울 대상 상품을 고른다 (Fill Partner Links 첫 단계, 운영 키가 있는 곳에서).
// 맥북은 임시저장 상품을 못 보므로 여기서 상품 정보를 모아 파일로 넘긴다. 비밀값은 넣지 않는다.
// 입력 FILL_TARGETS (띄어쓰기로 구분, 섞어 써도 됨):
//   - 요청 이름 (tools/picks/requests/<이름>.json 의 상품명으로 운영 상품을 찾음)
//   - 상품 번호 (예: 100447)
//   - all : 숨김이 아닌 모든 상품 중 FILL_SITES 링크가 하나라도 빠진 것 (FILL_LIMIT 개까지)
// 출력: FILL_TARGETS_OUT (기본 out/fill-targets.json)
//   [{ productId, name, destination, category, missing: [판매처키], requestName?, sellers: [{partner, name}] }]
// 사용법: ADMIN_API_KEY=... FILL_TARGETS="all" FILL_SITES="waug klook" node scripts/fill-partner-targets.mjs
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const API_BASE_URL = (process.env.API_BASE_URL || 'https://api.tourstream.kr/api').replace(/\/$/, '');
const ADMIN_API_KEY = process.env.ADMIN_API_KEY || '';
const OUT = process.env.FILL_TARGETS_OUT || 'out/fill-targets.json';
const tokens = String(process.env.FILL_TARGETS || '').split(/[\s,]+/).filter(Boolean);
const SITE_KEYS = ['myrealtrip', 'klook', 'kkday', 'tripcom', 'waug', 'nol'];
const sites = String(process.env.FILL_SITES || 'waug').split(/[\s,]+/).filter(Boolean);
const LIMIT = Math.max(1, Number(process.env.FILL_LIMIT) || 20);

const PARTNER_NAME_BY_KEY = { myrealtrip: '마이리얼트립', klook: 'KLOOK', kkday: 'KKday', tripcom: '트립닷컴', waug: '와그', nol: 'NOL' };
const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, '');

if (!ADMIN_API_KEY) {
  console.error('[fill-targets] ADMIN_API_KEY 환경변수가 필요합니다.');
  process.exit(1);
}
if (!tokens.length) {
  console.error('[fill-targets] FILL_TARGETS 에 요청 이름·상품 번호·all 중 하나 이상을 넣어 주세요.');
  process.exit(1);
}
const badSite = sites.find((s) => !SITE_KEYS.includes(s));
if (badSite) {
  console.error(`[fill-targets] 모르는 판매처: ${badSite} (가능: ${SITE_KEYS.join(', ')})`);
  process.exit(1);
}

const res = await fetch(`${API_BASE_URL}/products`, { headers: { 'X-Admin-Key': ADMIN_API_KEY } });
if (!res.ok) throw new Error(`GET /products 실패 (${res.status})`);
const products = await res.json();

// 요청 파일: 상품명 → 요청 이름 (요청 파일이 있으면 그 고르기 규칙을 쓴다)
const reqDir = path.join(ROOT, 'tools/picks/requests');
const requestByName = new Map();
const requestNameSet = new Set();
for (const f of fs.existsSync(reqDir) ? fs.readdirSync(reqDir).filter((f) => f.endsWith('.json')) : []) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(reqDir, f), 'utf8'));
    const reqName = f.replace(/\.json$/, '');
    requestNameSet.add(reqName);
    if (j?.name) requestByName.set(norm(j.name), { reqName, name: j.name });
  } catch {
    /* 깨진 요청 파일은 무시 */
  }
}

const missingOf = (p) => {
  const links = Array.isArray(p.partnerLinks) ? p.partnerLinks : [];
  return sites.filter((k) => !links.some((l) => l.partner === PARTNER_NAME_BY_KEY[k]));
};
const statusOf = (p) => p.publishStatus || (p.isAvailable ? 'published' : 'draft');

const picked = new Map(); // productId → 상품
const notFound = [];
for (const t of tokens) {
  if (t === 'all') {
    for (const p of products) if (statusOf(p) !== 'hidden' && missingOf(p).length) picked.set(String(p.id), p);
    continue;
  }
  if (/^\d+$/.test(t)) {
    const p = products.find((x) => String(x.id) === t);
    if (p) picked.set(String(p.id), p);
    else notFound.push(`${t} (그 번호의 상품 없음)`);
    continue;
  }
  if (requestNameSet.has(t)) {
    const reqName = [...requestByName.values()].find((r) => r.reqName === t);
    const p = reqName && products.find((x) => norm(x.name) === norm(reqName.name));
    if (p) picked.set(String(p.id), p);
    else notFound.push(`${t} (요청 파일의 상품명으로 운영 상품을 못 찾음)`);
    continue;
  }
  notFound.push(`${t} (요청 이름도 상품 번호도 아님)`);
}

const targets = [];
let alreadyFull = 0;
// 공개 상품부터 (손님이 보는 비교가 먼저 채워지게)
const ordered = [...picked.values()].sort((a, b) => (statusOf(a) === 'published' ? 0 : 1) - (statusOf(b) === 'published' ? 0 : 1));
for (const p of ordered) {
  const missing = missingOf(p);
  if (!missing.length) {
    alreadyFull += 1;
    continue;
  }
  if (targets.length >= LIMIT) break;
  const locations = Array.isArray(p.locations) ? p.locations : [];
  const [country, region] = locations;
  targets.push({
    productId: String(p.id),
    name: p.name,
    destination: [region, country].filter(Boolean).join(', '),
    category: p.category || (Array.isArray(p.categories) ? p.categories[0] : '') || '티켓/입장권',
    missing,
    ...(requestByName.get(norm(p.name)) ? { requestName: requestByName.get(norm(p.name)).reqName } : {}),
    // 이미 있는 판매처의 상품명: 요청 파일이 없을 때 같은 상품 고르기 규칙을 만드는 재료
    sellers: (p.partnerLinks || [])
      .filter((l) => l.sellerProductName)
      .map((l) => ({ partner: l.partner, name: String(l.sellerProductName).slice(0, 200) })),
  });
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(targets, null, 2));
console.log(`[fill-targets] 대상 ${targets.length}개 (판매처: ${sites.join(', ')}, 최대 ${LIMIT}개)`);
for (const t of targets) {
  console.log(`  - [id ${t.productId}] ${t.name} ← ${t.missing.join(', ')} ${t.requestName ? `(요청 파일 ${t.requestName})` : '(요청 파일 없음: 규칙 새로 만듦)'}`);
}
if (alreadyFull) console.log(`  (이미 그 판매처 링크가 다 있어 뺀 상품 ${alreadyFull}개)`);
if (picked.size - alreadyFull > targets.length) console.log(`  (최대 개수를 넘어 이번에 뺀 상품 ${picked.size - alreadyFull - targets.length}개: 다음 실행에서)`);
for (const n of notFound) console.log(`  ⚠️ ${n}`);
console.log(`[fill-targets] ids ${targets.map((t) => t.productId).join(' ')}`); // 나눠 돌릴 때 쓰는 한 줄 목록
