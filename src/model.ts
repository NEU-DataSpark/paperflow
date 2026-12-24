import { splitRuleRef, withoutRetired } from "./metamodel.ts"
import type { Study } from "./study.ts"

// A flat, sorted view of a study that the README, the Mermaid graph and the SVG diagram are drawn from.
// It reads object metadata only, never product contents. Folds declarations that are the inverse of each other.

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
  /** The questions the hypothesis is split into. */
  questions: string[]
  /** The datasets its questions need, for convenience. */
  data: string[]
  products: string[]
}

export interface InnovationNode {
  id: string
  title: string
  hypothesis: string
  /** `advance` or `new`. */
  type: string
  statement: string
  /** The recorded judgment whether it has been done, or undefined when none is recorded. */
  assessment?: string
  priorWork: string[]
}

export interface QuestionNode {
  id: string
  title: string
  /** The question in full. */
  question: string
  hypothesis: string
  approach: string
  status: string
  data: string[]
  /** The products that answer this question. */
  products: string[]
}

export interface DatasetNode {
  id: string
  title: string
  status: string
  /** The questions that need this dataset. */
  questions: string[]
  derivedFrom: string[]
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
  /** The questions the product answers. */
  answers: string[]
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
  innovations: InnovationNode[]
  questions: QuestionNode[]
  datasets: DatasetNode[]
  rules: RuleNode[]
  products: ProductNode[]
  sections: SectionNode[]
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const uniqueSorted = (items: Iterable<string>) => [...new Set(items)].sort(cmp)

export function buildModel(fullStudy: Study): Model {
  const study = withoutRetired(fullStudy)
  const config = study.config?.data
  const report = study.report?.data

  const datasets: DatasetNode[] = study.datasets
    .map((d) => ({
      id: d.id,
      title: d.data.title,
      status: d.data.status,
      questions: uniqueSorted(study.questions.filter((q) => q.data.data_needs.includes(d.id)).map((q) => q.id)),
      derivedFrom: uniqueSorted(d.data.derived_from),
      rules: uniqueSorted(d.data.derive?.rules ?? []),
    }))
    .sort((a, b) => cmp(a.id, b.id))

  const products: ProductNode[] = study.products.map((p) => ({
    id: p.id,
    title: p.envelope?.data.title ?? p.id,
    kind: p.envelope?.data.kind ?? p.declared?.kind ?? "",
    status: p.envelope?.data.status ?? "not built",
    inputs: uniqueSorted([...(p.declared?.inputs ?? []), ...(p.envelope?.data.inputs.map((i) => i.ref) ?? [])]),
    rules: uniqueSorted([...(p.declared?.rules ?? []).map((r) => splitRuleRef(r).name), ...(p.envelope?.data.rules.map((r) => r.name) ?? [])]),
    answers: uniqueSorted([...(p.declared?.answers ?? []), ...(p.envelope?.data.answers ?? [])]),
    tests: uniqueSorted([...(p.declared?.tests ?? []), ...(p.envelope?.data.tests ?? [])]),
    purpose: p.envelope?.data.purpose,
  }))

  const questions: QuestionNode[] = study.questions
    .map((q) => ({
      id: q.id,
      title: q.data.title,
      question: q.data.question,
      hypothesis: q.data.hypothesis,
      approach: q.data.approach ?? "",
      status: q.data.status,
      data: uniqueSorted(q.data.data_needs),
      products: products.filter((p) => p.answers.includes(q.id)).map((p) => p.id),
    }))
    .sort((a, b) => cmp(a.id, b.id))

  const hypotheses: HypothesisNode[] = study.hypotheses
    .map((h) => ({
      id: h.id,
      title: h.data.title,
      verdict: h.data.verdict?.status,
      basis: [...new Map(h.data.basis.map((b) => [`${b.source}:${b.role}`, { source: b.source, role: b.role }])).values()].sort((a, b) => cmp(a.source, b.source) || cmp(a.role, b.role)),
      questions: uniqueSorted([...questions.filter((q) => q.hypothesis === h.id).map((q) => q.id), ...(h.data.decision_rule?.questions ?? [])]),
      data: uniqueSorted(questions.filter((q) => q.hypothesis === h.id).flatMap((q) => q.data)),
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
    innovations: study.innovations
      .map((i) => ({
        id: i.id,
        title: i.data.title,
        hypothesis: i.data.hypothesis,
        type: i.data.type,
        statement: i.data.statement,
        assessment: i.data.assessment?.result,
        priorWork: uniqueSorted(i.data.prior_work.map((p) => p.source)),
      }))
      .sort((a, b) => cmp(a.id, b.id)),
    questions,
    datasets,
    rules,
    products,
    sections,
  }
}
