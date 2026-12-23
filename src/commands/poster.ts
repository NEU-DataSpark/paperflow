import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { stringify } from "yaml"

import { EXIT, type ExitCode } from "../exit-codes.ts"
import type { Io } from "../io.ts"
import type { Issue } from "../issues.ts"
import { productProblems } from "../checks.ts"
import { posterLayout, posterRefs, type LaidBlock } from "../poster.ts"
import { buildPosterIndex, takePosterSnapshot } from "../poster-export.ts"
import { posterChanges, validatePoster } from "../poster-validate.ts"
import { hasErrors } from "../validate.ts"
import { asList, json, parseStudies, usage } from "./paper.ts"
import { formatIssue } from "./validate.ts"

export interface PosterOptions {
  json?: boolean
  [key: string]: unknown
}

/** The four columns a new poster starts with; the author renames, adds or removes them. */
const PANELS = ["Motivation and Pipeline", "Method and Definitions", "Results and Analysis", "Use Case and Conclusions"]

export function posterInitCommand(dir: string, o: PosterOptions, io: Io): ExitCode {
  const root = resolve(dir)
  if (existsSync(join(root, "POSTER.yaml"))) {
    io.err(`paperflow: ${join(root, "POSTER.yaml")} already exists; this folder is already a poster\n`)
    return EXIT.FAILED
  }
  const name = String(o.name ?? basename(root))
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) return usage(io, `'${name}' is not a valid poster name; use letters, digits, dashes and underscores`)
  const studies = parseStudies(o.study)
  if (typeof studies === "string") return usage(io, studies)
  if (typeof o.title !== "string" || o.title.trim() === "") return usage(io, "give the title of the poster with --title")
  const authors = asList(o.author)
  const config = {
    name,
    title: o.title,
    ...(o.subtitle ? { subtitle: String(o.subtitle) } : {}),
    schema_version: "1.0",
    language: String(o.language ?? "en"),
    ...(o.event ? { event: String(o.event) } : {}),
    ...(authors.length > 0 ? { authors } : {}),
    format: { width: 36, height: 24, unit: "in" },
    studies,
  }
  const files: Record<string, string> = {
    "POSTER.yaml": stringify(config, { lineWidth: 0 }),
    "panels.yaml": stringify({ schema_version: "1.0", panels: PANELS.map((title) => ({ title, blocks: [] })) }, { lineWidth: 0 }),
    "text.md": "",
    "assets/.gitkeep": "",
    "snapshots/.gitkeep": "",
  }
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    if (!existsSync(join(root, file))) writeFileSync(join(root, file), content)
  }
  if (o.json) json(io, { root, files: Object.keys(files) })
  else io.out(`created the poster '${name}' in ${root}\n`)
  return EXIT.OK
}

const counts = (issues: Issue[]) => {
  const errors = issues.filter((i) => i.severity === "error").length
  return { errors, warnings: issues.length - errors }
}

export function posterValidateCommand(dir: string, o: PosterOptions, io: Io): ExitCode {
  const { issues } = validatePoster(dir)
  if (o.json) json(io, { issues })
  else {
    for (const issue of issues) io.out(`${formatIssue(issue)}\n`)
    const { errors, warnings } = counts(issues)
    io.out(`${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}\n`)
  }
  return hasErrors(issues) ? EXIT.FAILED : EXIT.OK
}

/** The status carries the whole layout, so a viewer can draw a poster that has no snapshot yet. */
export function posterStatusCommand(dir: string, o: PosterOptions, io: Io): ExitCode {
  const { poster, issues } = validatePoster(dir)
  const layout = posterLayout(poster)
  const changes = posterChanges(poster)
  const status = {
    ...(layout ?? { poster: null, panels: [], products: [], sources: [] }),
    studies: [...poster.studies.keys()],
    notOk: productProblems(poster, posterRefs(poster)),
    snapshot: poster.snapshots.at(-1)?.data.version ?? null,
    changedSinceSnapshot: changes?.map((c) => c.id) ?? null,
    ...counts(issues),
  }
  if (o.json) json(io, status)
  else {
    io.out(`poster ${status.poster?.name ?? "(unreadable)"}: ${status.studies.length} stud${status.studies.length === 1 ? "y" : "ies"}, ${status.errors} errors, ${status.warnings} warnings\n`)
    for (const panel of status.panels) io.out(`panel "${panel.title}": ${panel.blocks.length} block${panel.blocks.length === 1 ? "" : "s"}\n`)
    const flat = (blocks: LaidBlock[]): LaidBlock[] => blocks.flatMap((b) => (b.type === "row" ? flat(b.blocks) : [b]))
    for (const block of flat(status.panels.flatMap((p) => p.blocks))) if (block.type === "hypotheses") for (const h of block.items) io.out(`  ${h.ref} ${h.status ?? "not found"}\n`)
    io.out(`products: ${status.products.length} shown, ${status.notOk.length} not ok${status.notOk.length > 0 ? ` (${status.notOk.map((p) => `${p.ref} ${p.state}`).join(", ")})` : ""}\n`)
    if (status.poster?.preliminary) io.out("marked preliminary\n")
    io.out(`snapshot: ${status.snapshot ?? "none"}${status.changedSinceSnapshot && status.changedSinceSnapshot.length > 0 ? `, changed since: ${status.changedSinceSnapshot.join(", ")}` : ""}\n`)
  }
  return EXIT.OK
}

export function posterSnapshotCommand(dir: string, o: PosterOptions, io: Io): ExitCode {
  const out = takePosterSnapshot(dir, { force: o.force === true, push: o.push === true, trailers: asList(o.trailer) })
  const warnings = out.issues.filter((i) => i.code === "W-NO-GIT")
  if (!out.ok) {
    if (o.json) json(io, { ok: false, reasons: out.reasons, issues: out.issues, ...(out.result ? { result: out.result } : {}) })
    else {
      for (const issue of out.issues.filter((i) => i.severity === "error")) io.out(`${formatIssue(issue)}\n`)
      for (const reason of out.reasons) io.err(`paperflow: ${reason}\n`)
    }
    return EXIT.FAILED
  }
  const r = out.result!
  if (o.json) json(io, { ok: true, ...r, warnings })
  else {
    io.out(`wrote ${r.file}: ${r.objects} objects and ${r.files} files${r.dirty ? " (forced over uncommitted changes: marked dirty)" : ""}\n`)
    if (r.tag)
      io.out(
        `committed it as ${r.commit?.slice(0, 12)} and tagged it ${r.tag}${r.pushed ? `; pushed both to ${r.pushed}` : "; push the branch and the tag when you are ready (git push --follow-tags), or use --push next time"}\n`,
      )
    for (const w of warnings) io.out(`${formatIssue(w)}\n`)
  }
  return EXIT.OK
}

export function posterExportCommand(dir: string, o: PosterOptions, io: Io): ExitCode {
  const out = buildPosterIndex(dir)
  if (!out.ok) {
    for (const reason of out.reasons) io.err(`paperflow: cannot export: ${reason}\n`)
    if (o.json) json(io, { ok: false, reasons: out.reasons, issues: out.issues })
    else for (const issue of out.issues) io.out(`${formatIssue(issue)}\n`)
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
