# 발굴 요청

파일 하나 = 상품 하나. main 에 올리면 맥북(Pick Products)이 발굴하고 운영에 임시저장으로 등록한다.
이미 `docs/picks/<같은 이름>.json` 이 있으면 다시 발굴하지 않는다.

| 칸 | 뜻 |
|---|---|
| keyword | 판매처 검색어 |
| name | 우리 사이트에 올릴 상품명 |
| description | (선택) 예비 설명. 보통은 비워 둔다: 맥북이 판매처 상세 페이지를 읽고 Claude Code 로 새로 쓴다. 상세 페이지를 2곳 미만 읽었거나 쓰기에 실패하면 이 값을 쓴다 |
| tags | (선택) 예비 태그. description 과 같은 규칙 |
| destination | "지역, 국가" |
| category | 카테고리 (예: 티켓/입장권) |
| must / prefer / avoid | 같은 상품 고르기 규칙 (꼭 있어야 할 말 / 가점 / 감점) |
| pin | 사이트별로 늘 쓸 상품 번호 (선택) |
| sites | 검색할 판매처 |
