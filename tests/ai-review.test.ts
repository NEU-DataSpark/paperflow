import { appendFileSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"
import { parse, stringify } from "yaml"

import { AGENT_NAMES, AGENTS, parseAnswer, readClaudeResult } from "../src/ai-review.ts"
import type { AgentEnv } from "../src/commands/ai-review.ts"
import { EXIT } from "../src/exit-codes.ts"
import { run, type Io } from "../src/main.ts"
import { realViewerEnv } from "../src/commands/viewer.ts"
import { exec, FIXTURES_DIR } from "./helpers.ts"

interface Call {
  command: string
  args: readonly string[]
  cwd: string
  input?: string
}

type Reply = string | { status?: number | null; error?: string }

/** A fake agent: it records each call and answers with the given text, or fails; a function answers by program. */
function fakeAgent(answer: Reply | ((command: string) => Reply)): { env: AgentEnv; calls: Call[] } {
  const calls: Call[] = []
  const env: AgentEnv = {
    spawn: (command, args, { cwd, input }) => {
      calls.push({ command, args, cwd, input })
      const reply = typeof answer === "function" ? answer(command) : answer
      return typeof reply === "string" ? { status: 0, stdout: reply } : { status: reply.status ?? null, stdout: "", error: reply.error }
    },
  }
  return { env, calls }
}

function pf(argv: string[], env?: AgentEnv): { exit: number; out: string; err: string } {
  const out: string[] = []
  const err: string[] = []
  const io: Io = { out: (t) => out.push(t), err: (t) => err.push(t) }
  const exit = env ? run(argv, io, realViewerEnv, env) : run(argv, io)
  return { exit, out: out.join(""), err: err.join("") }
}

/** The AI reviewers of the fixture team: two profiles of the same program, and two other programs. */
const AI_REVIEWERS = `ai_reviewers:
  - {id: claude-skeptic, name: Claude as a hostile referee, agent: claude, model: opus, effort: high, persona: skeptic, max: 3}
  - id: claude-novice
    agent: claude
    persona: clarity
    brief: Read it as a first-year student would.
  - {id: codex-referee, agent: codex, model: gpt-6.2-sol, effort: high, persona: referee}
  - {id: agy-referee, agent: antigravity, model: gemini-helium-high, persona: referee}
`

/** A paper with one own-text section over a copy of the minimal study, whose team has AI reviewers, snapshotted as v1. */
function build(): { paper: string; study: string; reviews: () => Record<string, unknown>[] } {
  const root = mkdtempSync(join(tmpdir(), "paperflow-ai-review-"))
  const study = join(root, "study-s")
  cpSync(join(FIXTURES_DIR, "valid-minimal"), study, { recursive: true })
  appendFileSync(join(study, "TEAM.yaml"), AI_REVIEWERS)
  const paper = join(root, "paper")
  expect(exec(["paper", "init", paper, "--name", "demo-paper", "--title", "A demo", "--claim", "x is positive.", "--study", "s=../study-s"]).exit).toBe(EXIT.OK)
  const write = (file: string, value: unknown) => writeFileSync(join(paper, file), stringify(value, { lineWidth: 0 }))
  write("scope.yaml", { schema_version: "1.0", main_claim: "x is positive.", selected: [{ ref: "s:H-001", role: "result" }], excluded: [] })
  write("outline.yaml", { schema_version: "1.0", sections: [{ id: "PS-1", title: "Results", kind: "results", text: "text.md#ps-1", answers: ["s:H-001"], uses: ["s:P-001"] }] })
  writeFileSync(join(paper, "text.md"), "## ps-1\n\nThe value is {{cell:s:P-001#a@v}} for the sample.\n")
  expect(exec(["paper", "snapshot", paper]).exit).toBe(EXIT.OK)
  const reviews = () =>
    existsSync(join(paper, "reviews"))
      ? readdirSync(join(paper, "reviews"))
          .filter((f) => f.endsWith(".yaml"))
          .sort()
          .map((f) => parse(readFileSync(join(paper, "reviews", f), "utf8")) as Record<string, unknown>)
      : []
  return { paper, study, reviews }
}

const ANSWER = JSON.stringify({
  comments: [
    { gist: "The claim is wider\nthan the verdict.", concerns: ["PS-1", "s:H-001", "s:H-999", "PS-9"] },
    { gist: "No interval is given for the value.", concerns: ["s:P-001"] },
  ],
})
const answer = (gist: string) => JSON.stringify({ comments: [{ gist, concerns: ["PS-1"] }] })

describe("AI reviewers in the team file", () => {
  it("are listed by paperflow team and checked: one ID each, and a persona or a brief", () => {
    const b = build()
    const team = pf(["team", b.study])
    expect(team.out).toContain("AI reviewers: 4")
    expect(team.out).toContain("codex-referee  codex gpt-6.2-sol high  referee")
    expect(team.out).toContain("claude-novice  claude  clarity + brief")
    expect(pf(["validate", b.study, "--json"]).exit).toBe(EXIT.OK)

    appendFileSync(join(b.study, "TEAM.yaml"), "  - {id: alice, agent: grok, persona: methods}\n  - {id: no-role, agent: copilot}\n")
    const issues = (JSON.parse(pf(["validate", b.study, "--json"]).out) as { issues: { code: string; message: string }[] }).issues
    expect(issues.find((i) => i.code === "E-SCHEMA")?.message).toContain("a persona, a brief or both")
    writeFileSync(join(b.study, "TEAM.yaml"), readFileSync(join(b.study, "TEAM.yaml"), "utf8").replace("  - {id: no-role, agent: copilot}\n", ""))
    const dup = (JSON.parse(pf(["validate", b.study, "--json"]).out) as { issues: { code: string; message: string }[] }).issues
    expect(dup.find((i) => i.code === "E-TEAM")?.message).toContain("alice is declared twice")
  })

  it("are listed for the paper with their profiles and whether each reviewed the latest snapshot", () => {
    const b = build()
    writeFileSync(join(b.paper, "a.json"), ANSWER)
    expect(pf(["paper", "ai-review", "import", join(b.paper, "a.json"), b.paper, "--reviewer", "codex-referee"]).exit).toBe(EXIT.OK)
    const list = pf(["paper", "ai-review", "list", b.paper])
    expect(list.out).toContain("(latest snapshot v1)")
    expect(list.out).toContain("codex-referee  codex gpt-6.2-sol high, referee  reviewed v1 (2)")
    expect(list.out).toContain("agy-referee  antigravity gemini-helium-high, referee  not yet on v1")
    const out = JSON.parse(pf(["paper", "ai-review", "list", b.paper, "--json"]).out) as { reviewers: { id: string; onLatest: string[]; file: string }[] }
    expect(out.reviewers.map((r) => r.id)).toEqual(["agy-referee", "claude-novice", "claude-skeptic", "codex-referee"])
    expect(out.reviewers.find((r) => r.id === "codex-referee")).toMatchObject({ onLatest: ["V-001", "V-002"], file: "../study-s/TEAM.yaml" })
  })
})

describe("paper ai-review prompt", () => {
  it("needs a snapshot that is still the paper", () => {
    const root = mkdtempSync(join(tmpdir(), "paperflow-ai-review-"))
    cpSync(join(FIXTURES_DIR, "valid-minimal"), join(root, "study-s"), { recursive: true })
    expect(exec(["paper", "init", join(root, "paper"), "--study", "s=../study-s", "--claim", "c"]).exit).toBe(EXIT.OK)
    const r = pf(["paper", "ai-review", "prompt", join(root, "paper"), "--reviewer", "x"])
    expect(r.exit).toBe(EXIT.FAILED)
    expect(r.err).toContain("paperflow paper snapshot")

    const b = build()
    writeFileSync(join(b.paper, "text.md"), "## ps-1\n\nChanged.\n")
    const changed = pf(["paper", "ai-review", "prompt", b.paper, "--reviewer", "claude-skeptic"])
    expect(changed.exit).toBe(EXIT.FAILED)
    expect(changed.err).toContain("changed since v1 (PS-1)")
  })

  it("is only written for one named reviewer", () => {
    const b = build()
    const none = pf(["paper", "ai-review", "prompt", b.paper])
    expect(none.exit).toBe(EXIT.USAGE)
    expect(none.err).toContain("name the AI reviewer with --reviewer <id>; the paper's teams define agy-referee, claude-novice, claude-skeptic, codex-referee")
    expect(pf(["paper", "ai-review", "prompt", b.paper, "--reviewer", "nobody"]).err).toContain("nobody is not an AI reviewer")
    expect(pf(["paper", "ai-review", "prompt", b.paper, "--reviewer", "claude-skeptic", "--reviewer", "codex-referee"]).exit).toBe(EXIT.USAGE)
  })

  it("writes a deterministic prompt with the reviewer's role and brief, the sections and the records", () => {
    const b = build()
    const first = pf(["paper", "ai-review", "prompt", b.paper, "--reviewer", "claude-skeptic"])
    expect(first.exit).toBe(EXIT.OK)
    expect(pf(["paper", "ai-review", "prompt", b.paper, "--reviewer", "claude-skeptic"]).out).toBe(first.out)
    expect(first.out).toContain('"A demo" (snapshot v1)')
    expect(first.out).toContain("You are one reviewer of this paper, reviewing it alone")
    expect(first.out).toContain("A hostile but fair referee.")
    expect(first.out).toContain("### PS-1 Results (results)")
    expect(first.out).toContain("The value is {{cell:s:P-001#a@v}}")
    expect(first.out).toMatch(/### s:H-001 \(hypothesis, \.\.\/study-s\//)
    expect(first.out).toContain("At most 3 comments, the most important first")
    expect(first.out).toContain("## Your earlier comments\n\n_None._")
    const novice = pf(["paper", "ai-review", "prompt", b.paper, "--reviewer", "claude-novice"]).out
    expect(novice).toContain("A careful reader outside the field.")
    expect(novice).toContain("Read it as a first-year student would.")
    expect(novice).toContain("At most 5 comments")
  })

  it("shows a reviewer only its own earlier comments, never another reviewer's or a person's", () => {
    const b = build()
    writeFileSync(join(b.paper, "a.json"), answer("The sample is too small."))
    expect(pf(["paper", "ai-review", "import", join(b.paper, "a.json"), b.paper, "--reviewer", "claude-skeptic"]).exit).toBe(EXIT.OK)
    expect(pf(["paper", "new", "review", b.paper, "--on", "v1", "--label", "R1", "--gist", "A person's comment."]).exit).toBe(EXIT.OK)
    const other = pf(["paper", "ai-review", "prompt", b.paper, "--reviewer", "codex-referee"]).out
    expect(other).not.toContain("The sample is too small.")
    expect(other).not.toContain("A person's comment.")
    expect(other).toContain("## Your earlier comments\n\n_None._")
    // The same reviewer reviewed v1 already: nothing to do, unless --again, which shows its own comments as a further pass.
    expect(pf(["paper", "ai-review", "prompt", b.paper, "--reviewer", "claude-skeptic"]).out).toContain("claude-skeptic already reviewed v1 (V-001); pass --again")
    const again = pf(["paper", "ai-review", "prompt", b.paper, "--reviewer", "claude-skeptic", "--again"]).out
    expect(again).toContain("You already reviewed v1; this is a further pass")
    expect(again).toContain("- V-001 (on v1, pending): The sample is too small.")
    expect(again).not.toContain("A person's comment.")
  })
})

describe("paper ai-review import", () => {
  it("records each comment as a pending AI review of the named reviewer and keeps only concerns that exist", () => {
    const b = build()
    const file = join(b.paper, "answer.txt")
    writeFileSync(file, `Sure.\n\n\`\`\`json\n${ANSWER}\n\`\`\`\n`)
    const r = pf(["paper", "ai-review", "import", file, b.paper, "--reviewer", "claude-skeptic", "--agent", "claude", "--json"])
    expect(r.exit, r.err).toBe(EXIT.OK)
    const out = JSON.parse(r.out) as { recorded: { id: string; dropped: string[] }[] }
    expect(out.recorded.map((c) => c.id)).toEqual(["V-001", "V-002"])
    expect(out.recorded[0]!.dropped).toEqual(["s:H-999", "PS-9"])
    // Run with the reviewer's own program, so its model and effort are recorded too.
    expect(b.reviews()[0]).toEqual({
      id: "V-001",
      schema_version: "1.0",
      on: "v1",
      label: "claude-skeptic",
      reviewer: "ai",
      agent: "claude",
      model: "opus",
      effort: "high",
      gist: "The claim is wider than the verdict.",
      concerns: ["PS-1", "s:H-001"],
      disposition: "pending",
    })

    // The reviewer reviewed v1: the same answer again records nothing.
    const again = pf(["paper", "ai-review", "import", file, b.paper, "--reviewer", "claude-skeptic", "--json"])
    expect(JSON.parse(again.out)).toMatchObject({ alreadyReviewed: ["V-001", "V-002"], recorded: [] })
    // With --again a gist it already recorded is still skipped.
    const forced = JSON.parse(pf(["paper", "ai-review", "import", file, b.paper, "--reviewer", "claude-skeptic", "--again", "--json"]).out) as { recorded: unknown[]; skipped: unknown[] }
    expect(forced.recorded).toEqual([])
    expect(forced.skipped).toHaveLength(2)
    // Another reviewer may make the same point: reviewers are independent.
    const manual = JSON.parse(pf(["paper", "ai-review", "import", file, b.paper, "--reviewer", "codex-referee", "--json"]).out) as { recorded: unknown[] }
    expect(manual.recorded).toHaveLength(2)
    expect(b.reviews()[2]).toMatchObject({ label: "codex-referee", agent: "manual" })
    expect(b.reviews()[2]!.model).toBeUndefined()

    // The comments are ordinary review records: they validate, block the export while pending and are counted apart in the status.
    const validate = JSON.parse(exec(["paper", "validate", b.paper, "--json"]).out) as { issues: { code: string; message: string }[] }
    expect(validate.issues.filter((i) => i.code === "E-SCHEMA" || i.code === "E-REF")).toEqual([])
    expect(validate.issues.find((i) => i.code === "W-REVIEW-PENDING")?.message).toContain("AI reviewer")
    expect(exec(["paper", "export", b.paper]).exit).toBe(EXIT.FAILED)
    const status = JSON.parse(exec(["paper", "status", b.paper, "--json"]).out) as { aiReviews: Record<string, number> }
    expect(status.aiReviews).toMatchObject({ total: 4, pending: 4 })
  })

  it("writes nothing with --dry-run and refuses an answer without the JSON object", () => {
    const b = build()
    const file = join(b.paper, "answer.txt")
    writeFileSync(file, ANSWER)
    expect(pf(["paper", "ai-review", "import", file, b.paper, "--reviewer", "agy-referee", "--dry-run"]).out).toContain("agy-referee: would record 2")
    expect(b.reviews()).toEqual([])
    writeFileSync(file, "I found nothing worth saying.")
    const r = pf(["paper", "ai-review", "import", file, b.paper, "--reviewer", "agy-referee"])
    expect(r.exit).toBe(EXIT.FAILED)
    expect(r.err).toContain("no JSON object")
    expect(pf(["paper", "ai-review", "import", file, b.paper]).exit).toBe(EXIT.USAGE)
  })
})

describe("paper ai-review run", () => {
  it("runs each named reviewer alone, with its own program, model, effort and prompt", () => {
    const b = build()
    const fake = fakeAgent((command) => (command === "codex" ? answer("Codex: the control is missing.") : answer("Gemini: the method is not described.")))
    const r = pf(["paper", "ai-review", "run", b.paper, "--reviewer", "codex-referee", "--reviewer", "agy-referee"], fake.env)
    expect(r.exit, r.err).toBe(EXIT.OK)
    expect(fake.calls.map((c) => c.command)).toEqual(["codex", "agy"])
    const [codex, agy] = fake.calls
    expect(codex!.cwd).toBe(b.paper)
    expect(codex!.args).toEqual(expect.arrayContaining(["exec", "-m", "gpt-6.2-sol", "-c", 'model_reasoning_effort="high"', "--sandbox", "read-only"]))
    expect(codex!.input).toContain("A referee for the venue.")
    expect(agy!.args).toEqual(expect.arrayContaining(["--mode", "plan", "--model", "gemini-helium-high"]))
    expect(agy!.args).not.toContain("--effort")
    // The second reviewer never sees what the first wrote in the same run.
    expect(agy!.args.join(" ")).not.toContain("Codex: the control is missing.")
    expect(b.reviews().map((v) => [v.label, v.agent, v.model, v.gist])).toEqual([
      ["codex-referee", "codex", "gpt-6.2-sol", "Codex: the control is missing."],
      ["agy-referee", "antigravity", "gemini-helium-high", "Gemini: the method is not described."],
    ])
    expect(r.out).toContain("codex-referee: recorded 1 comment on v1 from codex")
    expect(existsSync(join(b.paper, ".paperflow/ai-review/v1-codex-referee-prompt.md"))).toBe(true)
    expect(readFileSync(join(b.paper, ".paperflow/ai-review/v1-agy-referee-answer.txt"), "utf8")).toContain("Gemini")
  })

  it("lets the same program play two reviewers with different profiles", () => {
    const b = build()
    const fake = fakeAgent(answer("A point."))
    expect(pf(["paper", "ai-review", "run", b.paper, "--reviewer", "claude-skeptic", "--reviewer", "claude-novice"], fake.env).exit).toBe(EXIT.OK)
    const [skeptic, novice] = fake.calls
    expect(skeptic!.args).toEqual(expect.arrayContaining(["--model", "opus", "--effort", "high", "--permission-mode", "dontAsk", "--allowedTools", "Read,Glob,Grep"]))
    expect(novice!.args).not.toContain("--model")
    expect(novice!.input).toContain("Read it as a first-year student would.")
    expect(skeptic!.input).not.toContain("first-year student")
    // The same gist from two reviewers is two comments.
    expect(b.reviews().map((v) => v.label)).toEqual(["claude-skeptic", "claude-novice"])
  })

  it("records the model Claude Code really ran when it is not the one the profile asked for", () => {
    const b = build()
    const result = (text: string, usage: Record<string, number>) =>
      JSON.stringify({ type: "result", result: text, modelUsage: Object.fromEntries(Object.entries(usage).map(([m, n]) => [m, { outputTokens: n }])) })
    const fake = fakeAgent(result(answer("A swapped point."), { "claude-haiku-5-5": 40, "claude-opus-5-5": 900 }))
    const r = pf(["paper", "ai-review", "run", b.paper, "--reviewer", "claude-skeptic", "--reviewer", "claude-novice", "--json"], fake.env)
    expect(r.exit, r.err).toBe(EXIT.OK)
    expect(fake.calls[0]!.args).toEqual(expect.arrayContaining(["--output-format", "json"]))
    // claude-skeptic asked for opus and got an opus model: the profile's name stays. claude-novice asked for none: the one that ran is named.
    expect(b.reviews().map((v) => [v.label, v.model])).toEqual([
      ["claude-skeptic", "opus"],
      ["claude-novice", "claude-opus-5-5"],
    ])
    const out = JSON.parse(r.out) as { reviews: { reviewer: string; model?: string; requestedModel?: string }[] }
    expect(out.reviews.map((x) => [x.reviewer, x.model, x.requestedModel])).toEqual([
      ["claude-skeptic", "opus", undefined],
      ["claude-novice", "claude-opus-5-5", undefined],
    ])

    const c = build()
    appendFileSync(join(c.study, "TEAM.yaml"), "  - {id: claude-sonnet, agent: claude, model: sonnet, effort: max, persona: skeptic}\n")
    const swapped = fakeAgent(result(answer("Another point."), { "claude-opus-5-5": 900 }))
    const t = pf(["paper", "ai-review", "run", c.paper, "--reviewer", "claude-sonnet"], swapped.env)
    expect(t.exit, t.err).toBe(EXIT.OK)
    expect(t.err).toContain("claude-sonnet asked for model sonnet, but Claude Code ran claude-opus-5-5")
    expect(c.reviews().map((v) => [v.label, v.model, v.effort])).toEqual([["claude-sonnet", "claude-opus-5-5", "max"]])
  })

  it("reviews a snapshot once per reviewer: a second run runs nothing, --again runs once more", () => {
    const b = build()
    expect(pf(["paper", "ai-review", "run", b.paper, "--reviewer", "codex-referee"], fakeAgent(answer("First.")).env).exit).toBe(EXIT.OK)
    const second = fakeAgent(answer("Second."))
    const r = pf(["paper", "ai-review", "run", b.paper, "--reviewer", "codex-referee"], second.env)
    expect(r.exit).toBe(EXIT.OK)
    expect(second.calls).toEqual([])
    expect(r.out).toContain("codex-referee already reviewed v1 (V-001)")
    expect(r.out).toContain("Nothing to do.")
    // A reviewer that has not reviewed v1 still runs.
    const mixed = fakeAgent(answer("Gemini."))
    expect(pf(["paper", "ai-review", "run", b.paper, "--reviewer", "codex-referee", "--reviewer", "agy-referee"], mixed.env).exit).toBe(EXIT.OK)
    expect(mixed.calls.map((c) => c.command)).toEqual(["agy"])

    const again = fakeAgent(answer("Second."))
    expect(pf(["paper", "ai-review", "run", b.paper, "--reviewer", "codex-referee", "--again"], again.env).exit).toBe(EXIT.OK)
    expect(again.calls[0]!.input).toContain("You already reviewed v1; this is a further pass")
    expect(again.calls[0]!.input).toContain("- V-001 (on v1, pending): First.")
    expect(again.calls[0]!.input).not.toContain("Gemini.")
    expect(b.reviews().map((v) => v.gist)).toEqual(["First.", "Gemini.", "Second."])
  })

  it("reviews a new snapshot again and asks whether its answered comments are really fixed", () => {
    const b = build()
    expect(pf(["paper", "ai-review", "run", b.paper, "--reviewer", "claude-skeptic"], fakeAgent(ANSWER).env).exit).toBe(EXIT.OK)
    const v1 = join(b.paper, "reviews", "V-001.yaml")
    writeFileSync(v1, stringify({ ...parse(readFileSync(v1, "utf8")), disposition: "addressed", response: "Narrowed the claim to the sample." }, { lineWidth: 0 }))
    writeFileSync(join(b.paper, "text.md"), "## ps-1\n\nFor this sample only, the value is {{cell:s:P-001#a@v}}.\n")
    expect(exec(["paper", "new", "revision", b.paper]).exit).toBe(EXIT.OK)
    expect(exec(["paper", "new", "item", b.paper, "--comment", "V-001", "--reason", "Narrow the claim to the sample.", "--visibility", "public"]).exit).toBe(EXIT.OK)
    expect(exec(["paper", "item", "A-1", b.paper, "--change", "PS-1", "--status", "done"]).exit).toBe(EXIT.OK)
    expect(exec(["paper", "snapshot", b.paper]).exit).toBe(EXIT.OK)

    const agent = fakeAgent(JSON.stringify({ comments: [] }))
    const r = pf(["paper", "ai-review", "run", b.paper, "--reviewer", "claude-skeptic"], agent.env)
    expect(r.exit, r.err).toBe(EXIT.OK)
    const prompt = agent.calls[0]!.input!
    expect(prompt).toContain("(snapshot v2)")
    expect(prompt).toContain("Check against the text of v2 whether the change really fixes it")
    expect(prompt).toContain("  - Response: Narrowed the claim to the sample.")
    expect(prompt).toContain("  - Changed: PS-1 in v2 (A-1)")
    expect(prompt).not.toContain("further pass")
  })

  it("prints each reviewer's command with --dry-run, runs nothing and records nothing", () => {
    const b = build()
    const fake = fakeAgent(ANSWER)
    const r = pf(["paper", "ai-review", "run", b.paper, "--reviewer", "codex-referee", "--reviewer", "agy-referee", "--dry-run", "--json"], fake.env)
    expect(r.exit).toBe(EXIT.OK)
    expect(fake.calls).toEqual([])
    const out = JSON.parse(r.out) as { reviews: { reviewer: string; status: string; command: string; args: string[] }[] }
    expect(out.reviews.map((x) => [x.reviewer, x.status, x.command])).toEqual([
      ["codex-referee", "dry-run", "codex"],
      ["agy-referee", "dry-run", "agy"],
    ])
    expect(out.reviews[1]!.args).toContain("<prompt>")
    expect(b.reviews()).toEqual([])
  })

  it("needs named reviewers, keeps the others' comments when one fails, and says what to do", () => {
    const b = build()
    expect(pf(["paper", "ai-review", "run", b.paper], fakeAgent(ANSWER).env).exit).toBe(EXIT.USAGE)
    expect(pf(["paper", "ai-review", "run", b.paper, "--reviewer", "codex-referee", "--reviewer", "agy-referee", "--bin", "/x"], fakeAgent(ANSWER).env).exit).toBe(EXIT.USAGE)
    const r = pf(["paper", "ai-review", "run", b.paper, "--reviewer", "agy-referee", "--reviewer", "codex-referee"], fakeAgent((c) => (c === "agy" ? { error: "not found" } : ANSWER)).env)
    expect(r.exit).toBe(EXIT.FAILED)
    expect(r.err).toContain("agy-referee: agy is not installed or not on PATH")
    expect(r.err).toContain("paperflow paper ai-review prompt")
    expect(b.reviews().map((v) => v.label)).toEqual(["codex-referee", "codex-referee"])
    const failing = pf(["paper", "ai-review", "run", b.paper, "--reviewer", "claude-novice"], fakeAgent({ status: 2 }).env)
    expect(failing.exit).toBe(EXIT.FAILED)
    expect(failing.err).toContain("nothing was recorded")
    const bin = fakeAgent(ANSWER)
    expect(pf(["paper", "ai-review", "run", b.paper, "--reviewer", "agy-referee", "--bin", "/opt/agy/bin/agy"], bin.env).exit).toBe(EXIT.OK)
    expect(bin.calls[0]!.command).toBe("/opt/agy/bin/agy")
  })
})

describe("ai-review building blocks", () => {
  it("gives every agent a non-interactive call that cannot change files, with the profile's model and effort", () => {
    const context = { cwd: "/p", dirs: ["/s"], prompt: "PROMPT", promptFile: "/p/.paperflow/ai-review/v1-r-prompt.md", answerFile: "/p/a.txt" }
    const calls = Object.fromEntries(AGENT_NAMES.map((name) => [name, AGENTS[name].call(context)]))
    expect(calls.claude!.args).toContain("dontAsk")
    expect(calls.codex!.args).toEqual(expect.arrayContaining(["--sandbox", "read-only"]))
    expect(calls.copilot!.args).toEqual(expect.arrayContaining(["--deny-tool", "write", "--deny-tool", "shell"]))
    expect(calls.antigravity!.args).toEqual(expect.arrayContaining(["--mode", "plan"]))
    expect(calls.grok!.args).toEqual(expect.arrayContaining(["--permission-mode", "plan"]))
    for (const call of Object.values(calls)) expect(call.args).not.toContain("--model")
    const tuned = Object.fromEntries(AGENT_NAMES.map((name) => [name, AGENTS[name].call({ ...context, model: "m1", effort: "max" }).args.join(" ")]))
    expect(tuned.claude).toContain("--model m1 --effort max")
    expect(tuned.codex).toContain('-m m1 -c model_reasoning_effort="max"')
    expect(tuned.copilot).toContain("--model m1 --reasoning-effort max")
    expect(tuned.antigravity).toContain("--model m1 --effort max")
    expect(tuned.grok).toContain("-m m1 --reasoning-effort max")
    // A prompt too long for one argument is passed as a pointer to the prompt file.
    const long = AGENTS.copilot.call({ ...context, prompt: "x".repeat(200_000) })
    expect(long.args[1]).toContain(context.promptFile)
  })

  it("reads Claude Code's JSON result and the model that wrote it, or takes plain text as the answer", () => {
    expect(readClaudeResult('{"result":"ok","modelUsage":{"b":{"outputTokens":1},"a":{"outputTokens":5}}}')).toEqual({ answer: "ok", model: "a" })
    expect(readClaudeResult('{"result":"ok"}')).toEqual({ answer: "ok" })
    expect(readClaudeResult("not json")).toEqual({ answer: "not json" })
    expect(readClaudeResult('{"other":1}')).toEqual({ answer: '{"other":1}' })
  })

  it("reads the answer object from plain JSON, a fenced block or surrounding text", () => {
    expect(parseAnswer(ANSWER)).toMatchObject({ comments: [{ gist: "The claim is wider\nthan the verdict." }, {}] })
    expect(parseAnswer(`Here:\n\`\`\`\n${ANSWER}\n\`\`\``)).toMatchObject({ comments: [{}, {}] })
    expect(parseAnswer(`Result ${ANSWER} done`)).toMatchObject({ comments: [{}, {}] })
    expect(parseAnswer('{"comments":[{"reviewer":"skeptic","gist":"x"}]}')).toMatchObject({ comments: [{ gist: "x", concerns: [] }] })
    expect(parseAnswer('{"comments":[{"concerns":[]}]}')).toMatchObject({ error: expect.stringContaining("gist") })
  })

  it("records a single AI comment by hand with paper new review --reviewer ai", () => {
    const b = build()
    expect(pf(["paper", "new", "review", b.paper, "--on", "v1", "--label", "AI-1", "--gist", "g", "--agent", "claude"]).exit).toBe(EXIT.USAGE)
    expect(pf(["paper", "new", "review", b.paper, "--on", "v1", "--label", "AI-1", "--gist", "g", "--reviewer", "ai", "--agent", "claude"]).exit).toBe(EXIT.OK)
    expect(b.reviews()[0]).toMatchObject({ reviewer: "ai", agent: "claude", label: "AI-1" })
    expect(pf(["paper", "new", "review", b.paper, "--on", "v1", "--label", "R1", "--gist", "h"]).exit).toBe(EXIT.OK)
    expect(b.reviews()[1]!.reviewer).toBeUndefined()
  })
})
