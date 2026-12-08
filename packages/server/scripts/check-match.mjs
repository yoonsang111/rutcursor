// 같은 상품 판정 규칙 검사. 네트워크 없이 돈다.
// 사례는 실제 측정에서 틀렸던 것들을 그대로 넣었다.
//   node scripts/check-match.mjs
import assert from 'node:assert/strict';
import {
  directionConflict, tripConflict, durationConflict, gradeConflict,
  floorConflict, zoneConflict, bundleOf, bundleConflict, typeOf, typeConflict, judgeMatch,
} from '../src/integrations/match.js';

const T = (label, got, want) => { assert.equal(got, want, `${label} — 기대 ${want}, 실제 ${got}`); };

// ── 방향: 실제로 틀렸던 사례 ────────────────────────────────────────────────
T('나리타 방향 반대',
  directionConflict('[시간지정/교환불필요] 도쿄 공항 리무진 버스 (시내 > 나리타 공항)',
                    '[시간지정/교환불필요] 도쿄 공항 리무진 버스 (나리타 공항 > 시내)'), true);
T('같은 방향은 충돌 아님',
  directionConflict('도쿄 공항 리무진 버스 (나리타 공항 > 시내)',
                    '도쿄 리무진 (나리타 공항 → 시내)'), false);
T('방향 표시가 없으면 충돌 아님', directionConflict('도쿄 스카이트리 전망대', '도쿄 스카이트리 전망대 티켓'), false);
T('하루카 같은 방향(공항출발)',
  directionConflict('하루카 특급 간사이 공항 > 교토 편도', '하루카 간사이공항 → 교토 편도(공항출발)'), false);

// ── 편도/왕복 ───────────────────────────────────────────────────────────────
T('편도 vs 왕복', tripConflict('국광버스 편도 티켓', '국광버스 왕복 티켓'), true);
T('왕복 vs 왕복', tripConflict('국광버스 왕복 티켓', '타오위안 왕복 버스'), false);
T('"편도, 왕복" 선택형은 충돌 아님', tripConflict('리무진 버스 e티켓 (편도, 왕복)', '리무진 버스 편도'), false);

// ── 이용 기간·권종 ──────────────────────────────────────────────────────────
T('3일권 vs 5일권', durationConflict('JR 간사이 미니패스 3일권', 'JR 서일본 간사이 패스 5일권'), true);
T('1/2일권 vs 1일권 (겹치면 충돌 아님)', durationConflict('오사카 주유패스 (1/2일권)', '오사카 주유패스 디지털 1일권'), false);
T('기간 표시 없으면 충돌 아님', durationConflict('자금성 입장권', '베이징 자금성 입장권'), false);
T('익스프레스 패스 7 vs 4', gradeConflict('유니버셜 익스프레스 패스 7', '유니버셜 익스프레스 패스 4'), true);

// ── 층·구역 ─────────────────────────────────────────────────────────────────
T('바이욕 82층 vs 79층', floorConflict('방콕 바이욕 82층 크리스탈 그릴', '방콕 바이욕 79층 스텔라 팰리스'), true);
T('층 표시 없으면 충돌 아님', floorConflict('바이욕 스카이 전망대', '바이욕 타워 전망대'), false);
T('홍극장 vs 조양극장', zoneConflict('베이징 조양서커스 홍극장', '베이징 정통 조양서커스 조양극장'), true);

// ── 단독 / 묶음 ─────────────────────────────────────────────────────────────
{
  const solo = bundleOf('도쿄 스카이트리 전망대 입장권', ['* 스카이트리 전망대 입장권']);
  const combo = bundleOf('스카이트리 전망대 & 스미다 수족관 입장권', ['* 스카이트리 전망대 입장권', '* 스미다 수족관 입장권']);
  T('단독은 묶음 아님', solo.bundle, false);
  T('이름에 &가 있으면 묶음', combo.byName, true);
  T('included 에 시설 두 종류면 묶음', combo.byIncluded, true);
  T('단독 vs 묶음은 충돌', bundleConflict(solo, combo), true);
  // included 개수만으로 판단하지 않는다 — 한 줄에 몰아 쓴 묶음도 잡아야 한다
  const oneLine = bundleOf('콜로세움 + 포로 로마노 입장권', ['콜로세움 입장권, 포로 로마노 입장권 포함']);
  T('한 줄로 쓴 묶음도 묶음', oneLine.bundle, true);
  // 줄이 여러 개라도 같은 시설 설명이면 묶음이 아니다
  const manyLines = bundleOf('자금성 입장권', ['* 자금성 입장권', '* 한국어 음성 안내']);
  T('줄이 둘이어도 시설이 하나면 단독', manyLines.byIncluded, false);
}

// ── 유형 ────────────────────────────────────────────────────────────────────
T('일정이 있으면 투어', typeOf('교토 일일 버스투어', { itineraries: [{}, {}] }), 'tour');
T('일정이 비어도 이름이 투어면 투어', typeOf('오사카 교토 일일 버스 투어', { itineraries: [] }), 'tour');
T('입장권', typeOf('자금성 입장권', { itineraries: [], category: '입장권' }), 'admission');
T('교통', typeOf('공항 리무진 버스', { itineraries: [], category: '이동·교통' }), 'transport');
T('입장권 vs 교통은 충돌', typeConflict('admission', 'transport'), true);
T('모르면 충돌 아님', typeConflict('unknown', 'transport'), false);

// ── 종합 판정 ───────────────────────────────────────────────────────────────
{
  // 실제로 자동 확정됐어야 하는 것
  const ok = judgeMatch(
    { name: '홍콩 디즈니랜드 입장권', region: '홍콩', included: ['* 디즈니랜드 입장권'], category: '입장권', price: 70000 },
    { name: '디즈니랜드 입장권', regionText: '홍콩 ∙ 입장권', included: ['* 디즈니랜드 입장권'], category: '입장권', price: 72000 },
  );
  T('같은 상품은 확정', ok.verdict, '확정');

  // 실제로 틀렸던 것 — 이제 걸러져야 한다
  const dir = judgeMatch(
    { name: '도쿄 공항 리무진 버스 (시내 > 나리타 공항)', region: '도쿄', category: '이동·교통', price: 11869 },
    { name: '도쿄 공항 리무진 버스 (나리타 공항 > 시내)', regionText: '도쿄 ∙ 이동·교통', category: '이동·교통', price: 11869 },
  );
  T('방향 반대는 제외', dir.verdict, '제외');
  assert.ok(dir.reasons.includes('방향 반대'), '이유에 방향이 있어야 한다');

  const bundle = judgeMatch(
    { name: '도쿄 스카이트리 전망대', region: '도쿄', included: ['* 스카이트리 전망대 입장권'], category: '입장권', price: 20000 },
    { name: '스카이트리 전망대 & 스미다 수족관 입장권', regionText: '도쿄 ∙ 입장권', included: ['* 전망대 입장권', '* 수족관 입장권'], category: '입장권', price: 19400 },
  );
  T('묶음 섞임은 보류 (확신 못 하므로 사람이 봄)', bundle.verdict, '보류');

  const car = judgeMatch(
    { name: '도쿄 디즈니랜드 입장권', region: '도쿄', category: '입장권', price: 80000 },
    { name: '디즈니랜드·디즈니씨 단독 차량', regionText: '도쿄 ∙ 이동·교통', category: '이동·교통', price: 82000 },
  );
  T('입장권↔차량은 보류', car.verdict, '보류');

  const gap = judgeMatch(
    { name: '싱가포르 동물원 티켓', region: '싱가포르', category: '입장권', price: 21100 },
    { name: '싱가포르 동물원 티켓', regionText: '싱가포르 ∙ 입장권', category: '입장권', price: 60000 },
  );
  T('가격이 2배 넘으면 보류', gap.verdict, '보류');

  const tour = judgeMatch(
    { name: '교토 일일 버스투어', region: '교토', category: '투어', price: 50000 },
    { name: '교토 일일 버스투어', regionText: '교토 ∙ 투어', category: '투어', itineraries: [{}], price: 52000 },
  );
  T('투어는 보류', tour.verdict, '보류');
}

// 제외는 '확신하는 것'만이어야 한다 — 지역·묶음·유형만으로 제외하면 맞는 짝을 잃는다
{
  const region = judgeMatch(
    { name: '교토 철도박물관 입장권', region: '교토', category: '입장권', price: 12400 },
    { name: '교토 철도박물관 입장권', regionText: '오사카 ∙ 입장권', category: '입장권', price: 12000 },
  );
  T('지역 표기만 다르면 제외가 아니라 보류', region.verdict, '보류');
}
// ── 코드 검토(2026-12-08)에서 나온 결함들 — 다시 깨지지 않게 사례로 박아 둔다 ──────
{
  const seoul = { region: '서울', category: '입장권', price: 20000 };
  // 이름 겹침을 한쪽 기준으로만 재면, 짧은 이름이 긴 이름에 들어가기만 해도 통과한다
  T('내용이 더 붙은 상품은 확정 아님',
    judgeMatch({ ...seoul, name: '서울 전망대 입장권' },
               { name: '서울 전망대 입장권 야간 특별전', regionText: '서울 ∙ 입장권', category: '입장권', price: 21000 }).verdict !== '확정', true);

  // 묶음 여부만 비교하면 구성품이 달라도 통과한다
  T('묶음끼리도 구성품이 다르면 확정 아님',
    judgeMatch({ ...seoul, name: 'A입장권 + B입장권', included: ['A입장권', 'B입장권'] },
               { name: 'A입장권 + C입장권', regionText: '서울 ∙ 입장권', included: ['A입장권', 'C입장권'], category: '입장권', price: 21000 }).verdict !== '확정', true);

  // '모름'을 '같음'으로 취급하면 안 된다 — 한쪽에만 기간이 있으면 사람이 봐야 한다
  T('한쪽만 기간이 있으면 확정 아님',
    judgeMatch({ ...seoul, name: '도쿄 패스', region: '도쿄' },
               { name: '도쿄 패스 3일권', regionText: '도쿄 ∙ 입장권', category: '입장권', price: 21000 }).verdict !== '확정', true);

  // 범위 표기를 끝점 두 개로만 읽으면 그 사이 값이 제외된다
  T('1~3일권 과 2일권은 제외 아님 (범위)', durationConflict('뉴욕 패스 1~3일권', '뉴욕 패스 2일권'), false);
  // 자바스크립트 \b 는 한글에서 안 잡힌다 — '일' 뒤가 한글이어도 기간을 읽어야 한다
  T('3일 이용권 vs 5일 이용권은 제외', durationConflict('3일 이용권', '5일 이용권'), true);
  T('2박3일 처럼 붙여 쓴 것도 읽는다', durationConflict('2박3일 패스', '2박3일 패스 디지털'), false);
  // 층도 묶어 쓰는 표기가 있다
  T('79/82층 과 82층은 제외 아님', floorConflict('바이욕 79/82층 뷔페', '바이욕 82층 뷔페'), false);
  T('82층 과 79층은 제외', floorConflict('바이욕 82층', '바이욕 79층'), true);

  // 고치다가 멀쩡한 짝을 잃지 않았는지
  T('같은 상품은 여전히 확정',
    judgeMatch({ region: '홍콩', category: '입장권', price: 70000, name: '홍콩 디즈니랜드 입장권', included: ['디즈니랜드 입장권'] },
               { name: '디즈니랜드 입장권', regionText: '홍콩 ∙ 입장권', included: ['디즈니랜드 입장권'], category: '입장권', price: 72000 }).verdict, '확정');
}

console.log('OK — 같은 상품 판정 규칙 6갈래 + 종합 판정 + 제외/보류 + 검토 지적 9가지 통과');
