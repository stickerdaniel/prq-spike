import { constants } from "node:fs"
import { open } from "node:fs/promises"
import { Data, Duration, Effect, Schema } from "effect"
import type { ReviewRequest } from "./context.ts"
import { CriterionResult } from "./outcome.ts"
import { Sha } from "./schema.ts"

export const Report = Schema.Struct({
  version: Schema.Literal(1),
  head_sha: Sha,
  criteria: Schema.Array(CriterionResult),
})
export type Report = typeof Report.Type

export type ReportLimits = { readonly maxBytes: number; readonly readTimeout: Duration.Input }

export class ReportRejected extends Data.TaggedError("ReportRejected")<{
  readonly reason: "missing" | "not_regular_file" | "too_large" | "read_timeout" | "invalid"
  readonly detail: string
}> {}

const invalid = (detail: string) => new ReportRejected({ reason: "invalid", detail })

export const duplicateKey = (json: string): string | undefined => {
  const stack: Array<{ keys: Set<string>; expectKey: boolean } | null> = []
  for (let i = 0; i < json.length; i++) {
    const c = json[i]
    const top = stack.at(-1)
    if (c === '"') {
      let end = i + 1
      while (json[end] !== '"') end += json[end] === "\\" ? 2 : 1
      if (top?.expectKey) {
        const key: string = JSON.parse(json.slice(i, end + 1))
        if (top.keys.has(key)) return key
        top.keys.add(key)
        top.expectKey = false
      }
      i = end
    } else if (c === "{") stack.push({ keys: new Set(), expectKey: true })
    else if (c === "[") stack.push(null)
    else if (c === "}" || c === "]") stack.pop()
    else if (c === "," && top) top.expectKey = true
  }
  return undefined
}

export const validateReport = (raw: string, request: ReviewRequest) =>
  Effect.gen(function* () {
    const parsed = yield* Effect.try({ try: (): unknown => JSON.parse(raw), catch: () => invalid("not a single JSON document") })
    const key = duplicateKey(raw)
    if (key !== undefined) return yield* invalid(`duplicate key ${JSON.stringify(key)}`)
    const report = yield* Schema.decodeUnknownEffect(Report, { onExcessProperty: "error" })(parsed).pipe(
      Effect.mapError((error) => invalid(error.message)),
    )
    if (report.head_sha !== request.review.head_sha) return yield* invalid(`head ${report.head_sha} is not the reviewed head`)
    const asked = request.judge.flatMap((part) => part.points.map((point) => point.id)).sort()
    const answered = report.criteria.map((result) => result.id).sort()
    if (asked.join("\n") !== answered.join("\n")) {
      return yield* invalid(`criteria ${answered.join(", ")} differ from the request ${asked.join(", ")}`)
    }
    return report
  })

const readBounded = (path: string, maxBytes: number) =>
  Effect.acquireUseRelease(
    Effect.tryPromise({
      try: () => open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK),
      catch: (error) =>
        (error as NodeJS.ErrnoException).code === "ENOENT"
          ? new ReportRejected({ reason: "missing", detail: path })
          : new ReportRejected({ reason: "not_regular_file", detail: String(error) }),
    }),
    (handle) =>
      Effect.gen(function* () {
        const stat = yield* Effect.promise(() => handle.stat())
        if (!stat.isFile() || stat.nlink !== 1) {
          return yield* new ReportRejected({ reason: "not_regular_file", detail: `${path} is not a regular file with one link` })
        }
        if (stat.size > maxBytes) return yield* new ReportRejected({ reason: "too_large", detail: `${stat.size} bytes` })
        const buffer = Buffer.alloc(maxBytes + 1)
        const { bytesRead } = yield* Effect.promise(() => handle.read(buffer, 0, maxBytes + 1, 0))
        if (bytesRead > maxBytes) return yield* new ReportRejected({ reason: "too_large", detail: `over ${maxBytes} bytes` })
        return yield* Effect.try({
          try: () => new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, bytesRead)),
          catch: () => invalid("not UTF-8"),
        })
      }),
    (handle) => Effect.promise(() => handle.close()),
  )

export const collect = (path: string, request: ReviewRequest, limits: ReportLimits) =>
  readBounded(path, limits.maxBytes).pipe(
    Effect.timeoutOrElse({
      duration: limits.readTimeout,
      orElse: () => Effect.fail(new ReportRejected({ reason: "read_timeout", detail: path })),
    }),
    Effect.flatMap((raw) => validateReport(raw, request)),
  )
