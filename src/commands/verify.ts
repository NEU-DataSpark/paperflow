import { existsSync, readFileSync } from "node:fs"
import { join, posix } from "node:path"

import { EXIT, type ExitCode } from "../exit-codes.ts"
import { dirSha256, sha256 } from "../hash.ts"
import type { Io } from "../io.ts"
import type { Issue } from "../issues.ts"
import { validateStudy } from "../validate.ts"

export interface VerifyOptions {
  json?: boolean
  offline?: boolean
}

const HASH_CODES = new Set(["E-HASH-DATA", "E-HASH-SRC", "E-HASH-OUT"])

interface NotChecked {
  id: string
  file: string
}

/**
 * Checks every hash recorded in the study: dataset manifests, source copies and product outputs.
 * A file in external storage that is not on this machine cannot be checked. With `--offline` it is reported as "not checked"
 * and only the hashes recorded in git are compared (decision D27); without it, the missing file is an error.
 */
export function verifyCommand(dir: string, options: VerifyOptions, io: Io): ExitCode {
  const result = validateStudy(dir)
  const study = result.study
  if (!study.config) {
    io.err(`paperflow: '${dir}' is not a study root (run 'paperflow validate' for details)\n`)
    return EXIT.FAILED
  }

  const issues: Issue[] = result.issues.filter((i) => HASH_CODES.has(i.code))
  const notChecked: NotChecked[] = []
  // `checked` counts the hashes that were compared and matched. A file that is missing, a hash that differs and a file not on this machine are not counted.
  let checked = 0
  const present = (rel: string) => existsSync(join(study.root, rel))
  const matches = (rel: string, expected: string | undefined) => present(rel) && sha256(readFileSync(join(study.root, rel))) === expected

  for (const dataset of study.datasets) {
    for (const entry of dataset.manifest?.files ?? []) {
      const rel = posix.join(dataset.dir, entry.path)
      if (matches(rel, entry.sha256)) checked++
      else if (!present(rel) && dataset.data.raw.storage === "external") notChecked.push({ id: dataset.id, file: rel })
    }
    if (dataset.manifest && dirSha256(dataset.manifest.files) === dataset.manifest.dir_sha256) checked++ // dir_sha256 of the manifest
  }
  for (const source of study.sources) {
    const copy = source.data.copy
    if (!copy) continue
    if (matches(posix.join(source.dir, copy.file), copy.sha256)) checked++
    // A text with no recorded hash has nothing to compare with.
    if (copy.text !== undefined && copy.text_sha256 !== undefined && matches(posix.join(source.dir, copy.text), copy.text_sha256)) checked++
  }
  for (const product of study.products) {
    const envelope = product.envelope
    for (const output of envelope?.data.outputs ?? []) if (envelope && matches(posix.join(envelope.dir, output.path), output.sha256)) checked++
  }

  if (!options.offline) {
    for (const n of notChecked)
      issues.push({ code: "E-HASH-DATA", severity: "error", id: n.id, file: n.file, message: `${n.file} is in external storage and is not on this machine; use --offline to skip it` })
  }

  const ok = issues.every((i) => i.severity !== "error")
  if (options.json) {
    io.out(`${JSON.stringify({ ok, checked, notChecked: options.offline ? notChecked : [], issues }, null, 2)}\n`)
  } else {
    for (const i of issues) io.out(`error ${i.code}${i.id ? ` ${i.id}` : ""} (${i.file}): ${i.message}\n`)
    if (options.offline) for (const n of notChecked) io.out(`not checked ${n.id} (${n.file}): in external storage, not on this machine\n`)
    io.out(`${ok ? "ok" : "failed"}: ${checked} hash${checked === 1 ? "" : "es"} checked${options.offline && notChecked.length > 0 ? `, ${notChecked.length} not checked` : ""}\n`)
  }
  return ok ? EXIT.OK : EXIT.FAILED
}
