import { Context, Data, type Effect } from "effect"
import type { Sha } from "../schema.ts"

export class ForgeError extends Data.TaggedError("ForgeError")<{
  readonly operation: string
  readonly status: number | undefined
  readonly detail: string
}> {
  override get message() {
    return `${this.operation} failed${this.status === undefined ? "" : ` with ${this.status}`}: ${this.detail}`
  }
}

export type Permission = "admin" | "maintain" | "write" | "triage" | "read" | "none"

export type PullRequest = {
  readonly number: number
  readonly title: string
  readonly body: string
  readonly author: string
  readonly headSha: Sha
  readonly baseSha: Sha
  readonly baseRef: string
}

export type Comment = {
  readonly id: string
  readonly body: string
  readonly author: string
  readonly authorIsBot: boolean
  readonly issueNumber: number
}

export type CommentWithPermission = Comment & { readonly permission: Permission }

export type Repository = { readonly owner: string; readonly name: string }

export class Forge extends Context.Service<
  Forge,
  {
    readonly pullRequest: (repo: Repository, pr: number) => Effect.Effect<PullRequest, ForgeError>
    readonly comment: (repo: Repository, id: string) => Effect.Effect<CommentWithPermission, ForgeError>
    readonly comments: (repo: Repository, pr: number) => Effect.Effect<ReadonlyArray<Comment>, ForgeError>
    readonly createComment: (repo: Repository, pr: number, body: string) => Effect.Effect<Comment, ForgeError>
    readonly updateComment: (repo: Repository, id: string, body: string) => Effect.Effect<Comment, ForgeError>
    readonly headRef: (pr: number) => string
  }
>()("prq/Forge") {}

export const COMMAND = "/review"

export const authorize = (comment: CommentWithPermission, pr: number) =>
  comment.issueNumber === pr &&
  !comment.authorIsBot &&
  comment.body.split(/\r?\n/, 1)[0]!.trim() === COMMAND &&
  (comment.permission === "admin" || comment.permission === "maintain" || comment.permission === "write")
