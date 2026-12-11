export type MockMode = "json" | "stream" | "stream-no-terminal" | "stream-large" | "no-usage" | "rate-limited"

export type Received = {
  readonly path: string
  readonly authorization: string | null
  readonly beta: string | null
  readonly raw: string
  readonly body: unknown
}

const sse = (chunks: ReadonlyArray<string>, delayMs: number) =>
  new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(new TextEncoder().encode(chunk))
        if (delayMs > 0) await Bun.sleep(delayMs)
      }
      controller.close()
    },
  })

const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`

export const startMockProvider = (mode: () => MockMode, delayMs = 0) => {
  const received: Received[] = []
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const raw = await request.text()
      received.push({
        path: new URL(request.url).pathname,
        authorization: request.headers.get("authorization"),
        beta: request.headers.get("anthropic-beta"),
        raw,
        body: JSON.parse(raw),
      })
      const m = mode()
      if (m === "rate-limited") return Response.json({ error: { message: "rate limited" } }, { status: 429 })
      if (m === "json" || m === "no-usage") {
        const usage = m === "json" ? { usage: { input_tokens: 11, output_tokens: 7 } } : {}
        return Response.json({ type: "message", content: [{ type: "text", text: "ok" }], ...usage })
      }
      const body = m === "stream-large" ? "x".repeat(4096) : "ok"
      const chunks = [
        event("message_start", { type: "message_start", message: { usage: { input_tokens: 20, output_tokens: 1 } } }),
        event("content_block_delta", { type: "content_block_delta", delta: { type: "text_delta", text: body } }),
        event("message_delta", { type: "message_delta", usage: { output_tokens: 9 } }),
        ...(m === "stream-no-terminal" ? [] : [event("message_stop", { type: "message_stop" })]),
      ]
      return new Response(sse(chunks, delayMs), { headers: { "content-type": "text/event-stream" } })
    },
  })
  return { server, received, url: `http://127.0.0.1:${server.port}` }
}
