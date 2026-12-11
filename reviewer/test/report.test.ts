import { afterAll, expect, test } from "bun:test"
import { link, mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Exit } from "effect"
import type { ReviewRequest } from "../src/context.ts"
import { collect } from "../src/report.ts"
import type { Sha } from "../src/schema.ts"
import baselineCriteria from "./fixtures/criteria.json"
import sampleReport from "./fixtures/sample_report.json"

const head = "4".repeat(40) as Sha
const judged = new Set(["problem_stated", "problem_impact", "summary_what"])
const judge = baselineCriteria.parts
  .map((part) => ({ ...part, points: part.points.filter((point) => judged.has(point.id)) }))
  .filter((part) => part.points.length > 0) as unknown as ReviewRequest["judge"]
const request = { review: { head_sha: head }, judge } as unknown as ReviewRequest
const criteria = sampleReport.criteria.filter((c) => judged.has(c.id))
const good = JSON.stringify({ version: 1, head_sha: head, criteria })

const dir = await mkdtemp(join(tmpdir(), "prq-report-"))
afterAll(() => rm(dir, { recursive: true, force: true }))
let n = 0
const file = async (content: string) => {
  const path = join(dir, `report-${n++}.json`)
  await writeFile(path, content)
  return path
}

const limits = { maxBytes: 64 * 1024, readTimeout: "2 seconds" } as const
const rejected = async (path: string) => {
  const exit = await Effect.runPromiseExit(collect(path, request, limits))
  if (Exit.isSuccess(exit)) return "ok"
  const error = exit.cause.reasons.find((r) => r._tag === "Fail")
  return error && "error" in error ? (error.error as { reason: string }).reason : "defect"
}

// AI-written (Claude Opus 5.5 in Claude Code).
test("a valid report is accepted", async () => {
  expect(await rejected(await file(good))).toBe("ok")
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a missing report", async () => {
  expect(await rejected(join(dir, "absent.json"))).toBe("missing")
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a symlink is not followed", async () => {
  const target = await file(good)
  await symlink(target, join(dir, "link.json"))
  expect(await rejected(join(dir, "link.json"))).toBe("not_regular_file")
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a hard link to another file is refused", async () => {
  const target = await file(good)
  await link(target, join(dir, "hard.json"))
  expect(await rejected(join(dir, "hard.json"))).toBe("not_regular_file")
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a FIFO does not block the read", async () => {
  const fifo = join(dir, "fifo.json")
  Bun.spawnSync(["mkfifo", fifo])
  expect(await rejected(fifo)).toBe("not_regular_file")
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("an oversized report", async () => {
  expect(await rejected(await file(good + " ".repeat(limits.maxBytes)))).toBe("too_large")
})

const invalidCases: Record<string, string> = {
  "prose around the JSON": `Here is my review:\n${good}`,
  "a code fence": "```json\n" + good + "\n```",
  "two concatenated documents": good + good,
  "a duplicate key": good.replace('"version":1', '"version":1,"version":1'),
  "an unknown field": JSON.stringify({ version: 1, head_sha: head, criteria, verdict: "pass" }),
  "a different head": JSON.stringify({ version: 1, head_sha: "5".repeat(40), criteria }),
  "a missing criterion": JSON.stringify({ version: 1, head_sha: head, criteria: criteria.slice(1) }),
  "an extra criterion": JSON.stringify({ version: 1, head_sha: head, criteria: sampleReport.criteria }),
  "a repeated criterion": JSON.stringify({ version: 1, head_sha: head, criteria: [...criteria.slice(1), criteria[1]] }),
}

for (const [name, content] of Object.entries(invalidCases)) {
  // AI-written (Claude Opus 5.5 in Claude Code).
  test(`${name} is invalid`, async () => {
    expect(await rejected(await file(content))).toBe("invalid")
  })
}

// AI-written (Claude Opus 5.5 in Claude Code).
test("a duplicate key inside a criterion is invalid", async () => {
  const raw = good.replace('"status":"pass"', '"status":"pass","status":"fail"')
  expect(raw).not.toBe(good)
  expect(await rejected(await file(raw))).toBe("invalid")
})
