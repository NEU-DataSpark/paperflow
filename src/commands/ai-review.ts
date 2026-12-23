import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import { stringify } from "yaml"

import { AGENTS, buildPrompt, checkConcerns, oneLine, ownComments, parseAnswer, type AgentCall } from "../ai-review.ts"
import { EXIT, type ExitCode } from "../exit-codes.ts"
import type { Io } from "../io.ts"
import { loadPaper, type PaperRoot } from "../paper.ts"
import { changedSections } from "../paper-validate.ts"
import type { AiReviewer } from "../schema.ts"
import { listIds } from "./paper.ts"

export interface AiReviewOptions {
  json?: boolean
  /** The AI reviewers to call, by their ID in the team file. */
  reviewer?: string[]
  out?: string
  agent?: string
  bin?: string
  timeout?: string
  dryRun?: boolean
  again?: boolean
}

export interface SpawnResult {
  /** Exit status, or null when the program could not be started or was stopped. */
  status: number | null
  stdout: string
  /** Set when the program could not be started (for example it is not installed) or ran out of time. */
  error?: string
}

/** What the command takes from the machine. Tests replace it, so no real agent is run. */
export interface AgentEnv {
  /** Run a program in a folder and wait. Its standard error goes to the terminal, so the person sees its progress. */
  spawn: (command: string, args: readonly string[], options: { cwd: string; input?: string; timeoutMs: number }) => SpawnResult
}

export const realAgentEnv: AgentEnv = {
  spawn: (command, args, { cwd, input, timeoutMs }) => {
    const r = spawnSync(command, [...args], {
      cwd,
      input,
      encoding: "utf8",
      stdio: [input === undefined ? "ignore" : "pipe", "pipe", "inherit"],
      timeout: timeoutMs,
      maxBuffer: 64 * 1024 * 1024,
    })
    const error = r.error
      ? (r.error as NodeJS.ErrnoException).code === "ENOENT"
        ? "not found"
        : (r.error as NodeJS.ErrnoException).code === "ETIMEDOUT"
          ? "ran out of time"
          : r.error.message
      : undefined
    return { status: r.status, stdout: r.stdout ?? "", error }
  },
}

const json = (io: Io, value: unknown) => io.out(`${JSON.stringify(value, null, 2)}\n`)
const usage = (io: Io, message: string): ExitCode => {
  io.err(`paperflow: ${message}\n`)
  return EXIT.USAGE
}
const failed = (io: Io, message: string): ExitCode => {
  io.err(`paperflow: ${message}\n`)
  return EXIT.FAILED
}

/** The working files of a run: the prompt and the raw answer of each reviewer. They live in `.paperflow/`, which a paper does not commit. */
const workDir = (paper: PaperRoot) => join(paper.root, ".paperflow", "ai-review")

/** An AI reviewer and the team file that defines it, relative to the paper root. */
interface Defined {
  reviewer: AiReviewer
  file: string
}

/**
 * The AI reviewers the paper may call: those in the team files of its studies. Studies that share a team file define its reviewers once;
 * an ID that two different team files define is ambiguous and cannot be called.
 */
export function paperAiReviewers(paper: PaperRoot): { reviewers: Map<string, Defined>; ambiguous: Map<string, string[]> } {
  const reviewers = new Map<string, Defined>()
  const ambiguous = new Map<string, string[]>()
  const files = new Set<string>()
  for (const study of [...paper.studies.values()].flatMap((st) => (st.validation ? [st.validation.study] : []))) {
    if (!study.team) continue
    const abs = resolve(study.root, study.team.file)
    if (files.has(abs)) continue
    files.add(abs)
    const file = relative(paper.root, abs)
    for (const reviewer of study.team.data.ai_reviewers) {
      const known = reviewers.get(reviewer.id)
      if (known) ambiguous.set(reviewer.id, [...(ambiguous.get(reviewer.id) ?? [known.file]), file])
      else reviewers.set(reviewer.id, { reviewer, file })
    }
  }
  for (const id of ambiguous.keys()) reviewers.delete(id)
  return { reviewers, ambiguous }
}

/** One line on a reviewer's profile: `codex gpt-6.2-sol high, referee`. */
const profile = (r: AiReviewer) => `${[r.agent, r.model, r.effort].filter((x) => x !== undefined).join(" ")}, ${r.persona ?? "own brief"}${r.persona && r.brief ? " and brief" : ""}`

interface Setup {
  paper: PaperRoot
  on: string
  again: boolean
}

/** Reads the paper. A review is about the latest snapshot, and only while the paper still is that snapshot. */
function setup(dir: string, o: AiReviewOptions, io: Io): Setup | ExitCode {
  const root = resolve(dir)
  if (!existsSync(join(root, "PAPER.yaml"))) return usage(io, `'${dir}' is not a paper root (no PAPER.yaml)`)
  const paper = loadPaper(root)
  const latest = paper.snapshots.at(-1)
  if (!latest) return failed(io, "the paper has no snapshot; an AI review is about one, so run paperflow paper snapshot first")
  const changed = changedSections(paper)
  if (changed.length > 0) return failed(io, `the paper changed since ${latest.data.version} (${changed.join(", ")}); take a new snapshot so the comments point at the text the reviewers read`)
  return { paper, on: latest.data.version, again: o.again === true }
}

/** The reviewers named with `--reviewer`, in the order given. A reviewer is only called by name, so there is no default. */
function named(s: Setup, o: AiReviewOptions, io: Io, one: boolean): AiReviewer[] | ExitCode {
  const { reviewers, ambiguous } = paperAiReviewers(s.paper)
  const ids = [...new Set(o.reviewer ?? [])]
  const known = [...reviewers.keys()].sort()
  const list = known.length > 0 ? `the paper's teams define ${known.join(", ")}` : "the paper's teams define no AI reviewer; add one under ai_reviewers in the team file (TEAM.yaml)"
  if (ids.length === 0) return usage(io, `name the AI reviewer with --reviewer <id>; ${list}`)
  if (one && ids.length > 1) return usage(io, "this command takes one --reviewer: each reviewer has a prompt of its own")
  const twice = ids.filter((id) => ambiguous.has(id))
  if (twice.length > 0) return usage(io, `${twice.map((id) => `${id} is defined in ${ambiguous.get(id)!.join(" and ")}`).join("; ")}; give each AI reviewer one ID`)
  const unknown = ids.filter((id) => !reviewers.has(id))
  if (unknown.length > 0) return usage(io, `${unknown.join(", ")} ${unknown.length === 1 ? "is not an AI reviewer" : "are not AI reviewers"}; ${list}`)
  return ids.map((id) => reviewers.get(id)!.reviewer)
}

/** The IDs of the comments this reviewer recorded on this snapshot. A reviewer reviews a snapshot once, unless `--again`. */
const doneOn = (s: Setup, reviewer: AiReviewer) =>
  ownComments(s.paper, reviewer.id)
    .filter((r) => r.on === s.on)
    .map((r) => r.id)

const alreadyNote = (s: Setup, reviewer: AiReviewer) =>
  `${reviewer.id} already reviewed ${s.on} (${doneOn(s, reviewer).join(", ")}); pass --again to review it once more with those comments as context, or take a new snapshot after revising`

// -------------------------------------------------------------------- list

/** The AI reviewers the paper may call, with their profiles and whether each reviewed the latest snapshot. */
export function aiReviewListCommand(dir: string, o: AiReviewOptions, io: Io): ExitCode {
  const root = resolve(dir)
  if (!existsSync(join(root, "PAPER.yaml"))) return usage(io, `'${dir}' is not a paper root (no PAPER.yaml)`)
  const paper = loadPaper(root)
  const on = paper.snapshots.at(-1)?.data.version
  const { reviewers, ambiguous } = paperAiReviewers(paper)
  const rows = [...reviewers.values()]
    .sort((a, b) => (a.reviewer.id < b.reviewer.id ? -1 : 1))
    .map(({ reviewer, file }) => {
      const own = ownComments(paper, reviewer.id)
      return { ...reviewer, file, comments: own.length, onLatest: on === undefined ? [] : own.filter((r) => r.on === on).map((r) => r.id) }
    })
  if (o.json) {
    json(io, { latest: on ?? null, reviewers: rows, ambiguous: Object.fromEntries(ambiguous) })
    return EXIT.OK
  }
  if (rows.length === 0 && ambiguous.size === 0) {
    io.out("The paper's teams define no AI reviewer. Add one under ai_reviewers in the team file (TEAM.yaml), for example:\n")
    io.out("ai_reviewers:\n  - {id: codex-referee, agent: codex, model: gpt-6.2-sol, effort: high, persona: referee}\n")
    return EXIT.OK
  }
  io.out(`AI reviewers of the paper${on ? ` (latest snapshot ${on})` : " (no snapshot yet)"}:\n`)
  for (const r of rows) io.out(`  ${r.id}  ${profile(r)}  ${r.onLatest.length > 0 ? `reviewed ${on} (${r.onLatest.length})` : on ? `not yet on ${on}` : ""}${r.name ? `  ${r.name}` : ""}\n`)
  for (const [id, files] of ambiguous) io.out(`  ${id}  defined in ${files.join(" and ")}; cannot be called\n`)
  return EXIT.OK
}

// ------------------------------------------------------------------ prompt

/** Mode 1: write one reviewer's prompt, for the person to run in an agent or chat of their choice and bring the answer back with `import`. */
export function aiReviewPromptCommand(dir: string, o: AiReviewOptions, io: Io): ExitCode {
  const s = setup(dir, o, io)
  if (typeof s === "number") return s
  const list = named(s, o, io, true)
  if (typeof list === "number") return list
  const reviewer = list[0]!
  if (!s.again && doneOn(s, reviewer).length > 0) {
    if (o.json) json(io, { on: s.on, reviewer: reviewer.id, alreadyReviewed: doneOn(s, reviewer) })
    else io.out(`${alreadyNote(s, reviewer)}; nothing to do\n`)
    return EXIT.OK
  }
  const prompt = buildPrompt({ paper: s.paper, on: s.on, reviewer })
  if (o.out !== undefined) {
    const out = resolve(o.out)
    mkdirSync(resolve(out, ".."), { recursive: true })
    writeFileSync(out, prompt)
    if (o.json) json(io, { on: s.on, reviewer: reviewer.id, file: o.out })
    else
      io.out(
        `wrote the prompt of ${reviewer.id} for ${s.on} to ${o.out}\nRun it in an agent or chat, save the JSON answer, then: paperflow paper ai-review import <answer-file> ${relative(process.cwd(), s.paper.root) || "."} --reviewer ${reviewer.id}\n`,
      )
  } else if (o.json) json(io, { on: s.on, reviewer: reviewer.id, prompt })
  else io.out(prompt)
  return EXIT.OK
}

// ------------------------------------------------------------------ record

interface Skipped {
  gist: string
  /** `recorded`: this reviewer already recorded the same gist. */
  why: "recorded"
}

interface Recorded {
  id: string
  gist: string
  concerns: string[]
  dropped: string[]
}

/**
 * Writes the comments of one reviewer's answer as review records (`reviewer: ai`, labelled with its ID, `pending`).
 * A gist this reviewer already recorded is skipped, so recording the same answer twice changes nothing.
 */
function record(s: Setup, reviewer: AiReviewer, agent: string, answer: string, dryRun: boolean, ranModel?: string): { recorded: Recorded[]; skipped: Skipped[] } | { error: string } {
  const parsed = parseAnswer(answer)
  if ("error" in parsed) return parsed
  const seen = new Set(ownComments(s.paper, reviewer.id).map((r) => oneLine(r.gist).toLowerCase()))
  let next = Math.max(0, ...listIds(join(s.paper.root, "reviews"), /^V-(\d+)\.yaml$/)) + 1
  const recorded: Recorded[] = []
  const skipped: Skipped[] = []
  const ran = agent === reviewer.agent
  const model = ranModel ?? reviewer.model
  for (const c of parsed.comments) {
    const gist = oneLine(c.gist)
    if (gist === "") continue
    if (seen.has(gist.toLowerCase())) {
      skipped.push({ gist, why: "recorded" })
      continue
    }
    seen.add(gist.toLowerCase())
    const id = `V-${String(next++).padStart(3, "0")}`
    const { kept, dropped } = checkConcerns(s.paper, c.concerns)
    if (!dryRun) {
      mkdirSync(join(s.paper.root, "reviews"), { recursive: true })
      const data = {
        id,
        schema_version: "1.0",
        on: s.on,
        label: reviewer.id,
        reviewer: "ai",
        agent,
        ...(ran && model ? { model } : {}),
        ...(ran && reviewer.effort ? { effort: reviewer.effort } : {}),
        gist,
        concerns: kept,
        disposition: "pending",
      }
      writeFileSync(join(s.paper.root, "reviews", `${id}.yaml`), stringify(data, { lineWidth: 0 }))
    }
    recorded.push({ id, gist, concerns: kept, dropped })
  }
  return { recorded, skipped }
}

function printRecorded(io: Io, s: Setup, reviewer: AiReviewer, agent: string, dryRun: boolean, result: { recorded: Recorded[]; skipped: Skipped[] }): void {
  const verb = dryRun ? "would record" : "recorded"
  io.out(
    `${reviewer.id}: ${verb} ${result.recorded.length} comment${result.recorded.length === 1 ? "" : "s"} on ${s.on} from ${agent}${result.skipped.length > 0 ? `, skipped ${result.skipped.length} it already recorded` : ""}\n`,
  )
  for (const r of result.recorded) {
    io.out(`  ${r.id}: ${r.gist}${r.concerns.length > 0 ? ` [${r.concerns.join(", ")}]` : ""}\n`)
    if (r.dropped.length > 0) io.out(`    dropped concerns that do not exist: ${r.dropped.join(", ")}\n`)
  }
}

const PENDING_NOTE = "Each comment is pending: decide it with the person (revise-paper Skill), as for a human reviewer.\n"

// ------------------------------------------------------------------ import

/** The second half of mode 1: record the answer the person brought back for one reviewer. `-` reads it from standard input. */
export function aiReviewImportCommand(file: string, dir: string, o: AiReviewOptions, io: Io, readStdin: () => string = () => readFileSync(0, "utf8")): ExitCode {
  const s = setup(dir, o, io)
  if (typeof s === "number") return s
  const list = named(s, o, io, true)
  if (typeof list === "number") return list
  const reviewer = list[0]!
  const agent = o.agent ?? "manual"
  if (!/^[a-z][a-z0-9-]*$/.test(agent)) return usage(io, "--agent names the program that answered in lowercase letters, digits and dashes, like claude or manual")
  if (!s.again && doneOn(s, reviewer).length > 0) {
    if (o.json) json(io, { on: s.on, reviewer: reviewer.id, alreadyReviewed: doneOn(s, reviewer), recorded: [], skipped: [] })
    else io.out(`${alreadyNote(s, reviewer)}; nothing recorded\n`)
    return EXIT.OK
  }
  let answer: string
  try {
    answer = file === "-" ? readStdin() : readFileSync(resolve(file), "utf8")
  } catch (error) {
    return failed(io, `cannot read ${file}: ${(error as Error).message}`)
  }
  const result = record(s, reviewer, agent, answer, o.dryRun === true)
  if ("error" in result) return failed(io, `cannot record the answer: ${result.error}`)
  if (o.json) json(io, { on: s.on, reviewer: reviewer.id, agent, dryRun: o.dryRun === true, recorded: result.recorded, skipped: result.skipped })
  else {
    printRecorded(io, s, reviewer, agent, o.dryRun === true, result)
    if (result.recorded.length > 0 && !o.dryRun) io.out(PENDING_NOTE)
  }
  return EXIT.OK
}

// --------------------------------------------------------------------- run

const shown = (call: AgentCall, prompt: string) => [call.command, ...call.args.map((a) => (a === prompt ? "<prompt>" : /\s/.test(a) ? JSON.stringify(a) : a))].join(" ")

interface RunResult {
  reviewer: string
  agent: string
  model?: string
  /** The model the profile asked for, when the program ran another one. */
  requestedModel?: string
  effort?: string
  status: "recorded" | "already-reviewed" | "failed" | "dry-run"
  alreadyReviewed?: string[]
  recorded?: Recorded[]
  skipped?: Skipped[]
  error?: string
  command?: string
  args?: string[]
  promptFile?: string
  answerFile?: string
}

/**
 * Mode 2: run each named reviewer's agent program with its own prompt, one after the other, and record its answer.
 * The reviewers are independent: each prompt holds only that reviewer's earlier comments, and none sees what another wrote in the same run.
 */
export function aiReviewRunCommand(dir: string, o: AiReviewOptions, io: Io, env: AgentEnv = realAgentEnv): ExitCode {
  const timeout = o.timeout === undefined ? 30 : Number(o.timeout)
  if (!Number.isFinite(timeout) || timeout <= 0) return usage(io, "--timeout is a number of minutes above 0")
  const s = setup(dir, o, io)
  if (typeof s === "number") return s
  const list = named(s, o, io, false)
  if (typeof list === "number") return list
  if (o.bin !== undefined && list.length > 1) return usage(io, "--bin replaces one reviewer's program, so it takes one --reviewer")
  const dirs = [...s.paper.studies.values()].flatMap((st) => (st.validation ? [st.validation.study.root] : [])).sort()
  const work = workDir(s.paper)
  const results: RunResult[] = []

  for (const reviewer of list) {
    const base = { reviewer: reviewer.id, agent: reviewer.agent, ...(reviewer.model ? { model: reviewer.model } : {}), ...(reviewer.effort ? { effort: reviewer.effort } : {}) }
    const done = doneOn(s, reviewer)
    if (!s.again && done.length > 0) {
      results.push({ ...base, status: "already-reviewed", alreadyReviewed: done })
      if (!o.json) io.out(`${alreadyNote(s, reviewer)}\n`)
      continue
    }
    const prompt = buildPrompt({ paper: s.paper, on: s.on, reviewer })
    const promptFile = join(work, `${s.on}-${reviewer.id}-prompt.md`)
    const answerFile = join(work, `${s.on}-${reviewer.id}-answer.txt`)
    const call = AGENTS[reviewer.agent].call({ cwd: s.paper.root, dirs, prompt, promptFile, answerFile, bin: o.bin, model: reviewer.model, effort: reviewer.effort })

    if (o.dryRun) {
      results.push({ ...base, status: "dry-run", command: call.command, args: call.args.map((a) => (a === prompt ? "<prompt>" : a)) })
      if (!o.json) io.out(`${reviewer.id} would run in ${s.paper.root}:\n${shown(call, prompt)}${call.input !== undefined ? " < <prompt>" : ""}\n`)
      continue
    }

    mkdirSync(work, { recursive: true })
    writeFileSync(promptFile, prompt)
    rmSync(answerFile, { force: true })
    const files = { promptFile: relative(s.paper.root, promptFile), answerFile: relative(s.paper.root, answerFile) }
    const fail = (error: string) => {
      results.push({ ...base, status: "failed", error, ...files })
      if (!o.json) io.err(`paperflow: ${reviewer.id}: ${error}\n`)
    }
    if (!o.json) io.err(`paperflow: asking ${AGENTS[reviewer.agent].title} to review ${s.on} as ${reviewer.id} (${profile(reviewer)}); this can take several minutes\n`)
    const r = env.spawn(call.command, call.args, { cwd: s.paper.root, input: call.input, timeoutMs: timeout * 60_000 })
    if (r.error === "not found") {
      fail(`${call.command} is not installed or not on PATH; install ${AGENTS[reviewer.agent].title}, or pass --bin with its path, or use paperflow paper ai-review prompt and run it yourself`)
      continue
    }
    if (r.error) {
      fail(`${call.command} failed: ${r.error}`)
      continue
    }
    if (r.status !== 0) {
      fail(`${call.command} exited with ${r.status}; nothing was recorded`)
      continue
    }
    const raw = call.answerFile && existsSync(call.answerFile) && readFileSync(call.answerFile, "utf8").trim() !== "" ? readFileSync(call.answerFile, "utf8") : r.stdout
    const { answer, model: ranModel } = call.read ? call.read(raw) : { answer: raw }
    if (call.answerFile !== answerFile) writeFileSync(answerFile, answer)
    const swapped = ranModel !== undefined && reviewer.model !== undefined && ranModel !== reviewer.model && !ranModel.includes(reviewer.model)
    const result = record(s, reviewer, reviewer.agent, answer, false, ranModel !== undefined && (swapped || reviewer.model === undefined) ? ranModel : undefined)
    if ("error" in result) {
      fail(`cannot record the answer: ${result.error}. It is kept in ${relative(process.cwd(), answerFile)}; fix it and run paperflow paper ai-review import on it with --reviewer ${reviewer.id}`)
      continue
    }
    const ran = swapped ? { model: ranModel, requestedModel: reviewer.model } : reviewer.model === undefined && ranModel !== undefined ? { model: ranModel } : {}
    results.push({ ...base, ...ran, status: "recorded", ...result, ...files })
    if (!o.json) {
      if (swapped) io.err(`paperflow: ${reviewer.id} asked for model ${reviewer.model}, but ${AGENTS[reviewer.agent].title} ran ${ranModel}; the comments name ${ranModel}\n`)
      printRecorded(io, s, reviewer, reviewer.agent, false, result)
    }
  }

  const anyFailed = results.some((r) => r.status === "failed")
  if (o.json) json(io, { on: s.on, dryRun: o.dryRun === true, reviews: results })
  else {
    if (results.length > 0 && results.every((r) => r.status === "already-reviewed")) io.out("Nothing to do.\n")
    if (results.some((r) => (r.recorded?.length ?? 0) > 0)) io.out(PENDING_NOTE)
  }
  return anyFailed ? EXIT.FAILED : EXIT.OK
}
