import { expect, test } from "bun:test"
import { Exit, Schema } from "effect"
import { Outcome, ReviewIdentity } from "../src/outcome.ts"

const decode = (schema: Schema.ConstraintDecoder<unknown>, input: unknown) =>
  Schema.decodeUnknownExit(schema, { onExcessProperty: "error" })(input)

const sha = "a".repeat(40)

// AI-written (Claude Opus 5.5 in Claude Code).
test("an infrastructure outcome carries no criteria", () => {
  expect(Exit.isFailure(decode(Outcome, { _tag: "infrastructure", reason: "timeout", detail: "", criteria: [] }))).toBe(true)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("an unknown infrastructure reason is rejected", () => {
  expect(Exit.isFailure(decode(Outcome, { _tag: "infrastructure", reason: "flaky", detail: "" }))).toBe(true)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a reviewed outcome rejects an unknown status", () => {
  const criteria = [{ id: "summary_what", status: "maybe", explanation: "", requested_change: "" }]
  expect(Exit.isFailure(decode(Outcome, { _tag: "reviewed", criteria }))).toBe(true)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a review identity rejects an abbreviated sha", () => {
  const identity = { trusted_sha: sha, base_sha: sha, merge_base: sha, head_sha: "abc1234", description_sha256: "0".repeat(64) }
  expect(Exit.isFailure(decode(ReviewIdentity, identity))).toBe(true)
  expect(Exit.isSuccess(decode(ReviewIdentity, { ...identity, head_sha: sha }))).toBe(true)
})
