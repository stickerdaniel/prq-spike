#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
  echo "usage: sync-spike.sh <spike checkout> [source commit, default HEAD]" >&2
  exit 2
fi
spike="$(cd "$1" && pwd)"
source_root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
commit="$(git -C "$source_root" rev-parse --verify "${2:-HEAD}^{commit}")"
tree="$(git -C "$source_root" rev-parse "$commit:reviewer")"

if [ -n "$(git -C "$spike" status --porcelain)" ]; then
  echo "$spike has uncommitted changes" >&2
  exit 1
fi

rm -rf "$spike/reviewer"
mkdir "$spike/reviewer"
git -C "$source_root" archive --format=tar "$commit:reviewer" | tar -x -C "$spike/reviewer"
printf '{"commit":"%s","tree":"%s"}\n' "$commit" "$tree" > "$spike/reviewer-source.json"

git -C "$spike" add -A reviewer reviewer-source.json
copied="$(git -C "$spike" write-tree --prefix=reviewer/)"
if [ "$copied" != "$tree" ]; then
  echo "the copy has tree $copied, the source has $tree" >&2
  exit 1
fi
echo "synced reviewer/ at $commit (tree $tree)"
