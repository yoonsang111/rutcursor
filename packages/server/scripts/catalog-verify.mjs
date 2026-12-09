// 고른 후보만 실제 페이지에서 확인하고 제휴 링크를 붙인다.
//
//   node scripts/catalog-verify.mjs batch.json > verified.json
//
// 하는 일:
//   1) 상세 페이지에서 지금 가격·통화·판매 가능 여부를 다시 읽는다 (쌓아 둔 값을 믿지 않는다)
//   2) 제휴 링크를 만든다 — 규칙이 있는 판매처만 (klook ?aid= / kkday ?cid= / 마이리얼트립 mylink)
//   3) 그 링크를 따라가 '같은 상품 페이지'에 닿는지 확인한다 (resolvedUrl)
//
// 와그·트립닷컴은 공식 제휴 대시보드에서만 링크가 나온다. 여기서는 만들지 않고
// needs_dashboard 로 표시해 돌려준다 — 코덱스가 그 단계만 이어서 하면 된다.
//
// 끝내는 값: 0 = 전부 확인됨, 1 = 한 건이라도 확인 못 함 (코덱스가 무엇을 이어갈지 판단)
import fs from 'node:fs';
import { getPartnerIntegration } from '../src/integrations/index.js';
import { collectPartnerProducts } from './collect-partner-products.mjs';
import { sameSellerProductPage } from '../src/partnerCandidate.js';
import { isPausedAutomationPartner } from '../src/partnerAutomationPolicy.js';

// 주소에 파라미터를 붙여 링크를 만들 수 있는 판매처. 나머지는 대시보드에서 발급한다.
const RULE_BASED = new Set(['klook', 'kkday']);
const DASHBOARD_ONLY = new Set(['waug', 'tripcom']);   // 대표 확인(2026-12-07): 이 둘은 대시보드 발급
const ORIGINAL_URL_OK = new Set(['yanolja']);          // 야놀자는 원본 주소를 그대로 쓴다

// 판매처가 "부터"를 붙인 값은 옵션 중 가장 싼 값이다. 그 뜻을 가격 조건에 적어 둔다.
// 이게 빠지면 선택 옵션 가격이 대표가로 실린다.
// 서버 수집기는 '부터' 여부를 읽지 못한다. 그때는 '아니다' 가 아니라 '모른다' 로 적는다.
// 옛 fromPrice 를 끌어다 쓰지 않는다 — 이번에 읽은 것만 본다.
const priceConditionsOf = (live) => {
  if (live?.fromPrice === true) return '판매처 표시 최저가 (옵션에 따라 올라감)';
  if (live?.fromPrice === false) return '판매처 표시 가격';
  return '판매처 표시 가격 (최저가 표시 여부 미확인)';
};

// 주소 비교. 잘못된 주소가 와도 전체 실행이 멈추지 않게 한다.
const sameUrl = (a, b) => {
  try { return new URL(String(a)).href === new URL(String(b)).href; } catch { return false; }
};
const samePage = (a, b) => {
  try { return sameSellerProductPage(new URL(String(a)), new URL(String(b))); } catch { return false; }
};

const file = process.argv[2];
if (!file || !fs.existsSync(file)) { console.error('배치 입력 파일이 필요합니다 (catalog-to-batch.mjs 가 만든 것).'); process.exit(1); }
const input = JSON.parse(fs.readFileSync(file, 'utf8'));
const observations = Array.isArray(input.observations) ? input.observations : [];
if (!observations.length) { console.error('observations 가 비어 있습니다.'); process.exit(1); }

// 상세를 다시 읽을 때 쓸 허용 근거. 수집 때와 같은 근거를 그대로 전달한다.
const authorizationReference = process.env.AUTHORIZATION_REFERENCE || input.authorizationReference;

const verified = [];
const pending = [];

for (const o of observations) {
  const partner = o.partner;
  if (isPausedAutomationPartner(partner)) { pending.push({ ...o, verifyStatus: 'partner_paused' }); continue; }

  // ── 1) 상세에서 지금 값을 다시 읽는다 ─────────────────────────────────────
  // 상세를 못 읽으면 '확인됨'이 아니다. 쌓아 둔 가격을 방금 확인한 값처럼 쓰면 안 된다.
  //
  // 두 가지 길이 있다:
  //   (가) 사람이 브라우저로 상세를 열어 읽은 값을 liveFromBrowser 로 넘긴다
  //   (나) 서버가 직접 상세를 받는다 (허용 근거 필요)
  // KKday 처럼 서버 요청에 403 을 주는 곳은 (가) 뿐이다.
  const browserLive = o.liveFromBrowser;
  if (browserLive) {
    // 어느 페이지를 봤는지 적게 한다. 안 적으면 무엇을 확인했다는 말인지 알 수 없다.
    if (!sameUrl(browserLive.url, o.originalUrl)) {
      pending.push({ ...o, verifyStatus: 'browser_detail_url_mismatch',
        note: '상세를 연 주소(liveFromBrowser.url)가 등록할 상품 주소와 다릅니다.' });
      continue;
    }
    // 상품번호를 반드시 적게 한다. 이게 빠지면 다른 상품 가격을 적어도 걸러지지 않는다.
    if (!String(browserLive.sellerProductId ?? '').trim()) {
      pending.push({ ...o, verifyStatus: 'browser_detail_id_missing',
        note: '상세에서 본 상품번호(liveFromBrowser.sellerProductId)를 함께 적어 주세요.' });
      continue;
    }
    const at = Date.parse(browserLive.checkedAt);
    const ageMin = Number.isFinite(at) ? (Date.now() - at) / 60000 : Infinity;
    if (!Number.isFinite(at) || at > Date.now()) {   // 미래 시각은 받지 않는다
      pending.push({ ...o, verifyStatus: 'browser_detail_time_invalid' }); continue;
    }
    // 방금 본 것만 '지금 값'으로 친다. 오래된 것은 쌓아 둔 값과 다를 바 없다.
    if (ageMin > Number(process.env.BROWSER_DETAIL_MAX_MINUTES || 60)) {
      pending.push({ ...o, verifyStatus: 'browser_detail_stale', ageMinutes: Math.round(ageMin) }); continue;
    }
    if (browserLive.sellerProductId && String(browserLive.sellerProductId) !== String(o.externalId)) {
      pending.push({ ...o, verifyStatus: 'product_id_mismatch', observed: browserLive.sellerProductId }); continue;
    }
  }
  if (!browserLive && !authorizationReference) {
    pending.push({ ...o, verifyStatus: 'detail_check_skipped',
      note: '상세를 다시 읽지 못했습니다. 브라우저로 상세를 열어 지금 값을 liveFromBrowser 로 넘기거나, 서버가 받을 수 있게 AUTHORIZATION_REFERENCE 를 주세요.' });
    continue;
  }
  let live = browserLive ? { ...browserLive, status: 'review_pending' } : null;
  if (!browserLive) {
    try {
      const origin = new URL(o.originalUrl).origin;
      const [r] = await collectPartnerProducts({ partner, origin, authorizationReference, urls: [o.originalUrl] }, fetch);
      live = r;
    } catch (error) {
      live = { status: 'configuration_error', reason: error.message };
    }
  }
  if (!live || live.status !== 'review_pending') {
    // 멈췄으면 더 가지 않는다. 캡차·차단이면 코덱스가 사람 손으로 이어가야 한다.
    pending.push({ ...o, verifyStatus: live.status, verifyReason: live.reason, httpStatus: live.httpStatus });
    continue;
  }
  if (live.sellerProductId && String(live.sellerProductId) !== String(o.externalId)) {
    pending.push({ ...o, verifyStatus: 'product_id_mismatch', observed: live.sellerProductId });
    continue;
  }
  // 상세는 열렸는데 지금 가격을 못 읽었다면, 쌓아 둔 가격을 들고 가지 않는다.
  // 가격 없이 초안으로 들어가고(배치가 price_evidence_missing 으로 알려 준다), 사람이 채운다.
  const livePrice = Number.isFinite(live.price) && live.price > 0 && /^[A-Z]{3}$/.test(String(live.currency ?? ''))
    ? { price: live.price, currency: live.currency, checkedAt: live.checkedAt }
    : null;
  // 가격은 '방금 상세에서 읽은 것'만 싣는다. 못 읽었으면 가격 칸 자체를 뺀다.
  const pushVerified = (link, resolved, how) => {
    // 가격에 딸린 것은 전부 떼어 낸다. 하나라도 남으면 옛 값이 새 가격과 섞인다.
    // priceDisplay 는 고객 화면에 그대로 보이는 글자라 특히 위험하다
    // ("17,604원부터" 가 남은 채 가격만 30,000 으로 바뀌면 고객은 틀린 값을 본다).
    const {
      price: _p, priceCurrency: _c, priceCheckedAt: _t, priceConditions: _k,
      priceDisplay: _d, fromPrice: _f, statedAvailability: _a,
      liveFromBrowser: _b, linkFromBrowser: _l, ...rest
    } = o;
    verified.push({
      ...rest, affiliateUrl: link, resolvedUrl: resolved, linkCheckedVia: how,
      detailCheckedVia: browserLive ? 'browser' : 'server',
      // 브라우저 값은 '기계가 확인한 것'이 아니라 '사람이 적어 준 주장'이다.
      // 상세와 링크 중 하나라도 사람 주장이면 전체를 사람 주장으로 본다.
      // (둘을 따로 보려면 detailCheckedVia / linkCheckedVia 를 본다)
      evidence: (browserLive || how === 'browser') ? 'human_reported' : 'machine_checked',
      detailCheckedAt: browserLive ? browserLive.checkedAt : new Date().toISOString(),
      ...(how === 'browser' ? { linkCheckedAt: o.linkFromBrowser.checkedAt } : how === 'ok' ? { linkCheckedAt: new Date().toISOString() } : {}),
      ...(livePrice ? {
        price: livePrice.price, priceCurrency: livePrice.currency,
        priceCheckedAt: livePrice.checkedAt, priceConditions: priceConditionsOf(live),
        // 글자 표시도 이번에 읽은 것만 쓴다
        ...(live.priceDisplay ? { priceDisplay: String(live.priceDisplay).slice(0, 100) } : {}),
        ...(live.fromPrice === true ? { fromPrice: true } : {}),
      } : {}),
      ...(live.statedAvailability ? { statedAvailability: live.statedAvailability } : {}),
    });
  };

  // ── 2) 제휴 링크 ──────────────────────────────────────────────────────────
  if (DASHBOARD_ONLY.has(partner)) {
    pending.push({
      ...o,
      verifyStatus: 'needs_dashboard',
      note: `${partner} 는 공식 제휴 대시보드에서 링크를 발급해야 합니다. 발급한 주소를 affiliateUrl 로, affiliateIssuer 를 "dashboard" 로 채워 주세요.`,
      ...(live?.price ? { livePrice: live.price, livePriceCurrency: live.currency, livePriceCheckedAt: live.checkedAt } : {}),
    });
    continue;
  }
  if (!RULE_BASED.has(partner) && partner !== 'myrealtrip' && partner !== 'yanolja') {
    pending.push({ ...o, verifyStatus: 'no_link_rule' });
    continue;
  }

  let affiliateUrl = null;
  if (ORIGINAL_URL_OK.has(partner)) {
    // 원본 주소가 곧 등록할 링크다. 아래 '원본과 같은지' 검사를 건너뛴다.
    pushVerified(o.originalUrl, o.originalUrl, 'original_url');
    continue;
  }
  {
    try {
      affiliateUrl = await getPartnerIntegration(partner === 'tripcom' ? 'tripcom' : partner).createTrackedLink(o.originalUrl);
    } catch (error) {
      pending.push({ ...o, verifyStatus: 'link_creation_failed', verifyReason: error.message });
      continue;
    }
  }
  if (!affiliateUrl || affiliateUrl === o.originalUrl) {
    pending.push({ ...o, verifyStatus: 'affiliate_link_same_as_original' });
    continue;
  }

  // ── 3) 링크를 따라가 같은 상품에 닿는지 ───────────────────────────────────
  // 사람이 브라우저로 이미 따라가 봤으면 그 결과를 쓴다 (KKday 처럼 서버 요청을 막는 곳).
  if (o.linkFromBrowser) {
    const { openedUrl, resolvedUrl: r } = o.linkFromBrowser;
    const at = Date.parse(o.linkFromBrowser.checkedAt);
    if (!Number.isFinite(at) || at > Date.now()) { pending.push({ ...o, verifyStatus: 'browser_link_time_invalid' }); continue; }
    if ((Date.now() - at) / 60000 > Number(process.env.BROWSER_DETAIL_MAX_MINUTES || 60)) { pending.push({ ...o, verifyStatus: 'browser_link_stale' }); continue; }
    // 어떤 주소를 열었는지 적게 하고, 그게 방금 발급한 제휴 주소인지 대조한다.
    // 이게 없으면 원본 주소를 적어 놓고 '링크를 확인했다'고 할 수 있다.
    if (!sameUrl(openedUrl, affiliateUrl)) {
      pending.push({ ...o, verifyStatus: 'browser_link_not_the_affiliate_url', affiliateUrl,
        openedUrl: openedUrl ?? null,
        note: `브라우저로 연 주소(linkFromBrowser.openedUrl)가 발급된 제휴 주소와 다릅니다. 이 주소를 열어 주세요: ${affiliateUrl}` });
      continue;
    }
    if (!samePage(o.originalUrl, r)) {
      pending.push({ ...o, verifyStatus: 'affiliate_destination_unverified', affiliateUrl, resolvedUrl: r ?? null, reach: 'browser' });
      continue;
    }
    pushVerified(affiliateUrl, r, 'browser');
    continue;
  }
  let resolvedUrl = null;
  let reach = 'not_checked';
  try {
    const res = await fetch(affiliateUrl, { redirect: 'follow', signal: AbortSignal.timeout(15000) });
    resolvedUrl = res.url || null;
    // 403·429 는 '상품이 없다'가 아니라 '기계 요청을 막았다'는 뜻이다. 둘을 구분한다.
    reach = res.ok ? 'ok' : ([403, 429].includes(res.status) ? `blocked_${res.status}` : `http_${res.status}`);
    await res.body?.cancel();
  } catch (error) {
    reach = 'request_failed';
  }
  const same = samePage(o.originalUrl, resolvedUrl);
  if (!same) {
    pending.push({ ...o, verifyStatus: 'affiliate_destination_unverified', affiliateUrl, resolvedUrl, reach });
    continue;
  }
  if (reach !== 'ok') {
    pending.push({
      ...o, affiliateUrl, resolvedUrl, reach,
      verifyStatus: reach.startsWith('blocked_') ? 'link_check_blocked' : 'affiliate_link_not_reachable',
      note: reach.startsWith('blocked_')
        ? `접근이 거부됐습니다(${reach}). 자동 요청 차단일 수도, 상품이 내려간 것일 수도 있어 여기서는 가릴 수 없습니다. 브라우저로 ${affiliateUrl} 를 직접 열어 확인한 뒤 linkFromBrowser 로 넘겨 주세요.`
        : `링크를 따라갔더니 상품이 열리지 않습니다(${reach}).`,
    });
    continue;
  }

  pushVerified(affiliateUrl, resolvedUrl, reach);
}

console.log(JSON.stringify({ observations: verified }, null, 1));
if (pending.length) {
  console.error('\n이어서 확인해야 하는 것:');
  for (const p of pending) console.error(`  - [${p.partner}] ${String(p.name).slice(0, 40)} — ${p.verifyStatus}${p.verifyReason ? ` (${p.verifyReason})` : ''}`);
  console.error(`\n전체: 확인됨 ${verified.length}건 · 대기 ${pending.length}건`);
  fs.writeFileSync(file.replace(/\.json$/, '') + '.pending.json', JSON.stringify({ pending }, null, 1), 'utf8');
  console.error(`대기 목록: ${file.replace(/\.json$/, '')}.pending.json`);
}
process.exitCode = pending.length ? 1 : 0;
