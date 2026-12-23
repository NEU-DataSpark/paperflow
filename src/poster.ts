import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { isAbsolute, join, relative, resolve } from "node:path"

import { proseRefs } from "./checks.ts"
import { sha256 } from "./hash.ts"
import { IssueLog } from "./issues.ts"
import { SUPPORTED_MAJOR } from "./paper-schema.ts"
import { PanelsSchema, PosterSchema, PosterSnapshotSchema, type Panels, type Poster, type PosterContentRecord, type PosterSnapshot } from "./poster-schema.ts"
import { indexedProduct, isResolved, mountStudies, pathFromRoot, readRootFile, resolveRef, type IndexedProduct, type ReaderRoot, type RootFile } from "./root.ts"
import { extractAnchor } from "./text.ts"

// Reads a poster root (the folder with POSTER.yaml) and the studies it points to, and lays out what it shows.

export interface PosterRoot extends ReaderRoot {
  config?: RootFile<Poster>
  panels?: RootFile<Panels>
  snapshots: RootFile<PosterSnapshot>[]
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const numberOf = (version: string) => Number(version.slice(1))

/** Reads a poster root and validates the studies it names. Never throws for a malformed poster: problems are recorded in `issues`. */
export function loadPoster(dir: string): PosterRoot {
  const root = resolve(dir)
  const poster: PosterRoot = { root, marker: "POSTER.yaml", snapshots: [], studies: new Map(), issues: new IssueLog() }
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    poster.issues.add("E-SCHEMA", "", ".", `'${dir}' is not a directory`)
    return poster
  }
  if (!existsSync(join(root, "POSTER.yaml"))) {
    poster.issues.add("E-SCHEMA", "", "POSTER.yaml", "POSTER.yaml is missing; this is not a poster root")
    return poster
  }
  poster.config = readRootFile(poster, "POSTER.yaml", PosterSchema)
  if (poster.config && poster.config.data.schema_version.split(".")[0] !== SUPPORTED_MAJOR)
    poster.issues.add("E-SCHEMA", "", "POSTER.yaml", `schema_version ${poster.config.data.schema_version} is not supported; this version reads ${SUPPORTED_MAJOR}.x`)
  mountStudies(poster, poster.config?.data.studies ?? {})

  if (existsSync(join(root, "panels.yaml"))) poster.panels = readRootFile(poster, "panels.yaml", PanelsSchema)
  else poster.issues.add("E-SCHEMA", "", "panels.yaml", "panels.yaml is missing")

  const snapshots = join(root, "snapshots")
  for (const name of (existsSync(snapshots) ? readdirSync(snapshots) : []).filter((n) => n.endsWith(".yaml")).sort(cmp)) {
    const id = name.replace(/\.yaml$/, "")
    const snapshot = readRootFile(poster, `snapshots/${name}`, PosterSnapshotSchema, id)
    if (!snapshot) continue
    if (snapshot.data.version !== id) poster.issues.add("E-SCHEMA", id, snapshot.file, `the file is named ${name} but the version is ${snapshot.data.version}`)
    poster.snapshots.push(snapshot)
  }
  poster.snapshots.sort((a, b) => numberOf(a.data.version) - numberOf(b.data.version))
  return poster
}

// --------------------------------------------------------------- own content

export interface PlacedBlock {
  /** Where the block is, as schema issues name it: `panels.0.blocks.1`, or `panels.0.blocks.1.row.0` inside a row. */
  id: string
  block: PosterContentRecord & { row?: unknown }
}

/** Every block of the poster in reading order, a row followed by the blocks in it. */
export function placedBlocks(poster: PosterRoot): PlacedBlock[] {
  return (poster.panels?.data.panels ?? []).flatMap((panel, p) =>
    panel.blocks.flatMap((block, b) => {
      const id = `panels.${p}.blocks.${b}`
      return [{ id, block }, ...(block.row ?? []).map((inner, r) => ({ id: `${id}.row.${r}`, block: inner }))]
    }),
  )
}

/** The path of a file of the poster relative to its root, or undefined when it lies outside. */
export function insideRoot(poster: PosterRoot, path: string): string | undefined {
  const rel = relative(poster.root, resolve(poster.root, path))
  return rel === "" || rel.startsWith("..") || isAbsolute(rel) ? undefined : rel.split("\\").join("/")
}

const isFile = (path: string) => existsSync(path) && statSync(path).isFile()

/** A file of the poster that exists inside its root, or undefined. */
export function ownFile(poster: PosterRoot, path: string): string | undefined {
  const rel = insideRoot(poster, path)
  return rel !== undefined && isFile(join(poster.root, rel)) ? rel : undefined
}

/** The prose a text block shows (`file.md#anchor`), or undefined when the file or the heading is missing. */
export function posterText(poster: PosterRoot, ref: string): string | undefined {
  const [file = "", anchor = ""] = ref.split("#")
  const rel = ownFile(poster, file)
  return rel === undefined ? undefined : extractAnchor(readFileSync(join(poster.root, rel), "utf8"), anchor)
}

export interface OwnWords {
  id: string
  file: string
  body: string
}

/** Every string the poster says in its own words, with where it is. The number and reference rules hold for all of them. */
export function ownWords(poster: PosterRoot): OwnWords[] {
  const out: OwnWords[] = []
  const add = (id: string, file: string, body: string | undefined) => {
    if (body !== undefined) out.push({ id, file, body })
  }
  const config = poster.config?.data
  for (const key of ["title", "subtitle", "preliminary"] as const) add(key, "POSTER.yaml", config?.[key])
  for (const [p, panel] of (poster.panels?.data.panels ?? []).entries()) add(`panels.${p}.title`, "panels.yaml", panel.title)
  for (const { id, block } of placedBlocks(poster)) {
    add(id, "panels.yaml", block.heading)
    for (const stat of block.stats ?? []) {
      add(id, "panels.yaml", stat.value)
      add(id, "panels.yaml", stat.label)
    }
    for (const h of block.hypotheses ?? []) add(id, "panels.yaml", h.label)
    if (block.text !== undefined) add(id, block.text.split("#")[0]!, posterText(poster, block.text))
  }
  return out
}

/** Every study object the poster shows: the hypotheses and products its blocks name, and what its own words cite. Sorted; only references that resolve. */
export function posterRefs(poster: PosterRoot): string[] {
  const refs = [
    ...placedBlocks(poster).flatMap(({ block }) => [...(block.product ? [block.product] : []), ...(block.hypotheses ?? []).map((h) => h.ref)]),
    ...ownWords(poster).flatMap((w) => proseRefs(w.body)),
  ]
  return [...new Set(refs)].filter((r) => isResolved(resolveRef(poster, r))).sort(cmp)
}

/** The hash of every file the poster is made of, sorted by path. */
export function posterFiles(poster: PosterRoot): { path: string; sha256: string }[] {
  const names = ["POSTER.yaml", "panels.yaml"]
  const logo = poster.config?.data.theme?.logo
  if (logo) names.push(logo)
  for (const { block } of placedBlocks(poster)) {
    if (block.text !== undefined) names.push(block.text.split("#")[0]!)
    if (block.asset !== undefined) names.push(block.asset)
  }
  const files = new Set(names.map((n) => ownFile(poster, n)).filter((n): n is string => n !== undefined))
  return [...files].sort(cmp).map((path) => ({ path, sha256: sha256(readFileSync(join(poster.root, path))) }))
}

// -------------------------------------------------------------------- layout

export type LaidBlock = { heading?: string } & (
  | { type: "text"; file: string; anchor: string; style: string }
  | { type: "stats"; items: { value: string; label: string }[] }
  | { type: "product"; product: string; as: string; chart?: string }
  /** `status` is the verdict the hypothesis records (`untested` without one), or null when the reference does not resolve. */
  | { type: "hypotheses"; items: { ref: string; label: string; status: string | null; record?: string }[] }
  | { type: "asset"; path: string; alt: string }
  | { type: "row"; blocks: LaidBlock[] }
)

export interface PosterLayout {
  poster: Omit<Poster, "studies" | "schema_version">
  panels: { title: string; blocks: LaidBlock[] }[]
  products: IndexedProduct[]
  sources: { ref: string; record: string }[]
}

function laidBlock(poster: PosterRoot, block: PosterContentRecord & { row?: PosterContentRecord[] }): LaidBlock {
  const heading = block.heading !== undefined ? { heading: block.heading } : {}
  if (block.row) return { ...heading, type: "row", blocks: block.row.map((b) => laidBlock(poster, b)) }
  if (block.text !== undefined) {
    const [file = "", anchor = ""] = block.text.split("#")
    return { ...heading, type: "text", file, anchor, style: block.style ?? "plain" }
  }
  if (block.stats) return { ...heading, type: "stats", items: block.stats.map((s) => ({ value: s.value, label: s.label })) }
  if (block.product !== undefined) return { ...heading, type: "product", product: block.product, as: block.as!, ...(block.chart !== undefined ? { chart: block.chart } : {}) }
  if (block.hypotheses) {
    const items = block.hypotheses.map((h) => {
      const resolved = resolveRef(poster, h.ref)
      if (!isResolved(resolved)) return { ref: h.ref, label: h.label, status: null }
      const record = resolved.study.validation.study.hypotheses.find((x) => x.id === resolved.ref.id)
      return { ref: h.ref, label: h.label, status: record?.data.verdict?.status ?? "untested", record: pathFromRoot(poster, resolved.study, resolved.registered.file) }
    })
    return { ...heading, type: "hypotheses", items }
  }
  return { ...heading, type: "asset", path: block.asset!, alt: block.alt! }
}

/** What the poster shows, in order: the header, the panels and the study files behind them. Nothing is resolved in the text and nothing is formatted. */
export function posterLayout(poster: PosterRoot): PosterLayout | undefined {
  if (!poster.config || !poster.panels) return undefined
  const { name, title, subtitle, language, event, authors, credits, footer, format, theme, preliminary } = poster.config.data
  const optional = Object.fromEntries(Object.entries({ subtitle, language, event, credits, footer, format, theme, preliminary }).filter(([, v]) => v !== undefined))
  const products: IndexedProduct[] = []
  const sources: { ref: string; record: string }[] = []
  for (const ref of posterRefs(poster)) {
    const resolved = resolveRef(poster, ref)
    if (!isResolved(resolved)) continue
    if (resolved.ref.kind === "product") products.push(indexedProduct(poster, resolved))
    if (resolved.ref.kind === "source") sources.push({ ref, record: pathFromRoot(poster, resolved.study, resolved.registered.file) })
  }
  return {
    poster: { name, title, authors, ...optional },
    panels: poster.panels.data.panels.map((p) => ({ title: p.title, blocks: p.blocks.map((b) => laidBlock(poster, b)) })),
    products,
    sources,
  }
}
