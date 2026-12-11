import { timingSafeEqual } from "node:crypto"
import { chmod, lstat, rm } from "node:fs/promises"
import { Effect } from "effect"
import type { Budget } from "./config.ts"

export type Lease = {
  readonly token: string
  readonly models: ReadonlySet<string>
  readonly routes: ReadonlySet<string>
  readonly budget: Budget
}

export type BrokerOptions = {
  readonly socket: string
  readonly upstream: string
  readonly upstreamToken: string
  readonly lease: Lease
}

export type Denied = { readonly method: string; readonly path: string; readonly model: string | undefined; readonly why: string }

export type BrokerFailure = "budget_exceeded" | "upstream_incomplete"

export type BrokerState = {
  readonly requests: number
  readonly requestBytes: number
  readonly responseBytes: number
  readonly inFlight: number
  readonly tokens: { readonly input: number; readonly output: number } | "unknown"
  readonly denied: ReadonlyArray<Denied>
  readonly failure: BrokerFailure | undefined
}

const FORWARDED_HEADERS = ["content-type", "accept", "anthropic-version"]

const DENIED_BETA = /mcp|code-execution|files-api|web-fetch|web-search|computer-use|skills/i

const SERVER_TOOL = /^(web_search|web_fetch|code_execution|computer|bash_|text_editor|mcp)/

const deniedCapability = (body: Record<string, unknown>): string | undefined => {
  if ("mcp_servers" in body) return "mcp_servers"
  if ("container" in body) return "container"
  const tools = body.tools
  if (tools === undefined) return undefined
  if (!Array.isArray(tools)) return "tools"
  for (const tool of tools) {
    const type = typeof tool === "object" && tool !== null ? (tool as { type?: unknown }).type : undefined
    if (typeof type === "string" && type !== "custom" && type !== "function" && SERVER_TOOL.test(type)) return `server tool ${type}`
  }
  return undefined
}

const same = (a: string, b: string) => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

const presented = (headers: Headers): string | undefined => {
  const auth = headers.get("authorization")
  const key = headers.get("x-api-key")
  if (auth !== null && key === null && !auth.includes(",")) return auth.startsWith("Bearer ") ? auth.slice(7) : undefined
  if (key !== null && auth === null && !key.includes(",")) return key
  return undefined
}

const json = (status: number, message: string) =>
  Response.json({ error: { message } }, { status, headers: { "cache-control": "no-store" } })

type Tokens = { input: number; output: number; seen: boolean }

const observe = (tokens: Tokens, value: unknown) => {
  if (typeof value !== "object" || value === null) return
  const v = value as Record<string, unknown>
  const holder = [v, v.response, v.message].find((x): x is { usage: Record<string, unknown> } =>
    typeof x === "object" && x !== null && typeof (x as { usage?: unknown }).usage === "object" && (x as { usage?: unknown }).usage !== null,
  )
  if (holder === undefined) return
  const u = holder.usage
  const input = u.input_tokens ?? u.prompt_tokens
  const output = u.output_tokens ?? u.completion_tokens
  if (typeof input === "number") tokens.input = Math.max(tokens.input, input)
  if (typeof output === "number") tokens.output = Math.max(tokens.output, output)
  tokens.seen ||= typeof input === "number" || typeof output === "number"
}

const isTerminal = (event: string | undefined, data: string) =>
  event === "message_stop" || data === "[DONE]" || event === "response.completed" || data.includes('"type":"message_stop"') || data.includes('"type":"response.completed"')

export const serveBroker = (options: BrokerOptions) =>
  Effect.acquireRelease(
    Effect.tryPromise(async () => {
      const { lease } = options
      const started = Date.now()
      const deadline = started + lease.budget.deadline_seconds * 1000
      const totals = { input: 0, output: 0 }
      let usageKnown = true
      const state = {
        requests: 0,
        requestBytes: 0,
        responseBytes: 0,
        inFlight: 0,
        denied: [] as Denied[],
        failure: undefined as BrokerFailure | undefined,
      }
      const fail = (failure: BrokerFailure) => {
        state.failure ??= failure
      }
      const deny = (request: Request, status: number, why: string, model?: string) => {
        state.denied.push({ method: request.method, path: new URL(request.url).pathname, model, why })
        return json(status, why)
      }

      const handle = async (request: Request): Promise<Response> => {
        const url = new URL(request.url)
        if (Date.now() >= deadline) {
          fail("budget_exceeded")
          return deny(request, 410, "lease expired")
        }
        const token = presented(request.headers)
        if (token === undefined || !same(token, lease.token)) return deny(request, 401, "lease rejected")
        if (url.search !== "" && url.search !== "?beta=true") return deny(request, 403, "query rejected")
        if (request.method === "GET" && url.pathname === "/v1/models") {
          return Response.json({
            object: "list",
            data: [...lease.models].map((id) => ({ id, object: "model", type: "model", display_name: id })),
          })
        }
        if (request.method !== "POST" || !lease.routes.has(url.pathname)) return deny(request, 403, "route rejected")
        if (state.inFlight >= lease.budget.in_flight) return deny(request, 429, "in-flight limit")
        state.inFlight += 1
        const release = (response: Response) => {
          state.inFlight -= 1
          return response
        }

        let parsed: Record<string, unknown>
        try {
          const value: unknown = JSON.parse(await request.text())
          if (typeof value !== "object" || value === null || Array.isArray(value)) return release(deny(request, 400, "invalid JSON"))
          parsed = value as Record<string, unknown>
        } catch {
          return release(deny(request, 400, "invalid JSON"))
        }
        const model = parsed.model
        if (typeof model !== "string" || !lease.models.has(model)) {
          return release(deny(request, 403, "model rejected", typeof model === "string" ? model : undefined))
        }
        const capability = deniedCapability(parsed)
        if (capability !== undefined) return release(deny(request, 403, `${capability} rejected`, model))
        const body = JSON.stringify(parsed)
        const bytes = Buffer.byteLength(body)
        if (state.requests + 1 > lease.budget.requests || state.requestBytes + bytes > lease.budget.request_bytes) {
          fail("budget_exceeded")
          return release(deny(request, 429, "lease budget exhausted", model))
        }
        state.requests += 1
        state.requestBytes += bytes

        const headers = new Headers({ authorization: `Bearer ${options.upstreamToken}` })
        for (const name of FORWARDED_HEADERS) {
          const value = request.headers.get(name)
          if (value !== null) headers.set(name, value)
        }
        const betas = request.headers.get("anthropic-beta")
        if (betas !== null) {
          const kept = betas.split(",").map((b) => b.trim()).filter((b) => b !== "" && !DENIED_BETA.test(b))
          if (kept.length > 0) headers.set("anthropic-beta", kept.join(","))
          else headers.delete("anthropic-beta")
        }
        let upstream: Response
        try {
          upstream = await fetch(new URL(url.pathname + url.search, options.upstream), {
            method: "POST",
            headers,
            body,
            redirect: "manual",
            signal: AbortSignal.any([request.signal, AbortSignal.timeout(Math.max(1, deadline - Date.now()))]),
          })
        } catch {
          return release(json(502, "upstream unavailable"))
        }
        if (upstream.status >= 300 && upstream.status < 400) return release(json(502, "upstream redirect refused"))

        const sse = (upstream.headers.get("content-type") ?? "").startsWith("text/event-stream")
        const tokens: Tokens = { input: 0, output: 0, seen: false }
        const decoder = new TextDecoder()
        let pending = ""
        let event: string | undefined
        let terminal = !sse
        let settled = false
        const settle = (complete: boolean) => {
          if (settled) return
          settled = true
          state.inFlight -= 1
          if (!sse) {
            try {
              observe(tokens, JSON.parse(pending))
            } catch {}
          }
          if (complete && sse && !terminal) fail("upstream_incomplete")
          if (complete && tokens.seen) {
            totals.input += tokens.input
            totals.output += tokens.output
          } else if (upstream.ok) usageKnown = false
        }
        const scan = (text: string) => {
          pending += text
          if (!sse) return
          let newline = pending.indexOf("\n")
          while (newline !== -1) {
            const line = pending.slice(0, newline).replace(/\r$/, "")
            pending = pending.slice(newline + 1)
            if (line.startsWith("event:")) event = line.slice(6).trim()
            else if (line.startsWith("data:")) {
              const data = line.slice(5).trim()
              if (isTerminal(event, data)) terminal = true
              try {
                observe(tokens, JSON.parse(data))
              } catch {}
            } else if (line === "") event = undefined
            newline = pending.indexOf("\n")
          }
        }
        const counted = new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            if (state.responseBytes + chunk.byteLength > lease.budget.response_bytes) {
              fail("budget_exceeded")
              settle(false)
              controller.error(new Error("response budget exhausted"))
              return
            }
            state.responseBytes += chunk.byteLength
            scan(decoder.decode(chunk, { stream: true }))
            controller.enqueue(chunk)
          },
          flush() {
            settle(true)
          },
        })
        request.signal.addEventListener("abort", () => settle(false), { once: true })
        const responseHeaders = new Headers({ "cache-control": "no-store" })
        const type = upstream.headers.get("content-type")
        if (type !== null) responseHeaders.set("content-type", type)
        if (upstream.body === null) {
          settle(true)
          return new Response(null, { status: upstream.status, headers: responseHeaders })
        }
        return new Response(upstream.body.pipeThrough(counted), { status: upstream.status, headers: responseHeaders })
      }

      if (await lstat(options.socket).catch(() => undefined)) throw new Error(`${options.socket} already exists`)
      const server = Bun.serve({ unix: options.socket, fetch: handle, maxRequestBodySize: lease.budget.request_bytes })
      await chmod(options.socket, 0o666)
      const snapshot = (): BrokerState => ({
        requests: state.requests,
        requestBytes: state.requestBytes,
        responseBytes: state.responseBytes,
        inFlight: state.inFlight,
        tokens: usageKnown ? { ...totals } : "unknown",
        denied: [...state.denied],
        failure: state.failure,
      })
      return { server, snapshot }
    }),
    ({ server }) =>
      Effect.promise(async () => {
        await server.stop(true)
        const stat = await lstat(options.socket).catch(() => undefined)
        if (stat?.isSocket()) await rm(options.socket)
      }),
  )
