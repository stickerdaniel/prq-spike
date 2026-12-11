import { Effect } from "effect"
import type { Commit } from "./context.ts"
import type { Sha } from "./schema.ts"
import { git, SnapshotError, verifyHead } from "./snapshot.ts"

export const fetchPullRequest = (repo: string, headRef: string, head: Sha, base: Sha) =>
  Effect.gen(function* () {
    yield* git(repo, ["fetch", "--quiet", "--no-tags", "origin", `+${headRef}:refs/prq/head`, base])
    yield* verifyHead(repo, "refs/prq/head", head)
    yield* git(repo, ["cat-file", "-e", `${base}^{commit}`])
    const mergeBase = (yield* git(repo, ["merge-base", base, head])).toString("utf8").trim()
    if (!/^[0-9a-f]{40}$/.test(mergeBase)) {
      return yield* new SnapshotError({ reason: "unsupported_snapshot", detail: `no merge base for ${base} and ${head}` })
    }
    return mergeBase as Sha
  })

export const commits = (repo: string, mergeBase: Sha, head: Sha) =>
  git(repo, ["log", "-z", "--reverse", "--format=%H%x00%B", `${mergeBase}..${head}`]).pipe(
    Effect.map((out): ReadonlyArray<typeof Commit.Type> => {
      const parts = out.toString("utf8").split("\0")
      const list: Array<typeof Commit.Type> = []
      for (let i = 0; i + 1 < parts.length; i += 2) {
        list.push({ sha: parts[i]!.trim() as Sha, message: parts[i + 1]!.replace(/\n+$/, "") })
      }
      return list
    }),
  )

export const diff = (repo: string, mergeBase: Sha, head: Sha, maxBytes: number) =>
  git(repo, ["diff", "--no-color", "--no-ext-diff", "--no-textconv", mergeBase, head]).pipe(
    Effect.map((out) =>
      out.length > maxBytes ? `${out.subarray(0, maxBytes).toString("utf8")}\n[diff cut at ${maxBytes} of ${out.length} bytes]\n` : out.toString("utf8"),
    ),
  )
