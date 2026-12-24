import { stringify } from "yaml"

import { EXIT, type ExitCode } from "../exit-codes.ts"
import { collectEdges } from "../edges.ts"
import type { Io } from "../io.ts"
import { stageView } from "../stage.ts"
import { impact, KIND_ORDER, listEntries, parseCellRef, readCell, trace, type Entry, type Related } from "../query.ts"
import { loadStudy, registeredObjects, type Kind, type Study } from "../study.ts"
import { hasErrors, validateStudy } from "../validate.ts"

export interface QueryOptions {
  json?: boolean
  kind?: string
}

function open(dir: string, io: Io): Study | undefined {
  const study = loadStudy(dir)
  if (!study.config) {
    io.err(`paperflow: '${dir}' is not a study root (run 'paperflow validate' for details)\n`)
    return undefined
  }
  return study
}

const json = (io: Io, value: unknown) => io.out(`${JSON.stringify(value, null, 2)}\n`)

/** Finds an entry or explains that the command line named something that does not exist. */
function find(study: Study, id: string, io: Io): Entry | undefined {
  const entry = listEntries(study).find((e) => e.id === id)
  if (!entry) io.err(`paperflow: there is no object '${id}' in this study\n`)
  return entry
}

export function lsCommand(dir: string, options: QueryOptions, io: Io): ExitCode {
  if (options.kind !== undefined && !KIND_ORDER.includes(options.kind as Kind)) {
    io.err(`paperflow: unknown kind '${options.kind}'; use ${KIND_ORDER.join(", ")}\n`)
    return EXIT.USAGE
  }
  const study = open(dir, io)
  if (!study) return EXIT.FAILED
  const entries = listEntries(study).filter((e) => options.kind === undefined || e.kind === options.kind)
  if (options.json) json(io, { objects: entries.map(({ id, kind, title, file }) => ({ id, kind, title, file })) })
  else for (const e of entries) io.out(`${e.id}  ${e.kind}  ${e.title}\n`)
  return EXIT.OK
}

export function getCommand(id: string, dir: string, options: QueryOptions, io: Io): ExitCode {
  const study = open(dir, io)
  if (!study) return EXIT.FAILED
  const entry = find(study, id, io)
  if (!entry) return EXIT.USAGE
  if (options.json) json(io, { id: entry.id, kind: entry.kind, file: entry.file, data: entry.data })
  else io.out(`# ${entry.kind} ${entry.id} (${entry.file})\n${stringify(entry.data, { lineWidth: 0 })}`)
  return EXIT.OK
}

/** `refs` lists what an object refers to; `used-by` lists what refers to it. */
export function linksCommand(direction: "refs" | "used-by", id: string, dir: string, options: QueryOptions, io: Io): ExitCode {
  const study = open(dir, io)
  if (!study) return EXIT.FAILED
  if (!find(study, id, io)) return EXIT.USAGE
  const objects = registeredObjects(study)
  const edges = collectEdges(study)
    .filter((e) => (direction === "refs" ? e.from === id : e.to === id))
    .map((e) => {
      const other = direction === "refs" ? e.to : e.from
      return { rel: e.rel, id: other, kind: objects.get(other)?.kind ?? "missing", file: e.file }
    })
  if (options.json) json(io, { id, [direction === "refs" ? "refs" : "usedBy"]: edges })
  else for (const e of edges) io.out(`${direction === "refs" ? "->" : "<-"} ${e.id} (${e.kind}, ${e.rel})\n`)
  return EXIT.OK
}

function printRelated(io: Io, related: Related[]): void {
  for (const kind of KIND_ORDER) {
    for (const r of related.filter((x) => x.kind === kind)) io.out(`${kind}  ${r.id}  ${r.title}  (distance ${r.distance})\n`)
  }
}

export function traceCommand(target: string, dir: string, options: QueryOptions, io: Io): ExitCode {
  const ref = parseCellRef(target)
  if (!ref) {
    io.err(`paperflow: '${target}' is neither an object ID nor a cell reference like P-001#key@column\n`)
    return EXIT.USAGE
  }
  const study = open(dir, io)
  if (!study) return EXIT.FAILED
  if (!find(study, ref.product, io)) return EXIT.USAGE
  const cell = ref.key !== undefined && ref.column !== undefined ? readCell(study, ref.product, ref.key, ref.column) : undefined
  if (cell && cell.value === undefined) {
    io.err(`paperflow: ${target} does not exist in the data table of ${ref.product}\n`)
    return EXIT.USAGE
  }
  const related = trace(study, ref.product)
  if (options.json) json(io, { target, ...(cell ? { cell } : {}), objects: related })
  else {
    if (cell) io.out(`cell  ${target} = ${cell.value}\n`)
    printRelated(io, related)
  }
  return EXIT.OK
}

export function impactCommand(id: string, dir: string, options: QueryOptions, io: Io): ExitCode {
  const study = open(dir, io)
  if (!study) return EXIT.FAILED
  if (!find(study, id, io)) return EXIT.USAGE
  const related = impact(study, id)
  if (options.json) json(io, { id, objects: related })
  else printRelated(io, related)
  return EXIT.OK
}

/** Codes `status` shows beside the verdicts: the objects that need attention. */
const ATTENTION = [
  "E-EVIDENCE-RETIRED",
  "W-STALE",
  "W-ORPHAN-P",
  "W-ORPHAN-D",
  "W-ORPHAN-S",
  "W-ORPHAN-H",
  "E-NO-INNOVATION",
  "W-NO-INNOVATION",
  "W-INNOVATION-OPEN",
  "W-INNOVATION-WAIVED",
  "W-NO-QUESTION",
  "W-Q-NO-DATA",
  "W-Q-NO-PRODUCT",
  "W-Q-NO-TEST",
  "W-UNUSED-SECTION",
  "W-UNVERIFIED",
  "W-SRC-LINK-ONLY",
  "W-NO-VERDICT",
  "W-EVIDENCE-PARTIAL",
  "W-RULE-LATE",
  "W-ACTOR-PERIOD",
]

export function statusCommand(dir: string, options: QueryOptions, io: Io): ExitCode {
  const result = validateStudy(dir)
  if (!result.study.config) {
    io.err(`paperflow: '${dir}' is not a study root (run 'paperflow validate' for details)\n`)
    return EXIT.FAILED
  }
  const verdicts = result.study.hypotheses
    .map((h) => ({ id: h.id, title: h.data.title, verdict: h.data.verdict?.status ?? "none", judgedBy: h.data.verdict?.judged_by ?? "" }))
    .sort((a, b) => (a.id < b.id ? -1 : 1))
  const attention = result.issues.filter((i) => ATTENTION.includes(i.code)).map((i) => ({ code: i.code, id: i.id, message: i.message }))
  const errors = result.issues.filter((i) => i.severity === "error").length

  const stages = stageView(result.study, new Set(result.stale.map((s) => s.id)))

  if (options.json) json(io, { study: result.study.config.data.name, errors, warnings: result.issues.length - errors, verdicts, stale: result.stale, attention, stages })
  else {
    io.out(
      `Study ${result.study.config.data.name}: ${errors} error${errors === 1 ? "" : "s"}, ${result.issues.length - errors} warning${result.issues.length - errors === 1 ? "" : "s"}\n\nRecorded verdicts\n`,
    )
    for (const v of verdicts) io.out(`  ${v.id}  ${v.verdict}${v.judgedBy ? ` (${v.judgedBy})` : ""}  ${v.title}\n`)
    io.out(`\nStages (next: ${stages.next})\n`)
    if (stages.hypotheses.length === 0) io.out("  no active hypothesis\n")
    for (const h of stages.hypotheses) {
      const assigned = h.assignee ? `  [${h.assignee}${h.due ? `, due ${h.due}` : ""}]` : ""
      io.out(`  ${h.id}  ${h.stage}${h.skill === "none" ? "" : ` -> ${h.skill}`}${assigned}  ${h.reason}\n`)
    }
    io.out(result.stale.length === 0 ? "\nNo stale products\n" : `\nStale products\n${result.stale.map((s) => `  ${s.id}  ${s.reason}\n`).join("")}`)
    if (attention.length > 0) io.out(`\nNeeds attention\n${attention.map((a) => `  ${a.code}  ${a.id}  ${a.message}\n`).join("")}`)
  }
  return hasErrors(result.issues) ? EXIT.FAILED : EXIT.OK
}
