// 판매처 간 '같은 상품인가' 판정 규칙.
//
// 상품명과 가격만으로는 안 된다는 것을 측정으로 확인했다(정밀도 75%가 상한이었다).
// 실패는 늘 네 갈래였다: 묶음 / 권종·기간 / 방향(편도·왕복) / 시설·층·구역.
// 그래서 이름 유사도와 '같은 상품인지'를 분리하고, 각 갈래를 따로 본다.
// 가격은 보조 지표로만 쓴다 (판매처마다 기준 옵션이 달라 그 자체로는 근거가 못 된다).

// ── 공통 ────────────────────────────────────────────────────────────────────
const BRACKETS = /\[[^\]]*\]|【[^】]*】/g;
const strip = (s) => String(s ?? '').replace(BRACKETS, ' ').replace(/\s{2,}/g, ' ').trim();
export const tokens = (s) =>
  new Set(String(s ?? '').toLowerCase().replace(/[^가-힣a-z0-9]+/g, ' ').split(' ').filter((w) => w.length >= 2));
const inter = (A, B) => { let n = 0; for (const x of A) if (B.has(x)) n++; return n; };
export const nameOverlap = (a, b) => { const A = tokens(a); if (!A.size) return 0; return inter(A, tokens(b)) / A.size; };

// ── ① 방향 (출발지 → 도착지) ────────────────────────────────────────────────
// "도쿄 공항 리무진 버스 (시내 > 나리타)" 와 "(나리타 > 시내)" 를 갈라야 한다.
// 괄호 밖 공통 단어(도쿄·공항·리무진·버스)가 섞이면 신호가 묻히므로,
// 괄호 안이 있으면 그 안만 본다.
const SEP = /\s*(?:>|→|->|⇒|↔|~|－|—|–|-|부터)\s*/;
const legOf = (name) => {
  const s = String(name ?? '');
  const inside = [...s.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]).filter((x) => SEP.test(x));
  const body = inside.length ? inside[inside.length - 1] : strip(s);
  const parts = body.split(SEP).filter((x) => x.trim());
  if (parts.length < 2) return null;
  return { from: tokens(parts[0]), to: tokens(parts.slice(1).join(' ')) };
};
export const directionConflict = (a, b) => {
  const la = legOf(a), lb = legOf(b);
  if (!la || !lb) return false;
  const same = inter(la.from, lb.from) + inter(la.to, lb.to);
  const flipped = inter(la.from, lb.to) + inter(la.to, lb.from);
  return flipped > same;   // 뒤집어 놓은 쪽이 더 맞으면 반대 방향이다
};

// ── ② 편도 / 왕복 ───────────────────────────────────────────────────────────
// "편도, 왕복" 처럼 둘 다 적힌 건 선택형이라 충돌로 보지 않는다.
const tripOf = (s) => {
  const t = String(s ?? '');
  const one = /편도|oneway|one-way/i.test(t);
  const round = /왕복|roundtrip|round-trip/i.test(t);
  if (one && round) return 'both';
  if (one) return 'oneway';
  if (round) return 'round';
  return null;
};
export const tripConflict = (a, b) => {
  const ta = tripOf(a), tb = tripOf(b);
  if (!ta || !tb || ta === 'both' || tb === 'both') return false;
  return ta !== tb;
};

// ── ③ 권종·이용 기간 ────────────────────────────────────────────────────────
// "3일권" ↔ "5일권", "익스프레스 패스 4" ↔ "7" 을 갈라야 한다.
// "1/2일권" 처럼 여러 권종을 한 상품에서 고르는 경우가 있어 집합으로 비교한다.
// "1/2일권", "3·5일권", "4, 7" 처럼 숫자를 묶어 쓰는 일이 잦다. 묶음째 잡아서 쪼갠다.
const DURATION = /(\d+(?:\s*[/,·~～–-]\s*\d+)*)\s*(?:일권|일(?![a-z0-9])|days?\b|박)/gi;
const GRADE = /(?:패스|pass|express|익스프레스)\s*(\d+(?:\s*[/,·~]\s*\d+)*)/gi;
const numsBy = (s, re) => {
  const out = new Set();
  for (const m of String(s ?? '').matchAll(re)) {
    for (const n of m[1].split(/[/,·~\s]+/)) if (n) out.add(n);
  }
  return out;
};
const setConflict = (A, B) => {
  if (!A.size || !B.size) return false;           // 한쪽이 말이 없으면 모름 → 충돌 아님
  for (const x of A) if (B.has(x)) return false;  // 하나라도 겹치면 같은 권종을 고를 수 있다
  return true;
};
// 범위의 중간값도 선택할 수 있으므로 끝 숫자만 비교하면 정답을 잃는다.
const durationRanges = (s) => {
  const ranges = [];
  for (const m of String(s ?? '').matchAll(DURATION)) {
    for (const part of m[1].split(/[/,·]/)) {
      const ends = part.split(/[~～–-]/).map(Number);
      ranges.push([Math.min(...ends), Math.max(...ends)]);
    }
  }
  return ranges;
};
export const durationConflict = (a, b) => {
  const A = durationRanges(a), B = durationRanges(b);
  return A.length > 0 && B.length > 0 && !A.some(([lo, hi]) => B.some(([x, y]) => lo <= y && x <= hi));
};
export const gradeConflict = (a, b) => setConflict(numsBy(a, GRADE), numsBy(b, GRADE));

// ── ④ 단독 / 묶음 ───────────────────────────────────────────────────────────
// included 배열의 '개수'만으로 판단하지 않는다. 판매처마다 한 줄에 몰아 쓰기도 하고
// 줄로 쪼개 쓰기도 해서 개수는 뜻이 없다. 이름의 결합 표시와 included 안의
// '서로 다른 시설이 몇 개나 나오는지'를 같이 본다.
const JOIN = /\s[+&]\s|\+|&|포함|콤보|세트|패키지|combo|set\b/i;
// '입장권·티켓·패스'는 시설이 아니라 표 이름이다. 넣으면 "전망대 입장권" 하나가
// 시설 두 개로 세어져 단독 상품이 묶음으로 잘못 잡힌다.
const FACILITY = /전망대|박물관|미술관|뮤지엄|동물원|수족관|아쿠아리움|공원|테마파크|타워|크루즈|케이블카|관람차|온천|스파/g;
export const bundleOf = (name, included = []) => {
  const byName = JOIN.test(strip(name));
  const text = (Array.isArray(included) ? included : []).join(' ');
  // included 안에 서로 다른 시설 말이 두 가지 이상 나오면 묶음으로 본다
  const kinds = new Set((text.match(FACILITY) || []));
  const byIncluded = kinds.size >= 2 || JOIN.test(text);
  return { bundle: byName || byIncluded, byName, byIncluded, kinds: [...kinds] };
};
export const bundleConflict = (a, b) => a.bundle !== b.bundle;

// ── ⑤ 시설·층·구역 ─────────────────────────────────────────────────────────
// "바이욕 82층" ↔ "79층", "홍극장" ↔ "조양극장" 처럼 같은 건물 안 다른 자리.
const PLACE = /(\d+(?:\s*[/,·]\s*\d+)*)\s*(?:층|f(?![a-z0-9])|floor\b)/gi;
// 자바스크립트의 \b 는 영숫자 기준이라 한글 뒤에서는 안 잡힌다. 낱말 끝으로 본다.
// '타워·관·동' 같은 말은 관광지 이름 자체인 경우가 많아(도쿄 타워, 박물관) 넣지 않는다.
// 같은 건물 안의 '다른 자리'를 뜻하는 말만 남긴다.
const ZONE = /(?:극장|홀|지점|구역|관람관)$|(?:theater|theatre|hall)$/i;
export const floorConflict = (a, b) => setConflict(numsBy(a, PLACE), numsBy(b, PLACE));
// 구역 말이 양쪽에 있는데 그 앞 낱말이 하나도 안 겹치면 다른 자리로 본다
export const zoneConflict = (a, b) => {
  const pick = (s) => new Set(String(s ?? '').split(/\s+/).filter((w) => ZONE.test(w)));
  const A = pick(a), B = pick(b);
  if (!A.size || !B.size) return false;
  for (const x of A) for (const y of B) if (x === y) return false;
  return inter(tokens([...A].join(' ')), tokens([...B].join(' '))) === 0;
};

// ── ⑥ 상품 유형 ────────────────────────────────────────────────────────────
// itineraries 가 비었다고 일반 입장권으로 확정하지 않는다. 판매처가 일정을 안 채운
// 투어도 있다. 이름의 투어 표시를 같이 본다.
const TOURISH = /투어|tour|가이드|guide|일일|데이투어|버스투어|크루즈|트레킹|하이킹|사파리|피크닉/i;
export const typeOf = (name, { itineraries = [], category = '' } = {}) => {
  const hasItinerary = (Array.isArray(itineraries) ? itineraries : []).length > 0;
  const tourish = TOURISH.test(String(name ?? '')) || /투어/.test(String(category ?? ''));
  if (hasItinerary || tourish) return 'tour';
  if (/이동|교통|transport/.test(String(category ?? ''))) return 'transport';
  if (/입장권|admission/.test(String(category ?? ''))) return 'admission';
  return 'unknown';
};
const INCOMPATIBLE = [['admission', 'transport'], ['admission', 'tour'], ['transport', 'tour']];
export const typeConflict = (a, b) => {
  if (a === 'unknown' || b === 'unknown' || a === b) return false;
  return INCOMPATIBLE.some(([x, y]) => (a === x && b === y) || (a === y && b === x));
};

// ── 판정 ────────────────────────────────────────────────────────────────────
// ours / theirs: { name, region, included, itineraries, category, price }
export const judgeMatch = (ours, theirs, opts = {}) => {
  const { minOverlap = 0.7, priceGap = 2 } = opts;

  // 제외(= 다시 안 봄)는 '틀렸다고 확신할 수 있는 것'만. 숫자나 방향처럼 글자로 분명한 신호다.
  const hard = [];
  if (directionConflict(ours.name, theirs.name)) hard.push('방향 반대');
  if (tripConflict(ours.name, theirs.name)) hard.push('편도/왕복 다름');
  if (durationConflict(ours.name, theirs.name)) hard.push('이용 기간 다름');
  if (gradeConflict(ours.name, theirs.name)) hard.push('권종 다름');
  if (floorConflict(ours.name, theirs.name)) hard.push('층 다름');

  // 보류(= 사람이 봄)는 '수상하지만 확신 못 하는 것'. 제외로 두면 맞는 짝을 조용히 잃는다.
  // 독립 표본 검증에서 제외 20건 중 8건이 실제로는 정답이었고, 전부 아래 세 가지 이유였다
  // (지역 표기가 판매처마다 다름 / 포함사항 적는 방식이 다름 / 분류가 애매함).
  const soft = [];
  // 한쪽의 기간 생략은 같은 선택지를 뜻하는지 알 수 없다.
  if (Boolean(durationRanges(ours.name).length) !== Boolean(durationRanges(theirs.name).length)) soft.push('한쪽에만 이용 기간 표시');
  if (ours.region && theirs.regionText && !String(theirs.regionText).includes(ours.region)) soft.push('지역 표기 다름');
  if (zoneConflict(ours.name, theirs.name)) soft.push('구역·지점 다름');
  if (bundleConflict(bundleOf(ours.name, ours.included), bundleOf(theirs.name, theirs.included))) soft.push('단독/묶음 다름');
  const ta = typeOf(ours.name, ours), tb = typeOf(theirs.name, theirs);
  if (typeConflict(ta, tb)) soft.push(`유형 다름 (${ta}/${tb})`);

  if (hard.length) return { verdict: '제외', reasons: hard, overlap: nameOverlap(ours.name, theirs.name) };
  const reasons = soft;
  if (reasons.length) return { verdict: '보류', reasons, overlap: nameOverlap(ours.name, theirs.name) };

  // 지역은 위에서 따로 확인했으므로 이름 비교에서는 뺀다.
  // ("홍콩 디즈니랜드 입장권" ↔ "디즈니랜드 입장권" 이 지역 낱말 하나 때문에 밀리면 안 된다)
  const dropRegion = (name) => {
    let out = String(name ?? '');
    for (const w of [ours.region, ours.country].filter(Boolean)) out = out.split(w).join(' ');
    return out;
  };
  const overlap = nameOverlap(dropRegion(ours.name), dropRegion(theirs.name));
  // 가격은 보조 지표. 크게 벌어지면 확정하지 않고 사람에게 넘긴다.
  const ratio = ours.price > 0 && theirs.price > 0 ? theirs.price / ours.price : null;
  if (ratio !== null && (ratio >= priceGap || ratio <= 1 / priceGap)) {
    return { verdict: '보류', reasons: [`가격 ${ratio.toFixed(1)}배 차이`], overlap, ratio };
  }
  if (ta === 'tour' || tb === 'tour') return { verdict: '보류', reasons: ['투어는 사람이 확인'], overlap, ratio };
  // 한쪽 이름만 포함되는 경우 추가 행사나 다른 묶음을 놓칠 수 있다.
  const reverseOverlap = nameOverlap(dropRegion(theirs.name), dropRegion(ours.name));
  if (overlap < minOverlap || reverseOverlap < minOverlap || overlap < 1 || reverseOverlap < 1) return { verdict: '보류', reasons: [`이름 겹침 ${Math.round(overlap * 100)}%`], overlap, ratio };
  return { verdict: '확정', reasons: [], overlap, ratio };
};
