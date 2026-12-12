import { afterAll, expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Exit, Fiber } from "effect"
import { RUNTIME, type SandboxSpec, checkOutputDir, docker, runArgs, startSandbox } from "../src/sandbox.ts"

const root = await mkdtemp(join(tmpdir(), "prq-sandbox-"))
afterAll(() => rm(root, { recursive: true, force: true }))
const mounts = Object.fromEntries(
  await Promise.all(
    ["workspace", "candidate", "output", "socketDir"].map(async (name) => {
      await mkdir(join(root, name))
      return [name, join(root, name)] as const
    }),
  ),
) as Record<"workspace" | "candidate" | "output" | "socketDir", string>
await chmod(mounts.output, 0o777)
await writeFile(join(root, "herdr"), "")
await writeFile(join(root, "prq"), "")

const spec = (over: Partial<SandboxSpec> = {}): SandboxSpec => ({
  name: `prq-test-${process.pid}-${Math.random().toString(36).slice(2, 8)}`,
  image: "busybox:1.37",
  runtime: { _tag: "gvisor" },
  limits: { memory_mb: 256, pids: 64, tmpfs_mb: 32, cpus: 1, nofile: 256 },
  env: {},
  mounts: { ...mounts, herdr: join(root, "herdr"), prq: join(root, "prq") },
  ...over,
})

const flag = (args: ReadonlyArray<string>, name: string) => args.flatMap((a, i) => (a === name ? [args[i + 1]] : []))

// AI-written (Claude Opus 5.5 in Claude Code).
test("the sandbox runs under gVisor without network, capabilities or a writable root", () => {
  const args = runArgs(spec())
  expect(flag(args, "--runtime")).toEqual([RUNTIME])
  expect(flag(args, "--network")).toEqual(["none"])
  expect(flag(args, "--cap-drop")).toEqual(["ALL"])
  expect(flag(args, "--security-opt")).toEqual(["no-new-privileges"])
  expect(args).toContain("--read-only")
  expect(flag(args, "--user")).toEqual(["1000:1000"])
  expect(flag(args, "--memory")).toEqual(flag(args, "--memory-swap"))
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("only the output mount is writable and no docker socket is mounted", () => {
  const volumes = flag(runArgs(spec()), "--volume") as string[]
  expect(volumes.filter((v) => !v.endsWith(":ro"))).toEqual([`${mounts.output}:/output:rw`])
  expect(volumes.some((v) => v.includes("docker.sock"))).toBe(false)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("runc is used only when the caller asks for it explicitly", () => {
  expect(flag(runArgs(spec({ runtime: { _tag: "unsafe-runc" } })), "--runtime")).toEqual([])
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("an output directory on a filesystem above the limit is refused", async () => {
  expect(Exit.isFailure(await Effect.runPromiseExit(checkOutputDir({ outputDir: mounts.output, maxOutputBytes: 1 })))).toBe(true)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test.skipIf(process.platform !== "darwin")("a case-insensitive output directory is refused", async () => {
  expect(Exit.isFailure(await Effect.runPromiseExit(checkOutputDir({ outputDir: mounts.output, maxOutputBytes: Number.MAX_SAFE_INTEGER })))).toBe(true)
})

const dockerUp = Bun.spawnSync(["docker", "info"], { stdout: "ignore", stderr: "ignore" }).exitCode === 0

const exists = async (name: string) => (await Effect.runPromise(docker(["inspect", name]))).code === 0

// AI-written (Claude Opus 5.5 in Claude Code).
test.skipIf(!dockerUp)("an interrupted review removes its container", async () => {
  const s = spec({ runtime: { _tag: "unsafe-runc" }, command: ["sleep", "60"] })
  const fiber = Effect.runFork(Effect.scoped(Effect.andThen(startSandbox(s), Effect.never)))
  for (let i = 0; i < 50 && !(await exists(s.name)); i++) await Bun.sleep(100)
  expect(await exists(s.name)).toBe(true)
  await Effect.runPromise(Fiber.interrupt(fiber))
  expect(await exists(s.name)).toBe(false)
}, 30_000)

// AI-written (Claude Opus 5.5 in Claude Code).
test.skipIf(!dockerUp)("inside the sandbox only /output is writable", async () => {
  const s = spec({ runtime: { _tag: "unsafe-runc" }, command: ["sleep", "60"] })
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const box = yield* startSandbox(s)
        const writes = yield* Effect.forEach(["/output/x", "/workspace/x", "/candidate/x", "/etc/x", "/tmp/x"], (path) =>
          box.exec(["touch", path]).pipe(Effect.map((r) => [path, r.code === 0] as const)),
        )
        expect(Object.fromEntries(writes)).toEqual({ "/output/x": true, "/workspace/x": false, "/candidate/x": false, "/etc/x": false, "/tmp/x": true })
        const net = yield* box.exec(["wget", "-q", "-T", "2", "-O", "/dev/null", "http://1.1.1.1"])
        expect(net.code).not.toBe(0)
      }),
    ),
  )
}, 30_000)
