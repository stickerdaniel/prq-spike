import { expect, test } from "bun:test"
import { Effect, Exit } from "effect"
import { type Criteria, dispatch, type Handlers, loadCriteria } from "../src/criteria.ts"

const baseline = await Bun.file(`${import.meta.dir}/fixtures/criteria.json`).text()
const load = (json: string) => Effect.runSyncExit(loadCriteria(json))
const loaded = (json: string) => Effect.runSync(loadCriteria(json))

const point = (id: string) => ({ id, label: id, check: "llm" as const, question: `${id}?` })
const criteria: Criteria = {
  parts: [
    { id: "a", title: "A", points: [point("a_one"), point("a_two")] },
    { id: "b", title: "B", points: [point("b_one")] },
    { id: "c", title: "C", points: [point("constructor")] },
  ],
}
const stub: Handlers = {
  a_two: (description) => ({ status: "pass", explanation: `saw ${description}`, requested_change: "" }),
  b_one: () => ({ status: "fail", explanation: "no", requested_change: "fix it" }),
}

// AI-written (Claude Opus 5.5 in Claude Code).
test("the baseline criteria load with all twelve points", () => {
  expect(loaded(baseline).parts.flatMap((part) => part.points)).toHaveLength(12)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("criteria with an unknown key, a repeated id or broken JSON are refused", () => {
  const parsed = JSON.parse(baseline)
  const extra = { ...parsed, model: "x" }
  const repeated = { parts: [...parsed.parts, { ...parsed.parts[0], id: "again" }] }
  for (const json of [JSON.stringify(extra), JSON.stringify(repeated), "{"]) {
    expect(Exit.isFailure(load(json))).toBe(true)
  }
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a point with a handler runs in code and the rest go to the judge in order", () => {
  const { scripted, judged } = dispatch(criteria, stub, "body")
  expect(scripted).toEqual([
    { id: "a_two", status: "pass", explanation: "saw body", requested_change: "" },
    { id: "b_one", status: "fail", explanation: "no", requested_change: "fix it" },
  ])
  expect(judged.map((part) => [part.id, part.points.map((p) => p.id)])).toEqual([
    ["a", ["a_one"]],
    ["c", ["constructor"]],
  ])
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("every point gets exactly one route", () => {
  const { scripted, judged } = dispatch(criteria, stub, "body")
  const routed = [...scripted.map((r) => r.id), ...judged.flatMap((part) => part.points.map((p) => p.id))]
  expect(routed.sort()).toEqual(["a_one", "a_two", "b_one", "constructor"])
})
