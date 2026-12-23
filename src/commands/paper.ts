import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { isSeq, parseDocument, stringify } from "yaml"

import { EXIT, type ExitCode } from "../exit-codes.ts"
import type { Io } from "../io.ts"
import { activeSections, isResolved, loadPaper, ownText, recordHash, resolveRef } from "../paper.ts"
import { ALIAS_PATTERN } from "../paper-ref.ts"
import { DISPOSITIONS, REVIEWERS, SECTION_KINDS, reportSectionRef } from "../paper-schema.ts"
import { buildIndex, takeSnapshot } from "../paper-export.ts"
import { changedSections, hasErrors, validatePaper } from "../paper-validate.ts"
import { formatIssue } from "./validate.ts"

const json = (io: Io, value: unknown) => io.out(`${JSON.stringify(value, null, 2)}\n`)
const usage = (io: Io, message: string): ExitCode => {
  io.err(`paperflow: ${message}\n`)
  return EXIT.USAGE
}

export interface PaperOptions {
  json?: boolean
  [key: string]: unknown
}

// ---------------------------------------------------------------- init

/** `alias=path` pairs from repeated `--study` options. */
function parseStudies(values: unknown): Record<string, string> | string {
  const list = Array.isArray(values) ? (values as string[]) : values === undefined ? [] : [String(values)]
  const studies: Record<string, string> = {}
  for (const item of list) {
    const eq = item.indexOf("=")
    const alias = eq < 0 ? "" : item.slice(0, eq)
    const path = eq < 0 ? "" : item.slice(eq + 1)
    if (!ALIAS_PATTERN.test(alias) || path === "") return `'${item}' is not alias=path (an alias is lowercase letters, digits, - and _, and starts with a letter)`
    if (alias in studies) return `the alias ${alias} is given twice`
    studies[alias] = path
  }
  return Object.keys(studies).length === 0 ? "give at least one study, for example --study assoc=../associativity" : studies
}

export function paperInitCommand(dir: string, o: PaperOptions, io: Io): ExitCode {
  const root = resolve(dir)
  if (existsSync(join(root, "PAPER.yaml"))) {
    io.err(`paperflow: ${join(root, "PAPER.yaml")} already exists; this folder is already a paper\n`)
    return EXIT.FAILED
  }
  const name = String(o.name ?? basename(root))
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) return usage(io, `'${name}' is not a valid paper name; use letters, digits, dashes and underscores`)
  const studies = parseStudies(o.study)
  if (typeof studies === "string") return usage(io, studies)
  if (typeof o.claim !== "string" || o.claim.trim() === "") return usage(io, "give the main claim of the paper in one sentence with --claim")
  const language = String(o.language ?? "en")

  const files: Record<string, string> = {
    "PAPER.yaml": stringify({ name, ...(o.title ? { title: String(o.title) } : {}), schema_version: "1.0", language, ...(o.venue ? { venue: String(o.venue) } : {}), studies }, { lineWidth: 0 }),
    "scope.yaml": stringify({ schema_version: "1.0", main_claim: o.claim, selected: [], excluded: [] }, { lineWidth: 0 }),
    "materials.yaml": stringify({ schema_version: "1.0", items: [] }, { lineWidth: 0 }),
    "outline.yaml": stringify({ schema_version: "1.0", sections: [] }, { lineWidth: 0 }),
    "text.md": "",
    "reviews/.gitkeep": "",
    "snapshots/.gitkeep": "",
    ".gitignore": ".paperflow/\n",
  }
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    if (!existsSync(join(root, file))) writeFileSync(join(root, file), content)
  }
  if (o.json) json(io, { root, files: Object.keys(files) })
  else io.out(`created the paper '${name}' in ${root}\n`)
  return EXIT.OK
}

// ------------------------------------------------------------ validate

export function paperValidateCommand(dir: string, o: PaperOptions, io: Io): ExitCode {
  const v = validatePaper(dir)
  if (o.json) json(io, { issues: v.issues })
  else {
    for (const issue of v.issues) io.out(`${formatIssue(issue)}\n`)
    const errors = v.issues.filter((i) => i.severity === "error").length
    io.out(`${errors} error${errors === 1 ? "" : "s"}, ${v.issues.length - errors} warning${v.issues.length - errors === 1 ? "" : "s"}\n`)
  }
  return hasErrors(v.issues) ? EXIT.FAILED : EXIT.OK
}

// -------------------------------------------------------------- status

export function paperStatusCommand(dir: string, o: PaperOptions, io: Io): ExitCode {
  const v = validatePaper(dir)
  const p = v.paper
  const selected = p.scope?.data.selected ?? []
  const excluded = p.scope?.data.excluded ?? []
  const sections = activeSections(p).map((s) => ({
    id: s.id,
    title: s.title,
    kind: s.kind,
    content: s.from ? "report" : s.overrides ? "override" : "own",
    written: s.from !== undefined || (ownText(p, s) ?? "").trim() !== "",
  }))
  const dispositions = Object.fromEntries(DISPOSITIONS.map((d) => [d, p.reviews.filter((r) => r.data.disposition === d).length]))
  const ai = p.reviews.filter((r) => r.data.reviewer === "ai")
  const aiReviews = { total: ai.length, ...Object.fromEntries(DISPOSITIONS.map((d) => [d, ai.filter((r) => r.data.disposition === d).length])) } as Record<string, number>
  const latest = p.snapshots.at(-1)?.data.version ?? null
  const status = {
    paper: p.config?.data.name ?? null,
    studies: [...p.studies.keys()],
    selected: selected.map((s) => ({ ref: s.ref, role: s.role })),
    excluded: excluded.map((e) => e.ref),
    unaccounted: v.issues.filter((i) => i.code === "W-UNACCOUNTED").map((i) => i.id),
    inventory: v.inventory.length,
    unsorted: v.issues.filter((i) => i.code === "W-UNSORTED").map((i) => i.id),
    sections,
    reviews: dispositions,
    aiReviews,
    snapshot: latest,
    changedSinceSnapshot: latest ? changedSections(p) : null,
    errors: v.issues.filter((i) => i.severity === "error").length,
    warnings: v.issues.filter((i) => i.severity === "warning").length,
  }
  if (o.json) json(io, status)
  else {
    io.out(`paper ${status.paper ?? "(unreadable)"}: ${status.studies.length} stud${status.studies.length === 1 ? "y" : "ies"}, ${status.errors} errors, ${status.warnings} warnings\n`)
    io.out(`scope: ${selected.length} selected, ${excluded.length} excluded, ${status.unaccounted.length} not accounted for\n`)
    io.out(`materials: ${status.inventory} in the inventory, ${status.unsorted.length} without a role\n`)
    io.out(`outline: ${sections.length} sections, ${sections.filter((s) => !s.written).length} not written\n`)
    io.out(`reviews: ${DISPOSITIONS.map((d) => `${dispositions[d]} ${d}`).join(", ")}${ai.length > 0 ? ` (${ai.length} from AI reviewers, ${aiReviews.pending} of them pending)` : ""}\n`)
    io.out(`snapshot: ${latest ?? "none"}${status.changedSinceSnapshot && status.changedSinceSnapshot.length > 0 ? `, changed since: ${status.changedSinceSnapshot.join(", ")}` : ""}\n`)
  }
  return EXIT.OK
}

// ------------------------------------------------------------ snapshot

export function paperSnapshotCommand(dir: string, o: PaperOptions, io: Io): ExitCode {
  const out = takeSnapshot(dir)
  if (!out.ok) {
    if (o.json) json(io, { ok: false, reasons: out.reasons, issues: out.issues })
    else {
      for (const issue of out.issues.filter((i) => i.severity === "error")) io.out(`${formatIssue(issue)}\n`)
      for (const reason of out.reasons) io.err(`paperflow: ${reason}\n`)
    }
    return EXIT.FAILED
  }
  if (o.json) json(io, { ok: true, ...out.result })
  else io.out(`wrote ${out.result!.file}: ${out.result!.objects} objects and ${out.result!.sections} sections\n`)
  return EXIT.OK
}

// -------------------------------------------------------------- export

export function paperExportCommand(dir: string, o: PaperOptions, io: Io): ExitCode {
  const out = buildIndex(dir)
  if (!out.ok) {
    for (const reason of out.reasons) io.err(`paperflow: cannot export: ${reason}\n`)
    if (!o.json) for (const issue of out.issues) io.out(`${formatIssue(issue)}\n`)
    else json(io, { ok: false, reasons: out.reasons, issues: out.issues })
    return EXIT.FAILED
  }
  const text = `${JSON.stringify(out.result, null, 2)}\n`
  if (typeof o.out === "string") {
    mkdirSync(dirname(resolve(o.out)), { recursive: true })
    writeFileSync(resolve(o.out), text)
    io.out(`wrote ${o.out}\n`)
  } else io.out(text)
  return EXIT.OK
}

// ----------------------------------------------------------------- new

export const listIds = (dir: string, pattern: RegExp): number[] =>
  existsSync(dir)
    ? readdirSync(dir)
        .map((n) => pattern.exec(n)?.[1])
        .filter((n): n is string => n !== undefined)
        .map(Number)
    : []

export function paperNewCommand(kind: string, dir: string, o: PaperOptions, io: Io): ExitCode {
  const root = resolve(dir)
  if (!existsSync(join(root, "PAPER.yaml"))) return usage(io, `'${dir}' is not a paper root (no PAPER.yaml)`)

  if (kind === "review") {
    for (const need of ["on", "label", "gist"] as const) if (typeof o[need] !== "string" || String(o[need]).trim() === "") return usage(io, `a review comment needs --${need}`)
    const reviewer = String(o.reviewer ?? "human")
    if (!(REVIEWERS as readonly string[]).includes(reviewer)) return usage(io, `--reviewer is one of ${REVIEWERS.join(", ")}`)
    if (o.agent !== undefined && reviewer !== "ai") return usage(io, "--agent is only for a comment from an AI reviewer (--reviewer ai)")
    const next = Math.max(0, ...listIds(join(root, "reviews"), /^V-(\d+)\.yaml$/)) + 1
    const id = `V-${String(next).padStart(3, "0")}`
    const concerns = ([] as string[]).concat((o.concern as string[] | undefined) ?? [])
    const who = reviewer === "ai" ? { reviewer, ...(o.agent ? { agent: String(o.agent) } : {}) } : {}
    mkdirSync(join(root, "reviews"), { recursive: true })
    writeFileSync(join(root, "reviews", `${id}.yaml`), stringify({ id, schema_version: "1.0", on: o.on, label: o.label, ...who, gist: o.gist, concerns, disposition: "pending" }, { lineWidth: 0 }))
    if (o.json) json(io, { id, file: `reviews/${id}.yaml` })
    else io.out(`${id}: reviews/${id}.yaml\n`)
    return EXIT.OK
  }

  if (kind !== "section") return usage(io, `'${kind}' is not something a paper has; use section or review`)
  if (typeof o.title !== "string" || o.title.trim() === "") return usage(io, "a section needs --title")
  const sectionKind = String(o.kind ?? "other")
  if (!(SECTION_KINDS as readonly string[]).includes(sectionKind)) return usage(io, `--kind is one of ${SECTION_KINDS.join(", ")}`)
  if (o.from !== undefined && !reportSectionRef.safeParse(o.from).success) return usage(io, "--from must be the report section of a study, like assoc:R-1")
  if (o.overrides !== undefined && o.from !== undefined) return usage(io, "--from and --overrides exclude each other: a section takes a report section as it is, or replaces it with its own text")
  let overridesSha: string | undefined
  let blocks: { product: string; as: string; chart?: string }[] = []
  if (o.overrides !== undefined) {
    if (!reportSectionRef.safeParse(o.overrides).success) return usage(io, "--overrides must be the report section of a study, like assoc:R-2")
    const resolved = resolveRef(loadPaper(root), String(o.overrides))
    if (!isResolved(resolved)) return usage(io, "error" in resolved ? resolved.error : `${String(o.overrides)} cannot be resolved`)
    overridesSha = recordHash(resolved)
    if (overridesSha === undefined) return usage(io, `${String(o.overrides)} has no text to hash`)
    // The new text replaces the report section's text; its figures and tables stay, so the section keeps showing what the report showed.
    // A block without `as` is shown as a table, the way the viewer shows it.
    const report = resolved.study.validation.study.sections.find((x) => x.id === resolved.ref.id)
    blocks = (report?.section.blocks ?? [])
      .filter((b) => b.product !== undefined)
      .map((b) => ({
        product: `${resolved.ref.alias}:${b.product}`,
        as: b.as === "chart" || b.as === "image" ? b.as : "table",
        ...(b.chart !== undefined ? { chart: b.chart } : {}),
      }))
  }
  const file = join(root, "outline.yaml")
  const doc = parseDocument(readFileSync(file, "utf8"))
  let seq = doc.get("sections", true)
  if (!isSeq(seq)) {
    doc.set("sections", doc.createNode([]))
    seq = doc.get("sections", true)
  }
  if (!isSeq(seq)) return EXIT.INTERNAL
  const ids = seq.items.map((item) => (item as { get?: (k: string) => unknown }).get?.("id")).filter((v): v is string => typeof v === "string")
  const parent = typeof o.parent === "string" ? o.parent : undefined
  if (parent !== undefined && !ids.includes(parent)) return usage(io, `--parent ${parent} is not a section of the outline`)
  const taken = ids.map((id) => id.replace(/^PS-/, "").split(".").map(Number))
  const next = parent === undefined ? Math.max(0, ...taken.map((n) => n[0]!)) + 1 : Math.max(0, ...taken.filter((n) => parent === `PS-${n.slice(0, -1).join(".")}`).map((n) => n.at(-1)!)) + 1
  const id = parent === undefined ? `PS-${next}` : `${parent}.${next}`
  const anchor = id.toLowerCase().replaceAll(".", "-")
  const entry: Record<string, unknown> = {
    id,
    title: o.title,
    kind: sectionKind,
    ...(o.from ? { from: o.from } : { text: `text.md#${anchor}` }),
    ...(overridesSha ? { overrides: o.overrides, overrides_sha256: overridesSha } : {}),
    ...(blocks.length > 0 ? { blocks } : {}),
  }
  seq.flow = false
  seq.add(doc.createNode(entry))
  writeFileSync(file, String(doc))
  if (!o.from) appendFileSync(join(root, "text.md"), `${existsSync(join(root, "text.md")) && readFileSync(join(root, "text.md"), "utf8") !== "" ? "\n" : ""}## ${anchor}\n\n`)
  if (o.json) json(io, { id, ...(o.from ? { from: o.from } : { text: `text.md#${anchor}` }) })
  else io.out(`${id}${o.from ? ` takes ${o.from}` : `: write its text under '## ${anchor}' in text.md`}\n`)
  return EXIT.OK
}
