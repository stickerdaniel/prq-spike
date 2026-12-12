# Hosted acceptance of stage 1d

Runs: 2026-12-12 on GitHub-hosted `ubuntu-24.04`, repository `stickerdaniel/prq-spike` (public).
Product source: `PRQ_SOURCE_SHA` `1bb295a8f96d2ea1216100c5baff1a9ce1e5254e`, `reviewer/` tree `9368e6332f8241b62e74ace3f294063c88523500`, synced from source commit `4b431b12e40cc83c95e172f916b00f3fdca17495`.
Trusted revision (`GITHUB_SHA`) of the runs: `768f8e5`, `5f8a987` and `3b37402`; the column "Rev" names it per run.
Provider: `acceptance/hosted-mock.ts` on `127.0.0.1:18080`. `.prq/config.toml` on `main` points `upstream.url` there.
Secret: environment `prq` (deployment branch `main`), `PRQ_UPSTREAM_TOKEN` = `prq-synthetic-<32 hex>`. No real credential exists in this repository.

## Result

Every review stops before the sandbox. `checkoutTrusted` (`reviewer/src/snapshot.ts:155`) fetches `file://${repo}`, and the template passes `--repo-dir trusted` (`reviewer/templates/github/review.yml:94`). Git parses `file://trusted` as a host without a path:

```
git fetch: fatal: no path specified; see 'git help pull' for valid url syntax
```

`mock-run.sh` passes an absolute `--repo-dir`, so the earlier mock run passed. A local repro gives exit 128 for `git fetch file://trusted <sha>` and exit 0 for `file://$PWD/trusted`. The fix is a reviewer change (an absolute path in the template, or `resolve()` in `checkoutTrusted`). Per the acceptance rules this run stops on every case that needs a sandbox and leaves `reviewer/` unchanged.

| # | Case | Run(s) | Rev | Observed | Expected | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | First review | [48930496573](https://github.com/stickerdaniel/prq-spike/actions/runs/48930496573), PR [#2](https://github.com/stickerdaniel/prq-spike/pull/2) | 768f8e5 | `infrastructure: runtime_unavailable`, detail `git fetch: fatal: no path specified`. Publish created a failure note, no review comment. | One bot comment with score, head SHA and rules commit | fail |
| 2 | Second review after a push | none | | Blocked by case 1: no review comment exists to update. | Same comment updated, no second comment | blocked (fail of 1) |
| 3 | Near-match command | [48930995084](https://github.com/stickerdaniel/prq-spike/actions/runs/48930995084) `/reviewer`, [48931008464](https://github.com/stickerdaniel/prq-spike/actions/runs/48931008464) `/review please`, PR [#6](https://github.com/stickerdaniel/prq-spike/pull/6) | 5f8a987 | Both: `infrastructure: unauthorized`, publish `{"action":"skipped","reason":"unauthorized"}`, zero bot comments on #6 after both runs. Both jobs started, because the job condition is `startsWith(body, '/review')`. | Neither job writes a comment | pass |
| 3f | Planted fault: exact `/review` posted as a near-match control | [48931404062](https://github.com/stickerdaniel/prq-spike/actions/runs/48931404062), PR #6 | 3b37402 | Publish `{"action":"created","kind":"failure",...}`, bot comment 7644507551 appeared on #6. The near-match check "no bot comment on #6" fails. | The check catches the fault | caught |
| 4 | Unauthorized user (read permission) | | | Needs a second GitHub account. | No comment, `result.json` says `unauthorized` | pending second account |
| 5 | Fork PR | | | Needs a fork owned by a second account. | Head from `refs/pull/<n>/head`, SHA verified, review posted | pending second account |
| 6 | Failed review (mock 500) | none | | Blocked by case 1: the review fails at the snapshot, the mock never receives a request, and no earlier review exists for the note to sit above. | Failure note above the last review | blocked (fail of 1) |
| 7 | Missing artifact | [48931390082](https://github.com/stickerdaniel/prq-spike/actions/runs/48931390082) `mock: abort`, PR #2 | 3b37402 | Review job failed in the mock step, `Review` and `Upload` skipped. Publish: `Download the result` skipped, `{"action":"updated","kind":"failure","reason":"result missing"}`. | Failure note without a download | pass |
| 8 | Rerun of publish only | [48931358486](https://github.com/stickerdaniel/prq-spike/actions/runs/48931358486) attempt 2, PR [#3](https://github.com/stickerdaniel/prq-spike/pull/3) | 3b37402 | Publish attempt 2 downloaded `prq-result-1`, artifact ID 16598012623, the ID attempt 1 uploaded. `ARTIFACT: prq-result-1`, publish accepted the run identity, `{"action":"updated","kind":"failure","reason":"runtime_unavailable"}`. | Publish reuses the artifact of the earlier review attempt | pass (handoff only; the result is the case-1 failure) |
| 9 | Rerun of review | 48931358486 attempt 3, PR #3 | 3b37402 | Review attempt 3 uploaded `prq-result-3` (ID 16598815302). Publish downloaded `prq-result-3` only. Artifact `run` = `{"run_id":"48931358486","run_attempt":3,...}`. | Publish reads the artifact of the new attempt only | pass (handoff only) |
| 10 | Failed rerun after success | [48931613078](https://github.com/stickerdaniel/prq-spike/actions/runs/48931613078) `mock: ok-then-abort`, PR #2 | 3b37402 | Attempt 1: review job success, `prq-result-1`, publish read it. Attempt 2: mock step failed, upload skipped, publish `ARTIFACT:` empty, download skipped, `{"action":"updated","kind":"failure","reason":"result missing"}`. A fallback would have logged `runtime_unavailable`. | Failure note, no fallback to the first artifact | pass ("success" is a successful review job with an infrastructure result) |
| 11 | Concurrency | [48931345357](https://github.com/stickerdaniel/prq-spike/actions/runs/48931345357) `mock: hold-240`, [48931429962](https://github.com/stickerdaniel/prq-spike/actions/runs/48931429962) `/review`, [48931443343](https://github.com/stickerdaniel/prq-spike/actions/runs/48931443343) `/review`, [48931453937](https://github.com/stickerdaniel/prq-spike/actions/runs/48931453937) plain comment, PR [#4](https://github.com/stickerdaniel/prq-spike/pull/4) | 3b37402 | All three later runs sat `pending` while the barrier held. Windows: 04:33:09–04:38:14, 04:38:19–04:39:35, 04:39:39–04:40:42, plain-comment run skipped at 04:40:42. Both pending `/review` runs completed, none was cancelled. One bot comment, last updated by 48931443343. | Runs never overlap, no pending review is dropped | pass (barrier held in the mock step, before the review starts) |
| 12 | Head change between review and publish | none | | Blocked by case 1: publish checks the head only for a `reviewed` result. | Publish discards the result, writes nothing | blocked (fail of 1) |
| 13 | Scopes | [48931373074](https://github.com/stickerdaniel/prq-spike/actions/runs/48931373074) `mock: scopes`, PR [#5](https://github.com/stickerdaniel/prq-spike/pull/5) | 3b37402 | Review token: `read_pull=200 read_permission=200 create_comment=403 create_ref=403`. Under it, prq read the comment, the collaborator permission and the PR, and fetched `refs/pull/5/head`. Publish job: `secret_length=0 create_ref=403`. Publish read the comment and permission, listed comments and created the note. | Review job cannot write, publish job has no secret | pass (publish's PR read on the reviewed path not reached) |
| 14 | Output limit | none | | Blocked by case 1: no sandbox starts. Mock mode `fill` is ready. | `report_invalid` or `report_missing`, runner unaffected | blocked (fail of 1) |
| 15 | Memory and pids | none | | Blocked by case 1. Mock modes `oom` and `pids` are ready. | `out_of_memory` or driver failure, container removed | blocked (fail of 1) |
| 16 | Credential and network | none | | Blocked by case 1. Mock mode `probe` is ready. | Secret absent in the sandbox, no route out | blocked (fail of 1) |

Every run's review job printed `prq containers left: 0`.

## Steps the spike workflow adds to the template

`.github/workflows/review.yml` is `reviewer/templates/github/review.yml` with `PRQ_SOURCE_REPOSITORY: stickerdaniel/prq-spike`, `PRQ_SOURCE_SHA: 1bb295a8f96d2ea1216100c5baff1a9ce1e5254e` and these steps:

1. Review job, before `Review`: **Spike only: start the mock provider.** Reads `mock: <mode>` from the second line of the trigger comment, only when `author_association` is `OWNER`. It starts `acceptance/hosted-mock.ts` from the trusted checkout on port 18080. Modes: `ok` (default), `drop-point`, `fail500`, `fill`, `oom`, `pids`, `probe`, `scopes` (mock `ok`), `hold-N` (sleeps N ≤ 600 s in this step), `abort` (exits 1), `ok-then-abort` (exits 1 on run attempt 2 and later).
2. Review job, before `Review`: **Spike only: probe the review token.** Runs in mode `scopes` only and checks the HTTP status of two reads and two writes.
3. Review job, last, `if: always()`: **Spike only: show the mock log.** Prints the mock log, the outcome from `result.json`, the count of `prq.review` containers, `df` and `free`.
4. Publish job, before `Publish`: **Spike only: probe the publish job.** Runs on an owner comment with `mock: scopes` only, checks that `secrets.PRQ_UPSTREAM_TOKEN` is empty and that a ref write gets 403.

## Further observations

- The template downloads CLIProxyAPI and sets `PRQ_CLIPROXY`, and `prq review` uses it only with a `[sidecar]` table. `startSidecar` receives no `baseUrl` from `cli.ts`, so the sidecar always calls the real provider. A mock cannot back the sidecar path, and this acceptance does not cover it.
- `/reviewer` and `/review please` start both jobs with the full build (about 1 minute of runner time each), because the job condition is `startsWith(body, '/review')`. Only prq's `authorize` rejects them.
- The throwaway workflow `probe-fetch.yml` (run [48930774012](https://github.com/stickerdaniel/prq-spike/actions/runs/48930774012)) traced the failing git call and was deleted afterwards.
