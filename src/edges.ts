import { declaredReferences, type Reference } from "./metamodel.ts"
import type { Study } from "./study.ts"
import { citedIds, textBlocks } from "./text.ts"

export { splitRuleRef } from "./metamodel.ts"

/** A reference from one object to another. `to` is an ID, or a rule name for references to rules. */
export type Edge = Reference

/**
 * All reference edges declared in a study, deduplicated and sorted by source, target and relation.
 * Declarations that are the inverse of each other (`data_needs` and `serves`) stay as two edges here; callers that draw them fold them.
 */
export function collectEdges(study: Study): Edge[] {
  // The references declared in fields come from the metamodel (metamodel/study.pfm).
  const edges: Edge[] = declaredReferences(study)
  // Citations in a section's prose are not a field: they are read from the text.
  for (const s of study.sections) {
    const prose = [s.section.opening ?? "", ...textBlocks(study, s).map((t) => t.body ?? "")].join("\n")
    for (const id of citedIds(prose)) edges.push({ from: s.id, to: id, rel: "cite", expects: "source", file: s.file })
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
