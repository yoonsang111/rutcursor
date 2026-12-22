// 매일 자동 발굴: 오늘 찾을 상품 요청을 맥북의 Claude Code 로 만든다 (기존 상품과 겹치지 않게).
// 결과: requests/<이름>.json 여러 개 (run-requests.mjs 가 이어서 발굴)
import fs from 'node:fs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { findClaude, isUsageLimit } from './describe.mjs';
import { loadExisting, nameOverlapWith } from './existing.mjs';

const COUNT = Math.min(20, Math.max(1, Number(process.env.DAILY_COUNT) || 15));
// PLAN_MODE=if-not-paused: 지난 실행이 Claude 사용량 부족으로 멈췄으면(docs/picks/paused.txt) 새로 만들지 않고 남은 요청부터
if (process.env.PLAN_MODE === 'if-not-paused') {
  const marker = '../../docs/picks/paused.txt';
  if (fs.existsSync(marker)) {
    console.log(`지난 실행이 사용량 부족으로 멈춰서 남은 요청부터 마저 합니다 (새 요청은 만들지 않음): ${fs.readFileSync(marker, 'utf8').trim()}`);
    process.exit(0);
  }
  console.log('지난 실행이 끝까지 돌아서 새 요청을 만듭니다');
}
const existing = await loadExisting();
console.log(`기존 상품명 ${existing.names.length}개, 판매처 상품 주소 ${existing.pages.size}개를 피해서 ${COUNT}개를 고릅니다`);

const SITES = ['myrealtrip', 'klook', 'kkday', 'waug', 'tripcom', 'nol'];
const INSTRUCTION = `한국인 여행자를 위한 해외 투어·티켓 가격 비교 사이트 TourStream 에 새로 올릴 상품 ${COUNT + 5}개를 골라 주세요.
표준 입력에 이미 있는 상품 목록이 있어요. 그 목록과 같은 명소·같은 상품은 이름이 달라도(별칭·영문·띄어쓰기 차이 포함) 절대 고르지 마세요. 도구는 쓰지 마세요.

고르는 기준:
- 마이리얼트립·클룩·KKday·와그·트립닷컴·NOL 같은 한국 여행 사이트에서 여러 곳이 함께 파는 인기 상품
- 한 명소의 입장권·티켓·탑승권·체험(예: 전망대, 테마파크, 워터파크, 아쿠아리움, 케이블카, 크루즈, 공연)처럼 판매처끼리 같은 상품으로 비교하기 쉬운 것. 여러 곳을 도는 투어·차량·패스·숙박은 제외
- 나라와 도시를 골고루 (일본·동남아·유럽·미주·대양주 등), 한 도시에 2개 이하

각 상품 형식:
{"request_name": "영문 소문자-숫자-하이픈 (예: tokyo-skytree)",
 "keyword": "판매처 검색창에 넣을 한국어 검색어 (짧게, 예: 도쿄 스카이트리)",
 "name": "우리 사이트 상품명 (예: 도쿄 스카이트리 전망대 입장권)",
 "destination": "도시, 나라 (예: 도쿄, 일본)",
 "destination_en": "destination 의 도시, 나라를 영어 주소용 이름으로 (소문자·하이픈, 흔히 쓰는 영어 이름, 예: tokyo, japan / ho-chi-minh, vietnam)",
 "category": "티켓/입장권 또는 투어/액티비티",
 "must": ["판매처 상품명에 꼭 들어갈 명소 고유 이름 1개 (예: 스카이트리). '입장권' 같은 일반어 금지"],
 "prefer": ["가점 단어 3~4개 (예: 입장권, 티켓, 전망대)"],
 "avoid": ["다른 종류 상품을 거를 감점 단어 (투어, 전세, 차량, 픽업, 가이드, 셔틀, 패스, 불포함, 당일치기, 콤보 + 상품에 맞게 추가)"]}

출력: 다른 말 없이 JSON 배열 하나만.`;

const material = `이미 있는 상품 (겹치면 안 됨):\n${existing.names.map((n) => `- ${n}`).join('\n')}\n\n이미 쓴 검색어:\n${existing.keywords.map((k) => `- ${k}`).join('\n')}`;
const bin = findClaude();
const r = spawnSync(bin, ['-p', INSTRUCTION, '--output-format', 'text', '--disallowedTools', 'Bash,Edit,Write,WebFetch,WebSearch,NotebookEdit'], {
  input: material,
  encoding: 'utf8',
  cwd: os.tmpdir(),
  timeout: 300000,
  maxBuffer: 10 * 1024 * 1024,
});
if (r.error || r.status !== 0) {
  const msg = r.error?.message || (r.stderr || r.stdout || '').slice(0, 300);
  if (isUsageLimit(msg)) {
    console.log(`⏸️ Claude 사용량 부족으로 이번엔 새 요청을 못 만들었습니다. 다음 실행에서 만듭니다: ${msg}`);
    process.exit(0);
  }
  console.error(`❌ 오늘의 상품 정하기 실패: ${msg}`);
  process.exit(1);
}
const m = String(r.stdout).match(/\[[\s\S]*\]/);
if (!m) {
  console.error(`❌ 응답에서 목록을 못 찾음: ${String(r.stdout).slice(0, 300)}`);
  process.exit(1);
}

const picked = [];
for (const q of JSON.parse(m[0])) {
  if (picked.length >= COUNT) break;
  const name = String(q.request_name || '').trim();
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(name) || !q.keyword || !q.name || !Array.isArray(q.must) || !q.must.length) {
    console.log(`(형식 오류로 뺌) ${JSON.stringify(q).slice(0, 120)}`);
    continue;
  }
  const req = {
    keyword: String(q.keyword),
    name: String(q.name),
    destination: String(q.destination || ''),
    // 사이트 주소(/region/tokyo)에 쓸 영어 이름. 없으면 새 지역이 한글 발음 주소가 되어 사이트맵에서 빠진다
    destinationEn: String(q.destination_en || ''),
    category: String(q.category || '티켓/입장권'),
    must: q.must.map(String),
    prefer: (q.prefer || ['입장권', '티켓']).map(String),
    avoid: [...new Set([...(q.avoid || []), '투어', '전세', '차량', '픽업', '가이드', '셔틀', '패스', '불포함', '당일치기', '콤보'].map(String))],
    pin: {},
    sites: SITES,
    convert: true,
    auto: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()),
  };
  const hit = nameOverlapWith(req, existing);
  if (hit || fs.existsSync(`requests/${name}.json`)) {
    console.log(`(겹쳐서 뺌) ${req.name} ← ${hit || `requests/${name}.json`}`);
    continue;
  }
  fs.writeFileSync(`requests/${name}.json`, JSON.stringify(req, null, 2) + '\n');
  existing.names.push(req.name); // 같은 날 안에서도 겹치지 않게
  existing.keywords.push(req.keyword);
  picked.push(`${name} · ${req.name}`);
}
console.log(`\n오늘의 요청 ${picked.length}개:\n${picked.map((p) => `  - ${p}`).join('\n')}`);
