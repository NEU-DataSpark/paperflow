import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"
import { parse } from "yaml"

import { FIXTURES_DIR, validate } from "./helpers.ts"

interface Expected {
  errors: string[]
  warnings?: string[]
  note?: string
}

const expected = parse(readFileSync(join(FIXTURES_DIR, "EXPECTED.yaml"), "utf8")) as Record<string, Expected>
const dirs = readdirSync(FIXTURES_DIR).filter((name) => statSync(join(FIXTURES_DIR, name)).isDirectory())

// W-NO-COUNTER appears in every fixture because their `basis` is empty. EXPECTED.yaml does not list it.
const ALWAYS = "W-NO-COUNTER"

describe("fixture bookkeeping", () => {
  it("lists every fixture directory in EXPECTED.yaml and nothing else", () => {
    expect(Object.keys(expected).sort()).toEqual([...dirs].sort())
  })

  it.each(dirs)("%s has a STUDY.yaml named after its directory", (dir) => {
    const study = parse(readFileSync(join(FIXTURES_DIR, dir, "STUDY.yaml"), "utf8")) as { name: string }
    expect(study.name).toBe(dir)
  })

  it.each(Object.entries(expected))("%s lists well-formed codes", (_name, entry) => {
    for (const code of entry.errors) expect(code).toMatch(/^E-[A-Z0-9]+(-[A-Z0-9]+)*$/)
    for (const code of entry.warnings ?? []) expect(code).toMatch(/^W-[A-Z0-9]+(-[A-Z0-9]+)*$/)
  })

  it("keeps valid-minimal free of errors and warnings", () => {
    expect(expected["valid-minimal"]).toMatchObject({ errors: [], warnings: [] })
  })
})

// These run `paperflow validate <fixture> --json`. They are skipped while `validate` is not implemented.
describe("fixture conformance", () => {
  for (const [name, entry] of Object.entries(expected)) {
    it(`${name} reports the expected codes`, (ctx) => {
      const issues = validate(ctx, join(FIXTURES_DIR, name))
      const errors = issues.filter((i) => i.severity === "error").map((i) => i.code)
      const warnings = issues.filter((i) => i.severity === "warning").map((i) => i.code)

      expect([...new Set(errors)].sort()).toEqual([...entry.errors].sort())
      for (const code of entry.warnings ?? []) expect(warnings).toContain(code)
      if (name === "valid-minimal") expect(warnings.filter((c) => c !== ALWAYS)).toEqual([])
    })
  }
})
