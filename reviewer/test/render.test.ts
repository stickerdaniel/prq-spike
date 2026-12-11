import { expect, test } from "bun:test"
import type { Criteria } from "../src/criteria.ts"
import type { CriterionResult } from "../src/outcome.ts"
import { MARKER, renderFailure, renderReview, score } from "../src/render.ts"
import type { Sha } from "../src/schema.ts"
import criteriaJson from "./fixtures/criteria.json"
import expectedScore from "./fixtures/expected/sample-score.json"
import sample from "./fixtures/sample_report.json"

const criteria = criteriaJson as unknown as Criteria
const results = sample.criteria as ReadonlyArray<CriterionResult>
const expected = await Bun.file(`${import.meta.dir}/fixtures/expected/sample-comment.md`).text()
const expectedFailed = await Bun.file(`${import.meta.dir}/fixtures/expected/sample-comment-failed.md`).text()
const comment = { criteria, results, headSha: "0".repeat(40) as Sha, trustedSha: "1".repeat(40) as Sha, requestedBy: "unknown" }

// AI-written (Claude Opus 5.5 in Claude Code).
test("the score matches the baseline", () => {
  expect(score(criteria, results)).toBe(expectedScore.score)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("the comment matches the baseline layout byte for byte", () => {
  expect(renderReview(comment)).toBe(expected)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a failure keeps the previous review below the note", () => {
  expect(renderFailure(expected, "https://example.invalid/run/1")).toBe(expectedFailed)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a second failure replaces the note instead of stacking it", () => {
  expect(renderFailure(expectedFailed, "https://example.invalid/run/1")).toBe(expectedFailed)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a failure without a previous review has only the note", () => {
  expect(renderFailure(undefined, "https://example.invalid/run/2")).toBe(
    `${MARKER}\n<!-- pr-bot-failed -->\n> ⚠️ **The latest review failed.** See the [run log](https://example.invalid/run/2).\n<!-- /pr-bot-failed -->\n`,
  )
})

const withExplanation = (explanation: string, requested_change = "") =>
  renderReview({ ...comment, results: results.map((r) => (r.id === "problem_impact" ? { ...r, explanation, requested_change } : r)) })

// AI-written (Claude Opus 5.5 in Claude Code).
test("agent text cannot mention people, forge a marker or break the layout", () => {
  const body = withExplanation("ping @octocat\n\n## Fake heading <!-- pr-bot-report --> |x|", "<img src=x onerror=alert(1)>")
  expect(body).not.toContain("@octocat")
  expect(body.split(MARKER)).toHaveLength(2)
  expect(body).not.toContain("<img")
  expect(body).not.toContain("\n## Fake heading")
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("agent text cannot add links, images or character references", () => {
  const body = withExplanation("see [docs](https://evil.example) ![x](https://evil.example/p.png) &#64;octocat")
  expect(body).toContain("\\[docs\\]\\(https://evil.example\\)")
  expect(body).toContain("\\!\\[x\\]")
  expect(body).toContain("&amp;\\#64;octocat")
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("code spans stay readable but cannot carry the marker", () => {
  const body = withExplanation("call `parse_profile()` and `<!-- pr-bot-report -->`")
  expect(body).toContain("call `parse_profile()` and")
  expect(body.split(MARKER)).toHaveLength(2)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("an e-mail address keeps its at sign readable", () => {
  expect(withExplanation("write to a@b.c")).toContain("a@​b.c")
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a very long explanation is cut", () => {
  expect(withExplanation("x".repeat(50_000)).length).toBeLessThan(5_000)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a report missing a point is refused", () => {
  expect(() => renderReview({ ...comment, results: results.slice(1) })).toThrow()
})
