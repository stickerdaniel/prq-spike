import { Effect, Layer, Schema } from "effect"
import { Sha } from "../schema.ts"
import { type Comment, Forge, ForgeError, type Permission, type Repository } from "./Forge.ts"

const PullJson = Schema.Struct({
  number: Schema.Int,
  title: Schema.String,
  body: Schema.NullOr(Schema.String),
  user: Schema.Struct({ login: Schema.String }),
  head: Schema.Struct({ sha: Sha }),
  base: Schema.Struct({ sha: Sha, ref: Schema.String }),
})

const CommentJson = Schema.Struct({
  id: Schema.Int,
  body: Schema.NullOr(Schema.String),
  user: Schema.Struct({ login: Schema.String, type: Schema.String }),
  issue_url: Schema.String,
})

const PermissionJson = Schema.Struct({
  permission: Schema.Literals(["admin", "maintain", "write", "triage", "read", "none"]),
})

const MAX_PAGES = 50

export type GitHubOptions = { readonly token: string; readonly apiBase?: string }

const toComment = (json: typeof CommentJson.Type): Comment => ({
  id: String(json.id),
  body: json.body ?? "",
  author: json.user.login,
  authorIsBot: json.user.type === "Bot",
  issueNumber: Number(json.issue_url.slice(json.issue_url.lastIndexOf("/") + 1)),
})

const nextLink = (header: string | null) => header?.match(/<([^>]+)>;\s*rel="next"/)?.[1]

export const makeGitHub = (options: GitHubOptions) => {
  const base = options.apiBase ?? "https://api.github.com"

  const request = (operation: string, url: string, init: { method?: string; body?: unknown } = {}) =>
    Effect.tryPromise({
      try: (signal) =>
        fetch(url.startsWith("http") ? url : `${base}${url}`, {
          method: init.method ?? "GET",
          headers: {
            accept: "application/vnd.github+json",
            authorization: `Bearer ${options.token}`,
            "x-github-api-version": "2022-11-28",
            ...(init.body === undefined ? {} : { "content-type": "application/json" }),
          },
          ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
          redirect: "error",
          signal,
        }),
      catch: (error) => new ForgeError({ operation, status: undefined, detail: String(error) }),
    }).pipe(
      Effect.flatMap((response) =>
        Effect.tryPromise({
          try: async () => ({ response, json: (await response.json()) as unknown }),
          catch: () => new ForgeError({ operation, status: response.status, detail: "response is not JSON" }),
        }),
      ),
      Effect.flatMap(({ response, json }) =>
        response.ok ? Effect.succeed({ response, json }) : Effect.fail(new ForgeError({ operation, status: response.status, detail: JSON.stringify(json).slice(0, 300) })),
      ),
    )

  const decode =
    <S extends Schema.ConstraintDecoder<unknown>>(operation: string, schema: S) =>
    (json: unknown) =>
      Schema.decodeUnknownEffect(schema)(json).pipe(
        Effect.mapError((error) => new ForgeError({ operation, status: undefined, detail: error.message })),
      )

  const path = (repo: Repository) => `/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`

  return Forge.of({
    pullRequest: (repo, pr) =>
      request("read pull request", `${path(repo)}/pulls/${pr}`).pipe(
        Effect.flatMap(({ json }) => decode("read pull request", PullJson)(json)),
        Effect.map((json) => ({
          number: json.number,
          title: json.title,
          body: json.body ?? "",
          author: json.user.login,
          headSha: json.head.sha,
          baseSha: json.base.sha,
          baseRef: json.base.ref,
        })),
      ),

    comment: (repo, id) =>
      Effect.gen(function* () {
        const { json } = yield* request("read comment", `${path(repo)}/issues/comments/${encodeURIComponent(id)}`)
        const comment = toComment(yield* decode("read comment", CommentJson)(json))
        const permission = yield* request("read permission", `${path(repo)}/collaborators/${encodeURIComponent(comment.author)}/permission`).pipe(
          Effect.flatMap(({ json }) => decode("read permission", PermissionJson)(json)),
          Effect.map((json): Permission => json.permission),
          Effect.catchIf(
            (error) => error.status === 404,
            () => Effect.succeed<Permission>("none"),
          ),
        )
        return { ...comment, permission }
      }),

    comments: (repo, pr) =>
      Effect.gen(function* () {
        const seen = new Set<string>()
        const all: Comment[] = []
        let url: string | undefined = `${base}${path(repo)}/issues/${pr}/comments?per_page=100`
        for (let page = 0; url !== undefined && page < MAX_PAGES; page++) {
          if (seen.has(url)) break
          seen.add(url)
          const { response, json } = yield* request("list comments", url)
          const items = yield* decode("list comments", Schema.Array(CommentJson))(json)
          const before = all.length
          for (const item of items) if (!all.some((c) => c.id === String(item.id))) all.push(toComment(item))
          if (items.length > 0 && all.length === before) break
          url = nextLink(response.headers.get("link"))
        }
        return all
      }),

    createComment: (repo, pr, body) =>
      request("create comment", `${path(repo)}/issues/${pr}/comments`, { method: "POST", body: { body } }).pipe(
        Effect.flatMap(({ json }) => decode("create comment", CommentJson)(json)),
        Effect.map(toComment),
      ),

    updateComment: (repo, id, body) =>
      request("update comment", `${path(repo)}/issues/comments/${encodeURIComponent(id)}`, { method: "PATCH", body: { body } }).pipe(
        Effect.flatMap(({ json }) => decode("update comment", CommentJson)(json)),
        Effect.map(toComment),
      ),

    headRef: (pr) => `refs/pull/${pr}/head`,
  })
}

export const layerGitHub = (options: GitHubOptions) => Layer.succeed(Forge, makeGitHub(options))
