// 시험: 트립닷컴 상품 주소 1개를 제휴 링크로 바꿔 본다. (트립닷컴 쪽에 Ad ID 가 하나 생긴다)
// 사용법: node test-tripcom.mjs <트립닷컴 상품 주소> [Trip_Sub1]
import fs from 'node:fs';
import { openPage } from './browser.mjs';
import { convertTripcomLink } from './tripcom.mjs';

const [url, sub1 = ''] = process.argv.slice(2);
if (!url) {
  console.error('트립닷컴 상품 주소를 넣어 주세요.');
  process.exit(1);
}

fs.mkdirSync('out', { recursive: true });
let session;
try {
  session = await openPage();
  const result = await convertTripcomLink(session.page, url, { sub1 });
  console.log('✅ 변환 성공');
  console.log(`   상품 주소: ${result.productUrl}`);
  console.log(`   제휴 링크: ${result.affiliateUrl}`);
  console.log(`   Ad ID: ${result.toolId}`);
  console.log(`   단축 링크: ${result.isShort ? '예' : '아니오'} (단축 체크: ${result.shortChecked ? '함' : '못 함'})`);
  if (!result.shortChecked) console.log(`   화면의 '단축' 관련 글자: ${JSON.stringify(result.shortHint)}`);
} catch (err) {
  console.error(`❌ ${err.code === 'LOGIN_REQUIRED' ? '로그인 필요' : '변환 실패'}: ${err.message}`);
  await session?.page.screenshot({ path: 'out/tripcom-failure.png', fullPage: true }).catch(() => {});
  process.exitCode = 1;
} finally {
  await session?.close();
}
