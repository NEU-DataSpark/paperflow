import { existsSync, mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"
import { parse } from "yaml"

import { DEMO_DIR, demoAvailable, execOrSkip, REQUIRE_DEMO, skipDemo, validate } from "./helpers.ts"

interface ExpectedValidate {
  errors: unknown[]
  warnings: { code: string; objects: string[] }[]
}

const read = (path: string) => readFileSync(join(DEMO_DIR, path), "utf8")

// The demo study is a separate repository (paperflow-demo). Its `expected/` folder is the acceptance target.
// Locally these tests are skipped when the demo is not next to this repository. CI sets PAPERFLOW_REQUIRE_DEMO=1: a missing demo then fails
// instead of skipping, so the acceptance target cannot silently go unchecked.
describe("the demo study as an acceptance target", () => {
  it("is present when PAPERFLOW_REQUIRE_DEMO=1", () => {
    if (REQUIRE_DEMO) expect(demoAvailable, `PAPERFLOW_REQUIRE_DEMO=1 but there is no study at ${DEMO_DIR}; check out paperflow-demo next to this repository or set PAPERFLOW_DEMO_DIR`).toBe(true)
  })
})

describe.skipIf(skipDemo)("paperflow-demo", () => {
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
})

// The example paper in paperflow-demo reads the demo study and must not change it.
const PAPER = join(DEMO_DIR, "papers", "associativity")

describe.skipIf(skipDemo || !existsSync(join(PAPER, "PAPER.yaml")))("the example paper in paperflow-demo", () => {
  it("validates without errors, and its export index is the one in expected/paper-index.json", (ctx) => {
    const checked = execOrSkip(ctx, ["paper", "validate", PAPER, "--json"])
    expect(checked.exit).toBe(0)
    expect((JSON.parse(checked.out) as { issues: { severity: string }[] }).issues.filter((i) => i.severity === "error")).toEqual([])

    const out = join(mkdtempSync(join(tmpdir(), "paperflow-paper-")), "index.json")
    expect(execOrSkip(ctx, ["paper", "export", PAPER, "--out", out]).exit).toBe(0)
    expect(readFileSync(out, "utf8")).toBe(read("expected/paper-index.json"))
  })
})
