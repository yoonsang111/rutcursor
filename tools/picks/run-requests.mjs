// 실제 발굴: requests/*.json 중 아직 결과(docs/picks/<이름>.json)가 없는 것을 하나씩 발굴하고
// 결과를 docs/picks/<이름>.json 으로 쓴다. 제휴 링크 변환은 항상 켠다.
// 등록은 여기서 하지 않는다: 결과 파일이 main 에 합쳐지면 Register Daily Picks 가 임시저장으로 등록한다.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const PICKS_DIR = path.resolve('../../docs/picks');
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date()); // YYYY-MM-DD
fs.mkdirSync(PICKS_DIR, { recursive: true });
fs.mkdirSync('out', { recursive: true });

const made = [];
for (const file of fs.readdirSync('requests').filter((f) => f.endsWith('.json')).sort()) {
  const name = file.replace(/\.json$/, '');
  const target = path.join(PICKS_DIR, `${name}.json`);
  if (fs.existsSync(target)) {
    console.log(`(건너뜀) ${name}: 이미 결과가 있습니다 → docs/picks/${name}.json`);
    continue;
  }
  console.log(`\n████ ${name} ████`);
  const out = `out/${name}.json`;
  const r = spawnSync(process.execPath, ['trial-pick.mjs', path.join('requests', file)], {
    stdio: 'inherit',
    env: { ...process.env, PICK_CONVERT: '1', PICK_DESCRIBE: '1', PICK_OUT: out },
  });
  if (r.status !== 0 || !fs.existsSync(out)) {
    console.log(`❌ ${name}: 발굴 실패 (결과 파일 없음)`);
    continue;
  }
  const item = JSON.parse(fs.readFileSync(out, 'utf8'));
  if (Object.keys(item.links || {}).length < 2) {
    console.log(`❌ ${name}: 찾은 판매처가 ${Object.keys(item.links || {}).length}곳뿐이라 올리지 않습니다`);
    continue;
  }
  fs.writeFileSync(target, JSON.stringify({ date: today, source: 'mac-picks', request: name, items: [item] }, null, 2) + '\n');
  made.push(name);
  console.log(`✅ ${name}: docs/picks/${name}.json`);
}
fs.writeFileSync('out/made.txt', made.join('\n'));
console.log(`\n새 결과 ${made.length}건${made.length ? `: ${made.join(', ')}` : ''}`);
