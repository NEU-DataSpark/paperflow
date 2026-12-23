import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, posix } from "node:path"
import { stringify } from "yaml"

import { activeSections, inventory, isResolved, paperSectionHash, pathFromPaper, recordHash, resolveRef, sectionRefs, type PaperRoot, type Resolved } from "./paper.ts"
import { parseRef } from "./paper-ref.ts"
import type { Snapshot } from "./paper-schema.ts"
import { changedSections, EXPORT_BLOCKERS, hasErrors, validatePaper } from "./paper-validate.ts"
import type { Issue } from "./issues.ts"
import { textBlocks } from "./text.ts"

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** Every study object the paper used: the inventory, what the outline names or the text cites, and what the materials list keeps. Sorted. */
export function usedRefs(paper: PaperRoot): string[] {
  const refs = new Set<string>(inventory(paper))
  for (const s of activeSections(paper)) for (const r of sectionRefs(paper, s)) refs.add(r)
  for (const item of paper.materials?.data.items ?? []) if (item.role !== "dropped") refs.add(item.ref)
  for (const item of paper.scope?.data.selected ?? []) refs.add(item.ref)
  return [...refs].filter((r) => isResolved(resolveRef(paper, r))).sort(cmp)
}

export interface Outcome<T> {
  ok: boolean
  /** Why the command did not do its work. Empty when it did. */
  reasons: string[]
  issues: Issue[]
  result?: T
}

const nextVersion = (paper: PaperRoot) => `v${(paper.snapshots.at(-1) ? Number(paper.snapshots.at(-1)!.data.version.slice(1)) : 0) + 1}`

/** Writes `snapshots/vN.yaml`: the hash of every object the paper used and of every section's text. Refuses while the paper has errors. */
export function takeSnapshot(dir: string): Outcome<{ version: string; file: string; objects: number; sections: number }> {
  const v = validatePaper(dir)
  if (hasErrors(v.issues)) return { ok: false, reasons: ["the paper has errors; fix them before taking a snapshot"], issues: v.issues }
  const paper = v.paper
  const objects = usedRefs(paper).map((ref) => ({ ref, sha256: recordHash(resolveRef(paper, ref) as Resolved)! }))
  const sections = activeSections(paper)
    .map((s) => ({ id: s.id, sha256: paperSectionHash(paper, s) }))
    .filter((s): s is { id: string; sha256: string } => s.sha256 !== undefined)
    .sort((a, b) => cmp(a.id, b.id))
  const version = nextVersion(paper)
  const snapshot: Snapshot = { schema_version: "1.0", version, ...(paper.snapshots.at(-1) ? { based_on: paper.snapshots.at(-1)!.data.version } : {}), objects, sections }
  const file = `snapshots/${version}.yaml`
  mkdirSync(dirname(join(paper.root, file)), { recursive: true })
  writeFileSync(join(paper.root, file), stringify(snapshot, { lineWidth: 0 }))
  return { ok: true, reasons: [], issues: v.issues, result: { version, file, objects: objects.length, sections: sections.length } }
}

// ------------------------------------------------------------------ the index

export interface IndexedFile {
  role: string
  path: string
  sha256: string
}

export interface IndexedProduct {
  ref: string
  as?: string
  record: string
  files: IndexedFile[]
}

export interface PaperIndex {
  paper: { name: string; title?: string; language?: string; venue?: string; snapshot: string }
  sections: {
    id: string
    title: string
    kind: string
    answers: string[]
    /**
     * Where the text is: the paper's own file and anchor, or the report section it takes (its record and text blocks). Markers in the text are left as written.
     * An own text lists the products it shows after the text in `blocks`, in order; a report section's blocks stay in its record.
     */
    content:
      | { type: "own"; file: string; anchor: string; blocks?: { product: string; as: string; chart?: string }[] }
      | { type: "report"; ref: string; record: string; texts: { file: string; anchor: string }[] }
    /** For an own text that replaces a report section: the section it replaces. */
    overrides?: string
    products: IndexedProduct[]
    sources: { ref: string; record: string }[]
  }[]
  appendix: {
    datasets: { ref: string; record: string; manifest: string }[]
    rules: { ref: string; record: string }[]
    verdicts: { ref: string; status: string; record: string }[]
  }
}

function productEntry(paper: PaperRoot, resolved: Resolved, as?: string): IndexedProduct {
  const study = resolved.study.validation.study
  const envelope = study.products.find((p) => p.id === resolved.ref.id)?.envelope
  return {
    ref: `${resolved.ref.alias}:${resolved.ref.id}`,
    ...(as ? { as } : {}),
    record: pathFromPaper(paper, resolved.study, resolved.registered.file),
    files: (envelope?.data.outputs ?? [])
      .map((o) => ({ role: o.role, path: pathFromPaper(paper, resolved.study, posix.join(envelope!.dir, o.path)), sha256: o.sha256 }))
      .sort((a, b) => cmp(a.path, b.path)),
  }
}

/**
 * The index a typesetting tool reads: locations and hashes, in a fixed order, nothing resolved and nothing formatted.
 * Refuses unless the paper has no errors, nothing that blocks an export, and is exactly the latest snapshot.
 */
export function buildIndex(dir: string): Outcome<PaperIndex> {
  const v = validatePaper(dir)
  const paper = v.paper
  const reasons: string[] = []
  if (hasErrors(v.issues)) reasons.push("the paper has errors")
  const blockers = v.issues.filter((i) => (EXPORT_BLOCKERS as readonly string[]).includes(i.code))
  if (blockers.length > 0) reasons.push(`the paper has ${[...new Set(blockers.map((b) => b.code))].join(", ")}`)
  const latest = paper.snapshots.at(-1)
  if (!latest) reasons.push("there is no snapshot; run paperflow paper snapshot first")
  else {
    const changed = changedSections(paper)
    if (changed.length > 0) reasons.push(`the paper changed since ${latest.data.version} (${changed.join(", ")}); take a new snapshot`)
  }
  if (reasons.length > 0 || !latest || !paper.config) return { ok: false, reasons, issues: v.issues }

  const sections: PaperIndex["sections"] = activeSections(paper)
    .map((s) => {
      const refs = [...new Set(sectionRefs(paper, s))].sort(cmp)
      const products: IndexedProduct[] = []
      const sources: { ref: string; record: string }[] = []
      let content: PaperIndex["sections"][number]["content"]
      const asOf = new Map<string, string>()
      if (s.from) {
        const report = resolveRef(paper, s.from) as Resolved
        const study = report.study.validation.study
        const section = study.sections.find((x) => x.id === report.ref.id)!
        for (const b of section.section.blocks) if (b.product && b.as) asOf.set(b.product, b.as)
        for (const b of section.section.blocks) if (b.product) refs.push(`${report.ref.alias}:${b.product}`)
        content = {
          type: "report",
          ref: s.from,
          record: pathFromPaper(paper, report.study, report.registered.file),
          texts: textBlocks(study, section).map((b) => ({ file: pathFromPaper(paper, report.study, b.file), anchor: b.anchor })),
        }
      } else {
        const [file = "", anchor = ""] = s.text!.split("#")
        const blocks = s.blocks.map((b) => ({ product: b.product, as: b.as, ...(b.chart !== undefined ? { chart: b.chart } : {}) }))
        content = { type: "own", file, anchor, ...(blocks.length > 0 ? { blocks } : {}) }
      }
      for (const ref of [...new Set(refs)].sort(cmp)) {
        const resolved = resolveRef(paper, ref)
        if (!isResolved(resolved)) continue
        if (resolved.ref.kind === "product") products.push(productEntry(paper, resolved, asOf.get(resolved.ref.id)))
        if (resolved.ref.kind === "source") sources.push({ ref, record: pathFromPaper(paper, resolved.study, resolved.registered.file) })
      }
      return { id: s.id, title: s.title, kind: s.kind, answers: [...s.answers].sort(cmp), content, ...(s.overrides ? { overrides: s.overrides } : {}), products, sources }
    })
    .sort((a, b) => cmp(a.id, b.id))

  const appendix: PaperIndex["appendix"] = { datasets: [], rules: [], verdicts: [] }
  for (const ref of usedRefs(paper)) {
    const resolved = resolveRef(paper, ref)
    if (!isResolved(resolved)) continue
    const study = resolved.study.validation.study
    const record = pathFromPaper(paper, resolved.study, resolved.registered.file)
    if (resolved.ref.kind === "dataset") {
      const dataset = study.datasets.find((d) => d.id === resolved.ref.id)!
      appendix.datasets.push({ ref, record, manifest: pathFromPaper(paper, resolved.study, posix.join(dataset.dir, dataset.data.manifest)) })
    } else if (resolved.ref.kind === "rule") appendix.rules.push({ ref, record })
    else if (resolved.ref.kind === "hypothesis" && parseRef(ref)) {
      const verdict = study.hypotheses.find((h) => h.id === resolved.ref.id)?.data.verdict?.status
      if (verdict) appendix.verdicts.push({ ref, status: verdict, record })
    }
  }

  const c = paper.config.data
  return {
    ok: true,
    reasons: [],
    issues: v.issues,
    result: {
      paper: { name: c.name, ...(c.title ? { title: c.title } : {}), ...(c.language ? { language: c.language } : {}), ...(c.venue ? { venue: c.venue } : {}), snapshot: latest.data.version },
      sections,
      appendix,
    },
  }
}
