import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"

import { EXIT, type ExitCode } from "../exit-codes.ts"
import type { Io } from "../io.ts"
import { renderMermaid } from "../mermaid.ts"
import { buildModel, type Model } from "../model.ts"
import { renderReadmeFiles } from "../readme.ts"
import { loadStudy, type Study } from "../study.ts"
import { renderSvg } from "../svg.ts"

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
  if (format !== "svg" && format !== "mermaid") {
    io.err(`paperflow: unknown format '${format}'; use svg or mermaid\n`)
    return EXIT.USAGE
  }
  const loaded = loadForDrawing(dir, io)
  if (!loaded) return EXIT.FAILED
  const content = format === "svg" ? renderSvg(loaded.model) : renderMermaid(loaded.model)

  if (options.check) {
    // Without --out, the file to check is the image of the study overview product.
    const target = options.out !== undefined ? resolve(options.out) : loaded.model.overviewImage !== undefined && format === "svg" ? join(loaded.study.root, loaded.model.overviewImage) : undefined
    if (target === undefined) {
      io.err("paperflow: --check needs --out <file>, or a study-overview product when the format is svg\n")
      return EXIT.USAGE
    }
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
  const rel = relative(loaded.study.root, outDir)
  const inside = rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
  const files = renderReadmeFiles(loaded.model, { outDirInStudy: inside ? rel.split(sep).join("/") : undefined })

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
