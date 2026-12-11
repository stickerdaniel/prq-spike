import { expect, test } from "bun:test"
import { cp, mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import { runFrozen } from "../eval/frozen.ts"

const criteria = `${import.meta.dir}/fixtures/criteria.json`
const cases = `${import.meta.dir}/fixtures/frozen`

// AI-written (Claude Opus 5.5 in Claude Code).
test("saved contexts replay to their expected status on all twelve points", async () => {
  const summary = await Effect.runPromise(runFrozen(criteria, cases))
  expect(summary.total).toBe(24)
  expect(summary.agreed).toBe(24)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a wrong expectation and an invalid judge output count as disagreements", async () => {
  const dir = await mkdtemp(join(tmpdir(), "prq-frozen-"))
  await cp(cases, dir, { recursive: true })
  const expected = await Bun.file(join(dir, "pr1415", "expected.json")).json()
  await writeFile(join(dir, "pr1415", "expected.json"), JSON.stringify({ ...expected, verification_filled: "pass" }))
  await writeFile(join(dir, "pr1480", "judge.json"), "{}")
  const summary = await Effect.runPromise(runFrozen(criteria, dir))
  expect(summary.agreed).toBe(11)
  expect(summary.rows.filter((row) => row.case === "pr1480").every((row) => row.got === "invalid")).toBe(true)
})
