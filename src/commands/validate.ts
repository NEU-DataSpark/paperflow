import { EXIT, type ExitCode } from "../exit-codes.ts"
import type { Io } from "../io.ts"
import type { Issue } from "../issues.ts"
import { buildRegistry, writeRegistry } from "../registry.ts"
import { hasErrors, validateStudy } from "../validate.ts"

export interface ValidateOptions {
  json?: boolean
  /** `--no-registry` sets this to false. */
  registry?: boolean
}

export function formatIssue(issue: Issue): string {
  return `${issue.severity === "error" ? "error" : "warning"} ${issue.code}${issue.id ? ` ${issue.id}` : ""} (${issue.file}): ${issue.message}`
}

export function validateCommand(dir: string, options: ValidateOptions, io: Io): ExitCode {
  const result = validateStudy(dir)
  if (options.registry !== false && result.study.config) {
    try {
      writeRegistry(result.study.root, buildRegistry(result))
    } catch (error) {
      io.err(`paperflow: cannot write the registry: ${(error as Error).message}\n`)
    }
  }

  if (options.json) io.out(`${JSON.stringify({ issues: result.issues }, null, 2)}\n`)
  else {
    for (const issue of result.issues) io.out(`${formatIssue(issue)}\n`)
    const errors = result.issues.filter((i) => i.severity === "error").length
    const warnings = result.issues.length - errors
    io.out(`${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}\n`)
  }
  return hasErrors(result.issues) ? EXIT.FAILED : EXIT.OK
}
