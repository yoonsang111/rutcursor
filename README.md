# TourStream Monorepo

투어 상품 검색 및 관리 시스템

## 프로젝트 구조

```
RUT/
├── packages/
│   ├── main/              # 메인 사이트 (사용자용)
│   ├── admin/             # 어드민 사이트 (관리자용)
│   ├── api/               # 백엔드 API (향후 추가)
│   └── shared/            # 공통 코드 (타입, 유틸리티)
├── package.json           # 루트 workspace 설정
└── README.md
```

## 설치

```bash
npm install
```

## 실행

### 메인 사이트
```bash
npm run main:start
# 또는
cd packages/main && npm start
```

### 어드민 사이트
```bash
npm run admin:start
# 또는
cd packages/admin && npm start
```

## 빌드

### 전체 빌드
```bash
npm run build:all
```

### 개별 빌드
```bash
npm run main:build
npm run admin:build
```

## 기술 스택

- **메인/어드민**: React 18, TypeScript, Tailwind CSS
- **공통**: TypeScript 타입 정의, 유틸리티 함수

## 상품 자동화 운영 범위

| 작업 | 적용 기준 |
| --- | --- |
| 신규 상품 검색 | 마이리얼트립은 공식 API를 사용합니다. 다른 판매처의 브라우저 검색은 신규 상품 발굴에 사용합니다. 로그인이나 사람 확인이 필요한 경우 사용자가 같은 공유 탭에서 그 단계만 마치고 인계합니다. |
| 기존 상품 가격 | 마이리얼트립은 기존 공식 API 배치를 사용합니다. 그 외 판매처는 등록된 상세 링크에서 확인하며, 검색을 다시 실행하지 않습니다. |
| 제휴 링크 | KLOOK·KKday는 기존 변환 규칙을 적용합니다. 와그·트립닷컴은 공식 대시보드에서 발급하고 원본 상품으로 연결되는지 확인한 링크를 사용합니다. |
| 야놀자 | NOL 해외투어티켓의 상품 원본 URL과 표시 가격을 사용합니다. 제휴 링크를 생성하지 않습니다. |
| 보류 판매처 | GetYourGuide·쿠팡은 현재 자동화 대상에서 제외합니다. 기존에 등록한 상품과 판매처 링크는 계속 조회할 수 있습니다. |

신규 상품은 비공개 초안으로 생성합니다. 기존 상품의 판매처 후보는 검증 대기
상태로 보관하며, 고객 화면과 가격 비교에는 승인한 판매처만 들어갑니다. 운영
배포, 예약 실행 활성화, 운영 가격 반영, 공개 정책 변경은 별도 승인 후 진행합니다.

## 상품 발굴과 초안 자동등록

`discover-product-drafts.yml`은 한국 시간 매일 07:15에 마이리얼트립 공식 API로
후보를 검색하는 예약 워크플로입니다. 표준 Linux 러너와 기존 TOURSTREAM API를
사용합니다. 공개 저장소와 무료 러너 자격은 활성화 전에 GitHub 설정에서 확인합니다.

- 저장소 수준 Actions 변수 `DISCOVERY_ENABLED`가 `1`일 때만 실행합니다. 처음에는
  `REGISTER_DISCOVERY_DRAFTS`를 설정하지 않아 미리보기로 확인합니다. 이 모드는
  상품 목록과 공식 검색 결과만 읽습니다.
- 검색 대상은 `DISCOVERY_TARGETS`에 JSON 배열로 구성합니다. 각 항목의
  `keyword`, `nameIncludes`, `country`, `region`, `category`는 운영 분류에서
  확인한 값을 사용합니다. 예시 형식은 아래와 같습니다. 한국 날짜별로 대상 하나를 순환합니다.
- GitHub production 환경의 `OFFICE_API_KEY`와 `MYREALTRIP_API_KEY`를 사용합니다.
  초안 전용 키는 상품 조회와 초안 생성에 사용합니다.
- 운영 승인 후 `REGISTER_DISCOVERY_DRAFTS=1`을 설정하면 제휴 링크 생성에 성공한
  상품을 하루 최대 5개까지 초안으로 등록합니다. 실행당 최대 10개에 대해 생성 작업을
  시도합니다. 동일 판매처 상품 ID와 등록 요청 ID를 사용해 재실행 시 중복을 방지합니다.
- `MYREALTRIP_IMAGES_APPROVED=1`은 계약상 이미지 사용 권한을 확인한 경우에만
  설정합니다. 분류와 가격 옵션 확인 상태, 제휴 수수료 귀속 미확인 상태는 초안의
  `discovery`에 기록합니다. 옵션 확인과 귀속 검증은 별도로 진행합니다.
- 실행 요약에서 검색·등록·건너뛴 건과 실패 건을 확인합니다. 외부 링크 생성이나
  저장 실패가 있으면 실행을 실패로 표시합니다. 자동 실행을 멈추려면
  `DISCOVERY_ENABLED`를 해제하고 진행 중인 실행이 있으면 취소합니다.

```json
[
  {
    "keyword": "오사카 전망대",
    "nameIncludes": "전망대",
    "country": "일본",
    "region": "오사카",
    "category": "티켓/입장권"
  }
]
```

### 기존 상품의 판매처 후보

관리자 API `POST /api/products/:id/partner-candidates`는 허용된 경로에서 확인한
판매처 후보를 검증 대기 상태로 저장합니다. 입력은 `partner`, `externalId`,
`url`, `evidenceUrl`, `reference`(기존 상품 조건), `offer`(판매처 조건)입니다.
두 조건에는 `type`과 상품 유형별 확인 항목이 들어갑니다.
지원 유형과 항목은 `packages/server/src/partnerCandidate.js`에 정의돼 있습니다.

명시적으로 다른 조건은 422로 반환합니다. 정보가 빠진 경우와 입력 조건이 모두
일치한 경우도 검증 대기로 저장하며, 관리자 상품 조회에서 확인할 수 있습니다.
이 API는 전달된 근거의 URL에 접속하지 않습니다. 판매처별 공식 허용 경로와
실데이터로 근거 수집을 연결하기 전에는 자동 연결 및 공개를 활성화하지 않습니다.

### 허용된 판매처 페이지에서 상품 정보 수집

`node packages/server/scripts/collect-partner-products.mjs <설정 JSON 경로>`로
상품 페이지의 공개 구조화 데이터(JSON-LD)를 읽습니다. 설정 파일에는 판매처 키
`partner`, 승인된 HTTPS 출처 `origin`, 이용 허용을 확인한 근거
`authorizationReference`, 해당 출처에 속한 상품 주소 배열 `urls`(최대 10개)가
들어갑니다. 해당 판매처의 약관 또는 제휴 계약과 수집 허용 범위를 확인한 뒤 사용합니다.

현재 활성 설정 키는 `klook`, `kkday`, `tripcom`, `waug`, `yanolja`입니다. GetYourGuide와 쿠팡은 `partner_paused`로 보고합니다.
실행 결과는 표준 출력에 검증 대기 JSON으로 표시합니다. 상품명, 출처 URL, 상품 ID와
이미지 주소를 페이지에서 확인한 경우 기록하며, 단일 가격과 통화가 명확할 때만
가격을 포함합니다. 결과는 가격·권종·이미지 사용 권한과 제휴 링크 검증에 활용할 수
있습니다. 상품 URL 목록의 발굴과 운영 등록은 이 명령의 범위 밖입니다.
접근 거부, 제한, 리디렉션, 확인 화면 이후에는 남은 상품 요청을 중단합니다.

여러 판매처를 검색하려면 같은 명령에 최상위 `sources` 배열을 지정합니다. 각
판매처 설정에 `search.url`, 검색어를 넣는 쿼리 키 `search.parameter`, 검색 허용
근거 `search.authorizationReference`, 허용된 상품 경로 접두어
`search.productPathPrefix`를 추가합니다. 최상위 `keyword`를 사용하거나,
`picksFile`에 기존 날짜별 후보 로그를 지정하면 최신 항목에서 한국 날짜 기준으로
상품명을 하나 선택합니다. 상품 URL은 검색 결과의 JSON-LD에서 찾습니다.

판매처별로 검색 한 번과 상품 상세 최대 세 건을 조회합니다. 설정되지 않은
판매처는 `source_not_configured`로 보고하고, 접근이 중단된 판매처 외의 설정된
판매처는 계속 확인합니다. 검색 결과는 동일 상품 검증 전의 후보이며, 이 명령에서
운영 상품에 연결하거나 공개하지 않습니다.

수집기에 `savedProductsFile`을 지정하면 실시간 수집 결과가 없는 판매처에 한해
이용이 확인된 보관 자료에서 같은 이름의 후보를 찾습니다. 판매처와 URL 출처가
일치하는 자료만 후보로 반환합니다. 확인한 날짜가 있는 보관 가격은
`previousPrice`에 기록합니다. 여러 판매처를 조회하는 결과의 `manualReview`에는
현재 가격이나 이용 가능한 경로를 확인하지 못한 항목이 표시됩니다.

사람 확인이 필요한 항목은 `browser_handoff_required`로 표시합니다. 공동 브라우저를
사용할 때 운영자가 해당 탭을 열고 로그인이나 사람 확인이 필요하면 직접 마친 뒤 탭을
인계합니다. 상품 검색과 결과 정리, 후보 검증은 인계받은 쪽에서 진행합니다. 해당
사이트가 허용하는 작업 범위를 적용하며 로그인 세션을 복사하지 않습니다.

### 등록 상품의 가격 확인

신규 상품 발굴은 검색을 사용합니다. 등록된 상품의 마이리얼트립 가격은 기존
공식 API 배치를 사용합니다. 다른 판매처는 저장된 상품 링크를 기반으로 확인합니다.

`node packages/server/scripts/collect-partner-products.mjs <설정 JSON 경로>`에서
`registeredProductsFile`에 등록 상품 목록 배열(JSON)을 지정하면 가격 관측 모드가
실행됩니다. `sources`에 판매처별 `partner`, `origin`, 상세 조회의 허용 근거인
`authorizationReference`를 설정합니다. 선택 사항인 `productIds`로 대상 상품을
지정할 수 있으며, 한 번에 최대 10개 판매처 링크를 확인합니다.

이 모드는 검색 결과 페이지를 요청하지 않습니다. 출력에 저장된 가격·통화·확인일과
상세 페이지의 새 관측값을 함께 기록합니다. `staleAfterDays`(기본 7일)를 넘은
가격과 404·410 응답을 표시합니다. 판매처가 명시한 재고 상태는 관측값으로만 기록합니다. 권종·날짜의 가격 기준은 확인 대기로
표시합니다. 차단이나 리디렉션이 나오면 해당 판매처의 후속 요청을 중단합니다.
와그와 트립닷컴의 단축 제휴 링크가 리디렉션되는 경우 목적지가 확인된 상세 주소로
별도 검토합니다. 이 명령은 저장된 상품·가격·제휴 링크를 수정하지 않습니다.

### 검색·제휴 링크 확인 이후 일괄 처리

`node packages/server/scripts/process-product-batch.mjs <설정 JSON 경로>`는 검증
자료를 입력으로 받아 신규 초안, 기존 상품의 판매처 후보, 등록 링크 가격 관측,
가격 반영 계획과 예외를 한 번에 출력합니다. 자료에는 쿠키나 로그인 정보를 넣지
않습니다. 기본값은 미리보기입니다.

- `observations` 각 항목에 `partner`, `originalUrl`, `externalId`, `name`,
  `country`, `region`, `category`를 지정합니다. 제휴 판매처는 발급된
  `affiliateUrl`과 실제로 도착했는지 확인한 `resolvedUrl`도 필요합니다.
  와그·트립닷컴은 공식 대시보드에서 발급한 링크를 확인한 뒤
  `affiliateIssuer: "dashboard"`로 기록합니다.
  야놀자는 상품 원본 URL을 그대로 사용합니다. 가격을 포함하려면 `price`,
  `priceCurrency`, `priceCheckedAt`, `priceConditions`을 함께 넣습니다.
  이미지 사용 승인을 확인한 자료만 `imageUseApproved`에 표시합니다.
- `existingProductId`, `reference`, `offer`가 있는 항목은 기존 상품의 판매처
  검증 대기로 보냅니다. 동일 범위와 도착 페이지를 확인한 후보는 관리자가
  `POST /api/products/:id/partner-candidates/approve`에서
  `partner`, `externalId`, `baseRev`, `approved: true`로 승인할 수 있습니다.
- `priceSources`와 `priceProductIds`는 등록 링크 관측용입니다.
  `verifiedPrices`는 같은 조건을 검증한 가격 자료입니다. 항목에는 `productId`,
  `partner`, 저장된 `url`, `evidenceUrl`, `reference`와 `offer` 조건,
  `price`, `currency`, `checkedAt`, `previousPrice`, `previousCheckedAt`,
  `priceConditions`가 필요합니다. 기존 가격·확인일 또는 동일 상품 조건이 다르면
  보류합니다. 큰 가격 변동도 검토에 남깁니다.
- API 읽기와 초안 등록은 `OFFICE_API_KEY`를 사용합니다. 후보 저장과 확인한 가격
  반영에는 관리자 권한이 필요합니다. 로컬 적용은 `APPLY_PRODUCT_BATCH=1`(초안·후보)
  및 `APPLY_VERIFIED_PRICES=1`(검증 가격)으로 따로 켤 수 있습니다.
- 가격 변경은 관리자 조회에서 전후 값과 함께 확인할 수 있습니다. 이후 같은
  링크의 가격이 바뀌면 이전 변경은 되돌릴 수 없습니다. 관리자 API
  `POST /api/products/:id/partner-prices/rollback`에 이력의 `changeId`와 현재
  `baseRev`를 지정하면 최근 변경 한 건의 가격만 복원합니다.

`preview-product-batch.yml`에는 한국 시간 07:45의 미리보기 일정이 있습니다.
운영 승인 전에는 `PRODUCT_BATCH_PREVIEW_ENABLED`를 설정하지 않습니다. 승인 뒤에도
이 워크플로는 `PRODUCT_BATCH_CONFIG`를 읽어 계획·예외 건수만 실행 요약에 기록합니다.
브라우저 인계로 검색하고 발급한 자료는 `observations`에 전달해야 합니다.

Google Things to do는 여러 판매처의 상품을 한 번에 찾는 후보 경로다. 원본 요구사항 9절에 따라 공개 조회 API나 정식 검색 경로가 확인될 때까지 보류한다. Google에 상품을 보내는 공식 피드 연동은 판매처 상품을 조회하는 기능과 별개다.

브라우저에서 확인한 상품은 배치의 `observations` 형식 JSON 배열을 표준입력으로 전달할 수 있다. 아래 명령은 로컬 API 미리보기다. 로컬에서 초안을 저장할 때는 `APPLY_PRODUCT_BATCH=1`을 지정한다.

```sh
node packages/server/scripts/process-product-batch.mjs --browser-stdin < observations.json
```

정기 미리보기는 한국 시간 07:45에 실행하고, 확인 워크플로는 09:17에 해당 회차의 성공 여부를 조회한다. 누락·실패·미완료는 확인 워크플로를 실패 처리한다. 알림 수신은 GitHub Actions 알림 설정에 따른다.

열린 판매처 탭에서 검색을 이어갈 때는 로컬 Chromium의 루프백 CDP 주소를 `BROWSER_CDP_URL`로 지정하고, Playwright가 설치된 환경에서 `node packages/server/scripts/browser-product-drafts.mjs config.json`을 실행한다. 설정에는 현재 탭의 정확한 주소 `tabUrl`, 수집 설정 `source`(판매처·출처·검색어·검색 주소·상품 경로·이용 허용 근거), 분류 기본값 `defaults`(국가·지역·카테고리), 확인한 제휴 링크 `affiliateEvidence`(원본·발급 링크·최종 주소·발급 경로)를 넣는다. 야놀자는 해외투어·티켓 검색을 지정하며 제휴 링크 입력은 생략한다. 프로그램은 수집한 자료를 기존 초안 배치에 전달하고, 발급 자료가 빠진 상품은 사유를 남긴다.

와그·트립닷컴의 링크 생성도 같은 명령으로 실행할 수 있다. 이미 로그인한 공식 대시보드 탭의 정확한 주소와 Playwright 선택자 `productInput`, `generateButton`, `result`를 설정의 `dashboard` 객체에 넣는다. 설정된 화면에서 상품 URL을 입력하고 발급 버튼을 누른 다음, 결과가 바뀌었는지 확인하고 새 탭에서 링크의 최종 상품 주소를 검증한다. 발급 화면이 바뀌거나 링크를 검증할 수 없으면 해당 실행에서 추가 발급을 중단하고 실패 상품을 기록한다.
