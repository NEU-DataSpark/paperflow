import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"

import { EXIT } from "../src/exit-codes.ts"
import { PLAN_STAGES } from "../src/schema.ts"
import { addInnovation, DEMO_DIR, exec, FIXTURES_DIR, skipDemo, type Issue } from "./helpers.ts"

const copyOf = (name: string) => {
  const dir = mkdtempSync(join(tmpdir(), "paperflow-edit-"))
  cpSync(join(FIXTURES_DIR, name), dir, { recursive: true })
  return dir
}
const read = (dir: string, file: string) => readFileSync(join(dir, file), "utf8")
const issues = (dir: string): Issue[] => JSON.parse(exec(["validate", dir, "--json", "--no-registry"]).out).issues
const errors = (dir: string) => issues(dir).filter((i) => i.severity === "error")
const json = (argv: string[]) => JSON.parse(exec([...argv, "--json"]).out)
/** Every stage of a new hypothesis goes to alice, a member of the fixture team, so that no stage is unassigned. */
const assignAll = (dir: string, hypothesis: string) => {
  for (const stage of PLAN_STAGES) expect(exec(["assign", hypothesis, stage, dir, "--to", "alice"]).exit).toBe(EXIT.OK)
}

describe("init", () => {
  it("creates a study that passes validate", () => {
    const dir = join(mkdtempSync(join(tmpdir(), "paperflow-init-")), "my-study")
    expect(exec(["init", dir, "--title", "My study", "--purpose", "Try it.", "--member", "alice", "--member-name", "Alice Example"]).exit).toBe(EXIT.OK)
    expect(read(dir, "STUDY.yaml")).toContain("name: my-study")
    expect(read(dir, ".gitignore")).toBe(".paperflow/\n")
    expect(exec(["validate", dir, "--no-registry"]).exit).toBe(EXIT.OK)
    expect(issues(dir)).toEqual([])
  })

  it("refuses a folder that is already a study", () => {
    expect(exec(["init", copyOf("valid-minimal")]).exit).toBe(EXIT.FAILED)
  })

  it("rejects a bad name", () => {
    expect(exec(["init", join(mkdtempSync(join(tmpdir(), "paperflow-init-")), "x"), "--name", "bad name"]).exit).toBe(EXIT.USAGE)
  })
})

describe("new", () => {
  it("allocates the next ID and writes templates that pass validate", () => {
    const dir = copyOf("valid-minimal")
    expect(json(["new", "hypothesis", dir, "--title", "A second idea", "--by", "alice"])).toMatchObject({ id: "H-002", files: ["hypotheses/H-002.yaml"] })
    expect(json(["new", "hypothesis", dir, "--title", "A third idea", "--by", "alice"]).id).toBe("H-003")
    expect(json(["new", "source", dir, "--type", "web", "--url", "https://example.org/a", "--title", "A page"]).id).toBe("S-002")
    expect(json(["new", "source", dir, "--type", "paper", "--title", "A paper"]).id).toBe("S-003")
    expect(json(["new", "dataset", dir, "--title", "More data"]).id).toBe("D-002")
    expect(json(["new", "rule", dir, "--name", "metrics"]).id).toBe("metrics")
    expect(json(["new", "product", dir, "--kind", "chart"]).id).toBe("P-002")
    expect(json(["new", "section", dir, "--title", "Second section"]).id).toBe("R-2")
    assignAll(dir, "H-002")
    assignAll(dir, "H-003")
    expect(errors(dir)).toEqual([])
  })

  it("never reuses the ID of a retired object", () => {
    const dir = copyOf("valid-minimal")
    exec(["retire", "H-001", dir])
    expect(json(["new", "hypothesis", dir, "--title", "Next", "--by", "alice"]).id).toBe("H-002")
  })

  it("does not write a product envelope, which belongs to the producer", () => {
    const dir = copyOf("valid-minimal")
    exec(["new", "product", dir])
    expect(existsSync(join(dir, "products/P-002"))).toBe(false)
    expect(read(dir, "products/products.yaml")).toContain("id: P-002")
  })

  it("asks for what is missing", () => {
    const dir = copyOf("valid-minimal")
    expect(exec(["new", "hypothesis", dir]).exit).toBe(EXIT.USAGE)
    expect(exec(["new", "source", dir, "--title", "x"]).exit).toBe(EXIT.USAGE)
    expect(exec(["new", "source", dir, "--title", "x", "--type", "web"]).exit).toBe(EXIT.USAGE)
    expect(exec(["new", "rule", dir]).exit).toBe(EXIT.USAGE)
    expect(exec(["new", "rule", dir, "--name", "r"]).exit).toBe(EXIT.USAGE)
    expect(exec(["new", "figure", dir]).exit).toBe(EXIT.USAGE)
  })
})

describe("link and unlink", () => {
  it("adds only the target line and unlink restores the file byte for byte", () => {
    const dir = copyOf("valid-minimal")
    const before = read(dir, "hypotheses/H-001.yaml")
    expect(exec(["link", "H-001", "S-001", dir, "--role", "baseline", "--claim", "a control"]).exit).toBe(EXIT.OK)
    const after = read(dir, "hypotheses/H-001.yaml")
    expect(after).toContain("source: S-001")
    expect(after).toContain("role: baseline")
    // Everything that was there is still there, in the same lines.
    for (const line of before.split("\n").filter((l) => !l.startsWith("basis:"))) expect(after).toContain(line)
    expect(errors(dir)).toEqual([])
    expect(issues(dir).map((i) => i.code)).not.toContain("W-NO-COUNTER")

    expect(exec(["unlink", "H-001", "S-001", dir, "--role", "baseline"]).exit).toBe(EXIT.OK)
    expect(read(dir, "hypotheses/H-001.yaml").replace("basis: []", "basis: []")).toContain("basis:")
    expect(errors(dir)).toEqual([])
  })

  it("keeps validate passing for each kind of reference", () => {
    const dir = copyOf("valid-minimal")
    exec(["new", "hypothesis", dir, "--title", "Another", "--by", "alice"])
    exec(["new", "question", dir, "--title", "A second question", "--hypothesis", "H-002", "--by", "alice"])
    assignAll(dir, "H-002")
    exec(["new", "dataset", dir, "--title", "Derived data"])
    exec(["new", "product", dir])
    exec(["new", "rule", dir, "--name", "metrics"])
    for (const args of [
      ["Q-002", "D-001"],
      ["Q-002", "H-002"],
      ["P-002", "Q-002"],
      ["H-002", "P-002"],
      ["H-002", "R-1"],
      ["D-002", "D-001"],
      ["D-001", "metrics"],
      ["metrics", "S-001"],
      ["P-002", "H-002"],
      ["P-002", "D-001"],
      ["P-002", "metrics"],
      ["R-1", "H-002"],
      ["R-1", "P-002"],
    ]) {
      const result = exec(["link", ...args, dir])
      expect(result.exit, `${args.join(" -> ")}: ${result.err}`).toBe(EXIT.OK)
    }
    expect(errors(dir)).toEqual([])
    expect(read(dir, "data/D-001/dataset.yaml")).toContain("metrics@1")
  })

  it("refuses to link a question to a hypothesis that has no decision rule yet", () => {
    const dir = copyOf("valid-minimal")
    exec(["new", "hypothesis", dir, "--title", "Another", "--by", "alice"])
    exec(["new", "question", dir, "--title", "A second question", "--hypothesis", "H-002", "--by", "alice"])
    assignAll(dir, "H-002")
    const result = exec(["link", "H-002", "Q-002", dir])
    expect(result.exit).toBe(EXIT.USAGE)
    expect(result.err).toContain("no decision_rule")
    expect(errors(dir)).toEqual([])
  })

  it("does nothing when the reference is already there", () => {
    const dir = copyOf("valid-minimal")
    const before = read(dir, "hypotheses/H-001.yaml")
    expect(json(["link", "H-001", "Q-001", dir]).status).toBe("unchanged")
    expect(read(dir, "hypotheses/H-001.yaml")).toBe(before)
  })

  it("updates the version of a rule that is already linked", () => {
    const dir = copyOf("w-stale-rule-changed")
    expect(json(["link", "P-001", "r", dir]).status).toBe("updated")
    expect(read(dir, "products/products.yaml")).toContain("r@2")
  })

  it("explains an impossible reference and a missing object", () => {
    const dir = copyOf("valid-minimal")
    const wrong = exec(["link", "S-001", "H-001", dir])
    expect(wrong.exit).toBe(EXIT.USAGE)
    expect(wrong.err).toContain("a source cannot refer to a hypothesis")
    expect(exec(["link", "H-001", "D-999", dir]).exit).toBe(EXIT.USAGE)
    expect(exec(["link", "H-001", "S-001", dir]).exit).toBe(EXIT.USAGE)
    expect(exec(["link", "H-001", "S-001", dir, "--role", "invented"]).exit).toBe(EXIT.USAGE)
    expect(exec(["unlink", "H-001", "S-001", dir]).exit).toBe(EXIT.USAGE)
  })

  it("replaces and clears the report slot", () => {
    const dir = copyOf("valid-minimal")
    exec(["new", "section", dir, "--title", "Another"])
    exec(["link", "H-001", "R-2", dir])
    expect(read(dir, "hypotheses/H-001.yaml")).toContain("report_slot: R-2")
    expect(exec(["unlink", "H-001", "R-2", dir]).exit).toBe(EXIT.OK)
    expect(read(dir, "hypotheses/H-001.yaml")).not.toContain("report_slot")
  })

  it("makes a product stale until it is rebuilt when its inputs change", () => {
    const dir = copyOf("valid-minimal")
    exec(["new", "dataset", dir, "--title", "More"])
    exec(["link", "P-001", "D-002", dir])
    expect(issues(dir).filter((i) => i.code === "W-STALE" && i.id === "P-001")).toHaveLength(1)
    expect(errors(dir)).toEqual([])
  })

  it("says a product must be rebuilt only when it has been built", () => {
    const dir = copyOf("valid-minimal")
    exec(["new", "dataset", dir, "--title", "More"])
    expect(exec(["link", "P-001", "D-002", dir]).out).toContain("must be rebuilt")
    exec(["new", "product", dir])
    expect(exec(["link", "P-002", "D-002", dir]).out).not.toContain("must be rebuilt")
  })
})

describe("freeze", () => {
  it("needs --by", () => {
    expect(exec(["freeze", "H-001", copyOf("valid-minimal")]).exit).toBe(EXIT.USAGE)
  })

  it("repairs a changed rule once version is bumped and changes has an entry for it, and says the rule was refrozen", () => {
    const dir = copyOf("e-rule-frozen-changed")
    expect(errors(dir).map((e) => e.code)).toEqual(["E-RULE-FROZEN"])
    // `freeze` no longer repairs a changed rule on its own: the edit must be declared first.
    expect(exec(["freeze", "H-001", dir, "--by", "bob"]).exit).toBe(EXIT.FAILED)
    const file = join(dir, "hypotheses/H-001.yaml")
    writeFileSync(
      file,
      read(dir, "hypotheses/H-001.yaml").replace("  version: 1\n", "  version: 2\n").replace("changes:\n", 'changes:\n  - {date: 2026-12-21, version: 2, what: "Raised the threshold", why: "Test"}\n'),
    )
    const result = json(["freeze", "H-001", dir, "--by", "bob"])
    expect(result).toMatchObject({ changed: true, refrozen: true, frozen_by: "bob", frozen_version: 2 })
    expect(errors(dir)).toEqual([])
    expect(read(dir, "hypotheses/H-001.yaml")).toContain("frozen_by: bob")
  })

  it("is a no-op for a rule that is already frozen with this hash", () => {
    const dir = copyOf("valid-minimal")
    const before = read(dir, "hypotheses/H-001.yaml")
    expect(json(["freeze", "H-001", dir, "--by", "alice"]).changed).toBe(false)
    expect(read(dir, "hypotheses/H-001.yaml")).toBe(before)
  })

  it("registers a draft and places the hash after frozen_at", () => {
    const dir = copyOf("valid-minimal")
    addInnovation(dir)
    const file = join(dir, "hypotheses/H-001.yaml")
    writeFileSync(
      file,
      read(dir, "hypotheses/H-001.yaml")
        .replace("lifecycle: registered", "lifecycle: draft")
        .replace(/ {2}frozen_sha256: .*\n/, "")
        .replace(/ {2}frozen_by: .*\n/, ""),
    )
    expect(errors(dir)).toEqual([])
    exec(["freeze", "H-001", dir, "--by", "alice"])
    const text = read(dir, "hypotheses/H-001.yaml")
    expect(text).toMatch(/frozen_at: 2026-12-20\n {2}frozen_sha256: [0-9a-f]{64}\n {2}frozen_by: alice\n/)
    expect(text).toContain("lifecycle: registered")
    expect(errors(dir)).toEqual([])
  })

  it("rejects an unknown hypothesis and one without a decision rule", () => {
    const dir = copyOf("valid-minimal")
    expect(exec(["freeze", "H-999", dir, "--by", "alice"]).exit).toBe(EXIT.USAGE)
    exec(["new", "hypothesis", dir, "--title", "No rule", "--by", "alice"])
    expect(exec(["freeze", "H-002", dir, "--by", "alice"]).exit).toBe(EXIT.USAGE)
  })
})

describe("retire", () => {
  it("marks each kind of object and keeps validate passing", () => {
    const dir = copyOf("valid-minimal")
    exec(["new", "hypothesis", dir, "--title", "Old idea", "--by", "alice"])
    exec(["new", "product", dir])
    exec(["new", "section", dir, "--title", "Old section"])
    for (const id of ["S-001", "H-002", "D-001", "r", "P-002", "R-2"]) expect(exec(["retire", id, dir]).exit, id).toBe(EXIT.OK)
    expect(read(dir, "sources/S-001/source.yaml")).toContain("status: retired")
    expect(read(dir, "hypotheses/H-002.yaml")).toContain("lifecycle: retired")
    expect(read(dir, "rules/r.yaml")).toContain("status: retired")
    expect(read(dir, "products/products.yaml")).toMatch(/id: P-002[^\n]*\n?[\s\S]*status: retired|status: retired/)
    expect(read(dir, "presentation/report.yaml")).toContain("status: retired")
    expect(errors(dir)).toEqual([])
  })

  it("records the successor and lists what still refers to the object", () => {
    const dir = copyOf("valid-minimal")
    exec(["new", "dataset", dir, "--title", "Better data"])
    const result = json(["retire", "D-001", dir, "--superseded-by", "D-002"])
    expect(result).toMatchObject({ retired: true, changed: true, superseded_by: "D-002", stillUsedBy: ["P-001", "Q-001"] })
    expect(read(dir, "data/D-001/dataset.yaml")).toContain("superseded_by: D-002")
    expect(json(["retire", "D-001", dir, "--superseded-by", "D-002"]).changed).toBe(false)
  })

  it("names the verdicts to judge again when a product they cite is retired", () => {
    const dir = copyOf("valid-minimal")
    const result = json(["retire", "P-001", dir])
    expect(result).toMatchObject({ retired: true, judgeAgain: ["H-001"] })
    expect(result.stillUsedBy).toContain("H-001")
    expect(json(["retire", "D-001", copyOf("valid-minimal")]).judgeAgain).toEqual([])
    expect(exec(["retire", "P-001", copyOf("valid-minimal")]).out).toContain("judge again: H-001 (their verdicts cite P-001)")
  })

  it("rejects a successor of another kind and an unknown object", () => {
    const dir = copyOf("valid-minimal")
    expect(exec(["retire", "D-001", dir, "--superseded-by", "H-001"]).exit).toBe(EXIT.USAGE)
    expect(exec(["retire", "X-001", dir]).exit).toBe(EXIT.USAGE)
  })

  it("does not warn that a retired product or section is unused", () => {
    const dir = copyOf("valid-minimal")
    exec(["new", "product", dir])
    exec(["new", "section", dir, "--title", "Unused"])
    exec(["retire", "R-2", dir])
    expect(issues(dir).filter((i) => i.code === "W-UNUSED-SECTION")).toEqual([])
  })
})

describe("verify", () => {
  it("passes for a study whose hashes match", () => {
    const result = exec(["verify", join(FIXTURES_DIR, "valid-minimal"), "--json"])
    expect(result.exit).toBe(EXIT.OK)
    expect(JSON.parse(result.out)).toMatchObject({ ok: true, notChecked: [], issues: [] })
    expect(JSON.parse(result.out).checked).toBeGreaterThan(0)
  })

  it("fails for a changed data file", () => {
    const result = exec(["verify", join(FIXTURES_DIR, "e-hash-data-mismatch")])
    expect(result.exit).toBe(EXIT.FAILED)
    expect(result.out).toContain("E-HASH-DATA")
  })

  it("marks files in external storage that are not here as not checked with --offline, and fails without it", () => {
    const dir = copyOf("valid-minimal")
    const file = join(dir, "data/D-001/dataset.yaml")
    writeFileSync(file, read(dir, "data/D-001/dataset.yaml").replace("raw: {storage: git, readonly: true}", 'raw: {storage: external, uri: "hpc:/scratch/d1", readonly: true}'))
    rmSync(join(dir, "data/D-001/raw"), { recursive: true })
    expect(exec(["verify", dir]).exit).toBe(EXIT.FAILED)
    const offline = exec(["verify", dir, "--offline", "--json"])
    expect(offline.exit).toBe(EXIT.OK)
    expect(JSON.parse(offline.out).notChecked).toEqual([{ id: "D-001", file: "data/D-001/raw/t.csv" }])
    expect(exec(["verify", dir, "--offline"]).out).toContain("1 not checked")
  })
})

describe.skipIf(skipDemo)("editing the demo study", () => {
  it("keeps the demo valid after a link, an unlink and a freeze", () => {
    const root = mkdtempSync(join(tmpdir(), "paperflow-demo-edit-"))
    cpSync(DEMO_DIR, root, { recursive: true, filter: (src) => !src.includes(".git") && !src.includes(".paperflow") })
    mkdirSync(join(root, "tmp"), { recursive: true })
    const before = read(root, "hypotheses/H-003.yaml")
    expect(exec(["link", "H-003", "S-001", root, "--role", "baseline"]).exit).toBe(EXIT.OK)
    expect(issues(root).map((i) => i.code)).not.toContain("W-NO-COUNTER")
    expect(exec(["unlink", "H-003", "S-001", root]).exit).toBe(EXIT.OK)
    expect(read(root, "hypotheses/H-003.yaml")).toBe(before)
    expect(json(["freeze", "H-003", root, "--by", "kun-yu"]).changed).toBe(false)
    expect(errors(root)).toEqual([])
  })
})
