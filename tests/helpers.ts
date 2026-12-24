import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import type { TestContext } from "vite-plus/test"

import { EXIT } from "../src/exit-codes.ts"
import { run, type Io } from "../src/main.ts"

/** One issue in the `--json` output of `paperflow validate`. */
export interface Issue {
  code: string
  severity: "error" | "warning"
  /** ID of the object the issue is about, or an empty string when it is about the study as a whole. */
  id: string
  file: string
  message: string
}

export interface Result {
  exit: number
  out: string
  err: string
}

export const FIXTURES_DIR = resolve(import.meta.dirname, "fixtures")

/** The demo study is a sibling repository. CI checks it out next to this one; `PAPERFLOW_DEMO_DIR` overrides the place. */
export const DEMO_DIR = resolve(process.env.PAPERFLOW_DEMO_DIR ?? resolve(import.meta.dirname, "../../paperflow-demo"))

export const demoAvailable = existsSync(resolve(DEMO_DIR, "STUDY.yaml"))

/** CI sets `PAPERFLOW_REQUIRE_DEMO=1`: the demo is then the mandatory acceptance target and a missing demo fails the tests instead of skipping them. */
export const REQUIRE_DEMO = process.env.PAPERFLOW_REQUIRE_DEMO === "1"

/** Whether the tests that need the demo study are skipped: only when it is missing and not required. */
export const shouldSkipDemo = (available: boolean, required: boolean): boolean => !available && !required

export const skipDemo = shouldSkipDemo(demoAvailable, REQUIRE_DEMO)

export function exec(argv: readonly string[]): Result {
  const out: string[] = []
  const err: string[] = []
  const io: Io = { out: (t) => out.push(t), err: (t) => err.push(t) }
  const exit = run(argv, io)
  return { exit, out: out.join(""), err: err.join("") }
}

/**
 * Runs a command. While the command is still only planned, the test is skipped instead of failed,
 * so these tests turn on by themselves as the implementation steps land.
 */
export function execOrSkip(ctx: TestContext, argv: readonly string[]): Result {
  const result = exec(argv)
  if (result.exit === EXIT.INTERNAL && result.err.includes("not implemented")) ctx.skip(`'${argv[0]}' is not implemented yet`)
  return result
}

export function validate(ctx: TestContext, dir: string): Issue[] {
  const result = execOrSkip(ctx, ["validate", dir, "--json", "--no-registry"])
  const parsed = JSON.parse(result.out) as { issues: Issue[] }
  return parsed.issues
}

/** A temporary copy of a fixture that a test may edit. */
export function copyFixture(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), "paperflow-test-"))
  cpSync(join(FIXTURES_DIR, name), dir, { recursive: true })
  return dir
}

/** Writes an established innovation of H-001 into a copy of a fixture, so its decision rule can be frozen. */
export function addInnovation(dir: string): void {
  mkdirSync(join(dir, "innovations"), { recursive: true })
  writeFileSync(
    join(dir, "innovations/I-001.yaml"),
    [
      "id: I-001",
      'schema_version: "1.0"',
      "title: A new check",
      "statement: Nobody has checked the sign of x on this sample.",
      "hypothesis: H-001",
      "type: new",
      'search: [{where: "a library catalogue", query: "sign of x", date: 2026-12-19, by: alice, result: "nothing"}]',
      "assessment: {result: not_done, by: alice, date: 2026-12-19, reasons: The search found no such check.}",
      "",
    ].join("\n"),
  )
}

/** The issues `validate` reports for a study, read from its `--json` output. */
export function issuesOf(dir: string): Issue[] {
  return (JSON.parse(exec(["validate", dir, "--json", "--no-registry"]).out) as { issues: Issue[] }).issues
}

/** Runs git in a folder and returns its trimmed output; fails the test when git fails. */
export function git(dir: string, ...args: string[]): string {
  const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`)
  return r.stdout.trim()
}

/** Makes a folder a Git repository with a committer and no signing, and commits what is in it. */
export function gitInit(dir: string): void {
  git(dir, "init", "-q", "-b", "main")
  for (const [key, value] of [
    ["user.name", "Test Author"],
    ["user.email", "author@example.org"],
    ["commit.gpgsign", "false"],
    ["tag.gpgsign", "false"],
  ] as const)
    git(dir, "config", key, value)
  commitAll(dir, "start")
}

/** Commits every change in the repository. */
export function commitAll(dir: string, message: string): void {
  git(dir, "add", "-A")
  git(dir, "commit", "-q", "--allow-empty", "-m", message)
}
