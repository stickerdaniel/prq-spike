import { Effect, Schema } from "effect"
import { DecodeError, PositiveInt, decodeStrict } from "./schema.ts"

export const Budget = Schema.Struct({
  requests: PositiveInt,
  request_bytes: PositiveInt,
  response_bytes: PositiveInt,
  in_flight: PositiveInt,
  deadline_seconds: PositiveInt,
})
export type Budget = typeof Budget.Type

export const Config = Schema.Struct({
  agent: Schema.NonEmptyString,
  model: Schema.NonEmptyString,
  upstream: Schema.Struct({ url: Schema.String.check(Schema.isPattern(/^https?:\/\/[^\s]+$/)) }),
  budget: Budget,
  sidecar: Schema.optionalKey(Schema.Struct({ provider: Schema.Literal("claude"), model: Schema.NonEmptyString })),
})
export type Config = typeof Config.Type

export const parseConfig = (toml: string) =>
  Effect.try({
    try: () => Bun.TOML.parse(toml),
    catch: (error) => new DecodeError({ what: ".prq/config.toml", message: String(error) }),
  }).pipe(Effect.flatMap(decodeStrict(Config, ".prq/config.toml")))
