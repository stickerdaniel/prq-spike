import { expect, test } from "bun:test"
import { Effect, Exit } from "effect"
import { parseConfig } from "../src/config.ts"

const valid = `
agent = "claude"
model = "claude-review"

[upstream]
url = "http://127.0.0.1:8317"

[budget]
requests = 200
request_bytes = 8000000
response_bytes = 16000000
in_flight = 4
deadline_seconds = 900
`

const parse = (toml: string) => Effect.runSyncExit(parseConfig(toml))

// AI-written (Claude Opus 5.5 in Claude Code).
test("a complete config decodes", () => {
  const exit = parse(valid)
  expect(Exit.isSuccess(exit) && exit.value.budget.in_flight).toBe(4)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("an unknown key is rejected", () => {
  expect(Exit.isFailure(parse(`${valid}\nfallback = "runc"`))).toBe(true)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a zero budget is rejected", () => {
  expect(Exit.isFailure(parse(valid.replace("in_flight = 4", "in_flight = 0")))).toBe(true)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("an upstream that is not http is rejected", () => {
  expect(Exit.isFailure(parse(valid.replace("http://127.0.0.1:8317", "unix:///run/prq.sock")))).toBe(true)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("broken TOML is rejected", () => {
  expect(Exit.isFailure(parse("agent = "))).toBe(true)
})
