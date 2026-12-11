import { join } from "node:path"
import { Config, Effect, Redacted } from "effect"
import { Command, Flag } from "effect/cli"
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { handlers } from "./checks.ts"
import { parseConfig } from "./config.ts"
import { loadCriteria } from "./criteria.ts"
import { layerGitHub } from "./forge/github.ts"
import { makeJudge } from "./judge.ts"
import { encodeResult, RunIdentity } from "./outcome.ts"
import { loadProfile } from "./profile.ts"
import { publish as publishResult } from "./publish.ts"
import { serveRelay } from "./relay.ts"
import { loadContext, replay as replayContext } from "./replay.ts"
import { review as reviewPullRequest } from "./review.ts"
import { doctor as checkRuntime, sweep } from "./sandbox.ts"
import { decodeStrict } from "./schema.ts"
import { startSidecar } from "./sidecar.ts"

const runFlags = {
  repo: Flag.String("repo"),
  pr: Flag.Int("pr"),
  triggerComment: Flag.String("trigger-comment"),
  trustedSha: Flag.String("trusted-sha"),
  runId: Flag.String("run-id"),
  runAttempt: Flag.Int("run-attempt"),
}

type RunFlags = { readonly repo: string; readonly pr: number; readonly triggerComment: string; readonly trustedSha: string; readonly runId: string; readonly runAttempt: number }

const runIdentity = (flags: RunFlags) =>
  decodeStrict(RunIdentity, "run identity")({
    repository: flags.repo,
    pr: flags.pr,
    trigger_comment_id: flags.triggerComment,
    trusted_sha: flags.trustedSha,
    run_id: flags.runId,
    run_attempt: flags.runAttempt,
  })

const repository = (repo: string) => {
  const [owner = "", name = ""] = repo.split("/")
  return { owner, name }
}

const github = Effect.gen(function* () {
  const token = yield* Config.Redacted("GITHUB_TOKEN")
  const apiBase = yield* Config.String("GITHUB_API_URL").pipe(Config.withDefault("https://api.github.com"))
  return layerGitHub({ token: Redacted.value(token), apiBase })
})

const text = (path: string) => Effect.promise(() => Bun.file(path).text())

const review = Command.make(
  "review",
  {
    ...runFlags,
    out: Flag.String("out"),
    repoDir: Flag.String("repo-dir").pipe(Flag.withDefault(".")),
    workDir: Flag.String("work-dir"),
    config: Flag.String("config"),
    criteria: Flag.String("criteria"),
    profile: Flag.String("profile"),
    image: Flag.String("image"),
    herdr: Flag.String("herdr"),
    prq: Flag.String("prq").pipe(Flag.withDefault(process.execPath)),
    unsafeRunc: Flag.Boolean("unsafe-runc").pipe(Flag.withDefault(false)),
  },
  (flags) =>
    Effect.gen(function* () {
      const run = yield* runIdentity(flags)
      const config = yield* parseConfig(yield* text(flags.config))
      const criteria = yield* loadCriteria(yield* text(flags.criteria))
      const profile = yield* loadProfile(yield* text(flags.profile))
      const credential = Redacted.value(yield* Config.Redacted("PRQ_UPSTREAM_TOKEN"))
      yield* sweep.pipe(Effect.ignore)
      const upstream = config.sidecar
        ? yield* startSidecar({
            binary: yield* Config.String("PRQ_CLIPROXY"),
            dir: join(flags.workDir, "sidecar"),
            credential,
            alias: config.model,
            upstreamModel: config.sidecar.model,
            readyMs: 20_000,
          })
        : { url: config.upstream.url, token: credential }
      const judge = makeJudge({
        config,
        profile,
        image: flags.image,
        runtime: flags.unsafeRunc ? { _tag: "unsafe-runc" } : { _tag: "gvisor" },
        herdrPath: flags.herdr,
        prqPath: flags.prq,
        socketDir: join(flags.workDir, "socket"),
        upstream,
        timing: { pollMs: 500, serverReadyMs: 30_000, reviewMs: config.budget.deadline_seconds * 1000 },
        name: `prq-${run.run_id}-${run.run_attempt}`,
      })
      const result = yield* reviewPullRequest({
        repo: repository(flags.repo),
        run,
        repoDir: flags.repoDir,
        workDir: flags.workDir,
        criteria,
        model: config.model,
        bounds: { maxFiles: 20_000, maxBytes: 200_000_000, diffBytes: 2_000_000 },
        reportLimits: { maxBytes: 1_000_000, readTimeout: "5 seconds" },
        judge,
      }).pipe(Effect.provide(yield* github))
      yield* Effect.promise(() => Bun.write(flags.out, encodeResult(result)))
      yield* Effect.sync(() => console.log(result.outcome._tag === "reviewed" ? "reviewed" : `infrastructure: ${result.outcome.reason}`))
    }).pipe(Effect.scoped),
)

const publish = Command.make(
  "publish",
  {
    ...runFlags,
    result: Flag.String("result"),
    criteria: Flag.String("criteria"),
    runUrl: Flag.String("run-url"),
    botLogin: Flag.String("bot-login").pipe(Flag.withDefault("github-actions[bot]")),
  },
  (flags) =>
    Effect.gen(function* () {
      const run = yield* runIdentity(flags)
      const criteria = yield* loadCriteria(yield* text(flags.criteria))
      const result = yield* Effect.promise(() => Bun.file(flags.result).text().catch(() => undefined))
      const published = yield* publishResult({ repo: repository(flags.repo), run, result, criteria, runUrl: flags.runUrl, botLogin: flags.botLogin }).pipe(
        Effect.provide(yield* github),
      )
      yield* Effect.sync(() => console.log(JSON.stringify(published)))
    }),
)

const replay = Command.make(
  "replay",
  { context: Flag.String("context"), judgeOutput: Flag.String("judge-output"), criteria: Flag.String("criteria"), out: Flag.String("out") },
  (flags) =>
    Effect.gen(function* () {
      const criteria = yield* loadCriteria(yield* Effect.promise(() => Bun.file(flags.criteria).text()))
      const context = yield* loadContext(yield* Effect.promise(() => Bun.file(flags.context).text()))
      const judgeOutput = yield* Effect.promise(() => Bun.file(flags.judgeOutput).text())
      const result = yield* replayContext(criteria, handlers, context, judgeOutput)
      yield* Effect.promise(() => Bun.write(flags.out, encodeResult(result)))
      yield* Effect.sync(() => console.log(result.outcome._tag === "reviewed" ? "reviewed" : `infrastructure: ${result.outcome.reason}`))
    }),
)

const doctor = Command.make(
  "doctor",
  { outputDir: Flag.String("output-dir"), maxOutputBytes: Flag.Int("max-output-bytes") },
  ({ outputDir, maxOutputBytes }) => checkRuntime({ outputDir, maxOutputBytes }).pipe(Effect.tap(() => Effect.sync(() => console.log("ok")))),
)

const relay = Command.make("relay", { socket: Flag.String("socket"), port: Flag.Int("port") }, ({ socket, port }) =>
  Effect.acquireRelease(
    Effect.sync(() => serveRelay(socket, port)),
    (server) => Effect.promise(() => server.stop(true)),
  ).pipe(
    Effect.tap((server) => Effect.sync(() => console.error(`RELAY_READY ${server.port}`))),
    Effect.andThen(Effect.never),
    Effect.scoped,
  ),
)

export const prq = Command.make("prq").pipe(Command.withSubcommands([review, publish, replay, doctor, relay]))

if (import.meta.main) {
  BunRuntime.runMain(Command.run(prq, { version: "0.0.0" }).pipe(Effect.provide(BunServices.layer)))
}
