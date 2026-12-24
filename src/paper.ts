import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
import type { ZodType } from "zod"

import { proseRefs } from "./checks.ts"
import { canonicalJson, sha256 } from "./hash.ts"
import { IssueLog } from "./issues.ts"
import { formatRef } from "./paper-ref.ts"
import { MaterialsSchema, OutlineSchema, PaperSchema, ReviewSchema, RevisionSchema, ScopeSchema, SnapshotSchema, SUPPORTED_MAJOR } from "./paper-schema.ts"
import type { Materials, Outline, OutlineSectionRecord, Paper, Review, Revision, Scope, Snapshot } from "./paper-schema.ts"
import { isResolved, mountStudies, readRootFile, recordHash, resolveRef, type MountedStudy, type ReaderRoot, type RootFile } from "./root.ts"
import { extractAnchor } from "./text.ts"

export { isResolved, pathFromRoot as pathFromPaper, recordHash, reportSectionHash, reportSectionText, resolveRef, type Resolved } from "./root.ts"

// Reads a paper root (the folder with PAPER.yaml) and the studies it points to. A paper never writes to a study: the studies are only read.

export type PaperFile<T> = RootFile<T>

/** A study a paper draws on, under the alias PAPER.yaml gives it. */
export type PaperStudy = MountedStudy

export interface PaperRoot extends ReaderRoot {
  config?: PaperFile<Paper>
  scope?: PaperFile<Scope>
  materials?: PaperFile<Materials>
  outline?: PaperFile<Outline>
  /** The paper's own prose (`text.md`), when the file exists. */
  text?: string
  reviews: PaperFile<Review>[]
  snapshots: PaperFile<Snapshot>[]
  /** The work between two snapshots (`revisions/vN.yaml`), sorted by version. */
  revisions: PaperFile<Revision>[]
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const listDir = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).sort(cmp) : [])
/** The number of a version or ID: 3 for `v3`, 12 for `A-12`. */
export const numberOf = (name: string): number => Number(/\d+/.exec(name)?.[0] ?? 0)

/** Reads a paper root and validates the studies it names. Never throws for a malformed paper: problems are recorded in `issues`. */
export function loadPaper(dir: string): PaperRoot {
  const root = resolve(dir)
  const paper: PaperRoot = { root, marker: "PAPER.yaml", reviews: [], snapshots: [], revisions: [], studies: new Map(), issues: new IssueLog() }
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    paper.issues.add("E-SCHEMA", "", ".", `'${dir}' is not a directory`)
    return paper
  }
  if (!existsSync(join(root, "PAPER.yaml"))) {
    paper.issues.add("E-SCHEMA", "", "PAPER.yaml", "PAPER.yaml is missing; this is not a paper root")
    return paper
  }
  paper.config = readRootFile(paper, "PAPER.yaml", PaperSchema)
  if (paper.config && paper.config.data.schema_version.split(".")[0] !== SUPPORTED_MAJOR)
    paper.issues.add("E-SCHEMA", "", "PAPER.yaml", `schema_version ${paper.config.data.schema_version} is not supported; this version reads ${SUPPORTED_MAJOR}.x`)

  mountStudies(paper, paper.config?.data.studies ?? {})

  for (const [file, schema, key] of [
    ["scope.yaml", ScopeSchema, "scope"],
    ["materials.yaml", MaterialsSchema, "materials"],
    ["outline.yaml", OutlineSchema, "outline"],
  ] as const) {
    if (existsSync(join(root, file))) (paper as unknown as Record<string, unknown>)[key] = readRootFile(paper, file, schema as ZodType<unknown>)
    else paper.issues.add("E-SCHEMA", "", file, `${file} is missing`)
  }
  if (existsSync(join(root, "text.md"))) paper.text = readFileSync(join(root, "text.md"), "utf8")

  for (const name of listDir(join(root, "reviews")).filter((n) => n.endsWith(".yaml"))) {
    const id = name.replace(/\.yaml$/, "")
    const review = readRootFile(paper, `reviews/${name}`, ReviewSchema, id)
    if (!review) continue
    if (review.data.id !== id) paper.issues.add("E-SCHEMA", review.data.id, review.file, `the file is named ${name} but the ID is ${review.data.id}`)
    paper.reviews.push(review)
  }
  for (const name of listDir(join(root, "snapshots")).filter((n) => n.endsWith(".yaml"))) {
    const id = name.replace(/\.yaml$/, "")
    const snapshot = readRootFile(paper, `snapshots/${name}`, SnapshotSchema, id)
    if (!snapshot) continue
    if (snapshot.data.version !== id) paper.issues.add("E-SCHEMA", id, snapshot.file, `the file is named ${name} but the version is ${snapshot.data.version}`)
    paper.snapshots.push(snapshot)
  }
  paper.snapshots.sort((a, b) => numberOf(a.data.version) - numberOf(b.data.version))
  for (const name of listDir(join(root, "revisions")).filter((n) => n.endsWith(".yaml"))) {
    const id = name.replace(/\.yaml$/, "")
    const revision = readRootFile(paper, `revisions/${name}`, RevisionSchema, id)
    if (!revision) continue
    if (revision.data.version !== id) paper.issues.add("E-SCHEMA", id, revision.file, `the file is named ${name} but the version is ${revision.data.version}`)
    paper.revisions.push(revision)
  }
  paper.revisions.sort((a, b) => numberOf(a.data.version) - numberOf(b.data.version))
  return paper
}

// ---------------------------------------------------------------- paper text

/** The paper's own text under an anchor, or undefined when text.md or the heading is missing. */
export function ownText(paper: PaperRoot, section: OutlineSectionRecord): string | undefined {
  if (section.text === undefined) return undefined
  const [file = "", anchor = ""] = section.text.split("#")
  if (file !== "text.md") {
    const path = join(paper.root, file)
    return existsSync(path) ? extractAnchor(readFileSync(path, "utf8"), anchor) : undefined
  }
  return paper.text === undefined ? undefined : extractAnchor(paper.text, anchor)
}

/**
 * The hash of what a paper section says: its own text, or the report section it takes.
 * The blocks after an own text count too; a section without blocks hashes its text alone, so the snapshots taken before blocks existed stay valid.
 */
export function paperSectionHash(paper: PaperRoot, section: OutlineSectionRecord): string | undefined {
  if (section.from !== undefined) {
    const resolved = resolveRef(paper, section.from)
    return isResolved(resolved) ? recordHash(resolved) : undefined
  }
  const body = ownText(paper, section)
  if (body === undefined) return undefined
  return section.blocks.length === 0 ? sha256(body) : sha256(`${body}\n${canonicalJson(section.blocks)}`)
}

export const activeSections = (paper: PaperRoot): OutlineSectionRecord[] => (paper.outline?.data.sections ?? []).filter((s) => s.status !== "retired")

/** Every reference to a study object in a paper section: declared ones, the products of its blocks and those written in its own text. */
export function sectionRefs(paper: PaperRoot, section: OutlineSectionRecord): string[] {
  const refs = [...section.answers, ...section.uses, ...(section.from ? [section.from] : []), ...(section.overrides ? [section.overrides] : []), ...section.blocks.map((b) => b.product)]
  const body = ownText(paper, section) ?? ""
  return [...refs, ...proseRefs(body)]
}

// ----------------------------------------------------------------- inventory

/**
 * What the paper could draw on: the selected hypotheses and everything they reach through their sources, datasets, products, rules and the report sections that answer them.
 * It is derived from the references, not stored. References between hypotheses (`tests`, `serves`) are not followed, so another hypothesis is not pulled in.
 */
export function inventory(paper: PaperRoot): string[] {
  const found = new Set<string>()
  for (const item of paper.scope?.data.selected ?? []) {
    const start = resolveRef(paper, item.ref)
    if (!isResolved(start)) continue
    const study = start.study.validation
    const reachable = new Map<string, string[]>()
    for (const edge of study.edges) {
      if (edge.rel === "tests" || edge.rel === "serves") continue
      reachable.set(edge.from, [...(reachable.get(edge.from) ?? []), edge.to])
    }
    const answering = study.study.sections.filter((s) => s.section.answers.includes(start.ref.id)).map((s) => s.id)
    // An innovation refers to its hypothesis, not the other way round, so it is added like an answering section.
    const innovations = study.study.innovations.filter((i) => i.data.hypothesis === start.ref.id && i.data.status !== "retired").map((i) => i.id)
    const queue = [start.ref.id, ...answering, ...innovations]
    const seen = new Set<string>()
    while (queue.length > 0) {
      const id = queue.pop()!
      if (seen.has(id)) continue
      seen.add(id)
      queue.push(...(reachable.get(id) ?? []))
    }
    for (const id of seen) found.add(formatRef({ alias: start.ref.alias, id }))
  }
  return [...found].sort(cmp)
}

/** Every study object the paper used: the inventory, what the outline names or the text cites, and what the materials list keeps. Sorted. */
export function usedRefs(paper: PaperRoot): string[] {
  const refs = new Set<string>(inventory(paper))
  for (const s of activeSections(paper)) for (const r of sectionRefs(paper, s)) refs.add(r)
  for (const item of paper.materials?.data.items ?? []) if (item.role !== "dropped") refs.add(item.ref)
  for (const item of paper.scope?.data.selected ?? []) refs.add(item.ref)
  return [...refs].filter((r) => isResolved(resolveRef(paper, r))).sort(cmp)
}

/** The revision being worked on: the one whose version has no snapshot yet. Undefined when there is none. */
export function openRevision(paper: PaperRoot): PaperFile<Revision> | undefined {
  const versions = new Set(paper.snapshots.map((s) => s.data.version))
  return paper.revisions.filter((r) => !versions.has(r.data.version)).at(-1)
}
