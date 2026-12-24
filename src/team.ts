import type { IssueLog } from "./issues.ts"
import { DEFAULT_TEAM_FILE, PLAN_FILE, type Study } from "./study.ts"
import type { Member } from "./schema.ts"
import { stageView } from "./stage.ts"
import { requiresInnovation } from "./innovation.ts"

/** One place where a study records who did something, and the day it was done when the record has one. */
export interface ActorRecord {
  /** The object the record belongs to. */
  id: string
  file: string
  /** The field, such as `decision_rule.frozen_by`. */
  field: string
  actor: string
  /** The date of the act (`YYYY-MM-DD`), when the record carries one. */
  date?: string
}

const day = (value: string | undefined): string | undefined => (value === undefined || value.trim() === "" ? undefined : value.trim().slice(0, 10))

/** Every actor recorded in the study, in a fixed order (by kind, then ID, then field). */
export function actorRecords(study: Study): ActorRecord[] {
  const out: ActorRecord[] = []
  const add = (id: string, file: string, field: string, actor: string | undefined, date?: string) => {
    if (actor !== undefined && actor.trim() !== "") out.push({ id, file, field, actor: actor.trim(), date: day(date) })
  }
  for (const s of study.sources) add(s.id, s.file, "verified.by", s.data.verified?.by, s.data.verified?.date)
  for (const h of study.hypotheses) {
    add(h.id, h.file, "drafted_by", h.data.drafted_by, h.data.drafted_at)
    add(h.id, h.file, "decision_rule.frozen_by", h.data.decision_rule?.frozen_by, h.data.decision_rule?.frozen_at)
    add(h.id, h.file, "verdict.judged_by", h.data.verdict?.judged_by, h.data.verdict?.judged_at)
    add(h.id, h.file, "innovation_waiver.by", h.data.innovation_waiver?.by, h.data.innovation_waiver?.date)
  }
  for (const i of study.innovations) {
    add(i.id, i.file, "drafted_by", i.data.drafted_by, i.data.drafted_at)
    for (const s of i.data.search) add(i.id, i.file, "search.by", s.by, s.date)
    add(i.id, i.file, "assessment.by", i.data.assessment?.by, i.data.assessment?.date)
  }
  for (const q of study.questions) add(q.id, q.file, "drafted_by", q.data.drafted_by, q.data.drafted_at)
  for (const d of study.datasets) add(d.id, d.file, "collected_by", d.data.collected_by, d.data.collected_at)
  for (const p of study.products) if (p.envelope) add(p.id, p.envelope.file, "built_by", p.envelope.data.built_by, p.envelope.data.built_at)
  for (const s of study.sections) add(s.id, s.file, "written_by", s.section.written_by, s.section.written_at)
  return out
}

/** The member with this ID, or undefined. */
export function memberOf(study: Study, actor: string): Member | undefined {
  return study.team?.data.members.find((m) => m.id === actor)
}

/**
 * Why a command cannot record this actor, or undefined when the actor is a member of the study's team.
 * Every actor is a member: a study without a readable team cannot record anyone.
 */
export function actorRefusal(study: Study, actor: string): string | undefined {
  if (study.teamFile === undefined) return `the study has no team: add ${DEFAULT_TEAM_FILE} with its members (or name a shared one with \`team:\` in STUDY.yaml) first`
  if (!study.team) return `the team file ${study.teamFile} cannot be read; run paperflow validate for the errors`
  if (!memberOf(study, actor)) return `${actor} is not a member of the team in ${study.team.file}; add them there first`
  return undefined
}

/** True when the day lies in the period in which the member belongs to the team. */
export const inPeriod = (member: Member, date: string): boolean => date >= member.from && (member.to === undefined || date <= member.to)

const period = (m: Member) => `${m.from} to ${m.to ?? "now"}`

/**
 * Checks the team file, and every actor of the study against it. Every study has a team and every actor is one of its members.
 * A study without a team file is E-NO-TEAM; a team file that cannot be read is reported where it is read, and its actors are then not checked.
 */
export function checkTeam(study: Study, log: IssueLog): void {
  if (!study.config) return // not a study: reported as E-SCHEMA on STUDY.yaml
  if (study.teamFile === undefined && study.config.data.team === undefined)
    log.add("E-NO-TEAM", "", DEFAULT_TEAM_FILE, `the study has no team: add ${DEFAULT_TEAM_FILE} with the members who work on it, or name a shared team file with \`team:\` in STUDY.yaml`)
  const team = study.team
  if (!team) return
  const seen = new Set<string>()
  for (const m of team.data.members) {
    if (seen.has(m.id)) log.add("E-TEAM", m.id, team.file, `member ${m.id} is declared twice`)
    seen.add(m.id)
    if (m.to !== undefined && m.to < m.from) log.add("E-TEAM", m.id, team.file, `member ${m.id} leaves (${m.to}) before joining (${m.from})`)
  }
  for (const r of team.data.ai_reviewers) {
    if (seen.has(r.id)) log.add("E-TEAM", r.id, team.file, `${r.id} is declared twice (an AI reviewer has an ID of its own, apart from the members)`)
    seen.add(r.id)
  }

  for (const r of actorRecords(study)) {
    const member = memberOf(study, r.actor)
    if (!member) {
      log.add("E-ACTOR", r.id, r.file, `\`${r.field}\` is ${r.actor}, who is not a member of the team in ${team.file} (record the member ID of whoever did it)`)
      continue
    }
    if (r.date !== undefined && !inPeriod(member, r.date)) log.add("W-ACTOR-PERIOD", r.id, r.file, `\`${r.field}\` is ${r.actor} on ${r.date}, outside their time in the team (${period(member)})`)
  }
}

/** Checks `PLAN.yaml`: every assignment names an existing hypothesis, a stage only once, a known assignee and a planned period that makes sense. */
export function checkPlan(study: Study, log: IssueLog): void {
  const plan = study.plan
  if (!plan) return
  const seen = new Set<string>()
  for (const a of plan.data.assignments) {
    const where = `${a.hypothesis} ${a.stage}`
    const bad = (message: string) => log.add("E-PLAN", a.hypothesis, PLAN_FILE, message)
    if (seen.has(where)) bad(`${where} is assigned more than once`)
    seen.add(where)
    if (!study.hypotheses.some((h) => h.id === a.hypothesis)) bad(`${where}: there is no hypothesis ${a.hypothesis}`)
    if (a.start !== undefined && a.due !== undefined && a.due < a.start) bad(`${where}: \`due\` (${a.due}) is before \`start\` (${a.start})`)

    if (!study.team) continue
    const assignee = a.assignee.trim()
    const member = memberOf(study, assignee)
    if (!member) {
      log.add("E-ACTOR", a.hypothesis, PLAN_FILE, `${where} is assigned to ${assignee}, who is not a member of the team in ${study.team.file}`)
      continue
    }
    for (const [field, date] of [
      ["start", a.start],
      ["due", a.due],
      ["started", a.started],
    ] as const) {
      if (date !== undefined && !inPeriod(member, date))
        log.add("W-ACTOR-PERIOD", a.hypothesis, PLAN_FILE, `${where}: \`${field}\` ${date} is outside ${assignee}'s time in the team (${period(member)})`)
    }
  }
}

/**
 * The current stage of every active hypothesis must be assigned to a member: work that nobody owns is an error.
 * Finished stages and stages still to come need no assignee. A study without a team file is not checked here; it is E-NO-TEAM.
 */
export function checkAssigned(study: Study, log: IssueLog, staleProducts: ReadonlySet<string>): void {
  if (study.teamFile === undefined) return
  for (const h of stageView(study, staleProducts).hypotheses) {
    // A study that does not require innovations is only warned about a missing one, so that stage needs no owner there.
    if (h.stage === "done" || h.assignee || (h.stage === "innovation" && !requiresInnovation(study))) continue
    log.add("E-UNASSIGNED", h.id, PLAN_FILE, `the current stage of ${h.id} (${h.stage}) is assigned to nobody; run paperflow assign ${h.id} ${h.stage} --to <member>`)
  }
}
