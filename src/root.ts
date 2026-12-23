import { existsSync, readFileSync } from "node:fs"
import { join, posix, relative, resolve } from "node:path"
import { parse as parseYaml } from "yaml"
import type { ZodType } from "zod"

import { canonicalJson, sha256 } from "./hash.ts"
import type { IssueLog } from "./issues.ts"
import { parseRef, type Ref } from "./paper-ref.ts"
import { registeredObjects, type Registered, type SectionObject, type Study } from "./study.ts"
import { textBlocks } from "./text.ts"
import { validateStudy, type Validation } from "./validate.ts"

// What a paper root and a poster root share: a folder of small files that reads one or more studies under aliases and never writes to them.

export interface RootFile<T> {
  /** Path relative to the root, with forward slashes. */
  file: string
  sha256: string
  data: T
}

/** A study a root draws on, under the alias its marker file gives it. */
export interface MountedStudy {
  alias: string
  /** The path as written in the marker file. */
  path: string
  /** Absent when the folder is missing or is not a study. */
  validation?: Validation
}

export interface ReaderRoot {
  root: string
  /** The file that marks the root and names its studies: `PAPER.yaml` or `POSTER.yaml`. */
  marker: string
  studies: Map<string, MountedStudy>
  issues: IssueLog
}

export function readRootFile<T>(reader: ReaderRoot, rel: string, schema: ZodType<T>, id = ""): RootFile<T> | undefined {
  const bytes = readFileSync(join(reader.root, rel))
  let raw: unknown
  try {
    raw = parseYaml(bytes.toString("utf8"))
  } catch (error) {
    reader.issues.add("E-SCHEMA", id, rel, `cannot parse the file: ${(error as Error).message.split("\n")[0]}`)
    return undefined
  }
  const result = schema.safeParse(raw)
  if (!result.success) {
    for (const issue of result.error.issues) reader.issues.add("E-SCHEMA", id, rel, `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    return undefined
  }
  return { file: rel, sha256: sha256(bytes), data: result.data }
}

/** Reads and validates the studies the marker file names. A study that is missing or has errors is `E-STUDY`. */
export function mountStudies(reader: ReaderRoot, studies: Record<string, string>): void {
  for (const [alias, path] of Object.entries(studies)) {
    const studyRoot = resolve(reader.root, path)
    const study: MountedStudy = { alias, path }
    if (!existsSync(join(studyRoot, "STUDY.yaml"))) reader.issues.add("E-STUDY", alias, reader.marker, `study ${alias}: ${path} is not a study root (no STUDY.yaml)`)
    else {
      study.validation = validateStudy(studyRoot)
      const errors = study.validation.issues.filter((i) => i.severity === "error").length
      if (errors > 0) reader.issues.add("E-STUDY", alias, reader.marker, `study ${alias} has ${errors} validation error${errors === 1 ? "" : "s"}; fix them with paperflow validate in ${path}`)
    }
    reader.studies.set(alias, study)
  }
}

// ---------------------------------------------------------------- references

export interface Resolved {
  ref: Ref
  study: MountedStudy & { validation: Validation }
  registered: Registered
}

/** The study and object a reference points at, or why it points at nothing. */
export function resolveRef(reader: ReaderRoot, text: string): Resolved | { error: string } {
  const ref = parseRef(text)
  if (!ref) return { error: `${text} is not a reference of the form alias:ID` }
  const study = reader.studies.get(ref.alias)
  if (!study) return { error: `${text}: the alias ${ref.alias} is not in the studies of ${reader.marker}` }
  // A study that cannot be read has been reported once already; its references are not reported again.
  if (!study.validation) return { error: "" }
  const registered = registeredObjects(study.validation.study).get(ref.id)
  if (!registered) return { error: `${text}: ${ref.id} does not exist in study ${ref.alias}` }
  if (registered.kind !== ref.kind) return { error: `${text}: ${ref.id} is a ${registered.kind}, not a ${ref.kind}` }
  return { ref, study: study as MountedStudy & { validation: Validation }, registered }
}

export const isResolved = (r: Resolved | { error: string }): r is Resolved => !("error" in r)

/** Path of a file inside a study, relative to the root that reads it, with forward slashes. */
export function pathFromRoot(reader: ReaderRoot, study: MountedStudy & { validation: Validation }, file: string): string {
  return relative(reader.root, join(study.validation.study.root, file)).split("\\").join("/")
}

// -------------------------------------------------------------------- hashes

/** The text of a report section: its opening and every text block, as one value. */
export function reportSectionText(study: Study, section: SectionObject): { opening: string; texts: (string | null)[]; blocks: unknown } {
  return { opening: section.section.opening ?? "", texts: textBlocks(study, section).map((b) => b.body ?? null), blocks: section.section.blocks }
}

export const reportSectionHash = (study: Study, section: SectionObject): string => sha256(canonicalJson(reportSectionText(study, section)))

/** The hash of the record of a study object: the bytes of its file, or the text of a report section. */
export function recordHash(resolved: Resolved): string | undefined {
  const study = resolved.study.validation.study
  if (resolved.registered.kind === "section") {
    const section = study.sections.find((s) => s.id === resolved.ref.id)
    return section ? reportSectionHash(study, section) : undefined
  }
  const path = join(study.root, resolved.registered.file)
  return existsSync(path) ? sha256(readFileSync(path)) : undefined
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

/** A product as an export index names it: its record and its output files, as paths from the root. */
export function indexedProduct(reader: ReaderRoot, resolved: Resolved, as?: string): IndexedProduct {
  const study = resolved.study.validation.study
  const envelope = study.products.find((p) => p.id === resolved.ref.id)?.envelope
  return {
    ref: `${resolved.ref.alias}:${resolved.ref.id}`,
    ...(as ? { as } : {}),
    record: pathFromRoot(reader, resolved.study, resolved.registered.file),
    files: (envelope?.data.outputs ?? [])
      .map((o) => ({ role: o.role, path: pathFromRoot(reader, resolved.study, posix.join(envelope!.dir, o.path)), sha256: o.sha256 }))
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
  }
}
