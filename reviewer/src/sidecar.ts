import { randomBytes } from "node:crypto"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { Effect } from "effect"

export type SidecarInput = {
  readonly port: number
  readonly clientKey: string
  readonly credential: string
  readonly alias: string
  readonly upstreamModel: string
  readonly authDir: string
  readonly baseUrl?: string
}

const quote = (value: string) => JSON.stringify(value)

export const sidecarConfig = (input: SidecarInput) =>
  [
    "config-version: 8",
    "server:",
    '  host: "127.0.0.1"',
    `  port: ${input.port}`,
    "  kv-store:",
    "    disabled: true",
    "oauth:",
    `  auth-dir: ${quote(input.authDir)}`,
    "access:",
    "  api-keys:",
    `    - ${quote(input.clientKey)}`,
    "routing:",
    "  retry:",
    "    request-retry: 0",
    "    max-retry-credentials: 1",
    "api-keys:",
    "  claude:",
    "    - name: prq",
    ...(input.baseUrl === undefined ? [] : [`      base-url: ${quote(input.baseUrl)}`]),
    "      keys:",
    `        - api-key: ${quote(input.credential)}`,
    "      models:",
    `        - name: ${quote(input.upstreamModel)}`,
    `          alias: ${quote(input.alias)}`,
    "",
  ].join("\n")

export type SidecarRun = {
  readonly binary: string
  readonly dir: string
  readonly credential: string
  readonly alias: string
  readonly upstreamModel: string
  readonly readyMs: number
  readonly baseUrl?: string
}

export const startSidecar = (run: SidecarRun) =>
  Effect.acquireRelease(
    Effect.tryPromise({
      try: async () => {
        await mkdir(join(run.dir, "auth"), { recursive: true, mode: 0o700 })
        const port = await freePort()
        const clientKey = randomBytes(24).toString("hex")
        await writeFile(
          join(run.dir, "config.yaml"),
          sidecarConfig({ port, clientKey, credential: run.credential, alias: run.alias, upstreamModel: run.upstreamModel, authDir: join(run.dir, "auth"), ...(run.baseUrl === undefined ? {} : { baseUrl: run.baseUrl }) }),
          { mode: 0o600 },
        )
        const process_ = Bun.spawn([run.binary, "--config", join(run.dir, "config.yaml")], {
          cwd: run.dir,
          env: { PATH: process.env.PATH ?? "", HOME: run.dir },
          stdout: Bun.file(join(run.dir, "sidecar.log")),
          stderr: "ignore",
        })
        const url = `http://127.0.0.1:${port}`
        const until = Date.now() + run.readyMs
        while (Date.now() < until) {
          const ready = await fetch(`${url}/v1/models`, { headers: { authorization: `Bearer ${clientKey}` } }).then((r) => r.ok, () => false)
          if (ready) return { process: process_, url, clientKey }
          if (process_.exitCode !== null) break
          await Bun.sleep(100)
        }
        process_.kill()
        throw new Error("the inference sidecar did not start")
      },
      catch: (error) => (error instanceof Error ? error : new Error(String(error))),
    }),
    ({ process: child }) =>
      Effect.promise(async () => {
        child.kill()
        await child.exited
      }),
  ).pipe(Effect.map(({ url, clientKey }) => ({ url, token: clientKey })))

const freePort = async () => {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() })
  const port = server.port!
  await server.stop(true)
  return port
}
