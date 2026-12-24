import { isRetired } from "./metamodel.ts"
import { NOVELTY_RESULTS } from "./schema.ts"
import type { Loaded, Study } from "./study.ts"
import type { Hypothesis, Innovation } from "./schema.ts"

// The innovation gate: before a hypothesis is researched, somebody has looked for existing work, said what is new and judged that it has not been done.
// Paperflow checks that the record is there and complete. Whether the idea really is new is the judgment of the member named in `assessment.by`.

/** A study from schema_version 1.1 on requires an innovation: a frozen rule without one is an error. An older study is only asked for it before a rule is frozen. */
export const requiresInnovation = (study: Study): boolean => Number(study.config?.data.schema_version.split(".")[1] ?? 0) >= 1

const blank = (text: string | undefined): boolean => (text ?? "").trim() === ""

/** Why the assessment of an innovation is not a complete record. Empty when it is complete or there is none yet. */
export function assessmentProblems(innovation: Innovation): string[] {
  const a = innovation.assessment
  if (!a) return []
  const problems: string[] = []
  if (!(NOVELTY_RESULTS as readonly string[]).includes(a.result)) problems.push(`assessment result ${a.result} is not one of ${NOVELTY_RESULTS.join(", ")}`)
  if (blank(a.by)) problems.push("the assessment has no `by` (the member ID of whoever judged the novelty)")
  if (blank(a.date)) problems.push("the assessment has no `date`")
  if (blank(a.reasons)) problems.push("the assessment has no `reasons`")
  return problems
}

/** What still keeps an innovation from being established. Empty when it is. */
export function innovationGaps(innovation: Innovation): string[] {
  const gaps: string[] = []
  if (blank(innovation.statement)) gaps.push("`statement` does not say what is new")
  if (innovation.search.length === 0) gaps.push("no `search` records where existing work was looked for")
  else if (innovation.search.some((s) => blank(s.by))) gaps.push("a `search` entry has no `by`")
  if (innovation.type === "advance" && innovation.prior_work.length === 0) gaps.push("an `advance` names no `prior_work` it goes beyond")
  for (const p of innovation.prior_work) if (blank(p.done) || blank(p.difference)) gaps.push(`\`prior_work\` ${p.source} does not say what was \`done\` and what the \`difference\` is`)
  const a = innovation.assessment
  if (!a) gaps.push("nobody has assessed whether it has been done (`assessment`)")
  else if (assessmentProblems(innovation).length > 0) gaps.push("the assessment is incomplete")
  else if (a.result === "done") gaps.push("it is assessed as already done")
  else if (a.result === "unclear") gaps.push("the assessment is `unclear`")
  return gaps
}

/** The active innovations of a hypothesis. */
export const innovationsOf = (study: Study, hypothesis: string): Loaded<Innovation>[] => study.innovations.filter((i) => i.data.hypothesis === hypothesis && !isRetired("innovation", i))

export const hasInnovation = (study: Study, hypothesis: string): boolean => innovationsOf(study, hypothesis).some((i) => innovationGaps(i.data).length === 0)

/** Whether the research of a hypothesis still waits for its innovation: none is established, none is waived, and it has started (frozen rule) only in a study that does not require it. */
export function awaitsInnovation(study: Study, h: Loaded<Hypothesis>): boolean {
  if (h.data.innovation_waiver || hasInnovation(study, h.id)) return false
  return h.data.decision_rule?.frozen_sha256 === undefined || requiresInnovation(study)
}
