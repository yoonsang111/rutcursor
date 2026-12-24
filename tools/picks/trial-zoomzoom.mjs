// 줌줌투어 비교 시험: 시드니·멜버른 목록에서 운영사 5곳의 투어로 보이는 것을 골라 상세 페이지의 운영사·조건·가격을 찍는다.
// 읽기만 하고 버튼은 누르지 않는다. 저장소가 공개라 후기나 본문 전체는 찍지 않는다.
import { openPage } from './browser.mjs';

const BASE = 'https://www.zoomzoomtour.com';
const LISTS = [`${BASE}/zone/63`, `${BASE}/zone/75`, `${BASE}/s/63`, `${BASE}/s/75`];
const QUERIES = ['블루마운틴', '포트스테판', '헌터밸리', '울릉공', '그레이트오션로드', '필립아일랜드', '퍼핑빌리'];
const WANT = /지그재그|보법이|다이렉트 선셋|에겐코스|뉴 ?포트스테판|스포츠스타|k-?pop|무한투어|놀러와|오지나라|방송인|찐투어|스위트|손희욱/i;
const AVOID = /단독투어|프라이빗|공항픽업|스냅/;
const MAX = 36;
const TABS = 3;
const line = (e) => String(e.message).split('\n')[0];

const session = await openPage();
const ctx = session.page.context();
const tours = new Map();
const collect = async (page) => {
  for (let i = 0; i < 10; i++) {
    await page.mouse.wheel(0, 1800).catch(() => {});
    await page.waitForTimeout(300);
  }
  const xs = await page.evaluate(() =>
    [...document.querySelectorAll('a[href*="/tour/"]')].map((a) => {
      const m = a.href.match(/\/tour\/(\d+)/);
      const text = (a.innerText || '').trim().replace(/\s+/g, ' ');
      return m && text ? { id: m[1], text: text.slice(0, 220) } : null;
    }).filter(Boolean));
  for (const x of xs) if (!tours.has(x.id) || tours.get(x.id).length < x.text.length) tours.set(x.id, x.text);
  return xs.length;
};

const read = async (page, id) => {
  await page.goto(`${BASE}/tour/${id}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(3000);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 1800).catch(() => {});
    await page.waitForTimeout(300);
  }
  return page.evaluate(() => {
    const html = document.documentElement.outerHTML;
    const seen = new Set();
    const all = (document.body.innerText || '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && !seen.has(l) && seen.add(l));
    const REVIEW = /가이드님|후기|리뷰|재밌|재미있|감사|즐거웠|행복|ㅎㅎ|ㅠㅠ|했어요|였어요|했습니다|^\d{4}[.-]\s?\d{1,2}[.-]\s?\d{1,2}/;
    const lines = all.filter((l) => !REVIEW.test(l));
    const HEAD = /소요|\d+\s*시간|포함|집합|집결|미팅|만나는|출발|종료|옵션|최소\s*(인원|출발)|\d{1,2}:\d{2}|\d{1,3}(,\d{3})+\s*원|₩|1인/;
    const facts = [];
    let left = 0;
    for (const l of lines) {
      if (HEAD.test(l)) left = 3;
      if (left > 0 && l.length <= 100 && facts.length < 45) facts.push(l);
      left -= 1;
    }
    const who = lines.map((l, i) => (/파트너|판매자|여행사|제공|운영|호스트|가이드 소개/.test(l) && l.length < 80 ? lines.slice(Math.max(0, i - 1), i + 2).join(' / ').slice(0, 170) : null)).filter(Boolean).slice(0, 6);
    const data = [...new Set([...html.matchAll(/\\?"((?:partner|seller|supplier|vendor|host|guide|company|provider|agency|brand|author|user)[A-Za-z_]*)\\?"\s*:\s*(?:\{[^{}]{0,200}?\\?"name\\?"\s*:\s*)?\\?"([^"\\]{2,60})\\?"/gi)].map((m) => `${m[1]}=${m[2]}`).filter((t) => !/https?:/.test(t)))].slice(0, 10);
    const price = [...new Set([...html.matchAll(/"(?:lowPrice|price)"\s*:\s*"?(\d+(?:\.\d+)?)/g)].map((m) => m[1]))].slice(0, 5);
    return { h1: document.querySelector('h1')?.innerText.trim() || document.title, 글자: all.join('').length, who, data, price, facts };
  });
};

try {
  const p = session.page;
  for (const u of LISTS) {
    try {
      await p.goto(u, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await p.waitForTimeout(2500);
      console.log(`목록 ${u}: 링크 ${await collect(p)}`);
    } catch (e) {
      console.log(`목록 실패 ${u}: ${line(e)}`);
    }
  }
  for (const q of QUERIES) {
    try {
      const box = p.locator('input[placeholder*="어디로"]:visible').first();
      await box.click({ timeout: 4000 });
      await box.fill(q);
      await p.waitForTimeout(1200);
      await box.press('Enter');
      await p.waitForTimeout(3500);
      console.log(`검색 ${q}: 링크 ${await collect(p)} (${p.url().slice(0, 60)})`);
    } catch (e) {
      console.log(`검색 실패 ${q}: ${line(e)}`);
    }
  }
  console.log(`\n모은 투어 ${tours.size}개`);
  const want = [...tours].filter(([, t]) => WANT.test(t) && !AVOID.test(t));
  for (const [id, t] of tours) if (!want.some(([w]) => w === id)) console.log(`  (안 읽음) ${id} ${t.slice(0, 70)}`);
  const queue = want.slice(0, MAX);
  console.log(`\n읽을 투어 ${want.length}개 중 ${queue.length}개`);
  await Promise.all(Array.from({ length: TABS }, async () => {
    const tab = await ctx.newPage();
    try {
      while (queue.length) {
        const [id, card] = queue.shift();
        try {
          const d = await read(tab, id);
          console.log([`\n▶ ${id} ${d.h1}`, `  카드: ${card.slice(-110)}`, `  가격 ${d.price.join(', ') || '?'} · 글자 ${d.글자}`, `  데이터: ${d.data.join(' | ')}`, ...d.who.map((w) => `  운영사? ${w}`), ...d.facts.map((f) => `  · ${f}`)].join('\n'));
        } catch (e) {
          console.log(`\n▶ ${id} 못 읽음: ${line(e)}`);
        }
      }
    } finally {
      await tab.close().catch(() => {});
    }
  }));
  // 제휴 안내가 있는지
  for (const u of ['/help', '/about_us']) {
    try {
      await p.goto(BASE + u, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await p.waitForTimeout(2500);
      const xs = await p.evaluate(() => (document.body.innerText || '').split('\n').map((l) => l.trim()).filter((l) => /제휴|어필리에이트|affiliate|추천인|링크 수익|마케팅 문의/i.test(l) && l.length < 160).slice(0, 8));
      console.log(`\n제휴 안내 ${u}: ${xs.join(' / ') || '없음'}`);
    } catch (e) {
      console.log(`제휴 안내 ${u} 실패: ${line(e)}`);
    }
  }
} finally {
  await session.close();
}
