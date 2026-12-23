import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, posix } from "node:path"
import { stringify } from "yaml"

import type { Repo } from "./git.ts"
import type { Issue } from "./issues.ts"
import { posterFiles, posterLayout, posterRefs, type PosterLayout } from "./poster.ts"
import type { PosterSnapshot } from "./poster-schema.ts"
import { POSTER_EXPORT_BLOCKERS, validatePoster } from "./poster-validate.ts"
import { prepareRelease, publishRelease, trailerRefusal, type Published, type SnapshotOptions, type StudyCommits } from "./release.ts"
import { recordHash, resolveRef, type Resolved } from "./root.ts"
import { hasErrors } from "./validate.ts"

export interface PosterOutcome<T> {
  ok: boolean
  /** Why the command did not do its work. Empty when it did. */
  reasons: string[]
  issues: Issue[]
  result?: T
}

export interface PosterSnapshotResult extends Published {
  version: string
  file: string
  objects: number
  files: number
  studies: StudyCommits
  dirty: boolean
}

export const posterTag = (name: string, version: string) => `poster/${name}/${version}`

/** Whether a file of a study's repository belongs to a paper or a poster: several of them may be in progress next to the study, and none is a change of it. */
function inOtherOutput(repo: Repo, file: string): boolean {
  for (let dir = posix.dirname(file); dir !== "."; dir = posix.dirname(dir)) if (["POSTER.yaml", "PAPER.yaml"].some((marker) => existsSync(join(repo.top, dir, marker)))) return true
  return false
}

/**
 * Writes `snapshots/vN.yaml`: the hash of every study object the poster shows and of every file it is made of, and the commit of each study.
 * Refuses while the poster has errors, and over uncommitted changes unless forced. In a Git repository it commits that one file and tags it `poster/<name>/vN`.
 */
export function takePosterSnapshot(dir: string, options: SnapshotOptions = {}): PosterOutcome<PosterSnapshotResult> {
  const badTrailer = trailerRefusal(options)
  if (badTrailer !== undefined) return { ok: false, reasons: [badTrailer], issues: [] }
  const v = validatePoster(dir)
  if (hasErrors(v.issues) || !v.poster.config) return { ok: false, reasons: ["the poster has errors; fix them before taking a snapshot"], issues: v.issues }
  const poster = v.poster
  const name = v.poster.config.data.name
  const issues = [...v.issues]
  const reasons: string[] = []
  const previous = poster.snapshots.at(-1)?.data.version
  const version = `v${previous ? Number(previous.slice(1)) + 1 : 1}`
  const warn = (code: string, id: string, message: string) => issues.push({ code, severity: "warning", id, file: "POSTER.yaml", message })
  const release = prepareRelease({ reader: poster, noun: "poster", tag: posterTag(name, version), options, warn, reasons, ignore: inOtherOutput })
  if (reasons.length > 0) return { ok: false, reasons, issues }

  const snapshot: PosterSnapshot = {
    schema_version: "1.0",
    version,
    ...(previous ? { based_on: previous } : {}),
    ...(Object.keys(release.studies).length > 0 ? { studies: release.studies } : {}),
    ...(release.dirty ? { dirty: true } : {}),
    objects: posterRefs(poster).map((ref) => ({ ref, sha256: recordHash(resolveRef(poster, ref) as Resolved)! })),
    files: posterFiles(poster),
  }
  const file = `snapshots/${version}.yaml`
  mkdirSync(dirname(join(poster.root, file)), { recursive: true })
  writeFileSync(join(poster.root, file), stringify(snapshot, { lineWidth: 0 }))
  const result: PosterSnapshotResult = {
    version,
    file,
    objects: snapshot.objects.length,
    files: snapshot.files.length,
    studies: release.studies,
    dirty: release.dirty || Object.values(release.studies).some((s) => s.dirty),
  }
  const stopped = publishRelease(release, file, `poster(${name}): snapshot ${version}`, `${name} ${version}`, version, options, result)
  if (stopped !== undefined) return { ok: false, reasons: [stopped], issues, result }
  return { ok: true, reasons: [], issues, result }
}

export interface PosterIndex extends PosterLayout {
  snapshot: string
  /** The poster's own files with their hashes: text and images. */
  files: { path: string; sha256: string }[]
}

/**
 * The index a typesetting tool reads: the panels, and locations and hashes of everything they show.
 * Refuses unless the poster has no errors, nothing that blocks an export, and is exactly the latest snapshot.
 */
export function buildPosterIndex(dir: string): PosterOutcome<PosterIndex> {
  const { poster, issues } = validatePoster(dir)
  const reasons: string[] = []
  if (hasErrors(issues)) reasons.push("the poster has errors")
  const blockers = issues.filter((i) => (POSTER_EXPORT_BLOCKERS as readonly string[]).includes(i.code))
  if (blockers.length > 0) reasons.push(`the poster has ${[...new Set(blockers.map((b) => b.code))].join(", ")}`)
  const latest = poster.snapshots.at(-1)
  if (!latest) reasons.push("there is no snapshot; run paperflow poster snapshot first")
  const layout = posterLayout(poster)
  if (reasons.length > 0 || !latest || !layout) return { ok: false, reasons, issues }
  return { ok: true, reasons: [], issues, result: { snapshot: latest.data.version, ...layout, files: posterFiles(poster) } }
}
