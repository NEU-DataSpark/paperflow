import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"

import { EXIT } from "../src/exit-codes.ts"
import { exec, FIXTURES_DIR, issuesOf } from "./helpers.ts"

const copyOf = (name: string) => {
  const dir = mkdtempSync(join(tmpdir(), "paperflow-test-"))
  cpSync(join(FIXTURES_DIR, name), dir, { recursive: true })
  return dir
}

describe("validate command", () => {
  it("exits 0 for a study with no errors", () => {
    expect(exec(["validate", join(FIXTURES_DIR, "valid-minimal"), "--no-registry"]).exit).toBe(EXIT.OK)
  })

  it("exits 1 when there are errors and prints one line per issue", () => {
    const result = exec(["validate", join(FIXTURES_DIR, "e-ref-dangling"), "--no-registry"])
    expect(result.exit).toBe(EXIT.FAILED)
    expect(result.out).toContain("error E-REF H-001 (hypotheses/H-001.yaml)")
    expect(result.out).toMatch(/1 error, \d+ warnings?\n$/)
  })

  it("prints issues as JSON with the documented shape, sorted by code then ID", () => {
    const result = exec(["validate", join(FIXTURES_DIR, "e-verdict-invalid"), "--json", "--no-registry"])
    const { issues } = JSON.parse(result.out) as { issues: Record<string, string>[] }
    expect(Object.keys(issues[0]!).sort()).toEqual(["code", "file", "id", "message", "severity"])
    const codes = issues.map((i) => i.code)
    expect(codes).toEqual([...codes].sort())
  })

  it("reports a folder that is not a study as an error, not a crash", () => {
    const result = exec(["validate", tmpdir(), "--json", "--no-registry"])
    expect(result.exit).toBe(EXIT.FAILED)
    expect(JSON.parse(result.out).issues[0].code).toBe("E-SCHEMA")
  })

  it("rejects an unknown option as a usage error", () => {
    expect(exec(["validate", "--frobnicate"]).exit).toBe(EXIT.USAGE)
  })

  it("gives the same output on every run", () => {
    const args = ["validate", join(FIXTURES_DIR, "w-stale-rule-changed"), "--json", "--no-registry"]
    expect(exec(args).out).toBe(exec(args).out)
  })
})

describe("registry", () => {
  it("is written to .paperflow/registry.json by default and has no timestamp", () => {
    const dir = copyOf("valid-minimal")
    exec(["validate", dir])
    const text = readFileSync(join(dir, ".paperflow/registry.json"), "utf8")
    const registry = JSON.parse(text)
    expect(Object.keys(registry.objects)).toEqual(["D-001", "H-001", "P-001", "Q-001", "R-1", "S-001", "r"])
    expect(registry.edges).toContainEqual({ from: "H-001", to: "P-001", rel: "expects" })
    expect(registry.verdicts["H-001"].status).toBe("supported")
    expect(text).not.toContain("generated_at")

    exec(["validate", dir])
    expect(readFileSync(join(dir, ".paperflow/registry.json"), "utf8")).toBe(text)
  })

  it("is not written with --no-registry", () => {
    const dir = copyOf("valid-minimal")
    exec(["validate", dir, "--no-registry"])
    expect(existsSync(join(dir, ".paperflow"))).toBe(false)
  })
})

describe("verdict evidence", () => {
  const edit = (dir: string, file: string, from: string, to: string) => writeFileSync(join(dir, file), readFileSync(join(dir, file), "utf8").replace(from, to))

  it("requires a new judgment when the verdict cites a retired product", () => {
    const dir = copyOf("valid-minimal")
    edit(dir, "products/products.yaml", "{id: P-001,", "{id: P-001, status: retired,")
    const issues = issuesOf(dir).filter((i) => i.code === "E-EVIDENCE-RETIRED")
    expect(issues).toEqual([expect.objectContaining({ severity: "error", id: "H-001", file: "hypotheses/H-001.yaml" })])
    expect(issues[0]?.message).toContain("judge the hypothesis again")
  })

  it("leaves the verdict of a retired hypothesis alone", () => {
    const dir = copyOf("valid-minimal")
    edit(dir, "products/products.yaml", "{id: P-001,", "{id: P-001, status: retired,")
    edit(dir, "hypotheses/H-001.yaml", "lifecycle: registered", "lifecycle: retired")
    expect(issuesOf(dir).map((i) => i.code)).not.toContain("E-EVIDENCE-RETIRED")
  })
})
