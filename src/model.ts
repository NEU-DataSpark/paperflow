import { posix } from "node:path"

import { splitRuleRef } from "./edges.ts"
import type { Study } from "./study.ts"

// A flat, sorted view of a study that the README, the Mermaid graph and the SVG diagram are drawn from.
// It reads object metadata only, never product contents (decision D17). Folds declarations that are the inverse of each other (D17).

export interface SourceNode {
  id: string
  title: string
  type: string
  verified: string
}

export interface HypothesisNode {
  id: string
  title: string
  /** The recorded verdict status, or undefined when none is recorded. */
  verdict?: string
  basis: { source: string; role: string }[]
  data: string[]
  products: string[]
}

export interface DatasetNode {
  id: string
  title: string
  status: string
  serves: string[]
  /** Rules as written (`name@version`). */
  rules: string[]
}

export interface RuleNode {
  name: string
  version: number
  usedBy: string[]
}

export interface ProductNode {
  id: string
  title: string
  kind: string
  /** `ok`, `partial`, `failed`, `not_computed`, or `not built` when there is no envelope. */
  status: string
  inputs: string[]
  rules: string[]
  tests: string[]
  purpose?: string
}

export interface SectionNode {
  id: string
  title: string
  opening: string
  answers: string[]
  uses: string[]
}

export interface Model {
  name: string
  title: string
  language?: string
  purpose?: string
  sources: SourceNode[]
  hypotheses: HypothesisNode[]
  datasets: DatasetNode[]
  rules: RuleNode[]
  products: ProductNode[]
  sections: SectionNode[]
  /** Path of the study overview image relative to the study root, when the study has a `study-overview` product. */
  overviewImage?: string
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const uniqueSorted = (items: Iterable<string>) => [...new Set(items)].sort(cmp)

export function buildModel(study: Study): Model {
  const config = study.config?.data
  const report = study.report?.data

  const datasets: DatasetNode[] = study.datasets
    .map((d) => ({ id: d.id, title: d.data.title, status: d.data.status, serves: uniqueSorted(d.data.serves), rules: uniqueSorted(d.data.derive?.rules ?? []) }))
    .sort((a, b) => cmp(a.id, b.id))

  const products: ProductNode[] = study.products.map((p) => ({
    id: p.id,
    title: p.envelope?.data.title ?? p.id,
    kind: p.envelope?.data.kind ?? p.declared?.kind ?? "",
    status: p.envelope?.data.status ?? "not built",
    inputs: uniqueSorted([...(p.declared?.inputs ?? []), ...(p.envelope?.data.inputs.map((i) => i.ref) ?? [])]),
    rules: uniqueSorted([...(p.declared?.rules ?? []).map((r) => splitRuleRef(r).name), ...(p.envelope?.data.rules.map((r) => r.name) ?? [])]),
    tests: uniqueSorted([...(p.declared?.tests ?? []), ...(p.envelope?.data.tests ?? [])]),
    purpose: p.envelope?.data.purpose,
  }))

  const hypotheses: HypothesisNode[] = study.hypotheses
    .map((h) => ({
      id: h.id,
      title: h.data.title,
      verdict: h.data.verdict?.status,
      basis: [...new Map(h.data.basis.map((b) => [`${b.source}:${b.role}`, { source: b.source, role: b.role }])).values()].sort((a, b) => cmp(a.source, b.source) || cmp(a.role, b.role)),
      data: uniqueSorted([...h.data.data_needs, ...datasets.filter((d) => d.serves.includes(h.id)).map((d) => d.id)]),
      products: uniqueSorted([...h.data.expects, ...(h.data.decision_rule?.tests ?? []).map((t) => t.product), ...products.filter((p) => p.tests.includes(h.id)).map((p) => p.id)]),
    }))
    .sort((a, b) => cmp(a.id, b.id))

  const sections: SectionNode[] = study.sections
    .map((s) => ({
      id: s.id,
      title: s.section.title,
      opening: s.section.opening ?? "",
      // A hypothesis that names the section in `report_slot` is answered by it, even when the section does not list it.
      answers: uniqueSorted([...s.section.answers, ...study.hypotheses.filter((h) => h.data.report_slot === s.id).map((h) => h.id)]),
      uses: uniqueSorted([...s.section.uses, ...s.section.blocks.flatMap((b) => (b.product === undefined ? [] : [b.product]))]),
    }))
    .sort((a, b) => cmp(a.id, b.id))

  const rules: RuleNode[] = study.rules
    .map((r) => ({
      name: r.id,
      version: r.data.version,
      usedBy: uniqueSorted([...datasets.filter((d) => d.rules.some((x) => splitRuleRef(x).name === r.id)).map((d) => d.id), ...products.filter((p) => p.rules.includes(r.id)).map((p) => p.id)]),
    }))
    .sort((a, b) => cmp(a.name, b.name))

  const overview = study.products.find((p) => p.envelope?.data.kind === "study-overview")
  const image = overview?.envelope?.data.outputs.find((o) => o.role === "image")

  return {
    name: config?.name ?? "",
    title: config?.title ?? report?.title ?? config?.name ?? "",
    language: config?.language,
    purpose: config?.purpose,
    sources: study.sources
      .map((s) => ({
        id: s.id,
        title: typeof s.data.csl?.title === "string" ? s.data.csl.title : s.id,
        type: s.data.type,
        verified: s.data.verified?.status ?? "unverified",
      }))
      .sort((a, b) => cmp(a.id, b.id)),
    hypotheses,
    datasets,
    rules,
    products,
    sections,
    overviewImage: overview?.envelope && image ? posix.join(overview.envelope.dir, image.path) : undefined,
  }
}
