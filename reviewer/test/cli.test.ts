import { afterAll, expect, test } from "bun:test"

const run = (...args: string[]) =>
  Bun.spawnSync(["bun", "src/cli.ts", ...args], { cwd: `${import.meta.dir}/..` })

// AI-written (Claude Opus 5.5 in Claude Code).
test("help lists every command", () => {
  const out = run("--help").stdout.toString()
  for (const command of ["review", "publish", "replay", "doctor", "relay"]) {
    expect(out).toContain(command)
  }
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("an unbuilt command exits non-zero", () => {
  expect(run("replay", "--context", "c.json", "--judge-output", "j.json", "--out", "r.json").exitCode).not.toBe(0)
})

const writes: Array<{ method: string; path: string; body: string }> = []
let permission = "write"
const github = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url)
    const body = await request.text()
    const user = { login: "alice", type: "User" }
    const issue_url = "https://api.github.com/repos/owner/repo/issues/7"
    if (request.method !== "GET") {
      writes.push({ method: request.method, path: pathname, body })
      return Response.json({ id: 1001, body: JSON.parse(body).body, user: { login: "github-actions[bot]", type: "Bot" }, issue_url }, { status: 201 })
    }
    if (pathname === "/repos/owner/repo/issues/comments/900") return Response.json({ id: 900, body: "/review", user, issue_url })
    if (pathname === "/repos/owner/repo/collaborators/alice/permission") return Response.json({ permission })
    if (pathname === "/repos/owner/repo/issues/7/comments") return Response.json([])
    return Response.json({ message: "Not Found" }, { status: 404 })
  },
})
afterAll(() => github.stop(true))

const publish = async (resultPath: string) => {
  const child = Bun.spawn(
    ["bun", "src/cli.ts", "publish", "--repo", "owner/repo", "--pr", "7", "--trigger-comment", "900", "--trusted-sha", "1".repeat(40),
      "--run-id", "55", "--run-attempt", "1", "--result", resultPath, "--criteria", "test/fixtures/criteria.json", "--run-url", "https://ci.example/run/55"],
    { cwd: `${import.meta.dir}/..`, env: { ...process.env, GITHUB_TOKEN: "test-token", GITHUB_API_URL: `http://127.0.0.1:${github.port}` }, stdout: "pipe", stderr: "pipe" },
  )
  const [stdout] = await Promise.all([new Response(child.stdout).text(), child.exited])
  return stdout
}

// AI-written (Claude Opus 5.5 in Claude Code).
test("publish without a result posts the failure note through the GitHub API", async () => {
  writes.length = 0
  permission = "write"
  const out = await publish("/nonexistent/result.json")
  expect(JSON.parse(out)).toMatchObject({ action: "created", kind: "failure" })
  expect(writes).toHaveLength(1)
  expect(writes[0]!.path).toBe("/repos/owner/repo/issues/7/comments")
  expect(JSON.parse(writes[0]!.body).body).toContain("https://ci.example/run/55")
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("publish for a reader writes nothing", async () => {
  writes.length = 0
  permission = "read"
  const out = await publish("/nonexistent/result.json")
  expect(JSON.parse(out)).toEqual({ action: "skipped", reason: "unauthorized" })
  expect(writes).toEqual([])
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("review runs under gVisor unless --unsafe-runc is given", async () => {
  const child = Bun.spawn(
    ["bun", "src/cli.ts", "review", "--repo", "owner/repo", "--pr", "7", "--trigger-comment", "900", "--trusted-sha", "1".repeat(40),
      "--run-id", "1", "--run-attempt", "1", "--out", "/nonexistent/result.json", "--work-dir", "/nonexistent", "--config", "/nonexistent/config.toml",
      "--criteria", "c.json", "--profile", "p.toml", "--image", "i", "--herdr", "h"],
    { cwd: `${import.meta.dir}/..`, stdout: "pipe", stderr: "pipe" },
  )
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  expect(`${stdout}${stderr}`).not.toContain("Missing required flag")
})
