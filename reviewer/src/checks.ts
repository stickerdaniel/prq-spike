import type { Handler, Handlers } from "./criteria.ts"

const HEADING = /^#{1,6}[ \t]+(.+?)[ \t#]*$/gm
const COMMENT = /<!--[\s\S]*?-->/g
const PLACEHOLDER_LINES = new Set(["", "-", "*", ">"])

export const sections = (body: string): ReadonlyMap<string, string> => {
  const text = body.replace(COMMENT, "")
  const headings = [...text.matchAll(HEADING)]
  const found = new Map<string, string>()
  headings.forEach((heading, i) => {
    const name = heading[1]!.trim().toLowerCase()
    const start = heading.index + heading[0].length
    const end = headings[i + 1]?.index ?? text.length
    if (!found.has(name)) found.set(name, text.slice(start, end))
  })
  return found
}

const hasContent = (text: string) => text.split(/\r?\n/).some((line) => !PLACEHOLDER_LINES.has(line.trim()))

const title = (name: string) => name.replace(/\b\w/g, (c) => c.toUpperCase())

const pass = (explanation: string) => ({ status: "pass", explanation, requested_change: "" }) as const
const fail = (explanation: string, requested_change: string) => ({ status: "fail", explanation, requested_change }) as const

const sectionFilled =
  (names: ReadonlyArray<string>, label: string): Handler =>
  (body) => {
    const found = sections(body)
    const shown = names.map((name) => `'## ${title(name)}'`).join(" or ")
    const name = names.find((n) => found.has(n))
    if (name === undefined) return fail(`The description has no ${shown} section.`, `Add a ${shown} section and fill it in.`)
    if (!hasContent(found.get(name)!)) {
      return fail(`The '## ${title(name)}' section only holds the template placeholder.`, `Replace the placeholder with ${label}.`)
    }
    return pass(`The '## ${title(name)}' section has content.`)
  }

const firstQuote = (text: string) => {
  const block: string[] = []
  for (const line of text.split(/\r?\n/)) {
    if (line.trimStart().startsWith(">")) block.push(line)
    else if (block.length > 0) break
  }
  return block
}

const promptFilled: Handler = (body) => {
  const section = sections(body).get("synthetic prompt")
  if (section === undefined) {
    return fail("The description has no '## Synthetic prompt' section.", "Add a '## Synthetic prompt' section with the request as a '> ...' quote.")
  }
  if (!firstQuote(section).some((line) => line.trimStart().slice(1).trim() !== "")) {
    return fail("The '## Synthetic prompt' section has no filled-in '> ...' quote line.", "Write the request a coding agent would need for this change after the '>'.")
  }
  return pass("The '## Synthetic prompt' section has a quoted prompt.")
}

export const handlers: Handlers = {
  summary_filled: sectionFilled(["summary", "solution"], "what the change does"),
  verification_filled: sectionFilled(["verification"], "how you checked the change"),
  prompt_filled: promptFilled,
}
