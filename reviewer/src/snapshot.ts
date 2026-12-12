import { chmod, mkdir, stat, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { Data, Effect } from "effect"

export class SnapshotError extends Data.TaggedError("SnapshotError")<{
  readonly reason: "stale_head" | "unsupported_snapshot" | "git_failed"
  readonly detail: string
}> {
  override get message() {
    return `${this.reason}: ${this.detail}`
  }
}

export type Omitted = { readonly path: string; readonly kind: "symlink" | "gitlink" | "lfs_pointer" }

export type Bounds = { readonly maxFiles: number; readonly maxBytes: number }

export type Snapshot = { readonly files: number; readonly bytes: number; readonly omitted: ReadonlyArray<Omitted> }

type Entry = { readonly mode: string; readonly type: string; readonly oid: string; readonly size: number; readonly path: string }

const LFS = Buffer.from("version https://git-lfs.github.com/spec/v1")

export const git = (repo: string, args: ReadonlyArray<string>, stdin?: Uint8Array) =>
  Effect.tryPromise({
    try: async () => {
      const child = Bun.spawn(["git", "-C", repo, ...args], { stdin: stdin ?? "ignore", stdout: "pipe", stderr: "pipe" })
      const [out, err, code] = await Promise.all([new Response(child.stdout).arrayBuffer(), new Response(child.stderr).text(), child.exited])
      if (code !== 0) throw new Error(`git ${args[0]}: ${err.slice(0, 300)}`)
      return Buffer.from(out)
    },
    catch: (error) => new SnapshotError({ reason: "git_failed", detail: error instanceof Error ? error.message : String(error) }),
  })

const unsupported = (detail: string) => new SnapshotError({ reason: "unsupported_snapshot", detail })

const safe = (path: string) =>
  path !== "" && !path.startsWith("/") && path.split("/").every((part) => part !== "" && part !== "." && part !== ".." && part.toLowerCase() !== ".git")

const tree = (repo: string, sha: string) =>
  git(repo, ["ls-tree", "-r", "-l", "-z", "--full-tree", sha]).pipe(
    Effect.map((out) =>
      out
        .toString("utf8")
        .split("\0")
        .filter(Boolean)
        .map((line): Entry => {
          const tab = line.indexOf("\t")
          const [mode, type, oid, size] = line.slice(0, tab).split(/ +/) as [string, string, string, string]
          return { mode, type, oid, size: Number(size), path: line.slice(tab + 1) }
        }),
    ),
  )

const readBlobs = (repo: string, oids: ReadonlyArray<string>) =>
  git(repo, ["cat-file", "--batch"], Buffer.from(oids.map((oid) => `${oid}\n`).join(""))).pipe(
    Effect.flatMap((out) => {
      const blobs = new Map<string, Buffer>()
      let at = 0
      for (const oid of oids) {
        const newline = out.indexOf(10, at)
        const [gotOid, type, size] = out.subarray(at, newline).toString("utf8").split(" ")
        const length = Number(size)
        if (gotOid !== oid || type !== "blob" || !Number.isSafeInteger(length)) {
          return Effect.fail(new SnapshotError({ reason: "git_failed", detail: `cat-file returned ${gotOid} ${type} for ${oid}` }))
        }
        blobs.set(oid, out.subarray(newline + 1, newline + 1 + length))
        at = newline + 1 + length + 1
      }
      return Effect.succeed(blobs)
    }),
  )

const caseInsensitive = (dir: string) =>
  Effect.promise(async () => {
    await mkdir(dir, { recursive: true })
    const probe = join(dir, `.Case-${process.pid}`)
    await writeFile(probe, "")
    const folded = await stat(join(dir, `.case-${process.pid}`)).then(() => true, () => false)
    await Bun.file(probe).delete()
    return folded
  })

export const verifyHead = (repo: string, ref: string, expected: string) =>
  git(repo, ["rev-parse", "--verify", `${ref}^{commit}`]).pipe(
    Effect.map((out) => out.toString("utf8").trim()),
    Effect.filterOrFail(
      (sha) => sha === expected,
      (sha) => new SnapshotError({ reason: "stale_head", detail: `${ref} is ${sha}, the pull request says ${expected}` }),
    ),
  )

const changedUnsupported = (repo: string, mergeBase: string, head: string, lfsHeads: ReadonlySet<string>) =>
  git(repo, ["diff", "--raw", "-z", "--no-renames", mergeBase, head]).pipe(
    Effect.map((out) => {
      const parts = out.toString("utf8").split("\0").filter(Boolean)
      const paths: string[] = []
      for (let i = 0; i < parts.length; i += 2) {
        const [oldMode, newMode] = parts[i]!.slice(1).split(" ") as [string, string]
        const path = parts[i + 1]!
        if (oldMode === "160000" || newMode === "160000" || lfsHeads.has(path)) paths.push(path)
      }
      return paths
    }),
  )

export const materialize = (repo: string, head: string, mergeBase: string, target: string, bounds: Bounds) =>
  Effect.gen(function* () {
    const entries = yield* tree(repo, head)
    const unsafe = entries.find((entry) => !safe(entry.path))
    if (unsafe) return yield* unsupported(`unsafe path ${JSON.stringify(unsafe.path)}`)

    const files = entries.filter((entry) => entry.mode === "100644" || entry.mode === "100755")
    if (files.length > bounds.maxFiles) return yield* unsupported(`${files.length} files exceed ${bounds.maxFiles}`)
    if (yield* caseInsensitive(target)) {
      const lower = new Set<string>()
      for (const entry of files) {
        const key = entry.path.toLowerCase()
        if (lower.has(key)) return yield* unsupported(`${entry.path} collides with another path on a case-insensitive work directory`)
        lower.add(key)
      }
    }

    const sizes = new Map(files.map((entry) => [entry.oid, entry.size]))
    const bytes = [...sizes.values()].reduce((sum, size) => sum + size, 0)
    if (bytes > bounds.maxBytes) return yield* unsupported(`${bytes} bytes exceed ${bounds.maxBytes}`)
    const blobs = yield* readBlobs(repo, [...sizes.keys()])

    const lfs = new Set(files.filter((entry) => blobs.get(entry.oid)!.subarray(0, LFS.length).equals(LFS)).map((entry) => entry.path))
    const changed = yield* changedUnsupported(repo, mergeBase, head, lfs)
    if (changed.length > 0) return yield* unsupported(`the diff changes content the judge cannot read: ${changed.join(", ")}`)

    yield* Effect.promise(async () => {
      for (const entry of files) {
        const path = join(target, entry.path)
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, blobs.get(entry.oid)!, { flag: "wx" })
        if (entry.mode === "100755") await chmod(path, 0o755)
      }
    })

    const omitted: Omitted[] = entries.flatMap((entry): Omitted[] => {
      if (entry.mode === "120000") return [{ path: entry.path, kind: "symlink" }]
      if (entry.mode === "160000") return [{ path: entry.path, kind: "gitlink" }]
      if (lfs.has(entry.path)) return [{ path: entry.path, kind: "lfs_pointer" }]
      return []
    })
    return { files: files.length, bytes, omitted } satisfies Snapshot
  })

export const checkoutTrusted = (repo: string, sha: string, target: string) =>
  Effect.gen(function* () {
    yield* Effect.promise(() => mkdir(target, { recursive: true }))
    yield* git(target, ["init", "--quiet"])
    yield* git(target, ["fetch", "--quiet", "--depth", "1", `file://${resolve(repo)}`, sha])
    yield* git(target, ["-c", "advice.detachedHead=false", "checkout", "--quiet", "--detach", "FETCH_HEAD"])
    yield* verifyHead(target, "HEAD", sha)
  })
