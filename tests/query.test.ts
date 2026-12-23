import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"

import { EXIT } from "../src/exit-codes.ts"
import { DEMO_DIR, exec, FIXTURES_DIR, skipDemo } from "./helpers.ts"

const minimal = join(FIXTURES_DIR, "valid-minimal")
const json = (argv: string[]) => {
  const result = exec([...argv, "--json"])
  return { exit: result.exit, body: result.out ? JSON.parse(result.out) : undefined, err: result.err }
}
const ids = (objects: { id: string }[]) => objects.map((o) => o.id)

describe("ls and get", () => {
  it("lists objects sorted by kind and then ID", () => {
    const { body } = json(["ls", minimal])
    expect(body.objects.map((o: { kind: string; id: string }) => `${o.kind}:${o.id}`)).toEqual([
      "source:S-001",
      "hypothesis:H-001",
      "question:Q-001",
      "dataset:D-001",
      "rule:r",
      "product:P-001",
      "section:R-1",
    ])
  })

  it("filters by kind and rejects an unknown kind", () => {
    expect(ids(json(["ls", minimal, "--kind", "product"]).body.objects)).toEqual(["P-001"])
    expect(exec(["ls", minimal, "--kind", "paper"]).exit).toBe(EXIT.USAGE)
  })

  it("shows the metadata of one object", () => {
    const { body } = json(["get", "H-001", minimal])
    expect(body).toMatchObject({ id: "H-001", kind: "hypothesis", file: "hypotheses/H-001.yaml", data: { title: "x is positive" } })
    expect(exec(["get", "H-001", minimal]).out).toContain("# hypothesis H-001")
  })

  it("treats an unknown ID as a usage error", () => {
    const result = exec(["get", "H-999", minimal])
    expect(result.exit).toBe(EXIT.USAGE)
    expect(result.err).toContain("there is no object 'H-999'")
  })

  it("reports a folder that is not a study with exit 1", () => {
    expect(exec(["ls", FIXTURES_DIR]).exit).toBe(EXIT.FAILED)
  })
})

describe("refs and used-by", () => {
  it("lists what an object refers to", () => {
    const { body } = json(["refs", "H-001", minimal])
    expect(body.refs).toContainEqual(expect.objectContaining({ id: "P-001", kind: "product", rel: "expects" }))
    expect(body.refs).toContainEqual(expect.objectContaining({ id: "Q-001", kind: "question", rel: "rule-question" }))
    expect(body.refs).toContainEqual(expect.objectContaining({ id: "P-001", kind: "product", rel: "evidence" }))
  })

  it("lists what refers to an object", () => {
    const { body } = json(["used-by", "P-001", minimal])
    // expects, rule-test and the verdict's evidence from the hypothesis, uses from the report section
    expect(ids(body.usedBy).sort()).toEqual(["H-001", "H-001", "H-001", "R-1"])
  })

  it("finds rules by name", () => {
    expect(ids(json(["used-by", "r", minimal]).body.usedBy)).toEqual(["P-001"])
  })
})

describe("trace and impact", () => {
  it("traces an object to what it relies on", () => {
    const { body } = json(["trace", "P-001", minimal])
    expect(ids(body.objects)).toEqual(["S-001", "H-001", "Q-001", "D-001", "r"])
  })

  it("traces a cell and reads its value", () => {
    const { body } = json(["trace", "P-001#a@v", minimal])
    expect(body.cell).toEqual({ product: "P-001", key: "a", column: "v", value: "1" })
    expect(ids(body.objects)).toContain("D-001")
  })

  it("rejects a missing cell and a malformed target", () => {
    expect(exec(["trace", "P-001#zzz@v", minimal]).exit).toBe(EXIT.USAGE)
    expect(exec(["trace", "P-001#a@nope", minimal]).exit).toBe(EXIT.USAGE)
    expect(exec(["trace", "not an id", minimal]).exit).toBe(EXIT.USAGE)
  })

  it("shows what a change affects", () => {
    expect(ids(json(["impact", "D-001", minimal]).body.objects)).toEqual(["H-001", "Q-001", "P-001", "R-1"])
    // D-001 cites S-001 in its method, so a change to the source reaches the data and everything built on it
    expect(ids(json(["impact", "S-001", minimal]).body.objects)).toEqual(["H-001", "Q-001", "D-001", "P-001", "R-1"])
  })

  it("gives the same output on every run", () => {
    expect(exec(["trace", "P-001", minimal]).out).toBe(exec(["trace", "P-001", minimal]).out)
  })
})

describe("status", () => {
  it("shows recorded verdicts and exits 0 when there are no errors", () => {
    const { exit, body } = json(["status", minimal])
    expect(exit).toBe(EXIT.OK)
    expect(body.verdicts).toEqual([{ id: "H-001", title: "x is positive", verdict: "supported", judgedBy: "alice" }])
    expect(body.stale).toEqual([])
  })

  it("lists stale products", () => {
    const { body } = json(["status", join(FIXTURES_DIR, "w-stale-rule-changed")])
    expect(body.stale.map((s: { id: string }) => s.id)).toEqual(["P-001"])
    expect(body.attention.map((a: { code: string }) => a.code)).toContain("W-STALE")
  })

  it("exits 1 when the study has errors", () => {
    expect(exec(["status", join(FIXTURES_DIR, "e-verdict-invalid")]).exit).toBe(EXIT.FAILED)
  })
})

describe.skipIf(skipDemo)("queries on the demo", () => {
  it("traces a number in the report to its product, data, rule, hypotheses and sources", () => {
    const { body } = json(["trace", "P-001#float64@violations", DEMO_DIR])
    expect(Number(body.cell.value)).toBeGreaterThan(0)
    expect(ids(body.objects)).toEqual(expect.arrayContaining(["P-001", "D-005", "equality", "H-005", "S-003"].filter((id) => id !== "P-001")))
    expect(body.objects.map((o: { kind: string }) => o.kind)).toEqual(expect.arrayContaining(["source", "hypothesis", "dataset", "rule"]))
  })

  it("shows that a change to a rule reaches every hypothesis and the report", () => {
    const { body } = json(["impact", "equality", DEMO_DIR])
    expect(ids(body.objects)).toEqual([
      "H-001",
      "H-002",
      "H-003",
      "H-004",
      "H-005",
      "Q-001",
      "Q-002",
      "Q-003",
      "Q-004",
      "Q-005",
      "Q-006",
      "D-001",
      "D-002",
      "D-003",
      "D-004",
      "D-005",
      "D-006",
      "P-001",
      "P-002",
      "R-1",
    ])
  })
})
