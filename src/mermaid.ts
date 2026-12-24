import { splitRuleRef } from "./edges.ts"
import type { Model } from "./model.ts"

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const LABEL_LIMIT = 20

const nodeId = (id: string) => id.replace(/[^A-Za-z0-9]/g, "_")
/** Rules have no ID of their own, so their node is named after the rule and cannot clash with an object ID. */
const ruleNodeId = (name: string) => `rule_${nodeId(name)}`
const escapeLabel = (text: string) => text.replace(/&/g, "#amp;").replace(/"/g, "#quot;").replace(/</g, "#lt;").replace(/>/g, "#gt;")

/** The ID plus the title, with the title cut to 20 characters (the last one is an ellipsis). */
function label(id: string, title: string): string {
  const chars = Array.from(title)
  const short = chars.length > LABEL_LIMIT ? `${chars.slice(0, LABEL_LIMIT - 1).join("")}…` : title
  return `${id}<br/>${escapeLabel(short)}`
}

interface Group {
  key: string
  title: string
  /** `node` is the Mermaid node name. */
  nodes: { node: string; text: string }[]
}

/** The complete relationship graph as a Mermaid flowchart. Arrows point from the object that refers to the object it refers to. */
export function renderMermaid(model: Model): string {
  const groups: Group[] = [
    { key: "S", title: "Sources", nodes: model.sources.map((s) => ({ node: nodeId(s.id), text: label(s.id, s.title) })) },
    { key: "H", title: "Hypotheses", nodes: model.hypotheses.map((h) => ({ node: nodeId(h.id), text: label(h.id, h.title) })) },
    { key: "I", title: "Innovations", nodes: model.innovations.map((i) => ({ node: nodeId(i.id), text: label(i.id, i.title) })) },
    { key: "Q", title: "Questions", nodes: model.questions.map((q) => ({ node: nodeId(q.id), text: label(q.id, q.title) })) },
    { key: "D", title: "Datasets", nodes: model.datasets.map((d) => ({ node: nodeId(d.id), text: label(d.id, d.title) })) },
    { key: "rule", title: "Rules", nodes: model.rules.map((r) => ({ node: ruleNodeId(r.name), text: `rule ${escapeLabel(r.name)}` })) },
    { key: "P", title: "Products", nodes: model.products.map((p) => ({ node: nodeId(p.id), text: label(p.id, p.title) })) },
    { key: "R", title: "Report sections", nodes: model.sections.map((s) => ({ node: nodeId(s.id), text: label(s.id, s.title) })) },
  ].filter((g) => g.nodes.length > 0)

  const known = new Set(groups.flatMap((g) => g.nodes.map((n) => n.node)))
  const edges = new Map<string, { from: string; to: string; label: string }>()
  /** `from` and `to` are Mermaid node names. */
  const add = (a: string, b: string, text: string) => {
    if (known.has(a) && known.has(b)) edges.set(`${a}\0${b}\0${text}`, { from: a, to: b, label: text })
  }

  for (const d of model.datasets) {
    for (const from of d.derivedFrom) add(nodeId(d.id), nodeId(from), "derived from")
    for (const r of d.rules) add(nodeId(d.id), ruleNodeId(splitRuleRef(r).name), "derived with")
  }
  for (const h of model.hypotheses) {
    for (const p of h.products) add(nodeId(h.id), nodeId(p), "expects")
    for (const b of h.basis) add(nodeId(h.id), nodeId(b.source), `basis:${b.role}`)
  }
  for (const i of model.innovations) {
    add(nodeId(i.id), nodeId(i.hypothesis), "new in")
    for (const s of i.priorWork) add(nodeId(i.id), nodeId(s), "prior work")
  }
  for (const q of model.questions) {
    add(nodeId(q.id), nodeId(q.hypothesis), "part of")
    for (const d of q.data) add(nodeId(q.id), nodeId(d), "needs")
  }
  for (const p of model.products) {
    for (const q of p.answers) add(nodeId(p.id), nodeId(q), "answers")
    for (const d of p.inputs) add(nodeId(p.id), nodeId(d), "input")
    for (const r of p.rules) add(nodeId(p.id), ruleNodeId(r), "rule")
  }
  for (const s of model.sections) {
    for (const h of s.answers) add(nodeId(s.id), nodeId(h), "answers")
    for (const p of s.uses) add(nodeId(s.id), nodeId(p), "uses")
  }

  const lines = ["flowchart LR"]
  for (const g of groups) {
    lines.push(`  subgraph grp_${g.key}["${g.title}"]`)
    for (const n of g.nodes) lines.push(`    ${n.node}["${n.text}"]`)
    lines.push("  end")
  }
  for (const e of [...edges.values()].sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to) || cmp(a.label, b.label))) {
    lines.push(`  ${e.from} -->|"${e.label}"| ${e.to}`)
  }
  for (const g of groups) lines.push(`  classDef c_${g.key} stroke-width:1px`)
  for (const g of groups) lines.push(`  class ${g.nodes.map((n) => n.node).join(",")} c_${g.key}`)
  return `${lines.join("\n")}\n`
}
