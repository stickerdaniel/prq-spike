import { Schema } from "effect"
import { Part } from "./criteria.ts"
import { CriterionResult, ReviewIdentity } from "./outcome.ts"
import { PositiveInt, Sha } from "./schema.ts"

export const Commit = Schema.Struct({ sha: Sha, message: Schema.String })

export const LinkedIssue = Schema.Struct({ number: PositiveInt, title: Schema.String, body: Schema.String })

export const Omitted = Schema.Struct({
  path: Schema.NonEmptyString,
  kind: Schema.Literals(["symlink", "gitlink", "lfs_pointer"]),
})

export const ReviewRequest = Schema.Struct({
  version: Schema.Literal(1),
  repository: Schema.NonEmptyString,
  pr: PositiveInt,
  review: ReviewIdentity,
  title: Schema.String,
  description: Schema.String,
  commits: Schema.Array(Commit),
  linked_issues: Schema.Array(LinkedIssue),
  diff: Schema.String,
  omitted: Schema.Array(Omitted),
  judge: Schema.Array(Part),
  scripted: Schema.Array(CriterionResult),
  candidate_path: Schema.Literal("/candidate"),
  report_path: Schema.Literal("/output/report.json"),
})
export type ReviewRequest = typeof ReviewRequest.Type

export type PullRequestFacts = Omit<ReviewRequest, "version" | "review" | "judge" | "scripted" | "candidate_path" | "report_path"> & {
  readonly review: Omit<ReviewIdentity, "description_sha256">
}

export type BuildRequest = (facts: PullRequestFacts, judge: ReviewRequest["judge"], scripted: ReviewRequest["scripted"]) => ReviewRequest

export const descriptionDigest = (description: string) => new Bun.CryptoHasher("sha256").update(description).digest("hex")

export const buildRequest: BuildRequest = ({ review, ...facts }, judge, scripted) => ({
  version: 1,
  ...facts,
  review: { ...review, description_sha256: descriptionDigest(facts.description) },
  judge,
  scripted,
  candidate_path: "/candidate",
  report_path: "/output/report.json",
})

export const encodeRequest = (request: ReviewRequest) => `${JSON.stringify(Schema.encodeSync(ReviewRequest)(request), null, 2)}\n`
