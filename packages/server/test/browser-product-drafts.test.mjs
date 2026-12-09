import assert from 'node:assert/strict';
import test from 'node:test';
import { captureBrowserDrafts, issueDashboardLink } from '../scripts/browser-product-drafts.mjs';
import { scheduledRunStatus } from '../scripts/check-product-batch-run.mjs';
import { processProductBatch } from '../scripts/process-product-batch.mjs';

test('브라우저 검색 결과를 상세 조회하고 검증된 제휴 자료를 초안 처리에 넘긴다', async () => {
  const origin = 'https://www.kkday.com';
  const originalUrl = origin + '/ko/product/592675';
  const affiliateUrl = originalUrl + '?cid=example';
  let url = origin;
  const visited = [];
  const page = {
    url: () => url,
    async goto(address) {
      url = address;
      visited.push(address);
      return { ok: () => true, status: () => 200, headers: () => ({ 'content-type': 'text/html' }) };
    },
    async content() {
      const data = url === originalUrl
        ? { '@type': 'Product', url, name: '콜로세움', productID: '592675', offers: { '@type': 'Offer', price: 40000, priceCurrency: 'KRW' } }
        : { '@type': 'ItemList', itemListElement: [{ item: originalUrl }] };
      return `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
    },
  };
  const config = {
    source: {
      partner: 'kkday', origin, authorizationReference: 'test', keyword: '콜로세움',
      search: { url: origin + '/ko/search', parameter: 'keyword', productPathPrefix: '/ko/product/', authorizationReference: 'test' },
    },
    defaults: { country: '이탈리아', region: '로마', category: '티켓/입장권' },
    affiliateEvidence: [{ originalUrl, affiliateUrl, resolvedUrl: affiliateUrl }],
  };
  const { observations, exceptions } = await captureBrowserDrafts(config, page);
  assert.equal(visited.length, 2);
  assert.deepEqual(exceptions, []);
  assert.equal(observations[0].price, 40000);
  const report = await processProductBatch({ observations }, { request: async (method) => {
    assert.equal(method, 'GET');
    return { body: [] };
  } });
  assert.equal(report.actions[0].status, 'would_create_draft');

  const withoutLink = await captureBrowserDrafts({ ...config, affiliateEvidence: [] }, page);
  assert.deepEqual(withoutLink.observations, []);
  assert.equal(withoutLink.exceptions[0].status, 'affiliate_evidence_required');
});

test('정기 실행 확인은 수동·과거·미래 실행을 제외한다', () => {
  const now = new Date('2026-12-08T00:17:00Z');
  const run = { event: 'schedule', created_at: '2026-12-07T22:50:00Z', status: 'completed', conclusion: 'success' };
  assert.equal(scheduledRunStatus([
    { ...run, event: 'workflow_dispatch' },
    { ...run, created_at: '2026-12-06T22:50:00Z' },
    { ...run, created_at: '2026-12-08T22:50:00Z' },
  ], now), 'missing');
  assert.equal(scheduledRunStatus([run], now), 'success');
  assert.equal(scheduledRunStatus([{ ...run, conclusion: 'failure' }], now), 'failed');
  assert.equal(scheduledRunStatus([{ ...run, status: 'queued' }], now), 'incomplete');
});

test('공식 대시보드 링크를 발급하고 다른 상품이나 다른 옵션으로 이동하면 거절한다', async () => {
  for (const [partner, origin, detail, tracking, dashboard] of [
    ['waug', 'https://www.waug.com', '/ko/activities/122631', 'airbridge_referrer=test', 'https://partners.waug.com/ko/marketing/dashboard'],
    ['tripcom', 'https://kr.trip.com', '/things-to-do/detail/100366', 'Allianceid=test', 'https://kr.trip.com/partners/tools/deeplink/create'],
  ]) {
    const originalUrl = origin + detail;
    const affiliateUrl = originalUrl + '?' + tracking;
    const config = { tabUrl: dashboard, productInput: '#product', generateButton: '#generate', result: '#result' };
    let result;
    let submitted;
    const page = {
      url: () => config.tabUrl,
      locator(selector) {
        return {
          fill: async (value) => { assert.equal(selector, '#product'); submitted = value; },
          click: async () => { assert.equal(selector, '#generate'); result = affiliateUrl; },
          evaluate: async () => result,
        };
      },
    };
    const issue = (resolvedUrl) => {
      result = originalUrl + '?previous=1';
      return issueDashboardLink({ page, config, partner, originalUrl, resolve: async (url) => {
        assert.equal(url, affiliateUrl);
        return resolvedUrl;
      } });
    };
    const evidence = await issue(affiliateUrl);
    assert.equal(submitted, originalUrl);
    assert.deepEqual(evidence, { originalUrl, affiliateUrl, resolvedUrl: affiliateUrl, affiliateIssuer: 'dashboard' });
    await assert.rejects(issue(affiliateUrl + '&option=child'), /affiliate_destination_unverified/);
    await assert.rejects(issue(origin + detail + '0'), /affiliate_destination_unverified/);
  }
});

test('출처를 모르는 후보는 unknown이고 확인 시각은 초안과 후보에 남는다', async () => {
  const { processProductBatch } = await import('../scripts/process-product-batch.mjs');
  const at = new Date().toISOString();
  const o = { partner: 'kkday', originalUrl: 'https://www.kkday.com/ko/product/1', affiliateUrl: 'https://www.kkday.com/ko/product/1?cid=1', resolvedUrl: 'https://www.kkday.com/ko/product/1', externalId: '1', name: '테스트 상품', country: '한국', region: '서울', category: '티켓', detailCheckedAt: at, linkCheckedAt: at };
  const writes = [];
  const request = async (method, route, body) => method === 'GET' ? {body: [{id:'existing', name:'기존', partnerLinks:[]}]} : (writes.push(body), {status:201, body:{id:'new'}});
  await processProductBatch({ observations: [o, {...o, externalId:'2', existingProductId:'existing', reference:{}, offer:{}}] }, {request, apply:true});
  assert.equal(writes[0].discovery.detailCheckedAt, at);
  assert.equal(writes[0].discovery.linkCheckedAt, at);
  assert.equal(writes[1].offerEvidence.verifiedBy, 'unknown');
  assert.equal(writes[1].offerEvidence.detailCheckedAt, at);
  assert.equal(writes[1].offerEvidence.linkCheckedAt, at);
});
