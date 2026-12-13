// 이미 등록된 상품에 빠진 판매처 링크를 맥북에서 다시 찾아 만든다 (예: 와그 로그인이 풀려 빠진 와그 링크).
// 요청 파일(requests/<이름>.json)의 고르기 규칙 그대로, 지정한 판매처만 검색 → 고르기 → 제휴 링크 변환.
// 결과: out/fill/<이름>.json (운영 반영은 GitHub 의 Fill Partner Links 두 번째 단계가 한다)
// 사용법: FILL_NAMES="이름1 이름2" FILL_SITES="waug" node fill-links.mjs
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const names = String(process.env.FILL_NAMES || '').split(/[\s,]+/).filter(Boolean);
const sites = String(process.env.FILL_SITES || 'waug').split(/[\s,]+/).filter(Boolean);
if (!names.length) {
  console.error('FILL_NAMES 에 요청 이름을 넣어 주세요 (예: osaka-kaiyukan shibuya-sky)');
  process.exit(1);
}
fs.mkdirSync('out/fill', { recursive: true });
const done = [];
const none = [];
for (const name of names) {
  const reqFile = path.join('requests', `${name}.json`);
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(name) || !fs.existsSync(reqFile)) {
    console.log(`\n⚠️ ${name}: 요청 파일이 없습니다 (${reqFile})`);
    none.push(name);
    continue;
  }
  const cfg = { ...JSON.parse(fs.readFileSync(reqFile, 'utf8')), sites, convert: true, describe: false };
  const tmp = path.join('out', `fill-${name}.cfg.json`);
  fs.writeFileSync(tmp, JSON.stringify(cfg));
  const out = path.join('out', 'fill', `${name}.json`);
  console.log(`\n████ ${name} (${sites.join(', ')}) ████`);
  const r = spawnSync('node', ['trial-pick.mjs', tmp], { stdio: 'inherit', env: { ...process.env, PICK_OUT: out, PICK_CONVERT: '1', PICK_DESCRIBE: '' } });
  const links = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')).links || {} : {};
  if (r.status === 0 && Object.keys(links).length) done.push(name);
  else {
    none.push(name);
    fs.rmSync(out, { force: true });
  }
}
console.log(`\n찾아서 만든 것 ${done.length}건: ${done.join(', ')}\n못 찾음 ${none.length}건: ${none.join(', ')}`);
