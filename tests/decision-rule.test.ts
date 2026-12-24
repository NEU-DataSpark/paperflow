import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"

import { verdictDisagreement, type DecisionRule } from "../src/decision-rule.ts"
import { copyFixture, issuesOf } from "./helpers.ts"

const table = { header: ["k", "v"], rows: [{ k: "a", v: "1" }] }
const rule = (test: object, rest: object = {}): DecisionRule =>
  ({
    version: 1,
    frozen_at: "2026-12-20",
    questions: ["Q-001"],
    tests: [{ id: "T1", question: "Q-001", product: "P-001", where: { k: "a" }, field: "v", op: ">", value: 0, ...test }],
    support_if: { all: ["T1"] },
    ...rest,
  }) as DecisionRule
const check = (r: DecisionRule, status: string) => verdictDisagreement(r, status, () => table)

describe("a verdict against its decision rule", () => {
  it.each([
    [">", 0, true],
    [">=", 1, true],
    ["<", 1, false],
    ["<=", 1, true],
    ["==", 1, true],
    ["!=", 1, false],
    ["in", [1, 2], true],
    ["between", [2, 3], false],
    ["not_null", undefined, true],
  ])("reads the operator %s", (op, value, holds) => {
    expect(check(rule({ op, value }), "supported") === undefined).toBe(holds)
  })

  it("compares each claiming status with both conditions", () => {
    const refuting = rule({}, { support_if: { all: [] }, refute_if: { any: ["T1"] } })
    expect(check(refuting, "refuted")).toBeUndefined()
    expect(check(refuting, "supported")).toContain("does not agree")
    expect(check(refuting, "mixed")).toContain("does not agree")
    expect(check(refuting, "not_supported")).toContain("does not agree")
  })

  it("never compares a status that claims nothing", () => {
    const failing = rule({ value: 5 })
    expect(check(failing, "inconclusive")).toBeUndefined()
    expect(check(failing, "untested")).toBeUndefined()
  })

  it("says when a test cannot be read", () => {
    expect(check(rule({ where: { k: "missing" } }), "supported")).toContain("cannot be checked")
    expect(verdictDisagreement(rule({}), "supported", () => undefined)).toContain("T1 cannot be read")
  })

  it("warns in validate and leaves the verdict as recorded", () => {
    const dir = copyFixture("valid-minimal")
    const file = join(dir, "hypotheses/H-001.yaml")
    const text = readFileSync(file, "utf8").replace("status: supported", "status: refuted")
    writeFileSync(file, text)
    const issues = issuesOf(dir).filter((i) => i.code === "W-VERDICT-RULE")
    expect(issues).toEqual([expect.objectContaining({ severity: "warning", id: "H-001", file: "hypotheses/H-001.yaml" })])
    expect(readFileSync(file, "utf8")).toBe(text)
  })
})
