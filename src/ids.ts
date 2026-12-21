import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"

import { registeredObjects, type Study } from "./study.ts"

/** The ID prefix of each kind that has numbered IDs. Rules are named, not numbered. */
export const PREFIX = { source: "S", hypothesis: "H", question: "Q", dataset: "D", product: "P", section: "R" } as const
export type NumberedKind = keyof typeof PREFIX

/** The largest number used so far for a prefix, looking at loaded objects and at the names of folders and files, so an ID that failed to load is not reused. */
function highest(study: Study, prefix: string): number {
  const names = [...registeredObjects(study).keys()]
  for (const dir of ["sources", "data", "products"]) if (existsSync(join(study.root, dir))) names.push(...readdirSync(join(study.root, dir)))
  for (const dir of ["hypotheses", "questions"]) if (existsSync(join(study.root, dir))) names.push(...readdirSync(join(study.root, dir)).map((n) => n.replace(/\.yaml$/, "")))
  let max = 0
  // Report sections count only their top-level number: R-3.2 belongs to section 3.
  const pattern = new RegExp(`^${prefix}-(\\d+)(?:\\.\\d+)*$`)
  for (const name of names) {
    const m = pattern.exec(name)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return max
}

/** The next free ID of a kind. An ID, once used, is never reused. */
export function nextId(study: Study, kind: NumberedKind): string {
  const number = highest(study, PREFIX[kind]) + 1
  // Report sections are numbered without padding (R-1, R-3.2); the other IDs have at least three digits.
  return `${PREFIX[kind]}-${kind === "section" ? number : String(number).padStart(3, "0")}`
}
