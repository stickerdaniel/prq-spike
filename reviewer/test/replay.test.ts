import { expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Exit } from "effect"
import { handlers } from "../src/checks.ts"
import { dispatch, loadCriteria } from "../src/criteria.ts"
import { Result } from "../src/outcome.ts"
import { type FrozenContext, replay } from "../src/replay.ts"
import { decodeStrict, type Sha } from "../src/schema.ts"

const criteriaPath = `${import.meta.dir}/fixtures/criteria.json`
const criteria = Effect.runSync(loadCriteria(await Bun.file(criteriaPath).text()))
const names = ["1415", "1480", "1521", "1530", "1561"]
const messages = await Promise.all(names.map((n) => Bun.file(`${import.meta.dir}/fixtures/messages/linkedin-mcp-server-pr${n}.md`).text()))
const sha = (digit: string) => digit.repeat(40) as Sha
const SCRIPTED = ["summary_filled", "verification_filled", "prompt_filled"]
const ALL = criteria.parts.flatMap((part) => part.points.map((point) => point.id))

const context = (description: string): FrozenContext => ({
  version: 1,
  repository: "owner/repo",
  pr: 7,
  review: { trusted_sha: sha("1"), base_sha: sha("2"), merge_base: sha("3"), head_sha: sha("4") },
  title: "A change",
  description,
  commits: [],
  linked_issues: [],
  diff: "",
  omitted: [],
})

const judge = (ids: ReadonlyArray<string>, head = sha("4")) =>
  JSON.stringify({ version: 1, head_sha: head, criteria: ids.map((id) => ({ id, status: "pass", explanation: `judged ${id}`, requested_change: "" })) })
const JUDGED = ALL.filter((id) => !SCRIPTED.includes(id))
const run = (description: string, output: string) => Effect.runSync(replay(criteria, handlers, context(description), output))

// AI-written (Claude Opus 5.5 in Claude Code).
test("the real handlers answer three baseline points and the judge gets the other nine, for every baseline message", () => {
  expect(ALL).toHaveLength(12)
  for (const message of messages) {
    const { scripted, judged } = dispatch(criteria, handlers, message)
    expect(scripted.map((result) => result.id)).toEqual(SCRIPTED)
    expect(judged.flatMap((part) => part.points.map((point) => point.id))).toEqual(JUDGED)
  }
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a valid judge output merges with the script results in criteria order", () => {
  const result = run(messages[0]!, judge(JUDGED))
  expect(result.outcome._tag).toBe("reviewed")
  if (result.outcome._tag !== "reviewed") return
  expect(result.outcome.criteria.map((criterion) => criterion.id)).toEqual(ALL)
  for (const criterion of result.outcome.criteria) {
    expect(criterion.explanation.startsWith("judged ")).toBe(!SCRIPTED.includes(criterion.id))
  }
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a judge output for another head, with a missing point or answering a scripted point is invalid", () => {
  for (const output of [judge(JUDGED, sha("5")), judge(JUDGED.slice(1)), judge([...JUDGED, "summary_filled"]), "{"]) {
    const result = run(messages[0]!, output)
    expect(result.outcome).toMatchObject({ _tag: "infrastructure", reason: "report_invalid" })
  }
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("prq replay writes a result file that decodes strictly", async () => {
  const dir = await mkdtemp(join(tmpdir(), "prq-replay-"))
  await Bun.write(join(dir, "context.json"), JSON.stringify(context(messages[1]!)))
  await Bun.write(join(dir, "judge.json"), judge(JUDGED))
  const child = Bun.spawn(
    ["bun", "src/cli.ts", "replay", "--context", join(dir, "context.json"), "--judge-output", join(dir, "judge.json"), "--criteria", criteriaPath, "--out", join(dir, "result.json")],
    { cwd: `${import.meta.dir}/..`, stdout: "pipe", stderr: "pipe" },
  )
  expect(await child.exited).toBe(0)
  const decoded = Effect.runSyncExit(decodeStrict(Result, "result.json")(await Bun.file(join(dir, "result.json")).json()))
  expect(Exit.isSuccess(decoded)).toBe(true)
  if (Exit.isSuccess(decoded)) expect(decoded.value.outcome._tag).toBe("reviewed")
})
