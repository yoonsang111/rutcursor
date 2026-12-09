import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { searchAndCollectPartnerProducts } from './collect-partner-products.mjs';
import { sameSellerProductPage } from '../src/partnerCandidate.js';

const dashboards = {
  waug: { domain: 'waug.com', url: 'https://partners.waug.com/ko/marketing/dashboard' },
  tripcom: { domain: 'trip.com', url: 'https://kr.trip.com/partners/tools/deeplink/create' },
};

function sellerUrl(value, domain) {
  if (typeof value !== 'string' || !domain) throw new Error('seller_url_required');
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !(url.hostname === domain || url.hostname.endsWith('.' + domain))) {
    throw new Error('seller_url_required');
  }
  return url;
}

export async function issueDashboardLink({ page, config, partner, originalUrl, resolve }) {
  const official = dashboards[partner];
  const domain = official?.domain;
  const dashboard = sellerUrl(config.tabUrl, domain);
  if (dashboard.origin + dashboard.pathname !== official.url) throw new Error('official_dashboard_required');
  const product = sellerUrl(originalUrl, domain);
  const timeout = 5000;
  const requireDashboard = () => {
    if (new URL(page.url()).origin !== dashboard.origin || new URL(page.url()).pathname !== dashboard.pathname) {
      throw new Error('dashboard_session_needs_review');
    }
  };
  requireDashboard();
  const field = page.locator(config.productInput);
  const button = page.locator(config.generateButton);
  const result = page.locator(config.result);
  const readResult = () => result.evaluate(
    (node) => (node.value || node.getAttribute('href') || node.textContent || '').trim(),
    undefined, { timeout: 500 },
  ).catch(() => '');
  const previous = await readResult();
  await field.fill(product.href, { timeout });
  await button.click({ timeout });

  const deadline = Date.now() + timeout;
  let generated;
  while (Date.now() < deadline) {
    requireDashboard();
    const value = await readResult();
    if (value && value !== previous) {
      generated = sellerUrl(value, domain);
      break;
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  if (!generated || generated.href === product.href) throw new Error('dashboard_did_not_issue_new_link');
  const resolved = sellerUrl(await resolve(generated.href), domain);
  if (!sameSellerProductPage(product, resolved)) throw new Error('affiliate_destination_unverified');
  return { originalUrl, affiliateUrl: generated.href, resolvedUrl: resolved.href, affiliateIssuer: 'dashboard' };
}

export async function captureBrowserDrafts(config, page, issueLink) {
  const { source, defaults, affiliateEvidence = [] } = config;
  const origin = new URL(source.origin).origin;
  if (new URL(page.url()).origin !== origin) throw new Error('선택한 탭과 판매처 출처가 다릅니다');

  const observations = [];
  const exceptions = [];
  const results = await searchAndCollectPartnerProducts(source, async (address) => {
    const response = await page.goto(address, { waitUntil: 'domcontentloaded', timeout: 10000 });
    if (!response) throw new Error('브라우저 응답 없음');
    if (!sameSellerProductPage(new URL(address), new URL(page.url()))) {
      return new Response(null, { status: 302 });
    }
    return new Response(response.ok() ? await page.content() : null, {
      status: response.status(),
      headers: { 'content-type': response.headers()['content-type'] || '' },
    });
  });

  for (const result of results) {
    if (result.status !== 'review_pending' || !result.sellerProductId) {
      exceptions.push({ status: result.status === 'review_pending' ? 'product_id_missing' : result.status, url: result.url });
      continue;
    }
    let affiliate = affiliateEvidence.find((entry) => entry.originalUrl === result.url);
    if (!affiliate && Object.hasOwn(dashboards, result.partner) && issueLink) {
      try {
        affiliate = await issueLink(result);
      } catch {
        exceptions.push({ status: 'dashboard_link_failed', url: result.url });
        issueLink = undefined;
        continue;
      }
    }
    if (result.partner !== 'yanolja' && !affiliate) {
      exceptions.push({ status: 'affiliate_evidence_required', url: result.url });
      continue;
    }
    observations.push({
      partner: result.partner, originalUrl: result.url, name: result.name, externalId: result.sellerProductId,
      country: defaults.country, region: defaults.region, category: defaults.category,
      affiliateUrl: affiliate?.affiliateUrl, resolvedUrl: affiliate?.resolvedUrl, affiliateIssuer: affiliate?.affiliateIssuer,
      price: result.price, priceCurrency: result.currency, priceCheckedAt: result.checkedAt,
      priceConditions: result.price === undefined ? undefined : '판매처 상세 페이지 단일 표시가',
    });
  }
  return { observations, exceptions };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let browser;
  try {
    const config = JSON.parse(await readFile(process.argv[2], 'utf8'));
    const endpoint = new URL(process.env.BROWSER_CDP_URL);
    if (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1' ||
        !endpoint.port || endpoint.pathname !== '/' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      throw new Error('로컬 Chromium 디버깅 주소가 필요합니다');
    }
    const { chromium } = await import('playwright');
    browser = await chromium.connectOverCDP(endpoint.href, { timeout: 10000 });
    const pages = browser.contexts().flatMap((context) => context.pages()).filter((page) => page.url() === config.tabUrl);
    if (pages.length !== 1) throw new Error('설정의 tabUrl과 일치하는 브라우저 탭 하나가 필요합니다');
    let issueLink;
    if (config.dashboard) {
      const matching = browser.contexts().flatMap((context) => context.pages())
        .filter((page) => page.url() === config.dashboard.tabUrl);
      if (matching.length !== 1 || matching[0] === pages[0]) throw new Error('공식 발급 대시보드 탭 하나가 필요합니다');
      const dashboardPage = matching[0];
      issueLink = ({ partner, url }) => issueDashboardLink({
        page: dashboardPage, config: config.dashboard, partner, originalUrl: url,
        resolve: async (address) => {
          const verification = await dashboardPage.context().newPage();
          try {
            const response = await verification.goto(address, { waitUntil: 'domcontentloaded', timeout: 10000 });
            if (!response?.ok()) throw new Error('affiliate_destination_unavailable');
            return verification.url();
          } finally {
            await verification.close();
          }
        },
      });
    }
    const { observations, exceptions } = await captureBrowserDrafts(config, pages[0], issueLink);
    console.error(JSON.stringify({ exceptions }));
    if (observations.length) {
      const script = fileURLToPath(new URL('./process-product-batch.mjs', import.meta.url));
      const child = spawn(process.execPath, [script, '--browser-stdin'], { stdio: ['pipe', 'inherit', 'inherit'] });
      const exit = new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('exit', resolve);
        child.stdin.once('error', reject);
      });
      child.stdin.end(JSON.stringify(observations));
      process.exitCode = (await exit) ?? 1;
    } else {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await browser?.close();
  }
}
