import { readdir } from "node:fs/promises"
import { join } from "node:path"

const [dir, expectedPath] = process.argv.slice(2) as [string, string]
type Result = {
  run: { pr: number; run_attempt: number }
  outcome: { _tag: "reviewed"; criteria: ReadonlyArray<{ id: string; status: string; evidence: string }> } | { _tag: "infrastructure"; reason: string }
  model: string
  usage: "unknown" | Record<string, number>
}
const expected: Record<string, Record<string, string>> = await Bun.file(expectedPath).json()
const results: Result[] = await Promise.all(
  (await readdir(dir)).filter((name) => /^pr\d+-\d+\.json$/.test(name)).map((name) => Bun.file(join(dir, name)).json()),
)

const technical = (result: Result) => result.outcome._tag === "infrastructure" && !["report_missing", "report_invalid", "budget_exceeded"].includes(result.outcome.reason)
const missing: number[] = []
const rows = Object.entries(expected).flatMap(([key, labels]) => {
  const pr = Number(key.split("#")[1])
  const last = results.filter((result) => result.run.pr === pr).sort((a, b) => b.run.run_attempt - a.run.run_attempt)[0]
  if (last === undefined || technical(last)) {
    missing.push(pr)
    return []
  }
  const got = new Map(last.outcome._tag === "reviewed" ? last.outcome.criteria.map((point) => [point.id, point]) : [])
  return Object.entries(labels).map(([id, want]) => ({ pr, id, expected: want, got: got.get(id)?.status ?? "none", evidence: got.get(id)?.evidence ?? "" }))
})
const mismatches = rows.filter((row) => row.expected !== row.got)
const aborted = results.filter((result) => result.outcome._tag === "infrastructure").map(({ run, outcome }) => ({
  pr: run.pr, attempt: run.run_attempt, reason: outcome._tag === "infrastructure" ? outcome.reason : "",
}))
const usage: Record<string, number> = {}
for (const result of results) if (result.usage !== "unknown") for (const [name, n] of Object.entries(result.usage)) usage[name] = (usage[name] ?? 0) + n

const summary = {
  reviewer: "777a62ff751fd6c7504c316b6a991e5b688ae6a9", model: results[0]?.model, reviews: results.length,
  agreed: rows.length - mismatches.length, total: rows.length, missing, mismatches, aborted,
  usage, usage_unknown: results.filter((result) => result.usage === "unknown").length,
}
await Bun.write(join(dir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`)
console.log([
  `agreement: ${summary.agreed}/${summary.total}`,
  ...missing.map((pr) => `#${pr} has no result, its points are not in the total`),
  ...mismatches.map((row) => `#${row.pr} ${row.id}: expected ${row.expected}, got ${row.got}`),
  ...aborted.map((entry) => `#${entry.pr} attempt ${entry.attempt} aborted: ${entry.reason}`),
  `usage: ${JSON.stringify(usage)}`,
].join("\n"))
