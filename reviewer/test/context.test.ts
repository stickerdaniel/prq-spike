import { expect, test } from "bun:test"
import { Effect, Exit } from "effect"
import { buildRequest, descriptionDigest, encodeRequest, type PullRequestFacts, ReviewRequest } from "../src/context.ts"
import { dispatch, type Handlers, loadCriteria } from "../src/criteria.ts"
import { decodeStrict, type Sha } from "../src/schema.ts"

const criteria = Effect.runSync(loadCriteria(await Bun.file(`${import.meta.dir}/fixtures/criteria.json`).text()))
const stub: Handlers = { summary_filled: () => ({ status: "pass", explanation: "ok", requested_change: "" }) }
const sha = (digit: string) => digit.repeat(40) as Sha
const names = ["1415", "1480", "1521", "1530", "1561"]
const messages = await Promise.all(names.map((n) => Bun.file(`${import.meta.dir}/fixtures/messages/linkedin-mcp-server-pr${n}.md`).text()))

const facts = (description: string): PullRequestFacts => ({
  repository: "owner/repo",
  pr: 7,
  review: { trusted_sha: sha("1"), base_sha: sha("2"), merge_base: sha("3"), head_sha: sha("4") },
  title: "A change",
  description,
  commits: [{ sha: sha("4"), message: "feat: x" }],
  linked_issues: [],
  diff: "diff --git a/x b/x\n",
  omitted: [{ path: "vendor/lib", kind: "gitlink" }],
})

const build = (description: string) => {
  const { scripted, judged } = dispatch(criteria, stub, description)
  return buildRequest(facts(description), judged, scripted)
}
const decode = (json: string) => Effect.runSyncExit(decodeStrict(ReviewRequest, "request.json")(JSON.parse(json)))

// AI-written (Claude Opus 5.5 in Claude Code).
test("each baseline message becomes a request that decodes strictly and keeps the description byte for byte", () => {
  for (const message of messages) {
    const decoded = decode(encodeRequest(build(message)))
    expect(Exit.isSuccess(decoded)).toBe(true)
    if (Exit.isSuccess(decoded)) expect(decoded.value.description).toBe(message)
  }
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("the request carries the digest of exactly the description it holds", () => {
  const request = build(messages[0]!)
  expect(request.review.description_sha256).toBe(new Bun.CryptoHasher("sha256").update(messages[0]!).digest("hex"))
  expect(descriptionDigest(`${messages[0]!} `)).not.toBe(request.review.description_sha256)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("the judge gets only the points no handler answered", () => {
  const request = build(messages[0]!)
  const judged = request.judge.flatMap((part) => part.points.map((point) => point.id))
  expect(judged).toHaveLength(11)
  expect(judged).not.toContain("summary_filled")
  expect(request.scripted.map((result) => result.id)).toEqual(["summary_filled"])
})

