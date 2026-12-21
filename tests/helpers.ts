import { existsSync } from "node:fs"
import { resolve } from "node:path"
import type { TestContext } from "vite-plus/test"

import { EXIT } from "../src/exit-codes.ts"
import { run, type Io } from "../src/main.ts"

/** One issue in the `--json` output of `paperflow validate` (docs/decisions.md, section 3.1). */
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
