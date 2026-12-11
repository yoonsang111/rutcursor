// 이미 있는 상품(겹침 검사용)을 모은다: 운영 공개 상품, 발굴 기록(docs/picks), 요청(requests), 예전 추천 기록.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
export const squash = (s) => String(s || '').replace(/[\s·\-_/()[\]{}&+,.'"]+/g, '').toLowerCase();

// 상품 페이지 주소 → 비교용 키 (호스트+경로, 쿼리·끝 / 제거)
export const pageKey = (url) => {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}`.toLowerCase();
  } catch {
    return '';
  }
};

const readJson = (p) => {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
};
const linkList = (links = {}) => Object.values(links).flatMap((v) => (Array.isArray(v) ? v : [v])).filter(Boolean);

export const loadExisting = async () => {
  const names = new Set();
  const keywords = new Set();
  const pages = new Set();
  const addItem = (it) => {
    if (it?.name) names.add(it.name);
    for (const l of linkList(it?.links)) {
      for (const u of [l.productUrl, l.url, typeof l === 'string' ? l : null]) if (u) pages.add(pageKey(u));
    }
  };
  // 발굴 결과 + 건너뛴 기록
  for (const dir of ['docs/picks', 'docs/picks/skipped']) {
    const d = path.join(ROOT, dir);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d).filter((f) => f.endsWith('.json'))) {
      const j = readJson(path.join(d, f));
      (j?.items || []).forEach(addItem);
      if (j?.name) names.add(j.name);
      if (j?.keyword) keywords.add(j.keyword);
    }
  }
  // 요청
  const reqDir = path.join(ROOT, 'tools/picks/requests');
  for (const f of fs.existsSync(reqDir) ? fs.readdirSync(reqDir).filter((f) => f.endsWith('.json')) : []) {
    const j = readJson(path.join(reqDir, f));
    if (j?.name) names.add(j.name);
    if (j?.keyword) keywords.add(j.keyword);
  }
  // 예전 추천 기록
  const log = readJson(path.join(ROOT, 'docs/daily-tour-picks-log.json'));
  for (const day of Array.isArray(log) ? log : log?.entries || []) (day.items || []).forEach(addItem);
  // 운영 공개 상품 (임시저장은 안 보이지만 위 기록에 있다)
  try {
    const res = await fetch('https://api.tourstream.kr/api/products', { signal: AbortSignal.timeout(20000) });
    const products = res.ok ? await res.json() : [];
    for (const p of Array.isArray(products) ? products : products.products || []) {
      if (p?.name) names.add(p.name);
      for (const l of p?.partnerLinks || []) if (l?.url) pages.add(pageKey(l.url));
    }
  } catch (err) {
    console.log(`(운영 상품 목록을 못 읽음: ${err.message} — 기록만으로 겹침 검사)`);
  }
  pages.delete('');
  return { names: [...names], keywords: [...keywords], pages };
};

// 이름으로 본 겹침: 검색어나 꼭 있어야 할 말(must)이 기존 상품명/검색어에 들어 있으면 겹침
export const nameOverlapWith = (req, existing) => {
  const GENERIC = new Set(['입장권', '티켓', '투어', '케이블카', '전망대', '워터파크', '테마파크', '크루즈', '쇼', '패스', '공연', '박물관', '동물원', '아쿠아리움'].map(squash));
  const probes = [req.keyword, ...(req.must || [])].map(squash).filter((s) => s.length >= 2 && !GENERIC.has(s));
  const pool = [...existing.names, ...existing.keywords].map(squash);
  for (const p of probes) {
    const hit = pool.find((n) => n.includes(p) || (n.length >= 4 && p.includes(n)));
    if (hit) return hit;
  }
  return null;
};
