import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"

import { addInnovation, copyFixture, DEMO_DIR, exec, skipDemo } from "./helpers.ts"

interface Stages {
  next: string
  hypotheses: { id: string; stage: string; skill: string; reason: string }[]
}

const stages = (dir: string): Stages => JSON.parse(exec(["status", dir, "--json"]).out).stages

/** Copies the complete minimal study, changes one file and reads where H-001 stands. */
const after = (file: string, change: (text: string) => string): Stages => {
  const dir = copyFixture("valid-minimal")
  writeFileSync(join(dir, file), change(readFileSync(join(dir, file), "utf8")))
  return stages(dir)
}

describe("status stages", () => {
  it("says a finished hypothesis is done and the next step is a new hypothesis", () => {
    const view = stages(copyFixture("valid-minimal"))
    expect(view.next).toBe("next-hypothesis")
    expect(view.hypotheses).toEqual([{ id: "H-001", title: "x is positive", stage: "done", skill: "none", reason: "verdict recorded and a written report section answers it" }])
  })

  it("asks for a hypothesis when none is active", () => {
    const view = after("hypotheses/H-001.yaml", (t) => t.replace("lifecycle: registered", "lifecycle: retired"))
    expect(view).toEqual({ next: "hypothesis", hypotheses: [] })
  })

  it("stops at the rule when it is not frozen", () => {
    const dir = copyFixture("valid-minimal")
    addInnovation(dir)
    const file = join(dir, "hypotheses/H-001.yaml")
    writeFileSync(file, readFileSync(file, "utf8").replace(/ {2}frozen_sha256: .*\n/, ""))
    const view = stages(dir)
    expect(view.next).toBe("rule")
    expect(view.hypotheses[0]).toMatchObject({ stage: "rule", skill: "draft-hypothesis" })
  })

  it("stops at the data when no dataset is declared or its manifest is empty", () => {
    expect(after("questions/Q-001.yaml", (t) => t.replace(/data_needs:\n {2}- D-001\n/, "data_needs: []\n")).hypotheses[0]).toMatchObject({
      stage: "data",
      skill: "design-product",
      reason: "no dataset is declared for Q-001",
    })
    const view = after("data/D-001/manifest.json", (t) => t.replace(/"files": \[[\s\S]*?\n {2}\]/, '"files": []'))
    expect(view.hypotheses[0]).toMatchObject({ stage: "data", reason: "no data recorded in the manifest of D-001" })
  })

  it("stops at the products when one is expected but not built, or not ok", () => {
    expect(after("hypotheses/H-001.yaml", (t) => t.replace("expects: [P-001]", "expects: []")).hypotheses[0]).toMatchObject({ stage: "products", reason: "no product is expected" })
    const view = after("products/P-001/product.json", (t) => t.replace('"status": "ok"', '"status": "partial"'))
    expect(view.hypotheses[0]).toMatchObject({ stage: "products", reason: "P-001 not built, not ok or stale" })
  })

  it("stops at the verdict when none is recorded or it is untested", () => {
    const view = after("hypotheses/H-001.yaml", (t) => t.slice(0, t.indexOf("verdict:")))
    expect(view.hypotheses[0]).toMatchObject({ stage: "verdict", skill: "judge-hypothesis" })
    expect(after("hypotheses/H-001.yaml", (t) => t.replace("status: supported", "status: untested")).hypotheses[0]?.stage).toBe("verdict")
  })

  it("goes back to the verdict when the verdict cites a retired product", () => {
    const view = after("products/products.yaml", (t) => t.replace("{id: P-001,", "{id: P-001, status: retired,"))
    expect(view.next).toBe("verdict")
    expect(view.hypotheses[0]).toMatchObject({ stage: "verdict", skill: "judge-hypothesis", reason: "the verdict cites P-001, which is retired: judge it again" })
  })

  it("stops at the report when no section answers the hypothesis", () => {
    const view = after("presentation/report.yaml", (t) => t.replace("answers: [H-001]", "answers: []"))
    expect(view.next).toBe("report")
    expect(view.hypotheses[0]).toMatchObject({ stage: "report", skill: "write-section" })
  })

  it("keeps a section that answers the hypothesis but is still empty at the report stage", () => {
    const empty = after("presentation/report.yaml", (t) => t.replace('opening: "One sentence."', 'opening: ""'))
    expect(empty.next).toBe("report")
    expect(empty.hypotheses[0]).toMatchObject({ stage: "report", skill: "write-section", reason: "R-1 answers it but has no opening or no blocks yet" })
    const noBlocks = after("presentation/report.yaml", (t) => t.replace(/ {4}blocks:\n {6}- \{product: P-001, as: table\}\n?/, "    blocks: []\n"))
    expect(noBlocks.hypotheses[0]?.stage).toBe("report")
  })

  it("shows the stages in the text output and gives the same output on every run", () => {
    const dir = copyFixture("valid-minimal")
    const text = exec(["status", dir]).out
    expect(text).toContain("Stages (next: next-hypothesis)")
    expect(text).toContain("  H-001  done  verdict recorded and a written report section answers it")
    expect(exec(["status", dir]).out).toBe(text)
  })

  it.skipIf(skipDemo)("finds every hypothesis of the demo done", () => {
    const view = stages(DEMO_DIR)
    expect(view.next).toBe("next-hypothesis")
    // As many as the demo has, so adding a hypothesis to the demo does not break this test.
    const count = readdirSync(join(DEMO_DIR, "hypotheses")).filter((f) => /^H-\d+\.yaml$/.test(f)).length
    expect(count).toBeGreaterThan(0)
    expect(view.hypotheses.map((h) => h.stage)).toEqual(Array.from({ length: count }, () => "done"))
  })
})
