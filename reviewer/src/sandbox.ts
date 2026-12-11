import { mkdir, rm, stat, statfs, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { Data, Effect } from "effect"
import type { Profile } from "./profile.ts"

export const RUNTIME = "runsc-prq"
export const LABEL = "prq.review"
export const SOCKET_DIR = "/run/prq"
export const RELAY_PORT = 8317

export type Runtime = { readonly _tag: "gvisor" } | { readonly _tag: "unsafe-runc" }

export type SandboxSpec = {
  readonly name: string
  readonly image: string
  readonly runtime: Runtime
  readonly limits: Profile["limits"]
  readonly env: Readonly<Record<string, string>>
  readonly command?: ReadonlyArray<string>
  readonly mounts: {
    readonly workspace: string
    readonly candidate: string
    readonly output: string
    readonly socketDir: string
    readonly herdr: string
    readonly prq: string
  }
}

export class SandboxError extends Data.TaggedError("SandboxError")<{
  readonly reason: "runtime_unavailable" | "out_of_memory" | "command_failed"
  readonly detail: string
}> {
  override get message() {
    return `${this.reason}: ${this.detail}`
  }
}

export type Exec = { readonly code: number; readonly stdout: string; readonly stderr: string }

export const runArgs = (spec: SandboxSpec): ReadonlyArray<string> => {
  const { limits, mounts } = spec
  const env = { ...spec.env, HOME: "/tmp/home", TERM: "xterm-256color", HERDR_SOCKET_PATH: "/tmp/herdr.sock", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "safe.bareRepository", GIT_CONFIG_VALUE_0: "explicit" }
  return [
    "run", "--detach",
    "--name", spec.name,
    "--label", `${LABEL}=1`,
    ...(spec.runtime._tag === "gvisor" ? ["--runtime", RUNTIME] : []),
    "--network", "none",
    "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges",
    "--read-only",
    "--user", "1000:1000",
    "--memory", `${limits.memory_mb}m`,
    "--memory-swap", `${limits.memory_mb}m`,
    "--pids-limit", String(limits.pids),
    "--cpus", String(limits.cpus),
    "--ulimit", `nofile=${limits.nofile}:${limits.nofile}`,
    "--tmpfs", `/tmp:rw,exec,nosuid,nodev,size=${limits.tmpfs_mb}m,uid=1000,gid=1000,mode=0700`,
    "--volume", `${mounts.workspace}:/workspace:ro`,
    "--volume", `${mounts.candidate}:/candidate:ro`,
    "--volume", `${mounts.output}:/output:rw`,
    "--volume", `${mounts.socketDir}:${SOCKET_DIR}:ro`,
    "--volume", `${mounts.herdr}:/opt/herdr/herdr:ro`,
    "--volume", `${mounts.prq}:/opt/prq/prq:ro`,
    "--workdir", "/workspace",
    ...Object.entries(env).flatMap(([key, value]) => ["--env", `${key}=${value}`]),
    spec.image,
    ...(spec.command ?? []),
  ]
}

export const docker = (args: ReadonlyArray<string>, timeoutMs = 60_000) =>
  Effect.tryPromise({
    try: async (signal): Promise<Exec> => {
      const child = Bun.spawn(["docker", ...args], { stdout: "pipe", stderr: "pipe", signal, timeout: timeoutMs })
      const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
      return { code, stdout, stderr }
    },
    catch: (error) => new SandboxError({ reason: "command_failed", detail: String(error) }),
  })

const checked = (args: ReadonlyArray<string>, timeoutMs?: number) =>
  docker(args, timeoutMs).pipe(
    Effect.flatMap((result) =>
      result.code === 0
        ? Effect.succeed(result.stdout)
        : Effect.fail(new SandboxError({ reason: "command_failed", detail: `docker ${args[0]}: ${result.stderr.slice(0, 600)}` })),
    ),
  )

const remove = (name: string) => docker(["rm", "--force", "--volumes", name], 30_000).pipe(Effect.ignore)

export const startSandbox = (spec: SandboxSpec) =>
  Effect.acquireRelease(checked(runArgs(spec)), () => remove(spec.name)).pipe(
    Effect.as({
      name: spec.name,
      exec: (args: ReadonlyArray<string>, timeoutMs?: number) => docker(["exec", spec.name, ...args], timeoutMs),
      oomKilled: checked(["inspect", "--format", "{{.State.OOMKilled}}", spec.name]).pipe(
        Effect.map((out) => out.trim() === "true"),
        Effect.orElseSucceed(() => false),
      ),
    }),
  )

export const sweep = checked(["ps", "--all", "--quiet", "--filter", `label=${LABEL}`]).pipe(
  Effect.flatMap((out) => Effect.forEach(out.split("\n").filter(Boolean), remove, { discard: true })),
)

export type Doctor = { readonly outputDir: string; readonly maxOutputBytes: number }

export const doctor = (options: Doctor) =>
  Effect.gen(function* () {
    const runtimes = yield* checked(["info", "--format", "{{json .Runtimes}}"]).pipe(
      Effect.mapError(() => new SandboxError({ reason: "runtime_unavailable", detail: "docker is not reachable" })),
    )
    const runsc = (JSON.parse(runtimes) as Record<string, { runtimeArgs?: ReadonlyArray<string> } | undefined>)[RUNTIME]
    if (runsc === undefined) return yield* new SandboxError({ reason: "runtime_unavailable", detail: `docker has no runtime ${RUNTIME}` })
    if (!runsc.runtimeArgs?.includes("--host-uds=open")) {
      return yield* new SandboxError({ reason: "runtime_unavailable", detail: `${RUNTIME} lacks --host-uds=open` })
    }
    yield* checkOutputDir(options)
  })

export const checkOutputDir = ({ outputDir, maxOutputBytes }: Doctor) =>
  Effect.tryPromise({
    try: async () => {
      const fs = await statfs(outputDir)
      if (fs.blocks * fs.bsize > maxOutputBytes) throw new Error(`${outputDir} sits on a filesystem larger than ${maxOutputBytes} bytes`)
      const probe = join(outputDir, `.case-${process.pid}`)
      await mkdir(probe)
      try {
        await writeFile(join(probe, "a"), "")
        const folded = await stat(join(probe, "A")).then(() => true, () => false)
        if (folded) throw new Error(`${outputDir} is case-insensitive`)
      } finally {
        await rm(probe, { recursive: true, force: true })
      }
    },
    catch: (error) => new SandboxError({ reason: "runtime_unavailable", detail: error instanceof Error ? error.message : String(error) }),
  })
