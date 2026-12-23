import { resolve } from "node:path"

import { committed, hasCommit, repoOf, showFile, tagCommit, type Repo } from "./git.ts"
import type { IssueLog } from "./issues.ts"
import { activeSections, isResolved, numberOf, openRevision, paperSectionHash, recordHash, resolveRef, sectionRefs, usedRefs, type PaperRoot } from "./paper.ts"
import { formatRef, parseRef } from "./paper-ref.ts"
import { paperSectionId, type Revision, type RevisionItemRecord, type Snapshot } from "./paper-schema.ts"
import { impact } from "./query.ts"
import { memberOf } from "./team.ts"

// Revisions: the work between two snapshots (revisions/vN.yaml), and what the CLI derives about it.
// The CLI compares hashes and reads the studies at the commits a snapshot recorded; it never judges whether a change answers a comment.
// See docs/design/review-revisions.md.

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * How a listed object or section stands against the `from` snapshot.
 * `added`: the object did not exist in the study then. `newly_used`: it existed, but the paper did not use it. `modified`, `unchanged`: by its hash.
 * `removed`: the paper used it then and does not now. `unused`: the paper used it neither then nor now (an object upstream of what changed).
 */
export const CHANGE_CLASSES = ["added", "newly_used", "modified", "unchanged", "removed", "unused"] as const
export type ChangeClass = (typeof CHANGE_CLASSES)[number]

/** The hashes of what the paper used, by reference, and of its sections, by ID: from a snapshot, or computed now. */
export interface PaperState {
  objects: Map<string, string>
  sections: Map<string, string>
}

export const snapshotState = (s: Snapshot): PaperState => ({ objects: new Map(s.objects.map((o) => [o.ref, o.sha256])), sections: new Map(s.sections.map((x) => [x.id, x.sha256])) })

/** The state of the paper as it is now: what a snapshot taken now would record. */
export function currentState(paper: PaperRoot): PaperState {
  const objects = new Map<string, string>()
  for (const ref of usedRefs(paper)) {
    const resolved = resolveRef(paper, ref)
    const hash = isResolved(resolved) ? recordHash(resolved) : undefined
    if (hash !== undefined) objects.set(ref, hash)
  }
  const sections = new Map<string, string>()
  for (const s of activeSections(paper)) {
    const hash = paperSectionHash(paper, s)
    if (hash !== undefined) sections.set(s.id, hash)
  }
  return { objects, sections }
}

/** The tag that pins a snapshot: `paper/<name>/vN`. */
export const snapshotTag = (paper: PaperRoot, version: string): string => `paper/${paper.config?.data.name ?? "paper"}/${version}`

const studyRoot = (paper: PaperRoot, alias: string): string | undefined => {
  const study = paper.studies.get(alias)
  return study ? (study.validation?.study.root ?? resolve(paper.root, study.path)) : undefined
}

/** The repository of a study, or undefined when the study is in none. */
export const studyRepo = (paper: PaperRoot, alias: string): Repo | undefined => {
  const root = studyRoot(paper, alias)
  return root === undefined ? undefined : repoOf(root)
}

/**
 * The commit a study was at when a snapshot was taken: the one the snapshot records, or else the commit of its tag when the study is in the paper's repository.
 * Undefined when neither is known, or when the recorded commit is not in the repository.
 */
export function studyCommitAt(paper: PaperRoot, snapshot: Snapshot, alias: string): { repo: Repo; commit: string } | undefined {
  const repo = studyRepo(paper, alias)
  if (!repo) return undefined
  const recorded = snapshot.studies?.[alias]?.commit
  if (recorded !== undefined) return hasCommit(repo, recorded) ? { repo, commit: recorded } : undefined
  const paperRepo = repoOf(paper.root)
  if (!paperRepo || paperRepo.top !== repo.top) return undefined
  const tagged = tagCommit(repo, snapshotTag(paper, snapshot.version))
  return tagged ? { repo, commit: tagged } : undefined
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** Compares one state of the paper with a snapshot. Reading a study at the snapshot's commit is done once per file. */
export class Comparison {
  private readonly paper: PaperRoot
  readonly from: Snapshot
  readonly after: PaperState
  private readonly before: PaperState
  private readonly files = new Map<string, string | undefined>()

  constructor(paper: PaperRoot, from: Snapshot, after: PaperState) {
    this.paper = paper
    this.from = from
    this.after = after
    this.before = snapshotState(from)
  }

  classOf(text: string): ChangeClass {
    if (paperSectionId.safeParse(text).success) {
      const was = this.before.sections.get(text)
      const now = this.after.sections.get(text)
      if (was === undefined) return now === undefined ? "unused" : "added"
      if (now === undefined) return "removed"
      return was === now ? "unchanged" : "modified"
    }
    const was = this.before.objects.get(text)
    const now = this.after.objects.get(text)
    if (was !== undefined) return now === undefined ? "removed" : was === now ? "unchanged" : "modified"
    if (now === undefined) return "unused"
    return this.existedAtFrom(text) === false ? "added" : "newly_used"
  }

  /** Whether the object's record was in its study at the `from` snapshot's commit; undefined when that commit is not known. */
  private existedAtFrom(text: string): boolean | undefined {
    const ref = parseRef(text)
    const resolved = resolveRef(this.paper, text)
    if (!ref || !isResolved(resolved)) return undefined
    const at = studyCommitAt(this.paper, this.from, ref.alias)
    if (!at) return undefined
    const root = resolved.study.validation.study.root
    const prefix = repoOf(root)?.prefix ?? ""
    // A product is declared in products.yaml; its envelope may be built later.
    const file = `${prefix}${resolved.registered.kind === "product" ? "products/products.yaml" : resolved.registered.file}`
    const key = `${at.repo.top}\0${at.commit}\0${file}`
    if (!this.files.has(key)) this.files.set(key, showFile(at.repo, at.commit, file)?.toString("utf8"))
    const content = this.files.get(key)
    return content !== undefined && new RegExp(`(?<![\\w-])${escape(ref.id)}(?![\\w-]|\\.\\d)`).test(content)
  }

  /** What changed: every object or section whose class is not `unchanged`, sorted. */
  changes(): { ref: string; class: ChangeClass }[] {
    const refs = new Set([...this.before.objects.keys(), ...this.after.objects.keys(), ...this.before.sections.keys(), ...this.after.sections.keys()])
    return [...refs]
      .map((ref) => ({ ref, class: this.classOf(ref) }))
      .filter((c) => c.class !== "unchanged" && c.class !== "unused")
      .sort((a, b) => cmp(a.ref, b.ref))
  }
}

/** The study objects that rely on a listed object, directly or not (the walk of `paperflow impact`), as alias:ID. Sorted. */
export function downstream(paper: PaperRoot, text: string): string[] {
  const resolved = resolveRef(paper, text)
  if (!isResolved(resolved)) return []
  return impact(resolved.study.validation.study, resolved.ref.id)
    .map((r) => formatRef({ alias: resolved.ref.alias, id: r.id }))
    .sort(cmp)
}

const live = (items: RevisionItemRecord[]) => items.filter((i) => i.status !== "dropped")

/**
 * What the items account for: every listed object and section, what lies downstream of a listed object, a section that takes a covered report section,
 * and an object first used by a listed section. Maps each to the first item that covers it.
 */
export function coverage(paper: PaperRoot, items: RevisionItemRecord[]): Map<string, string> {
  const covered = new Map<string, string>()
  const cover = (ref: string, item: string) => {
    if (!covered.has(ref)) covered.set(ref, item)
  }
  for (const item of live(items)) {
    for (const change of item.changes) {
      cover(change, item.id)
      for (const d of downstream(paper, change)) cover(d, item.id)
    }
  }
  const outline = activeSections(paper)
  for (const s of outline) if (s.from !== undefined && covered.has(s.from)) cover(s.id, covered.get(s.from)!)
  for (const s of outline) if (covered.has(s.id)) for (const ref of sectionRefs(paper, s)) if (parseRef(ref)) cover(`newly:${ref}`, covered.get(s.id)!)
  return covered
}

/** The version in which each comment was settled: that of a revision with a snapshot whose `done` item lists it. */
export function settledIn(paper: PaperRoot): Map<string, string> {
  const versions = new Set(paper.snapshots.map((s) => s.data.version))
  const out = new Map<string, string>()
  for (const r of paper.revisions) {
    if (!versions.has(r.data.version)) continue
    for (const item of r.data.items) if (item.status === "done") for (const c of item.comments) if (!out.has(c)) out.set(c, r.data.version)
  }
  return out
}

/** The items, in any revision, that list a comment. */
export function itemsFor(paper: PaperRoot, comment: string): { revision: Revision; item: RevisionItemRecord }[] {
  return paper.revisions.flatMap((r) => r.data.items.filter((i) => i.comments.includes(comment)).map((item) => ({ revision: r.data, item })))
}

/** The comparison a revision is read against: its `from` snapshot, and its own snapshot once taken or the paper as it is now. */
export function comparisonOf(paper: PaperRoot, revision: Revision, now: () => PaperState): Comparison | undefined {
  const from = paper.snapshots.find((s) => s.data.version === revision.from)
  if (!from) return undefined
  const own = paper.snapshots.find((s) => s.data.version === revision.version)
  return new Comparison(paper, from.data, own ? snapshotState(own.data) : now())
}

/** One version of the paper's history, as `paper status --json` shows it under `history.snapshots`. */
export interface HistorySnapshot {
  version: string
  based_on: string | null
  /** Taken with `--force` over uncommitted changes in the paper or a study. */
  dirty: boolean
  /** The `paper/<name>/vN` tag when it exists, otherwise null (no Git, or not tagged). */
  tag: string | null
}

/** One revision of the paper's history, with every item, internal ones too, and each change classed against `from`. */
export interface HistoryRevision {
  version: string
  from: string
  /** True for the revision being worked on (its version has no snapshot yet). */
  open: boolean
  items: {
    id: string
    status: string
    visibility: string
    owner?: string
    comments: string[]
    reason: string
    changes: { ref: string; class: ChangeClass | null; downstream: string[] }[]
  }[]
}

/** The paper's history: its snapshots in order, and every revision between them. Read-only, and in a fixed order. */
export function history(paper: PaperRoot): { snapshots: HistorySnapshot[]; revisions: HistoryRevision[] } {
  const repo = repoOf(paper.root)
  const open = openRevision(paper)
  let state: PaperState | undefined
  const now = () => (state ??= currentState(paper))
  return {
    snapshots: paper.snapshots.map((s) => {
      const d = s.data
      const tag = snapshotTag(paper, d.version)
      return {
        version: d.version,
        based_on: d.based_on ?? null,
        dirty: d.dirty === true || Object.values(d.studies ?? {}).some((x) => x.dirty === true),
        tag: repo && paper.config && tagCommit(repo, tag) ? tag : null,
      }
    }),
    revisions: paper.revisions.map((r) => {
      const comparison = comparisonOf(paper, r.data, now)
      return {
        version: r.data.version,
        from: r.data.from,
        open: r === open,
        items: r.data.items.map((i) => ({
          id: i.id,
          status: i.status,
          visibility: i.visibility,
          ...(i.owner ? { owner: i.owner } : {}),
          comments: [...i.comments],
          reason: i.reason,
          changes: i.changes.map((ref) => ({ ref, class: comparison?.classOf(ref) ?? null, downstream: downstream(paper, ref) })),
        })),
      }
    }),
  }
}

const nextVersion = (paper: PaperRoot) => `v${(paper.snapshots.at(-1) ? numberOf(paper.snapshots.at(-1)!.data.version) : 0) + 1}`

/**
 * Checks the revisions, the comments against them, the changes since the latest snapshot, and what Git says about the snapshots.
 * `checkChange` reports a change that names nothing (E-REF), as for comments.
 */
export function checkRevisions(paper: PaperRoot, log: IssueLog, checkChange: (text: string, id: string, file: string) => void): void {
  const snapshots = new Map(paper.snapshots.map((s) => [s.data.version, s]))
  const latest = paper.snapshots.at(-1)
  const reviews = new Set(paper.reviews.map((r) => r.data.id))
  const open = paper.revisions.filter((r) => !snapshots.has(r.data.version))
  const current = openRevision(paper)
  let state: PaperState | undefined
  const now = () => (state ??= currentState(paper))

  // A member of any study's team may own an item; a paper whose studies have no team cannot check it.
  const teams = [...paper.studies.values()].flatMap((s) => (s.validation?.study.team ? [s.validation.study] : []))

  for (const r of paper.revisions) {
    const { version, from } = r.data
    if (open.length > 1 && r !== current)
      log.add("E-REVISION-FROM", version, r.file, `${version} has no snapshot and ${current?.data.version} is open too; only one revision is open, the one after the latest snapshot`)
    if (!snapshots.has(from)) log.add("E-REVISION-FROM", version, r.file, `from ${from} has no snapshot`)
    else if (numberOf(version) <= numberOf(from)) log.add("E-REVISION-FROM", version, r.file, `${version} does not come after from ${from}`)
    else {
      const before = paper.snapshots.filter((s) => numberOf(s.data.version) < numberOf(version)).at(-1)!.data.version
      if (before !== from) log.add("E-REVISION-FROM", version, r.file, `the snapshot before ${version} is ${before}, not ${from}`)
    }
    if (r === current && latest && version !== nextVersion(paper)) log.add("E-REVISION-FROM", version, r.file, `${version} is open, but the next snapshot is ${nextVersion(paper)}`)

    const ids = new Set<string>()
    const commentIn = new Map<string, string>()
    const comparison = comparisonOf(paper, r.data, now)
    for (const item of r.data.items) {
      if (ids.has(item.id)) log.add("E-ID-DUP", item.id, r.file, `item ${item.id} appears more than once in ${r.file}`)
      ids.add(item.id)
      for (const c of item.comments) {
        if (!reviews.has(c)) log.add("E-REF", item.id, r.file, `${c} is not a review comment of this paper`)
        if (commentIn.has(c)) log.add("E-COMMENT-TWICE", c, r.file, `${c} is in ${commentIn.get(c)} and ${item.id}; answer a comment in one item`)
        else commentIn.set(c, item.id)
      }
      for (const text of item.changes) checkChange(text, item.id, r.file)
      if (item.status === "done" && item.changes.length === 0)
        log.add("E-ITEM-EMPTY", item.id, r.file, `${item.id} is done but lists no change; list what it changed with paperflow paper item ${item.id} --change`)
      if (item.owner !== undefined && teams.length > 0 && !teams.some((study) => memberOf(study, item.owner!)))
        log.add("E-ACTOR", item.id, r.file, `owner ${item.owner} of ${item.id} is not a member of the team of any study the paper uses`)
      if (comparison && item.status !== "dropped")
        for (const text of item.changes) if (comparison.classOf(text) === "unchanged") log.add("W-CHANGE-UNCHANGED", item.id, r.file, `${item.id} lists ${text}, which has not changed since ${from}`)
    }
  }

  // ------------------------------------------------------------- comments
  const settled = settledIn(paper)
  const planned = new Set(paper.revisions.flatMap((r) => live(r.data.items).flatMap((i) => i.comments)))
  for (const r of paper.reviews) {
    const d = r.data
    if ((d.disposition === "addressed" || d.disposition === "partly") && !planned.has(d.id) && d.resolved_in === undefined)
      log.add("W-REVISION-UNPLANNED", d.id, r.file, `comment ${d.id} is ${d.disposition} but no item of a revision answers it; add one with paperflow paper new item --comment ${d.id}`)
    const derived = settled.get(d.id)
    if (d.resolved_in !== undefined && derived !== undefined && derived !== d.resolved_in)
      log.add("W-REVIEW-RESOLVED", d.id, r.file, `the comment says resolved_in ${d.resolved_in}, but the revisions settle it in ${derived}; remove resolved_in, it is derived now`)
  }

  // ------------------------------------------- changes since the latest snapshot
  if (latest && (!current || current.data.from === latest.data.version)) {
    const comparison = new Comparison(paper, latest.data, now())
    const covered = coverage(paper, current?.data.items ?? [])
    const where = current?.file ?? `revisions/${nextVersion(paper)}.yaml`
    for (const change of comparison.changes()) {
      if (change.class === "removed") continue
      if (covered.has(change.ref) || (change.class !== "modified" && covered.has(`newly:${change.ref}`))) continue
      const file = paperSectionId.safeParse(change.ref).success ? (paper.outline?.file ?? "outline.yaml") : latest.file
      log.add(
        "W-CHANGE-UNLISTED",
        change.ref,
        file,
        `${change.ref} is ${change.class.replace("_", " ")} since ${latest.data.version}, and no item of ${where} lists it or anything it relies on; add an item with a reason (internal when the reason is not for publication)`,
      )
    }
  }

  // --------------------------------------------------------------- Git
  const paperRepo = repoOf(paper.root)
  if (paper.revisions.length > 0) {
    if (!paperRepo) log.add("W-NO-GIT", "", "PAPER.yaml", "the paper is not in a Git repository, so its snapshots are not tagged and its old versions cannot be recovered")
    for (const alias of paper.studies.keys())
      if (!studyRepo(paper, alias)) log.add("W-NO-GIT", alias, "PAPER.yaml", `study ${alias} is not in a Git repository, so added and newly used objects cannot be told apart`)
  }
  for (const s of paper.snapshots) {
    const d = s.data
    const dirty = [...(d.dirty ? ["the paper"] : []), ...Object.entries(d.studies ?? {}).flatMap(([alias, x]) => (x.dirty ? [`study ${alias}`] : []))]
    if (dirty.length > 0) log.add("W-SNAPSHOT-DIRTY", d.version, s.file, `${d.version} was forced over uncommitted changes in ${dirty.join(" and ")}, so its commit cannot reproduce it`)
    for (const [alias, x] of Object.entries(d.studies ?? {})) {
      const repo = studyRepo(paper, alias)
      if (repo && !hasCommit(repo, x.commit)) log.add("E-SNAPSHOT-COMMIT", d.version, s.file, `the commit ${x.commit.slice(0, 12)} recorded for study ${alias} is not in its repository`)
    }
    if (paperRepo && paper.config && committed(paperRepo, `${paperRepo.prefix}${s.file}`) && !tagCommit(paperRepo, snapshotTag(paper, d.version)))
      log.add("W-SNAPSHOT-UNTAGGED", d.version, s.file, `${s.file} is committed but has no tag ${snapshotTag(paper, d.version)}; tag the commit that added it with git tag -a`)
  }
}
