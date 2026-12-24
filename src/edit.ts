import { readFileSync } from "node:fs"
import { join } from "node:path"
import { isMap, isSeq, parseDocument, type Document, type YAMLMap } from "yaml"

import { writeAtomic } from "./fs.ts"
import type { Kind, Study } from "./study.ts"

export type Path = (string | number)[]

/** Where an object lives in its file: the file and the path of the object inside the YAML document. */
export interface Location {
  kind: Kind
  file: string
  /** Path to the object's own map; empty when the whole file is the object. */
  base: Path
}

const PRODUCTS = "products/products.yaml"
const REPORT = "presentation/report.yaml"

/** Reads a YAML file as a document that keeps comments and layout, lets `change` edit it and writes it back. Nothing is written when `change` returns false. The file is replaced atomically (a temporary file in the same directory, then a rename). */
export function editYaml<T>(root: string, file: string, change: (doc: Document) => T | false): T | false {
  const path = join(root, file)
  const doc = parseDocument(readFileSync(path, "utf8"))
  if (doc.errors.length > 0) throw new Error(`${file}: ${doc.errors[0]!.message}`)
  const result = change(doc)
  if (result === false) return false
  writeAtomic(path, doc.toString({ lineWidth: 0, flowCollectionPadding: false }))
  return result
}

/** The index of the entry with this `id` in a sequence of maps. */
function indexOfId(doc: Document, seq: string, id: string): number {
  const node = doc.get(seq, true)
  if (!isSeq(node)) return -1
  return node.items.findIndex((item) => isMap(item) && item.get("id") === id)
}

/** Finds where an object is stored and how to reach it in the document. Products and report sections share a file with their neighbours. */
export function locate(study: Study, doc: (file: string) => Document, id: string): Location | undefined {
  const plain = (kind: Kind, file: string | undefined): Location | undefined => (file === undefined ? undefined : { kind, file, base: [] })
  return (
    plain("source", study.sources.find((x) => x.id === id)?.file) ??
    plain("hypothesis", study.hypotheses.find((x) => x.id === id)?.file) ??
    plain("innovation", study.innovations.find((x) => x.id === id)?.file) ??
    plain("question", study.questions.find((x) => x.id === id)?.file) ??
    plain("dataset", study.datasets.find((x) => x.id === id)?.file) ??
    plain("rule", study.rules.find((x) => x.id === id)?.file) ??
    (study.products.some((p) => p.id === id) && study.products.find((p) => p.id === id)?.declared
      ? { kind: "product", file: PRODUCTS, base: ["products", indexOfId(doc(PRODUCTS), "products", id)] }
      : undefined) ??
    (study.sections.some((s) => s.id === id) ? { kind: "section", file: REPORT, base: ["sections", indexOfId(doc(REPORT), "sections", id)] } : undefined)
  )
}

/** Adds a value to a list in a document, creating the list when it is missing or empty. */
export function addToList(doc: Document, path: Path, value: unknown): void {
  const existing = doc.getIn(path, true)
  if (isSeq(existing)) doc.addIn(path, doc.createNode(value))
  else doc.setIn(path, doc.createNode([value]))
}

/** Reads a list from a document as plain values (an empty list when it is missing). */
export function listAt(doc: Document, path: Path): unknown[] {
  const node = doc.getIn(path, true)
  return isSeq(node) ? (node.toJSON() as unknown[]) : []
}

/** Removes the entries of a list that satisfy `match`. Returns how many were removed. */
export function removeFromList(doc: Document, path: Path, match: (value: unknown) => boolean): number {
  const node = doc.getIn(path, true)
  if (!isSeq(node)) return 0
  let removed = 0
  for (let i = node.items.length - 1; i >= 0; i--) {
    const item = node.items[i]
    const value = isMap(item) || isSeq(item) ? item.toJSON() : (item as { value?: unknown }).value
    if (match(value)) {
      node.items.splice(i, 1)
      removed++
    }
  }
  return removed
}

/** Inserts a key right after another key of a map, or at the end when the other key is not there. */
export function insertAfter(doc: Document, map: YAMLMap, after: string, key: string, value: unknown): void {
  const existing = map.items.findIndex((pair) => String((pair.key as { value?: unknown }).value) === key)
  if (existing >= 0) {
    map.set(key, value)
    return
  }
  const index = map.items.findIndex((pair) => String((pair.key as { value?: unknown }).value) === after)
  const pair = doc.createPair(key, value)
  if (index < 0) map.items.push(pair)
  else map.items.splice(index + 1, 0, pair)
}
