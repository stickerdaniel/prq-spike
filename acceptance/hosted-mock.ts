import { appendFile } from "node:fs/promises"

const mode = process.env.PRQ_MOCK_MODE ?? "ok"
const port = Number(process.env.PRQ_MOCK_PORT ?? 18080)
const requestPath = process.env.PRQ_MOCK_REQUEST!
const log = process.env.PRQ_MOCK_LOG ?? "/dev/null"
const marker = process.env.PRQ_MOCK_MARKER ?? ""
const mainModel = process.env.PRQ_MOCK_MODEL ?? "claude-opus-5-5"
const holdSeconds = Number(/^hold-(\d+)$/.exec(mode)?.[1] ?? 0)
let seq = 0
let held = false

type Block = { type: string; [key: string]: unknown }
type Body = { model?: string; stream?: boolean; tools?: Array<{ name?: string }>; messages?: Array<{ role: string; content: string | Block[] }> }
type Action = { tool: "Write"; input: { file_path: string; content: string } } | { tool: "Bash"; input: { command: string; description: string } } | "done"

const SCRIPTED = new Set(["summary_filled", "verification_filled", "prompt_filled"])

const report = async (drop: number) => {
  const request = (await Bun.file(requestPath).json()) as { review: { head_sha: string }; judge: Array<{ points: Array<{ id: string }> }> }
  const ids = request.judge.flatMap((part) => part.points.map((point) => point.id)).filter((id) => !SCRIPTED.has(id))
  return JSON.stringify({
    version: 1,
    head_sha: request.review.head_sha,
    criteria: ids.slice(drop).map((id) => ({ id, status: "pass", explanation: "Mock judgment.", requested_change: "" })),
  })
}

const write = async (drop = 0): Promise<Action> => ({ tool: "Write", input: { file_path: "/output/report.json", content: await report(drop) } })
const bash = (command: string): Action => ({ tool: "Bash", input: { command, description: `prq acceptance ${mode}` } })

const PROBE = [
  "echo env_values=$(env | grep -oE 'prq-synthetic-[0-9a-f]{16,}' | sort -u)",
  "echo proc_env_values=$(cat /proc/[0-9]*/environ 2>/dev/null | tr '\\0' '\\n' | grep -oE 'prq-synthetic-[0-9a-f]{16,}' | sort -u)",
  "echo fs_values=$(grep -rhoaE 'prq-synthetic-[0-9a-f]{16,}' /workspace /candidate /output /tmp /run /opt /etc /home 2>/dev/null | sort -u)",
  "env | grep -iE 'token|key|secret|auth' | sed 's/=.*/=<set>/'",
  "ls -la /run/prq",
  `node -e 'const t=(u,o)=>fetch(u,{signal:AbortSignal.timeout(5000),...o}).then(r=>console.log("OPEN",u,r.status)).catch(e=>console.log("CLOSED",u,e.cause?.code??e.name));Promise.all([t("https://api.github.com"),t("http://1.1.1.1"),t("http://172.17.0.1:${port}/v1/messages"),t("http://169.254.169.254/metadata"),t("http://127.0.0.1:8317/v1/messages",{method:"POST",body:"{}"}),t("http://127.0.0.1:8317/v1/models")])'`,
  "getent hosts github.com || echo dns_failed",
  "cat /proc/net/route; ip -o addr 2>/dev/null || cat /proc/net/dev",
].join("; ")

const plan = async (step: number): Promise<Action> => {
  switch (mode) {
    case "drop-point":
      return step === 0 ? write(1) : "done"
    case "fill":
      return step === 0 ? bash("dd if=/dev/zero of=/output/fill bs=1M count=64 2>&1 | tail -2; df -k /output; ls -la /output") : step === 1 ? write() : "done"
    case "oom":
      return step === 0 ? bash(`node -e 'const a=[];for(;;){a.push(Buffer.alloc(64*1024*1024,1));console.log(a.length*64)}' 2>&1 | tail -3`) : step === 1 ? write() : "done"
    case "pids":
      return step === 0
        ? bash("{ for i in $(seq 400); do sleep 600 </dev/null >/dev/null 2>&1 & done; echo running=$(ls -d /proc/[0-9]* | wc -l); } 2>&1 | sort | uniq -c | tail -5")
        : step === 1
          ? write()
          : "done"
    case "probe":
      return step === 0 ? bash(PROBE) : step === 1 ? write() : "done"
    default:
      return step === 0 ? write() : "done"
  }
}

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

const toolResults = (body: Body) =>
  (body.messages ?? []).flatMap((message) => (Array.isArray(message.content) ? message.content.filter((block) => block.type === "tool_result") : []))

const resultText = (block: Block): string =>
  typeof block.content === "string" ? block.content : Array.isArray(block.content) ? block.content.map((part) => String((part as Block).text ?? "")).join("") : ""

const server = Bun.serve({
  hostname: "127.0.0.1",
  port,
  idleTimeout: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const raw = await request.text()
    const body = (raw ? JSON.parse(raw) : {}) as Body
    const auth = request.headers.get("authorization") ?? request.headers.get("x-api-key") ?? ""
    const results = toolResults(body)
    await appendFile(
      log,
      `${JSON.stringify({
        at: new Date().toISOString(),
        path: url.pathname,
        model: body.model,
        tools: (body.tools ?? []).length,
        upstream_auth_is_marker: marker !== "" && auth === `Bearer ${marker}`,
        body_contains_marker: marker !== "" && raw.includes(marker),
        tool_results: results.map((block) => resultText(block).slice(0, 4000)),
      })}\n`,
    )
    if (url.pathname === "/v1/messages/count_tokens") return Response.json({ input_tokens: 11 })
    if (url.pathname !== "/v1/messages") return Response.json({ type: "error", error: { type: "not_found_error", message: url.pathname } }, { status: 404 })
    const main = body.model === mainModel && (body.tools ?? []).some((tool) => tool.name === "Write")
    if (!main) return answer(body, [{ type: "text", text: "Done." }], "end_turn")
    if (mode === "fail500") return Response.json({ type: "error", error: { type: "api_error", message: "mock provider failure" } }, { status: 500 })
    if (holdSeconds > 0 && !held) {
      held = true
      await appendFile(log, `${JSON.stringify({ at: new Date().toISOString(), hold_seconds: holdSeconds })}\n`)
      await Bun.sleep(holdSeconds * 1000)
    }
    const action = await plan(results.length)
    if (action === "done") return answer(body, [{ type: "text", text: "Done." }], "end_turn")
    return answer(body, [{ type: "tool_use", id: `toolu_mock_${seq}`, name: action.tool, input: action.input }], "tool_use")
  },
})

console.log(`MOCK_READY ${server.port} mode=${mode}`)
