#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'kill $(jobs -p) 2>/dev/null || true; if [ -n "${PRQ_KEEP:-}" ]; then echo "kept $work"; else rm -rf "$work"; fi' EXIT
: "${HERDR:?set HERDR to the pinned herdr binary}"

case "$(docker info --format '{{.Architecture}}')" in
  x86_64) target=bun-linux-x64 ;;
  aarch64) target=bun-linux-arm64 ;;
  *) echo "unsupported docker architecture" >&2; exit 1 ;;
esac
(cd "$here" && bun build --compile src/cli.ts --outfile "$work/prq" >/dev/null && bun build --compile --target="$target" src/cli.ts --outfile "$work/prq-linux" >/dev/null)
docker build --quiet --tag prq-agent:acceptance "$here/image" >/dev/null

git_() { git -c user.name=t -c user.email=t@t -c commit.gpgsign=false "$@"; }
mkdir "$work/src" && cd "$work/src"
git_ init -q -b main
printf 'Project rules.\n' > AGENTS.md
mkdir .prq && cp "$here/test/fixtures/criteria.json" .prq/criteria.json
cat > .prq/config.toml <<'TOML'
agent = "claude"
model = "claude-opus-5-5"

[upstream]
url = "http://127.0.0.1:1"

[budget]
requests = 40
request_bytes = 4000000
response_bytes = 4000000
in_flight = 4
deadline_seconds = 600
TOML
git_ add -A && git_ commit -qm base
base="$(git rev-parse HEAD)"
git_ switch -qc feature
printf 'def feature():\n    return 1\n' > feature.py
git_ add -A && git_ commit -qm 'feat: Add the feature'
head="$(git rev-parse HEAD)"
git_ switch -q main
trusted="$(git rev-parse HEAD)"
git clone -q --bare "$work/src" "$work/origin.git"
git -C "$work/origin.git" update-ref refs/pull/7/head "$head"
git clone -q "$work/origin.git" "$work/repo"

description="$(cat "$here/test/fixtures/messages/linkedin-mcp-server-pr1415.md")"
judged="$(bun -e '
  const criteria = await Bun.file(process.argv[1]).json()
  const scripted = ["summary_filled", "verification_filled", "prompt_filled"]
  const ids = criteria.parts.flatMap((part) => part.points.map((point) => point.id)).filter((id) => !scripted.includes(id))
  console.log(JSON.stringify({ version: 1, head_sha: process.argv[2], criteria: ids.map((id) => ({ id, status: "pass", explanation: "Mock judgment.", requested_change: "" })) }))
' "$here/test/fixtures/criteria.json" "$head")"

wait_ready() {
  for _ in $(seq 100); do
    port="$(sed -n "s/^$2 //p" "$1" 2>/dev/null || true)"
    [ -n "$port" ] && { echo "$port"; return; }
    sleep 0.1
  done
  echo "$2 never appeared in $1" >&2; exit 1
}

PRQ_MOCK_REPORT="$judged" PRQ_MOCK_LOG="$work/provider.jsonl" bun "$here/acceptance/mock-provider.ts" > "$work/provider.out" &
PRQ_HEAD_SHA="$head" PRQ_BASE_SHA="$base" PRQ_DESCRIPTION="$description" bun "$here/acceptance/fake-github.ts" > "$work/github.out" &
provider="$(wait_ready "$work/provider.out" MOCK_READY)"
github="$(wait_ready "$work/github.out" GITHUB_READY)"
perl -pi -e "s#127\\.0\\.0\\.1:1\"#127.0.0.1:$provider\"#" "$work/repo/.prq/config.toml"
grep -q "127.0.0.1:$provider\"" "$work/repo/.prq/config.toml"

mkdir -p "$work/run/output"
run_flags=(--repo owner/repo --pr 7 --trigger-comment 900 --trusted-sha "$trusted" --run-id 1 --run-attempt 1)
export GITHUB_API_URL="http://127.0.0.1:$github" GITHUB_TOKEN=synthetic-github-token
PRQ_UPSTREAM_TOKEN=synthetic-upstream-token "$work/prq" review "${run_flags[@]}" \
  --out "$work/result.json" --repo-dir "$work/repo" --work-dir "$work/run" \
  --config "$work/repo/.prq/config.toml" --criteria "$work/repo/.prq/criteria.json" \
  --profile "$here/profiles/claude.toml" --image prq-agent:acceptance --herdr "$HERDR" --prq "$work/prq-linux" \
  ${PRQ_UNSAFE_RUNC:+--unsafe-runc}

"$work/prq" publish "${run_flags[@]}" --result "$work/result.json" --criteria "$work/repo/.prq/criteria.json" --run-url https://ci.example/run/1

bun -e '
  const [resultPath, logPath, githubUrl] = process.argv.slice(1)
  const result = await Bun.file(resultPath).json()
  const calls = (await Bun.file(logPath).text().catch(() => "")).split("\n").filter(Boolean).map((line) => JSON.parse(line))
  const comments = await (await fetch(`${githubUrl}/state`)).json()
  const checks = {
    reviewed: result.outcome._tag === "reviewed",
    twelve_points: result.outcome.criteria?.length === 12,
    provider_called: calls.length > 0,
    provider_saw_upstream_token_only: calls.every((call) => call.authorization?.includes("synthetic-upstream-token")),
    one_comment: comments.length === 1 && comments[0].body.startsWith("<!-- pr-bot-report -->"),
  }
  console.log(JSON.stringify({ checks, outcome: result.outcome._tag, reason: result.outcome.reason ?? null, agent: result.agent, herdr: result.herdr, usage: result.usage, durations_ms: result.durations_ms }, null, 2))
  process.exit(Object.values(checks).every(Boolean) ? 0 : 1)
' "$work/result.json" "$work/provider.jsonl" "http://127.0.0.1:$github"
