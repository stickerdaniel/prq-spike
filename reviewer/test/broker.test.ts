import { afterAll, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { Effect, Exit } from "effect"
import { type BrokerState, type Lease, serveBroker } from "../src/broker.ts"
import { serveRelay } from "../src/relay.ts"
import { type MockMode, startMockProvider } from "./mock-provider.ts"

const dir = await mkdtemp("/tmp/prq-broker-")
afterAll(() => rm(dir, { recursive: true, force: true }))
let n = 0

const budget = { requests: 10, request_bytes: 100_000, response_bytes: 100_000, in_flight: 4, deadline_seconds: 30 }
const lease = (over: Partial<Lease["budget"]> = {}): Lease => ({
  token: "lease-123",
  models: new Set(["claude-review"]),
  routes: new Set(["/v1/messages"]),
  budget: { ...budget, ...over },
})

type Call = (path: string, init?: { body?: unknown; headers?: Record<string, string>; method?: string; signal?: AbortSignal }) => Promise<Response>

const withBroker = async (
  mode: MockMode,
  l: Lease,
  body: (call: Call, snapshot: () => BrokerState, received: ReturnType<typeof startMockProvider>["received"]) => Promise<void>,
  delayMs = 0,
) => {
  const mock = startMockProvider(() => mode, delayMs)
  const socket = join(dir, `b${n++}.sock`)
  try {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const broker = yield* serveBroker({ socket, upstream: mock.url, upstreamToken: "upstream-secret", lease: l })
          const call: Call = (path, init = {}) =>
            fetch(`http://broker${path}`, {
              unix: socket,
              method: init.method ?? "POST",
              headers: init.headers ?? { "x-api-key": "lease-123", "content-type": "application/json" },
              ...(init.body === undefined ? {} : { body: typeof init.body === "string" ? init.body : JSON.stringify(init.body) }),
              ...(init.signal ? { signal: init.signal } : {}),
            })
          yield* Effect.promise(() => body(call, broker.snapshot, mock.received))
        }),
      ),
    )
  } finally {
    mock.server.stop(true)
  }
}

const message = { model: "claude-review", max_tokens: 64, messages: [{ role: "user", content: "hi" }] }

// AI-written (Claude Opus 5.5 in Claude Code).
test("an allowed request reaches the upstream with the upstream token only", async () => {
  await withBroker("json", lease(), async (call, snapshot, received) => {
    const response = await call("/v1/messages", { body: message })
    expect(response.status).toBe(200)
    await response.json()
    expect(received.map((r) => r.authorization)).toEqual(["Bearer upstream-secret"])
    expect(snapshot().tokens).toEqual({ input: 11, output: 7 })
  })
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a wrong lease token reaches nothing", async () => {
  await withBroker("json", lease(), async (call, snapshot, received) => {
    expect((await call("/v1/messages", { body: message, headers: { "x-api-key": "lease-124" } })).status).toBe(401)
    expect(received).toHaveLength(0)
    expect(snapshot().denied[0]?.why).toBe("lease rejected")
  })
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("two credentials in one request are refused", async () => {
  await withBroker("json", lease(), async (call) => {
    const headers = { "x-api-key": "lease-123", authorization: "Bearer lease-123" }
    expect((await call("/v1/messages", { body: message, headers })).status).toBe(401)
  })
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a route outside the profile is denied and logged without its body", async () => {
  await withBroker("json", lease(), async (call, snapshot, received) => {
    expect((await call("/v1/files", { body: message })).status).toBe(403)
    expect(received).toHaveLength(0)
    expect(snapshot().denied).toEqual([{ method: "POST", path: "/v1/files", model: undefined, why: "route rejected" }])
  })
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a model outside the lease is denied and named in the log", async () => {
  await withBroker("json", lease(), async (call, snapshot, received) => {
    expect((await call("/v1/messages", { body: { ...message, model: "claude-opus" } })).status).toBe(403)
    expect(received).toHaveLength(0)
    expect(snapshot().denied[0]?.model).toBe("claude-opus")
  })
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("the model list comes from the lease, not the upstream", async () => {
  await withBroker("json", lease(), async (call, _snapshot, received) => {
    const list = (await (await call("/v1/models", { method: "GET" })).json()) as { data: Array<{ id: string }> }
    expect(list.data.map((m) => m.id)).toEqual(["claude-review"])
    expect(received).toHaveLength(0)
  })
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("the request budget ends the review", async () => {
  await withBroker("json", lease({ requests: 2 }), async (call, snapshot, received) => {
    for (const _ of [1, 2]) await (await call("/v1/messages", { body: message })).text()
    expect((await call("/v1/messages", { body: message })).status).toBe(429)
    expect(received).toHaveLength(2)
    expect(snapshot().failure).toBe("budget_exceeded")
  })
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a body over the request budget never reaches the upstream", async () => {
  await withBroker("json", lease({ request_bytes: 512 }), async (call, _snapshot, received) => {
    const big = { ...message, messages: [{ role: "user", content: "x".repeat(2048) }] }
    expect((await call("/v1/messages", { body: big })).status).toBe(413)
    expect(received).toHaveLength(0)
  })
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("the response budget cuts a stream", async () => {
  await withBroker("stream-large", lease({ response_bytes: 1024 }), async (call, snapshot) => {
    const response = await call("/v1/messages", { body: { ...message, stream: true } })
    await expect(response.text()).rejects.toThrow()
    await Bun.sleep(50)
    expect(snapshot().failure).toBe("budget_exceeded")
  }, 5)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("streamed usage is summed from the terminal events", async () => {
  await withBroker("stream", lease(), async (call, snapshot) => {
    await (await call("/v1/messages", { body: { ...message, stream: true } })).text()
    await (await call("/v1/messages", { body: { ...message, stream: true } })).text()
    expect(snapshot().tokens).toEqual({ input: 40, output: 18 })
    expect(snapshot().failure).toBeUndefined()
  })
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a stream without its terminal event is incomplete", async () => {
  await withBroker("stream-no-terminal", lease(), async (call, snapshot) => {
    await (await call("/v1/messages", { body: { ...message, stream: true } })).text()
    expect(snapshot().failure).toBe("upstream_incomplete")
  })
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a response without usage makes the total unknown", async () => {
  await withBroker("no-usage", lease(), async (call, snapshot) => {
    await (await call("/v1/messages", { body: message })).text()
    expect(snapshot().tokens).toBe("unknown")
  })
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("requests above the in-flight limit are refused, and a cancelled stream frees its slot", async () => {
  await withBroker("stream", lease({ in_flight: 1 }), async (call, snapshot) => {
    const abort = new AbortController()
    const first = await call("/v1/messages", { body: { ...message, stream: true }, signal: abort.signal })
    expect(first.status).toBe(200)
    expect((await call("/v1/messages", { body: message })).status).toBe(429)
    abort.abort()
    await Bun.sleep(100)
    expect(snapshot().inFlight).toBe(0)
  }, 200)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("the relay carries a loopback request to the socket", async () => {
  await withBroker("json", lease(), async () => {
    const socket = join(dir, `b${n - 1}.sock`)
    const relay = serveRelay(socket, 0)
    try {
      const response = await fetch(`http://127.0.0.1:${relay.port}/v1/messages`, {
        method: "POST",
        headers: { authorization: "Bearer lease-123", "content-type": "application/json", "x-forwarded-for": "evil" },
        body: JSON.stringify(message),
      })
      expect(response.status).toBe(200)
    } finally {
      relay.stop(true)
    }
  })
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("an existing file at the socket path is never replaced", async () => {
  const socket = join(dir, "taken.sock")
  await writeFile(socket, "keep")
  const exit = await Effect.runPromiseExit(
    Effect.scoped(serveBroker({ socket, upstream: "http://127.0.0.1:9", upstreamToken: "t", lease: lease() })),
  )
  expect(Exit.isFailure(exit)).toBe(true)
  expect(await Bun.file(socket).text()).toBe("keep")
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a duplicated model key cannot smuggle a second model past the allowlist", async () => {
  await withBroker("json", lease(), async (call, _snapshot, received) => {
    const raw = `{"model":"claude-opus","model":"claude-review","max_tokens":8,"messages":[]}`
    expect((await call("/v1/messages", { body: raw })).status).toBe(200)
    expect(received[0]?.raw).not.toContain("claude-opus")
  })
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("concurrent requests cannot pass the in-flight limit together", async () => {
  await withBroker("stream", lease({ in_flight: 1 }), async (call) => {
    const responses = await Promise.all(Array.from({ length: 5 }, () => call("/v1/messages", { body: { ...message, stream: true } })))
    expect(responses.map((r) => r.status).sort()).toEqual([200, 429, 429, 429, 429])
    await Promise.all(responses.map((r) => r.text()))
  }, 50)
})

for (const [name, extra] of [
  ["a server-side web search tool", { tools: [{ type: "web_search_20250305", name: "web_search" }] }],
  ["a remote MCP server", { mcp_servers: [{ type: "url", url: "https://example.com/mcp", name: "x" }] }],
  ["a code execution container", { container: "container_1" }],
] as const) {
  // AI-written (Claude Opus 5.5 in Claude Code).
  test(`${name} is denied before the upstream`, async () => {
    await withBroker("json", lease(), async (call, snapshot, received) => {
      expect((await call("/v1/messages", { body: { ...message, ...extra } })).status).toBe(403)
      expect(received).toHaveLength(0)
      expect(snapshot().inFlight).toBe(0)
    })
  })
}

// AI-written (Claude Opus 5.5 in Claude Code).
test("a custom tool passes", async () => {
  await withBroker("json", lease(), async (call) => {
    const tools = [{ name: "Read", description: "read a file", input_schema: { type: "object" } }]
    expect((await call("/v1/messages", { body: { ...message, tools } })).status).toBe(200)
  })
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("betas that open remote capabilities are dropped from the forwarded header", async () => {
  await withBroker("json", lease(), async (call, _snapshot, received) => {
    const headers = { "x-api-key": "lease-123", "content-type": "application/json", "anthropic-beta": "claude-code-20250219, mcp-client-2025-04-04,code-execution-2025-05-22" }
    await (await call("/v1/messages", { body: message, headers })).text()
    expect(received[0]?.beta).toBe("claude-code-20250219")
  })
})
