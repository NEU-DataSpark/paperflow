import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

import { EXIT, type ExitCode } from "../exit-codes.ts"
import type { Io } from "../io.ts"
import { renderHtml } from "../render.ts"
import { hasErrors, validateStudy } from "../validate.ts"
import { formatIssue } from "./validate.ts"

export interface RenderOptions {
  outDir?: string
  check?: boolean
  json?: boolean
}

/** The file `paperflow render` writes into the output folder. */
export const RENDER_FILE = "index.html"

/**
 * Writes the presentation page of a study. A study with errors is refused: nothing is written, the errors are listed and the exit code is 1,
 * so a page that exists always comes from a study that passed `validate`. It reads the study and never writes into it (no registry cache either).
 */
export function renderCommand(dir: string, options: RenderOptions, io: Io): ExitCode {
  if (options.outDir === undefined) {
    io.err("paperflow: 'render' needs --out-dir <dir>\n")
    return EXIT.USAGE
  }
  const validation = validateStudy(dir)
  if (hasErrors(validation.issues)) {
    const errors = validation.issues.filter((i) => i.severity === "error")
    if (options.json) io.out(`${JSON.stringify({ ok: false, refused: true, errors }, null, 2)}\n`)
    else {
      io.err(`paperflow: refusing to render: the study has ${errors.length} error${errors.length === 1 ? "" : "s"}; fix them and run 'paperflow validate' again\n`)
      for (const issue of errors) io.err(`${formatIssue(issue)}\n`)
    }
    return EXIT.FAILED
  }

  const html = renderHtml(validation)
  const target = join(resolve(options.outDir), RENDER_FILE)
  const same = existsSync(target) && readFileSync(target, "utf8") === html

  if (options.check) {
    if (options.json) io.out(`${JSON.stringify({ ok: same, file: target }, null, 2)}\n`)
    else io.out(same ? `ok: ${target} is up to date\n` : `${target} differs from the generated page; run 'paperflow render' again\n`)
    return same ? EXIT.OK : EXIT.FAILED
  }

  mkdirSync(resolve(options.outDir), { recursive: true })
  writeFileSync(target, html)
  if (options.json) io.out(`${JSON.stringify({ ok: true, written: [target], warnings: validation.issues.length }, null, 2)}\n`)
  else io.out(`wrote ${target} (0 errors, ${validation.issues.length} warning${validation.issues.length === 1 ? "" : "s"})\n`)
  return EXIT.OK
}
