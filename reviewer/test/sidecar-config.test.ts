import { expect, test } from "bun:test"
import { sidecarConfig } from "../src/sidecar.ts"

// AI-written (Claude Opus 5.5 in Claude Code).
test("a quote in the credential cannot break out of its YAML string", () => {
  const config = sidecarConfig({ port: 8317, clientKey: "k", credential: 'a"\nrequest-retry: 9', alias: "x", upstreamModel: "y", authDir: "/tmp/prq-auth" })
  expect(config.split("\n").filter((line) => line.includes("request-retry"))).toEqual(["    request-retry: 0", '        - api-key: "a\\"\\nrequest-retry: 9"'])
})
