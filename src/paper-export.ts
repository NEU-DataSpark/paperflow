import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, posix } from "node:path"
import { stringify } from "yaml"

import { cannotCommit, commitFile, head, pushWithTag, repoOf, tagCommit, tagHead, uncommitted, upstream } from "./git.ts"
import { activeSections, isResolved, openRevision, usedRefs, paperSectionHash, pathFromPaper, recordHash, resolveRef, sectionRefs, type PaperRoot, type Resolved } from "./paper.ts"
import { parseRef } from "./paper-ref.ts"
import type { Snapshot } from "./paper-schema.ts"
import { comparisonOf, currentState, snapshotTag, type ChangeClass } from "./paper-revision.ts"
import { changedSections, EXPORT_BLOCKERS, hasErrors, validatePaper } from "./paper-validate.ts"
import type { Issue } from "./issues.ts"
import { textBlocks } from "./text.ts"

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export { usedRefs }

export interface Outcome<T> {
  ok: boolean
  /** Why the command did not do its work. Empty when it did. */
  reasons: string[]
  issues: Issue[]
  result?: T
}

const nextVersion = (paper: PaperRoot) => `v${(paper.snapshots.at(-1) ? Number(paper.snapshots.at(-1)!.data.version.slice(1)) : 0) + 1}`

export interface SnapshotOptions {
  /** Take the snapshot over uncommitted changes, and mark it dirty. Nothing else is lifted. */
  force?: boolean
  /** Push the branch and the new tag to the remote the current branch tracks. */
  push?: boolean
  /** Trailer lines (`Key: value`, like a co-author) appended to the snapshot commit message, for teams whose commits must carry them. */
  trailers?: string[]
}

const TRAILER = /^[A-Za-z][A-Za-z0-9-]*: \S.*$/

export interface SnapshotResult {
  version: string
  file: string
  objects: number
  sections: number
  /** The commit of each study that is in a Git repository. */
  studies: Record<string, { commit: string; dirty?: boolean }>
  dirty: boolean
  /** The commit of the snapshot file and its tag, when the paper is in a Git repository. */
  commit?: string
  tag?: string
  /** The remote the commit and the tag were pushed to (`--push`). */
  pushed?: string
}

const listFiles = (files: string[]) => (files.length > 8 ? `${files.slice(0, 8).join(", ")} and ${files.length - 8} more` : files.join(", "))

/**
 * Writes `snapshots/vN.yaml`: the hash of every object the paper used and of every section's text, and the commit of each study.
 * Refuses while the paper has errors, while a change since the latest snapshot is in no item, while the open revision has unfinished items,
 * and over uncommitted changes unless forced. In a Git repository it then commits that one file and tags the commit `paper/<name>/vN`.
 */
export function takeSnapshot(dir: string, options: SnapshotOptions = {}): Outcome<SnapshotResult> {
  const badTrailer = (options.trailers ?? []).find((t) => !TRAILER.test(t))
  if (badTrailer !== undefined) return { ok: false, reasons: [`'${badTrailer}' is not a trailer line; write it as Key: value, like 'Co-Authored-By: Name <mail>'`], issues: [] }
  const v = validatePaper(dir)
  if (hasErrors(v.issues)) return { ok: false, reasons: ["the paper has errors; fix them before taking a snapshot"], issues: v.issues }
  const paper = v.paper
  const issues = [...v.issues]
  const reasons: string[] = []
  const version = nextVersion(paper)

  const unlisted = v.issues.filter((i) => i.code === "W-CHANGE-UNLISTED").map((i) => i.id)
  if (unlisted.length > 0) {
    const where = openRevision(paper)?.file ?? `revisions/${version}.yaml (paperflow paper new revision)`
    reasons.push(`${listFiles(unlisted)} changed since ${paper.snapshots.at(-1)!.data.version} but no item gives a reason (W-CHANGE-UNLISTED); add one to ${where}`)
  }
  const open = openRevision(paper)
  const unfinished = (open?.data.items ?? []).filter((i) => i.status === "planned" || i.status === "in_progress")
  if (open && unfinished.length > 0)
    reasons.push(`${open.file} has unfinished items: ${unfinished.map((i) => `${i.id} (${i.status})`).join(", ")}; finish them, drop them and say why in the reason, or move them to the next revision`)

  // Git: where each study is, and what is not committed.
  const warn = (code: string, id: string, message: string) => issues.push({ code, severity: "warning", id, file: "PAPER.yaml", message })
  const paperRepo = repoOf(paper.root)
  if (!paperRepo) warn("W-NO-GIT", "", "the paper is not in a Git repository: the snapshot is written but not committed or tagged")
  const dirtyFiles = new Set<string>()
  const paperFiles = paperRepo ? uncommitted(paperRepo, paper.root) : []
  for (const f of paperFiles) dirtyFiles.add(f)
  const studies: SnapshotResult["studies"] = {}
  for (const [alias, study] of paper.studies) {
    const root = study.validation?.study.root
    const repo = root ? repoOf(root) : undefined
    if (!root || !repo) {
      warn("W-NO-GIT", alias, `study ${alias} is not in a Git repository, so no commit is recorded for it`)
      continue
    }
    const commit = head(repo)
    if (!commit) {
      reasons.push(`the repository of study ${alias} has no commit yet; commit the study first`)
      continue
    }
    // The paper may live inside the study; its own files are not the study's changes.
    const inPaper = paperRepo?.top === repo.top ? paperRepo.prefix : undefined
    const files = uncommitted(repo, root).filter((f) => inPaper === undefined || inPaper === "" || !f.startsWith(inPaper))
    for (const f of files) dirtyFiles.add(f)
    studies[alias] = { commit, ...(files.length > 0 ? { dirty: true } : {}) }
  }
  if (dirtyFiles.size > 0 && !options.force)
    reasons.push(`there are uncommitted changes: ${listFiles([...dirtyFiles].sort(cmp))}; commit them first, or take the snapshot anyway with --force (it is then marked dirty)`)

  const tag = snapshotTag(paper, version)
  let target: { remote: string; merge: string } | undefined
  if (paperRepo) {
    if (tagCommit(paperRepo, tag)) reasons.push(`the tag ${tag} already exists`)
    const why = cannotCommit(paperRepo)
    if (why) reasons.push(why)
    if (options.push) {
      const up = upstream(paperRepo)
      if ("error" in up) reasons.push(`cannot push: ${up.error}`)
      else target = up
    }
  } else if (options.push) reasons.push("--push needs the paper to be in a Git repository")
  if (reasons.length > 0) return { ok: false, reasons, issues }

  const objects = usedRefs(paper).map((ref) => ({ ref, sha256: recordHash(resolveRef(paper, ref) as Resolved)! }))
  const sections = activeSections(paper)
    .map((s) => ({ id: s.id, sha256: paperSectionHash(paper, s) }))
    .filter((s): s is { id: string; sha256: string } => s.sha256 !== undefined)
    .sort((a, b) => cmp(a.id, b.id))
  const dirty = paperFiles.length > 0
  const snapshot: Snapshot = {
    schema_version: "1.1",
    version,
    ...(paper.snapshots.at(-1) ? { based_on: paper.snapshots.at(-1)!.data.version } : {}),
    ...(Object.keys(studies).length > 0 ? { studies: Object.fromEntries(Object.entries(studies).sort(([a], [b]) => cmp(a, b))) } : {}),
    ...(dirty ? { dirty: true } : {}),
    objects,
    sections,
  }
  const file = `snapshots/${version}.yaml`
  mkdirSync(dirname(join(paper.root, file)), { recursive: true })
  writeFileSync(join(paper.root, file), stringify(snapshot, { lineWidth: 0 }))
  const result: SnapshotResult = { version, file, objects: objects.length, sections: sections.length, studies, dirty: dirty || Object.values(studies).some((s) => s.dirty) }
  if (!paperRepo) return { ok: true, reasons: [], issues, result }

  const name = paper.config?.data.name ?? "paper"
  const committedFile = commitFile(paperRepo, `${paperRepo.prefix}${file}`, `paper(${name}): snapshot ${version}${options.trailers?.length ? `\n\n${options.trailers.join("\n")}` : ""}`)
  if (!committedFile.ok) return { ok: false, reasons: [`wrote ${file} but could not commit it: ${committedFile.err}`], issues, result }
  result.commit = head(paperRepo)
  const tagged = tagHead(paperRepo, tag, `${name} ${version}`)
  if (!tagged.ok) return { ok: false, reasons: [`committed ${file} but could not tag it ${tag}: ${tagged.err}`], issues, result }
  result.tag = tag
  if (target) {
    const pushed = pushWithTag(paperRepo, target, tag)
    if (!pushed.ok) return { ok: false, reasons: [`committed and tagged ${version}, but the push to ${target.remote} failed: ${pushed.err}`], issues, result }
    result.pushed = target.remote
  }
  return { ok: true, reasons: [], issues, result }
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
  /**
   * The work between versions, for a response letter or a summary of changes: each revision up to the exported snapshot, with its public items that are done.
   * Internal items are left out; their changes are still in the snapshot hashes. Present only when the paper has revisions.
   */
  revisions?: { version: string; from: string; items: { id: string; comments: string[]; reason: string; changes: { ref: string; class: ChangeClass }[] }[] }[]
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

  const snapshotted = new Set(paper.snapshots.map((x) => x.data.version))
  const revisions: NonNullable<PaperIndex["revisions"]> = paper.revisions
    .filter((r) => snapshotted.has(r.data.version))
    .map((r) => {
      const comparison = comparisonOf(paper, r.data, () => currentState(paper))
      const items = r.data.items
        .filter((i) => i.visibility === "public" && i.status === "done")
        .map((i) => ({
          id: i.id,
          comments: [...i.comments].sort(cmp),
          reason: i.reason,
          changes: [...i.changes].sort(cmp).map((ref) => ({ ref, class: comparison?.classOf(ref) ?? ("modified" as ChangeClass) })),
        }))
      return { version: r.data.version, from: r.data.from, items }
    })

  const c = paper.config.data
  return {
    ok: true,
    reasons: [],
    issues: v.issues,
    result: {
      paper: { name: c.name, ...(c.title ? { title: c.title } : {}), ...(c.language ? { language: c.language } : {}), ...(c.venue ? { venue: c.venue } : {}), snapshot: latest.data.version },
      sections,
      ...(revisions.length > 0 ? { revisions } : {}),
      appendix,
    },
  }
}
