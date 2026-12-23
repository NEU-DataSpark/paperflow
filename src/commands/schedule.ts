import { existsSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { isMap, isSeq } from "yaml"

import { EXIT, type ExitCode } from "../exit-codes.ts"
import { editYaml } from "../edit.ts"
import type { Io } from "../io.ts"
import { scheduleRows, type ScheduleRow } from "../schedule.ts"
import { PLAN_STAGES, type PlanStage } from "../schema.ts"
import { loadStudy, PLAN_FILE, type Study } from "../study.ts"
import { actorRefusal } from "../team.ts"
import { validateStudy } from "../validate.ts"

export interface ScheduleOptions {
  json?: boolean
  by?: string
  to?: string
  start?: string
  due?: string
  started?: string
  note?: string
}

const json = (io: Io, value: unknown) => io.out(`${JSON.stringify(value, null, 2)}\n`)
const usage = (io: Io, message: string): ExitCode => {
  io.err(`paperflow: ${message}\n`)
  return EXIT.USAGE
}
const notStudy = (io: Io, dir: string): ExitCode => {
  io.err(`paperflow: '${dir}' is not a study root (run 'paperflow validate' for details)\n`)
  return EXIT.FAILED
}

/** The team as the commands print it: where the file is, who is in it and its AI reviewers, sorted by ID. */
function teamView(study: Study) {
  if (!study.team) return null
  const members = [...study.team.data.members].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const ai_reviewers = [...study.team.data.ai_reviewers].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return { file: study.team.file, ...(study.team.data.name !== undefined ? { name: study.team.data.name } : {}), members, ai_reviewers }
}

/** Set when the team file exists but cannot be read, so that a broken file is not shown as "no team". */
function teamError(study: Study): string | undefined {
  return study.teamFile !== undefined && !study.team ? `the team file ${study.teamFile} cannot be read; run paperflow validate for the errors` : undefined
}

// ---------------------------------------------------------------- team

export function teamCommand(dir: string, options: ScheduleOptions, io: Io): ExitCode {
  const study = loadStudy(dir)
  if (!study.config) return notStudy(io, dir)
  const team = teamView(study)
  const error = teamError(study)
  if (options.json) {
    json(io, { team, ...(error ? { teamError: error } : {}) })
    return error ? EXIT.FAILED : EXIT.OK
  }
  if (error) {
    io.out(`The study has a team file, but ${error}\n`)
    return EXIT.FAILED
  }
  if (!team) {
    io.out("The study has no team file (TEAM.yaml in the study root, or the file named by `team` in STUDY.yaml)\n")
    return EXIT.OK
  }
  io.out(`Team${team.name ? ` ${team.name}` : ""} (${team.file}): ${team.members.length} member${team.members.length === 1 ? "" : "s"}\n`)
  for (const m of team.members) io.out(`  ${m.id}  ${m.name}${m.role ? `  ${m.role}` : ""}  ${m.from} to ${m.to ?? "now"}\n`)
  if (team.ai_reviewers.length > 0) {
    io.out(`AI reviewers: ${team.ai_reviewers.length}\n`)
    for (const r of team.ai_reviewers)
      io.out(
        `  ${r.id}  ${[r.agent, r.model, r.effort].filter((x) => x !== undefined).join(" ")}  ${r.persona ?? "own brief"}${r.persona && r.brief ? " + brief" : ""}${r.name ? `  ${r.name}` : ""}\n`,
      )
  }
  return EXIT.OK
}

// ---------------------------------------------------------------- schedule

function describe(r: ScheduleRow): string {
  const parts = [r.stage.padEnd(9), r.state.padEnd(8)]
  if (r.assignee) parts.push(`assigned ${r.assignee}`)
  if (r.start !== undefined || r.due !== undefined) parts.push(`planned ${r.start ?? "?"} to ${r.due ?? "?"}`)
  if (r.started !== undefined) parts.push(`started ${r.started}`)
  if (r.state === "finished")
    parts.push(
      r.finishedBy.length === 0 && !r.finishedAt
        ? "done (no actor or day recorded)"
        : `done${r.finishedBy.length > 0 ? ` by ${r.finishedBy.join(", ")}` : ""}${r.finishedAt ? ` on ${r.finishedAt}` : ""}`,
    )
  return parts.join("  ").trimEnd()
}

export function scheduleCommand(dir: string, options: ScheduleOptions, io: Io): ExitCode {
  const result = validateStudy(dir)
  const study = result.study
  if (!study.config) return notStudy(io, dir)
  const by = options.by?.trim()
  const rows = scheduleRows(study, new Set(result.stale.map((s) => s.id))).filter((r) => by === undefined || r.assignee === by || r.finishedBy.includes(by))
  if (options.json) {
    const error = teamError(study)
    json(io, { study: study.config.data.name, team: teamView(study), ...(error ? { teamError: error } : {}), rows })
    return EXIT.OK
  }
  const team = teamView(study)
  io.out(
    `Schedule of ${study.config.data.name}${by ? ` for ${by}` : ""} (${team ? `team ${team.file}, ${team.members.length} member${team.members.length === 1 ? "" : "s"}` : (teamError(study) ?? "no team file")})\n`,
  )
  if (rows.length === 0) io.out(by ? `\nNo stage is assigned to or recorded for ${by}\n` : "\nNo active hypothesis\n")
  for (const id of new Set(rows.map((r) => r.hypothesis))) {
    const own = rows.filter((r) => r.hypothesis === id)
    io.out(`\n${id}  ${own[0]?.title ?? ""}\n`)
    for (const r of own) io.out(`  ${describe(r)}\n`)
  }
  return EXIT.OK
}

// ---------------------------------------------------------------- assign

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Sort key of an assignment: hypothesis, then the order of the stages. */
const orderOf = (hypothesis: string, stage: string) => `${hypothesis}\0${String(PLAN_STAGES.indexOf(stage as PlanStage)).padStart(2, "0")}`

/**
 * Writes or updates the assignment of one stage of one hypothesis in `PLAN.yaml`, creating the file when needed.
 * Only the options given are written; the other fields of an existing assignment stay as they are. The file keeps its comments and layout.
 */
export function assignCommand(hypothesis: string, stage: string, dir: string, options: ScheduleOptions, io: Io): ExitCode {
  if (!(PLAN_STAGES as readonly string[]).includes(stage)) return usage(io, `unknown stage '${stage}'; use ${PLAN_STAGES.join(", ")}`)
  for (const [name, value] of [
    ["--start", options.start],
    ["--due", options.due],
    ["--started", options.started],
  ] as const) {
    if (value !== undefined && !DAY.test(value)) return usage(io, `${name} must be a date like 2027-01-31`)
  }
  if (options.start !== undefined && options.due !== undefined && options.due < options.start) return usage(io, `--due ${options.due} is before --start ${options.start}`)
  const study = loadStudy(dir)
  if (!study.config) return notStudy(io, dir)
  if (!study.hypotheses.some((h) => h.id === hypothesis)) return usage(io, `there is no hypothesis '${hypothesis}' in this study`)
  const to = options.to?.trim()
  const broken = teamError(study)
  if (broken) return usage(io, broken)
  const notMember = to === undefined ? undefined : actorRefusal(study, to)
  if (notMember) return usage(io, notMember)

  const path = join(study.root, PLAN_FILE)
  if (!existsSync(path)) writeFileSync(path, 'schema_version: "1.0"\nassignments: []\n')

  let refusal: string | undefined
  const written = editYaml(study.root, PLAN_FILE, (doc) => {
    let list = doc.get("assignments", true)
    if (!isSeq(list)) {
      doc.set("assignments", doc.createNode([]))
      list = doc.get("assignments", true)
    }
    if (!isSeq(list)) throw new Error("assignments is not a list")
    const index = list.items.findIndex((item) => isMap(item) && item.get("hypothesis") === hypothesis && item.get("stage") === stage)
    const fields: [string, string | undefined][] = [
      ["assignee", to],
      ["start", options.start],
      ["due", options.due],
      ["started", options.started],
      ["note", options.note],
    ]
    if (index >= 0) {
      const item = list.items[index]
      if (!isMap(item)) throw new Error("an assignment is not a map")
      for (const [key, value] of fields) if (value !== undefined) item.set(key, value)
      const due = item.get("due") as string | undefined
      const start = item.get("start") as string | undefined
      if (due !== undefined && start !== undefined && due < start) {
        refusal = `${hypothesis} ${stage} would be due (${due}) before it starts (${start})`
        return false
      }
      return { created: false, assignment: item.toJSON() as Record<string, unknown> }
    }
    if (to === undefined) {
      refusal = `${hypothesis} ${stage} is not assigned yet: name the assignee with --to <member>`
      return false
    }
    const value: Record<string, string> = { hypothesis, stage }
    for (const [key, v] of fields) if (v !== undefined) value[key] = v
    const node = doc.createNode(value)
    node.flow = true
    const at = list.items.findIndex((item) => isMap(item) && orderOf(String(item.get("hypothesis")), String(item.get("stage"))) > orderOf(hypothesis, stage))
    if (at < 0) list.items.push(node)
    else list.items.splice(at, 0, node)
    list.flow = false
    return { created: true, assignment: value as Record<string, unknown> }
  })
  if (written === false) return usage(io, refusal ?? "nothing to change")
  if (options.json) json(io, { file: PLAN_FILE, ...written })
  else io.out(`${written.created ? "assigned" : "updated"} ${hypothesis} ${stage} in ${PLAN_FILE}\n`)
  return EXIT.OK
}
