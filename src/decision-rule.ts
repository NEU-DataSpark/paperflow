// Reads a decision rule against product tables, only to say whether a recorded verdict agrees with it.
// Nothing here writes or suggests a verdict: the person who judged stays the author of it.
import type { CsvTable } from "./csv.ts"
import type { Hypothesis } from "./schema.ts"

export type DecisionRule = NonNullable<Hypothesis["decision_rule"]>
type Test = DecisionRule["tests"][number]

/** `undefined` means the records cannot tell. */
type Outcome = boolean | undefined

/** What `support_if` and `refute_if` must come to for each verdict that claims something. */
const EXPECTED: Record<string, [support: boolean, refute: boolean]> = {
  supported: [true, false],
  refuted: [false, true],
  mixed: [true, true],
  not_supported: [false, false],
}

const toNumber = (value: unknown): number | undefined => {
  if (typeof value === "number") return value
  if (typeof value !== "string" || value.trim() === "") return undefined
  const n = Number(value)
  return Number.isFinite(n) ? n : undefined
}

/** Whether a CSV cell equals a value written in YAML. A YAML number compares as a number, a YAML string as text. */
function same(cell: string, value: unknown): boolean {
  if (typeof value === "number") return toNumber(cell) === value
  if (typeof value === "boolean") return cell.toLowerCase() === String(value)
  return cell === String(value)
}

const ORDER: Record<string, (cell: number, limit: number) => boolean> = {
  ">": (a, b) => a > b,
  ">=": (a, b) => a >= b,
  "<": (a, b) => a < b,
  "<=": (a, b) => a <= b,
}

function compare(cell: string, op: Test["op"], value: unknown): Outcome {
  if (op === "not_null") return cell !== ""
  if (cell === "") return undefined
  if (op === "==" || op === "!=") return value === undefined || value === null ? undefined : same(cell, value) === (op === "==")
  if (op === "in") return Array.isArray(value) ? value.some((v) => same(cell, v)) : undefined
  const n = toNumber(cell)
  if (n === undefined) return undefined
  if (op === "between") {
    const [low, high] = Array.isArray(value) && value.length === 2 ? value.map(toNumber) : []
    return low === undefined || high === undefined ? undefined : n >= low && n <= high
  }
  const limit = toNumber(value)
  return limit === undefined ? undefined : ORDER[op]!(n, limit)
}

/** One test on the single row its `where` selects. No table, no such column, or not exactly one row: the records cannot tell. */
function evaluateTest(test: Test, table: CsvTable | undefined): Outcome {
  if (!table || !table.header.includes(test.field)) return undefined
  const rows = table.rows.filter((row) => Object.entries(test.where).every(([column, value]) => row[column] !== undefined && same(row[column], value)))
  return rows.length === 1 ? compare(rows[0]![test.field] ?? "", test.op, test.value) : undefined
}

/** `all` and `any` in three-valued logic. A condition that names no test is not met. */
function combine(condition: DecisionRule["support_if"], results: ReadonlyMap<string, Outcome>): Outcome {
  const parts: Outcome[] = []
  const all = (condition?.all ?? []).map((id) => results.get(id))
  const any = (condition?.any ?? []).map((id) => results.get(id))
  if (all.length > 0) parts.push(all.includes(false) ? false : all.includes(undefined) ? undefined : true)
  if (any.length > 0) parts.push(any.includes(true) ? true : any.includes(undefined) ? undefined : false)
  if (parts.length === 0 || parts.includes(false)) return false
  return parts.includes(undefined) ? undefined : true
}

/**
 * Says why a recorded verdict status does not agree with the rule, or returns undefined when it does, or when the status claims nothing
 * (`untested`, `inconclusive`: a person may always find the evidence too weak).
 */
export function verdictDisagreement(rule: DecisionRule, status: string, tableOf: (product: string) => CsvTable | undefined): string | undefined {
  const expected = EXPECTED[status]
  if (!expected || rule.tests.length === 0) return undefined
  const results = new Map(rule.tests.map((test) => [test.id, evaluateTest(test, tableOf(test.product))]))
  const actual = [combine(rule.support_if, results), combine(rule.refute_if, results)]
  const names = ["support_if", "refute_if"]

  const describe = (i: number) => `${names[i]} is ${actual[i] === undefined ? "unknown" : actual[i] ? "met" : "not met"}`
  const tests = rule.tests.map((t) => `${t.id} ${results.get(t.id) === undefined ? "cannot be read" : results.get(t.id) ? "holds" : "does not hold"}`).join(", ")
  const detail = `${describe(0)} and ${describe(1)} (${tests})`

  if (actual.some((value, i) => value !== undefined && value !== expected[i]))
    return `the ${status} verdict does not agree with the decision rule: ${detail}. Judge again with the person, or change the rule with a new version`
  if (actual.includes(undefined)) return `the ${status} verdict cannot be checked against the decision rule: ${detail}`
  return undefined
}
