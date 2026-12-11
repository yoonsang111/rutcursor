# 상품 발굴·등록 사용법

맥북(러너 `korea-mac`)이 판매처 6곳에서 같은 상품을 찾아 제휴 링크와 설명을 만들고,
운영에 **임시저장(비공개)** 으로 등록한다. 대표는 관리자에서 검수하고 공개만 하면 된다.

## 매일 자동 발굴 (하루 두 번)

한국 시간 **21:00** 과 **02:30** 에 Pick Products 가 저절로 돈다.
1. 맥북의 Claude Code 가 기존 상품(운영 공개 상품·발굴 기록·요청·예전 추천 기록)을 보고 겹치지 않는 인기 입장권·체험 요청 15개를 만든다 (`plan-daily.mjs`). 이름·검색어·명소 고유 이름이 기존 상품과 겹치면 뺀다.
2. 평소처럼 발굴하는데, 고른 판매처 상품이 이미 등록된 상품의 링크와 2곳 이상 같으면 이름이 달라도 같은 상품으로 보고 등록하지 않는다.
3. 판매처를 2곳 미만 찾았거나 겹쳐서 뺀 요청은 `docs/picks/skipped/` 에 이유와 함께 남기고 다시 시도하지 않는다.
4. 설명은 제휴 링크보다 먼저 쓴다. Claude 사용량이 부족해 설명을 못 쓰면 그 상품부터 멈추고(기본 문구로 등록하지 않음, 와그 링크·트립닷컴 Ad ID 도 만들지 않음) `docs/picks/paused.txt` 로 표시한다.
5. **02:30 실행**: 21:00 이 사용량 부족으로 멈췄으면(`paused.txt` 있음) 새 요청 없이 남은 요청만 마저 한다. 끝까지 돌았으면 새 요청 15개를 또 만든다. 21:00 실행은 언제나 새 요청 15개를 만들고 남은 요청도 함께 한다.

개수를 바꾸거나 지금 바로 돌리려면: Actions → Pick Products → Run workflow → daily_count 에 숫자(1~20).

## 상품 추가하기

- **Claude 에게 말하기**: Claude 가 요청 내용을 만들어 Pick Products 를 실행 화면 입력(request_name, request_json)으로 바로 실행한다. 요청 파일은 결과와 함께 main 에 저장된다.
- **직접 올리기**:

1. `tools/picks/requests/<영문-이름>.json` 파일을 main 에 만든다 (GitHub 화면: Add file → Create new file).
2. 자동으로 **Pick Products** 가 돈다 (10분 안팎): 검색 → 같은 상품 고르기 → 상세 페이지 읽고 설명·태그 쓰기 → 제휴 링크 변환 → `docs/picks/<이름>.json` 을 main 에 올림 → **Register Daily Picks** 로 임시저장 등록.
3. 관리자에서 검수 후 공개.

요청 파일 예 (칸 설명은 `requests/README.md`):

```json
{
  "keyword": "가든스바이더베이",
  "name": "싱가포르 가든스 바이 더 베이 입장권 (플라워 돔·클라우드 포레스트)",
  "destination": "싱가포르, 싱가포르",
  "category": "티켓/입장권",
  "must": ["가든스"],
  "prefer": ["입장권", "티켓", "플라워", "클라우드"],
  "avoid": ["투어", "픽업", "가이드", "패스", "불포함", "당일치기"],
  "pin": {},
  "sites": ["myrealtrip", "klook", "kkday", "waug", "tripcom", "nol"],
  "convert": true
}
```

- 같은 이름의 결과(`docs/picks/<이름>.json`)가 이미 있으면 다시 발굴하지 않는다. 다시 하려면 그 결과 파일을 지운 뒤 Pick Products 를 Run workflow.
- 같은 이름의 상품이 운영에 이미 있으면 등록을 건너뛴다.

## 검수 체크리스트

- 같은 판매처 링크가 2개면(점수 동점) 링크 아래 **판매처 상품명** 을 보고 하나 삭제.
- 마이리얼트립 링크가 제휴 링크(`myrealt.rip/...`)로 바뀌었는지.
- 설명 속 숫자(높이·거리·나이·키 기준)와 사진 사용 여부.

## 막혔을 때

| 증상 | 할 일 |
|---|---|
| 와그/트립닷컴 변환 실패, "로그인 필요" | 맥북 전용 크롬(`open-login-browser.sh`)에서 해당 제휴 사이트 다시 로그인 |
| "설명 쓰기 실패 … Not logged in" | 맥북에서 `claude setup-token` 으로 새 토큰을 만들어 `~/actions-runner/.env` 의 `CLAUDE_CODE_OAUTH_TOKEN` 교체 후 러너 재시작 |
| 아무 작업도 시작 안 됨 | 맥북이 켜져 있는지, 러너 서비스(`~/actions-runner/svc.sh status`)와 전용 크롬이 켜져 있는지 |
| 엉뚱한 상품을 고름 | 요청 파일의 `avoid` 에 감점 단어 추가, 또는 `pin` 에 `{ "사이트": "상품번호" }` 고정 |

## 시험용 워크플로우 (Actions → Run workflow 로만)

Pick Trial(등록 없이 검색·고르기·설명만, `trial.json`), Waug Link Test, Trip.com Link Test, Trip.com Inspect, Runner Smoke Test.
와그·트립닷컴 링크 시험은 실행할 때마다 제휴 링크/Ad ID 가 하나씩 생긴다.
