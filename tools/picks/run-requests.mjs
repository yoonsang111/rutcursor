// 실제 발굴: requests/*.json 중 아직 결과(docs/picks/<이름>.json)가 없는 것을 하나씩 발굴하고
// 결과를 docs/picks/<이름>.json 으로 쓴다. 제휴 링크 변환은 항상 켠다.
// 등록은 여기서 하지 않는다: 결과 파일이 main 에 합쳐지면 Register Daily Picks 가 임시저장으로 등록한다.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadExisting, pageKey } from './existing.mjs';

const PICKS_DIR = path.resolve('../../docs/picks');
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()); // YYYY-MM-DD
fs.mkdirSync(PICKS_DIR, { recursive: true });
fs.mkdirSync('out', { recursive: true });

const SKIP_DIR = path.join(PICKS_DIR, 'skipped');
fs.mkdirSync(SKIP_DIR, { recursive: true });
// 다른 이름으로 같은 상품을 또 등록하지 않게: 이미 쓰인 판매처 상품 주소
const existing = await loadExisting();
const skip = (name, req, reason) => {
  fs.writeFileSync(path.join(SKIP_DIR, `${name}.json`), JSON.stringify({ date: today, request: name, name: req.name, keyword: req.keyword, reason }, null, 2) + '\n');
  skipped.push(name);
  console.log(`⏭️ ${name}: ${reason} (다시 시도하지 않음 — docs/picks/skipped/${name}.json 을 지우면 다시 함)`);
};
const linkList = (links = {}) => Object.values(links).flatMap((v) => (Array.isArray(v) ? v : [v])).filter(Boolean);

const made = [];
const skipped = [];
let pending = false;
for (const file of fs.readdirSync('requests').filter((f) => f.endsWith('.json')).sort()) {
  const name = file.replace(/\.json$/, '');
  const target = path.join(PICKS_DIR, `${name}.json`);
  if (fs.existsSync(target) || fs.existsSync(path.join(SKIP_DIR, `${name}.json`))) continue; // 이미 처리함
  const req = JSON.parse(fs.readFileSync(path.join('requests', file), 'utf8'));
  console.log(`\n████ ${name} ████`);
  const out = `out/${name}.json`;
  const r = spawnSync(process.execPath, ['trial-pick.mjs', path.join('requests', file)], {
    stdio: 'inherit',
    env: { ...process.env, PICK_CONVERT: '1', PICK_DESCRIBE: '1', PICK_OUT: out },
  });
  if (r.status === 75) {
    // Claude 사용량 부족: 이 요청과 남은 요청은 다음 실행(5시간 30분 뒤)에 이어서
    pending = true;
    console.log(`⏸️ ${name}: 대기 — 남은 요청도 다음 실행에서 이어서 합니다`);
    break;
  }
  if (r.status === 76) {
    skip(name, req, '상세 페이지를 2곳 미만 읽어 설명을 쓸 수 없음');
    continue;
  }
  if (r.status === 77) {
    skip(name, req, 'Claude 가 설명을 쓰지 못함 (판매처 상세 내용이 상품과 맞지 않는 등 — 로그 확인)');
    continue;
  }
  if (r.status !== 0 || !fs.existsSync(out)) {
    console.log(`❌ ${name}: 발굴 실패 (결과 파일 없음) — 다음 실행에서 다시`);
    continue;
  }
  const item = JSON.parse(fs.readFileSync(out, 'utf8'));
  if (Object.keys(item.links || {}).length < 2) {
    skip(name, req, `찾은 판매처가 ${Object.keys(item.links || {}).length}곳뿐`);
    continue;
  }
  // 판매처 상품이 이미 등록된 상품과 2곳 이상 같으면 이름이 달라도 같은 상품
  const mine = linkList(item.links).map((l) => pageKey(l.productUrl || l.url));
  const same = [...new Set(mine.filter((k) => existing.pages.has(k)))];
  if (same.length >= 2) {
    skip(name, req, `이미 등록된 상품과 판매처 상품이 ${same.length}곳 같음 (${same.slice(0, 3).join(', ')})`);
    continue;
  }
  mine.forEach((k) => existing.pages.add(k));
  fs.writeFileSync(target, JSON.stringify({ date: today, source: 'mac-picks', request: name, items: [item] }, null, 2) + '\n');
  made.push(name);
  console.log(`✅ ${name}: docs/picks/${name}.json`);
}
fs.writeFileSync('out/made.txt', made.join('\n'));
fs.writeFileSync('out/skipped.txt', skipped.join('\n'));
// 사용량 부족으로 멈췄다는 표시: 다음 실행(02:30)은 새 요청 대신 남은 요청부터 한다
const MARKER = path.join(PICKS_DIR, 'paused.txt');
if (pending) fs.writeFileSync(MARKER, `${today} ${new Date().toISOString()} 사용량 부족 등으로 멈춤\n`);
else fs.rmSync(MARKER, { force: true });
if (pending) console.log('\n⏸️ Claude 사용량 부족 등으로 멈췄습니다. 남은 요청은 다음 실행(21:00 다음은 02:30)에서 이어서 합니다.');
console.log(`\n새 결과 ${made.length}건${made.length ? `: ${made.join(', ')}` : ''} / 건너뜀 ${skipped.length}건${skipped.length ? `: ${skipped.join(', ')}` : ''}`);
