import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"

import { EXIT } from "../src/exit-codes.ts"
import { copyFixture, exec, type Issue } from "./helpers.ts"

const issues = (dir: string): Issue[] => JSON.parse(exec(["validate", dir, "--json", "--no-registry"]).out).issues
const codes = (dir: string) => issues(dir).map((i) => `${i.code} ${i.id}`)
const change = (dir: string, file: string, edit: (text: string) => string) => writeFileSync(join(dir, file), edit(readFileSync(join(dir, file), "utf8")))
const stage = (dir: string) => JSON.parse(exec(["status", dir, "--json"]).out).stages.hypotheses[0] as { stage: string; skill: string; reason: string }

describe("questions", () => {
  it("are valid and produce no question warnings in the minimal study", () => {
    expect(codes(copyFixture("valid-minimal")).filter((c) => /NO-QUESTION|Q-NO|RULE-TEST|DERIVE/.test(c))).toEqual([])
  })

  it("leave a hypothesis at the questions stage while it has no active question", () => {
    const dir = copyFixture("valid-minimal")
    change(dir, "questions/Q-001.yaml", (t) => t.replace("status: active", "status: retired"))
    expect(codes(dir)).toContain("W-NO-QUESTION H-001")
    expect(stage(dir)).toMatchObject({ stage: "questions", skill: "draft-questions", reason: "the hypothesis is not split into questions" })
  })

  it("must all be listed in the decision rule, so a question added after freezing is an error", () => {
    const dir = copyFixture("valid-minimal")
    expect(exec(["new", "question", dir, "--title", "A second question", "--hypothesis", "H-001", "--by", "alice"]).exit).toBe(EXIT.OK)
    expect(existsSync(join(dir, "questions/Q-002.yaml"))).toBe(true)
    const found = issues(dir).filter((i) => i.code === "E-RULE-TEST")
    expect(found).toHaveLength(1)
    expect(found[0]!.message).toContain("does not list Q-002")
    expect(stage(dir)).toMatchObject({ stage: "rule", reason: "the decision rule does not list Q-002" })
  })

  it("must be answered by the product a test reads", () => {
    const dir = copyFixture("valid-minimal")
    change(dir, "products/products.yaml", (t) => t.replace("answers: [Q-001], ", ""))
    change(dir, "products/P-001/product.json", (t) => t.replace(/ {2}"answers": \[\n {4}"Q-001"\n {2}\],\n/, ""))
    const found = issues(dir)
    expect(found.some((i) => i.code === "E-RULE-TEST" && i.message.includes("P-001 does not answer Q-001"))).toBe(true)
    expect(found.some((i) => i.code === "W-Q-NO-PRODUCT" && i.id === "Q-001")).toBe(true)
  })

  it("warn when they need no dataset", () => {
    const dir = copyFixture("valid-minimal")
    change(dir, "questions/Q-001.yaml", (t) => t.replace(/data_needs:\n {2}- D-001\n/, "data_needs: []\n"))
    expect(codes(dir)).toContain("W-Q-NO-DATA Q-001")
    expect(codes(dir)).toContain("W-ORPHAN-D D-001")
  })

  it("warn when no test of the rule belongs to a question", () => {
    const dir = copyFixture("valid-minimal")
    exec(["new", "question", dir, "--title", "A second question", "--hypothesis", "H-001", "--by", "alice"])
    change(dir, "hypotheses/H-001.yaml", (t) => t.replace("  questions:\n    - Q-001\n", "  questions:\n    - Q-001\n    - Q-002\n"))
    expect(codes(dir)).toContain("W-Q-NO-TEST H-001")
  })

  it("can share raw data through derived_from, which must not loop", () => {
    const dir = copyFixture("valid-minimal")
    exec(["new", "dataset", dir, "--title", "Second study of the same recordings"])
    expect(exec(["link", "D-002", "D-001", dir]).exit).toBe(EXIT.OK)
    expect(readFileSync(join(dir, "data/D-002/dataset.yaml"), "utf8")).toContain("derived_from")
    expect(codes(dir)).not.toContain("E-DERIVE-CYCLE D-002")
    expect(exec(["link", "D-001", "D-002", dir]).exit).toBe(EXIT.OK)
    expect(codes(dir)).toEqual(expect.arrayContaining(["E-DERIVE-CYCLE D-001", "E-DERIVE-CYCLE D-002"]))
  })

  it("are drawn between the hypotheses and the data in the graph", () => {
    const dir = copyFixture("valid-minimal")
    const mermaid = exec(["graph", dir, "--format", "mermaid"]).out
    expect(mermaid).toContain('subgraph grp_Q["Questions"]')
    expect(mermaid).toContain('Q_001 -->|"part of"| H_001')
    expect(mermaid).toContain('Q_001 -->|"needs"| D_001')
    expect(mermaid).toContain('P_001 -->|"answers"| Q_001')
    const svg = exec(["graph", dir, "--format", "svg"]).out
    expect(svg).toContain("QUESTIONS")
  })

  it("leave out retired objects from the overview and the graphs", () => {
    const dir = copyFixture("valid-minimal")
    exec(["new", "question", dir, "--hypothesis", "H-001", "--title", "Dropped idea", "--by", "alice"])
    expect(exec(["retire", "Q-002", dir, "--superseded-by", "Q-001"]).exit).toBe(EXIT.OK)
    const outDir = join(dir, "out")
    expect(exec(["readme", dir, "--out-dir", outDir]).exit).toBe(EXIT.OK)
    const readme = readFileSync(join(outDir, "README.md"), "utf8")
    expect(readme).toContain("| Question | 1 |")
    expect(readme).not.toContain("Q-002")
    expect(readFileSync(join(outDir, "graph.mmd"), "utf8")).not.toContain("Q_002")
    expect(exec(["graph", dir, "--format", "svg"]).out).not.toContain("Q-002")
  })

  it("need a hypothesis and a known hypothesis when created", () => {
    const dir = copyFixture("valid-minimal")
    expect(exec(["new", "question", dir, "--title", "No hypothesis", "--by", "alice"]).exit).toBe(EXIT.USAGE)
    expect(exec(["new", "question", dir, "--title", "Unknown", "--hypothesis", "H-009", "--by", "alice"]).exit).toBe(EXIT.USAGE)
  })
})
