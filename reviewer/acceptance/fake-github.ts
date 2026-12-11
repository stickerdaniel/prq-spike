const head = process.env.PRQ_HEAD_SHA!
const base = process.env.PRQ_BASE_SHA!
const description = process.env.PRQ_DESCRIPTION ?? ""
const comments: Array<{ id: number; body: string; user: { login: string; type: string }; issue_url: string }> = []
const issueUrl = "https://api.github.com/repos/owner/repo/issues/7"

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url)
    if (request.method === "GET" && pathname === "/repos/owner/repo/issues/comments/900") {
      return Response.json({ id: 900, body: "/review", user: { login: "maintainer", type: "User" }, issue_url: issueUrl })
    }
    if (pathname === "/repos/owner/repo/collaborators/maintainer/permission") return Response.json({ permission: "admin" })
    if (pathname === "/repos/owner/repo/pulls/7") {
      return Response.json({ number: 7, title: "Add the feature", body: description, user: { login: "contributor" }, head: { sha: head }, base: { sha: base, ref: "main" } })
    }
    if (request.method === "GET" && pathname === "/repos/owner/repo/issues/7/comments") return Response.json(comments)
    if (request.method === "POST" && pathname === "/repos/owner/repo/issues/7/comments") {
      const comment = { id: 1000 + comments.length, body: ((await request.json()) as { body: string }).body, user: { login: "github-actions[bot]", type: "Bot" }, issue_url: issueUrl }
      comments.push(comment)
      return Response.json(comment, { status: 201 })
    }
    if (pathname === "/state") return Response.json(comments)
    return Response.json({ message: "Not Found" }, { status: 404 })
  },
})

console.log(`GITHUB_READY ${server.port}`)
