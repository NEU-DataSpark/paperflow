import { mkdirSync } from "node:fs"
import { join } from "node:path"

import { writeAtomic } from "./fs.ts"
import type { Validation } from "./validate.ts"

/** Where the cache lives, relative to the study root. The folder is not in git. */
export const REGISTRY_PATH = ".paperflow/registry.json"

interface RegistryObject {
  type: string
  path: string
  sha256: string
}

/**
 * The index of a study: objects, reference edges, stale products, recorded verdicts and issues.
 * It has no timestamp, so the same study always gives the same bytes.
 */
export function buildRegistry(v: Validation): Record<string, unknown> {
  const { study } = v
  const objects: Record<string, RegistryObject> = {}
  for (const s of study.sources) objects[s.id] = { type: "source", path: s.file, sha256: s.sha256 }
  for (const h of study.hypotheses) objects[h.id] = { type: "hypothesis", path: h.file, sha256: h.sha256 }
  for (const i of study.innovations) objects[i.id] = { type: "innovation", path: i.file, sha256: i.sha256 }
  for (const q of study.questions) objects[q.id] = { type: "question", path: q.file, sha256: q.sha256 }
  for (const d of study.datasets) objects[d.id] = { type: "dataset", path: d.file, sha256: d.sha256 }
  for (const r of study.rules) objects[r.id] = { type: "rule", path: r.file, sha256: r.sha256 }
  for (const p of study.products) objects[p.id] = { type: "product", path: p.envelope?.file ?? "products/products.yaml", sha256: p.envelope?.sha256 ?? "" }
  for (const s of study.sections) objects[s.id] = { type: "section", path: s.file, sha256: study.report?.sha256 ?? "" }

  const verdicts: Record<string, unknown> = {}
  for (const h of study.hypotheses) {
    if (h.data.verdict) verdicts[h.id] = { status: h.data.verdict.status, judged_by: h.data.verdict.judged_by ?? "", evidence: [...h.data.verdict.evidence].sort() }
  }

  return {
    schema_version: "1.0",
    study: study.config?.data.name ?? "",
    objects: Object.fromEntries(Object.entries(objects).sort(([a], [b]) => (a < b ? -1 : 1))),
    edges: v.edges.map((e) => ({ from: e.from, to: e.to, rel: e.rel })),
    stale: v.stale,
    verdicts: Object.fromEntries(Object.entries(verdicts).sort(([a], [b]) => (a < b ? -1 : 1))),
    issues: v.issues,
  }
}

/** Writes the registry atomically: a temporary file first, then a rename. Returns the path written. */
export function writeRegistry(root: string, registry: Record<string, unknown>): string {
  const target = join(root, REGISTRY_PATH)
  mkdirSync(join(root, ".paperflow"), { recursive: true })
  writeAtomic(target, `${JSON.stringify(registry, null, 2)}\n`)
  return target
}
