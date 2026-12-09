import { createHash } from 'node:crypto';
import { getPartnerIntegration } from '../src/integrations/index.js';

const seoulDay = (timestamp) => Math.floor((timestamp + 9 * 3600000) / 86400000);
const normalize = (value) => String(value ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, '');
const allowedUrl = (value, host) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password &&
      (!host || url.hostname === host || url.hostname.endsWith('.' + host));
  } catch {
    return false;
  }
};
const requiredText = (value, label) => {
  if (typeof value !== 'string' || !value.trim()) throw new Error(label + ' 값이 필요합니다');
  return value.trim();
};

async function main() {
  const targets = JSON.parse(process.env.DISCOVERY_TARGETS || '[]');
  if (!Array.isArray(targets) || targets.length === 0) throw new Error('DISCOVERY_TARGETS에 검색 대상이 필요합니다');
  const day = seoulDay(Date.now());
  const target = targets[day % targets.length];
  const keyword = requiredText(target.keyword, 'keyword');
  const country = requiredText(target.country, 'country');
  const region = requiredText(target.region, 'region');
  const category = requiredText(target.category, 'category');
  const requiredName = normalize(requiredText(target.nameIncludes, 'nameIncludes'));
  const officeKey = requiredText(process.env.OFFICE_API_KEY, 'OFFICE_API_KEY');
  const base = new URL(requiredText(process.env.API_BASE_URL, 'API_BASE_URL'));
  if (!(base.origin === 'https://api.tourstream.kr' && !base.username && !base.password) &&
      !(base.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(base.hostname) && !base.username && !base.password)) {
    throw new Error('TOURSTREAM API 또는 로컬 테스트 API만 사용할 수 있습니다');
  }
  if (base.pathname.replace(/\/$/, '') !== '/api' || base.search || base.hash) {
    throw new Error('API_BASE_URL은 /api 경로여야 합니다');
  }
  const write = process.env.REGISTER_DRAFTS === '1';
  const includeImages = process.env.MYREALTRIP_IMAGES_APPROVED === '1';
  const integration = getPartnerIntegration('myrealtrip');
  const request = async (method, body) => {
    const response = await fetch(base.href.replace(/\/$/, '') + '/products', {
      method,
      headers: { 'X-Admin-Key': officeKey, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error('TOURSTREAM API HTTP ' + response.status);
    return { status: response.status, body: await response.json() };
  };

  const { body: existing } = await request('GET');
  if (!Array.isArray(existing)) throw new Error('상품 목록 응답이 배열이 아닙니다');
  const names = new Set(existing.map((item) => normalize(item.name)));
  const ids = new Set(existing.flatMap((item) => (item.partnerLinks || [])
    .filter((link) => ['마이리얼트립', 'myrealtrip'].includes(normalize(link.partner)))
    .map((link) => String(link.externalId ?? '').trim())));
  const registeredToday = existing.filter((item) =>
    String(item.clientRequestId ?? '').startsWith('discover-mrt-') &&
    seoulDay(Date.parse(item.discovery?.checkedAt)) === day,
  ).length;
  const remaining = Math.max(0, 5 - registeredToday);
  const summary = { searched: 0, attempted: 0, skipped: 0, eligible: 0, created: 0, duplicates: 0, failed: 0, remaining };
  const results = remaining ? await integration.search(keyword) : [];
  summary.searched = results.length;
  for (const result of results) {
    if (summary.attempted >= 10 || summary.eligible >= remaining) break;
    const id = String(result.externalId ?? '').trim();
    const name = typeof result.name === 'string' ? result.name.trim() : '';
    if (!/^\d+$/.test(id) || !normalize(name).includes(requiredName) || names.has(normalize(name)) ||
        ids.has(id) || !allowedUrl(result.url, 'myrealtrip.com') ||
        !Number.isFinite(result.price) || result.price <= 0) {
      summary.skipped += 1;
      continue;
    }

    summary.attempted += 1;
    if (!write) {
      summary.eligible += 1;
      names.add(normalize(name));
      ids.add(id);
      continue;
    }
    const checkedAt = new Date().toISOString();
    try {
      const tracked = await integration.createTrackedLink(result.url);
      const trackingHost = new URL(tracked).hostname;
      if (tracked === result.url || !allowedUrl(tracked) ||
          !(trackingHost === 'myrealt.rip' || allowedUrl(tracked, 'myrealtrip.com'))) {
        throw new Error('mylink API에서 확인 가능한 링크를 받지 못했습니다');
      }
      const images = includeImages && allowedUrl(result.thumbnail) ? [result.thumbnail] : [];
      const payload = {
        name,
        clientRequestId: 'discover-mrt-' + createHash('sha256').update(id).digest('hex'),
        publishStatus: 'draft',
        description: country + ' ' + region + '의 ' + name + '. 마이리얼트립에서 이용 조건을 확인하세요.',
        categories: [category],
        locations: [country, region],
        tags: ['auto-discovered'],
        images,
        partnerLinks: [{
          partner: '마이리얼트립',
          source: 'api',
          externalId: id,
          url: tracked,
          price: result.price,
          priceCurrency: 'KRW',
          priceConditions: '판매처 검색 표시 가격, 옵션 검증 대기',
          priceCheckedAt: checkedAt,
          ...(typeof result.priceDisplay === 'string' && result.priceDisplay ? { priceDisplay: result.priceDisplay } : {}),
        }],
        discovery: {
          provider: 'myrealtrip',
          originalUrl: result.url,
          checkedAt,
          classification: 'review_pending',
          image: images.length ? 'approved_source' : 'review_pending',
          option: 'review_pending',
          affiliate: 'generated_via_api_attribution_unverified',
        },
      };
      const { status } = await request('POST', payload);
      if (status === 201) summary.created += 1;
      else summary.duplicates += 1;
      summary.eligible += 1;
      names.add(normalize(name));
      ids.add(id);
    } catch {
      summary.failed += 1;
      console.error('[discover-drafts] 링크 생성 또는 초안 저장 실패 (판매처 ID ' + id + ')');
    }
  }
  console.log(JSON.stringify({ mode: write ? 'draft' : 'preview', ...summary }));
  if (summary.failed) process.exitCode = 1;
}

main().catch(() => {
  console.error('[discover-drafts] 검색 또는 상품 목록 조회 실패. 검색 대상 설정, API 접근 및 키 바인딩을 확인하세요.');
  process.exitCode = 1;
});
