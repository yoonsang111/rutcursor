import { mergeApprovedLink } from './mergeApprovedLink';

// 이 프로젝트에는 @types/jest 가 없다 (api.locations.test.ts 와 같은 이유).
declare const describe: (name: string, fn: () => void) => void;
declare const it: (name: string, fn: () => unknown) => void;
declare const expect: any;

const link = (partner: string, price: number) => ({
  partner, url: `https://example.com/${partner}`, price, priceCurrency: 'KRW',
}) as any;

const names = (list: any[]) => list.map((l) => l.partner);

// 승인 후 폼을 맞추는 자리에서 네 번 틀렸다. 네 가지를 전부 검사로 묶는다.
describe('mergeApprovedLink — 승인 후 수정 화면의 판매처 목록', () => {
  it('승인한 판매처가 폼에 들어온다 (6차: 저장 번호만 맞추면 사라졌다)', () => {
    const result = mergeApprovedLink(
      [link('klook', 62000)],
      [link('klook', 62000), link('kkday', 139891)],
      'kkday',
    );
    expect(names(result.partnerLinks)).toEqual(['klook', 'kkday']);
    expect(result.conflictPartner).toBe(undefined);
  });

  it('고치던 가격이 되돌아가지 않는다 (7차: 서버 목록으로 통째로 바꿔서 날아갔다)', () => {
    const result = mergeApprovedLink(
      [link('klook', 99999)],                              // 폼에서 62000 → 99999 로 고치는 중
      [link('klook', 62000), link('kkday', 139891)],       // 서버에는 아직 62000
      'kkday',
    );
    expect(result.partnerLinks[0].price).toBe(99999);
    expect(names(result.partnerLinks)).toEqual(['klook', 'kkday']);
  });

  it('지운 판매처가 되살아나지 않는다 (8차: 폼에 없는 것을 다 더해서 돌아왔다)', () => {
    const result = mergeApprovedLink(
      [link('klook', 62000)],                                        // waug 를 폼에서 지운 상태
      [link('klook', 62000), link('waug', 58000), link('kkday', 139891)],
      'kkday',
    );
    expect(names(result.partnerLinks)).toEqual(['klook', 'kkday']);
    expect(names(result.partnerLinks)).not.toContain('waug');
  });

  it('폼에 같은 판매처를 손으로 넣어 뒀으면 덮어쓰지 않고 알린다', () => {
    const result = mergeApprovedLink(
      [link('klook', 62000), link('kkday', 10)],   // 손으로 넣어 둔 kkday
      [link('klook', 62000), link('kkday', 139891)],
      'kkday',
    );
    expect(result.partnerLinks[1].price).toBe(10);   // 폼 값을 지킨다
    expect(result.conflictPartner).toBe('kkday');    // 모르고 저장하지 않게 알린다
  });

  it('연달아 두 번 승인해도 각각 들어온다', () => {
    const first = mergeApprovedLink(
      [link('klook', 62000)],
      [link('klook', 62000), link('kkday', 139891)],
      'kkday',
    );
    const second = mergeApprovedLink(
      first.partnerLinks,
      [link('klook', 62000), link('kkday', 139891), link('waug', 58000)],
      'waug',
    );
    expect(names(second.partnerLinks)).toEqual(['klook', 'kkday', 'waug']);
  });

  it('판매처 이름의 대소문자·앞뒤 공백은 같은 것으로 본다 (서버 partnerKeyOf 와 같은 기준)', () => {
    const result = mergeApprovedLink(
      [link('KKday ', 10)],
      [link('kkday', 139891)],
      'kkday',
    );
    expect(result.conflictPartner).toBe('kkday');     // 같은 판매처로 보고 덮어쓰지 않는다
    expect(result.partnerLinks.length).toBe(1);       // 두 줄로 늘어나지 않는다
  });

  it('서버에 그 판매처가 없으면 아무것도 더하지 않는다', () => {
    const result = mergeApprovedLink([link('klook', 62000)], [link('klook', 62000)], 'kkday');
    expect(names(result.partnerLinks)).toEqual(['klook']);
  });

  it('서버 목록이 비었거나 없어도 폼을 망가뜨리지 않는다', () => {
    expect(names(mergeApprovedLink([link('klook', 1)], [], 'kkday').partnerLinks)).toEqual(['klook']);
    expect(names(mergeApprovedLink([link('klook', 1)], undefined, 'kkday').partnerLinks)).toEqual(['klook']);
  });
});
