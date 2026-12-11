import { Effect, Schema } from "effect"
import type { CriterionResult } from "./outcome.ts"
import { DecodeError, decodeStrict } from "./schema.ts"

const Text = Schema.String.check(Schema.isPattern(/\S/))

export const Point = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_]*$/)),
  label: Text,
  check: Schema.Literals(["llm", "script"]),
  question: Text,
  fail_if: Schema.optionalKey(Schema.Array(Text)),
  na_if: Schema.optionalKey(Text),
})
export type Point = typeof Point.Type

export const Part = Schema.Struct({
  id: Schema.NonEmptyString,
  title: Text,
  points: Schema.NonEmptyArray(Point),
})
export type Part = typeof Part.Type

export const Criteria = Schema.Struct({ parts: Schema.NonEmptyArray(Part) })
export type Criteria = typeof Criteria.Type

export type Handler = (description: string) => Omit<CriterionResult, "id">

export type Handlers = Readonly<Record<string, Handler>>

export type Dispatched = {
  readonly scripted: ReadonlyArray<CriterionResult>
  readonly judged: ReadonlyArray<Part>
}

export type LoadCriteria = (json: string) => Effect.Effect<Criteria, DecodeError>

export type Dispatch = (criteria: Criteria, handlers: Handlers, description: string) => Dispatched

const decodeCriteria = decodeStrict(Criteria, "criteria.json")

export const loadCriteria: LoadCriteria = (json) =>
  Effect.try({
    try: (): unknown => JSON.parse(json),
    catch: (error) => new DecodeError({ what: "criteria.json", message: error instanceof Error ? error.message : String(error) }),
  }).pipe(
    Effect.flatMap(decodeCriteria),
    Effect.filterOrFail(
      (criteria) => new Set(criteria.parts.flatMap((part) => part.points.map((point) => point.id))).size === criteria.parts.flatMap((part) => part.points).length,
      () => new DecodeError({ what: "criteria.json", message: "point ids are not unique" }),
    ),
  )

export const dispatch: Dispatch = (criteria, handlers, description) => {
  const scripted: CriterionResult[] = []
  const judged: Part[] = []
  for (const part of criteria.parts) {
    const remaining = part.points.filter((point) => {
      const handler = Object.hasOwn(handlers, point.id) ? handlers[point.id] : undefined
      if (handler) scripted.push({ id: point.id, ...handler(description) })
      return !handler
    })
    const [first, ...rest] = remaining
    if (first) judged.push({ ...part, points: [first, ...rest] })
  }
  return { scripted, judged }
}
