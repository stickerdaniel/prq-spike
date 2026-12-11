import type { Criteria } from "./criteria.ts"
import type { CriterionResult } from "./outcome.ts"
import type { Sha } from "./schema.ts"

export const MARKER = "<!-- pr-bot-report -->"
export const FAILED_START = "<!-- pr-bot-failed -->"
export const FAILED_END = "<!-- /pr-bot-failed -->"

export type ReviewComment = {
  readonly criteria: Criteria
  readonly results: ReadonlyArray<CriterionResult>
  readonly headSha: Sha
  readonly trustedSha: Sha
  readonly requestedBy: string
}

export type Score = (criteria: Criteria, results: ReadonlyArray<CriterionResult>) => number

export type RenderReview = (comment: ReviewComment) => string

export type RenderFailure = (previousBody: string | undefined, runUrl: string) => string

const ICONS = { pass: "✅", fail: "❌", "n/a": "➖" } as const
const MAX_TEXT = 1_000
export const MAX_COMMENT = 65_000
const FAILED_NOTE = (runUrl: string, kept: boolean) =>
  `> ⚠️ **The latest review failed.** See the [run log](${runUrl}).${kept ? " The bot's previous comment is kept below." : ""}`

const escapeMarkdown = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\\`*_[\]()!#|~]/g, "\\$&")
    .replace(/@(?=[\w-])/g, "@\u200b")

export const inline = (text: string) => {
  const flat = text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").split(/\s+/).filter(Boolean).join(" ")
  const safe = flat
    .split(/(`[^`]+`)/)
    .map((part, index) => (index % 2 === 1 ? part.replaceAll("<!--", "<\u200b!--") : escapeMarkdown(part)))
    .join("")
  return safe.length > MAX_TEXT ? `${safe.slice(0, MAX_TEXT - 1)}\u2026` : safe
}

const byId = (results: ReadonlyArray<CriterionResult>) => new Map(results.map((result) => [result.id, result]))

export const score: Score = (criteria, results) => {
  const found = byId(results)
  const share = 100 / criteria.parts.length
  let total = 0
  for (const part of criteria.parts) {
    const applicable = part.points.filter((point) => found.get(point.id)?.status !== "n/a")
    if (applicable.length === 0) total += share
    else total += (share * applicable.filter((point) => found.get(point.id)?.status === "pass").length) / applicable.length
  }
  return Math.round(total)
}

export const renderReview: RenderReview = ({ criteria, results, headSha, trustedSha, requestedBy }) => {
  const found = byId(results)
  const missing = criteria.parts.flatMap((part) => part.points).filter((point) => !found.has(point.id))
  if (missing.length > 0) throw new Error(`no result for ${missing.map((point) => point.id).join(", ")}`)
  const status = (id: string) => found.get(id)!.status
  const failed = criteria.parts.some((part) => part.points.some((point) => status(point.id) === "fail"))

  const rows = criteria.parts.flatMap((part) => {
    const applicable = part.points.filter((point) => status(point.id) !== "n/a")
    const passed = applicable.filter((point) => status(point.id) === "pass").length
    const tally = applicable.length > 0 ? ` (${passed}/${applicable.length})` : ""
    return part.points.map((point, i) => `| ${i === 0 ? `**${part.title}**${tally}` : ""} | ${point.label} | ${ICONS[status(point.id)]} |`)
  })

  const fixes = criteria.parts.flatMap((part) => {
    const items = part.points
      .filter((point) => status(point.id) === "fail")
      .map((point) => {
        const result = found.get(point.id)!
        const change = inline(result.requested_change)
        return `- [ ] **${point.label}:** ${inline(result.explanation)}${change ? `\n  - Suggested: ${change}` : ""}`
      })
    return items.length > 0 ? [`\n**${part.title}**\n\n${items.join("\n")}`] : []
  })

  const body = [
    MARKER,
    `## 🤖 PR review: ${score(criteria, results)}/100 · ${failed ? "Changes requested" : "Ready for human review"}`,
    "",
    `Reviewed commit \`${headSha.slice(0, 7)}\` · requested by \`${inline(requestedBy)}\``,
    `Rules from commit \`${trustedSha.slice(0, 7)}\``,
    "",
    "| Part | Point | Result |",
    "|---|---|:-:|",
    ...rows,
    fixes.length > 0 ? `\n### What to fix\n${fixes.join("\n")}` : "",
    "---",
    "<sub>This bot only advises. A maintainer decides whether to merge. After you push a fix, ask a maintainer to comment <code>/review</code> again.</sub>",
    "",
  ].join("\n")
  return body.length > MAX_COMMENT ? `${body.slice(0, MAX_COMMENT)}\n\n\u2026\n` : body
}

const FAILED_BLOCK = new RegExp(`${FAILED_START}[\\s\\S]*?${FAILED_END}\\n*`, "g")

const content = (body: string) => {
  const text = body.replaceAll(MARKER, "").replace(FAILED_BLOCK, "")
  return text.trim() === "" ? "" : `${text.replace(/^\n+|\n+$/g, "")}\n`
}

export const renderFailure: RenderFailure = (previousBody, runUrl) => {
  const kept = content(previousBody ?? "")
  return `${[MARKER, `${FAILED_START}\n${FAILED_NOTE(runUrl, kept !== "")}\n${FAILED_END}\n`, kept].join("\n").replace(/\n+$/, "")}\n`
}
