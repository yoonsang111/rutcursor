// 시험: 와그 상품 주소 1개를 제휴 링크로 바꿔 본다.
// 사용법: node test-waug.mjs https://www.waug.com/ko/activities/109041
import fs from 'node:fs';
import { openPage } from './browser.mjs';
import { convertWaugLink } from './waug.mjs';

const url = process.argv[2];
if (!url) {
  console.error('와그 상품 주소를 넣어 주세요.');
  process.exit(1);
}

fs.mkdirSync('out', { recursive: true });
let session;
try {
  session = await openPage();
  const result = await convertWaugLink(session.page, url);
  console.log('✅ 변환 성공');
  console.log(`   상품 주소: ${result.productUrl}`);
  console.log(`   제휴 링크: ${result.affiliateUrl}`);
  await session.page.screenshot({ path: 'out/waug-success.png' });
} catch (err) {
  console.error(`❌ ${err.code === 'LOGIN_REQUIRED' ? '로그인 필요' : '변환 실패'}: ${err.message}`);
  await session?.page.screenshot({ path: 'out/waug-failure.png', fullPage: true }).catch(() => {});
  process.exitCode = 1;
} finally {
  await session?.close();
}
