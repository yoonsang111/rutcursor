// 신규 수집·일괄 등록 범위. 보류 중인 판매처의 기존 상품은 수정하지 않는다.
const pausedPartners = new Set(['getyourguide', '겟유어가이드', 'coupang', '쿠팡']);

export const isPausedAutomationPartner = (name) =>
  typeof name === 'string' && pausedPartners.has(name.normalize('NFKC').trim().toLowerCase());
