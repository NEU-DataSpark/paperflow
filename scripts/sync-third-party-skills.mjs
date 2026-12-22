#!/usr/bin/env node
// Copies the public Skills listed in skills/third-party/UPSTREAM.yaml from their upstream repositories,
// at the recorded commit, and records the SHA-256 of every copied file.
//
//   node scripts/sync-third-party-skills.mjs           fetch every source and rewrite the copies and `files`
//   node scripts/sync-third-party-skills.mjs --check   offline: compare the files on disk with `files` (exit 1 on a difference)
//   add --json to print the result of --check as JSON

import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve, sep } from "node:path"
import process from "node:process"
import { parseDocument } from "yaml"

const ROOT = resolve(import.meta.dirname, "../skills/third-party")
const LOCK = join(ROOT, "UPSTREAM.yaml")
const LICENSES = "LICENSES"

const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex")
const posix = (path) => path.split(sep).join("/")

/** Every file under a folder, as sorted paths relative to it. */
function listFiles(dir) {
  const out = []
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.name === ".git") continue
      const path = join(current, entry.name)
      if (entry.isDirectory()) walk(path)
      else out.push(posix(relative(dir, path)))
    }
  }
  if (existsSync(dir)) walk(dir)
  return out.toSorted()
}

function readLock() {
  const doc = parseDocument(readFileSync(LOCK, "utf8"))
  const lock = doc.toJS()
  const names = new Set()
  for (const source of lock.sources ?? []) {
    for (const key of ["id", "repo", "commit", "license", "licenseFile"]) if (!source[key]) throw new Error(`source ${source.id ?? "?"}: missing ${key}`)
    if (!/^[0-9a-f]{40}$/.test(source.commit)) throw new Error(`source ${source.id}: commit must be a full SHA-1`)
    for (const skill of source.skills ?? []) {
      for (const key of ["name", "path", "license"]) if (!skill[key]) throw new Error(`source ${source.id}: skill ${skill.name ?? "?"} misses ${key}`)
      if (names.has(skill.name) || skill.name === LICENSES) throw new Error(`skill name ${skill.name} is used twice`)
      names.add(skill.name)
    }
  }
  return { doc, lock }
}

/** Offline check: the files on disk equal the recorded ones, byte for byte. */
export function check() {
  const { lock } = readLock()
  const recorded = lock.files ?? {}
  const problems = []
  const expectedTop = new Set([LICENSES, ...lock.sources.flatMap((s) => (s.skills ?? []).map((k) => k.name))])
  const onDisk = listFiles(ROOT).filter((f) => f !== "UPSTREAM.yaml")
  for (const file of onDisk) {
    if (!expectedTop.has(file.split("/")[0])) problems.push(`${file}: not part of any listed skill`)
    else if (!(file in recorded)) problems.push(`${file}: not recorded in UPSTREAM.yaml`)
    else if (sha256(join(ROOT, file)) !== recorded[file]) problems.push(`${file}: differs from the upstream copy`)
  }
  const present = new Set(onDisk)
  for (const file of Object.keys(recorded)) if (!present.has(file)) problems.push(`${file}: missing`)
  for (const source of lock.sources) {
    if (!present.has(`${LICENSES}/${source.id}.txt`)) problems.push(`${LICENSES}/${source.id}.txt: missing license of ${source.id}`)
    for (const skill of source.skills ?? []) if (!present.has(`${skill.name}/SKILL.md`)) problems.push(`${skill.name}/SKILL.md: missing`)
  }
  return { ok: problems.length === 0, files: onDisk.length, problems }
}

/** Fetch only the needed paths of one commit into a fresh folder. */
function fetchSource(source, paths, into) {
  const git = (...args) => execFileSync("git", ["-c", "core.autocrlf=false", "-c", "advice.detachedHead=false", ...args], { cwd: into, stdio: ["ignore", "ignore", "inherit"] })
  git("init", "-q")
  git("remote", "add", "origin", source.repo)
  git("sparse-checkout", "set", "--no-cone", ...paths)
  git("fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", source.commit)
  git("checkout", "-q", "FETCH_HEAD")
}

function sync() {
  const { doc, lock } = readLock()
  const work = mkdtempSync(join(tmpdir(), "paperflow-skills-"))
  try {
    for (const entry of readdirSync(ROOT)) if (entry !== "UPSTREAM.yaml") rmSync(join(ROOT, entry), { recursive: true, force: true })
    mkdirSync(join(ROOT, LICENSES), { recursive: true })
    for (const source of lock.sources) {
      const skills = source.skills ?? []
      const patterns = [`/${source.licenseFile}`]
      for (const skill of skills) {
        const base = skill.path === "." ? "" : `/${skill.path.replace(/^\/|\/$/g, "")}`
        if (skill.include) patterns.push(...skill.include.map((f) => `${base}/${f}`))
        else patterns.push(`${base}/`)
      }
      const dir = join(work, source.id)
      mkdirSync(dir)
      process.stderr.write(`fetching ${source.repo} at ${source.commit.slice(0, 12)}\n`)
      fetchSource(source, patterns, dir)
      cpSync(join(dir, source.licenseFile), join(ROOT, LICENSES, `${source.id}.txt`))
      for (const skill of skills) {
        const from = join(dir, skill.path)
        const files = skill.include ?? listFiles(from)
        if (files.length === 0) throw new Error(`${source.id}: ${skill.path} is empty at ${source.commit}`)
        for (const file of files) {
          const target = join(ROOT, skill.name, file)
          mkdirSync(dirname(target), { recursive: true })
          if (!statSync(join(from, file)).isFile()) throw new Error(`${source.id}: ${skill.path}/${file} is not a file`)
          cpSync(join(from, file), target)
        }
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  const files = {}
  for (const file of listFiles(ROOT)) if (file !== "UPSTREAM.yaml") files[file] = sha256(join(ROOT, file))
  doc.set("files", doc.createNode(files))
  writeFileSync(LOCK, doc.toString({ lineWidth: 0 }))
  process.stderr.write(`recorded ${Object.keys(files).length} files\n`)
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const args = process.argv.slice(2)
  try {
    if (args.includes("--check")) {
      const result = check()
      if (args.includes("--json")) process.stdout.write(`${JSON.stringify(result)}\n`)
      else if (result.ok) process.stdout.write(`third-party skills: ${result.files} files match UPSTREAM.yaml\n`)
      else process.stdout.write(`${result.problems.join("\n")}\n`)
      process.exitCode = result.ok ? 0 : 1
    } else {
      sync()
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 3
  }
}
