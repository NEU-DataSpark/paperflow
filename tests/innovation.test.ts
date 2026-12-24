import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"

import { EXIT } from "../src/exit-codes.ts"
import { addInnovation, copyFixture, exec, issuesOf } from "./helpers.ts"

const json = (args: string[]) => JSON.parse(exec([...args, "--json"]).out)

const HYPOTHESIS = "hypotheses/H-001.yaml"
const read = (dir: string, file: string) => readFileSync(join(dir, file), "utf8")
const edit = (dir: string, file: string, change: (text: string) => string) => writeFileSync(join(dir, file), change(read(dir, file)))
const codes = (dir: string) => issuesOf(dir).map((i) => i.code)
const found = (dir: string) => codes(dir).filter((c) => c.includes("INNOVATION"))
const stage = (dir: string) => JSON.parse(exec(["status", dir, "--json"]).out).stages.hypotheses[0].stage as string

const unfrozen = (dir: string) => edit(dir, HYPOTHESIS, (t) => t.replace(/ {2}frozen_sha256: .*\n/, "").replace(/ {2}frozen_by: .*\n/, ""))
const requiring = (dir: string) => edit(dir, "STUDY.yaml", (t) => t.replace('schema_version: "1.0"', 'schema_version: "1.1"'))

describe("the innovation gate", () => {
  it("leaves research that an older study already started alone", () => {
    const dir = copyFixture("valid-minimal")
    expect(found(dir)).toEqual([])
    expect(stage(dir)).toBe("done")
    expect(exec(["schedule", dir]).out).not.toContain("innovation")
  })

  it("only warns an older study about a rule that is not frozen yet", () => {
    const dir = copyFixture("valid-minimal")
    unfrozen(dir)
    expect(found(dir)).toEqual(["W-NO-INNOVATION"])
    expect(codes(dir)).not.toContain("E-UNASSIGNED")
    expect(stage(dir)).toBe("innovation")
  })

  it("makes a frozen rule without an innovation an error from schema_version 1.1 on", () => {
    const dir = copyFixture("valid-minimal")
    requiring(dir)
    expect(found(dir)).toEqual(["E-NO-INNOVATION"])
    addInnovation(dir)
    expect(found(dir)).toEqual([])
    expect(stage(dir)).toBe("done")
  })

  it("creates new studies with the requirement", () => {
    const dir = join(mkdtempSync(join(tmpdir(), "paperflow-innovation-")), "s")
    expect(exec(["init", dir, "--member", "alice"]).exit).toBe(EXIT.OK)
    expect(read(dir, "STUDY.yaml")).toContain('schema_version: "1.1"')
  })

  it("refuses the first freeze until an innovation is established", () => {
    const dir = copyFixture("valid-minimal")
    unfrozen(dir)
    const refused = exec(["freeze", "H-001", dir, "--by", "alice"])
    expect(refused.exit).toBe(EXIT.FAILED)
    expect(refused.err).toContain("no established innovation")
    addInnovation(dir)
    expect(exec(["freeze", "H-001", dir, "--by", "alice"]).exit).toBe(EXIT.OK)
  })

  it.each([
    ["it is already done", (t: string) => t.replace("result: not_done", "result: done"), "already done"],
    ["the assessment is unclear", (t: string) => t.replace("result: not_done", "result: unclear"), "`unclear`"],
    ["nobody searched", (t: string) => t.replace(/search: .*\n/, ""), "no `search`"],
    ["nobody assessed it", (t: string) => t.replace(/assessment: .*\n/, ""), "nobody has assessed"],
    ["an advance names no prior work", (t: string) => t.replace("type: new", "type: advance"), "no `prior_work`"],
  ])("does not establish an innovation when %s", (_name, change, message) => {
    const dir = copyFixture("valid-minimal")
    unfrozen(dir)
    addInnovation(dir)
    edit(dir, "innovations/I-001.yaml", change)
    expect(issuesOf(dir).find((i) => i.code === "W-INNOVATION-OPEN")?.message).toContain(message)
    expect(exec(["freeze", "H-001", dir, "--by", "alice"]).exit).toBe(EXIT.FAILED)
  })

  it("can be forced past with a reason, which stays on record", () => {
    const dir = copyFixture("valid-minimal")
    requiring(dir)
    unfrozen(dir)
    expect(exec(["freeze", "H-001", dir, "--by", "alice", "--without-innovation", "  "]).exit).toBe(EXIT.USAGE)
    expect(exec(["freeze", "H-001", dir, "--by", "alice", "--without-innovation", "A replication."]).exit).toBe(EXIT.OK)
    expect(read(dir, HYPOTHESIS)).toContain("innovation_waiver:")
    expect(found(dir)).toEqual(["W-INNOVATION-WAIVED"])
    expect(issuesOf(dir).find((i) => i.code === "W-INNOVATION-WAIVED")?.message).toContain("A replication.")
  })

  it("can be waived before there is a decision rule, and the record is not overwritten", () => {
    const dir = copyFixture("valid-minimal")
    requiring(dir)
    edit(dir, HYPOTHESIS, (t) => t.replace(/^decision_rule:\n(?:[ \t].*\n)+/m, ""))
    expect(read(dir, HYPOTHESIS)).not.toContain("decision_rule")
    expect(exec(["waive", "H-001", dir, "--by", "alice", "--reason", "  "]).exit).toBe(EXIT.USAGE)
    expect(exec(["waive", "H-001", dir, "--by", "nobody", "--reason", "A replication."]).exit).toBe(EXIT.USAGE)
    expect(json(["waive", "H-001", dir, "--by", "alice", "--reason", "A replication."])).toMatchObject({ changed: true, innovation_waiver: { by: "alice", reason: "A replication." } })
    expect(issuesOf(dir).find((i) => i.code === "W-INNOVATION-WAIVED")?.message).toContain("A replication.")
    const written = read(dir, HYPOTHESIS)
    expect(json(["waive", "H-001", dir, "--by", "alice", "--reason", "A replication."]).changed).toBe(false)
    expect(exec(["waive", "H-001", dir, "--by", "alice", "--reason", "Something else."]).exit).toBe(EXIT.FAILED)
    expect(read(dir, HYPOTHESIS)).toBe(written)
  })

  it("lets a waived rule be frozen", () => {
    const dir = copyFixture("valid-minimal")
    requiring(dir)
    unfrozen(dir)
    expect(exec(["waive", "H-001", dir, "--by", "alice", "--reason", "A replication."]).exit).toBe(EXIT.OK)
    expect(exec(["freeze", "H-001", dir, "--by", "alice"]).exit).toBe(EXIT.OK)
    expect(found(dir)).toEqual(["W-INNOVATION-WAIVED"])
  })

  it("can be waived after the rule was frozen, which keeps the frozen hash valid", () => {
    const dir = copyFixture("valid-minimal")
    requiring(dir)
    expect(found(dir)).toEqual(["E-NO-INNOVATION"])
    expect(exec(["waive", "H-001", dir, "--by", "alice", "--reason", "A replication."]).exit).toBe(EXIT.OK)
    expect(found(dir)).toEqual(["W-INNOVATION-WAIVED"])
  })

  it("refuses a waiver when there is nothing to waive", () => {
    const dir = copyFixture("valid-minimal")
    addInnovation(dir)
    expect(exec(["freeze", "H-001", dir, "--by", "alice", "--without-innovation", "x"]).exit).toBe(EXIT.USAGE)
    expect(exec(["waive", "H-001", dir, "--by", "alice", "--reason", "x"]).exit).toBe(EXIT.USAGE)
  })

  it("reports an assessment that does not say who judged and why, and a judge who is not a member", () => {
    const dir = copyFixture("valid-minimal")
    addInnovation(dir)
    edit(dir, "innovations/I-001.yaml", (t) => t.replace(/assessment: .*\n/, "assessment: {result: maybe, by: claude}\n"))
    const all = codes(dir)
    expect(all.filter((c) => c === "E-INNOVATION")).toHaveLength(3)
    expect(all).toContain("E-ACTOR")
  })

  it("is created, linked, listed and retired by the commands", () => {
    const dir = copyFixture("valid-minimal")
    expect(exec(["new", "innovation", dir, "--title", "Faster", "--hypothesis", "H-001", "--by", "alice"]).exit).toBe(EXIT.USAGE)
    expect(exec(["new", "innovation", dir, "--title", "Faster", "--hypothesis", "H-001", "--type", "advance", "--by", "alice"]).exit).toBe(EXIT.OK)
    expect(exec(["link", "I-001", "S-001", dir, "--done", "Measured it once.", "--difference", "Measures it over a range."]).exit).toBe(EXIT.OK)
    expect(read(dir, "innovations/I-001.yaml")).toContain("difference: Measures it over a range.")
    expect(codes(dir)).not.toContain("E-REF")
    expect(exec(["ls", dir, "--kind", "innovation"]).out).toBe("I-001  innovation  Faster\n")
    expect(exec(["used-by", "S-001", dir]).out).toContain("I-001")
    expect(exec(["retire", "I-001", dir]).exit).toBe(EXIT.OK)
    expect(codes(dir)).not.toContain("W-INNOVATION-OPEN")
  })
})
