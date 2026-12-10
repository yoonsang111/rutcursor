// 2026-10-14 상품 정책 시험: 공개 상태(초안·공개·숨김·분류 필요)와 판매처 예약 가능 여부, 저장 안전성
// 실제 서버를 임시 데이터 폴더로 띄워 HTTP로 확인 (운영 데이터·외부 네트워크 사용 안 함)
// 실행: node --test packages/server/test/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const freePort = () => new Promise((resolve) => { const srv = require('net').createServer(); srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); }); }); // 시험 포트는 운영체제가 빈 포트를 줌 (시험 파일끼리 겹치지 않게)

const KEY = 'test-admin-key-0123456789abcdef';
const IMG = 'https://img.example.com/real.jpg';
const now = Date.now();
const iso = ms => new Date(ms).toISOString();
const ok = (extra = {}) => ({ status: 'available', source: '판매처 페이지', checkedAt: iso(now - 3600e3), scope: { whole: true }, ...extra }); // 7차: 예약 가능도 확인 범위 필수
const stopped = (extra = {}) => ({ status: 'unavailable', reason: 'sales_stopped', source: '판매처 페이지', checkedAt: iso(now - 3600e3), scope: { whole: true }, ...extra });
const link = (partner, availability) => ({ partner, url: `https://${partner.toLowerCase()}.example.com/p`, source: 'manual', externalId: `ext-${partner}`, ...(availability ? { availability } : {}) });

function seed() {
  return [
    { id: '1', name: '공개 상품', publishStatus: 'published', isAvailable: true, images: [IMG], views: 0, internalNote: '내부 메모', clientRequestId: 'req-1', approvals: [{ by: '대표' }],
      partnerLinks: [link('A', ok()), link('B', stopped()), link('C')] },
    { id: '2', name: '초안 상품', publishStatus: 'draft', isAvailable: false, images: [IMG], views: 0, partnerLinks: [link('A', ok())] },
    { id: '3', name: '숨긴 상품(예전 공개)', publishStatus: 'hidden', isAvailable: false, images: [IMG], views: 5, partnerLinks: [link('A', ok())] },
    { id: '4', name: '예전 비활성', isAvailable: false, images: [IMG], views: 0, partnerLinks: [link('A')] }, // 이전 전 데이터 → 분류 필요
    { id: '5', name: '예전 활성', isAvailable: true, images: [IMG], views: 0, partnerLinks: [link('A')] }, // 이전 전 데이터 → 공개
    { id: '6', name: '모두 판매 중지', publishStatus: 'published', isAvailable: true, images: [IMG], views: 0, partnerLinks: [link('A', stopped()), link('B', stopped({ reason: 'temporary_soldout' }))] },
    { id: '7', name: '하나 중지 하나 미확인', publishStatus: 'published', isAvailable: true, images: [IMG], views: 0, partnerLinks: [link('A', stopped()), link('B', { status: 'unknown', reason: 'captcha', checkedAt: iso(now) })] },
    { id: '8', name: '특정 날짜만 품절', publishStatus: 'published', isAvailable: true, images: [IMG], views: 0,
      partnerLinks: [link('A', { status: 'unavailable', reason: 'temporary_soldout', source: '판매처 달력', checkedAt: iso(now - 10 * 86400e3), scope: { whole: false, dates: ['2026-12-24'], options: ['성인'] } })] },
    { id: '9', name: '공개 placeholder', publishStatus: 'published', isAvailable: true, images: ['https://via.placeholder.com/300'], views: 0, partnerLinks: [link('A')] },
  ];
}

const OFFICE_KEY = 'test-office-key-0123456789abcdef';
async function startServer(products = seed(), env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-policy-'));
  fs.writeFileSync(path.join(dir, 'products.json'), JSON.stringify(products));
  fs.writeFileSync(path.join(dir, 'counter.json'), '10');
  const port = await freePort();
  const proc = spawn(process.execPath, [path.join(__dirname, '../src/index.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: dir, ADMIN_API_KEY: KEY, OFFICE_API_KEY: OFFICE_KEY, ...env }, stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}/api`;
  for (let i = 0; i < 100; i++) { try { await fetch(`${base}/counter`); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
  return { base, dir, file: path.join(dir, 'products.json'), stored: () => JSON.parse(fs.readFileSync(path.join(dir, 'products.json'), 'utf8')), stop: () => new Promise((r) => { if (proc.exitCode !== null || proc.signalCode !== null) return r(); proc.once('exit', r); proc.kill(); }) };
}
const admin = { 'x-admin-key': KEY, 'Content-Type': 'application/json' };
const office = { ...admin, 'x-tourstream-actor': 'office' };
const json = r => r.json();

test('공개 상태: 비로그인은 공개만(목록·상세·조회수·통계·분류), 관리자는 초안·숨김·분류 필요까지', async () => {
  const s = await startServer();
  try {
    const pub = await fetch(`${s.base}/products`);
    assert.equal(pub.headers.get('cache-control'), 'no-cache');
    const list = await pub.json();
    assert.deepEqual(list.map(p => p.id).sort(), ['1', '5', '6', '7', '8', '9'], '초안·숨김·분류 필요 제외, 예전 활성은 공개 유지');
    for (const id of ['2', '3', '4']) {
      assert.equal((await fetch(`${s.base}/products/${id}`)).status, 404, `상세 ${id}`);
      assert.equal((await fetch(`${s.base}/products/${id}/view`, { method: 'POST', headers: { 'user-agent': 'Mozilla/5.0' } })).status, 404, `조회수 ${id}`);
    }
    const metrics = await json(await fetch(`${s.base}/metrics/views`));
    assert.ok(![...metrics.topBy7d, ...metrics.topBy30d].some(m => ['2', '3', '4'].includes(m.id)));
    const adminRes = await fetch(`${s.base}/products`, { headers: admin });
    assert.equal(adminRes.headers.get('cache-control'), 'private, no-store', '관리자 응답은 어디에도 저장되지 않게');
    assert.match(adminRes.headers.get('vary') || '', /Cookie/);
    const all = await adminRes.json();
    assert.equal(all.length, 9);
    assert.deepEqual(Object.fromEntries(all.map(p => [p.id, p.publishStatus])), { 1: 'published', 2: 'draft', 3: 'hidden', 4: 'needs_classification', 5: 'published', 6: 'published', 7: 'published', 8: 'published', 9: 'published' });
    assert.equal((await fetch(`${s.base}/products/3`, { headers: admin })).status, 200, '관리자는 숨김 상세도 봄');
    // 로그인 쿠키(어드민 화면)로도 관리자 조회
    const login = await fetch(`${s.base}/admin/login`, { method: 'POST', headers: admin });
    const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    assert.equal((await json(await fetch(`${s.base}/products`, { headers: { cookie } }))).length, 9);
  } finally { await s.stop(); }
});

test('공개 API는 손님에게 필요한 칸만 (내부 메모·요청 번호·승인 이력·출처·외부 번호 제외), placeholder 사진 제외', async () => {
  const s = await startServer();
  try {
    const p1 = await json(await fetch(`${s.base}/products/1`, { headers: { 'user-agent': 'Mozilla/5.0' } }));
    const text = JSON.stringify(p1);
    for (const secret of ['internalNote', '내부 메모', 'clientRequestId', 'req-1', 'approvals', 'publishStatus', 'externalId', 'ext-A', '"source"', 'publishMigration']) assert.ok(!text.includes(secret), `공개 API에 ${secret}`);
    const p9 = (await json(await fetch(`${s.base}/products`))).find(p => p.id === '9');
    assert.deepEqual(p9.images, [], 'placeholder는 사진으로 내보내지 않음');
  } finally { await s.stop(); }
});

test('판매처 예약 가능 여부: 일부 중지면 계속 노출·중지 판매처만 버튼 주소 없음 / 모두 중지면 bookable none(상세 안내용으로 남김) / 하나라도 미확인이면 단정 안 함 / 특정 날짜 품절은 전체 중지 아님 / 예전 확인 표시', async () => {
  const s = await startServer();
  try {
    const list = await json(await fetch(`${s.base}/products`));
    const by = Object.fromEntries(list.map(p => [p.id, p]));
    assert.equal(by[1].bookable, 'available');
    const [a, b, c] = by[1].partnerLinks;
    assert.equal(a.availability.state, 'available'); assert.ok(a.url);
    assert.equal(b.availability.state, 'stopped'); assert.equal(b.url, undefined, '중지된 판매처는 예약 주소 없음');
    assert.equal(c.availability.state, 'unknown'); assert.ok(c.url, '미확인 판매처 버튼은 유지');
    assert.equal(by[6].bookable, 'none', '모든 판매처 중지 확인');
    assert.ok(by[6].partnerLinks.every(l => !l.url));
    assert.equal((await fetch(`${s.base}/products/6`, { headers: { 'user-agent': 'Mozilla/5.0' } })).status, 200, '상세 주소는 안내용으로 유지');
    assert.equal(by[7].bookable, 'unknown', '하나라도 미확인이면 모두 중지라고 단정하지 않음');
    assert.equal(by[8].bookable, 'available', '특정 날짜·옵션 품절은 상품 전체 중지가 아님');
    assert.equal(by[8].partnerLinks[0].availability.state, 'partial');
    assert.deepEqual(by[8].partnerLinks[0].availability.dates, ['2026-12-24']);
    assert.equal(by[8].partnerLinks[0].availability.stale, true, '10일 전 확인은 예전 확인으로 표시');
    assert.ok(by[8].partnerLinks[0].url);
    assert.equal(by[1].partnerLinks[0].availability.stale, false);
  } finally { await s.stop(); }
});

test('판매처 상태 입력 검사: 접근 실패·CAPTCHA·가격 누락은 판매 중지로 저장 불가 / 판매 종료는 근거 필요 / 불가 범위·출처·확인 시각 필수', async () => {
  const s = await startServer();
  try {
    const put = availability => fetch(`${s.base}/products/1/partner-availability`, { method: 'PUT', headers: admin, body: JSON.stringify({ updates: [{ externalId: 'ext-C', availability }] }) });
    for (const bad of [{ status: 'available', source: '판매처', checkedAt: iso(now) }, stopped({ reason: 'captcha' }), stopped({ reason: 'access_failed' }), stopped({ reason: 'price_missing' }), stopped({ reason: 'sales_ended' }), stopped({ scope: {} }), stopped({ source: '' }), stopped({ checkedAt: 'not-a-date' }), { status: 'sold?' }]) {
      const r = await put(bad);
      assert.equal(r.status, 400, JSON.stringify(bad));
    }
    assert.equal((await put({ status: 'unknown', reason: 'captcha', checkedAt: iso(now), scope: { dates: ['2026-12-24'], pax: ['성인 2명'] }, evidence: 'CAPTCHA 화면' })).status, 200, 'CAPTCHA는 확인 못 함으로');
    const unk = s.stored().find(p => p.id === '1').partnerLinks[2].availability;
    assert.deepEqual([unk.scope.dates, unk.scope.pax, unk.evidence], [['2026-12-24'], ['성인 2명'], 'CAPTCHA 화면'], '확인 못 함도 범위·근거 보존');
    assert.equal((await put(stopped({ reason: 'sales_ended', evidence: '판매처 공지: 2026-10-01 판매 종료' }))).status, 200, '근거 있는 판매 종료');
    assert.equal(s.stored().find(p => p.id === '1').partnerLinks[2].availability.evidence, '판매처 공지: 2026-10-01 판매 종료');
  } finally { await s.stop(); }
});

test('판매처 상태 갱신은 공개 상태를 바꾸지 않음: 숨긴 상품이 다시 팔려도 비공개, 공개 상품이 모두 중지돼도 공개 상태 유지', async () => {
  const s = await startServer();
  try {
    let r = await fetch(`${s.base}/products/3/partner-availability`, { method: 'PUT', headers: admin, body: JSON.stringify({ updates: [{ index: 0, availability: ok({ checkedAt: iso(Date.now()) }) }] }) });
    assert.equal(r.status, 200);
    assert.equal((await json(r)).publishStatus, 'hidden');
    assert.equal((await fetch(`${s.base}/products/3`)).status, 404, '숨김 유지');
    r = await fetch(`${s.base}/products/1/partner-availability`, { method: 'PUT', headers: admin, body: JSON.stringify({ updates: [{ externalId: 'ext-A', availability: stopped() }, { externalId: 'ext-C', availability: stopped() }] }) });
    assert.equal((await json(r)).publishStatus, 'published');
    const p1 = (await json(await fetch(`${s.base}/products`))).find(p => p.id === '1');
    assert.equal(p1.bookable, 'none');
    // 일반 수정으로 판매처 목록을 상태 없이 보내도(예전 어드민) 기존 상태가 지워지지 않음
    r = await fetch(`${s.base}/products/1`, { method: 'PUT', headers: admin, body: JSON.stringify({ partnerLinks: s.stored().find(p => p.id === '1').partnerLinks.map(({ availability, ...rest }) => rest) }) });
    assert.equal(r.status, 200);
    assert.ok(s.stored().find(p => p.id === '1').partnerLinks.every(l => l.availability?.status === 'unavailable'));
  } finally { await s.stop(); }
});

test('AI 사무실은 초안만: 공개 등록·공개 전환·숨김 해제 403, 초안 등록은 가능 / 관리자는 공개 가능', async () => {
  const s = await startServer();
  try {
    const draft = { name: '사무실 초안', images: [IMG], partnerLinks: [link('A')] };
    assert.equal((await fetch(`${s.base}/products`, { method: 'POST', headers: office, body: JSON.stringify({ ...draft, publishStatus: 'published' }) })).status, 403);
    assert.equal((await fetch(`${s.base}/products`, { method: 'POST', headers: office, body: JSON.stringify({ ...draft, isAvailable: true }) })).status, 403);
    const created = await fetch(`${s.base}/products`, { method: 'POST', headers: office, body: JSON.stringify({ ...draft, publishStatus: 'draft', isAvailable: false }) });
    assert.equal(created.status, 201);
    const id = (await created.json()).id;
    assert.equal((await fetch(`${s.base}/products/${id}`, { method: 'PUT', headers: office, body: JSON.stringify({ publishStatus: 'published' }) })).status, 403);
    assert.equal((await fetch(`${s.base}/products/3`, { method: 'PUT', headers: office, body: JSON.stringify({ publishStatus: 'draft' }) })).status, 403, '숨김 해제 불가');
    assert.equal((await fetch(`${s.base}/products/${id}`)).status, 404, '사무실 초안은 비공개');
    assert.equal((await fetch(`${s.base}/products/${id}`, { method: 'PUT', headers: admin, body: JSON.stringify({ publishStatus: 'published' }) })).status, 200, '관리자는 공개');
    assert.equal((await fetch(`${s.base}/products/${id}`, { headers: { 'user-agent': 'Mozilla/5.0' } })).status, 200);
  } finally { await s.stop(); }
});

test('공개 필수 검사는 모든 경로에 같게: 공개 등록 / 공개만 요청 / 공개 상품 사진을 placeholder로 수정 → 400, 관계없는 칸 수정은 그대로', async () => {
  const s = await startServer();
  try {
    const bad = { name: '사진 없음', images: ['https://via.placeholder.com/1'], partnerLinks: [link('A')] };
    assert.equal((await fetch(`${s.base}/products`, { method: 'POST', headers: admin, body: JSON.stringify({ ...bad, publishStatus: 'published' }) })).status, 400);
    // 2026-10-15 대표 결정(잘못된 입력을 조용히 지우지 않기): 예전 기대 '초안으로 저장하고 placeholder만 뺌' → 이제 400 (요청에 placeholder 사진)
    assert.equal((await fetch(`${s.base}/products`, { method: 'POST', headers: admin, body: JSON.stringify(bad) })).status, 400, '요청의 placeholder 사진은 거절');
    const d = await json(await fetch(`${s.base}/products`, { method: 'POST', headers: admin, body: JSON.stringify({ ...bad, images: [] }) }));
    assert.equal(d.publishStatus, 'draft', '기본은 초안');
    assert.deepEqual(d.images, []);
    assert.equal((await fetch(`${s.base}/products/${d.id}`, { method: 'PUT', headers: admin, body: JSON.stringify({ publishStatus: 'published' }) })).status, 400);
    assert.equal((await fetch(`${s.base}/products/${d.id}`, { method: 'PUT', headers: admin, body: JSON.stringify({ isAvailable: true }) })).status, 400, '예전 활성화 요청도 같은 검사');
    assert.equal((await fetch(`${s.base}/products/1`, { method: 'PUT', headers: admin, body: JSON.stringify({ images: ['https://placehold.co/600x400'] }) })).status, 400, '공개 상품 사진을 placeholder로');
    assert.equal(s.stored().find(p => p.id === '1').images[0], IMG, '거절되면 그대로');
    assert.equal((await fetch(`${s.base}/products/9`, { method: 'PUT', headers: admin, body: JSON.stringify({ tags: ['새 태그'] }) })).status, 200, '공개 필수와 관계없는 칸 수정은 가능');
    assert.deepEqual(s.stored().find(p => p.id === '9').images, [], '저장 때 placeholder 정리');
    // 예전 화면 호환: 공개 상품 비활성 = 숨김, 새 상품 비활성 = 초안
    const hid = await json(await fetch(`${s.base}/products/5`, { method: 'PUT', headers: admin, body: JSON.stringify({ isAvailable: false }) }));
    assert.equal(hid.publishStatus, 'hidden');
  } finally { await s.stop(); }
});

test('저장 실패: 쓰기 실패면 500이고 파일 그대로 / 파일이 깨지면 읽기·쓰기 모두 오류(빈 목록으로 덮어쓰지 않음) / 다시 보내도 같은 요청 번호는 하나', async () => {
  const s = await startServer();
  try {
    const before = fs.readFileSync(s.file, 'utf8');
    fs.chmodSync(s.dir, 0o555); // 폴더에 쓸 수 없게 → 임시 파일 만들기 실패
    try {
      const r = await fetch(`${s.base}/products/1`, { method: 'PUT', headers: admin, body: JSON.stringify({ name: '실패해야 함' }) });
      assert.equal(r.status, 500);
      const p = await fetch(`${s.base}/products`, { method: 'POST', headers: admin, body: JSON.stringify({ name: '재시도 상품', clientRequestId: 'retry-1' }) });
      assert.equal(p.status, 500, '저장 실패를 성공처럼 답하지 않음');
    } finally { fs.chmodSync(s.dir, 0o755); }
    assert.equal(fs.readFileSync(s.file, 'utf8'), before, '실패한 변경은 반영되지 않음');
    const again = [];
    for (let i = 0; i < 2; i++) again.push(await fetch(`${s.base}/products`, { method: 'POST', headers: admin, body: JSON.stringify({ name: '재시도 상품', clientRequestId: 'retry-1' }) }));
    assert.deepEqual(again.map(r => r.status), [201, 200]);
    assert.equal(s.stored().filter(p => p.name === '재시도 상품').length, 1);
    fs.writeFileSync(s.file, '{깨진 파일');
    assert.equal((await fetch(`${s.base}/products`)).status, 500);
    assert.equal((await fetch(`${s.base}/products/1`, { method: 'PUT', headers: admin, body: JSON.stringify({ name: 'x' }) })).status, 500);
    assert.equal(fs.readFileSync(s.file, 'utf8'), '{깨진 파일', '깨진 파일을 빈 목록으로 덮어쓰지 않음');
  } finally { await s.stop(); }
});

// 2026-10-14 9차 저장 구조: 상품 파일은 API 서버 하나만 쓴다. 스크립트는 API로 부탁
// 9차 2회차: 작성자 잠금 = 데이터 폴더마다 정해진 127.0.0.1 포트를 혼자 열어 둠 (운영체제가 하나만 허락, 죽으면 바로 풀림)
// (예전 시험 '잠금 파일 남음·죽은 잠금 정리·재부팅 전 잠금'은 잠금 파일이 없어져 아래 시험으로 바꿈)
const spawnServer = (dir, port, extra = {}) => spawn(process.execPath, [path.join(__dirname, '../src/index.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: dir, ADMIN_API_KEY: KEY, ...extra }, stdio: 'ignore' });
const waitUp = async (base) => { for (let i = 0; i < 150; i++) { try { await fetch(`${base}/counter`); return true; } catch { await new Promise(r => setTimeout(r, 100)); } } return false; };

test('작성자는 하나: 같은 데이터 폴더로 두 번째 서버는 시작하지 않고 첫 서버는 계속 저장 / 끝나면 바로 다음 서버가 시작', async () => {
  const s = await startServer();
  try {
    const second = spawnServer(s.dir, 0);
    const code = await new Promise(r => second.on('exit', r));
    assert.notEqual(code, 0, '두 번째 서버는 시작하지 않음');
    assert.equal((await fetch(`${s.base}/products/1`, { method: 'PUT', headers: admin, body: JSON.stringify({ name: '첫 서버 저장' }) })).status, 200);
    assert.equal(s.stored().find(p => p.id === '1').name, '첫 서버 저장');
  } finally { await s.stop(); }
  // 다른 데이터 폴더는 서로 막지 않음
  const other = await startServer();
  try { assert.equal((await fetch(`${other.base}/products`)).status, 200); } finally { await other.stop(); }
});

test('강제 종료(kill -9) 뒤 같은 데이터로 새 서버가 바로 시작 / 잠금 포트를 다른 프로그램이 쥐고 있으면 시작하지 않음(안전한 쪽)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-lock-'));
  const file = path.join(dir, 'products.json');
  fs.writeFileSync(file, JSON.stringify(seed()));
  const port1 = await freePort();
  const first = spawnServer(dir, port1);
  assert.ok(await waitUp(`http://127.0.0.1:${port1}/api`));
  first.kill('SIGKILL'); await new Promise(r => first.on('exit', r));
  const port2 = await freePort();
  const started = Date.now();
  const next = spawnServer(dir, port2);
  try {
    assert.ok(await waitUp(`http://127.0.0.1:${port2}/api`), '강제 종료 뒤 새 서버 시작');
    assert.ok(Date.now() - started < 10000, '기다리지 않고 바로');
    assert.equal((await fetch(`http://127.0.0.1:${port2}/api/products/1`, { method: 'PUT', headers: admin, body: JSON.stringify({ name: '다시 시작' }) })).status, 200);
  } finally { next.kill(); await new Promise(r => next.on('exit', r)); }
  // 잠금 포트를 이 시험 프로세스가 쥐면 서버는 기다린 뒤 시작하지 않음 (파일을 쓰지 않음)
  const { writerLockPort, writerLockKey } = await import('../src/writerLock.js'); // 9차 3회차: 열쇠 = 데이터 폴더 정체성(장치·inode)
  const lockPort = writerLockPort(await writerLockKey(dir));
  const holder = require('net').createServer();
  await new Promise(r => holder.listen({ host: '127.0.0.1', port: lockPort, exclusive: true }, r));
  const before = fs.readFileSync(file, 'utf8');
  const blocked = spawnServer(dir, await freePort());
  try { assert.notEqual(await new Promise(r => blocked.on('exit', r)), 0); } finally { holder.close(); }
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('가격 갱신 스크립트는 API로: 가격·통화·확인 시각 저장, 0·빈 값은 가격 삭제(0원·예전 가격 안 남김), 손님에게는 가격 있는 것만', async () => {
  const s = await startServer();
  try {
    const put = updates => fetch(`${s.base}/products/1/partner-prices`, { method: 'PUT', headers: admin, body: JSON.stringify({ updates }) });
    assert.equal((await put([{ externalId: 'ext-A', price: 30000 }])).status, 400, '통화 없으면 거절');
    assert.equal((await put([{ externalId: 'ext-A', price: 30000, priceCurrency: 'KRW' }])).status, 400, '확인 시각 없으면 거절 (지금 시각으로 채우지 않음)');
    assert.equal((await put([{ externalId: 'ext-A', price: 30000, priceCurrency: 'krw', priceConditions: '성인 1인', priceCheckedAt: iso(now) }])).status, 200);
    let a = s.stored().find(p => p.id === '1').partnerLinks[0];
    assert.deepEqual([a.price, a.priceCurrency, a.priceConditions, a.priceCheckedAt], [30000, 'KRW', '성인 1인', iso(now)]);
    assert.equal(a.availability.checkedAt, iso(now - 3600e3), '가격 갱신은 판매처 예약 확인 시각을 바꾸지 않음');
    let pub = (await json(await fetch(`${s.base}/products/1`, { headers: { 'user-agent': 'Mozilla/5.0' } }))).partnerLinks[0];
    assert.deepEqual([pub.price, pub.priceCurrency, pub.priceConditions], [30000, 'KRW', '성인 1인']);
    assert.equal((await put([{ externalId: 'ext-A', price: 0 }])).status, 200);
    a = s.stored().find(p => p.id === '1').partnerLinks[0];
    assert.deepEqual([a.price, a.priceCurrency, a.priceCheckedAt], [undefined, undefined, undefined], '0원은 가격 없음');
    pub = (await json(await fetch(`${s.base}/products/1`, { headers: { 'user-agent': 'Mozilla/5.0' } }))).partnerLinks[0];
    assert.equal(pub.price, undefined);
    // 일반 수정에서도 0원은 저장하지 않음
    const links = s.stored().find(p => p.id === '1').partnerLinks.map((l, i) => (i === 0 ? { ...l, price: 0 } : l));
    assert.equal((await fetch(`${s.base}/products/1`, { method: 'PUT', headers: admin, body: JSON.stringify({ partnerLinks: links, price: 0 }) })).status, 200);
    const p1 = s.stored().find(p => p.id === '1');
    assert.equal(p1.partnerLinks[0].price, undefined); assert.equal(p1.price, undefined);
    assert.equal((await fetch(`${s.base}/products/1/partner-prices`, { method: 'PUT', headers: { 'x-admin-key': OFFICE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ updates: [{ index: 0, price: 1 }] }) })).status, 403, '사무실 키로는 가격 갱신 불가');
  } finally { await s.stop(); }
});

test('숨김 반영: 공개 여부를 바꾸면 반영 중, 배포 알림(전용 키·읽은 시각 이후 변경은 그대로)으로 완료 / 손님 API에는 반영 상태 안 나감', async () => {
  const s = await startServer(seed(), { VISIBILITY_SYNC_KEY: 'sync-key-0123456789' });
  try {
    await fetch(`${s.base}/products/1`, { method: 'PUT', headers: admin, body: JSON.stringify({ publishStatus: 'hidden' }) });
    assert.equal((await fetch(`${s.base}/products/1`)).status, 404, 'API는 바로 숨김');
    const sync = s.stored().find(p => p.id === '1').visibilitySync;
    assert.deepEqual([sync.state, sync.from, sync.to], ['pending', 'published', 'hidden']);
    const admin1 = await json(await fetch(`${s.base}/products/1`, { headers: admin }));
    assert.equal(admin1.visibilitySync.state, 'pending', '관리자는 반영 중을 봄');
    const report = (key, fetchedAt) => fetch(`${s.base}/admin/visibility-synced`, { method: 'POST', headers: { 'x-visibility-sync-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify({ fetchedAt, runId: '42' }) });
    assert.equal((await report('wrong', iso(Date.now() + 1000))).status, 401);
    // 9차 2회차: 일반 수정으로 '완료'를 꾸미거나 지울 수 없음, 미래 시각·실행 번호 없는 알림은 거절
    for (const forged of [{ visibilitySync: { state: 'done' } }, { visibilitySync: null }, { tags: ['x'], visibilitySync: { state: 'done', since: iso(0) } }]) {
      assert.equal((await fetch(`${s.base}/products/1`, { method: 'PUT', headers: admin, body: JSON.stringify(forged) })).status, 200);
      assert.equal(s.stored().find(p => p.id === '1').visibilitySync.state, 'pending', JSON.stringify(forged));
    }
    assert.equal((await report('sync-key-0123456789', '2099-01-01T00:00:00Z')).status, 400, '미래 시각');
    assert.equal((await fetch(`${s.base}/admin/visibility-synced`, { method: 'POST', headers: { 'x-visibility-sync-key': 'sync-key-0123456789', 'Content-Type': 'application/json' }, body: JSON.stringify({ fetchedAt: iso(Date.now()) }) })).status, 400, '실행 번호 없음');
    assert.equal(s.stored().find(p => p.id === '1').visibilitySync.state, 'pending');
    assert.equal((await report('sync-key-0123456789', iso(Date.parse(sync.since) - 1000))).status, 200);
    assert.equal(s.stored().find(p => p.id === '1').visibilitySync.state, 'pending', '바꾸기 전에 상품을 읽은 빌드는 완료로 보지 않음');
    assert.deepEqual(await json(await report('sync-key-0123456789', iso(Date.now() + 1000))), { updated: 1 });
    assert.equal(s.stored().find(p => p.id === '1').visibilitySync.state, 'done');
    await fetch(`${s.base}/products/3`, { method: 'PUT', headers: admin, body: JSON.stringify({ publishStatus: 'published' }) });
    const pubText = JSON.stringify(await json(await fetch(`${s.base}/products`)));
    assert.ok(!pubText.includes('visibilitySync'), '손님 API에 반영 상태 없음');
  } finally { await s.stop(); }
  const noKey = await startServer();
  try {
    assert.equal((await fetch(`${noKey.base}/admin/visibility-synced`, { method: 'POST', headers: { 'x-visibility-sync-key': '', 'Content-Type': 'application/json' }, body: '{"fetchedAt":"2030-01-01T00:00:00Z"}' })).status, 401, '키를 정하지 않으면 알림을 받지 않음');
  } finally { await noKey.stop(); }
});

test('사무실 전용 키: 머리글을 빼도 초안 등록만 (공개 등록 403·수정 403·삭제 403), 조회는 초안까지 / 관리자 키는 그대로', async () => {
  const s = await startServer();
  try {
    const officeOnly = { 'x-admin-key': OFFICE_KEY, 'Content-Type': 'application/json' }; // x-tourstream-actor 없음
    const draft = { name: '사무실 초안', images: [IMG], partnerLinks: [link('A')] };
    assert.equal((await fetch(`${s.base}/products`, { method: 'POST', headers: officeOnly, body: JSON.stringify({ ...draft, publishStatus: 'published' }) })).status, 403);
    const created = await fetch(`${s.base}/products`, { method: 'POST', headers: officeOnly, body: JSON.stringify(draft) });
    assert.equal(created.status, 201);
    const id = (await created.json()).id;
    assert.equal((await fetch(`${s.base}/products/${id}`, { method: 'PUT', headers: officeOnly, body: JSON.stringify({ publishStatus: 'published' }) })).status, 403);
    assert.equal((await fetch(`${s.base}/products/1`, { method: 'DELETE', headers: officeOnly })).status, 403);
    assert.equal((await fetch(`${s.base}/products/1/partner-availability`, { method: 'PUT', headers: officeOnly, body: JSON.stringify({ updates: [{ index: 0, availability: null }] }) })).status, 403);
    assert.ok((await (await fetch(`${s.base}/products`, { headers: officeOnly })).json()).some(p => p.id === id), '사무실 키로 초안 조회 (비공개·중복 확인용)');
    assert.equal((await fetch(`${s.base}/products/${id}`)).status, 404, '손님에게는 안 보임');
    assert.equal((await fetch(`${s.base}/products/${id}`, { method: 'PUT', headers: admin, body: JSON.stringify({ publishStatus: 'published' }) })).status, 200, '관리자 키는 공개 가능');
  } finally { await s.stop(); }
});

test('이미 공개인 상품도 공개를 다시 요청하면 필수 검사 (placeholder만 남았으면 400)', async () => {
  const s = await startServer();
  try {
    assert.equal((await fetch(`${s.base}/products/9`, { method: 'PUT', headers: admin, body: JSON.stringify({ publishStatus: 'published' }) })).status, 400);
    assert.equal((await fetch(`${s.base}/products/9`, { method: 'PUT', headers: admin, body: JSON.stringify({ isAvailable: true }) })).status, 400);
    assert.equal((await fetch(`${s.base}/products/1`, { method: 'PUT', headers: admin, body: JSON.stringify({ publishStatus: 'published' }) })).status, 200, '정상 공개 상품은 그대로');
  } finally { await s.stop(); }
});

test('숨김·공개 전환 뒤 메인 사이트 다시 빌드 요청 (가짜 GitHub로 확인, 여러 변경은 한 번으로) / 확인용 상세 조회는 조회수 안 셈', async () => {
  const http = require('http');
  const got = [];
  const fake = http.createServer((req, res) => { let b = ''; req.on('data', c => (b += c)); req.on('end', () => { got.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(b || '{}') }); res.writeHead(204); res.end(); }); });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const s = await startServer(seed(), { GITHUB_DISPATCH_TOKEN: 'fake-token', GITHUB_API_URL: `http://127.0.0.1:${fake.address().port}`, REBUILD_DEBOUNCE_MS: '300' });
  try {
    await fetch(`${s.base}/products/1`, { method: 'PUT', headers: admin, body: JSON.stringify({ publishStatus: 'hidden' }) });
    await fetch(`${s.base}/products/7`, { method: 'PUT', headers: admin, body: JSON.stringify({ publishStatus: 'hidden' }) });
    await fetch(`${s.base}/products/5`, { method: 'PUT', headers: admin, body: JSON.stringify({ tags: ['x'] }) }); // 공개 여부 그대로 → 요청 없음
    for (let i = 0; i < 40 && !got.length; i++) await new Promise(r => setTimeout(r, 50));
    await new Promise(r => setTimeout(r, 400));
    assert.equal(got.length, 1, '두 변경을 한 번으로');
    assert.equal(got[0].url, '/repos/yoonsang111/rutcursor/actions/workflows/deploy.yml/dispatches');
    assert.deepEqual(got[0].body, { ref: 'main', inputs: { mode: 'rebuild-main' } }, '커밋은 고르지 않음 (워크플로가 마지막 승인 배포에서 고름)');
    assert.equal(got[0].auth, 'Bearer fake-token');
    const before = s.stored().find(p => p.id === '6').views;
    assert.equal((await fetch(`${s.base}/products/6?check=1`, { headers: { 'user-agent': 'Mozilla/5.0' } })).status, 200);
    assert.equal(s.stored().find(p => p.id === '6').views, before, '확인용 조회는 조회수 그대로');
    assert.equal((await fetch(`${s.base}/products/1?check=1`)).status, 404, '숨긴 상품 확인 → 404');
  } finally { await s.stop(); fake.close(); }
});

test('복구 기간에 예전 버전이 isAvailable만 바꾼 상품: 공개였는데 비활성 = 숨김(다시 공개 안 됨), 비공개였는데 활성 = 분류 필요(비공개)', async () => {
  const s = await startServer([
    { id: '1', name: '복구 중 숨김', publishStatus: 'published', isAvailable: false, images: [IMG], views: 0, partnerLinks: [link('A')] },
    { id: '2', name: '복구 중 활성화한 초안', publishStatus: 'draft', isAvailable: true, images: [IMG], views: 0, partnerLinks: [link('A')] },
    { id: '3', name: '정상 공개', publishStatus: 'published', isAvailable: true, images: [IMG], views: 0, partnerLinks: [link('A')] },
  ]);
  try {
    assert.deepEqual((await json(await fetch(`${s.base}/products`))).map(p => p.id), ['3']);
    for (const id of ['1', '2']) assert.equal((await fetch(`${s.base}/products/${id}`)).status, 404, id);
    const all = Object.fromEntries((await json(await fetch(`${s.base}/products`, { headers: admin }))).map(p => [p.id, p.publishStatus]));
    assert.deepEqual(all, { 1: 'hidden', 2: 'needs_classification', 3: 'published' });
  } finally { await s.stop(); }
});

test('가격 배치는 판매처별 연동번호를 구분하고 저장된 제휴 주소를 보존한다', async () => {
  const products = seed();
  const originalUrl = 'https://www.getyourguide.com/test?partner_id=existing';
  products[0].partnerLinks = [
    { ...link('GetYourGuide'), url: originalUrl, externalId: '123' },
    { ...link('마이리얼트립'), url: 'https://myrealt.rip/test', source: 'api', externalId: '123' },
  ];
  const s = await startServer(products);
  const put = (update) => fetch(`${s.base}/products/1/partner-prices`, {
    method: 'PUT',
    headers: admin,
    body: JSON.stringify({ updates: [update] }),
  });
  const price = {
    externalId: '123',
    price: 12000,
    priceCurrency: 'KRW',
    priceConditions: '판매처 표시 가격',
    priceCheckedAt: iso(now),
  };
  try {
    assert.equal((await put(price)).status, 400);
    assert.deepEqual(s.stored()[0].partnerLinks, products[0].partnerLinks);
    assert.equal((await put({ ...price, partner: '마이리얼트립' })).status, 200);
    const [other, updated] = s.stored()[0].partnerLinks;
    assert.deepEqual(other, products[0].partnerLinks[0]);
    assert.equal(updated.price, price.price);
    assert.equal(updated.url, products[0].partnerLinks[1].url);
  } finally {
    await s.stop();
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('상품 발굴은 미리보기에서 쓰지 않고 하루 한도 안에서 비공개 초안만 등록한다', async () => {
  const s = await startServer([]);
  const mock = new URL('data:text/javascript,' + encodeURIComponent(`
    const fetchActual = globalThis.fetch;
    globalThis.fetch = (url, options) => {
      if (!String(url).startsWith('https://partner-ext-api.myrealtrip.com/')) {
        return fetchActual(url, options);
      }
      if (url.endsWith('/search')) {
        const items = Array.from({ length: 7 }, (_, index) => ({
          gid: 100 + index,
          itemName: '오사카 전망대 ' + index,
          salePrice: 12000,
          productUrl: 'https://www.myrealtrip.com/offers/' + index,
        }));
        return Response.json({ data: { items } });
      }
      const { targetUrl } = JSON.parse(options.body);
      const id = targetUrl.split('/').at(-1);
      return Response.json({ data: { mylink: id === '0' ? targetUrl : 'https://myrealt.rip/' + id } });
    };
  `));
  const run = (write) => {
    const result = spawnSync(process.execPath, [
      '--import', mock.href, path.join(__dirname, '../scripts/discover-and-register-drafts.mjs'),
    ], {
      encoding: 'utf8',
      timeout: 10000,
      env: {
        ...process.env,
        API_BASE_URL: s.base,
        OFFICE_API_KEY: OFFICE_KEY,
        MYREALTRIP_API_KEY: 'local-fixture',
        DISCOVERY_TARGETS: JSON.stringify([{
          keyword: '오사카 전망대', nameIncludes: '전망대', country: '일본',
          region: '오사카', category: '티켓/입장권',
        }]),
        REGISTER_DRAFTS: write ? '1' : '0',
        MYREALTRIP_IMAGES_APPROVED: '0',
      },
    });
    assert.ifError(result.error);
    return { status: result.status, summary: JSON.parse(result.stdout) };
  };
  try {
    assert.equal(run(false).status, 0);
    assert.deepEqual(s.stored(), []);
    const { status, summary } = run(true);
    assert.equal(status, 1, '링크 생성 실패를 실행 결과에 반영');
    assert.equal(summary.failed, 1);
    assert.equal(summary.created, 5);
    const drafts = s.stored();
    assert.equal(drafts.length, 5);
    assert.ok(drafts.every((draft) => draft.publishStatus === 'draft'));
    assert.ok(drafts.every((draft) => draft.partnerLinks[0].url.startsWith('https://myrealt.rip/')));
    assert.equal(run(true).summary.created, 0);
    assert.deepEqual(s.stored(), drafts);
    assert.deepEqual(await json(await fetch(`${s.base}/products`)), []);
  } finally {
    await s.stop();
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('판매처 후보는 왕복 조건이 다르면 거절하고 일치해도 공개 가격에 반영하지 않는다', async () => {
  const s = await startServer();
  const facts = {
    type: 'transport', country: '일본', region: '오사카', ticket: '공항 열차',
    ageGroup: '성인', origin: '공항', destination: '난바', direction: '편도',
    duration: '당일', coverage: '일반석',
  };
  const submit = (offer, headers = admin) => fetch(`${s.base}/products/1/partner-candidates`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      partner: 'KLOOK', externalId: '123', url: 'https://www.klook.com/test',
      evidenceUrl: 'https://www.klook.com/test#options', reference: facts, offer,
    }),
  });
  try {
    const before = s.stored()[0];
    assert.equal((await submit(facts, { ...admin, 'x-admin-key': OFFICE_KEY })).status, 403);
    assert.equal((await submit({ ...facts, direction: '왕복' })).status, 422);
    assert.deepEqual(s.stored()[0], before);

    const pending = await submit({ ...facts, coverage: '' });
    assert.equal(pending.status, 201);
    assert.deepEqual((await pending.json()).comparison.missing, ['coverage']);
    const matched = await submit(facts);
    assert.equal(matched.status, 200);
    const candidate = await matched.json();
    assert.equal(candidate.comparison.decision, 'matches_supplied_facts');
    assert.equal(candidate.status, 'review_pending');
    const saved = s.stored()[0];
    assert.equal(saved.pendingPartnerCandidates.length, 1);
    assert.deepEqual(saved.partnerLinks, before.partnerLinks);
    assert.equal(saved.publishStatus, before.publishStatus);
    assert.equal((await submit(facts)).status, 200);
    assert.equal(s.stored()[0].rev, saved.rev);

    const publicProduct = (await (await fetch(`${s.base}/products`)).json()).find((item) => item.id === '1');
    assert.equal(publicProduct.pendingPartnerCandidates, undefined);
    assert.ok(publicProduct.partnerLinks.every((link) => link.partner !== 'KLOOK'));
    const adminProduct = await (await fetch(`${s.base}/products/1`, { headers: admin })).json();
    assert.equal(adminProduct.pendingPartnerCandidates.length, 1);
  } finally {
    await s.stop();
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('트립닷컴은 대시보드 발급 주소를 저장하고 자체 제휴 링크 생성은 거절한다', async () => {
  const s = await startServer([]);
  const affiliateUrl = 'https://www.trip.com/t/local-test';
  try {
    const converted = await fetch(`${s.base}/admin/partner-link`, {
      method: 'POST',
      headers: admin,
      body: JSON.stringify({ partner: 'tripcom', url: 'https://kr.trip.com/travel-guide/attraction/rome/colosseum-100366' }),
    });
    assert.equal(converted.status, 400);
    assert.match((await converted.json()).error, /대시보드/);

    const created = await fetch(`${s.base}/products`, {
      method: 'POST',
      headers: admin,
      body: JSON.stringify({
        name: '트립닷컴 제휴 링크 검증용 초안',
        publishStatus: 'draft',
        partnerLinks: [{ partner: '트립닷컴', url: affiliateUrl }],
      }),
    });
    assert.equal(created.status, 201);
    assert.equal((await created.json()).partnerLinks[0].url, affiliateUrl);
    assert.equal(s.stored()[0].partnerLinks[0].url, affiliateUrl);
  } finally {
    await s.stop();
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('상품 일괄 처리는 초안·검증 후보·가격 변경을 보호하고 하나의 가격 이력을 되돌린다', async () => {
  const { processProductBatch } = await import('../scripts/process-product-batch.mjs');
  const initial = seed();
  const oldChecked = iso(now - 86400e3);
  const klookUrl = 'https://www.klook.com/ko/activity/555/?aid=7';
  initial[0].partnerLinks = [{
    partner: 'KLOOK', url: klookUrl, externalId: '555', source: 'manual',
    price: 39000, priceCurrency: 'KRW', priceConditions: '성인 1일 기본권', priceCheckedAt: oldChecked,
  }];
  const s = await startServer(initial);
  const request = async (method, route, body, needsAdmin) => {
    const headers = needsAdmin ? admin : { ...admin, 'x-admin-key': OFFICE_KEY };
    const res = await fetch(s.base + route, { method, headers, body: body && JSON.stringify(body) });
    if (!res.ok) throw new Error('tourstream_http_' + res.status);
    return { status: res.status, body: await res.json() };
  };
  const facts = {
    type: 'admission', country: '이탈리아', region: '로마', venue: '콜로세움',
    ticket: '기본권', ageGroup: '성인', accessArea: '일반 구역',
  };
  const kkday = {
    partner: 'kkday', originalUrl: 'https://www.kkday.com/ko/product/592675',
    affiliateUrl: 'https://www.kkday.com/ko/product/592675?cid=19400',
    resolvedUrl: 'https://www.kkday.com/ko/product/592675?cid=19400',
    externalId: '592675', name: '로마 콜로세움 입장권', country: '이탈리아', region: '로마',
    category: '티켓/입장권', price: 40481, priceCurrency: 'KRW',
    priceConditions: '판매처 화면 시작가', priceCheckedAt: iso(now),
  };
  const yanolja = {
    ...kkday, partner: 'yanolja', originalUrl: 'https://tour.yanolja.com/tna/products/example',
    externalId: 'example', name: 'NOL 로마 입장권',
    affiliateUrl: undefined, resolvedUrl: undefined,
  };
  const config = {
    observations: [
      kkday, yanolja,
      // 클로드 추가 (코덱스 3차 검수 2026-12-09): 사람이 브라우저로 보고 적어 준 건이다.
      { ...kkday, existingProductId: '1', externalId: '592676', reference: facts, offer: facts,
        evidence: 'human_reported', detailCheckedVia: 'browser', linkCheckedVia: 'browser', observedVia: 'browser', detailCheckedAt: iso(now), linkCheckedAt: iso(now) },
      { ...kkday, existingProductId: '1', externalId: '592677', reference: facts, offer: { ...facts, ageGroup: '어린이' } },
    ],
  };
  try {
    const preview = await processProductBatch(config, { request });
    assert.equal(preview.actions.filter((item) => item.status === 'would_create_draft').length, 2);
    assert.deepEqual(s.stored(), initial);

    const first = await processProductBatch(config, { request, apply: true });
    assert.equal(first.actions.filter((item) => item.status === 'draft_created').length, 2);
    assert.ok(first.exceptions.some((item) => item.reason === 'offer_scope_mismatch'));
    const saved = s.stored();
    assert.equal(saved.filter((item) => item.tags?.includes('partner-discovery') && item.publishStatus === 'draft').length, 2);
    assert.equal(saved.find((item) => item.name === yanolja.name).partnerLinks[0].url, yanolja.originalUrl);
    assert.equal(saved[0].pendingPartnerCandidates.length, 1);
    // 사람이 적어 준 것을 '기계가 확인함' 으로 저장하면 안 된다 (코덱스 3차 검수)
    {
      const c = saved[0].pendingPartnerCandidates[0];
      assert.equal(c.offerEvidence.destinationVerified, true);
      assert.equal(c.offerEvidence.verifiedBy, 'human', '사람이 확인한 것임을 남겨야 한다');
      assert.equal(c.offerEvidence.evidence, 'human_reported');
      assert.equal(c.offerEvidence.detailCheckedVia, 'browser');
      assert.equal(c.offerEvidence.linkCheckedVia, 'browser');
      assert.equal(c.offerEvidence.detailCheckedAt, iso(now));
      assert.equal(c.offerEvidence.linkCheckedAt, iso(now));
    }
    assert.deepEqual(saved[0].partnerLinks, initial[0].partnerLinks);
    const second = await processProductBatch(config, { request, apply: true });
    assert.equal(second.actions.filter((item) => item.status === 'draft_created').length, 0);
    assert.deepEqual(s.stored(), saved);

    const report = await processProductBatch({ verifiedPrices: [{
      productId: '1', partner: 'klook', url: klookUrl, evidenceUrl: 'https://www.klook.com/ko/activity/555/',
      reference: facts, offer: facts, checkedAt: iso(now), price: 42000, previousPrice: 39000,
      previousCheckedAt: oldChecked, currency: 'KRW', priceConditions: '성인 1일 기본권',
    }] }, { request, applyPrices: true });
    assert.equal(report.actions[0].status, 'price_updated');
    const updated = s.stored()[0];
    assert.equal(updated.partnerLinks[0].price, 42000);
    assert.equal(updated.partnerPriceHistory[0].before.price, 39000);
    assert.equal(updated.partnerPriceHistory[0].after.price, 42000);

    const rollback = await request('POST', '/products/1/partner-prices/rollback', {
      changeId: updated.partnerPriceHistory[0].id, baseRev: updated.rev,
    }, true);
    assert.equal(rollback.body.partnerLinks[0].price, 39000);
    assert.equal(rollback.body.partnerLinks[0].url, klookUrl);

    const approved = await request('POST', '/products/1/partner-candidates/approve', {
      partner: 'KKday', externalId: '592676', baseRev: rollback.body.rev, approved: true,
    }, true);
    assert.equal(approved.body.partnerLinks.length, 2);
    assert.equal(approved.body.pendingPartnerCandidates.length, 0);
    // 승인하면 후보는 지워진다. 출처를 링크로 옮겨 두지 않으면 이 링크가 사람 주장으로
    // 붙은 것인지 영영 알 수 없다. (대표 결정 2026-12-09: human 도 승인 가능 → 기록은 남겨야 한다)
    const kkLink = approved.body.partnerLinks.find((l) => /kkday/i.test(l.partner));
    assert.equal(kkLink.verifiedBy, 'human', '사람이 확인한 것이라는 표시가 링크에 남아야 한다');
    assert.equal(kkLink.evidence, 'human_reported');
    assert.equal(kkLink.detailCheckedVia, 'browser');
    assert.equal(kkLink.linkCheckedVia, 'browser');
    assert.equal(kkLink.detailCheckedAt, iso(now), '상세를 언제 봤는지도 남아야 한다');
    assert.equal(kkLink.linkCheckedAt, iso(now), '링크를 언제 확인했는지도 남아야 한다');
    assert.ok(Date.parse(kkLink.approvedAt) > 0, '언제 승인했는지도 남아야 한다');

    // 대표님은 화면에 보이는 '판매처·링크·가격' 을 보고 승인한다. 보이는 것과 저장되는 것이
    // 다르거나, 가격이 없거나, 시각이 글자이면 승인시키면 안 된다. (코덱스 5차 지적)
    const withCandidate = (evidence, evidenceUrl) => {
      const list = s.stored();
      const target = list.find((item) => item.id === '1');
      target.pendingPartnerCandidates = [{
        partner: 'WAUG', externalId: 'W1', url: 'https://www.waug.com/ko/activities/333',
        ...(evidenceUrl ? { evidenceUrl } : {}),
        comparison: { decision: 'matches_supplied_facts' },
        offerEvidence: { destinationVerified: true, verifiedBy: 'human', ...evidence },
      }];
      fs.writeFileSync(path.join(s.dir, 'products.json'), JSON.stringify(list));
      return target.rev;
    };
    const approveW1 = (rev) => request('POST', '/products/1/partner-candidates/approve',
      { partner: 'WAUG', externalId: 'W1', baseRev: rev, approved: true }, true);

    // 근거로 본 상품 페이지와 링크가 실제로 닿은 곳이 다른 상품이면 승인하면 안 된다
    let rev = withCandidate({
      resolvedUrl: 'https://www.waug.com/ko/activities/999-DIFFERENT',
      price: { price: 45000, priceCurrency: 'KRW' },
    }, 'https://www.waug.com/ko/activities/333');
    await assert.rejects(() => approveW1(rev), /tourstream_http_422/,
      '근거로 본 상품과 도착지가 다르면 승인 거부');

    rev = withCandidate({ resolvedUrl: 'https://www.waug.com/ko/activities/333', price: {} });
    await assert.rejects(() => approveW1(rev), /tourstream_http_422/,
      '가격을 확인하지 않은 후보는 승인 거부');

    // 제휴 링크는 눌렀을 때 상품 페이지로 옮겨 가는 것이 정상이다. 글자까지 같아야 한다고
    // 보면 멀쩡한 링크를 막는다. 같은 판매처의 같은 상품이면 통과해야 한다. (코덱스 6차 지적)
    // 아직 연결되지 않은 판매처로 해야 '이미 있는 판매처' 로 막히지 않는다
    const withOther = (partner, url, evidence, evidenceUrl) => {
      const list = s.stored();
      const target = list.find((item) => item.id === '1');
      target.pendingPartnerCandidates = [{
        partner, externalId: 'X1', url, ...(evidenceUrl ? { evidenceUrl } : {}),
        comparison: { decision: 'matches_supplied_facts' },
        offerEvidence: { destinationVerified: true, verifiedBy: 'human', ...evidence },
      }];
      fs.writeFileSync(path.join(s.dir, 'products.json'), JSON.stringify(list));
      return target.rev;
    };
    const approveX1 = (partner, r) => request('POST', '/products/1/partner-candidates/approve',
      { partner, externalId: 'X1', baseRev: r, approved: true }, true);

    rev = withOther('tripcom', 'https://kr.trip.com/things-to-do/detail/61779269?allianceid=99', {
      resolvedUrl: 'https://kr.trip.com/things-to-do/detail/61779269',
      price: { price: '45000', priceCurrency: 'KRW' },
    }, 'https://kr.trip.com/things-to-do/detail/61779269?allianceid=99');
    const redirected = await approveX1('tripcom', rev);
    assert.equal(redirected.status, 200, '제휴 꼬리표만 다르고 같은 상품이면 승인된다');
    const rLink = redirected.body.partnerLinks.find((l) => /trip/i.test(l.partner));
    assert.strictEqual(rLink.price, 45000, "검사만 하고 글자 '45000' 을 그대로 저장하면 안 된다");

    // 무한대·상한 초과는 생성 때와 같은 기준으로 막는다
    // 제휴 링크가 판매처와 다른 호스트로 발급되는 경우(마이리얼트립 myrealt.rip).
    // 저장되는 url 과 도착지를 비교하면 막힌다. 후보를 만들 때 본 짝
    // (evidenceUrl ↔ resolvedUrl)을 봐야 한다. (코덱스 7차 지적)
    rev = (() => {
      const list = s.stored();
      const target = list.find((item) => item.id === '1');
      target.pendingPartnerCandidates = [{
        partner: 'myrealtrip', externalId: 'M1',
        url: 'https://myrealt.rip/abc123',
        evidenceUrl: 'https://www.myrealtrip.com/offers/123456',
        comparison: { decision: 'matches_supplied_facts' },
        offerEvidence: {
          destinationVerified: true, verifiedBy: 'human',
          resolvedUrl: 'https://www.myrealtrip.com/offers/123456',
          price: { price: 33000, priceCurrency: 'KRW' },
        },
      }];
      fs.writeFileSync(path.join(s.dir, 'products.json'), JSON.stringify(list));
      return target.rev;
    })();
    const crossHost = await request('POST', '/products/1/partner-candidates/approve',
      { partner: 'myrealtrip', externalId: 'M1', baseRev: rev, approved: true }, true);
    assert.equal(crossHost.status, 200, '제휴 링크가 다른 호스트여도 근거 주소와 도착지가 같으면 승인된다');
    assert.equal(
      crossHost.body.partnerLinks.find((l) => /myrealtrip/i.test(l.partner)).url,
      'https://myrealt.rip/abc123', '저장되는 것은 제휴 링크 그대로');

    // 근거 주소나 도착지가 빠진 후보는 검사를 건너뛰지 말고 막아야 한다 (코덱스 8차 지적)
    // 판매처 화면 문구는 손님에게 나가면 안 된다 — 서버가 맞는지 확인 못 한다 (코덱스 9차)
    rev = withOther('interpark', 'https://ticket.interpark.com/goods/777', {
      resolvedUrl: 'https://ticket.interpark.com/goods/777',
      price: { price: 45000, priceCurrency: 'KRW', priceDisplay: '1,045,000원' },
    }, 'https://ticket.interpark.com/goods/777');
    {
      const r = await approveX1('interpark', rev);
      assert.equal(r.status, 200);
      const link = r.body.partnerLinks.find((l) => /interpark/i.test(l.partner));
      assert.strictEqual(link.price, 45000, '확인한 숫자는 저장된다');
      assert.equal(link.priceDisplay, undefined, '판매처 화면 문구는 저장하지 않는다');
    }

    // comparison 이 없는 후보는 500 이 아니라 422 로 막아야 한다 (9차 재현 중 발견)
    rev = withOther('tmon', 'https://www.tmon.co.kr/deal/1', {
      resolvedUrl: 'https://www.tmon.co.kr/deal/1',
      price: { price: 1000, priceCurrency: 'KRW' },
    }, 'https://www.tmon.co.kr/deal/1');
    {
      const list = s.stored();
      delete list.find((item) => item.id === '1').pendingPartnerCandidates[0].comparison;
      fs.writeFileSync(path.join(s.dir, 'products.json'), JSON.stringify(list));
    }
    await assert.rejects(() => approveX1('tmon', rev), /tourstream_http_422/,
      '비교 기록이 없는 후보는 500 이 아니라 422');

    const YURL = 'https://nol.yanolja.com/ticket/products/Y999';
    rev = withOther('yanolja', YURL, {
      price: { price: 1000, priceCurrency: 'KRW' },   // resolvedUrl 없음
    }, YURL);
    await assert.rejects(() => approveX1('yanolja', rev), /tourstream_http_422/,
      '도착지를 확인하지 않은 후보는 승인 거부');

    rev = withOther('yanolja', YURL, {
      resolvedUrl: YURL, price: { price: 1000, priceCurrency: 'KRW' },
    });                                                // evidenceUrl 없음
    await assert.rejects(() => approveX1('yanolja', rev), /tourstream_http_422/,
      '근거 주소가 없는 후보는 승인 거부');

    rev = withOther('yanolja', 'https://nol.yanolja.com/ticket/products/Y6001364', {
      resolvedUrl: 'https://nol.yanolja.com/ticket/products/Y6001364',
      price: { price: 'Infinity', priceCurrency: 'KRW' },
    });
    await assert.rejects(() => approveX1('yanolja', rev), /tourstream_http_422/,
      '무한대 가격은 승인 거부');

    rev = withCandidate({
      resolvedUrl: 'https://www.waug.com/ko/activities/333',
      detailCheckedAt: '아무말', linkCheckedAt: iso(now),
      price: { price: 45000, priceCurrency: 'KRW' },
    }, 'https://www.waug.com/ko/activities/333');
    const res = await approveW1(rev);
    assert.equal(res.status, 200, '주소·가격이 맞으면 승인된다');
    const wLink = res.body.partnerLinks.find((l) => /waug/i.test(l.partner));
    assert.equal(wLink.detailCheckedAt, undefined, '읽을 수 없는 시각은 버린다 (화면에 Invalid Date 가 뜬다)');
    assert.equal(wLink.linkCheckedAt, iso(now), '멀쩡한 시각은 남긴다');
    const publicProducts = await json(await fetch(`${s.base}/products`));
    assert.ok(publicProducts.every((item) => !item.pendingPartnerCandidates && !item.partnerPriceHistory));
    assert.ok(publicProducts.every((item) => item.name !== kkday.name && item.name !== yanolja.name));
  } finally {
    await s.stop();
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});
