import { chmod, mkdir } from "node:fs/promises"
import { join } from "node:path"
import { Effect } from "effect"
import { handlers } from "./checks.ts"
import { encodeRequest, type ReviewRequest } from "./context.ts"
import type { Criteria } from "./criteria.ts"
import { commits, diff, fetchPullRequest } from "./facts.ts"
import { authorize, Forge, type Repository } from "./forge/Forge.ts"
import type { InfrastructureReason, Outcome, Result, ReviewIdentity, RunIdentity } from "./outcome.ts"
import { REQUEST_PATH } from "./prompt.ts"
import { merge, prepare } from "./replay.ts"
import { collect, type ReportLimits } from "./report.ts"
import { type Bounds, checkoutTrusted, materialize, type SnapshotError } from "./snapshot.ts"

export type Paths = { readonly workspace: string; readonly candidate: string; readonly output: string }

export type Judged = {
  readonly failure: { readonly reason: InfrastructureReason; readonly detail: string } | undefined
  readonly agent: Result["agent"]
  readonly herdr: Result["herdr"]
  readonly model: string
  readonly usage: Result["usage"]
}

export type Judge = (request: ReviewRequest, paths: Paths) => Effect.Effect<Judged>

export type ReviewInput = {
  readonly repo: Repository
  readonly run: RunIdentity
  readonly repoDir: string
  readonly workDir: string
  readonly criteria: Criteria
  readonly model: string
  readonly bounds: Bounds & { readonly diffBytes: number }
  readonly reportLimits: ReportLimits
  readonly judge: Judge
}

const snapshotReason = (error: SnapshotError): InfrastructureReason =>
  error.reason === "git_failed" ? "runtime_unavailable" : error.reason

export const review = (input: ReviewInput) =>
  Effect.gen(function* () {
    const forge = yield* Forge
    const { run, repo } = input
    const started = Date.now()
    const durations: Record<string, number> = {}
    const lap = (name: string, since: number) => {
      durations[name] = Date.now() - since
    }
    const result = (
      requestedBy: string,
      reviewIdentity: ReviewIdentity | null,
      outcome: Outcome,
      judged?: Judged,
    ): Result => {
      lap("total", started)
      return {
        version: 1,
        run,
        review: reviewIdentity,
        outcome,
        requested_by: requestedBy,
        agent: judged?.agent ?? null,
        herdr: judged?.herdr ?? null,
        model: judged?.model ?? input.model,
        usage: judged?.usage ?? "unknown",
        durations_ms: durations,
      }
    }
    const infrastructure = (reason: InfrastructureReason, detail: string): Outcome => ({ _tag: "infrastructure", reason, detail })

    const trigger = yield* forge.comment(repo, run.trigger_comment_id)
    if (!authorize(trigger, run.pr)) return result(trigger.author, null, infrastructure("unauthorized", "the trigger is not an authorized /review"))

    const pr = yield* forge.pullRequest(repo, run.pr)
    const paths: Paths = { workspace: join(input.workDir, "workspace"), candidate: join(input.workDir, "candidate"), output: join(input.workDir, "output") }
    const snapshotStarted = Date.now()
    const prepared = yield* Effect.result(
      Effect.gen(function* () {
        const mergeBase = yield* fetchPullRequest(input.repoDir, forge.headRef(run.pr), pr.headSha, pr.baseSha)
        const snapshot = yield* materialize(input.repoDir, pr.headSha, mergeBase, paths.candidate, input.bounds)
        yield* checkoutTrusted(input.repoDir, run.trusted_sha, paths.workspace)
        const request = prepare(input.criteria, handlers, {
          repository: run.repository,
          pr: run.pr,
          review: { trusted_sha: run.trusted_sha, base_sha: pr.baseSha, merge_base: mergeBase, head_sha: pr.headSha },
          title: pr.title,
          description: pr.body,
          commits: yield* commits(input.repoDir, mergeBase, pr.headSha),
          linked_issues: [],
          diff: yield* diff(input.repoDir, mergeBase, pr.headSha, input.bounds.diffBytes),
          omitted: snapshot.omitted,
        })
        return request
      }),
    )
    lap("snapshot", snapshotStarted)
    if (prepared._tag === "Failure") {
      return result(trigger.author, null, infrastructure(snapshotReason(prepared.failure), prepared.failure.detail))
    }
    const request = prepared.success

    yield* Effect.promise(async () => {
      await mkdir(paths.output, { recursive: true })
      await chmod(paths.output, 0o777)
      await Bun.write(join(paths.output, REQUEST_PATH.slice("/output/".length)), encodeRequest(request))
    })

    const judgeStarted = Date.now()
    const judged = yield* input.judge(request, paths)
    lap("judge", judgeStarted)
    const { failure } = judged
    if (failure && failure.reason !== "agent_prompt_stalled") {
      return result(trigger.author, request.review, infrastructure(failure.reason, failure.detail), judged)
    }

    const report = yield* Effect.result(collect(join(paths.output, "report.json"), request, input.reportLimits))
    if (report._tag === "Failure") {
      if (failure) return result(trigger.author, request.review, infrastructure(failure.reason, failure.detail), judged)
      const reason = report.failure.reason === "missing" ? "report_missing" : "report_invalid"
      return result(trigger.author, request.review, infrastructure(reason, report.failure.detail), judged)
    }
    return result(trigger.author, request.review, { _tag: "reviewed", criteria: merge(input.criteria, request, report.success) }, judged)
  })
