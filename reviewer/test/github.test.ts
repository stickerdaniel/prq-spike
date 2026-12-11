import { afterAll, expect, test } from "bun:test"
import { Effect, Exit } from "effect"
import { type CommentWithPermission, authorize } from "../src/forge/Forge.ts"
import { makeGitHub } from "../src/forge/github.ts"
import comment from "./fixtures/github/comment.json"
import comments from "./fixtures/github/comments-1415.json"
import permissionAdmin from "./fixtures/github/permission-stickerdaniel.json"
import permissionRead from "./fixtures/github/permission-octocat.json"
import pull from "./fixtures/github/pull-1415.json"

const repo = { owner: "stickerdaniel", name: "linkedin-mcp-server" }
const prefix = "/repos/stickerdaniel/linkedin-mcp-server"
type Route = (request: Request, body: string) => Response | undefined
let route: Route = () => undefined
const requests: Array<{ method: string; path: string; authorization: string | null; body: string }> = []

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const body = await request.text()
    const url = new URL(request.url)
    requests.push({ method: request.method, path: url.pathname + url.search, authorization: request.headers.get("authorization"), body })
    return route(request, body) ?? Response.json({ message: "Not Found" }, { status: 404 })
  },
})
afterAll(() => server.stop(true))
const base = `http://127.0.0.1:${server.port}`
const github = makeGitHub({ token: "test-token", apiBase: base })
const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromiseExit(effect)

const at = (path: string, respond: () => Response): Route => (request) => {
  const url = new URL(request.url)
  return url.pathname + url.search === path ? respond() : undefined
}
const either = (...routes: Route[]): Route => (request, body) => routes.map((r) => r(request, body)).find(Boolean)

// AI-written (Claude Opus 5.5 in Claude Code).
test("a pull request reads head, base and author from the recorded response", async () => {
  route = at(`${prefix}/pulls/1415`, () => Response.json(pull))
  const exit = await run(github.pullRequest(repo, 1415))
  expect(Exit.isSuccess(exit) && exit.value).toMatchObject({
    number: 1415,
    author: "stickerdaniel",
    headSha: "6fd208b0d9338621cfcc6f903fa3fe02bd68329f",
    baseSha: "e00e74e6d9ca01744a264e5a7c22e59cbc7a6029",
    baseRef: "main",
  })
  expect(requests.at(-1)?.authorization).toBe("Bearer test-token")
})

const human = { ...comment, body: "/review", user: { ...comment.user, login: "stickerdaniel", type: "User" } }

// AI-written (Claude Opus 5.5 in Claude Code).
test("a comment carries its author's repository permission", async () => {
  route = either(
    at(`${prefix}/issues/comments/${comment.id}`, () => Response.json(human)),
    at(`${prefix}/collaborators/stickerdaniel/permission`, () => Response.json(permissionAdmin)),
  )
  const exit = await run(github.comment(repo, String(comment.id)))
  expect(Exit.isSuccess(exit) && exit.value).toMatchObject({ author: "stickerdaniel", permission: "admin", issueNumber: 1415, authorIsBot: false })
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a user GitHub does not know as a collaborator has no permission", async () => {
  route = at(`${prefix}/issues/comments/${comment.id}`, () => Response.json(comment))
  const exit = await run(github.comment(repo, String(comment.id)))
  expect(Exit.isSuccess(exit) && exit.value.permission).toBe("none")
})

const asked = (over: Partial<CommentWithPermission>): CommentWithPermission => ({
  id: "1", body: "/review", author: "a", authorIsBot: false, issueNumber: 1415, permission: "write", ...over,
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("only an exact command from a writer on this pull request authorizes a review", () => {
  expect(authorize(asked({}), 1415)).toBe(true)
  expect(authorize(asked({ body: "  /review  \nplease" }), 1415)).toBe(true)
  expect(authorize(asked({ permission: "maintain" }), 1415)).toBe(true)
  expect(authorize(asked({ body: "/reviewer" }), 1415)).toBe(false)
  expect(authorize(asked({ body: "/review now" }), 1415)).toBe(false)
  expect(authorize(asked({ body: "please /review" }), 1415)).toBe(false)
  expect(authorize(asked({ permission: "triage" }), 1415)).toBe(false)
  expect(authorize(asked({ permission: (permissionRead as { permission: "read" }).permission }), 1415)).toBe(false)
  expect(authorize(asked({ issueNumber: 1416 }), 1415)).toBe(false)
  expect(authorize(asked({ authorIsBot: true }), 1415)).toBe(false)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("comment pages stop when a page repeats", async () => {
  const page = `${prefix}/issues/1415/comments?per_page=100`
  const second = `${prefix}/issues/1415/comments?per_page=100&page=2`
  route = either(
    at(page, () => Response.json(comments, { headers: { link: `<${base}${second}>; rel="next"` } })),
    at(second, () => Response.json(comments, { headers: { link: `<${base}${page}>; rel="next"` } })),
  )
  requests.length = 0
  const exit = await run(github.comments(repo, 1415))
  expect(Exit.isSuccess(exit) && exit.value.map((c) => c.id)).toEqual(comments.map((c) => String(c.id)))
  expect(requests.length).toBeLessThanOrEqual(2)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a server error names the operation and status", async () => {
  route = at(`${prefix}/pulls/1415`, () => Response.json({ message: "boom" }, { status: 502 }))
  const exit = await run(github.pullRequest(repo, 1415))
  expect(Exit.isFailure(exit) && String(exit.cause)).toContain("502")
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a body that is not JSON is an error, not a crash", async () => {
  route = at(`${prefix}/pulls/1415`, () => new Response("<html>", { status: 200 }))
  expect(Exit.isFailure(await run(github.pullRequest(repo, 1415)))).toBe(true)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a malformed head sha is rejected", async () => {
  route = at(`${prefix}/pulls/1415`, () => Response.json({ ...pull, head: { ...pull.head, sha: "6fd208b" } }))
  expect(Exit.isFailure(await run(github.pullRequest(repo, 1415)))).toBe(true)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("creating and updating a comment send the body", async () => {
  route = either(
    (request) => (request.method === "POST" ? Response.json({ ...human, body: "hello" }, { status: 201 }) : undefined),
    (request) => (request.method === "PATCH" ? Response.json({ ...human, body: "again" }) : undefined),
  )
  requests.length = 0
  await run(github.createComment(repo, 1415, "hello"))
  await run(github.updateComment(repo, "77", "again"))
  expect(requests.map((r) => [r.method, r.path, JSON.parse(r.body).body])).toEqual([
    ["POST", `${prefix}/issues/1415/comments`, "hello"],
    ["PATCH", `${prefix}/issues/comments/77`, "again"],
  ])
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("empty pages that link to each other end the listing", async () => {
  const page = `${prefix}/issues/1415/comments?per_page=100`
  const second = `${prefix}/issues/1415/comments?per_page=100&page=2`
  route = either(
    at(page, () => Response.json([], { headers: { link: `<${base}${second}>; rel="next"` } })),
    at(second, () => Response.json([], { headers: { link: `<${base}${page}>; rel="next"` } })),
  )
  requests.length = 0
  const exit = await run(github.comments(repo, 1415))
  expect(Exit.isSuccess(exit) && exit.value).toEqual([])
  expect(requests.length).toBe(2)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a failing permission lookup is an error, not a missing permission", async () => {
  route = either(
    at(`${prefix}/issues/comments/${comment.id}`, () => Response.json(human)),
    at(`${prefix}/collaborators/stickerdaniel/permission`, () => Response.json({ message: "down" }, { status: 503 })),
  )
  expect(Exit.isFailure(await run(github.comment(repo, String(comment.id))))).toBe(true)
})
