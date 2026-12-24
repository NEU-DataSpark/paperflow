import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

// Vitest global setup: every temporary folder of a run, the CLI's included, goes under one root that is removed at the end.
export default function setup() {
  const root = mkdtempSync(join(tmpdir(), "paperflow-run-"))
  Object.assign(process.env, { TMPDIR: root, TEMP: root, TMP: root })
  return () => rmSync(root, { recursive: true, force: true })
}
