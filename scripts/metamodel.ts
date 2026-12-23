// Parses the Paperflow metamodel (metamodel/study.pfm) with its Langium grammar and writes src/generated/metamodel.ts.
//   node scripts/metamodel.ts           regenerate the files
//   node scripts/metamodel.ts --check   exit 1 when a file is out of date or the metamodel has errors
// It writes two files: src/generated/metamodel.ts, typed against `Study`, and src/generated/metamodel-shared.ts, which imports nothing
// and describes the objects as the `--json` output of the CLI shows them, so other repositories (paperflow-viewer) can copy it as is.
// Langium is a development dependency only: the CLI imports the generated TypeScript, never the grammar.

import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { URI, type AstNode, type Reference } from "langium"
import { createServicesForGrammar } from "langium/grammar"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
export const GRAMMAR_FILE = join(ROOT, "metamodel/paperflow.langium")
export const METAMODEL_FILE = join(ROOT, "metamodel/study.pfm")
export const OUTPUT_FILE = join(ROOT, "src/generated/metamodel.ts")
export const SHARED_FILE = join(ROOT, "src/generated/metamodel-shared.ts")

// The AST shapes the grammar produces. Only what the generator reads is named.
interface SegmentNode extends AstNode {
  name: string
  many: boolean
}
interface PathNode extends AstNode {
  segments: SegmentNode[]
  /** The field beside the last one that holds the version of a versioned reference. */
  version?: string
}
interface LinkNode extends AstNode {
  rel: string
  target: Reference<KindNode>
  versioned: boolean
  paths: PathNode[]
}
interface ViewNode extends AstNode {
  from: PathNode
  to: PathNode
}
interface KindNode extends AstNode {
  name: string
  prefix?: string
  collection: string
  file?: PathNode
  fileDefault?: string
  retired: PathNode
  retiredValue: string
  views: ViewNode[]
  links: LinkNode[]
}
interface MetamodelNode extends AstNode {
  kinds: KindNode[]
}

export interface ParseResult {
  kinds: KindNode[]
  /** Parse, linking and metamodel errors, as `line:column message`. Empty when the metamodel is sound. */
  errors: string[]
}

/** Parses metamodel text. Never throws for a malformed metamodel: problems come back in `errors`. */
export async function parseMetamodel(text: string, grammar = readFileSync(GRAMMAR_FILE, "utf8")): Promise<ParseResult> {
  const services = await createServicesForGrammar({ grammar, languageMetaData: { languageId: "paperflow-metamodel", fileExtensions: [".pfm"], caseInsensitive: false, mode: "development" } })
  const { LangiumDocumentFactory, LangiumDocuments, DocumentBuilder } = services.shared.workspace
  const document = LangiumDocumentFactory.fromString<MetamodelNode>(text, URI.parse("memory:/study.pfm"))
  LangiumDocuments.addDocument(document)
  await DocumentBuilder.build([document], { validation: true })

  const errors = (document.diagnostics ?? []).filter((d) => d.severity === 1).map((d) => `${d.range.start.line + 1}:${d.range.start.character + 1} ${d.message}`)
  const kinds = document.parseResult.value.kinds ?? []
  const at = (node: AstNode) => {
    const start = node.$cstNode?.range.start
    return start ? `${start.line + 1}:${start.character + 1}` : "?"
  }
  const seenKinds = new Set<string>()
  const seenCollections = new Set<string>()
  for (const kind of kinds) {
    if (seenKinds.has(kind.name)) errors.push(`${at(kind)} kind '${kind.name}' is declared twice`)
    if (seenCollections.has(kind.collection)) errors.push(`${at(kind)} collection '${kind.collection}' belongs to two kinds`)
    seenKinds.add(kind.name)
    seenCollections.add(kind.collection)
    if (kind.retired.segments.some((s) => s.many)) errors.push(`${at(kind.retired)} the retired field of '${kind.name}' cannot step into a list`)
    if (kind.file?.segments.some((s) => s.many)) errors.push(`${at(kind.file)} the file field of '${kind.name}' cannot step into a list`)
    for (const view of kind.views) if ([...view.from.segments, ...view.to.segments].some((s) => s.many)) errors.push(`${at(view)} a json view of '${kind.name}' cannot step into a list`)
    for (const path of [kind.retired, ...(kind.file ? [kind.file] : []), ...kind.views.flatMap((v) => [v.from, v.to])])
      if (path.version !== undefined) errors.push(`${at(path)} only a path of a versioned link can name a version field`)
    const rels = new Set<string>()
    for (const link of kind.links) {
      if (rels.has(link.rel)) errors.push(`${at(link)} '${kind.name}' declares the link '${link.rel}' twice`)
      rels.add(link.rel)
      for (const path of link.paths) {
        if (path.version === undefined) continue
        if (!link.versioned) errors.push(`${at(path)} the link '${link.rel}' of '${kind.name}' is not versioned, so its paths name no version field`)
        else if (path.segments.length < 2 || path.segments.at(-1)?.many)
          errors.push(`${at(path)} a version field sits beside the last field of the path, which must be a field of a list element or an object`)
      }
    }
    for (const path of [kind.retired, ...kind.links.flatMap((l) => l.paths)])
      if (jsonPath(kind, path) === undefined) errors.push(`${at(path)} '${pathText(path).join(".")}' of '${kind.name}' is in none of its json views`)
  }
  return { kinds, errors }
}

const quote = (text: string) => JSON.stringify(text)

/** Every field access below the object is optional, so a missing part of an object yields no value instead of an error. */
function access(base: string, segments: readonly SegmentNode[]): string {
  return segments.reduce((expr, s, i) => `${expr}${i === 0 ? "." : "?."}${s.name}`, base)
}

/** An expression that gives the list of values a path reaches in `base`. */
function valuesOf(base: string, segments: readonly SegmentNode[], depth = 0): string {
  const many = segments.findIndex((s) => s.many)
  if (many < 0) return `[${access(base, segments)}]`
  const list = `(${access(base, segments.slice(0, many + 1))} ?? [])`
  const rest = segments.slice(many + 1)
  if (rest.length === 0) return list
  const item = `x${depth}`
  return `${list}.flatMap((${item}) => ${valuesOf(item, rest, depth + 1)})`
}

const pathText = (path: PathNode) => path.segments.map((s) => (s.many ? `${s.name}[]` : s.name))

/** The path in the `--json` output of the CLI: the longest json view that starts the path replaces its start. A kind without views appears as it is read. */
function jsonPath(kind: KindNode, path: PathNode): string[] | undefined {
  const text = pathText(path)
  if (kind.views.length === 0) return text
  let best: ViewNode | undefined
  for (const view of kind.views) {
    const from = view.from.segments.map((s) => s.name)
    const fits = from.length <= text.length && from.every((name, i) => text[i] === name || (i === from.length - 1 && text[i] === `${name}[]`))
    if (fits && (best === undefined || from.length > best.from.segments.length)) best = view
  }
  if (best === undefined) return undefined
  const rest = text.slice(best.from.segments.length)
  const last = text[best.from.segments.length - 1] ?? ""
  const to = best.to.segments.map((s) => s.name)
  // `envelope.data` as `data.envelope`: a list step on the last field of the view stays on the last field it becomes.
  if (last.endsWith("[]")) to[to.length - 1] = `${to.at(-1)}[]`
  return [...to, ...rest]
}

const kindUnion = (kinds: readonly KindNode[]) => kinds.map((k) => quote(k.name)).join(" | ")

/** The TypeScript source of src/generated/metamodel-shared.ts: the metamodel as the `--json` output of the CLI shows the objects. It imports nothing. */
export function emitShared(kinds: readonly KindNode[]): string {
  const out: string[] = []
  out.push("// Generated by scripts/metamodel.ts from metamodel/study.pfm in paperflow-org/paperflow. Do not edit: change the metamodel and run `pnpm metamodel`.")
  out.push("// It imports nothing, so other repositories copy it as is. Paths start at an object of the `--json` output of the CLI: `{ id, kind, file, data }`.")
  out.push("")
  out.push(`export type Kind = ${kindUnion(kinds)}`)
  out.push("")
  out.push("/** Every kind, in the order the metamodel declares them. */")
  out.push(`export const KINDS: readonly Kind[] = [${kinds.map((k) => quote(k.name)).join(", ")}]`)
  out.push("")
  out.push("/** The ID prefix of each kind that has numbered IDs. Rules are named, not numbered. */")
  out.push(`export const PREFIX = { ${kinds.flatMap((k) => (k.prefix === undefined ? [] : [`${k.name}: ${quote(k.prefix)}`])).join(", ")} } as const`)
  out.push("")
  out.push("/** A reference an object declares. A field ending in `[]` is a list whose every element is read. */")
  out.push("export interface SharedLink {")
  out.push("  rel: string")
  out.push("  target: Kind")
  out.push("  /** Values are written `name@3`; only the name points to the target. */")
  out.push("  versioned: boolean")
  out.push("  paths: readonly (readonly string[])[]")
  out.push("  /** For each path, the field beside its last one that holds the version (the value is then a plain name), or null. */")
  out.push("  versions: readonly (string | null)[]")
  out.push("}")
  out.push("")
  out.push("export interface SharedKind {")
  out.push("  /** The object is retired when the value at `path` is `value`. */")
  out.push("  retired: { path: readonly string[]; value: string }")
  out.push("  links: readonly SharedLink[]")
  out.push("}")
  out.push("")
  out.push("export const SHARED_METAMODEL: Record<Kind, SharedKind> = {")
  for (const kind of kinds) {
    const path = (p: PathNode) => `[${(jsonPath(kind, p) ?? []).map(quote).join(", ")}]`
    out.push(`  ${kind.name}: {`)
    out.push(`    retired: { path: ${path(kind.retired)}, value: ${quote(kind.retiredValue)} },`)
    if (kind.links.length === 0) out.push("    links: [],")
    else {
      out.push("    links: [")
      for (const link of kind.links) {
        const target = link.target.ref?.name ?? link.target.$refText
        out.push(
          `      { rel: ${quote(link.rel)}, target: ${quote(target)}, versioned: ${link.versioned}, paths: [${link.paths.map(path).join(", ")}], versions: [${link.paths.map((p) => (p.version === undefined ? "null" : quote(p.version))).join(", ")}] },`,
        )
      }
      out.push("    ],")
    }
    out.push("  },")
  }
  out.push("}")
  out.push("")
  return out.join("\n")
}

/** The TypeScript source of src/generated/metamodel.ts. */
export function emit(kinds: readonly KindNode[]): string {
  const out: string[] = []
  out.push("// Generated by scripts/metamodel.ts from metamodel/study.pfm. Do not edit: change the metamodel and run `pnpm metamodel`.")
  out.push("")
  out.push('import type { Study } from "../study.ts"')
  out.push('import type { Kind } from "./metamodel-shared.ts"')
  out.push("")
  out.push('export { KINDS, PREFIX, type Kind } from "./metamodel-shared.ts"')
  out.push("")
  out.push(`export type Collection = ${kinds.map((k) => quote(k.collection)).join(" | ")}`)
  out.push("")
  out.push("/** One object of a collection of `Study`. */")
  out.push("export type ObjectOf<C extends Collection> = Study[C][number]")
  out.push("")
  out.push("/** A reference an object declares. */")
  out.push("export interface LinkSpec<T> {")
  out.push("  rel: string")
  out.push("  /** The kind the reference must point to. */")
  out.push("  target: Kind")
  out.push("  /** Values are written `name@3`; only the name points to the target. */")
  out.push("  versioned: boolean")
  out.push("  /** Where the values are read from, field by field. A field ending in `[]` is a list whose every element is read. */")
  out.push("  paths: readonly (readonly string[])[]")
  out.push("  /** The values of the reference in one object, read from every path. Missing values are `undefined`. */")
  out.push("  read: (object: T) => (string | undefined)[]")
  out.push("  /** The versions of the paths that name a version field (`with version`), so that `tsc` checks the field exists. */")
  out.push("  readVersions?: (object: T) => (string | number | undefined)[]")
  out.push("}")
  out.push("")
  out.push("export interface KindSpec<C extends Collection> {")
  out.push("  collection: C")
  out.push("  /** The file that declares the object's references, relative to the study root. */")
  out.push("  file: (object: ObjectOf<C>) => string")
  out.push("  retired: (object: ObjectOf<C>) => boolean")
  out.push("  /** The field that marks the object retired, in the file that declares the object. */")
  out.push("  retiredField: string")
  out.push("  links: readonly LinkSpec<ObjectOf<C>>[]")
  out.push("}")
  out.push("")
  out.push(`export const METAMODEL: { ${kinds.map((k) => `${k.name}: KindSpec<${quote(k.collection)}>`).join("; ")} } = {`)
  for (const kind of kinds) {
    const file = kind.file === undefined ? "(o) => o.file" : `(o) => ${access("o", kind.file.segments)} ?? ${quote(kind.fileDefault ?? "")}`
    out.push(`  ${kind.name}: {`)
    out.push(`    collection: ${quote(kind.collection)},`)
    out.push(`    file: ${file},`)
    out.push(`    retired: (o) => ${access("o", kind.retired.segments)} === ${quote(kind.retiredValue)},`)
    out.push(`    retiredField: ${quote(kind.retired.segments.at(-1)?.name ?? "")},`)
    if (kind.links.length === 0) out.push("    links: [],")
    else {
      out.push("    links: [")
      for (const link of kind.links) {
        const paths = `[${link.paths.map((p) => `[${pathText(p).map(quote).join(", ")}]`).join(", ")}]`
        const read = link.paths.length === 1 ? valuesOf("o", link.paths[0]!.segments) : `[${link.paths.map((p) => `...${valuesOf("o", p.segments)}`).join(", ")}]`
        const target = link.target.ref?.name ?? link.target.$refText
        const versioned = link.paths.flatMap((p) => (p.version === undefined ? [] : [valuesOf("o", [...p.segments.slice(0, -1), { name: p.version, many: false } as SegmentNode])]))
        const readVersions = versioned.length === 0 ? "" : `, readVersions: (o) => ${versioned.length === 1 ? versioned[0] : `[${versioned.map((v) => `...${v}`).join(", ")}]`}`
        out.push(`      { rel: ${quote(link.rel)}, target: ${quote(target)}, versioned: ${link.versioned}, paths: ${paths}, read: (o) => ${read}${readVersions} },`)
      }
      out.push("    ],")
    }
    out.push("  },")
  }
  out.push("}")
  out.push("")
  return out.join("\n")
}

/** Generates the TypeScript files from the metamodel on disk, by output path. Throws when the metamodel has errors. */
export async function generate(): Promise<Map<string, string>> {
  const { kinds, errors } = await parseMetamodel(readFileSync(METAMODEL_FILE, "utf8"))
  if (errors.length > 0) throw new Error(`metamodel/study.pfm has errors:\n${errors.map((e) => `  ${e}`).join("\n")}`)
  return new Map([
    [OUTPUT_FILE, emit(kinds)],
    [SHARED_FILE, emitShared(kinds)],
  ])
}

const shortName = (file: string) => file.slice(ROOT.length + 1)

if (import.meta.main) {
  try {
    const files = await generate()
    if (process.argv.includes("--check")) {
      const stale = [...files].filter(([file, source]) => {
        try {
          return readFileSync(file, "utf8") !== source
        } catch {
          return true
        }
      })
      if (stale.length > 0) {
        console.error(`${stale.map(([file]) => shortName(file)).join(", ")} out of date. Run \`pnpm metamodel\`.`)
        process.exit(1)
      }
      console.log("The generated metamodel files are up to date.")
    } else {
      for (const [file, source] of files) writeFileSync(file, source)
      console.log(`Wrote ${[...files.keys()].map(shortName).join(" and ")}.`)
    }
  } catch (error) {
    console.error((error as Error).message)
    process.exit(1)
  }
}
