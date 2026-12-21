import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"
import { parse } from "yaml"

import { DEMO_DIR, demoAvailable, execOrSkip, validate } from "./helpers.ts"

interface ExpectedValidate {
  errors: unknown[]
  warnings: { code: string; objects: string[] }[]
}

const read = (path: string) => readFileSync(join(DEMO_DIR, path), "utf8")

// The demo study is a separate repository (paperflow-demo). Its `expected/` folder is the acceptance target.
// These tests are skipped when the demo is not next to this repository, and while the commands are not implemented.
describe.skipIf(!demoAvailable)("paperflow-demo", () => {
  it("validate reports what expected/validate.yaml records", (ctx) => {
    const expected = parse(read("expected/validate.yaml")) as ExpectedValidate
    const issues = validate(ctx, DEMO_DIR)

    expect(issues.filter((i) => i.severity === "error")).toEqual([])

    const byCode = new Map<string, string[]>()
    for (const issue of issues.filter((i) => i.severity === "warning")) byCode.set(issue.code, [...(byCode.get(issue.code) ?? []), issue.id].sort())
    const want = new Map(expected.warnings.map((w) => [w.code, [...w.objects].sort()]))
    expect(Object.fromEntries(byCode)).toEqual(Object.fromEntries(want))
  })

  it("readme writes expected/README.md and expected/graph.mmd byte for byte", (ctx) => {
    const outDir = mkdtempSync(join(tmpdir(), "paperflow-readme-"))
    const result = execOrSkip(ctx, ["readme", DEMO_DIR, "--out-dir", outDir])
    expect(result.exit).toBe(0)
    expect(readFileSync(join(outDir, "README.md"), "utf8")).toBe(read("expected/README.md"))
    expect(readFileSync(join(outDir, "graph.mmd"), "utf8")).toBe(read("expected/graph.mmd"))
  })

  it("graph draws products/P-002/overview.svg byte for byte", (ctx) => {
    const result = execOrSkip(ctx, ["graph", DEMO_DIR, "--format", "svg"])
    expect(result.exit).toBe(0)
    expect(result.out).toBe(read("products/P-002/overview.svg"))
  })
})
