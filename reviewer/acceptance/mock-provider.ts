import { appendFile } from "node:fs/promises"

const report = process.env.PRQ_MOCK_REPORT ?? "{}"
const log = process.env.PRQ_MOCK_LOG ?? "/dev/null"
const mainModel = process.env.PRQ_MOCK_MODEL ?? "claude-opus-5-5"
let seq = 0

type Block = { type: string; [key: string]: unknown }
type Body = { model?: string; stream?: boolean; tools?: Array<{ name?: string }>; messages?: Array<{ role: string; content: string | Block[] }> }

const sse = (events: Array<Record<string, unknown>>) =>
  new Response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
  })

const answer = (body: Body, content: Block[], stop: "end_turn" | "tool_use") => {
  const id = `msg_mock_${++seq}`
  const message = { id, type: "message", role: "assistant", model: body.model, content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 11, output_tokens: 7 } }
  if (!body.stream) return Response.json(message)
  return sse([
    { type: "message_start", message: { ...message, content: [], stop_reason: null, usage: { input_tokens: 11, output_tokens: 0 } } },
    ...content.flatMap((block, index) =>
      block.type === "tool_use"
        ? [
            { type: "content_block_start", index, content_block: { ...block, input: {} } },
            { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } },
            { type: "content_block_stop", index },
          ]
        : [
            { type: "content_block_start", index, content_block: { type: "text", text: "" } },
            { type: "content_block_delta", index, delta: { type: "text_delta", text: block.text } },
            { type: "content_block_stop", index },
          ],
    ),
    { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 7 } },
    { type: "message_stop" },
  ])
}

const wroteReport = (body: Body) =>
  (body.messages ?? []).some((message) => Array.isArray(message.content) && message.content.some((block) => block.type === "tool_result"))

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env.PRQ_MOCK_PORT ?? 0),
  async fetch(request) {
    const url = new URL(request.url)
    const raw = await request.text()
    const body = (raw ? JSON.parse(raw) : {}) as Body
    await appendFile(log, `${JSON.stringify({ path: url.pathname, model: body.model, tools: (body.tools ?? []).map((tool) => tool.name), authorization: request.headers.get("authorization") ?? request.headers.get("x-api-key") })}\n`)
    if (url.pathname === "/v1/messages/count_tokens") return Response.json({ input_tokens: 11 })
    if (url.pathname !== "/v1/messages") return Response.json({ type: "error", error: { type: "not_found_error", message: url.pathname } }, { status: 404 })
    const canWrite = body.model === mainModel && (body.tools ?? []).some((tool) => tool.name === "Write")
    if (canWrite && !wroteReport(body)) {
      return answer(body, [{ type: "tool_use", id: `toolu_mock_${seq}`, name: "Write", input: { file_path: "/output/report.json", content: report } }], "tool_use")
    }
    return answer(body, [{ type: "text", text: "Done." }], "end_turn")
  },
})

console.log(`MOCK_READY ${server.port}`)
