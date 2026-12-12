import { Data, Effect, Schema } from "effect"
import type { Profile } from "./profile.ts"
import type { Exec, SandboxError } from "./sandbox.ts"

export type Herdr = (args: ReadonlyArray<string>, timeoutMs?: number) => Effect.Effect<Exec, SandboxError>

export class DriverFailure extends Data.TaggedError("DriverFailure")<{
  readonly reason: "runtime_unavailable" | "agent_not_ready" | "agent_blocked" | "agent_prompt_stalled" | "timeout"
  readonly detail: string
}> {
  override get message() {
    return `${this.reason}: ${this.detail}`
  }
}

export type Timing = { readonly pollMs: number; readonly serverReadyMs: number; readonly reviewMs: number }

export const AGENT = "reviewer"

const Created = Schema.Struct({ result: Schema.Struct({ root_pane: Schema.Struct({ pane_id: Schema.String }) }) })
const AgentState = Schema.Struct({ result: Schema.Struct({ agent: Schema.Struct({ agent_status: Schema.String }) }) })
const HerdrError = Schema.Struct({ error: Schema.Struct({ code: Schema.String }) })

const parse = <S extends Schema.ConstraintDecoder<unknown>>(schema: S, text: string) => {
  try {
    return Schema.decodeUnknownOption(schema)(JSON.parse(text))
  } catch {
    return Schema.decodeUnknownOption(schema)(undefined)
  }
}

const errorCode = (result: Exec) => {
  const decoded = parse(HerdrError, result.stderr)
  return decoded._tag === "Some" ? decoded.value.error.code : `exit ${result.code}`
}

const failure = (reason: DriverFailure["reason"], detail: string) => new DriverFailure({ reason, detail })

const sleep = (ms: number) => Effect.sleep(`${ms} millis`)

const status = (herdr: Herdr) =>
  herdr(["agent", "get", AGENT]).pipe(
    Effect.map((result) => {
      const decoded = parse(AgentState, result.stdout)
      return decoded._tag === "Some" ? decoded.value.result.agent.agent_status : "unknown"
    }),
  )

const waitForServer = (herdr: Herdr, timing: Timing) =>
  Effect.gen(function* () {
    const until = Date.now() + timing.serverReadyMs
    while (Date.now() < until) {
      if ((yield* herdr(["workspace", "list"])).code === 0) return
      yield* sleep(timing.pollMs)
    }
    return yield* failure("runtime_unavailable", "herdr server did not answer")
  })

const startAgent = (herdr: Herdr, profile: Profile, argv: ReadonlyArray<string>, timing: Timing) =>
  Effect.gen(function* () {
    yield* waitForServer(herdr, timing)
    const created = yield* herdr(["workspace", "create", "--cwd", "/workspace", "--label", "review", "--no-focus"])
    const pane = parse(Created, created.stdout)
    if (pane._tag === "None") return yield* failure("runtime_unavailable", `workspace create: ${created.stderr.slice(0, 300)}`)
    const paneId = pane.value.result.root_pane.pane_id
    const start = yield* herdr(
      ["agent", "start", AGENT, "--kind", profile.kind, "--pane", paneId, "--timeout", String(profile.ready_timeout_ms), "--", ...argv],
      profile.ready_timeout_ms + 5_000,
    )
    if (start.code !== 0 && errorCode(start) !== "agent_not_ready") {
      return yield* failure("agent_not_ready", `agent start: ${errorCode(start)}`)
    }

    const fired = new Set<number>()
    const until = Date.now() + profile.ready_timeout_ms
    while (Date.now() < until) {
      const screen = (yield* herdr(["pane", "read", paneId, "--source", "visible"])).stdout
      const dialog = profile.dialogs.findIndex((rule, i) => !fired.has(i) && screen.includes(rule.contains))
      if (dialog !== -1) {
        fired.add(dialog)
        yield* herdr(["pane", "send-keys", paneId, ...profile.dialogs[dialog]!.keys])
      } else if (
        profile.ready.every((pattern) => screen.includes(pattern)) &&
        !profile.dialogs.some((rule) => screen.includes(rule.contains)) &&
        (yield* status(herdr)) === "idle"
      ) {
        return
      }
      yield* sleep(timing.pollMs)
    }
    return yield* failure("agent_not_ready", "no ready screen before the deadline")
  })

const submit = (herdr: Herdr, prompt: string, timing: Timing) =>
  Effect.gen(function* () {
    const args = ["agent", "prompt", AGENT, prompt, "--wait", "--until", "idle", "--until", "done", "--until", "blocked", "--timeout", String(timing.reviewMs)]
    const result = yield* herdr(args, timing.reviewMs + 5_000)
    if (result.code !== 0) {
      const code = errorCode(result)
      if (code === "agent_blocked") return yield* failure("agent_blocked", "blocked before the prompt")
      if (code === "agent_prompt_stalled") return yield* failure("agent_prompt_stalled", "no work observed after the prompt")
      return yield* failure(code === "timeout" ? "timeout" : "runtime_unavailable", code)
    }
    const state = parse(AgentState, result.stdout)
    const settled = state._tag === "Some" ? state.value.result.agent.agent_status : "unknown"
    if (settled === "blocked") return yield* failure("agent_blocked", "blocked during the review")
    if (settled !== "idle" && settled !== "done") return yield* failure("timeout", `settled as ${settled}`)
  })

export const runAgent = (herdr: Herdr, profile: Profile, argv: ReadonlyArray<string>, prompt: string, timing: Timing) =>
  startAgent(herdr, profile, argv, timing).pipe(Effect.andThen(submit(herdr, prompt, timing)))

export const substitute = (template: string, values: Readonly<Record<string, string>>) =>
  template.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole)

export const prepareHome = (exec: Herdr, files: Readonly<Record<string, string>>) =>
  Effect.forEach(
    Object.entries(files),
    ([path, content]) =>
      exec([
        "sh", "-c", 'mkdir -p "$(dirname "$HOME/$1")" && printf %s "$2" | base64 -d > "$HOME/$1"', "home", path,
        Buffer.from(content).toString("base64"),
      ]).pipe(
        Effect.filterOrFail(
          (result) => result.code === 0,
          (result) => failure("runtime_unavailable", `home file ${path}: ${result.stderr.slice(0, 200)}`),
        ),
      ),
    { discard: true },
  )
