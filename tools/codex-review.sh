#!/usr/bin/env bash
# Codex 2차 검증. Windows에서는 Codex 샌드박스가 비대화형으로 git을 실행하지 못하므로
# diff를 직접 뽑아 stdin으로 넘긴다. 리뷰 기준은 AGENTS.md.
#   bash tools/codex-review.sh           커밋 전 변경분 (스테이징 여부 무관, 새 파일 포함)
#   bash tools/codex-review.sh <커밋>    그 커밋 이후 전체 + 커밋 전 변경분
# promo/(홍보 그림, git에 넣지 않음)는 리뷰에서 뺀다.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

EMPTY_TREE=$(git hash-object -t tree --stdin </dev/null) # 저장소 해시 형식(SHA-1/256)에 맞춤
TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT
PATHS=(-- . ":(exclude)promo")   # 두 diff와 git add에 같은 범위 — promo/는 늘 뺌

# 실제 인덱스는 건드리지 않고, 임시 인덱스에 작업 트리 전체(.gitignore 제외)를 올려 비교한다.
if [ $# -ge 1 ]; then
  BASE="$1"
  SCOPE="$1 이후 변경분"
elif git rev-parse -q --verify HEAD >/dev/null; then
  BASE=HEAD
  SCOPE="커밋 전 변경분"
else
  BASE=$EMPTY_TREE
  SCOPE="첫 커밋 전 전체 파일"
fi

# 실제로 커밋될 내용(호출자 인덱스 기준). 임시 인덱스로 바꾸기 전에 읽는다.
STAGED=$(git diff --cached "$BASE" "${PATHS[@]}")

REAL_INDEX=$(git rev-parse --git-path index) # GIT_INDEX_FILE을 바꾸기 전에 구해야 원본 경로가 나온다
export GIT_INDEX_FILE="$TMP_DIR/index"
if [ -f "$REAL_INDEX" ]; then cp "$REAL_INDEX" "$GIT_INDEX_FILE"; fi
git add -A "${PATHS[@]}"
DIFF=$(git diff --cached "$BASE" "${PATHS[@]}")
unset GIT_INDEX_FILE

# 스테이징분이 작업 트리와 다르면 따로 붙인다.
if [ -n "$STAGED" ] && [ "$STAGED" != "$DIFF" ]; then
  DIFF=$(printf '%s\n\n===== 아래는 실제 커밋에 들어갈 스테이징분 (작업 트리와 다름) =====\n%s' "$DIFF" "$STAGED")
fi

if [ -z "$DIFF" ]; then
  echo "리뷰할 변경분이 없습니다."
  exit 0
fi

OUT="$TMP_DIR/review.txt"
set +e
{
  printf '아래 프로젝트 지침(AGENTS.md, CLAUDE.md)을 기준으로, 이 저장소의 %s 전체(git diff)를 리뷰해줘. 명령을 실행하지 말고 아래 내용만 보고 판단해.\n\n' "$SCOPE"
  for f in AGENTS.md CLAUDE.md; do
    if [ -f "$f" ]; then printf '===== %s =====\n%s\n\n' "$f" "$(cat "$f")"; fi
  done
  printf '===== git diff =====\n%s\n' "$DIFF"
} | codex review - >"$OUT" 2>&1
STATUS=$?
set -e

if [ $STATUS -ne 0 ] || ! grep -q '^codex$' "$OUT"; then
  echo "Codex 리뷰 실행 실패 (exit $STATUS). 전체 출력:" >&2
  cat "$OUT" >&2
  exit 1
fi

sed -n '/^codex$/,$p' "$OUT"
