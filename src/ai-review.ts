import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { z } from "zod"

import { activeSections, isResolved, ownText, pathFromPaper, resolveRef, sectionRefs, type PaperRoot } from "./paper.ts"
import { usedRefs } from "./paper-export.ts"
import { parseRef } from "./paper-ref.ts"
import { paperSectionId, type Review } from "./paper-schema.ts"
import type { AI_AGENTS, AI_PERSONAS, AiReviewer } from "./schema.ts"
import { textBlocks } from "./text.ts"
import { itemsFor } from "./paper-revision.ts"

// The AI reviewer ("battle test"): before a paper goes to real reviewers, local AI agents review a snapshot.
// Each AI reviewer is a profile in the team file (`ai_reviewers` in TEAM.yaml): an agent program, a model, an effort and a role or brief.
// A reviewer is only run when it is named, and each one reviews alone: its prompt holds the paper and its own earlier comments, never another reviewer's.
// Paperflow only writes the prompt, runs the program and records the answer as ordinary review comments (`reviewer: ai`, labelled with the reviewer's ID).
// It never judges the comments: each one starts `pending` and the person decides it with the revise-paper Skill, as for a human reviewer.

/** The built-in roles an AI reviewer can play (`persona` in the team file). */
export const PERSONAS: Record<(typeof AI_PERSONAS)[number], string> = {
  referee:
    "A referee for the venue. Judge the paper as a whole: whether the claim follows from the verdicts, whether the method and the statistics hold, whether every claim has its evidence, and whether a reader can follow it. Name what matters most.",
  skeptic:
    "A hostile but fair referee. Find the strongest reason the main claim could be wrong: alternative explanations, confounds, a refuted or inconclusive result played down, a claim wider than the verdicts allow.",
  methods: "A methods referee. Check that the design, the data and the controls can answer the question each section says they answer, and that a reader could repeat the work from what is written.",
  statistics: "A statistics referee. Check the tests, intervals, effect sizes, multiple comparisons and power, and whether each number in the text is the one the product records.",
  evidence: "An evidence auditor. Check that every number points at a product cell and every claim at a registered source or a recorded verdict, and name each claim that has neither.",
  clarity: "A careful reader outside the field. Point at the passages whose meaning, order or terms would stop a reader, and at what a section promises but does not deliver.",
}

/** A record longer than this is cut in the prompt, which names the file to read for the rest. */
const RECORD_LIMIT = 20_000

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const fence = (lang: string, text: string) => {
  const ticks = text.includes("```") ? "````" : "```"
  return `${ticks}${lang}\n${text.trimEnd()}\n${ticks}`
}

/** The text a paper section says: its own text, or the report section it takes (opening and text blocks). */
function sectionText(paper: PaperRoot, section: ReturnType<typeof activeSections>[number]): string {
  if (section.from === undefined) return (ownText(paper, section) ?? "").trim()
  const resolved = resolveRef(paper, section.from)
  if (!isResolved(resolved)) return ""
  const study = resolved.study.validation.study
  const report = study.sections.find((s) => s.id === resolved.ref.id)
  if (!report) return ""
  return [report.section.opening ?? "", ...textBlocks(study, report).map((b) => b.body ?? "")]
    .map((t) => t.trim())
    .filter((t) => t !== "")
    .join("\n\n")
}

export interface PromptInput {
  paper: PaperRoot
  /** The snapshot the review is about. */
  on: string
  reviewer: AiReviewer
}

/** The comments this AI reviewer recorded earlier: the only comments its prompt shows, so reviewers never read each other. */
export const ownComments = (paper: PaperRoot, reviewer: string): Review[] => paper.reviews.map((r) => r.data).filter((r) => r.reviewer === "ai" && r.label === reviewer)

/** The prompt one AI reviewer answers. Deterministic: the same paper, snapshot and reviewer give the same text. */
export function buildPrompt({ paper, on, reviewer }: PromptInput): string {
  const config = paper.config?.data
  const title = config?.title ?? config?.name ?? "(untitled)"
  const language = config?.language ?? "en"
  const sections = activeSections(paper)
  const out: string[] = []

  const max = reviewer.max
  const own = ownComments(paper, reviewer.id)
  out.push(`# Battle test: AI review of the paper "${title}" (snapshot ${on})`, "")
  out.push(
    `You are one reviewer of this paper, reviewing it alone before it goes to real reviewers${config?.venue ? ` at ${config.venue}` : ""}. Find what a real referee would find, so the authors can fix it first. Be specific and fair: a weakness the authors already state in the text is not a new comment.`,
    "",
    "## Your role",
    "",
    ...(reviewer.persona ? [PERSONAS[reviewer.persona], ""] : []),
    ...(reviewer.brief ? [reviewer.brief.trim(), ""] : []),
    "## Rules",
    "",
    "- Review only the paper and the records below. Do not invent sources, numbers, results or citations.",
    "- Every comment names at least one concern: a paper section (`PS-2`) or a study object (`alias:ID`, such as `assoc:H-001`), taken from the lists below.",
    `- At most ${max} comment${max === 1 ? "" : "s"}, the most important first. Fewer is fine; none is fine when you find nothing.`,
    "- Do not repeat one of your earlier comments (listed at the end), in other words either. A comment on the same point is a repeat.",
    ...(own.some((r) => r.on !== on && r.disposition !== "pending")
      ? [
          `- An earlier comment on an older snapshot that is \`addressed\` or \`partly\` was answered by the authors. Check against the text of ${on} whether the change really fixes it. If it does not, write a new comment that starts with the earlier ID (\`V-003 not fixed: ...\`); if it does, say nothing.`,
        ]
      : []),
    `- Each gist is one line of at most 200 characters that says what is wrong and, where it helps, what would fix it. Write it in the language of the paper (\`${language}\`).`,
    "- Do not change, create or delete any file. Only answer.",
    "",
    "## Answer",
    "",
    "Reply with one JSON object and nothing else:",
    "",
    fence("json", JSON.stringify({ comments: [{ gist: "One line on what is wrong and what would fix it.", concerns: ["PS-2", "alias:H-001"] }] }, null, 2)),
    "",
  )

  out.push("## The paper", "")
  if (config?.title) out.push(`- Title: ${config.title}`)
  out.push(`- Main claim: ${paper.scope?.data.main_claim ?? "(none recorded)"}`)
  if (config?.venue) out.push(`- Venue: ${config.venue}`)
  out.push(`- Studies: ${[...paper.studies.keys()].sort(cmp).join(", ") || "(none)"}`)
  const selected = paper.scope?.data.selected ?? []
  if (selected.length > 0) out.push(`- Hypotheses in scope: ${selected.map((s) => `${s.ref} (${s.role})`).join(", ")}`)
  const excluded = paper.scope?.data.excluded ?? []
  if (excluded.length > 0) out.push(`- Left out on purpose: ${excluded.map((e) => e.ref).join(", ")}`)
  out.push("")

  for (const s of sections) {
    const refs = [...new Set(sectionRefs(paper, s))].sort(cmp)
    out.push(`### ${s.id} ${s.title} (${s.kind}${s.from ? `, takes ${s.from}` : ""})`, "")
    if (refs.length > 0) out.push(`Uses: ${refs.join(", ")}`, "")
    const text = sectionText(paper, s)
    out.push(text === "" ? "_(not written yet)_" : text, "")
  }
  if (sections.length === 0) out.push("_The outline has no sections yet._", "")

  out.push(
    "## Study records the paper uses",
    "",
    "Text refers to them with markers: `{{cell:alias:P-001#name}}` is a number from a product, `{{cite:alias:S-001}}` a source. The records below hold the values, the decision rules and the verdicts.",
    "",
  )
  const refs = usedRefs(paper)
  for (const ref of refs) {
    const resolved = resolveRef(paper, ref)
    if (!isResolved(resolved)) continue
    const file = pathFromPaper(paper, resolved.study, resolved.registered.file)
    const path = join(resolved.study.validation.study.root, resolved.registered.file)
    out.push(`### ${ref} (${resolved.registered.kind}, ${file})`, "")
    if (resolved.registered.kind === "section") {
      out.push("_A report section; its text is in the paper section that takes it._", "")
      continue
    }
    if (!existsSync(path)) {
      out.push("_The file is missing._", "")
      continue
    }
    const text = readFileSync(path, "utf8")
    out.push(fence("yaml", text.length > RECORD_LIMIT ? `${text.slice(0, RECORD_LIMIT)}\n# ... cut here; read ${file} for the rest` : text), "")
  }
  if (refs.length === 0) out.push("_The paper uses no study object yet._", "")

  out.push("## Your earlier comments", "")
  if (own.some((r) => r.on === on))
    out.push(`You already reviewed ${on}; this is a further pass over the same snapshot. Look for what your comments missed, not for new words for the same points.`, "")
  if (own.length === 0) out.push("_None._")
  for (const r of own) {
    out.push(`- ${r.id} (on ${r.on}, ${r.disposition}): ${r.gist}`)
    if (r.response) out.push(`  - Response: ${oneLine(r.response)}`)
    const items = itemsFor(paper, r.id).filter((x) => x.item.status !== "dropped")
    for (const { revision, item } of items)
      out.push(`  - ${item.status === "done" ? "Changed" : `Planned (${item.status})`}${item.changes.length > 0 ? `: ${item.changes.join(", ")}` : ""} in ${revision.version} (${item.id})`)
    // A comment answered before revisions existed keeps its own list.
    if (items.length === 0 && r.changes.length > 0) out.push(`  - Changed: ${r.changes.join(", ")}${r.resolved_in ? ` in ${r.resolved_in}` : ""}`)
  }
  out.push("")
  return out.join("\n")
}

// ------------------------------------------------------------------ agents

export interface AgentCall {
  command: string
  args: string[]
  /** The prompt on standard input, when the program reads it there. */
  input?: string
  /** The program writes its last message to this file instead of (or as well as) standard output. */
  answerFile?: string
  /** Reads the program's standard output when it is not the answer itself: the answer, and the model that gave it when the program says. */
  read?: (stdout: string) => { answer: string; model?: string }
}

/**
 * Claude Code's JSON result: the answer is `result`, and `modelUsage` names every model the session used.
 * The one with the most output tokens wrote the answer; the others did small tasks of the program's own.
 * Claude Code may run another model than the one asked for (when an organization restricts it), so the record names the one that ran.
 */
export function readClaudeResult(stdout: string): { answer: string; model?: string } {
  let data: unknown
  try {
    data = JSON.parse(stdout)
  } catch {
    return { answer: stdout }
  }
  if (typeof data !== "object" || data === null || typeof (data as { result?: unknown }).result !== "string") return { answer: stdout }
  const { result, modelUsage } = data as { result: string; modelUsage?: Record<string, { outputTokens?: number }> }
  const models = Object.entries(modelUsage ?? {})
    .map(([name, u]) => [name, typeof u?.outputTokens === "number" ? u.outputTokens : 0] as const)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  return models.length > 0 ? { answer: result, model: models[0]![0] } : { answer: result }
}

export interface AgentContext {
  /** The paper root: the program runs there. */
  cwd: string
  /** Folders the program may also read: the studies. */
  dirs: string[]
  prompt: string
  /** Where the prompt was written, for programs that take a short pointer instead of a long argument. */
  promptFile: string
  /** A file the program may write its answer to. */
  answerFile: string
  /** The program to run instead of the default one (`--bin`). */
  bin?: string
  /** The model and the reasoning effort of the reviewer's profile, passed with the program's own flags. */
  model?: string
  effort?: string
}

/** Linux limits one argument to 128 KiB. A longer prompt is passed as a pointer to the prompt file, which the program reads itself. */
const ARG_LIMIT = 100_000
const promptArg = (c: AgentContext) => (Buffer.byteLength(c.prompt) <= ARG_LIMIT ? c.prompt : `Read the file ${c.promptFile} and do what it says. Do not change any file.`)
const addDirs = (flag: string, dirs: string[]) => dirs.flatMap((d) => [flag, d])
const opt = (flag: string, value: string | undefined) => (value === undefined ? [] : [flag, value])

/**
 * The local agent programs Paperflow can run, each in its non-interactive mode and without the right to change files.
 * The flags were checked against Claude Code 2.1, Codex CLI 0.179, GitHub Copilot CLI 1.0, Antigravity (`agy`) and Grok Build.
 */
export const AGENTS = {
  claude: {
    title: "Claude Code",
    call: (c: AgentContext): AgentCall => ({
      command: c.bin ?? "claude",
      args: [
        "-p",
        ...opt("--model", c.model),
        ...opt("--effort", c.effort),
        "--output-format",
        "json",
        "--permission-mode",
        "dontAsk",
        "--no-session-persistence",
        ...addDirs("--add-dir", c.dirs),
        "--allowedTools",
        "Read,Glob,Grep",
      ],
      input: c.prompt,
      read: readClaudeResult,
    }),
  },
  codex: {
    title: "Codex CLI",
    call: (c: AgentContext): AgentCall => ({
      command: c.bin ?? "codex",
      args: [
        "exec",
        ...opt("-m", c.model),
        ...opt("-c", c.effort === undefined ? undefined : `model_reasoning_effort="${c.effort}"`),
        "--sandbox",
        "read-only",
        "--skip-git-repo-check",
        "--ephemeral",
        "--color",
        "never",
        "-C",
        c.cwd,
        "--output-last-message",
        c.answerFile,
        "-",
      ],
      input: c.prompt,
      answerFile: c.answerFile,
    }),
  },
  copilot: {
    title: "GitHub Copilot CLI",
    call: (c: AgentContext): AgentCall => ({
      command: c.bin ?? "copilot",
      args: [
        "-p",
        promptArg(c),
        ...opt("--model", c.model),
        ...opt("--reasoning-effort", c.effort),
        "-s",
        "--no-color",
        "--no-ask-user",
        "--deny-tool",
        "write",
        "--deny-tool",
        "shell",
        ...addDirs("--add-dir", c.dirs),
      ],
    }),
  },
  antigravity: {
    title: "Antigravity CLI (agy)",
    call: (c: AgentContext): AgentCall => ({
      command: c.bin ?? "agy",
      args: ["--mode", "plan", ...opt("--model", c.model), ...opt("--effort", c.effort), ...addDirs("--add-dir", c.dirs), "-p", promptArg(c)],
    }),
  },
  grok: {
    title: "Grok Build",
    call: (c: AgentContext): AgentCall => ({
      command: c.bin ?? "grok",
      args: ["--cwd", c.cwd, ...opt("-m", c.model), ...opt("--reasoning-effort", c.effort), "--permission-mode", "plan", "--output-format", "plain", ...addDirs("--add-dir", c.dirs), "-p"],
      input: c.prompt,
    }),
  },
} satisfies Record<(typeof AI_AGENTS)[number], { title: string; call: (c: AgentContext) => AgentCall }>
export type AgentName = keyof typeof AGENTS
export const AGENT_NAMES = Object.keys(AGENTS) as AgentName[]
export const isAgent = (name: string): name is AgentName => Object.hasOwn(AGENTS, name)

// ------------------------------------------------------------------ answer

const AnswerSchema = z.object({
  comments: z.array(
    z.object({
      /** Ignored: the reviewer is the one that was run. Kept so an answer in the older many-reviewer format still parses. */
      reviewer: z.string().optional(),
      gist: z.string().min(1),
      concerns: z.array(z.string()).default([]),
    }),
  ),
})
export type AnswerComment = z.infer<typeof AnswerSchema>["comments"][number]

/** The JSON object of an answer: the whole text, else the last fenced block that parses, else the text from the first `{` to the last `}`. */
export function parseAnswer(text: string): { comments: AnswerComment[] } | { error: string } {
  const candidates = [text.trim()]
  for (const m of [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)\n\s*```/g)].reverse()) candidates.push(m[1]!.trim())
  const first = text.indexOf("{")
  const last = text.lastIndexOf("}")
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1))
  let problem = "the answer has no JSON object"
  for (const candidate of candidates) {
    let value: unknown
    try {
      value = JSON.parse(candidate)
    } catch {
      continue
    }
    const parsed = AnswerSchema.safeParse(value)
    if (parsed.success) return { comments: parsed.data.comments }
    problem = `the JSON object does not match the answer format: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")}`
  }
  return { error: problem }
}

/** One line, single spaces. */
export const oneLine = (text: string) => text.replace(/\s+/g, " ").trim()

/** The concerns of a comment that exist in the paper (outline sections) or its studies; the rest are returned as dropped. */
export function checkConcerns(paper: PaperRoot, concerns: string[]): { kept: string[]; dropped: string[] } {
  const sections = new Set(activeSections(paper).map((s) => s.id))
  const kept: string[] = []
  const dropped: string[] = []
  for (const raw of concerns) {
    const text = raw.trim()
    const ok = paperSectionId.safeParse(text).success ? sections.has(text) : parseRef(text) !== undefined && isResolved(resolveRef(paper, text))
    if (ok && !kept.includes(text)) kept.push(text)
    else if (!ok) dropped.push(text)
  }
  return { kept, dropped }
}
