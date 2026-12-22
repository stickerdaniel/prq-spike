import { Effect, Layer, Redacted, Schema } from "effect"
import { parseConfig } from "../src/config.ts"
import { buildRequest, encodeRequest } from "../src/context.ts"
import { dispatch, loadCriteria } from "../src/criteria.ts"
import { Forge, ForgeError } from "../src/forge/Forge.ts"
import { makeJudge } from "../src/judge.ts"
import { encodeResult } from "../src/outcome.ts"
import { loadProfile } from "../src/profile.ts"
import { review } from "../src/review.ts"
import { Sha } from "../src/schema.ts"

const [pr, attempt, cases, criteria, config, repoDir, workDir, image, herdr, prq, archive, out] = process.argv.slice(2) as [
  string, string, string, string, string, string, string, string, string, string, string, string,
]
const text = (path: string) => Bun.file(path).text()
const sha = Schema.decodeSync(Sha)

const login = Redacted.make(process.env.PRQ_LIVE_AUTH ?? "")
delete process.env.PRQ_LIVE_AUTH
const mockPort = process.env.PRQ_MOCK_PORT
if ((mockPort === undefined) !== (Redacted.value(login) !== "")) throw new Error("Choose one provider")

type Case = { pr: number; title: string; body: string; author: string; head_sha: string; base_sha: string; base_ref: string }
const found = (JSON.parse(await text(cases)) as ReadonlyArray<Case>).find((entry) => entry.pr === Number(pr))
if (!found) throw new Error(`no case ${pr}`)

const readOnly = () => Effect.fail(new ForgeError({ operation: "suite", status: undefined, detail: "read-only" }))
const forge = Layer.succeed(Forge, {
  pullRequest: () => Effect.succeed({
    number: found.pr, title: found.title, body: found.body, author: found.author,
    headSha: sha(found.head_sha), baseSha: sha(found.base_sha), baseRef: found.base_ref,
  }),
  comment: () => Effect.succeed({ id: "suite", body: "/review", author: "suite", authorIsBot: false, issueNumber: found.pr, permission: "write" as const }),
  comments: readOnly,
  createComment: readOnly,
  updateComment: readOnly,
  headRef: (n) => `refs/pull/${n}/head`,
  fetchEnv: {},
})

const program = Effect.gen(function* () {
  const settings = yield* parseConfig(yield* Effect.promise(() => text(config)))
  const profile = yield* loadProfile(yield* Effect.promise(() => text("profiles/claude.toml")))
  return yield* review({
    repo: { owner: "stickerdaniel", name: "linkedin-mcp-server" },
    run: {
      repository: "stickerdaniel/linkedin-mcp-server", pr: found.pr, trigger_comment_id: "suite", trusted_sha: sha(found.base_sha),
      run_id: process.env.GITHUB_RUN_ID ?? "local", run_attempt: Number(attempt),
    },
    repoDir,
    workDir,
    criteria: yield* loadCriteria(yield* Effect.promise(() => text(criteria))),
    model: settings.model,
    bounds: { maxFiles: 20_000, maxBytes: 200_000_000, diffBytes: 2_000_000 },
    prepareWith: { dispatch, buildRequest },
    encodeRequest,
    judge: makeJudge({
      profile,
      inference: {
        executable: { _tag: "release", archive },
        access: mockPort === undefined
          ? { _tag: "subscription", login }
          : { _tag: "synthetic", providerPort: Number(mockPort), status: "active", expiresAt: Number.MAX_SAFE_INTEGER },
        model: settings.model,
        budget: settings.budget,
      },
      image, herdr, prq,
      timing: { pollMs: 500, serverReadyMs: 30_000, reviewMs: settings.budget.deadline_seconds * 1000 },
    }),
  })
})

const result = await Effect.runPromise(program.pipe(Effect.provide(forge), Effect.scoped))
await Bun.write(out, encodeResult(result))
const { outcome } = result
console.log(`#${pr} attempt ${attempt}: ${outcome._tag === "reviewed" ? "reviewed" : `infrastructure ${outcome.reason}`}`)
const final = ["report_missing", "report_invalid", "budget_exceeded"]
process.exit(outcome._tag === "infrastructure" && !final.includes(outcome.reason) ? 75 : 0)
