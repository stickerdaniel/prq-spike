import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Layer } from "effect"
import { ReviewRequest } from "../src/context.ts"
import { loadCriteria } from "../src/criteria.ts"
import { type CommentWithPermission, Forge, type PullRequest } from "../src/forge/Forge.ts"
import { type Judge, type Judged, review } from "../src/review.ts"
import { decodeStrict, type Sha } from "../src/schema.ts"

const root = await mkdtemp(join(tmpdir(), "prq-review-"))
afterAll(() => rm(root, { recursive: true, force: true }))
const sh = (cmd: string, cwd = root) => {
  const result = Bun.spawnSync(["sh", "-c", cmd], { cwd, env: { PATH: process.env.PATH ?? "", HOME: root, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } })
  if (result.exitCode !== 0) throw new Error(`${cmd}: ${result.stderr}`)
  return result.stdout.toString().trim()
}

const criteria = Effect.runSync(loadCriteria(await Bun.file(`${import.meta.dir}/fixtures/criteria.json`).text()))
const description = await Bun.file(`${import.meta.dir}/fixtures/messages/linkedin-mcp-server-pr1415.md`).text()
const JUDGED = criteria.parts.flatMap((part) => part.points.map((point) => point.id)).filter((id) => !["summary_filled", "verification_filled", "prompt_filled"].includes(id))
let trusted = "" as Sha
let base = "" as Sha
let head = "" as Sha
let n = 0

beforeAll(() => {
  const work = join(root, "work")
  sh(`mkdir -p ${work} && cd ${work} && git init -q -b main && printf 'rules\\n' > AGENTS.md && git add -A && git commit -qm base`)
  base = sh("git rev-parse HEAD", work) as Sha
  sh("git switch -qc feature && printf 'new\\n' > feature.py && git add -A && git commit -qm 'feat: Add the feature' -m 'Body line.'", work)
  head = sh("git rev-parse HEAD", work) as Sha
  sh("git switch -q main && printf 'more rules\\n' >> AGENTS.md && git commit -qam 'docs: More rules'", work)
  trusted = sh("git rev-parse HEAD", work) as Sha
  sh(`git clone -q --bare ${work} origin.git && git -C origin.git update-ref refs/pull/7/head ${head}`)
})

const freshClone = () => {
  const dir = join(root, `clone-${++n}`)
  sh(`git clone -q origin.git ${dir}`)
  return dir
}

const forge = (patch: { trigger?: Partial<CommentWithPermission>; pr?: Partial<PullRequest> } = {}) =>
  Layer.succeed(Forge, {
    pullRequest: () => Effect.succeed({ number: 7, title: "Add the feature", body: description, author: "bob", headSha: head, baseSha: base, baseRef: "main", ...patch.pr }),
    comment: () => Effect.succeed({ id: "900", body: "/review", author: "alice", authorIsBot: false, issueNumber: 7, permission: "admin", ...patch.trigger }),
    comments: () => Effect.succeed([]),
    createComment: () => Effect.die("no writes in review"),
    updateComment: () => Effect.die("no writes in review"),
    headRef: (pr) => `refs/pull/${pr}/head`,
  })

const judged = (failure?: Judged["failure"]): Judged => ({ failure, agent: { kind: "fake", version: "1" }, herdr: null, model: "m", usage: { input_tokens: 5, output_tokens: 2 } })

const writing = (report: (request: ReviewRequest) => string | undefined, calls: ReviewRequest[] = [], failure?: Judged["failure"]): Judge => (request, paths) =>
  Effect.promise(async () => {
    calls.push(request)
    const text = report(request)
    if (text !== undefined) await Bun.write(join(paths.output, "report.json"), text)
    return judged(failure)
  })

const valid = (request: ReviewRequest) =>
  JSON.stringify({ version: 1, head_sha: request.review.head_sha, criteria: JUDGED.map((id) => ({ id, status: "pass", explanation: "ok", requested_change: "" })) })

const go = (judge: Judge, patch?: Parameters<typeof forge>[0]) => {
  const workDir = join(root, `run-${++n}`)
  const run = { repository: "owner/repo", pr: 7, trigger_comment_id: "900", trusted_sha: trusted, run_id: "1", run_attempt: 1 }
  return Effect.runPromise(
    review({
      repo: { owner: "owner", name: "repo" }, run, repoDir: freshClone(), workDir, criteria, model: "m",
      bounds: { maxFiles: 100, maxBytes: 1_000_000, diffBytes: 100_000 }, reportLimits: { maxBytes: 100_000, readTimeout: "1 second" }, judge,
    }).pipe(Effect.provide(forge(patch))),
  ).then((result) => ({ result, workDir }))
}

// AI-written (Claude Opus 5.5 in Claude Code).
test("an authorized review judges the head against the trusted rules and merges all twelve points", async () => {
  const calls: ReviewRequest[] = []
  const { result, workDir } = await go(writing(valid, calls))
  expect(result.outcome._tag).toBe("reviewed")
  if (result.outcome._tag === "reviewed") expect(result.outcome.criteria).toHaveLength(12)
  expect(result.review).toMatchObject({ trusted_sha: trusted, base_sha: base, merge_base: base, head_sha: head })
  expect(result.usage).toEqual({ input_tokens: 5, output_tokens: 2 })
  expect(await readFile(join(workDir, "candidate", "feature.py"), "utf8")).toBe("new\n")
  expect(await readFile(join(workDir, "workspace", "AGENTS.md"), "utf8")).toBe("rules\nmore rules\n")
  const request = await Effect.runPromise(decodeStrict(ReviewRequest, "request")(await Bun.file(join(workDir, "output", "request.json")).json()))
  expect(request.description).toBe(description)
  expect(request.commits).toEqual([{ sha: head, message: "feat: Add the feature\n\nBody line." }])
  expect(request.diff).toContain("+new")
  expect(calls).toHaveLength(1)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("an unauthorized trigger ends before any snapshot or judge", async () => {
  const calls: ReviewRequest[] = []
  const { result } = await go(writing(valid, calls), { trigger: { permission: "read" } })
  expect(result.outcome).toMatchObject({ _tag: "infrastructure", reason: "unauthorized" })
  expect(result.review).toBeNull()
  expect(calls).toHaveLength(0)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a head that moved after the pull request was read ends as stale_head without a judge", async () => {
  const calls: ReviewRequest[] = []
  const { result } = await go(writing(valid, calls), { pr: { headSha: base } })
  expect(result.outcome).toMatchObject({ _tag: "infrastructure", reason: "stale_head" })
  expect(calls).toHaveLength(0)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a judge failure, a missing report and an invalid report each end as infrastructure with the review identity", async () => {
  const failing: Judge = () => Effect.succeed(judged({ reason: "timeout", detail: "slow" }))
  const cases: Array<[Judge, string]> = [
    [failing, "timeout"],
    [writing(() => undefined), "report_missing"],
    [writing(() => "{}"), "report_invalid"],
  ]
  for (const [judge, reason] of cases) {
    const { result } = await go(judge)
    expect(result.outcome).toMatchObject({ _tag: "infrastructure", reason })
    expect(result.review?.head_sha).toBe(head)
  }
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a prompt Herdr calls stalled still counts when the agent wrote a valid report", async () => {
  const stalled = { reason: "agent_prompt_stalled" as const, detail: "no work observed" }
  expect((await go(writing(valid, [], stalled))).result.outcome._tag).toBe("reviewed")
  expect((await go(writing(() => undefined, [], stalled))).result.outcome).toMatchObject({ _tag: "infrastructure", reason: "agent_prompt_stalled" })
  expect((await go(writing(valid, [], { reason: "timeout", detail: "slow" }))).result.outcome).toMatchObject({ _tag: "infrastructure", reason: "timeout" })
})
