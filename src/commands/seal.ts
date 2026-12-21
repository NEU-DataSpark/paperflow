import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { isAbsolute, join, posix, relative, resolve, sep } from "node:path"
import { isMap, parseDocument } from "yaml"

import { EXIT, type ExitCode } from "../exit-codes.ts"
import { editYaml, insertAfter } from "../edit.ts"
import { writeAtomic } from "../fs.ts"
import { dirSha256, ruleContentHash, sha256 } from "../hash.ts"
import type { Io } from "../io.ts"
import { loadStudy, type Study } from "../study.ts"

// `manifest` and `seal` only read files and fill in hash fields. They produce no content and invent no field, so they stay inside the rule that the CLI never builds products and never judges a verdict.

export interface SealOptions {
  json?: boolean
}

const json = (io: Io, value: unknown) => io.out(`${JSON.stringify(value, null, 2)}\n`)
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

function openStudy(dir: string, io: Io): Study | undefined {
  const study = loadStudy(dir)
  if (!study.config) {
    io.err(`paperflow: '${dir}' is not a study root (run 'paperflow validate' for details)\n`)
    return undefined
  }
  return study
}

/** The absolute path of `rel` inside `base`, or undefined when it is absolute or leaves `base`. */
function inside(base: string, rel: string): string | undefined {
  const path = resolve(base, rel)
  const from = relative(base, path)
  return from === "" || from === ".." || from.startsWith(`..${sep}`) || isAbsolute(from) ? undefined : path
}

const fail = (io: Io, messages: readonly string[]): ExitCode => {
  for (const m of messages) io.err(`paperflow: ${m}\n`)
  return EXIT.FAILED
}

// -------------------------------------------------------------- manifest

/** Every regular file under `base/<sub>` for the given sub folders, as paths relative to `base` with forward slashes. */
function listFiles(base: string, subs: readonly string[]): string[] {
  const found: string[] = []
  const walk = (rel: string) => {
    const full = join(base, rel)
    if (!existsSync(full) || !statSync(full).isDirectory()) return
    for (const entry of readdirSync(full, { withFileTypes: true })) {
      const child = posix.join(rel, entry.name)
      if (entry.isDirectory()) walk(child)
      else if (entry.isFile()) found.push(child)
    }
  }
  for (const sub of subs) walk(sub)
  return found.sort(cmp)
}

/** Writes `data/<ID>/manifest.json`: every file under `raw/` and `derived/` with its SHA-256 and size, and `dir_sha256` as `validate` computes it. */
export function manifestCommand(id: string, dir: string, options: SealOptions, io: Io): ExitCode {
  const study = openStudy(dir, io)
  if (!study) return EXIT.FAILED
  const dataset = study.datasets.find((d) => d.id === id)
  if (!dataset) {
    io.err(`paperflow: there is no dataset '${id}' in this study\n`)
    return EXIT.USAGE
  }
  const base = join(study.root, dataset.dir)
  const manifestRel = posix.join(dataset.dir, dataset.data.manifest)

  // Files kept in external storage may not be on this machine. Rewriting the manifest from what is here would silently drop them.
  if (dataset.data.raw.storage === "external") {
    const gone = (dataset.manifest?.files ?? []).filter((f) => !existsSync(join(base, f.path))).map((f) => f.path)
    if (gone.length > 0)
      return fail(io, [
        `${id} keeps its raw data in external storage and ${plural(gone.length, "file")} listed in the manifest ${gone.length === 1 ? "is" : "are"} not on this machine (${gone.join(", ")}), so the manifest was not rewritten`,
      ])
  }

  const files = listFiles(base, ["raw", "derived"]).map((path) => {
    const bytes = readFileSync(join(base, path))
    return { path, sha256: sha256(bytes), bytes: bytes.length }
  })
  const dirHash = dirSha256(files)
  const text = `${JSON.stringify({ schema_version: "1.0", files, dir_sha256: dirHash }, null, 2)}\n`
  const target = join(study.root, manifestRel)
  const changed = !existsSync(target) || readFileSync(target, "utf8") !== text
  if (changed) writeAtomic(target, text)

  if (options.json) json(io, { id, file: manifestRel, changed, files: files.length, dir_sha256: dirHash })
  else io.out(`${changed ? "wrote" : "unchanged"} ${manifestRel}: ${plural(files.length, "file")}, dir_sha256 ${dirHash}\n`)
  return EXIT.OK
}

// ------------------------------------------------------------------ seal

interface Entry {
  [field: string]: unknown
}

/** Fills the hash fields of a product envelope or of a source copy from the files and records they describe. Nothing else is written. */
export function sealCommand(id: string, dir: string, options: SealOptions, io: Io): ExitCode {
  const study = openStudy(dir, io)
  if (!study) return EXIT.FAILED
  if (/^P-\d{3,}$/.test(id)) return sealProduct(study, id, options, io)
  if (/^S-\d{3,}$/.test(id)) return sealSource(study, id, options, io)
  io.err(`paperflow: 'seal' takes a product ID (P-001) or a source ID (S-001), not '${id}'\n`)
  return EXIT.USAGE
}

function sealProduct(study: Study, id: string, options: SealOptions, io: Io): ExitCode {
  const rel = `products/${id}/product.json`
  const path = join(study.root, rel)
  if (!existsSync(path)) {
    if (!study.products.some((p) => p.id === id)) {
      io.err(`paperflow: there is no product '${id}' in this study\n`)
      return EXIT.USAGE
    }
    return fail(io, [`${id} has no envelope (${rel}) yet; the producer writes the envelope and \`seal\` only fills in its hashes`])
  }
  let envelope: Record<string, unknown>
  try {
    envelope = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>
  } catch (error) {
    return fail(io, [`cannot parse ${rel}: ${(error as Error).message}`])
  }

  const problems: string[] = []
  const list = (field: string): Entry[] => {
    const value = envelope[field]
    if (value === undefined) return []
    if (!Array.isArray(value) || value.some((e) => typeof e !== "object" || e === null)) {
      problems.push(`${rel}: \`${field}\` must be a list of objects`)
      return []
    }
    return value as Entry[]
  }
  const todo: { entry: Entry; sha256: string }[] = []

  const inputs = list("inputs").map((entry, i) => {
    const dataset = study.datasets.find((d) => d.id === entry.ref)
    if (!dataset) problems.push(`inputs[${i}]: there is no dataset '${String(entry.ref)}'`)
    else if (!dataset.manifest) problems.push(`inputs[${i}]: ${dataset.id} has no readable manifest; run \`paperflow manifest ${dataset.id}\``)
    else todo.push({ entry, sha256: dataset.manifest.dir_sha256 })
    return entry
  })
  const rules = list("rules").map((entry, i) => {
    const rule = study.rules.find((r) => r.id === entry.name)
    if (!rule) problems.push(`rules[${i}]: there is no rule '${String(entry.name)}'`)
    else if (entry.version !== rule.data.version)
      problems.push(
        `rules[${i}]: the envelope records ${rule.id} at version ${String(entry.version)} but the rule is at version ${rule.data.version}; rebuild the product with the current rule and record its version first`,
      )
    else todo.push({ entry, sha256: ruleContentHash(rule.data) })
    return entry
  })
  const outputs = list("outputs").map((entry, i) => {
    const file = typeof entry.path === "string" ? inside(join(study.root, "products", id), entry.path) : undefined
    if (file === undefined) problems.push(`outputs[${i}]: the path '${String(entry.path)}' must be a file inside products/${id}/`)
    else if (!existsSync(file) || !statSync(file).isFile()) problems.push(`outputs[${i}]: the output file ${String(entry.path)} is missing`)
    else todo.push({ entry, sha256: sha256(readFileSync(file)) })
    return entry
  })
  if (problems.length > 0) return fail(io, problems)

  let changed = false
  for (const { entry, sha256: hash } of todo) {
    if (entry.sha256 !== hash) {
      entry.sha256 = hash
      changed = true
    }
  }
  if (changed) writeAtomic(path, `${JSON.stringify(envelope, null, 2)}\n`)

  const result = {
    id,
    file: rel,
    changed,
    inputs: inputs.map((e) => ({ ref: e.ref, sha256: e.sha256 })),
    rules: rules.map((e) => ({ name: e.name, sha256: e.sha256 })),
    outputs: outputs.map((e) => ({ path: e.path, sha256: e.sha256 })),
  }
  if (options.json) json(io, result)
  else io.out(changed ? `sealed ${id}: ${plural(inputs.length, "input")}, ${plural(rules.length, "rule")}, ${plural(outputs.length, "output")} (${rel})\n` : `${id} is already sealed\n`)
  return EXIT.OK
}

function sealSource(study: Study, id: string, options: SealOptions, io: Io): ExitCode {
  // The source file is read as plain YAML, not through the schema: a `copy` that has no hash yet does not pass the schema, and the hash is what this command writes.
  const dir = `sources/${id}`
  const file = `${dir}/source.yaml`
  if (!existsSync(join(study.root, file))) {
    io.err(`paperflow: there is no source '${id}' in this study\n`)
    return EXIT.USAGE
  }
  const copy = (parseDocument(readFileSync(join(study.root, file), "utf8")).toJS() as { copy?: { file?: unknown; text?: unknown } } | null)?.copy
  if (!copy || typeof copy.file !== "string") return fail(io, [`${id} has no stored \`copy\` to seal; write \`copy: {file: ...}\` first (a source with no copy has no hash)`])
  const targets: { key: string; hashKey: string; path: string }[] = [{ key: "file", hashKey: "sha256", path: copy.file }]
  if (copy.text !== undefined) {
    if (typeof copy.text !== "string") return fail(io, [`${file}: \`copy.text\` must be a file name`])
    targets.push({ key: "text", hashKey: "text_sha256", path: copy.text })
  }

  const base = join(study.root, dir)
  const hashes = new Map<string, string>()
  const problems: string[] = []
  for (const t of targets) {
    const path = inside(base, t.path)
    if (path === undefined || !existsSync(path) || !statSync(path).isFile()) problems.push(`the stored file ${t.path} of ${id} is missing or is not inside ${dir}/`)
    else hashes.set(t.hashKey, sha256(readFileSync(path)))
  }
  if (problems.length > 0) return fail(io, problems)

  const changed =
    editYaml(study.root, file, (doc) => {
      const map = doc.get("copy", true)
      if (!isMap(map)) throw new Error("copy is not a map")
      let touched = false
      for (const t of targets) {
        const hash = hashes.get(t.hashKey)!
        if (map.get(t.hashKey) === hash) continue
        insertAfter(doc, map, t.key, t.hashKey, hash)
        touched = true
      }
      return touched ? true : false
    }) !== false

  if (options.json) json(io, { id, file, changed, files: targets.map((t) => ({ path: t.path, sha256: hashes.get(t.hashKey) })) })
  else io.out(changed ? `sealed ${id}: ${plural(targets.length, "stored file")} (${file})\n` : `${id} is already sealed\n`)
  return EXIT.OK
}
