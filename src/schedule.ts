import { innovationsOf } from "./innovation.ts"
import { PLAN_STAGES, type Assignment, type PlanStage } from "./schema.ts"
import { stageView } from "./stage.ts"
import type { Study } from "./study.ts"

/**
 * One stage of one hypothesis, as planned and as recorded.
 * The plan (`assignee`, `start`, `due`, `started`) comes from `PLAN.yaml`; who finished it and when is read from the records of the stage.
 * Nothing here depends on today's date: whether a stage is late is for the reader (the viewer) to say.
 */
export interface ScheduleRow {
  hypothesis: string
  title: string
  stage: PlanStage
  /** `finished` when the hypothesis is past this stage, `current` for the stage `paperflow status` shows, `waiting` for the stages after it. */
  state: "finished" | "current" | "waiting"
  assignee?: string
  start?: string
  due?: string
  started?: string
  note?: string
  /** The actors recorded for the work of this stage, sorted. */
  finishedBy: string[]
  /** The latest day recorded for the work of this stage (`YYYY-MM-DD`). Set only for a finished stage. */
  finishedAt?: string
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const day = (value: string | undefined) => (value === undefined || value.trim() === "" ? undefined : value.trim().slice(0, 10))

/** The assignment of one stage of one hypothesis, if the plan has one. */
export function assignmentFor(study: Study, hypothesis: string, stage: PlanStage): Assignment | undefined {
  return study.plan?.data.assignments.find((a) => a.hypothesis === hypothesis && a.stage === stage)
}

/** The records that show the work of a stage was done: who and when. */
function records(study: Study, hypothesis: string, stage: PlanStage): { by?: string; at?: string }[] {
  const h = study.hypotheses.find((x) => x.id === hypothesis)
  if (!h) return []
  const questions = study.questions.filter((q) => q.data.hypothesis === hypothesis && q.data.status !== "retired")
  switch (stage) {
    case "innovation": {
      const waiver = h.data.innovation_waiver
      const found = innovationsOf(study, hypothesis).flatMap((i) => [
        { by: i.data.drafted_by, at: i.data.drafted_at },
        { by: i.data.assessment?.by, at: i.data.assessment?.date },
      ])
      return waiver ? [...found, { by: waiver.by, at: waiver.date }] : found
    }
    case "questions":
      return questions.map((q) => ({ by: q.data.drafted_by, at: q.data.drafted_at }))
    case "rule":
      return [{ by: h.data.decision_rule?.frozen_by, at: h.data.decision_rule?.frozen_at }]
    case "data": {
      const needs = new Set(questions.flatMap((q) => q.data.data_needs))
      return study.datasets.filter((d) => needs.has(d.id)).map((d) => ({ by: d.data.collected_by, at: d.data.collected_at }))
    }
    case "products":
      return h.data.expects.map((id) => study.products.find((p) => p.id === id)?.envelope?.data).map((e) => ({ by: e?.built_by, at: e?.built_at }))
    case "verdict":
      return [{ by: h.data.verdict?.judged_by, at: h.data.verdict?.judged_at }]
    case "report":
      return study.sections.filter((s) => s.section.status !== "retired" && s.section.answers.includes(hypothesis)).map((s) => ({ by: s.section.written_by, at: s.section.written_at }))
  }
}

/** Every stage of every active hypothesis, sorted by hypothesis and then by the order of the stages. `staleProducts` are the IDs of the stale products. */
export function scheduleRows(study: Study, staleProducts: ReadonlySet<string>): ScheduleRow[] {
  const view = stageView(study, staleProducts)
  const rows: ScheduleRow[] = []
  for (const h of view.hypotheses) {
    const current = h.stage === "done" ? PLAN_STAGES.length : PLAN_STAGES.indexOf(h.stage)
    PLAN_STAGES.forEach((stage, index) => {
      const state = index < current ? "finished" : index === current ? "current" : "waiting"
      const a = assignmentFor(study, h.id, stage)
      const recorded = records(study, h.id, stage)
      // Research that started before innovations were recorded has no such stage to show.
      if (stage === "innovation" && state === "finished" && !a && recorded.length === 0) return
      const finishedBy = [...new Set(recorded.map((r) => r.by?.trim() ?? "").filter((b) => b !== ""))].sort(cmp)
      const days = recorded.map((r) => day(r.at)).filter((d): d is string => d !== undefined)
      const row: ScheduleRow = {
        hypothesis: h.id,
        title: h.title,
        stage,
        state,
        ...(a ? { assignee: a.assignee.trim() } : {}),
        ...(a?.start !== undefined ? { start: a.start } : {}),
        ...(a?.due !== undefined ? { due: a.due } : {}),
        ...(a?.started !== undefined ? { started: a.started } : {}),
        ...(a?.note !== undefined ? { note: a.note } : {}),
        finishedBy,
        ...(state === "finished" && days.length > 0 ? { finishedAt: days.sort(cmp)[days.length - 1] } : {}),
      }
      rows.push(row)
    })
  }
  return rows
}
