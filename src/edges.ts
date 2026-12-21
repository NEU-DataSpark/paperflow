import type { Kind, Study } from "./study.ts"
import { citedIds, textBlocks } from "./text.ts"

/** A reference from one object to another. `to` is an ID, or a rule name for references to rules. */
export interface Edge {
  from: string
  to: string
  rel: string
  /** The kind the target must have (spec section 3, the table of allowed edges). */
  expects: Kind
  /** File that declares the reference, relative to the study root. */
  file: string
}

/** `name@3` gives `{name, version}`; a plain name gives no version. */
export function splitRuleRef(ref: string): { name: string; version?: number } {
  const at = ref.lastIndexOf("@")
  if (at < 0) return { name: ref }
  return { name: ref.slice(0, at), version: Number(ref.slice(at + 1)) }
}

/**
 * All reference edges declared in a study, deduplicated and sorted by source, target and relation.
 * Declarations that are the inverse of each other (`data_needs` and `serves`) stay as two edges here; callers that draw them fold them.
 */
export function collectEdges(study: Study): Edge[] {
  const edges: Edge[] = []
  const add = (from: string, to: string, rel: string, expects: Kind, file: string) => edges.push({ from, to, rel, expects, file })

  for (const h of study.hypotheses) {
    for (const b of h.data.basis) add(h.id, b.source, "basis", "source", h.file)
    for (const p of h.data.expects) add(h.id, p, "expects", "product", h.file)
    for (const t of h.data.decision_rule?.tests ?? []) add(h.id, t.product, "rule-test", "product", h.file)
    for (const d of h.data.data_needs) add(h.id, d, "data_needs", "dataset", h.file)
    if (h.data.report_slot !== undefined) add(h.id, h.data.report_slot, "report_slot", "section", h.file)
  }
  for (const d of study.datasets) {
    for (const h of d.data.serves) add(d.id, h, "serves", "hypothesis", d.file)
    for (const c of d.data.method?.cites ?? []) add(d.id, c.source, "cites", "source", d.file)
    for (const r of d.data.derive?.rules ?? []) add(d.id, splitRuleRef(r).name, "derive-rules", "rule", d.file)
  }
  for (const r of study.rules) {
    for (const c of r.data.cites) add(r.id, c.source, "cites", "source", r.file)
  }
  for (const p of study.products) {
    const file = p.envelope?.file ?? "products/products.yaml"
    for (const h of new Set([...(p.declared?.tests ?? []), ...(p.envelope?.data.tests ?? [])])) add(p.id, h, "tests", "hypothesis", file)
    for (const d of new Set([...(p.declared?.inputs ?? []), ...(p.envelope?.data.inputs.map((i) => i.ref) ?? [])])) add(p.id, d, "inputs", "dataset", file)
    for (const r of new Set([...(p.declared?.rules ?? []).map((x) => splitRuleRef(x).name), ...(p.envelope?.data.rules.map((x) => x.name) ?? [])])) add(p.id, r, "rules", "rule", file)
  }
  for (const s of study.sections) {
    for (const h of s.section.answers) add(s.id, h, "answers", "hypothesis", s.file)
    for (const p of s.section.uses) add(s.id, p, "uses", "product", s.file)
    for (const b of s.section.blocks) if (b.product !== undefined) add(s.id, b.product, "uses", "product", s.file)
    const prose = [s.section.opening ?? "", ...textBlocks(study, s).map((t) => t.body ?? "")].join("\n")
    for (const id of citedIds(prose)) add(s.id, id, "cite", "source", s.file)
  }

  const seen = new Set<string>()
  const unique = edges.filter((e) => {
    const key = `${e.from}\0${e.to}\0${e.rel}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return unique.sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to) || cmp(a.rel, b.rel))
}
