import { awaitsInnovation, innovationsOf } from "./innovation.ts"
import { isRetired, linkTargets } from "./metamodel.ts"
import type { Study } from "./study.ts"

/**
 * Where a hypothesis stands in the research cycle. The stage is the earliest step that is not finished, read from the records only:
 * it judges nothing about the research, it only says which Skill the work continues with.
 */
export type Stage = "innovation" | "questions" | "rule" | "data" | "products" | "verdict" | "report" | "done"

export interface HypothesisStage {
  id: string
  title: string
  stage: Stage
  /** The Skill that handles this stage (`none` when the hypothesis is done). */
  skill: string
  /** One line that says why the hypothesis is at this stage. */
  reason: string
  /** Who `PLAN.yaml` assigns this stage to, and the planned last day; absent when the stage is not assigned. */
  assignee?: string
  due?: string
}

export interface StageView {
  /** `hypothesis` when the study has no active hypothesis, `next-hypothesis` when every one is done, otherwise the earliest stage of any hypothesis. */
  next: Stage | "hypothesis" | "next-hypothesis"
  hypotheses: HypothesisStage[]
}

const SKILL: Record<Stage, string> = {
  innovation: "survey-innovation",
  questions: "draft-questions",
  rule: "draft-hypothesis",
  data: "design-product",
  products: "design-product",
  verdict: "judge-hypothesis",
  report: "write-section",
  done: "none",
}

/** A section is written once it has an opening sentence and at least one block (a product or a text). */
const isWritten = (s: Study["sections"][number]): boolean => (s.section.opening ?? "").trim() !== "" && s.section.blocks.length > 0

const ORDER: Stage[] = ["innovation", "questions", "rule", "data", "products", "verdict", "report", "done"]

/** Computes the stage of every active hypothesis. `staleProducts` are the IDs of the products that no longer match their data or rules. */
export function stageView(study: Study, staleProducts: ReadonlySet<string>): StageView {
  const sections = study.sections.filter((s) => s.section.status !== "retired")
  const hypotheses: HypothesisStage[] = study.hypotheses
    .filter((h) => h.data.lifecycle !== "retired")
    .map((h): HypothesisStage => {
      const at = (stage: Stage, reason: string): HypothesisStage => {
        const result: HypothesisStage = { id: h.id, title: h.data.title, stage, skill: SKILL[stage], reason }
        const assigned = study.plan?.data.assignments.find((a) => a.hypothesis === h.id && a.stage === stage)
        if (assigned) result.assignee = assigned.assignee.trim()
        if (assigned?.due !== undefined) result.due = assigned.due
        return result
      }
      const rule = h.data.decision_rule
      const questions = study.questions.filter((q) => q.data.hypothesis === h.id && q.data.status !== "retired")
      if (awaitsInnovation(study, h)) return at("innovation", innovationsOf(study, h.id).length === 0 ? "no innovation is recorded" : "no innovation is established")
      if (questions.length === 0) return at("questions", "the hypothesis is not split into questions")
      if (!rule?.frozen_sha256) return at("rule", "the decision rule is not frozen")
      const unlisted = questions.filter((q) => !rule.questions.includes(q.id)).map((q) => q.id)
      if (unlisted.length > 0) return at("rule", `the decision rule does not list ${unlisted.join(", ")}`)

      const noData = questions.filter((q) => q.data.data_needs.length === 0).map((q) => q.id)
      if (noData.length > 0) return at("data", `no dataset is declared for ${noData.join(", ")}`)
      const needs = [...new Set(questions.flatMap((q) => q.data.data_needs))].sort()
      const empty = needs.filter((id) => (study.datasets.find((d) => d.id === id)?.manifest?.files.length ?? 0) === 0)
      if (empty.length > 0) return at("data", `no data recorded in the manifest of ${empty.join(", ")}`)

      const unbuilt = h.data.expects.filter((id) => {
        const product = study.products.find((p) => p.id === id)
        return product?.envelope?.data.status !== "ok" || staleProducts.has(id)
      })
      if (h.data.expects.length === 0) return at("products", "no product is expected")
      if (unbuilt.length > 0) return at("products", `${unbuilt.join(", ")} not built, not ok or stale`)

      const verdict = h.data.verdict?.status
      if (!verdict || verdict === "untested") return at("verdict", "no verdict is recorded")
      const retired = linkTargets("hypothesis", "evidence", h).filter((id) => {
        const product = study.products.find((p) => p.id === id)
        return product !== undefined && isRetired("product", product)
      })
      if (retired.length > 0) return at("verdict", `the verdict cites ${retired.join(", ")}, which ${retired.length === 1 ? "is" : "are"} retired: judge it again`)

      const answering = sections.filter((s) => s.section.answers.includes(h.id))
      if (answering.length === 0) return at("report", "no report section answers it")
      // `new section` and `link H-00N R-N` leave the opening empty and the blocks out: the section is a slot, not yet a report.
      if (!answering.some(isWritten)) return at("report", `${answering.map((s) => s.id).join(", ")} answers it but has no opening or no blocks yet`)
      return at("done", "verdict recorded and a written report section answers it")
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  if (hypotheses.length === 0) return { next: "hypothesis", hypotheses }
  const earliest = hypotheses.reduce((min, h) => (ORDER.indexOf(h.stage) < ORDER.indexOf(min) ? h.stage : min), "done" as Stage)
  return { next: earliest === "done" ? "next-hypothesis" : earliest, hypotheses }
}
