import { PartnerLink } from '@tourstream/shared';

// 판매처 후보를 승인한 뒤, 수정 화면의 판매처 목록을 어떻게 맞출지 정한다.
//
// 이 자리를 네 번 틀렸다. 그래서 화면에서 떼어내 검사로 묶어 둔다.
//   5차: 저장 번호를 안 맞춤       → 이어서 저장하면 409
//   6차: 저장 번호만 맞춤          → 방금 승인한 판매처가 지워짐
//   7차: 서버 목록으로 통째로 바꿈  → 대표님이 고치던 내용이 되돌아감
//   8차: 폼에 없는 것을 다 더함     → 대표님이 지운 판매처가 되살아남
//
// 규칙은 하나다: **방금 승인한 그 판매처 하나만** 더한다. 나머지 줄은 손대지 않는다.
// 서버에 있어도 폼에 없는 판매처는 대표님이 지운 것일 수 있으므로 되살리지 않는다.

export const partnerKey = (value: unknown) => String(value ?? '').trim().toLowerCase();

export type MergeResult = {
  partnerLinks: PartnerLink[];
  /** 폼에 같은 판매처가 이미 있어 승인한 값이 반영되지 않았을 때, 그 판매처 이름 */
  conflictPartner?: string;
};

export function mergeApprovedLink(
  formLinks: PartnerLink[],
  serverLinks: PartnerLink[] | undefined,
  approvedPartner: string,
): MergeResult {
  const links = Array.isArray(formLinks) ? formLinks : [];
  const want = partnerKey(approvedPartner);
  if (!want) return { partnerLinks: links };

  // 폼에 같은 판매처가 이미 있으면 덮어쓰지 않는다. 손으로 고치던 값이 날아가면 안 된다.
  // 대신 알려 줘야 한다 — 모르고 저장하면 방금 승인한 주소·가격 대신 폼의 값이 남는다.
  if (links.some((link) => partnerKey(link.partner) === want)) {
    return { partnerLinks: links, conflictPartner: approvedPartner };
  }

  const fresh = (Array.isArray(serverLinks) ? serverLinks : [])
    .find((link) => partnerKey(link.partner) === want);
  return { partnerLinks: fresh ? [...links, fresh] : links };
}
