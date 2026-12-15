// One JSON Schema per report kind of the Agent port, sent as the SDK's `outputFormat` and checked here again before
// anything trusts the answer: the schema the model sees is the one the program enforces.
import type { BaselineReport, BeschauReport, ReviewReport, RoundReport, RulingReport, ShipReport } from "./agent.ts";

export type Reports = {
  baseline: BaselineReport;
  round: RoundReport;
  review: ReviewReport;
  beschau: BeschauReport;
  ship: ShipReport;
  ruling: RulingReport;
};
export type Kind = keyof Reports;

export class ReportError extends Error {}

type Schema = Record<string, unknown>;
const str: Schema = { type: "string" };
const bool: Schema = { type: "boolean" };
const nat: Schema = { type: "integer", minimum: 0 };
const is = (value: unknown): Schema => ({ const: value });
const oneOf = (...values: string[]): Schema => ({ enum: values });
const list = (items: Schema): Schema => ({ type: "array", items });
const obj = (properties: Record<string, Schema>): Schema => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const finding = obj({ reviewer: str, severity: oneOf("Critical", "Important", "Minor"), tag: oneOf("fix", "follow-up"), file: str, line: nat, summary: str });

const VARIANTS: { [K in Kind]: Schema[] } = {
  baseline: [obj({ status: is("ready") }), obj({ status: is("red-baseline"), cause: str })],
  round: [obj({ status: oneOf("pass", "fail", "needs-approval"), cause: str, suite: obj({ passed: nat, total: nat }) })],
  review: [obj({ status: is("done"), findings: list(finding) }), obj({ status: is("reviewer failed"), reason: str })],
  beschau: [obj({ inScope: bool, reason: str })],
  ship: [obj({ commitSubject: str, commitBody: str, capability: { anyOf: [str, { type: "null" }] }, learned: str })],
  ruling: [obj({ rule: is(true), ruling: str, openFindings: list(str), followUps: list(str) }), obj({ rule: is(false), why: str })],
};

export const KINDS = Object.keys(VARIANTS) as Kind[];

/** The kind's schema. The report sits under `report`, because a tool input's top level may not be a union. */
export const schema = (kind: Kind): Schema => obj({ report: { anyOf: VARIANTS[kind] } });

const TYPES: Record<string, (v: unknown) => boolean> = {
  string: (v) => typeof v === "string",
  boolean: (v) => typeof v === "boolean",
  integer: Number.isInteger,
  null: (v) => v === null,
  array: Array.isArray,
  object: (v) => typeof v === "object" && v !== null && !Array.isArray(v),
};

/** Checks `v` against the subset of JSON Schema the schemas above use. */
function valid(s: Schema, v: unknown): boolean {
  if ("const" in s) return v === s.const;
  if ("enum" in s) return (s.enum as unknown[]).includes(v);
  if ("anyOf" in s) return (s.anyOf as Schema[]).some((alt) => valid(alt, v));
  if (!TYPES[s.type as string](v)) return false;
  if (s.type === "integer") return (v as number) >= (s.minimum as number);
  if (s.type === "array") return (v as unknown[]).every((x) => valid(s.items as Schema, x));
  if (s.type !== "object") return true;
  const o = v as Record<string, unknown>;
  const props = s.properties as Record<string, Schema>;
  return Object.keys(o).every((k) => Object.hasOwn(props, k)) && Object.entries(props).every(([k, p]) => Object.hasOwn(o, k) && valid(p, o[k]));
}

/** The report inside an agent's `structured_output`, or a ReportError when it is off the kind's schema. */
export function parseReport<K extends Kind>(kind: K, value: unknown): Reports[K] {
  if (!valid(schema(kind), value)) throw new ReportError(`${kind} report off its schema: ${JSON.stringify(value)?.slice(0, 300)}`);
  return (value as { report: Reports[K] }).report;
}
