import { checkBlock, checkProse, needRef, productProblems, tableReader } from "./checks.ts"
import type { Issue } from "./issues.ts"
import { loadPoster, ownFile, ownWords, placedBlocks, posterFiles, posterRefs, posterText, type PosterRoot } from "./poster.ts"
import { isResolved, recordHash, resolveRef } from "./root.ts"

export interface PosterValidation {
  poster: PosterRoot
  issues: Issue[]
}

/** Warnings that stop `poster export`: the poster is not in a state to be printed. */
export const POSTER_EXPORT_BLOCKERS = ["W-POSTER-STALE", "W-PRODUCT-NOT-OK"] as const

/** Checks a poster and the references it makes into its studies. The studies are read, never changed. */
export function validatePoster(dir: string): PosterValidation {
  const poster = loadPoster(dir)
  const log = poster.issues

  for (const { id, block } of placedBlocks(poster)) {
    if (block.product !== undefined) checkBlock(poster, { product: block.product, chart: block.chart }, id, "panels.yaml")
    for (const h of block.hypotheses ?? []) needRef(poster, h.ref, id, "panels.yaml")
    if (block.text !== undefined && posterText(poster, block.text) === undefined) log.add("E-REF", id, "panels.yaml", `the text ${block.text} was not found in the poster root`)
    if (block.asset !== undefined && ownFile(poster, block.asset) === undefined) log.add("E-ASSET", id, "panels.yaml", `the asset ${block.asset} is not a file inside the poster root`)
  }
  const logo = poster.config?.data.theme?.logo
  if (logo && ownFile(poster, logo) === undefined) log.add("E-ASSET", "theme.logo", "POSTER.yaml", `the logo ${logo} is not a file inside the poster root`)

  const table = tableReader()
  for (const { id, file, body } of ownWords(poster)) checkProse({ reader: poster, table, id, file }, body)

  const preliminary = poster.config?.data.preliminary !== undefined
  for (const problem of productProblems(poster, posterRefs(poster))) {
    if (problem.state === "partial" && preliminary) continue
    const hint = problem.state === "partial" ? " (to show it, say in preliminary: of POSTER.yaml that the results are preliminary)" : ""
    log.add("W-PRODUCT-NOT-OK", problem.ref, "panels.yaml", `${problem.ref} ${problem.message}; the poster uses it${hint}`)
  }

  const versions = new Set(poster.snapshots.map((s) => s.data.version))
  for (const s of poster.snapshots) if (s.data.based_on && !versions.has(s.data.based_on)) log.add("E-REF", s.data.version, s.file, `based_on ${s.data.based_on} has no snapshot`)
  for (const change of posterChanges(poster) ?? []) {
    const latest = poster.snapshots.at(-1)!
    log.add("W-POSTER-STALE", change.id, latest.file, `${change.id} ${change.how} since ${latest.data.version}`)
  }

  // A marker repeated in one place is one problem.
  const unique = new Map(log.sorted().map((i) => [JSON.stringify(i), i]))
  return { poster, issues: [...unique.values()] }
}

export interface PosterChange {
  /** A reference (`assoc:P-001`) or a file of the poster (`text.md`). */
  id: string
  how: "has changed" | "was added" | "no longer exists" | "is no longer used"
}

/** What differs from the latest snapshot, or undefined when there is no snapshot. */
export function posterChanges(poster: PosterRoot): PosterChange[] | undefined {
  const latest = poster.snapshots.at(-1)
  if (!latest) return undefined
  const changes: PosterChange[] = []
  for (const entry of latest.data.objects) {
    const resolved = resolveRef(poster, entry.ref)
    if (!isResolved(resolved)) {
      if (resolved.error) changes.push({ id: entry.ref, how: "no longer exists" })
    } else if (recordHash(resolved) !== entry.sha256) changes.push({ id: entry.ref, how: "has changed" })
  }
  const before = new Map(latest.data.files.map((f) => [f.path, f.sha256]))
  const now = new Map(posterFiles(poster).map((f) => [f.path, f.sha256]))
  for (const [path, hash] of now) {
    if (!before.has(path)) changes.push({ id: path, how: "was added" })
    else if (before.get(path) !== hash) changes.push({ id: path, how: "has changed" })
  }
  for (const path of before.keys()) if (!now.has(path)) changes.push({ id: path, how: "is no longer used" })
  return changes.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}
