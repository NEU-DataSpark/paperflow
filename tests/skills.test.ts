import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { createHash } from "node:crypto"
import { describe, expect, it } from "vite-plus/test"
import { parse, stringify } from "yaml"

import { EXIT } from "../src/exit-codes.ts"
import { commitAll, exec, git, gitInit, type Issue } from "./helpers.ts"

const SKILLS = resolve(import.meta.dirname, "../skills/paperflow")
const SUB_SKILLS = [
  "guide-study",
  "register-source",
  "survey-innovation",
  "draft-hypothesis",
  "draft-questions",
  "design-product",
  "analyze-data",
  "write-section",
  "judge-hypothesis",
  "read-status",
  "migrate",
  "write-paper",
  "write-poster",
  "revise-paper",
  "battle-test-paper",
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

/** A hash of the names and contents of every file under a folder. */
function treeHash(dir: string): string {
  const hash = createHash("sha256")
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true }).toSorted((a, b) => a.name.localeCompare(b.name))) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) walk(path)
      else hash.update(`${path.slice(dir.length)}\0`).update(readFileSync(path))
    }
  }
  walk(dir)
  return hash.digest("hex")
}

const pf = (...argv: string[]) => {
  const result = exec(argv)
  expect(result.exit, `${argv.join(" ")}\n${result.out}${result.err}`).toBe(EXIT.OK)
}

/** Builds the study "commute" the way the study Skills say, and returns its folder. */
function buildCommuteStudy(root = mkdtempSync(join(tmpdir(), "paperflow-skills-"))): string {
  {
    const dir = join(root, "commute")
    const at = (file: string) => join(dir, file)
    const edit = (file: string, change: (text: string) => string) => writeFileSync(at(file), change(readFileSync(at(file), "utf8")))

    // guide-study: the study starts with its team, and every actor recorded later is one of its members
    pf("init", dir, "--title", "Is integer multiplication commutative?", "--purpose", "Acceptance study.", "--member", "alice", "--member-name", "Alice Example")
    // init lets the first member join today; the dates below are fixed, so the member joins earlier here
    edit("TEAM.yaml", (team) => team.replace(/from: \S+/, "from: 2026-12-01"))
    appendFileSync(at("TEAM.yaml"), "  - {id: bob, name: Bob Example, role: reviewer, from: 2026-12-01}\n")

    // register-source
    pf("new", "source", dir, "--type", "document", "--title", "Notes on algebraic laws")
    const text = "Addition and multiplication of integers are commutative. Subtraction and division are not commutative.\n"
    writeFileSync(at("sources/S-001/original.txt"), text)
    writeFileSync(at("sources/S-001/text.txt"), text)
    appendFileSync(at("sources/S-001/source.yaml"), "copy: {file: original.txt, text: text.txt}\nverified: {status: verified, by: alice, date: 2026-12-20, method: read}\n")
    pf("seal", "S-001", dir)

    // draft-hypothesis: the rule is frozen before the data exists
    pf("new", "hypothesis", dir, "--title", "Multiplication of integers is commutative", "--by", "alice")
    // survey-innovation: look for existing work and record what is new, before the rule is frozen
    pf("new", "innovation", dir, "--title", "A check on sampled pairs", "--hypothesis", "H-001", "--type", "advance", "--by", "alice")
    pf("link", "I-001", "S-001", dir, "--done", "States that multiplication is commutative.", "--difference", "Checks the statement on sampled pairs, with a rule fixed in advance.")
    edit(
      "innovations/I-001.yaml",
      (t) =>
        t
          .replace('statement: ""', "statement: A recorded check of the statement on sampled pairs.")
          .replace("search: []", 'search: [{where: "the notes", query: "commutative pairs", date: 2026-12-20, by: alice, result: "no recorded check"}]') +
        "assessment: {result: not_done, by: alice, date: 2026-12-20, reasons: The search found no recorded check of this kind.}\n",
    )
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
      "--by",
      "alice",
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
    pf("freeze", "H-001", dir, "--by", "alice")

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

    // judge-hypothesis: judged_by is the member ID of whoever judged
    appendFileSync(
      at("hypotheses/H-001.yaml"),
      "verdict:\n  status: supported\n  judged_by: bob\n  judged_at: 2026-12-21\n  evidence: [P-001]\n  reasons: T1 holds and T2 does not. This is not a proof.\n",
    )

    return dir
  }
}

describe("a study built from nothing by following the skills", () => {
  it("passes validate with no errors and no warnings", () => {
    const dir = buildCommuteStudy()
    const issues = JSON.parse(exec(["validate", dir, "--json", "--no-registry"]).out).issues as Issue[]
    expect(issues).toEqual([])
    expect(exec(["verify", dir]).exit).toBe(EXIT.OK)
    expect(exec(["trace", "P-001#integer@violations", dir]).out).toContain("S-001")
  })
})

describe("a paper built from that study by following write-paper and revise-paper", () => {
  const paperIssues = (paper: string) => JSON.parse(exec(["paper", "validate", paper, "--json"]).out).issues as Issue[]
  const codes = (paper: string) => paperIssues(paper).map((i) => i.code)

  /** Replaces a YAML file by changing its parsed form, so the test does not depend on how a command laid the file out. */
  const change = (file: string, edit: (value: any) => void) => {
    const value = parse(readFileSync(file, "utf8"))
    edit(value)
    writeFileSync(file, stringify(value, { lineWidth: 0 }))
  }

  it("goes from init to an export index, through a review comment and a change in the study, with no issue left", () => {
    const study = buildCommuteStudy()
    const paper = join(dirname(study), "paper")
    const at = (file: string) => join(paper, file)

    // write-paper, step 1: create the paper
    pf("paper", "init", paper, "--name", "commute-paper", "--claim", "Integer multiplication is commutative as far as a sample can show.", "--study", "commute=../commute")
    expect(codes(paper)).toContain("W-UNACCOUNTED")

    // step 2: scope. The one hypothesis is a result.
    change(at("scope.yaml"), (v) => {
      v.selected = [{ ref: "commute:H-001", role: "result" }]
    })
    expect(codes(paper)).not.toContain("W-UNACCOUNTED")

    // step 3: inventory and sort. `paper status` counts what has no role; validate names each object.
    expect(exec(["paper", "status", paper]).out).toMatch(/without a role/)
    const unsorted = paperIssues(paper).filter((i) => i.code === "W-UNSORTED")
    expect(unsorted.map((i) => i.id)).toEqual(expect.arrayContaining(["commute:H-001", "commute:P-001", "commute:Q-001", "commute:R-1", "commute:S-001"]))
    const roleOf = (ref: string) => (/:H-/.test(ref) ? "claim" : /:S-/.test(ref) ? "background" : /:(Q|exact)/.test(ref) ? "method" : "evidence")
    change(at("materials.yaml"), (v) => {
      v.items = unsorted.map((i) => ({ ref: i.id, role: roleOf(i.id) }))
    })
    expect(codes(paper)).not.toContain("W-UNSORTED")

    // step 4: outline. An introduction and a discussion of its own text, results taken from the study, an abstract that replaces the report text.
    pf("paper", "new", "section", paper, "--title", "Introduction", "--kind", "introduction")
    pf("paper", "new", "section", paper, "--title", "Results", "--kind", "results", "--from", "commute:R-1")
    pf("paper", "new", "section", paper, "--title", "Abstract", "--kind", "abstract", "--overrides", "commute:R-1")
    pf("paper", "new", "section", paper, "--title", "Discussion", "--kind", "discussion")
    change(at("outline.yaml"), (v) => {
      const section = (id: string) => v.sections.find((s: { id: string }) => s.id === id)
      section("PS-1").uses = ["commute:S-001"]
      section("PS-4").answers = ["commute:H-001"]
      section("PS-4").uses = ["commute:P-001"]
    })
    expect(readFileSync(at("text.md"), "utf8")).toMatch(/## ps-1[\s\S]*## ps-3[\s\S]*## ps-4/)

    // step 5: own text. Numbers are cell references, sources are cite references.
    writeFileSync(
      at("text.md"),
      [
        "## ps-1",
        "",
        "Multiplication of integers is said to be commutative ({{cite:commute:S-001}}).",
        "",
        "## ps-3",
        "",
        "In {{cell:commute:P-001#integer@n}} sampled pairs, {{cell:commute:P-001#integer@violations}} differ in the two orders.",
        "",
        "## ps-4",
        "",
        "The result agrees with the source. A sample does not prove commutativity.",
        "",
      ].join("\n"),
    )

    // A bare number is rejected (step 5), and a cell that does not exist is an error (step 7).
    appendFileSync(at("text.md"), "\nThere were 7 pairs.\n")
    expect(codes(paper)).toContain("E-NUMBER")
    writeFileSync(at("text.md"), readFileSync(at("text.md"), "utf8").replace("\nThere were 7 pairs.\n", ""))
    expect(codes(paper)).not.toContain("E-NUMBER")

    // step 7: check. Nothing is left.
    expect(paperIssues(paper)).toEqual([])

    // step 9 refuses without a snapshot; step 8 takes it; then the export works.
    expect(exec(["paper", "export", paper]).exit).toBe(EXIT.FAILED)
    pf("paper", "snapshot", paper)
    expect(existsSync(at("snapshots/v1.yaml"))).toBe(true)
    const indexFile = join(dirname(paper), "index.json")
    pf("paper", "export", paper, "--out", indexFile)
    const index = JSON.parse(readFileSync(indexFile, "utf8")) as { paper: { snapshot: string }; sections: { id: string; overrides?: string; content: { type: string } }[] }
    expect(index.paper.snapshot).toBe("v1")
    expect(index.sections.map((s) => [s.id, s.content.type])).toEqual([
      ["PS-1", "own"],
      ["PS-2", "report"],
      ["PS-3", "own"],
      ["PS-4", "own"],
    ])

    expect(index.sections.find((x) => x.id === "PS-3")?.overrides).toBe("commute:R-1")

    // The Author puts the study and the paper under Git, as revise-paper needs.
    gitInit(dirname(paper))

    // revise-paper: a comment is recorded, blocks the export until it has a response, and the paper is revised
    pf("paper", "new", "review", paper, "--on", "v1", "--label", "R1", "--gist", "Only two pairs were checked.", "--concern", "commute:P-001", "--concern", "PS-3")
    expect(codes(paper)).toContain("W-REVIEW-PENDING")
    expect(exec(["paper", "export", paper]).exit).toBe(EXIT.FAILED)
    change(at("reviews/V-001.yaml"), (v) => {
      v.disposition = "declined"
    })
    expect(codes(paper)).toContain("E-SCHEMA") // a response is required once it is no longer pending
    change(at("reviews/V-001.yaml"), (v) => {
      v.response = "The sample is a demonstration; the text says that it is not a proof."
      v.responded_by = "A. Author"
    })
    expect(codes(paper)).not.toContain("W-REVIEW-PENDING")
    expect(codes(paper)).not.toContain("E-SCHEMA")

    // The study changes (the Driver's work, in the study). The paper shows what it affects, and the replaced report text is flagged with its new hash.
    appendFileSync(join(study, "presentation/text.md"), "\nA second paragraph that the paper has not seen.\n")
    const studyAfterEdit = treeHash(study)
    const stale = paperIssues(paper)
    expect(stale.map((i) => i.code)).toEqual(expect.arrayContaining(["W-PAPER-STALE", "W-OVERRIDE-SOURCE-CHANGED"]))
    expect(stale.find((i) => i.code === "W-PAPER-STALE" && i.id === "commute:R-1")?.message).toContain("PS-2")
    expect(exec(["paper", "export", paper]).exit).toBe(EXIT.FAILED)

    // The Author reads it and copies the new hash from the message.
    const message = stale.find((i) => i.code === "W-OVERRIDE-SOURCE-CHANGED")!.message
    const hash = /overrides_sha256: ([0-9a-f]{64})/.exec(message)?.[1]
    expect(hash).toBeDefined()
    change(at("outline.yaml"), (v) => {
      v.sections.find((s: { id: string }) => s.id === "PS-3").overrides_sha256 = hash
    })

    // revise-paper, steps 3 to 6: no comment asked for the study's change, so it gets an item of its own, with a reason kept for the team.
    expect(stale.filter((i) => i.code === "W-CHANGE-UNLISTED").map((i) => i.id)).toEqual(["PS-2", "commute:R-1"])
    expect(exec(["paper", "snapshot", paper]).err).toContain("W-CHANGE-UNLISTED")
    pf("paper", "new", "revision", paper)
    pf("paper", "new", "item", paper, "--reason", "The study's report gained a paragraph; PS-2 takes it as it is and PS-3 keeps its own text.", "--visibility", "internal")
    pf("paper", "item", "A-1", paper, "--change", "commute:R-1", "--status", "done")
    expect(codes(paper)).not.toContain("W-CHANGE-UNLISTED")

    // step 8: commit, then the next version. The snapshot refuses over uncommitted work, then commits its file alone and tags it.
    expect(exec(["paper", "snapshot", paper]).err).toContain("uncommitted changes")
    commitAll(dirname(paper), "Revise the paper")
    pf("paper", "snapshot", paper)
    const v2 = parse(readFileSync(at("snapshots/v2.yaml"), "utf8"))
    expect(v2.based_on).toBe("v1")
    expect(v2.studies.commute.commit).toBe(git(dirname(paper), "rev-parse", "HEAD~1"))
    expect(git(dirname(paper), "rev-parse", "paper/commute-paper/v2^{commit}")).toBe(git(dirname(paper), "rev-parse", "HEAD"))
    expect(git(dirname(paper), "show", "--name-only", "--format=%s", "HEAD").split("\n")).toEqual(["paper(commute-paper): snapshot v2", "", "paper/snapshots/v2.yaml"])
    // v1 was taken before the folder was under Git, so it has no tag; the Skill tags it by hand.
    expect(codes(paper)).toEqual(["W-SNAPSHOT-UNTAGGED"])
    git(dirname(paper), "tag", "-a", "paper/commute-paper/v1", git(dirname(paper), "rev-list", "-1", "HEAD", "--", "paper/snapshots/v1.yaml"), "-m", "commute-paper v1")
    expect(paperIssues(paper)).toEqual([])
    // An internal item stays out of the export index.
    pf("paper", "export", paper, "--out", indexFile)
    const index2 = JSON.parse(readFileSync(indexFile, "utf8")) as { paper: { snapshot: string }; revisions: unknown }
    expect(index2.paper.snapshot).toBe("v2")
    expect(index2.revisions).toEqual([{ version: "v2", from: "v1", items: [] }])

    // Every paper command since the study's own change left the study as it was. (`paper validate` of the study is read-only: no registry file is written.)
    expect(treeHash(study)).toBe(studyAfterEdit)
  })
})
