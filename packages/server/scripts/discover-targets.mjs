// 무엇을 등록할지 정하는 단계. 판매처와 무관하게 '목표'만 만든다.
//
// 지금까지는 "마이리얼트립 검색에 뜨는 것"이 곧 등록 목록이었다. 그러면 카탈로그가
// 한 판매처가 파는 것으로 기울고, 다른 곳에만 있는 상품은 영영 안 들어온다.
// 그래서 두 단계로 나눈다:
//   1) 이 스크립트 — 우리 데이터만 보고 "어느 지역의 어떤 종류가 비어 있나"를 정한다 (외부 접속 0회)
//   2) 그다음 단계 — 그 목표를 판매처에서 찾는다 (판매처별 검색)
//
//   DATA_DIR=/데이터/경로 JSON=1 node packages/server/scripts/discover-targets.mjs [몇개] > targets.json
//
// 섞는 비율 (초기값, 운영하면서 조정할 가설):
//   수요 기반 60% · 빈 지역 탐색 30% · 넓히기 10%
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR || '/var/www/api/data/production';
const WANT = Number(process.argv[2] ?? 10);
const MIX = {
  수요: Number(process.env.MIX_DEMAND ?? 0.6),
  빈지역: Number(process.env.MIX_EMPTY ?? 0.3),
  넓히기: Number(process.env.MIX_SPREAD ?? 0.1),
};

// 잘못된 설정을 조용히 보정하면 운영자가 의도한 목표 구성을 알 수 없다.
if (!Number.isSafeInteger(WANT) || WANT < 0 || Object.values(MIX).some((x) => !Number.isFinite(x) || x < 0 || x > 1) || Math.abs(Object.values(MIX).reduce((a, b) => a + b, 0) - 1) > 1e-9 || ['MIX_DEMAND', 'MIX_EMPTY', 'MIX_SPREAD'].some((key) => process.env[key] !== undefined && process.env[key].trim() === '') || (process.argv[2] !== undefined && process.argv[2].trim() === '')) {
  console.error('목표 개수는 0 이상의 정수, 비율은 합계가 1인 0~1의 숫자여야 합니다.');
  process.exit(1);
}

const read = (name) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf8'));
const all = read('products.json');
const products = all.products ?? all;
const locs = read('locations.json');

const countryOf = new Map();
{
  const byId = new Map((locs.countries || []).map((c) => [c.id, c.name]));
  for (const r of locs.regions || []) countryOf.set(r.name, byId.get(r.countryId) || '');
}
const regionNames = new Set((locs.regions || []).map((r) => r.name));

// 우리가 다루는 큰 갈래. 지역마다 이 중 무엇이 비어 있는지를 본다.
// (투어·공연·미식은 대표 결정으로 자동 발굴에서 뺐다)
const KINDS = [
  { key: '입장권', 우리분류: ['티켓/입장권', '테마파크', '뮤지엄/전시', '명소/유적', '수족관/동물원', '명소/공원'], 검색어: ['입장권', '티켓'] },
  { key: '전망대', 우리분류: ['전망대'], 검색어: ['전망대'] },
  { key: '어트랙션패스', 우리분류: ['어트랙션 패스'], 검색어: ['패스', '시티패스'] },
  { key: '교통패스', 우리분류: ['교통/패스', '지하철/시티패스', '교통카드'], 검색어: ['교통패스', '지하철 패스'] },
  { key: '철도', 우리분류: ['철도패스', '기차표', '공항열차/특급'], 검색어: ['레일패스', '기차 티켓'] },
  { key: '공항이동', 우리분류: ['공항 리무진', '버스/이동', '고속/시외버스'], 검색어: ['공항 리무진', '공항 버스'] },
  { key: '케이블카', 우리분류: ['케이블카'], 검색어: ['케이블카'] },
];
const kindOf = (cats = []) => KINDS.find((k) => cats.some((c) => k.우리분류.includes(c)))?.key || null;

// ── 지역별 현황 ─────────────────────────────────────────────────────────────
// 상품이 없는 지역도 탐색 대상이므로 위치 목록부터 채운다.
const byRegion = new Map([...regionNames].map((region) => [region, { region, country: countryOf.get(region) || '', 상품수: 0, 조회수: 0, kinds: new Set(), 판매처1곳: 0 }]));
for (const p of products) {
  if (p.isAvailable === false) continue;
  const region = (p.locations || []).find((x) => regionNames.has(x));
  if (!region) continue;
  if (!byRegion.has(region)) byRegion.set(region, { region, country: countryOf.get(region) || '', 상품수: 0, 조회수: 0, kinds: new Set(), 판매처1곳: 0 });
  const r = byRegion.get(region);
  r.상품수 += 1;
  r.조회수 += Number(p.views) || 0;
  const k = kindOf(p.categories || []);
  if (k) r.kinds.add(k);
  if ((p.partnerLinks || []).filter((l) => l.url).length <= 1) r.판매처1곳 += 1;
}
const regions = [...byRegion.values()].filter((r) => r.country);

// ── 후보 만들기: (지역 × 비어 있는 갈래) ────────────────────────────────────
const gaps = [];
for (const r of regions) {
  for (const k of KINDS) {
    if (r.kinds.has(k.key)) continue;           // 이미 있는 갈래는 건너뜀
    gaps.push({ region: r.region, country: r.country, kind: k.key, 검색어: k.검색어, 지역상품수: r.상품수, 지역조회수: r.조회수 });
  }
}

// ── 세 가지 이유로 고른다 ───────────────────────────────────────────────────
// 수요: 사람이 실제로 본 지역인데 그 갈래가 없다
const 수요 = gaps.filter((g) => g.지역조회수 > 0).sort((a, b) => b.지역조회수 - a.지역조회수 || a.지역상품수 - b.지역상품수);
// 빈 지역: 상품이 적어 클릭이 생길 기회조차 없던 곳
const 빈지역 = gaps.filter((g) => g.지역조회수 === 0).sort((a, b) => a.지역상품수 - b.지역상품수);
// 넓히기: 상품이 많은 지역의 남은 갈래 (이미 잘 되는 곳을 두껍게)
const 넓히기 = gaps.slice().sort((a, b) => b.지역상품수 - a.지역상품수);

const take = (list, n, seen) => {
  const out = [];
  for (const g of list) {
    if (out.length >= n) break;
    const key = `${g.region}|${g.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(g);
  }
  return out;
};
// 소수점 배분은 나머지가 큰 순서로 채워 합계가 목표 개수와 같게 한다.
const sources = [수요, 빈지역, 넓히기];
const reasons = ['수요 있는 지역인데 이 갈래가 없음', '상품이 적어 아직 수요를 못 본 지역', '상품이 많은 지역의 남은 갈래'];
const exact = Object.values(MIX).map((ratio) => WANT * ratio);
const quotas = exact.map(Math.floor);
const remainderOrder = exact.map((n, i) => i).sort((a, b) => (exact[b] - quotas[b]) - (exact[a] - quotas[a]) || a - b);
const remaining = WANT - quotas.reduce((a, b) => a + b, 0);
for (let i = 0; i < remaining; i++) quotas[remainderOrder[i]]++;
const seen = new Set();
const picked = [];
for (let i = 0; i < sources.length; i++) {
  picked.push(...take(sources[i], quotas[i], seen).map((g) => ({ ...g, 이유: reasons[i] })));
}
// 한 갈래의 후보가 부족할 때만 다른 갈래에서 남은 자리를 채운다.
for (let i = 0; i < sources.length && picked.length < WANT; i++) {
  picked.push(...take(sources[i], WANT - picked.length, seen).map((g) => ({ ...g, 이유: reasons[i] })));
}

// ── 출력 ────────────────────────────────────────────────────────────────────
const summary = {
  만든시각: new Date().toISOString(),
  섞은비율: MIX,
  지역수: regions.length,
  빈칸수: gaps.length,
  목표: picked.map((g) => ({
    지역: g.region, 국가: g.country, 갈래: g.kind,
    검색어: g.검색어.map((w) => `${g.region} ${w}`),   // 판매처에서 찾을 때 쓸 말
    이유: g.이유,
    지역상품수: g.지역상품수, 지역조회수: g.지역조회수,
  })),
};

if (process.env.JSON === '1') { console.log(JSON.stringify(summary, null, 1)); } else {
  console.log(`지역 ${regions.length}곳 · 비어 있는 (지역×갈래) ${gaps.length}칸 · 목표 ${picked.length}개`);
  console.log(`섞은 비율: 수요 ${MIX.수요 * 100}% · 빈지역 ${MIX.빈지역 * 100}% · 넓히기 ${MIX.넓히기 * 100}%\n`);
  for (const t of summary.목표) {
    console.log(`  ${t.지역}(${t.국가}) · ${t.갈래}`);
    console.log(`     ${t.이유} — 그 지역 상품 ${t.지역상품수}개, 조회 ${t.지역조회수}회`);
    console.log(`     찾을 말: ${t.검색어.join(' / ')}`);
  }
  console.log('\n(JSON=1 로 돌리면 다음 단계가 읽을 형식으로 나옵니다)');
}
