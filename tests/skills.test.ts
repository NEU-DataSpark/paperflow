import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { describe, expect, it } from "vite-plus/test"

import { EXIT } from "../src/exit-codes.ts"
import { exec, type Issue } from "./helpers.ts"

const SKILLS = resolve(import.meta.dirname, "../skills/paperflow")
const SUB_SKILLS = [
  "guide-study",
  "register-source",
  "draft-hypothesis",
  "draft-questions",
  "design-product",
  "write-section",
  "judge-hypothesis",
  "read-status",
  "migrate",
  "write-paper",
  "revise-paper",
]

const front = (file: string) => {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(readFileSync(file, "utf8"))
  const field = (key: string) => new RegExp(`^${key}: (.*)$`, "m").exec(match?.[1] ?? "")?.[1]
  return { name: field("name"), description: field("description") }
}

const markdownFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? markdownFiles(join(dir, e.name)) : e.name.endsWith(".md") ? [join(dir, e.name)] : []))

describe("skills", () => {
  it("has a SKILL.md whose name equals its folder and that says when to use it", () => {
    for (const [folder, dir] of [["paperflow", SKILLS], ...SUB_SKILLS.map((s) => [s, join(SKILLS, s)] as const)] as const) {
      const meta = front(join(dir, "SKILL.md"))
      expect(meta.name, folder).toBe(folder)
      expect(meta.description?.length ?? 0, folder).toBeGreaterThan(80)
      expect(meta.description, folder).toContain("Use when")
    }
  })

  it("links only to files that exist, and is written in English", () => {
    for (const file of markdownFiles(SKILLS)) {
      const text = readFileSync(file, "utf8")
      expect(/[\u3000-\u9fff\uff00-\uffef]/.test(text), file).toBe(false)
      for (const [, target] of text.matchAll(/\]\((?!https?:|#)([^)#]+)(?:#[^)]*)?\)/g)) expect(existsSync(resolve(dirname(file), target!)), `${file} -> ${target}`).toBe(true)
    }
  })

  it("needs no Python: no Skill mentions it or the old hash script, and the script is gone", () => {
    expect(existsSync(join(SKILLS, "scripts"))).toBe(false)
    for (const file of markdownFiles(SKILLS)) expect(/python|hashes\.py/i.test(readFileSync(file, "utf8")), file).toBe(false)
  })

  it("mentions only commands the CLI has", () => {
    const help = exec(["--help"]).out
    const commands = new Set<string>()
    for (const file of markdownFiles(SKILLS)) for (const [, command] of readFileSync(file, "utf8").matchAll(/`paperflow ([a-z][a-z-]*)/g)) commands.add(command!)
    for (const command of commands) expect(help, command).toMatch(new RegExp(`^  ${command}\\b`, "m"))
  })
})

describe("a study built from nothing by following the skills", () => {
  const pf = (...argv: string[]) => {
    const result = exec(argv)
    expect(result.exit, `${argv.join(" ")}\n${result.out}${result.err}`).toBe(EXIT.OK)
  }

  it("passes validate with no errors and no warnings", () => {
    const dir = join(mkdtempSync(join(tmpdir(), "paperflow-skills-")), "commute")
    const at = (file: string) => join(dir, file)
    const edit = (file: string, change: (text: string) => string) => writeFileSync(at(file), change(readFileSync(at(file), "utf8")))

    pf("init", dir, "--title", "Is integer multiplication commutative?", "--purpose", "Acceptance study.")

    // register-source
    pf("new", "source", dir, "--type", "document", "--title", "Notes on algebraic laws")
    const text = "Addition and multiplication of integers are commutative. Subtraction and division are not commutative.\n"
    writeFileSync(at("sources/S-001/original.txt"), text)
    writeFileSync(at("sources/S-001/text.txt"), text)
    appendFileSync(at("sources/S-001/source.yaml"), "copy: {file: original.txt, text: text.txt}\nverified: {status: verified, by: llm, date: 2026-12-20, method: read}\n")
    pf("seal", "S-001", dir)

    // draft-hypothesis: the rule is frozen before the data exists
    pf("new", "hypothesis", dir, "--title", "Multiplication of integers is commutative")
    pf(
      "new",
      "question",
      dir,
      "--title",
      "Do sampled integer pairs commute?",
      "--hypothesis",
      "H-001",
      "--question",
      "Among random integer pairs, does any pair give different products in the two orders?",
    )
    pf("new", "dataset", dir, "--title", "Random integer pairs")
    pf("new", "product", dir, "--kind", "table")
    pf("new", "rule", dir, "--name", "exact")
    pf("new", "section", dir, "--title", "Result")
    pf("link", "H-001", "S-001", dir, "--role", "motivates", "--quote", "Addition and multiplication of integers are commutative")
    pf("link", "H-001", "S-001", dir, "--role", "counterexample", "--quote", "Subtraction and division are not commutative")
    for (const target of ["P-001", "R-1"]) pf("link", "H-001", target, dir)
    pf("link", "Q-001", "D-001", dir)
    pf("link", "D-001", "exact", dir)
    for (const target of ["exact", "D-001", "H-001", "Q-001"]) pf("link", "P-001", target, dir)
    edit("hypotheses/H-001.yaml", (t) =>
      t
        .replace("lifecycle: draft", "lifecycle: registered\nregistered_at: 2026-12-20")
        .replace(
          "changes: []",
          [
            "decision_rule:",
            "  version: 1",
            "  frozen_at: 2026-12-20",
            "  questions: [Q-001]",
            "  tests:",
            '    - {id: T1, question: Q-001, product: P-001, where: {domain: integer}, field: violations, op: "==", value: 0}',
            '    - {id: T2, question: Q-001, product: P-001, where: {domain: integer}, field: violations, op: ">", value: 0}',
            "  support_if: {all: [T1]}",
            "  refute_if: {any: [T2]}",
            "changes:",
            '  - {date: 2026-12-20, what: "Created", why: "Frozen before the data was collected"}',
          ].join("\n"),
        ),
    )
    pf("freeze", "H-001", dir, "--by", "llm")

    // design-product: data, manifest, product envelope
    mkdirSync(at("data/D-001/raw"), { recursive: true })
    mkdirSync(at("data/D-001/derived"), { recursive: true })
    writeFileSync(at("data/D-001/raw/pairs.csv"), "a,b,ab,ba\n2,3,6,6\n-4,5,-20,-20\n")
    writeFileSync(at("data/D-001/derived/summary.csv"), "domain,n,violations\ninteger,2,0\n")
    edit(
      "data/D-001/dataset.yaml",
      (t) =>
        t.replace(
          "tables: []",
          "tables:\n  - name: summary\n    file: derived/summary.csv\n    key: [domain]\n    columns: [{name: domain, type: string, role: key}, {name: n, type: int, role: measure}, {name: violations, type: int, role: measure}]",
        ) + "collected_at: 2026-12-21\n",
    )
    pf("manifest", "D-001", dir)
    mkdirSync(at("products/P-001"), { recursive: true })
    writeFileSync(at("products/P-001/data.csv"), readFileSync(at("data/D-001/derived/summary.csv")))
    const envelope = {
      id: "P-001",
      schema_version: "1.0",
      kind: "table",
      title: "Commutativity check",
      question: "Do sampled pairs give the same product in both orders?",
      answers: ["Q-001"],
      tests: ["H-001"],
      inputs: [{ ref: "D-001", sha256: "" }],
      rules: [{ name: "exact", version: 1, sha256: "" }],
      code: { commit: null, sha256: null },
      params: {},
      outputs: [{ role: "data", path: "data.csv", sha256: "" }],
      key: ["domain"],
      columns: [
        { name: "domain", type: "string", role: "key" },
        { name: "n", type: "int", role: "measure" },
        { name: "violations", type: "int", role: "measure" },
      ],
      limits: [{ text: "No counterexample in a sample is not a proof.", severity: "warn" }],
      status: "ok",
      status_note: "",
      links: [],
    }
    writeFileSync(at("products/P-001/product.json"), JSON.stringify(envelope, null, 2) + "\n")
    pf("seal", "P-001", dir)

    // write-section
    pf("link", "R-1", "H-001", dir)
    pf("link", "R-1", "P-001", dir)
    edit("presentation/report.yaml", (t) =>
      t.replace('opening: ""', 'opening: "No sampled pair gave different products."').replace("blocks: []", 'blocks: [{text: "text.md#r-1"}, {product: P-001, as: table}]'),
    )
    writeFileSync(
      at("presentation/text.md"),
      "## r-1\n\nThe source says multiplication is commutative ({{cite:S-001}}). Of {{cell:P-001#integer@n}} pairs, {{cell:P-001#integer@violations}} differ. This is not a proof.\n",
    )

    // judge-hypothesis: a different actor than the one who verified the source and froze the rule, or validate reports W-SAME-ACTOR
    appendFileSync(
      at("hypotheses/H-001.yaml"),
      "verdict:\n  status: supported\n  judged_by: A. Reviewer\n  judged_at: 2026-12-21\n  evidence: [P-001]\n  reasons: T1 holds and T2 does not. This is not a proof.\n",
    )

    const issues = JSON.parse(exec(["validate", dir, "--json", "--no-registry"]).out).issues as Issue[]
    expect(issues).toEqual([])
    expect(exec(["verify", dir]).exit).toBe(EXIT.OK)
    expect(exec(["trace", "P-001#integer@violations", dir]).out).toContain("S-001")
  })
})
