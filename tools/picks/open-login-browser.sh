#!/bin/bash
# 상품 발굴 전용 크롬을 연다. 여기서 와그(구글 로그인)·트립닷컴 제휴 사이트에 직접 로그인하고 창을 닫으면 된다.
# 자동화 도구가 아니라 진짜 크롬을 그대로 여는 거라 구글이 로그인을 막지 않는다.
# 워크플로우가 도는 중에는 열지 말 것 (같은 프로필을 두 크롬이 동시에 못 쓴다).
PROFILE_DIR="${PICKS_PROFILE_DIR:-$HOME/tourstream-chrome-profile}"
mkdir -p "$PROFILE_DIR"
open -na "Google Chrome" --args \
  --user-data-dir="$PROFILE_DIR" \
  --no-first-run \
  "https://partners.waug.com/ko/marketing/dashboard"
echo "전용 크롬을 열었어요. 로그인한 뒤 크롬을 완전히 종료(⌘+Q)해 주세요."
