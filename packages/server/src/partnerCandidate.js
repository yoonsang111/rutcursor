const fields = {
  admission: ['country', 'region', 'venue', 'ticket', 'ageGroup', 'accessArea'],
  transport: ['country', 'region', 'ticket', 'ageGroup', 'origin', 'destination', 'direction', 'duration', 'coverage'],
  tour: ['country', 'region', 'venue', 'ticket', 'ageGroup', 'origin', 'duration', 'itinerary', 'included', 'excluded'],
};
const normalize = (value) => typeof value === 'string' && value.length <= 250
  ? value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
  : '';

function normalizeDuration(value) {
  const duration = normalize(value);
  const match = /^(\d+(?:\.\d+)?)\s*(시간|분|hours?|hrs?|h|minutes?|mins?|m)$/.exec(duration);
  if (!match) return duration;
  const minutes = Number(match[1]) * (/^(시간|h)/.test(match[2]) ? 60 : 1);
  return Number.isSafeInteger(minutes) ? minutes + ' min' : duration;
}

export function comparePartnerCandidate(reference, offer) {
  const type = normalize(reference?.type);
  if (!Object.hasOwn(fields, type)) return { decision: 'review_pending', missing: ['type'], conflicts: [] };
  const keys = ['type', ...fields[type]];
  const facts = (input) => Object.fromEntries(keys.map((key) => [key, key === 'duration' ? normalizeDuration(input?.[key]) : normalize(input?.[key])]));
  const left = facts(reference);
  const right = facts(offer);
  const missing = keys.filter((key) => !left[key] || !right[key]);
  const conflicts = keys.filter((key) => left[key] && right[key] && left[key] !== right[key]);
  const decision = conflicts.length ? 'mismatch' : missing.length ? 'review_pending' : 'matches_supplied_facts';
  return { decision, missing, conflicts, reference: left, offer: right };
}

const trackingParameters = {
  'kkday.com': ['cid'],
  'klook.com': ['aid'],
  'trip.com': ['allianceid', 'sid', 'trip_sub1', 'trip_sub3', 'linkhub_token'],
  'waug.com': ['airbridge_referrer', 'deeplink_url', 'fallback_android', 'fallback_ios', 'fallback_desktop'],
};

export function sameSellerProductPage(left, right) {
  if (!left || !right || left.origin !== right.origin ||
      left.pathname.replace(/\/$/, '') !== right.pathname.replace(/\/$/, '')) return false;
  const domain = Object.keys(trackingParameters).find((host) =>
    left.hostname === host || left.hostname.endsWith('.' + host),
  );
  const ignore = trackingParameters[domain] || [];
  const relevantParams = (url) => {
    const params = new URLSearchParams(url.search);
    for (const key of [...params.keys()]) if (ignore.includes(key.toLowerCase())) params.delete(key);
    params.sort();
    return params.toString();
  };
  return relevantParams(left) === relevantParams(right);
}
