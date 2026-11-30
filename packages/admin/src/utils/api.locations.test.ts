import { api } from './api';

// 이 프로젝트에는 @types/jest 가 없다. 그게 없으면 운영 빌드(react-scripts build)가
// src 안의 모든 .ts 를 타입 검사하다가 describe/it 을 모르겠다며 멈춘다.
// 검사 하나 때문에 의존성을 늘리는 대신 이 파일 안에서만 이름을 알려 준다.
declare const describe: (name: string, fn: () => void) => void;
declare const it: (name: string, fn: () => unknown) => void;
declare const beforeEach: (fn: () => unknown) => void;
declare const expect: any;
declare const jest: { fn: (impl?: any) => any };

// 영어 이름은 주소(/country/japan, /region/osaka)를 만드는 값이다.
// 읽을 때 떨어뜨리면 화면에 '비어 있음'으로 보이고, 그대로 저장하면
// 서버의 영어 이름이 통째로 지워진다. 그래서 읽기 경로를 검사로 묶어 둔다.
describe('api.getLocations', () => {
  const payload = {
    countries: [
      { id: 'c1', name: '일본', englishName: 'japan', createdAt: 'x', updatedAt: 'y' },
      { id: 'c2', name: '대만', englishName: 'taiwan', createdAt: 'x', updatedAt: 'y' },
    ],
    regions: [
      { id: 'r1', name: '오사카', countryId: 'c1', englishName: 'osaka', createdAt: 'x', updatedAt: 'y' },
      { id: 'r2', name: '이란', countryId: 'c2', englishName: 'yilan', createdAt: 'x', updatedAt: 'y' },
      { id: 'r3', name: '신주', countryId: 'c2', createdAt: 'x', updatedAt: 'y' }, // 영어 이름 없는 경우
    ],
  };

  beforeEach(() => {
    (global as any).fetch = jest.fn(async () => ({ ok: true, json: async () => payload }));
  });

  it('국가의 영어 이름을 그대로 가져온다', async () => {
    const { countries } = await api.getLocations();
    expect(countries.map((c: any) => c.englishName)).toEqual(['japan', 'taiwan']);
  });

  it('지역의 영어 이름을 그대로 가져온다', async () => {
    const { regions } = await api.getLocations();
    const byName = new Map(regions.map((r: any) => [r.name, r.englishName]));
    expect(byName.get('오사카')).toBe('osaka');
    expect(byName.get('이란')).toBe('yilan');
  });

  it('영어 이름이 없는 지역은 undefined 로 둔다 (빈 문자열로 만들지 않는다)', async () => {
    const { regions } = await api.getLocations();
    const sinju = regions.find((r: any) => r.name === '신주');
    expect(sinju).toBeDefined();
    expect(sinju.englishName).toBeUndefined();
  });

  it('서버가 돌려준 지역을 하나도 잃지 않는다', async () => {
    const { regions } = await api.getLocations();
    expect(regions).toHaveLength(3);
  });
});
