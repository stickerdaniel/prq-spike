import { Data, Effect, Schema } from "effect"

export const PositiveInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))

export const Sha = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/)).pipe(Schema.brand("Sha"))
export type Sha = typeof Sha.Type

export class DecodeError extends Data.TaggedError("DecodeError")<{ readonly what: string; readonly message: string }> {}

export const decodeStrict =
  <S extends Schema.Constraint>(schema: S, what: string) =>
  (input: unknown) =>
    Schema.decodeUnknownEffect(schema, { onExcessProperty: "error" })(input).pipe(
      Effect.mapError((error) => new DecodeError({ what, message: error.message })),
    )
