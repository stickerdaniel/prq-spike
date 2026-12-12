import { afterAll, beforeAll, expect, test } from "bun:test"
import { lstat, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Exit } from "effect"
import { SnapshotError, checkoutTrusted, materialize, verifyHead } from "../src/snapshot.ts"

const root = await mkdtemp(join(tmpdir(), "prq-snapshot-"))
const repo = join(root, "repo")
afterAll(() => rm(root, { recursive: true, force: true }))

const sh = (cmd: string, cwd = repo) => {
  const result = Bun.spawnSync(["sh", "-c", cmd], { cwd, env: { PATH: process.env.PATH ?? "", HOME: root, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } })
  if (result.exitCode !== 0) throw new Error(`${cmd}: ${result.stderr}`)
  return result.stdout.toString().trim()
}

const LFS_POINTER = "version https://git-lfs.github.com/spec/v1\noid sha256:4d7a214614ab2935c943f9e0ff69d22eadbb8f32b1258daaa5e2ca24d17e2393\nsize 12345\n"
let base = ""
let head = ""
const bounds = { maxFiles: 1000, maxBytes: 1_000_000 }

beforeAll(() => {
  sh(`mkdir -p ${repo}`, root)
  sh("git init -q && git config core.symlinks true")
  sh("printf 'one\\n' > a.txt && printf '#!/bin/sh\\n' > run.sh && chmod +x run.sh")
  sh("printf 'ignored export-ignore\\nsubst.txt export-subst\\n' > .gitattributes && printf 'ignored\\n' > ignored && printf '%s\\n' '$Format:%H$' > subst.txt")
  sh(`printf '${LFS_POINTER.replace(/\n/g, "\\n")}' > model.bin`)
  sh("git add -A && git update-index --add --cacheinfo 160000,1111111111111111111111111111111111111111,vendor/lib && git commit -qm base")
  base = sh("git rev-parse HEAD")
  sh("ln -s a.txt link && printf 'two\\n' >> a.txt && git add a.txt link && git commit -qm head")
  head = sh("git rev-parse HEAD")
})

const run = <A>(effect: Effect.Effect<A, SnapshotError>) => Effect.runPromiseExit(effect)
const reason = (exit: Exit.Exit<unknown, SnapshotError>) =>
  Exit.isFailure(exit) ? (exit.cause.reasons.find((r) => r._tag === "Fail") as { error: SnapshotError } | undefined)?.error.reason : "ok"

// AI-written (Claude Opus 5.5 in Claude Code).
test("regular files arrive byte for byte with their mode, unlike git archive", async () => {
  const target = join(root, "head-1")
  const exit = await run(materialize(repo, head, base, target, bounds))
  expect(reason(exit)).toBe("ok")
  expect(await readFile(join(target, "a.txt"), "utf8")).toBe("one\ntwo\n")
  expect(await readFile(join(target, "ignored"), "utf8")).toBe("ignored\n")
  expect(await readFile(join(target, "subst.txt"), "utf8")).toBe("$Format:%H$\n")
  expect((await stat(join(target, "run.sh"))).mode & 0o111).not.toBe(0)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("symlinks, gitlinks and LFS pointers are listed, symlinks are not materialized", async () => {
  const target = join(root, "head-2")
  const exit = await run(materialize(repo, head, base, target, bounds))
  expect(Exit.isSuccess(exit) && [...exit.value.omitted].sort((a, b) => a.path.localeCompare(b.path))).toEqual([
    { path: "link", kind: "symlink" },
    { path: "model.bin", kind: "lfs_pointer" },
    { path: "vendor/lib", kind: "gitlink" },
  ])
  expect(await lstat(join(target, "link")).catch(() => undefined)).toBeUndefined()
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a diff that changes a gitlink is unsupported", async () => {
  sh("git update-index --cacheinfo 160000,2222222222222222222222222222222222222222,vendor/lib && git commit -qm bump")
  const bumped = sh("git rev-parse HEAD")
  expect(reason(await run(materialize(repo, bumped, head, join(root, "head-3"), bounds)))).toBe("unsupported_snapshot")
  sh(`git reset -q --hard ${head}`)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a diff that changes an LFS pointer is unsupported", async () => {
  sh(`printf '${LFS_POINTER.replace("12345", "999").replace(/\n/g, "\\n")}' > model.bin && git commit -qam lfs`)
  const changed = sh("git rev-parse HEAD")
  expect(reason(await run(materialize(repo, changed, head, join(root, "head-4"), bounds)))).toBe("unsupported_snapshot")
  sh(`git reset -q --hard ${head}`)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a tree beyond the bounds is unsupported", async () => {
  expect(reason(await run(materialize(repo, head, base, join(root, "head-5"), { maxFiles: 2, maxBytes: 1_000_000 })))).toBe("unsupported_snapshot")
  expect(reason(await run(materialize(repo, head, base, join(root, "head-6"), { maxFiles: 1000, maxBytes: 10 })))).toBe("unsupported_snapshot")
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a casefold pair is either both materialized or unsupported, never one silently", async () => {
  sh("printf 'upper\\n' > README && printf 'lower\\n' > readme.tmp && git add README && git commit -qm upper")
  const blob = sh("git hash-object -w readme.tmp")
  sh(`git update-index --add --cacheinfo 100644,${blob},readme && git commit -qm lower && rm readme.tmp`)
  const pair = sh("git rev-parse HEAD")
  const target = join(root, "head-7")
  const exit = await run(materialize(repo, pair, head, target, bounds))
  if (reason(exit) === "ok") {
    expect(await readFile(join(target, "README"), "utf8")).toBe("upper\n")
    expect(await readFile(join(target, "readme"), "utf8")).toBe("lower\n")
  } else {
    expect(reason(exit)).toBe("unsupported_snapshot")
  }
  sh(`git reset -q --hard ${head}`)
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a fetched head that differs from the API head is stale", async () => {
  expect(reason(await run(verifyHead(repo, head, base)))).toBe("stale_head")
  expect(reason(await run(verifyHead(repo, head, head)))).toBe("ok")
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("the trusted checkout is a self-contained repository at the trusted revision", async () => {
  const target = join(root, "trusted")
  expect(reason(await run(checkoutTrusted(repo, base, target)))).toBe("ok")
  expect(await readFile(join(target, "a.txt"), "utf8")).toBe("one\n")
  expect(sh("git rev-parse HEAD", target)).toBe(base)
  expect(await readFile(join(target, ".git/objects/info/alternates"), "utf8").catch(() => "none")).toBe("none")
})

// AI-written (Claude Opus 5.5 in Claude Code).
test("a trusted repository given as a relative path checks out like an absolute one", async () => {
  const cwd = process.cwd()
  process.chdir(root)
  try {
    expect(reason(await run(checkoutTrusted("repo", base, join(root, "trusted-relative"))))).toBe("ok")
  } finally {
    process.chdir(cwd)
  }
  expect(sh("git rev-parse HEAD", join(root, "trusted-relative"))).toBe(base)
})

for (const name of ["..", ".git", ".GIT"]) {
  // AI-written (Claude Opus 5.5 in Claude Code).
  test(`a tree entry named ${name} is unsupported and writes nothing outside the target`, async () => {
    const blob = sh("printf 'escape\\n' | git hash-object -w --stdin")
    const tree = sh(`printf '100644 blob ${blob}\\t${name}\\n' | git mktree`)
    const commit = sh(`git commit-tree ${tree} -m evil`)
    const target = join(root, `evil-${name.length}-${name.charCodeAt(1)}`)
    expect(reason(await run(materialize(repo, commit, commit, target, bounds)))).toBe("unsupported_snapshot")
    expect(await readFile(join(root, ".."), "utf8").catch(() => "absent")).toBe("absent")
  })
}
