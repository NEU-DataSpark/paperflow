import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

import { EXIT, type ExitCode } from "../exit-codes.ts"
import type { Io } from "../io.ts"
import { renderGantt } from "../gantt.ts"
import { renderMermaid } from "../mermaid.ts"
import { buildModel, type Model } from "../model.ts"
import { renderReadmeFiles } from "../readme.ts"
import { loadStudy, type Study } from "../study.ts"
import { scheduleRows } from "../schedule.ts"
import { renderSvg } from "../svg.ts"
import { validateStudy } from "../validate.ts"

export interface GraphOptions {
  format?: string
  out?: string
  check?: boolean
  json?: boolean
}

export interface ReadmeCommandOptions {
  outDir?: string
  check?: boolean
  json?: boolean
}

/** Loads a study for drawing. A folder that is not a study is reported as an error; problems inside objects are left to `validate`. */
function loadForDrawing(dir: string, io: Io): { study: Study; model: Model } | undefined {
  const study = loadStudy(dir)
  if (!study.config) {
    io.err(`paperflow: '${dir}' is not a study root (run 'paperflow validate' for details)\n`)
    return undefined
  }
  return { study, model: buildModel(study) }
}

/** The schedule of the study as a Mermaid gantt chart. Stale products keep their hypothesis at the `products` stage, so the study is validated first. */
function gantt(dir: string): string {
  const result = validateStudy(dir)
  return renderGantt(result.study.config?.data.name ?? "", scheduleRows(result.study, new Set(result.stale.map((s) => s.id))))
}

/** Compares a generated text with a file. A missing file counts as different. */
function matches(path: string, content: string): boolean {
  return existsSync(path) && readFileSync(path, "utf8") === content
}

function writeText(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

export function graphCommand(dir: string, options: GraphOptions, io: Io): ExitCode {
  const format = options.format ?? "svg"
  if (format !== "svg" && format !== "mermaid" && format !== "gantt") {
    io.err(`paperflow: unknown format '${format}'; use svg, mermaid or gantt\n`)
    return EXIT.USAGE
  }
  const loaded = loadForDrawing(dir, io)
  if (!loaded) return EXIT.FAILED
  const content = format === "svg" ? renderSvg(loaded.model) : format === "mermaid" ? renderMermaid(loaded.model) : gantt(dir)

  if (options.check) {
    if (options.out === undefined) {
      io.err("paperflow: --check needs --out <file>\n")
      return EXIT.USAGE
    }
    const target = resolve(options.out)
    const same = matches(target, content)
    if (options.json) io.out(`${JSON.stringify({ file: target, ok: same }, null, 2)}\n`)
    else io.out(same ? `ok: ${target} is up to date\n` : `${target} differs from the generated ${format}; run 'paperflow graph' again\n`)
    return same ? EXIT.OK : EXIT.FAILED
  }

  if (options.out !== undefined) {
    writeText(resolve(options.out), content)
    if (options.json) io.out(`${JSON.stringify({ written: resolve(options.out) }, null, 2)}\n`)
    return EXIT.OK
  }
  io.out(options.json ? `${JSON.stringify({ format, content }, null, 2)}\n` : content)
  return EXIT.OK
}

export function readmeCommand(dir: string, options: ReadmeCommandOptions, io: Io): ExitCode {
  if (options.outDir === undefined) {
    io.err("paperflow: 'readme' needs --out-dir <dir>\n")
    return EXIT.USAGE
  }
  const loaded = loadForDrawing(dir, io)
  if (!loaded) return EXIT.FAILED
  const outDir = resolve(options.outDir)
  const files = renderReadmeFiles(loaded.model)

  const results = Object.entries(files).map(([name, content]) => ({ name, content, path: join(outDir, name), same: matches(join(outDir, name), content) }))
  if (options.check) {
    const ok = results.every((r) => r.same)
    if (options.json) io.out(`${JSON.stringify({ ok, files: results.map((r) => ({ file: r.path, ok: r.same })) }, null, 2)}\n`)
    else for (const r of results) io.out(r.same ? `ok: ${r.path} is up to date\n` : `${r.path} differs from the generated output; run 'paperflow readme' again\n`)
    return ok ? EXIT.OK : EXIT.FAILED
  }
  for (const r of results) writeText(r.path, r.content)
  if (options.json) io.out(`${JSON.stringify({ written: results.map((r) => r.path) }, null, 2)}\n`)
  return EXIT.OK
}
