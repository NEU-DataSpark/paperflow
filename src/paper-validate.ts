import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { readTable, type CsvTable } from "./csv.ts"
import type { Issue } from "./issues.ts"
import { activeSections, inventory, isResolved, loadPaper, ownText, paperSectionHash, recordHash, resolveRef, sectionRefs, type PaperRoot, type Resolved } from "./paper.ts"
import { parseCellRef, parseRef } from "./paper-ref.ts"
import { paperSectionId } from "./paper-schema.ts"
import { checkRevisions } from "./paper-revision.ts"
import { CELL_RE, CITE_RE, findBareNumber } from "./text.ts"
import { hasErrors } from "./validate.ts"

export interface PaperValidation {
  paper: PaperRoot
  /** What the paper could draw on (see `inventory`). */
  inventory: string[]
  issues: Issue[]
}

/** Warnings that stop `paper export`: the paper is not in a state to be handed to a typesetting tool. */
export const EXPORT_BLOCKERS = ["W-CHANGE-UNLISTED", "W-PAPER-STALE", "W-PRODUCT-NOT-OK", "W-REVIEW-PENDING", "W-REVISION-UNPLANNED"] as const

export { hasErrors }

const keyOf = (row: Record<string, string>, key: readonly string[]) => key.map((k) => row[k] ?? "").join("|")

/** Checks a paper and the references it makes into its studies. The studies are read, never changed. */
export function validatePaper(dir: string): PaperValidation {
  const paper = loadPaper(dir)
  const log = paper.issues
  const sections = paper.outline?.data.sections ?? []
  const sectionIds = new Set(sections.map((s) => s.id))

  /** Resolves a reference and reports it once when it does not resolve. */
  const need = (text: string, id: string, file: string): Resolved | undefined => {
    const resolved = resolveRef(paper, text)
    if (isResolved(resolved)) return resolved
    if (resolved.error) log.add("E-REF", id, file, resolved.error)
    return undefined
  }

  // ------------------------------------------------------------------- scope
  const scope = paper.scope
  const accounted = new Set<string>()
  const selectedResults: string[] = []
  if (scope) {
    for (const entry of [...scope.data.selected.map((s) => ({ ...s, how: "selected" })), ...scope.data.excluded.map((e) => ({ ...e, how: "excluded" }))]) {
      const resolved = need(entry.ref, entry.ref, scope.file)
      if (accounted.has(entry.ref)) log.add("E-SCOPE-CONFLICT", entry.ref, scope.file, `${entry.ref} is listed more than once in the scope (selected or excluded)`)
      accounted.add(entry.ref)
      if (!resolved) continue
      if (entry.how === "selected" && "role" in entry && entry.role === "result") {
        selectedResults.push(entry.ref)
        const study = resolved.study.validation.study
        const status = study.hypotheses.find((h) => h.id === resolved.ref.id)?.data.verdict?.status
        if (status === undefined || status === "untested") log.add("E-UNTESTED-RESULT", entry.ref, scope.file, `${entry.ref} has no verdict yet, so it can only be a limitation, not a result`)
      }
    }
    for (const [alias, study] of paper.studies) {
      for (const h of study.validation?.study.hypotheses ?? []) {
        if (h.data.lifecycle === "retired") continue
        const ref = `${alias}:${h.id}`
        if (!accounted.has(ref)) log.add("W-UNACCOUNTED", ref, scope.file, `${ref} is neither selected nor excluded; a paper must say what it leaves out and why`)
      }
    }
  }

  // --------------------------------------------------------------- materials
  const inv = inventory(paper)
  if (paper.materials) {
    const sorted = new Set<string>()
    for (const item of paper.materials.data.items) {
      need(item.ref, item.ref, paper.materials.file)
      if (sorted.has(item.ref)) log.add("E-MATERIAL-DUP", item.ref, paper.materials.file, `${item.ref} has more than one role`)
      sorted.add(item.ref)
    }
    for (const ref of inv) if (!sorted.has(ref)) log.add("W-UNSORTED", ref, paper.materials.file, `${ref} is in the inventory but has no role in materials.yaml`)
  }

  // ----------------------------------------------------------------- outline
  const outlineFile = paper.outline?.file ?? "outline.yaml"
  const seen = new Set<string>()
  const used = new Set<string>()
  const answered = new Set<string>()
  const tables = new Map<string, CsvTable | undefined>()
  const tableOf = (r: Resolved): CsvTable | undefined => {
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

  for (const s of sections) {
    if (seen.has(s.id)) log.add("E-ID-DUP", s.id, outlineFile, `section ${s.id} appears more than once`)
    seen.add(s.id)
    if (s.status === "retired") continue

    for (const text of [...s.answers, ...s.uses, ...(s.from ? [s.from] : []), ...(s.overrides ? [s.overrides] : [])]) need(text, s.id, outlineFile)
    for (const block of s.blocks) {
      const product = need(block.product, s.id, outlineFile)
      if (!product || block.chart === undefined) continue
      const envelope = product.study.validation.study.products.find((p) => p.id === product.ref.id)?.envelope
      if (envelope && !(envelope.data.charts ?? []).some((c) => c.id === block.chart)) log.add("E-CHART", s.id, outlineFile, `${block.product} declares no chart ${block.chart}`)
    }
    for (const text of s.answers) answered.add(text)
    // A section that takes a report section answers what that report section answers.
    if (s.from) {
      const report = resolveRef(paper, s.from)
      if (isResolved(report)) for (const h of report.study.validation.study.sections.find((x) => x.id === report.ref.id)?.section.answers ?? []) answered.add(`${report.ref.alias}:${h}`)
    }
    for (const text of sectionRefs(paper, s)) used.add(text)

    if (s.text !== undefined) {
      const body = ownText(paper, s)
      if (body === undefined) {
        log.add("E-REF", s.id, outlineFile, `the text ${s.text} was not found`)
      } else {
        const number = findBareNumber(body)
        if (number !== undefined)
          log.add(
            "E-NUMBER",
            s.id,
            s.text.split("#")[0]!,
            `bare number ${number} in text; write it as a {{cell:...}} reference or as {{literal: ...}}, or put a name that contains digits in a code span`,
          )
        for (const m of body.matchAll(CITE_RE)) {
          const source = need(m[1]!, s.id, s.text.split("#")[0]!)
          if (source && source.registered.kind !== "source") log.add("E-REF", s.id, s.text.split("#")[0]!, `${m[1]} is not a source`)
          if (source?.registered.kind === "source") {
            const verified = source.study.validation.study.sources.find((x) => x.id === source.ref.id)?.data.verified?.status
            if (verified !== "verified") log.add("W-UNVERIFIED", m[1]!, s.text.split("#")[0]!, `${m[1]} is cited in ${s.id} but its source is not verified`)
          }
        }
        for (const m of body.matchAll(CELL_RE)) {
          const file = s.text.split("#")[0]!
          const cell = parseCellRef(`${m[1]}#${m[2]}@${m[3]}`)
          if (!cell) {
            log.add("E-REF", s.id, file, `{{cell:${m[1]}#${m[2]}@${m[3]}}} is not a reference of the form alias:P-001#key@column`)
            continue
          }
          const product = need(`${cell.alias}:${cell.product}`, s.id, file)
          if (!product) continue
          const study = product.study.validation.study
          const envelope = study.products.find((p) => p.id === cell.product)?.envelope
          const table = tableOf(product)
          if (!envelope || !table) log.add("E-KEY", s.id, file, `${cell.alias}:${cell.product} has no data table`)
          else if (!table.rows.find((r) => keyOf(r, envelope.data.key ?? []) === cell.key)) log.add("E-KEY", s.id, file, `${cell.alias}:${cell.product} has no row with key ${cell.key}`)
          else if (!table.header.includes(cell.column)) log.add("E-KEY", s.id, file, `${cell.alias}:${cell.product} has no column ${cell.column}`)
        }
      }
    }

    if (s.overrides && s.overrides_sha256) {
      const source = resolveRef(paper, s.overrides)
      const now = isResolved(source) ? recordHash(source) : undefined
      if (now !== undefined && now !== s.overrides_sha256)
        log.add(
          "W-OVERRIDE-SOURCE-CHANGED",
          s.id,
          outlineFile,
          `${s.overrides} has changed since ${s.id} replaced it; read it and decide whether to follow it, then record its new hash as overrides_sha256: ${now}`,
        )
    }
  }

  for (const ref of selectedResults) {
    if (!answered.has(ref)) log.add("W-HYPOTHESIS-OMITTED", ref, outlineFile, `${ref} is selected as a result but no section answers it`)
  }

  // Products the paper shows must be sound; one that is stale, partial or failed is a finding the Author has to settle.
  for (const text of [...used].sort()) {
    const ref = parseRef(text)
    if (ref?.kind !== "product") continue
    const resolved = resolveRef(paper, text)
    if (!isResolved(resolved)) continue
    const validation = resolved.study.validation
    const envelope = validation.study.products.find((p) => p.id === ref.id)?.envelope
    const stale = validation.stale.find((s) => s.id === ref.id)
    const problem = !envelope ? "has not been built" : envelope.data.status !== "ok" ? `is ${envelope.data.status}` : stale ? `is stale: ${stale.reason}` : undefined
    if (problem) log.add("W-PRODUCT-NOT-OK", text, outlineFile, `${text} ${problem}; the paper uses it`)
  }

  // ----------------------------------------------------------------- reviews
  /** A study object or a section of the outline, as comments and revision items name them. */
  const checkChange = (text: string, id: string, file: string) => {
    if (paperSectionId.safeParse(text).success) {
      if (!sectionIds.has(text)) log.add("E-REF", id, file, `${text} is not a section of the outline`)
    } else need(text, id, file)
  }
  const versions = new Set(paper.snapshots.map((s) => s.data.version))
  for (const r of paper.reviews) {
    const d = r.data
    if (!versions.has(d.on)) log.add("E-REF", d.id, r.file, `the comment is on ${d.on}, which has no snapshot`)
    if (d.resolved_in && !versions.has(d.resolved_in)) log.add("E-REF", d.id, r.file, `resolved_in ${d.resolved_in} has no snapshot`)
    for (const text of [...d.concerns, ...d.changes]) checkChange(text, d.id, r.file)
    if (d.disposition === "pending") log.add("W-REVIEW-PENDING", d.id, r.file, `comment ${d.id} (${d.label}${d.reviewer === "ai" ? ", AI reviewer" : ""}) has no response yet`)
  }

  // --------------------------------------------------------------- snapshots
  const latest = paper.snapshots.at(-1)
  for (const snapshot of paper.snapshots) {
    if (snapshot.data.based_on && !versions.has(snapshot.data.based_on)) log.add("E-REF", snapshot.data.version, snapshot.file, `based_on ${snapshot.data.based_on} has no snapshot`)
  }
  if (latest) {
    for (const entry of latest.data.objects) {
      const resolved = resolveRef(paper, entry.ref)
      const affected = activeSections(paper)
        .filter((s) => sectionRefs(paper, s).includes(entry.ref))
        .map((s) => s.id)
      const where = affected.length > 0 ? `; affects ${affected.join(", ")}` : ""
      if (!isResolved(resolved)) {
        if (resolved.error) log.add("W-PAPER-STALE", entry.ref, latest.file, `${entry.ref} no longer exists since ${latest.data.version}${where}`)
      } else if (recordHash(resolved) !== entry.sha256) log.add("W-PAPER-STALE", entry.ref, latest.file, `${entry.ref} has changed since ${latest.data.version}${where}`)
    }
  }

  // --------------------------------------------------------------- revisions
  checkRevisions(paper, log, checkChange)

  return { paper, inventory: inv, issues: log.sorted() }
}

/** Whether the paper has changed since its latest snapshot: the ids of the sections whose text differs. */
export function changedSections(paper: PaperRoot): string[] {
  const latest = paper.snapshots.at(-1)
  if (!latest) return activeSections(paper).map((s) => s.id)
  const before = new Map(latest.data.sections.map((s) => [s.id, s.sha256]))
  const current = new Map(activeSections(paper).map((s) => [s.id, paperSectionHash(paper, s)]))
  const ids = new Set([...before.keys(), ...current.keys()])
  return [...ids].filter((id) => before.get(id) !== current.get(id)).sort()
}
