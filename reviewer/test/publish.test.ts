import { expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { descriptionDigest } from "../src/context.ts"
import type { Criteria } from "../src/criteria.ts"
import { type Comment, type CommentWithPermission, Forge, type Permission, type PullRequest } from "../src/forge/Forge.ts"
import type { Result } from "../src/outcome.ts"
import { publish } from "../src/publish.ts"
import { FAILED_START, MARKER } from "../src/render.ts"
import type { Sha } from "../src/schema.ts"
import criteriaJson from "./fixtures/criteria.json"
import sample from "./fixtures/sample_report.json"

const criteria = criteriaJson as unknown as Criteria
const sha = (digit: string) => digit.repeat(40) as Sha
const repo = { owner: "owner", name: "repo" }
const BOT = "github-actions[bot]"
const description = "## Summary\n- fixes the thing\n"
const run = { repository: "owner/repo", pr: 7, trigger_comment_id: "900", trusted_sha: sha("1"), run_id: "55", run_attempt: 1 }

const result = (patch: Partial<Result> = {}): Result => ({
  version: 1,
  run,
  review: { trusted_sha: sha("1"), base_sha: sha("2"), merge_base: sha("3"), head_sha: sha("4"), description_sha256: descriptionDigest(description) },
  outcome: { _tag: "reviewed", criteria: sample.criteria as Extract<Result["outcome"], { _tag: "reviewed" }>["criteria"] },
  requested_by: "carol",
  agent: { kind: "claude", version: "2.1.341" },
  herdr: null,
  model: "claude-opus-5-5",
  usage: "unknown",
  durations_ms: {},
  ...patch,
})

type World = { pr: PullRequest; trigger: CommentWithPermission; comments: Comment[]; writes: string[] }

const world = (patch: { trigger?: Partial<CommentWithPermission>; pr?: Partial<PullRequest>; comments?: Comment[] } = {}): World => ({
  pr: { number: 7, title: "t", body: description, author: "bob", headSha: sha("4"), baseSha: sha("2"), baseRef: "main", ...patch.pr },
  trigger: { id: "900", body: "/review", author: "alice", authorIsBot: false, issueNumber: 7, permission: "write" as Permission, ...patch.trigger },
  comments: patch.comments ?? [],
  writes: [],
})

const forge = (w: World) =>
  Layer.succeed(Forge, {
    pullRequest: () => Effect.succeed(w.pr),
    comment: () => Effect.succeed(w.trigger),
    comments: () => Effect.succeed(w.comments),
    createComment: (_repo, pr, body) =>
      Effect.sync(() => {
        const comment = { id: String(1000 + w.comments.length), body, author: BOT, authorIsBot: true, issueNumber: pr }
        w.comments.push(comment)
        w.writes.push(`create ${comment.id}`)
        return comment
      }),
    updateComment: (_repo, id, body) =>
      Effect.sync(() => {
        const index = w.comments.findIndex((comment) => comment.id === id)
        w.comments[index] = { ...w.comments[index]!, body }
        w.writes.push(`update ${id}`)
        return w.comments[index]!
      }),
    headRef: (pr) => `refs/pull/${pr}/head`,
  })

const go = (w: World, ...args: [json?: string | undefined]) => {
  const json = args.length === 0 ? JSON.stringify(result()) : args[0]
  return Effect.runPromise(publish({ repo, run, result: json, criteria, runUrl: "https://ci.example/run/55", botLogin: BOT }).pipe(Effect.provide(forge(w))))
}

const botComment = (body: string): Comment => ({ id: "500", body, author: BOT, authorIsBot: true, issueNumber: 7 })

// AI-written (Claude Opus 5.5 in Claude Code).
test("a user without write permission or a near-match command publishes nothing", async () => {
  for (const trigger of [{ permission: "read" as const }, { body: "/review please" }, { body: "/reviewer" }, { issueNumber: 8 }, { authorIsBot: true }]) {
    const w = world({ trigger })
    expect(await go(w)).toEqual({ action: "skipped", reason: "unauthorized" })
    expect(w.writes).toEqual([])
  }
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("an authorized review creates one comment and a second run updates it", async () => {
  const w = world()
  expect(await go(w)).toMatchObject({ action: "created", kind: "review" })
  expect(await go(w)).toMatchObject({ action: "updated", kind: "review" })
  expect(w.comments).toHaveLength(1)
  expect(w.comments[0]!.body).toStartWith(MARKER)
  expect(w.comments[0]!.body).toContain("requested by `alice`")
  expect(w.comments[0]!.body).toContain("Reviewed commit `4444444`")
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a marker comment by another user is never edited", async () => {
  const forged = { id: "400", body: `${MARKER}\nfake review`, author: "mallory", authorIsBot: false, issueNumber: 7 }
  const w = world({ comments: [forged] })
  expect(await go(w)).toMatchObject({ action: "created", kind: "review" })
  expect(w.comments[0]).toEqual(forged)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a change of head, base or description between review and publish discards the result", async () => {
  const cases = [
    [{ headSha: sha("5") }, "head_changed"],
    [{ baseSha: sha("6") }, "base_changed"],
    [{ body: `${description}edited` }, "description_changed"],
  ] as const
  for (const [pr, reason] of cases) {
    const w = world({ pr })
    expect(await go(w)).toEqual({ action: "discarded", reason })
    expect(w.writes).toEqual([])
  }
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a missing, broken or foreign result leaves a failure note above the last review", async () => {
  const previous = `${MARKER}\n## 🤖 PR review: 67/100\n`
  const cases: Array<[string | undefined, string]> = [
    [undefined, "result missing"],
    ["{", "result is not JSON"],
    [JSON.stringify({ ...result(), extra: true }), "result invalid"],
    [JSON.stringify(result({ run: { ...run, run_attempt: 2 } })), "result belongs to another run"],
    [JSON.stringify(result({ run: { ...run, run_id: "54" } })), "result belongs to another run"],
    [JSON.stringify(result({ outcome: { _tag: "infrastructure", reason: "timeout", detail: "" } })), "timeout"],
    [JSON.stringify(result({ outcome: { _tag: "reviewed", criteria: sample.criteria.slice(1) as never } })), "result does not answer the criteria"],
  ]
  for (const [json, reason] of cases) {
    const w = world({ comments: [botComment(previous)] })
    const published = await go(w, json)
    expect(published).toMatchObject({ action: "updated", kind: "failure" })
    expect("reason" in published && published.reason).toStartWith(reason)
    expect(w.comments[0]!.body).toContain(FAILED_START)
    expect(w.comments[0]!.body).toContain("## 🤖 PR review: 67/100")
  }
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a failure without an earlier review creates the note alone", async () => {
  const w = world()
  expect(await go(w, undefined)).toMatchObject({ action: "created", kind: "failure" })
  expect(w.comments[0]!.body).toContain("https://ci.example/run/55")
})
