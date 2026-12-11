import { readdir } from "node:fs/promises"
import { join } from "node:path"
import { Effect } from "effect"
import { handlers } from "../src/checks.ts"
import { loadCriteria } from "../src/criteria.ts"
import type { Status } from "../src/outcome.ts"
import { loadContext, replay } from "../src/replay.ts"

export type Row = { readonly case: string; readonly id: string; readonly expected: Status; readonly got: Status | "invalid" }

export type Summary = { readonly rows: ReadonlyArray<Row>; readonly agreed: number; readonly total: number }

const text = (path: string) => Effect.promise(() => Bun.file(path).text())

export const runFrozen = (criteriaPath: string, casesDir: string) =>
  Effect.gen(function* () {
    const criteria = yield* loadCriteria(yield* text(criteriaPath))
    const cases = (yield* Effect.promise(() => readdir(casesDir, { withFileTypes: true }))).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
    const rows: Row[] = []
    for (const name of cases) {
      const dir = join(casesDir, name)
      const context = yield* loadContext(yield* text(join(dir, "context.json")))
      const expected = (yield* Effect.promise(() => Bun.file(join(dir, "expected.json")).json())) as Record<string, Status>
      const result = yield* replay(criteria, handlers, context, yield* text(join(dir, "judge.json")))
      const got = new Map(result.outcome._tag === "reviewed" ? result.outcome.criteria.map((criterion) => [criterion.id, criterion.status]) : [])
      for (const [id, status] of Object.entries(expected)) rows.push({ case: name, id, expected: status, got: got.get(id) ?? "invalid" })
    }
    return { rows, agreed: rows.filter((row) => row.expected === row.got).length, total: rows.length } satisfies Summary
  })

if (import.meta.main) {
  const [criteriaPath, casesDir] = process.argv.slice(2)
  if (!criteriaPath || !casesDir) {
    console.error("usage: bun eval/frozen.ts <criteria.json> <cases dir>")
    process.exit(2)
  }
  const summary = await Effect.runPromise(runFrozen(criteriaPath, casesDir))
  for (const row of summary.rows.filter((r) => r.expected !== r.got)) console.log(`${row.case}\t${row.id}\texpected ${row.expected}\tgot ${row.got}`)
  console.log(`agreement ${summary.agreed}/${summary.total}`)
}
