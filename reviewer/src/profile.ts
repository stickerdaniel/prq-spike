import { Effect, Schema } from "effect"
import { DecodeError, PositiveInt, decodeStrict } from "./schema.ts"

export const Dialog = Schema.Struct({
  contains: Schema.NonEmptyString,
  keys: Schema.NonEmptyArray(Schema.NonEmptyString),
})

export const Profile = Schema.Struct({
  kind: Schema.NonEmptyString,
  versions: Schema.NonEmptyString,
  argv: Schema.NonEmptyArray(Schema.NonEmptyString),
  env: Schema.Record(Schema.String, Schema.String),
  home_files: Schema.Record(Schema.String, Schema.String),
  routes: Schema.NonEmptyArray(Schema.String.check(Schema.isPattern(/^\/v1\//))),
  limits: Schema.Struct({
    memory_mb: PositiveInt,
    pids: PositiveInt,
    tmpfs_mb: PositiveInt,
    cpus: PositiveInt,
    nofile: PositiveInt,
  }),
  dialogs: Schema.Array(Dialog),
  ready: Schema.NonEmptyArray(Schema.NonEmptyString),
  ready_timeout_ms: PositiveInt,
})
export type Profile = typeof Profile.Type

export const loadProfile = (toml: string) =>
  Effect.try({
    try: () => Bun.TOML.parse(toml),
    catch: (error) => new DecodeError({ what: "profile", message: String(error) }),
  }).pipe(
    Effect.flatMap(decodeStrict(Profile, "profile")),
    Effect.filterOrFail(
      (profile) => Object.keys(profile.home_files).every((path) => !path.startsWith("/") && !path.split("/").includes("..")),
      () => new DecodeError({ what: "profile", message: "home_files paths must stay inside the home directory" }),
    ),
  )
