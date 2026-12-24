import { spawnSync } from "node:child_process"
import { relative } from "node:path"

// Everything Paperflow does with Git. It reads, except for three writes made by `paperflow paper snapshot`:
// the commit of the snapshot file, its tag, and the push with `--push`. See docs/design/review-revisions.md.

export interface GitResult {
  ok: boolean
  out: string
  err: string
}

/** Runs git in a folder. Never throws: a missing git program is a failed call. */
export function git(cwd: string, args: readonly string[], input?: string): GitResult {
  const r = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", input, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" } })
  return { ok: r.status === 0, out: (r.stdout ?? "").trimEnd(), err: (r.stderr ?? r.error?.message ?? "").trim() }
}

/** The repository a folder is in: its top folder and the folder's path inside it (`papers/x/`, or empty at the top). */
export interface Repo {
  top: string
  /** The path of the folder inside the repository, with forward slashes and a trailing slash, or empty. */
  prefix: string
}

/** The repository a folder is in, or undefined when it is in none (or git is missing). */
export function repoOf(dir: string): Repo | undefined {
  const top = git(dir, ["rev-parse", "--show-toplevel"])
  return top.ok && top.out !== "" ? { top: top.out, prefix: prefixOf(top.out, dir) } : undefined
}

const prefixOf = (top: string, dir: string): string => {
  const rel = relative(top, dir).split("\\").join("/")
  return rel === "" ? "" : `${rel}/`
}

/** The commit HEAD points at, or undefined in a repository without commits. */
export function head(repo: Repo): string | undefined {
  const r = git(repo.top, ["rev-parse", "--verify", "-q", "HEAD^{commit}"])
  return r.ok ? r.out : undefined
}

/** Uncommitted changes under a folder, untracked files included and ignored files left out: paths relative to the repository top. */
export function uncommitted(repo: Repo, dir: string): string[] {
  const r = git(repo.top, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", prefixOf(repo.top, dir) || "."])
  if (!r.ok) return []
  const out: string[] = []
  const parts = r.out.split("\0").filter((p) => p !== "")
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i]!
    out.push(entry.slice(3))
    // A rename or copy is followed by its old path.
    if (entry[0] === "R" || entry[0] === "C") i++
  }
  return out.sort()
}

/** Whether a commit exists in the repository. */
export const hasCommit = (repo: Repo, commit: string): boolean => git(repo.top, ["cat-file", "-e", `${commit}^{commit}`]).ok

/** The commit a tag points at, or undefined when there is no such tag. */
export function tagCommit(repo: Repo, tag: string): string | undefined {
  const r = git(repo.top, ["rev-parse", "--verify", "-q", `refs/tags/${tag}^{commit}`])
  return r.ok ? r.out : undefined
}

/** A file as it was at a commit (path from the repository top), or undefined when it did not exist there. */
export function showFile(repo: Repo, commit: string, path: string): Buffer | undefined {
  const r = spawnSync("git", ["-C", repo.top, "show", `${commit}:${path}`], { env: { ...process.env, LC_ALL: "C" }, maxBuffer: 1 << 30 })
  return r.status === 0 ? (r.stdout as Buffer) : undefined
}

/** The files under a folder at a commit, as paths from the repository top. */
export function filesAt(repo: Repo, commit: string, dir: string): string[] {
  const prefix = prefixOf(repo.top, dir)
  const r = git(repo.top, ["ls-tree", "-r", "-z", "--name-only", commit, "--", prefix || "."])
  return r.ok ? r.out.split("\0").filter((p) => p !== "") : []
}

/** Each file under a folder in each commit that wrote it, newest first. Paths are from the repository top. */
export function revisions(repo: Repo, dir: string): { commit: string; path: string }[] {
  const r = git(repo.top, ["-c", "core.quotepath=false", "log", "--format=commit %H", "--name-only", "--full-history", "--diff-merges=first-parent", "--no-renames", "--diff-filter=AM", "--", dir])
  if (!r.ok) return []
  const out: { commit: string; path: string }[] = []
  let commit = ""
  for (const line of r.out.split("\n")) {
    if (line.startsWith("commit ")) commit = line.slice("commit ".length)
    else if (line !== "") out.push({ commit, path: line })
  }
  return out
}

/** Whether a file (path from the repository top) is in the commit HEAD points at. */
export const committed = (repo: Repo, path: string): boolean => git(repo.top, ["cat-file", "-e", `HEAD:${path}`]).ok

/** Why Git cannot commit here, or undefined when it can: a committer identity is needed. */
export function cannotCommit(repo: Repo): string | undefined {
  const r = git(repo.top, ["var", "GIT_COMMITTER_IDENT"])
  return r.ok ? undefined : "Git has no committer identity here; set user.name and user.email (git config) first"
}

/** Commits one file and nothing else, whatever else is staged. */
export function commitFile(repo: Repo, path: string, message: string): GitResult {
  const added = git(repo.top, ["add", "--", path])
  if (!added.ok) return added
  return git(repo.top, ["commit", "-q", "-m", message, "--only", "--", path])
}

/** Puts an annotated tag on HEAD. */
export const tagHead = (repo: Repo, tag: string, message: string): GitResult => git(repo.top, ["tag", "-a", tag, "-m", message])

/** The current branch and the remote and branch it tracks, or why there is none. */
export function upstream(repo: Repo): { branch: string; remote: string; merge: string } | { error: string } {
  const branch = git(repo.top, ["symbolic-ref", "-q", "--short", "HEAD"])
  if (!branch.ok || branch.out === "") return { error: "HEAD is not on a branch, so there is nothing to push" }
  const remote = git(repo.top, ["config", "--get", `branch.${branch.out}.remote`])
  const merge = git(repo.top, ["config", "--get", `branch.${branch.out}.merge`])
  if (!remote.ok || remote.out === "" || remote.out === "." || !merge.ok || merge.out === "")
    return { error: `the branch ${branch.out} tracks no remote; set one with git branch --set-upstream-to, or push it yourself` }
  return { branch: branch.out, remote: remote.out, merge: merge.out }
}

/** Pushes HEAD to the branch the current branch tracks, and the tag with it. */
export function pushWithTag(repo: Repo, target: { remote: string; merge: string }, tag: string): GitResult {
  return git(repo.top, ["push", "-q", target.remote, `HEAD:${target.merge}`, `refs/tags/${tag}`])
}
