#!/bin/bash
# 상품 발굴 전용 크롬을 연다. 켜 둔 채로 두면 워크플로우가 이 크롬에 접속해서 쓴다 (끌 필요 없음).
# 와그(구글 로그인)·트립닷컴(메일 인증번호) 제휴 사이트 로그인은 이 창에서 직접 한다.
# 자동화 도구가 아니라 진짜 크롬이라 구글이 로그인을 막지 않는다.
# 접속 통로(9222)는 맥북 안에서만 열린다.
PROFILE_DIR="${PICKS_PROFILE_DIR:-$HOME/tourstream-chrome-profile}"
mkdir -p "$PROFILE_DIR"
open -na "Google Chrome" --args \
  --user-data-dir="$PROFILE_DIR" \
  --remote-debugging-port=9222 \
  --remote-debugging-address=127.0.0.1 \
  --no-first-run \
  "https://partners.waug.com/ko/marketing/dashboard" \
  "https://kr.trip.com/partners/dashboard"
echo "전용 크롬을 열었어요. 로그인해 두고 창은 켜 둔 채로 두세요."
