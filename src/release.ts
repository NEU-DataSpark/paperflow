import { cannotCommit, commitFile, head, pushWithTag, repoOf, tagCommit, tagHead, uncommitted, upstream, type Repo } from "./git.ts"
import type { ReaderRoot } from "./root.ts"

// The Git side of a snapshot, the same for a paper and a poster: where each study is, what is not committed, and the commit, tag and push of the snapshot file.

export interface SnapshotOptions {
  /** Take the snapshot over uncommitted changes, and mark it dirty. Nothing else is lifted. */
  force?: boolean
  /** Push the branch and the new tag to the remote the current branch tracks. */
  push?: boolean
  /** Trailer lines (`Key: value`, like a co-author) appended to the snapshot commit message, for teams whose commits must carry them. */
  trailers?: string[]
}

const TRAILER = /^[A-Za-z][A-Za-z0-9-]*: \S.*$/

/** Why a `--trailer` value cannot be used, or undefined when all can. */
export function trailerRefusal(options: SnapshotOptions): string | undefined {
  const bad = (options.trailers ?? []).find((t) => !TRAILER.test(t))
  return bad === undefined ? undefined : `'${bad}' is not a trailer line; write it as Key: value, like 'Co-Authored-By: Name <mail>'`
}

export type StudyCommits = Record<string, { commit: string; dirty?: boolean }>

export interface Release {
  repo?: Repo
  studies: StudyCommits
  /** Whether the root itself has uncommitted changes. */
  dirty: boolean
  target?: { remote: string; merge: string }
  tag: string
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
export const listFiles = (files: string[]) => (files.length > 8 ? `${files.slice(0, 8).join(", ")} and ${files.length - 8} more` : files.join(", "))

export interface PrepareRelease {
  reader: ReaderRoot
  /** `paper` or `poster`, for the messages. */
  noun: string
  tag: string
  options: SnapshotOptions
  warn: (code: string, id: string, message: string) => void
  /** Why the snapshot cannot be taken; this adds to it. */
  reasons: string[]
  /** Uncommitted files (from the repository top) of a study's repository that are not changes of the study. */
  ignore?: (repo: Repo, file: string) => boolean
}

/** Looks at the repositories of the root and its studies before anything is written. */
export function prepareRelease({ reader, noun, tag, options, warn, reasons, ignore }: PrepareRelease): Release {
  const repo = repoOf(reader.root)
  if (!repo) warn("W-NO-GIT", "", `the ${noun} is not in a Git repository: the snapshot is written but not committed or tagged`)
  const dirtyFiles = new Set<string>()
  const ownFiles = repo ? uncommitted(repo, reader.root) : []
  for (const f of ownFiles) dirtyFiles.add(f)
  const studies: StudyCommits = {}
  for (const [alias, study] of reader.studies) {
    const root = study.validation?.study.root
    const studyRepo = root ? repoOf(root) : undefined
    if (!root || !studyRepo) {
      warn("W-NO-GIT", alias, `study ${alias} is not in a Git repository, so no commit is recorded for it`)
      continue
    }
    const commit = head(studyRepo)
    if (!commit) {
      reasons.push(`the repository of study ${alias} has no commit yet; commit the study first`)
      continue
    }
    // The root may live inside the study; its own files are not the study's changes.
    const own = repo?.top === studyRepo.top ? repo.prefix : undefined
    const files = uncommitted(studyRepo, root).filter((f) => (own === undefined || own === "" || !f.startsWith(own)) && !ignore?.(studyRepo, f))
    for (const f of files) dirtyFiles.add(f)
    studies[alias] = { commit, ...(files.length > 0 ? { dirty: true } : {}) }
  }
  if (dirtyFiles.size > 0 && !options.force)
    reasons.push(`there are uncommitted changes: ${listFiles([...dirtyFiles].sort(cmp))}; commit them first, or take the snapshot anyway with --force (it is then marked dirty)`)

  let target: Release["target"]
  if (repo) {
    if (tagCommit(repo, tag)) reasons.push(`the tag ${tag} already exists`)
    const why = cannotCommit(repo)
    if (why) reasons.push(why)
    if (options.push) {
      const up = upstream(repo)
      if ("error" in up) reasons.push(`cannot push: ${up.error}`)
      else target = up
    }
  } else if (options.push) reasons.push(`--push needs the ${noun} to be in a Git repository`)
  return { repo, studies: Object.fromEntries(Object.entries(studies).sort(([a], [b]) => cmp(a, b))), dirty: ownFiles.length > 0, target, tag }
}

export interface Published {
  commit?: string
  tag?: string
  /** The remote the commit and the tag were pushed to (`--push`). */
  pushed?: string
}

/** Commits the written snapshot file alone, tags the commit and pushes both. Fills `result` as far as it gets; returns why it stopped, or undefined. */
export function publishRelease(release: Release, file: string, subject: string, tagMessage: string, version: string, options: SnapshotOptions, result: Published): string | undefined {
  const { repo, tag, target } = release
  if (!repo) return undefined
  const committedFile = commitFile(repo, `${repo.prefix}${file}`, `${subject}${options.trailers?.length ? `\n\n${options.trailers.join("\n")}` : ""}`)
  if (!committedFile.ok) return `wrote ${file} but could not commit it: ${committedFile.err}`
  result.commit = head(repo)
  const tagged = tagHead(repo, tag, tagMessage)
  if (!tagged.ok) return `committed ${file} but could not tag it ${tag}: ${tagged.err}`
  result.tag = tag
  if (target) {
    const pushed = pushWithTag(repo, target, tag)
    if (!pushed.ok) return `committed and tagged ${version}, but the push to ${target.remote} failed: ${pushed.err}`
    result.pushed = target.remote
  }
  return undefined
}
