import { randomBytes } from "node:crypto"
import { chmod, mkdir } from "node:fs/promises"
import { join } from "node:path"
import { Effect } from "effect"
import { serveBroker } from "./broker.ts"
import type { Config } from "./config.ts"
import { type Herdr, prepareHome, runAgent, substitute, type Timing } from "./driver.ts"
import type { Profile } from "./profile.ts"
import { PROMPT } from "./prompt.ts"
import type { Judge, Judged } from "./review.ts"
import { type Runtime, startSandbox } from "./sandbox.ts"

export type JudgeOptions = {
  readonly config: Config
  readonly profile: Profile
  readonly image: string
  readonly runtime: Runtime
  readonly herdrPath: string
  readonly prqPath: string
  readonly socketDir: string
  readonly upstream: { readonly url: string; readonly token: string }
  readonly timing: Timing
  readonly name: string
}

export const makeJudge =
  (options: JudgeOptions): Judge =>
  (_request, paths) =>
    Effect.scoped(
      Effect.gen(function* () {
        const { config, profile } = options
        const lease = randomBytes(24).toString("hex")
        const values = { lease, model: config.model }
        yield* Effect.promise(async () => {
          await mkdir(options.socketDir, { recursive: true })
          await chmod(options.socketDir, 0o755)
        })
        const broker = yield* serveBroker({
          socket: join(options.socketDir, "broker.sock"),
          upstream: options.upstream.url,
          upstreamToken: options.upstream.token,
          lease: { token: lease, models: new Set([config.model]), routes: new Set(profile.routes), budget: config.budget },
        })
        const env = Object.fromEntries(Object.entries(profile.env).map(([key, value]) => [key, substitute(value, values)]))
        const sandbox = yield* startSandbox({
          name: options.name,
          image: options.image,
          runtime: options.runtime,
          limits: profile.limits,
          env,
          mounts: { ...paths, socketDir: options.socketDir, herdr: options.herdrPath, prq: options.prqPath },
        })
        const herdr: Herdr = (args, timeoutMs) => sandbox.exec(["/opt/herdr/herdr", ...args], timeoutMs)
        const files = Object.fromEntries(Object.entries(profile.home_files).map(([path, content]) => [path, substitute(content, values)]))
        const agentRun = yield* Effect.result(
          prepareHome(sandbox.exec, files).pipe(
            Effect.andThen(runAgent(herdr, profile, profile.argv.map((arg) => substitute(arg, values)), PROMPT, options.timing)),
          ),
        )
        const version = (args: ReadonlyArray<string>) =>
          sandbox.exec(args, 10_000).pipe(
            Effect.map((out) => (out.code === 0 ? out.stdout.trim() : undefined)),
            Effect.orElseSucceed(() => undefined),
          )
        const agentVersion = yield* version([profile.kind, "--version"])
        const herdrVersion = yield* version(["/opt/herdr/herdr", "--version"])
        const manifests = yield* version(["/opt/herdr/herdr", "server", "agent-manifests"])
        const oom = yield* sandbox.oomKilled
        const state = broker.snapshot()
        const failure: Judged["failure"] = oom
          ? { reason: "out_of_memory", detail: "the sandbox ran out of memory" }
          : state.failure
            ? { reason: state.failure, detail: `broker: ${state.requests} requests, ${state.responseBytes} response bytes` }
            : agentRun._tag === "Failure"
              ? agentRun.failure._tag === "DriverFailure"
                ? { reason: agentRun.failure.reason, detail: agentRun.failure.detail }
                : { reason: "runtime_unavailable", detail: agentRun.failure.message }
              : undefined
        return {
          failure,
          agent: { kind: profile.kind, version: agentVersion ?? "unknown" },
          herdr: {
            version: herdrVersion ?? "unknown",
            manifest: manifests === undefined ? "unknown" : `sha256:${new Bun.CryptoHasher("sha256").update(manifests).digest("hex")}`,
          },
          model: config.model,
          usage: state.tokens === "unknown" ? "unknown" : { input_tokens: state.tokens.input, output_tokens: state.tokens.output },
        } satisfies Judged
      }),
    ).pipe(
      Effect.catch((error) =>
        Effect.succeed({
          failure: { reason: "runtime_unavailable", detail: error instanceof Error ? error.message : String(error) },
          agent: null,
          herdr: null,
          model: options.config.model,
          usage: "unknown",
        } satisfies Judged),
      ),
    )
