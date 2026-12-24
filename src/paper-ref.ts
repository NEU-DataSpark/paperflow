// References from a paper into its studies. A paper can draw on several studies, and every study numbers its objects from 001, so every reference carries the alias that PAPER.yaml gives the study:
// `assoc:H-001`, `assoc:Q-002` (a question a hypothesis is split into), `assoc:R-2`, `assoc:rule-name@3`, and for a cell `assoc:P-001#key@column`. The grammar of `{{cell:...}}` and `{{cite:...}}` markers in text is unchanged: the same markers take a qualified ID.

export const ALIAS_PATTERN = /^[a-z][a-z0-9_-]*$/

/** The kinds of study object a paper can point at. */
export type RefKind = "source" | "hypothesis" | "innovation" | "question" | "dataset" | "product" | "section" | "rule"

export interface Ref {
  alias: string
  /** The ID inside the study: `H-001`, `R-3.2`, or `name@3` / `name` for a rule. */
  id: string
  kind: RefKind
}

export interface CellRef {
  alias: string
  product: string
  key: string
  column: string
}

const KIND_BY_PREFIX: Record<string, RefKind> = { S: "source", H: "hypothesis", I: "innovation", Q: "question", D: "dataset", P: "product" }
const NUMBERED = /^([SHIQDP])-\d{3,}$/
const REPORT_SECTION = /^R-\d+(\.\d+)*$/
const RULE = /^[A-Za-z0-9][A-Za-z0-9_-]*(@\d+)?$/

/** The kind of a study-local ID, or `undefined` when it is not one. A name that is not numbered is a rule. */
export function kindOfLocalId(id: string): RefKind | undefined {
  const numbered = NUMBERED.exec(id)
  if (numbered) return KIND_BY_PREFIX[numbered[1]!]
  if (REPORT_SECTION.test(id)) return "section"
  // `S-1` and `R` are not rules: a name that looks like a malformed ID is rejected rather than read as a rule.
  if (/^[SHIQDPR]-/.test(id)) return undefined
  return RULE.test(id) ? "rule" : undefined
}

/** Splits `alias:ID`. Returns `undefined` for a bare ID, an unknown shape or an invalid alias. */
export function parseRef(text: string): Ref | undefined {
  const colon = text.indexOf(":")
  if (colon < 1) return undefined
  const alias = text.slice(0, colon)
  const id = text.slice(colon + 1)
  if (!ALIAS_PATTERN.test(alias)) return undefined
  const kind = kindOfLocalId(id)
  return kind ? { alias, id, kind } : undefined
}

/** Splits `alias:P-001#key@column`. The key may be empty (a product with one row); the column must not be. */
export function parseCellRef(text: string): CellRef | undefined {
  const hash = text.indexOf("#")
  if (hash < 0) return undefined
  const ref = parseRef(text.slice(0, hash))
  if (ref?.kind !== "product") return undefined
  const rest = text.slice(hash + 1)
  const at = rest.lastIndexOf("@")
  if (at < 0 || at === rest.length - 1) return undefined
  return { alias: ref.alias, product: ref.id, key: rest.slice(0, at), column: rest.slice(at + 1) }
}

export const formatRef = (ref: Pick<Ref, "alias" | "id">): string => `${ref.alias}:${ref.id}`
