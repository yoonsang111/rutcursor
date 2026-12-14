// 상품에서 판매처 링크를 골라 뺀다 (예: 빠진 링크 채우기가 잘못 붙인 링크). 손으로만 실행.
// 입력: REMOVE_FILE 의 JSON [{ productId, partner, sellerProductName, reason? }]
//   상품 번호 + 판매처 + 판매처 상품명(앞뒤 공백 무시)이 모두 같은 링크만 뺀다. 나머지 링크는 정체만 다시 보내 그대로 둔다.
// 사용법: ADMIN_API_KEY=... REMOVE_FILE=docs/fill/remove-links.json node scripts/remove-partner-links.mjs   (DRY_RUN=1 이면 계획만)
import fs from 'fs';

const API_BASE_URL = (process.env.API_BASE_URL || 'https://api.tourstream.kr/api').replace(/\/$/, '');
const ADMIN_API_KEY = process.env.ADMIN_API_KEY || '';
const REMOVE_FILE = process.env.REMOVE_FILE || 'docs/fill/remove-links.json';
const DRY_RUN = process.env.DRY_RUN === '1';
if (!ADMIN_API_KEY) {
  console.error('[remove-links] ADMIN_API_KEY 환경변수가 필요합니다.');
  process.exit(1);
}
const headers = { 'Content-Type': 'application/json', 'X-Admin-Key': ADMIN_API_KEY };
const same = (a, b) => String(a || '').replace(/\s+/g, ' ').trim() === String(b || '').replace(/\s+/g, ' ').trim();

const list = JSON.parse(fs.readFileSync(REMOVE_FILE, 'utf8'));
const res = await fetch(`${API_BASE_URL}/products`, { headers: { 'X-Admin-Key': ADMIN_API_KEY } });
if (!res.ok) throw new Error(`GET /products 실패 (${res.status})`);
const products = await res.json();

const byProduct = new Map();
for (const r of list) byProduct.set(String(r.productId), [...(byProduct.get(String(r.productId)) || []), r]);
console.log(`[remove-links] 상품 ${byProduct.size}개, 뺄 링크 ${list.length}개${DRY_RUN ? ' (DRY RUN)' : ''}`);

let failed = 0;
for (const [id, wants] of byProduct) {
  const product = products.find((p) => String(p.id) === id);
  if (!product) {
    console.log(`  - [id ${id}] 운영에 없음 (건너뜀)`);
    continue;
  }
  const current = Array.isArray(product.partnerLinks) ? product.partnerLinks : [];
  const drop = new Set();
  for (const w of wants) {
    const i = current.findIndex((l, idx) => !drop.has(idx) && l.partner === w.partner && same(l.sellerProductName, w.sellerProductName));
    if (i < 0) console.log(`  ? [id ${id}] ${w.partner} "${w.sellerProductName}" 링크를 못 찾음 (이미 지웠거나 이름이 다름)`);
    else drop.add(i);
  }
  if (!drop.size) continue;
  const keep = current
    .filter((_, i) => !drop.has(i))
    .map((l) => ({ partner: l.partner, url: l.url, source: l.source === 'api' ? 'api' : 'manual', ...(l.externalId ? { externalId: l.externalId } : {}) }));
  const label = [...drop].map((i) => `${current[i].partner} "${current[i].sellerProductName}"`).join(', ');
  if (DRY_RUN) {
    console.log(`  ✓ (계획) ${product.name} [id ${id}] − ${label} → 남는 링크 ${keep.length}개`);
    continue;
  }
  const body = { partnerLinks: keep, ...(product.rev != null ? { baseRev: product.rev } : {}) };
  const put = await fetch(`${API_BASE_URL}/products/${encodeURIComponent(id)}`, { method: 'PUT', headers, body: JSON.stringify(body) });
  if (put.ok) console.log(`  ✓ ${product.name} [id ${id}] − ${label}`);
  else {
    failed += 1;
    console.error(`  ✗ ${product.name} [id ${id}]: ${put.status} ${(await put.text().catch(() => '')).slice(0, 200)}`);
  }
}
if (failed) process.exit(1);
