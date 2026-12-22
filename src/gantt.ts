import type { ScheduleRow } from "./schedule.ts"

const LABEL_LIMIT = 40

/** Mermaid gantt splits a task line at `:` and treats `#` and `;` specially, so they are replaced in labels. */
const clean = (text: string) => text.replace(/[:;#]/g, " ").replace(/\s+/g, " ").trim()

function short(text: string): string {
  const chars = Array.from(clean(text))
  return chars.length > LABEL_LIMIT ? `${chars.slice(0, LABEL_LIMIT - 1).join("")}…` : chars.join("")
}

/** The day after a `YYYY-MM-DD` date. Mermaid ends a task at the start of its end date, so an inclusive last day needs the next day. */
export function nextDay(date: string): string {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
}

const taskId = (hypothesis: string, stage: string, kind: string) => `${hypothesis.replace(/[^A-Za-z0-9]/g, "")}_${stage}_${kind}`.toLowerCase()

/**
 * The schedule of a study as a Mermaid gantt chart: one section per hypothesis, a bar for the planned period of each assigned stage and a bar (or a milestone) for the recorded work.
 * The chart is read from the records only and does not mark today, so the same study always gives the same text. Whether something is late is left to the reader.
 */
export function renderGantt(studyName: string, rows: readonly ScheduleRow[]): string {
  const lines = ["gantt", `  title ${clean(studyName)} schedule`, "  dateFormat YYYY-MM-DD", "  axisFormat %Y-%m-%d", "  todayMarker off"]
  const hypotheses = [...new Set(rows.map((r) => r.hypothesis))]
  let tasks = 0
  for (const id of hypotheses) {
    const own = rows.filter((r) => r.hypothesis === id)
    const body: string[] = []
    for (const r of own) {
      const who = r.assignee ? ` · ${clean(r.assignee)}` : ""
      if (r.start !== undefined && r.due !== undefined) body.push(`    ${r.stage} planned${who} :${taskId(id, r.stage, "plan")}, ${r.start}, ${nextDay(r.due)}`)
      else if (r.due !== undefined) body.push(`    ${r.stage} due${who} :milestone, ${taskId(id, r.stage, "due")}, ${r.due}, 0d`)
      else if (r.start !== undefined) body.push(`    ${r.stage} planned start${who} :milestone, ${taskId(id, r.stage, "start")}, ${r.start}, 0d`)

      const by = r.finishedBy.length > 0 ? ` · ${r.finishedBy.map(clean).join(", ")}` : ""
      if (r.finishedAt !== undefined) {
        if (r.started !== undefined && r.started <= r.finishedAt) body.push(`    ${r.stage} done${by} :done, ${taskId(id, r.stage, "done")}, ${r.started}, ${nextDay(r.finishedAt)}`)
        else body.push(`    ${r.stage} done${by} :done, milestone, ${taskId(id, r.stage, "done")}, ${r.finishedAt}, 0d`)
      } else if (r.started !== undefined) body.push(`    ${r.stage} started${who} :milestone, ${taskId(id, r.stage, "started")}, ${r.started}, 0d`)
    }
    if (body.length === 0) continue
    lines.push(`  section ${clean(id)} ${short(own[0]?.title ?? "")}`.trimEnd(), ...body)
    tasks += body.length
  }
  if (tasks === 0) lines.push("  %% no stage has a planned or recorded date")
  return `${lines.join("\n")}\n`
}
