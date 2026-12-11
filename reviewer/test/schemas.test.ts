import { expect, test } from "bun:test"
import { Exit, Schema } from "effect"
import { Criteria } from "../src/criteria.ts"
import { ReviewRequest } from "../src/context.ts"
import { Result } from "../src/outcome.ts"
import { Profile } from "../src/profile.ts"
import { Report } from "../src/report.ts"
import baselineCriteria from "./fixtures/criteria.json"
import sampleReport from "./fixtures/sample_report.json"

const decode = (schema: Schema.ConstraintDecoder<unknown>, input: unknown) =>
  Schema.decodeUnknownExit(schema, { onExcessProperty: "error" })(input)

const sha = (c: string) => c.repeat(40)
const identity = { trusted_sha: sha("1"), base_sha: sha("2"), merge_base: sha("3"), head_sha: sha("4"), description_sha256: "0".repeat(64) }

// AI-written (Claude Opus 5.5 in Claude Code).
test("the baseline criteria file decodes unchanged", () => {
  expect(Exit.isSuccess(decode(Criteria, baselineCriteria))).toBe(true)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a point with an unknown check type is rejected", () => {
  const [part, ...rest] = baselineCriteria.parts
  const broken = { parts: [{ ...part, points: [{ ...part!.points[0], check: "regex" }] }, ...rest] }
  expect(Exit.isFailure(decode(Criteria, broken))).toBe(true)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a part without points is rejected", () => {
  expect(Exit.isFailure(decode(Criteria, { parts: [{ id: "empty", title: "Empty", points: [] }] }))).toBe(true)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("the baseline sample results decode as an agent report", () => {
  expect(Exit.isSuccess(decode(Report, { version: 1, head_sha: sha("4"), criteria: sampleReport.criteria }))).toBe(true)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("an agent report with an extra field is rejected", () => {
  expect(Exit.isFailure(decode(Report, { version: 1, head_sha: sha("4"), criteria: [], verdict: "pass" }))).toBe(true)
})

const request = {
  version: 1,
  repository: "stickerdaniel/linkedin-mcp-server",
  pr: 1415,
  review: identity,
  title: "docs: shorten a row",
  description: "## Summary\n\nShorter row.",
  commits: [{ sha: sha("4"), message: "docs: shorten a row" }],
  linked_issues: [],
  diff: "",
  omitted: [{ path: "vendor/lib", kind: "gitlink" }],
  judge: baselineCriteria.parts,
  scripted: [],
  candidate_path: "/candidate",
  report_path: "/output/report.json",
}

// AI-written (Claude Opus 5.5 in Claude Code).
test("a review request decodes", () => {
  expect(Exit.isSuccess(decode(ReviewRequest, request))).toBe(true)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a review request cannot move the report out of /output", () => {
  expect(Exit.isFailure(decode(ReviewRequest, { ...request, report_path: "/workspace/report.json" }))).toBe(true)
})

const run = { repository: "stickerdaniel/linkedin-mcp-server", pr: 1415, trigger_comment_id: "1", trusted_sha: sha("1"), run_id: "7", run_attempt: 1 }

// AI-written (Claude Opus 5.5 in Claude Code).
test("an early infrastructure result needs no review identity or agent", () => {
  const result = {
    version: 1, run, review: null, requested_by: "stickerdaniel", agent: null, herdr: null, model: "claude-review",
    usage: "unknown", durations_ms: { authorize: 12 }, outcome: { _tag: "infrastructure", reason: "runtime_unavailable", detail: "runsc missing" },
  }
  expect(Exit.isSuccess(decode(Result, result))).toBe(true)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a profile route must be an API path", () => {
  const profile = {
    kind: "claude", versions: ">=2.1 <3", argv: ["claude"], env: {}, home_files: {},
    routes: ["/v1/messages"], limits: { memory_mb: 1024, pids: 128, tmpfs_mb: 256, cpus: 2, nofile: 1024 },
    dialogs: [{ contains: "trust this folder", keys: ["Enter"] }], ready: ["? for shortcuts"], ready_timeout_ms: 30000,
  }
  expect(Exit.isSuccess(decode(Profile, profile))).toBe(true)
  expect(Exit.isFailure(decode(Profile, { ...profile, routes: ["/admin"] }))).toBe(true)
})
