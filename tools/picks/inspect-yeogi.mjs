// 정찰: 여기어때에서 해외 투어를 찾을 수 있는지 확인한다 (읽기만). 투어 메뉴 주소·검색 결과 링크·상세 페이지의 판매자 이름 자리를 찍는다.
// 사용법: node inspect-yeogi.mjs <검색어> [검색어…]
import { openPage } from './browser.mjs';

const line = (e) => String(e.message).split('\n')[0];
const look = (page) =>
  page.evaluate(() => {
    const clean = (s) => (s || '').trim().replace(/\s+/g, ' ');
    const links = [...new Map([...document.querySelectorAll('a[href]')].map((a) => [a.href, clean(a.innerText).slice(0, 70)])).entries()];
    return {
      url: location.href,
      title: document.title,
      글자: (document.body.innerText || '').length,
      로봇확인: /captcha|datadome|cf-challenge/i.test(document.documentElement.outerHTML.slice(0, 5000)),
      입력칸: [...document.querySelectorAll('input')].map((i) => `${i.type}|${i.placeholder}`).slice(0, 5),
      투어링크: links.filter(([h, t]) => /투어|티켓|액티비티|레저|tour|ticket|activit|leisure|tna/i.test(h + t)).slice(0, 14).map(([h, t]) => `${t} → ${h}`),
      상품링크: links.filter(([h, t]) => /\d{3,}|[0-9a-f]{8}-/.test(h) && t).slice(0, 8).map(([h, t]) => `${t} → ${h}`),
      탭: [...document.querySelectorAll('[role="tab"],nav a,nav button')].map((e) => clean(e.innerText).slice(0, 20)).filter(Boolean).slice(0, 25),
      앞부분: clean(document.body.innerText).slice(0, 250),
    };
  });

const session = await openPage();
const { page } = session;
const go = async (label, url) => {
  try {
    const r = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(4000);
    const d = await look(page);
    console.log(`\n${label} [${r?.status()}] ${url}\n${JSON.stringify(d, null, 1)}`);
    return d;
  } catch (e) {
    console.log(`\n${label} 실패 ${url}: ${line(e)}`);
    return null;
  }
};
try {
  const home = await go('① 첫 화면', 'https://www.yeogi.com/');
  // 투어 메뉴가 있으면 들어가 본다
  const menu = (home?.투어링크 || []).map((l) => l.split(' → ')[1]).filter((h) => /yeogi|goodchoice/.test(h));
  for (const h of [...new Set(menu)].slice(0, 3)) await go('② 투어 메뉴', h);
  let product = null;
  for (const q of process.argv.slice(2)) {
    const d = await go(`③ 검색 "${q}"`, `https://www.yeogi.com/domestic-accommodations?keyword=${encodeURIComponent(q)}`);
    product ||= (d?.투어링크 || []).map((l) => l.split(' → ')[1]).find((h) => /\d{3,}/.test(h));
  }
  if (product) {
    await go('④ 상품', product);
    console.log(await page.evaluate(() => [...new Set([...document.documentElement.outerHTML.matchAll(/\\?"([A-Za-z_]*(?:partner|seller|supplier|vendor|provider|company)[A-Za-z_]*)\\?"\s*:\s*\\?"([^"\\]{2,60})/gi)].map((m) => `${m[1]}=${m[2]}`))].slice(0, 20).join('\n')));
  }
} finally {
  await session.close();
}
