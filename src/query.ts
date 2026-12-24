import { existsSync, readFileSync } from "node:fs"
import { join, posix } from "node:path"

import { readTable, type CsvTable } from "./csv.ts"
import { collectEdges, type Edge } from "./edges.ts"
import type { Kind, Study } from "./study.ts"

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export const KIND_ORDER: Kind[] = ["source", "hypothesis", "innovation", "question", "dataset", "rule", "product", "section"]

/** One object of the study as the query commands show it. */
export interface Entry {
  id: string
  kind: Kind
  title: string
  file: string
  /** The parsed content of the object file (for a product: the registry entry and the envelope). */
  data: unknown
}

/** All objects of a study, sorted by kind and then ID. */
export function listEntries(study: Study): Entry[] {
  const entries: Entry[] = [
    ...study.sources.map((s) => ({ id: s.id, kind: "source" as const, title: typeof s.data.csl?.title === "string" ? s.data.csl.title : "", file: s.file, data: s.data })),
    ...study.hypotheses.map((h) => ({ id: h.id, kind: "hypothesis" as const, title: h.data.title, file: h.file, data: h.data })),
    ...study.innovations.map((i) => ({ id: i.id, kind: "innovation" as const, title: i.data.title, file: i.file, data: i.data })),
    ...study.questions.map((q) => ({ id: q.id, kind: "question" as const, title: q.data.title, file: q.file, data: q.data })),
    ...study.datasets.map((d) => ({ id: d.id, kind: "dataset" as const, title: d.data.title, file: d.file, data: d.data })),
    ...study.rules.map((r) => ({ id: r.id, kind: "rule" as const, title: `version ${r.data.version}`, file: r.file, data: r.data })),
    ...study.products.map((p) => ({
      id: p.id,
      kind: "product" as const,
      title: p.envelope?.data.title ?? "(not built)",
      file: p.envelope?.file ?? "products/products.yaml",
      data: { declared: p.declared, envelope: p.envelope?.data },
    })),
    ...study.sections.map((s) => ({ id: s.id, kind: "section" as const, title: s.section.title, file: s.file, data: s.section })),
  ]
  return entries.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || cmp(a.id, b.id))
}

export interface Related {
  id: string
  kind: Kind
  title: string
  /** Number of references between the starting object and this one. */
  distance: number
}

/**
 * Dependency edges, from the object that depends on another to the one it depends on.
 * A hypothesis depends on its sources, its questions and the products that are evidence for it; a product on its data and rules; a section on what it uses and answers.
 */
function dependencies(edges: readonly Edge[]): { from: string; to: string }[] {
  const pairs: { from: string; to: string }[] = []
  for (const e of edges) {
    switch (e.rel) {
      case "tests": // a product tests a hypothesis: the hypothesis relies on the product
      case "question-of": // a question belongs to a hypothesis: the hypothesis relies on the question
      case "innovation-of": // the hypothesis is researched for what the innovation says is new
      case "report_slot": // a hypothesis names its section: the section answers it
        pairs.push({ from: e.to, to: e.from })
        break
      case "answers": // a product answers a question: the question relies on the product (a section that answers a hypothesis relies on it instead)
        pairs.push(e.expects === "question" ? { from: e.to, to: e.from } : { from: e.from, to: e.to })
        break
      default:
        pairs.push({ from: e.from, to: e.to })
    }
  }
  return pairs
}

function walk(start: string, next: (id: string) => string[], entries: Map<string, Entry>): Related[] {
  const distance = new Map<string, number>([[start, 0]])
  let frontier = [start]
  while (frontier.length > 0) {
    const following: string[] = []
    for (const id of frontier) {
      for (const other of next(id)) {
        if (distance.has(other)) continue
        distance.set(other, distance.get(id)! + 1)
        following.push(other)
      }
    }
    frontier = following
  }
  const related: Related[] = []
  for (const [id, d] of distance) {
    const entry = entries.get(id)
    if (id !== start && entry) related.push({ id, kind: entry.kind, title: entry.title, distance: d })
  }
  return related.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || cmp(a.id, b.id))
}

/** Everything the object relies on, directly or not: its sources, data, rules, and the hypotheses and products around it. */
export function trace(study: Study, id: string): Related[] {
  const entries = new Map(listEntries(study).map((e) => [e.id, e]))
  const edges = collectEdges(study)
  const deps = dependencies(edges)
  // A product is also traced to the hypotheses it tests, which is how a number in the report reaches its hypothesis.
  const tested = edges.filter((e) => e.rel === "tests" || e.rel === "expects").map((e) => (e.rel === "tests" ? { from: e.from, to: e.to } : { from: e.to, to: e.from }))
  return walk(id, (x) => [...deps.filter((d) => d.from === x).map((d) => d.to), ...tested.filter((t) => t.from === x).map((t) => t.to)], entries)
}

/** Everything that relies on the object, directly or not: what a change to it can affect. */
export function impact(study: Study, id: string): Related[] {
  const entries = new Map(listEntries(study).map((e) => [e.id, e]))
  const deps = dependencies(collectEdges(study))
  return walk(id, (x) => deps.filter((d) => d.to === x).map((d) => d.from), entries)
}

export interface CellValue {
  product: string
  key: string
  column: string
  /** The value in the data table, or undefined when the product, row or column does not exist. */
  value?: string
}

/** Reads `P-001#key@column` into its parts; `P-001` alone gives only the product. */
export function parseCellRef(ref: string): { product: string; key?: string; column?: string } | undefined {
  const m = /^([A-Z]-\d+)(?:#([^@]*)(?:@(.+))?)?$/.exec(ref)
  return m ? { product: m[1]!, key: m[2], column: m[3] } : undefined
}

/** The `data` output of a product read as a table, or undefined when the product has no envelope, no data output or the file is missing. Only reads. */
export function productTable(study: Study, product: string): CsvTable | undefined {
  const envelope = study.products.find((p) => p.id === product)?.envelope
  const output = envelope?.data.outputs.find((o) => o.role === "data")
  const path = envelope && output ? join(study.root, posix.join(envelope.dir, output.path)) : undefined
  return path !== undefined && existsSync(path) ? readTable(readFileSync(path, "utf8")) : undefined
}

/** Looks a cell up in the `data` output of its product. Only reads; never computes. */
export function readCell(study: Study, product: string, key: string, column: string): CellValue {
  const envelope = study.products.find((p) => p.id === product)?.envelope
  const output = envelope?.data.outputs.find((o) => o.role === "data")
  const path = envelope && output ? join(study.root, posix.join(envelope.dir, output.path)) : undefined
  if (!envelope || !path || !existsSync(path)) return { product, key, column }
  const table = readTable(readFileSync(path, "utf8"))
  const keyColumns = envelope.data.key ?? []
  const row = table.rows.find((r) => keyColumns.map((k) => r[k] ?? "").join("|") === key)
  return { product, key, column, value: row?.[column] }
}
