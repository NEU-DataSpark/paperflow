import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"

import { EXIT } from "../src/exit-codes.ts"
import { ruleContentHash, sha256 } from "../src/hash.ts"
import { DEMO_DIR, copyFixture, exec, issuesOf, skipDemo } from "./helpers.ts"

const read = (dir: string, file: string) => readFileSync(join(dir, file), "utf8")
const write = (dir: string, file: string, text: string) => writeFileSync(join(dir, file), text)
const codes = (dir: string) => issuesOf(dir).map((i) => i.code)

describe("ruleContentHash", () => {
  const rule = { name: "r", version: 1, params: { k: 1 }, definitions: { a: "b" } }

  it("covers only version, params and definitions", () => {
    const base = ruleContentHash(rule)
    expect(ruleContentHash({ ...rule, cites: [{ source: "S-001" }] })).toBe(base)
    expect(ruleContentHash({ ...rule, changes: [{ date: "2026-12-20", what: "x" }] })).toBe(base)
    expect(ruleContentHash({ ...rule, status: "retired", name: "other" })).toBe(base)
    expect(ruleContentHash({ ...rule, version: 2 })).not.toBe(base)
    expect(ruleContentHash({ ...rule, params: { k: 2 } })).not.toBe(base)
    expect(ruleContentHash({ ...rule, definitions: { a: "c" } })).not.toBe(base)
  })

  it("does not depend on key order, and treats missing params and definitions as empty", () => {
    expect(ruleContentHash({ version: 1, params: { b: 1, a: 2 }, definitions: {} })).toBe(ruleContentHash({ definitions: {}, params: { a: 2, b: 1 }, version: 1 }))
    expect(ruleContentHash({ version: 1 })).toBe(ruleContentHash({ version: 1, params: {}, definitions: {} }))
  })

  it("is the SHA-256 of the canonical JSON of those three fields", () => {
    expect(ruleContentHash(rule)).toBe(sha256('{"definitions":{"a":"b"},"params":{"k":1},"version":1}'))
  })
})

describe("a product stays fresh when only what the rule cites or records changes", () => {
  it("starts fresh", () => {
    expect(codes(copyFixture("valid-minimal"))).not.toContain("W-STALE")
  })

  it("is not made stale by `paperflow link <rule> <source>`", () => {
    const dir = copyFixture("valid-minimal")
    expect(exec(["link", "r", "S-001", dir]).exit).toBe(EXIT.OK)
    expect(read(dir, "rules/r.yaml")).toContain("cites")
    const found = codes(dir)
    expect(found).not.toContain("W-STALE")
    expect(found).not.toContain("W-EVIDENCE-PARTIAL")
  })

  it("is not made stale by a new `changes` entry", () => {
    const dir = copyFixture("valid-minimal")
    write(dir, "rules/r.yaml", `${read(dir, "rules/r.yaml")}changes:\n  - {version: 1, date: 2026-12-21, what: "Clarified the note"}\n`)
    expect(codes(dir)).not.toContain("W-STALE")
  })

  it("is made stale when `params` change, even without a version bump", () => {
    const dir = copyFixture("valid-minimal")
    write(dir, "rules/r.yaml", read(dir, "rules/r.yaml").replace("k: 1", "k: 2"))
    const stale = issuesOf(dir).filter((i) => i.code === "W-STALE")
    expect(stale.map((i) => i.id)).toEqual(["P-001"])
    expect(stale[0]!.message).toContain("rule r changed without a version bump")
  })

  it("is made stale when `definitions` change", () => {
    const dir = copyFixture("valid-minimal")
    write(dir, "rules/r.yaml", `${read(dir, "rules/r.yaml")}definitions: {term: "a new definition"}\n`)
    expect(codes(dir)).toContain("W-STALE")
  })
})

describe("an envelope sealed with the old whole-file rule hash", () => {
  /** The envelope of valid-minimal with the rule hash the CLI wrote when it hashed the whole file: the SHA-256 of the whole rule file. */
  function legacy() {
    const dir = copyFixture("valid-minimal")
    const envelope = JSON.parse(read(dir, "products/P-001/product.json"))
    envelope.rules[0].sha256 = sha256(readFileSync(join(dir, "rules/r.yaml")))
    write(dir, "products/P-001/product.json", `${JSON.stringify(envelope, null, 2)}\n`)
    return dir
  }

  it("is reported once as stale, with a message that says the hash scheme changed", () => {
    const dir = legacy()
    const stale = issuesOf(dir).filter((i) => i.code === "W-STALE")
    expect(stale).toHaveLength(1)
    expect(stale[0]!.message).toContain("whole-file hash scheme")
    expect(stale[0]!.message).toContain("paperflow seal P-001")
  })

  it("is accepted again after `paperflow seal`", () => {
    const dir = legacy()
    expect(exec(["seal", "P-001", dir]).exit).toBe(EXIT.OK)
    expect(codes(dir)).not.toContain("W-STALE")
  })
})

describe.skipIf(skipDemo)("a citation added to the rule of the demo", () => {
  it("leaves every product fresh and every verdict without W-EVIDENCE-PARTIAL", () => {
    const root = mkdtempSync(join(tmpdir(), "paperflow-demo-rule-"))
    cpSync(DEMO_DIR, root, { recursive: true, filter: (src) => !src.includes(".git") && !src.includes(".paperflow") })
    const before = codes(root)
    expect(before).not.toContain("W-STALE")
    expect(exec(["link", "equality", "S-001", root]).exit).toBe(EXIT.OK)
    expect(read(root, "rules/equality.yaml")).toContain("cites")
    expect(codes(root)).toEqual(before)
  })
})
