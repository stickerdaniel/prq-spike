import { afterAll, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import { startSidecar } from "../src/sidecar.ts"

const binary = process.env.PRQ_CLIPROXY

let status = 200
const seen: Array<{ model: unknown }> = []
const upstream = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const body = (await request.json().catch(() => ({}))) as { model?: unknown }
    seen.push({ model: body.model })
    if (status !== 200) return Response.json({ type: "error", error: { type: "api_error", message: "no" } }, { status })
    return Response.json({
      id: "msg_1", type: "message", role: "assistant", model: body.model, stop_reason: "end_turn",
      content: [{ type: "text", text: "ok" }], usage: { input_tokens: 3, output_tokens: 1 },
    })
  },
})
afterAll(() => upstream.stop(true))

const withProxy = async (body: (ask: (model: string) => Promise<Response>, log: () => Promise<string>) => Promise<void>) => {
  const dir = await mkdtemp(join(tmpdir(), "prq-sidecar-"))
  try {
    await Effect.runPromise(
      Effect.scoped(
        startSidecar({
          binary: binary!, dir, credential: "sk-ant-api03-test", alias: "claude-review", upstreamModel: "claude-upstream-model",
          readyMs: 10_000, baseUrl: `http://127.0.0.1:${upstream.port}`,
        }).pipe(
          Effect.flatMap(({ url, token }) =>
            Effect.promise(async () => {
              seen.length = 0
              const ask = (model: string) =>
                fetch(`${url}/v1/messages`, {
                  method: "POST",
                  headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "anthropic-version": "2023-06-01" },
                  body: JSON.stringify({ model, max_tokens: 8, messages: [{ role: "user", content: "hi" }] }),
                })
              await body(ask, () => Bun.file(join(dir, "sidecar.log")).text())
            }),
          ),
        ),
      ),
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// AI-written (Claude Opus 5.5 in Claude Code).
test.skipIf(!binary)("the alias reaches the upstream as the configured model, with state kept in the run directory", async () => {
  status = 200
  await withProxy(async (ask, log) => {
    expect((await ask("claude-review")).status).toBe(200)
    expect(seen.map((s) => s.model)).toEqual(["claude-upstream-model"])
    expect(await log()).not.toMatch(/Token refresh|kv store open failed|\.cli-proxy-api/)
  })
}, 20_000)

for (const code of [429, 403, 500]) {
  // AI-written (Claude Opus 5.5 in Claude Code).
  test.skipIf(!binary)(`an upstream ${code} reaches the upstream once and is not retried`, async () => {
    status = code
    await withProxy(async (ask) => {
      expect((await ask("claude-review")).ok).toBe(false)
      expect(seen).toHaveLength(1)
      expect((await ask("claude-review")).ok).toBe(false)
      expect(seen.length).toBeLessThanOrEqual(2)
    })
  }, 20_000)
}

// AI-written (Claude Opus 5.5 in Claude Code).
test.skipIf(!binary)("a model outside the alias never reaches the upstream", async () => {
  status = 200
  await withProxy(async (ask) => {
    expect((await ask("claude-opus-5-5")).ok).toBe(false)
    expect(seen).toHaveLength(0)
  })
}, 20_000)
