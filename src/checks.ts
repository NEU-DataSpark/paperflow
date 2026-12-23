import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { readTable, type CsvTable } from "./csv.ts"
import { parseCellRef, parseRef } from "./paper-ref.ts"
import { isResolved, resolveRef, type ReaderRoot, type Resolved } from "./root.ts"
import { CELL_RE, CITE_RE, findBareNumber } from "./text.ts"

// The checks a paper and a poster make on what they write and show: numbers are cell references, citations are sources, charts are declared and products are sound.

const keyOf = (row: Record<string, string>, key: readonly string[]) => key.map((k) => row[k] ?? "").join("|")

/** Resolves a reference and reports it once when it does not resolve. */
export function needRef(reader: ReaderRoot, text: string, id: string, file: string): Resolved | undefined {
  const resolved = resolveRef(reader, text)
  if (isResolved(resolved)) return resolved
  if (resolved.error) reader.issues.add("E-REF", id, file, resolved.error)
  return undefined
}

/** Reads the data table of a product once. */
export function tableReader(): (product: Resolved) => CsvTable | undefined {
  const tables = new Map<string, CsvTable | undefined>()
  return (r) => {
    const key = `${r.ref.alias}:${r.ref.id}`
    if (!tables.has(key)) {
      const study = r.study.validation.study
      const envelope = study.products.find((p) => p.id === r.ref.id)?.envelope
      const output = envelope?.data.outputs.find((o) => o.role === "data")
      const path = envelope && output ? join(study.root, envelope.dir, output.path) : undefined
      tables.set(key, path && existsSync(path) ? readTable(readFileSync(path, "utf8")) : undefined)
    }
    return tables.get(key)
  }
}

export interface ProseCheck {
  reader: ReaderRoot
  table: (product: Resolved) => CsvTable | undefined
  /** Where the text is, for the issue: the section or block, and the file. */
  id: string
  file: string
}

/** Checks a piece of the root's own prose: no bare number, every citation is a source and every cell exists. */
export function checkProse({ reader, table: tableOf, id, file }: ProseCheck, body: string): void {
  const log = reader.issues
  const number = findBareNumber(body)
  if (number !== undefined)
    log.add("E-NUMBER", id, file, `bare number ${number} in text; write it as a {{cell:...}} reference or as {{literal: ...}}, or put a name that contains digits in a code span`)
  for (const m of body.matchAll(CITE_RE)) {
    const source = needRef(reader, m[1]!, id, file)
    if (source && source.registered.kind !== "source") log.add("E-REF", id, file, `${m[1]} is not a source`)
    if (source?.registered.kind === "source") {
      const verified = source.study.validation.study.sources.find((x) => x.id === source.ref.id)?.data.verified?.status
      if (verified !== "verified") log.add("W-UNVERIFIED", m[1]!, file, `${m[1]} is cited in ${id} but its source is not verified`)
    }
  }
  for (const m of body.matchAll(CELL_RE)) {
    const cell = parseCellRef(`${m[1]}#${m[2]}@${m[3]}`)
    if (!cell) {
      log.add("E-REF", id, file, `{{cell:${m[1]}#${m[2]}@${m[3]}}} is not a reference of the form alias:P-001#key@column`)
      continue
    }
    const product = needRef(reader, `${cell.alias}:${cell.product}`, id, file)
    if (!product) continue
    const study = product.study.validation.study
    const envelope = study.products.find((p) => p.id === cell.product)?.envelope
    const table = tableOf(product)
    if (!envelope || !table) log.add("E-KEY", id, file, `${cell.alias}:${cell.product} has no data table`)
    else if (!table.rows.find((r) => keyOf(r, envelope.data.key ?? []) === cell.key)) log.add("E-KEY", id, file, `${cell.alias}:${cell.product} has no row with key ${cell.key}`)
    else if (!table.header.includes(cell.column)) log.add("E-KEY", id, file, `${cell.alias}:${cell.product} has no column ${cell.column}`)
  }
}

/** The references a piece of prose makes with its cell and citation markers. */
export function proseRefs(body: string): string[] {
  return [...[...body.matchAll(/\{\{cell:([^#}\s]+)#/g)].map((m) => m[1]!), ...[...body.matchAll(/\{\{cite:([^}\s]+)\}\}/g)].map((m) => m[1]!)]
}

/** Checks a block that places a product: the product exists and a named chart is one it declares. */
export function checkBlock(reader: ReaderRoot, block: { product: string; chart?: string }, id: string, file: string): void {
  const product = needRef(reader, block.product, id, file)
  if (!product || block.chart === undefined) return
  const envelope = product.study.validation.study.products.find((p) => p.id === product.ref.id)?.envelope
  if (envelope && !(envelope.data.charts ?? []).some((c) => c.id === block.chart)) reader.issues.add("E-CHART", id, file, `${block.product} declares no chart ${block.chart}`)
}

export interface ProductProblem {
  ref: string
  /** `partial` is the one state a poster may show, when it says the results are preliminary. */
  state: "unbuilt" | "partial" | "failed" | "not_computed" | "stale"
  message: string
}

/** The products among `refs` that are not sound: not built, not `ok`, or stale. Stale wins over partial: an outdated partial result is outdated. */
export function productProblems(reader: ReaderRoot, refs: Iterable<string>): ProductProblem[] {
  const problems: ProductProblem[] = []
  for (const text of [...new Set(refs)].sort()) {
    if (parseRef(text)?.kind !== "product") continue
    const resolved = resolveRef(reader, text)
    if (!isResolved(resolved)) continue
    const validation = resolved.study.validation
    const envelope = validation.study.products.find((p) => p.id === resolved.ref.id)?.envelope
    const stale = validation.stale.find((s) => s.id === resolved.ref.id)
    if (!envelope) problems.push({ ref: text, state: "unbuilt", message: "has not been built" })
    else if (envelope.data.status !== "ok" && envelope.data.status !== "partial") problems.push({ ref: text, state: envelope.data.status, message: `is ${envelope.data.status}` })
    else if (stale) problems.push({ ref: text, state: "stale", message: `is stale: ${stale.reason}` })
    else if (envelope.data.status === "partial") problems.push({ ref: text, state: "partial", message: "is partial" })
  }
  return problems
}
