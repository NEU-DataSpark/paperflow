import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"
import { parse, stringify } from "yaml"

import { sha256 } from "../src/hash.ts"
import { extractAnchor } from "../src/text.ts"
import { EXIT } from "../src/exit-codes.ts"
import { exec, FIXTURES_DIR, type Issue } from "./helpers.ts"

/** Every file under a folder with its hash, to show that nothing was written there. */
const tree = (dir: string): Record<string, string> => {
  const out: Record<string, string> = {}
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      const path = join(d, name)
      if (statSync(path).isDirectory()) walk(path)
      else out[path.slice(dir.length)] = sha256(readFileSync(path))
    }
  }
  walk(dir)
  return out
}

/** IDs of the questions of a study copy, none for a study that has none. */
function questionIds(study: string): string[] {
  const dir = join(study, "questions")
  return existsSync(dir) ? readdirSync(dir).flatMap((f) => (/^Q-\d+\.yaml$/.test(f) ? [f.replace(".yaml", "")] : [])) : []
}

interface Built {
  root: string
  study: string
  paper: string
  edit: (file: string, change: (text: string) => string) => void
  editStudy: (file: string, change: (text: string) => string) => void
  pf: (...argv: string[]) => ReturnType<typeof exec>
  issues: () => Issue[]
  codes: () => string[]
}

/** A paper over a copy of the complete minimal study, written the way the Skills say: init, scope, materials, a section that takes the report section. */
function build(options: { studies?: number; section?: "report" | "own"; fixture?: string } = {}): Built {
  const root = mkdtempSync(join(tmpdir(), "paperflow-paper-"))
  const count = options.studies ?? 1
  const aliases = ["s", "t"].slice(0, count)
  for (const alias of aliases) {
    cpSync(join(FIXTURES_DIR, options.fixture ?? "valid-minimal"), join(root, `study-${alias}`), { recursive: true })
    const report = join(root, `study-${alias}`, "presentation/report.yaml")
    writeFileSync(report, readFileSync(report, "utf8").replace("    blocks:\n", '    blocks:\n      - {text: "text.md#r-1"}\n'))
  }
  const paper = join(root, "paper")
  const args = ["paper", "init", paper, "--name", "demo-paper", "--claim", "x is positive.", ...aliases.flatMap((a) => ["--study", `${a}=../study-${a}`])]
  expect(exec(args).exit).toBe(EXIT.OK)

  const at = (file: string) => join(paper, file)
  const write = (file: string, value: unknown) => writeFileSync(at(file), stringify(value, { lineWidth: 0 }))
  write("scope.yaml", { schema_version: "1.0", main_claim: "x is positive.", selected: aliases.map((a) => ({ ref: `${a}:H-001`, role: "result" })), excluded: [] })
  write("materials.yaml", {
    schema_version: "1.0",
    items: aliases.flatMap((a) => [
      { ref: `${a}:H-001`, role: "claim" },
      { ref: `${a}:D-001`, role: "method" },
      { ref: `${a}:P-001`, role: "evidence" },
      { ref: `${a}:r`, role: "method" },
      { ref: `${a}:R-1`, role: "evidence" },
      { ref: `${a}:S-001`, role: "background" },
      // A study that splits its hypotheses into questions has them in the inventory too.
      ...questionIds(join(root, `study-${a}`)).map((id) => ({ ref: `${a}:${id}`, role: "method" })),
    ]),
  })
  if ((options.section ?? "report") === "report") {
    write("outline.yaml", { schema_version: "1.0", sections: aliases.map((a, i) => ({ id: `PS-${i + 1}`, title: `Results ${a}`, kind: "results", from: `${a}:R-1`, uses: [`${a}:P-001`] })) })
  } else {
    write("outline.yaml", { schema_version: "1.0", sections: [{ id: "PS-1", title: "Results", kind: "results", text: "text.md#ps-1", answers: ["s:H-001"], uses: ["s:P-001"] }] })
    writeFileSync(at("text.md"), "## ps-1\n\nThe value is {{cell:s:P-001#a@v}} for the sample.\n")
  }
  const pf = (...argv: string[]) => exec(["paper", ...argv])
  const issues = () => (JSON.parse(exec(["paper", "validate", paper, "--json"]).out) as { issues: Issue[] }).issues
  return {
    root,
    study: join(root, "study-s"),
    paper,
    edit: (file, change) => writeFileSync(at(file), change(readFileSync(at(file), "utf8"))),
    editStudy: (file, change) => writeFileSync(join(root, "study-s", file), change(readFileSync(join(root, "study-s", file), "utf8"))),
    pf,
    issues,
    codes: () => [...new Set(issues().map((i) => i.code))].sort(),
  }
}

describe("paper init and validate", () => {
  it("creates a skeleton and needs a study, a valid alias and a claim", () => {
    const dir = join(mkdtempSync(join(tmpdir(), "paperflow-paper-")), "p")
    expect(exec(["paper", "init", dir, "--claim", "c"]).exit).toBe(EXIT.USAGE)
    expect(exec(["paper", "init", dir, "--study", "Bad=../s", "--claim", "c"]).exit).toBe(EXIT.USAGE)
    expect(exec(["paper", "init", dir, "--study", "s=../s"]).exit).toBe(EXIT.USAGE)
    expect(exec(["paper", "init", dir, "--study", "s=../s", "--claim", "c"]).exit).toBe(EXIT.OK)
    expect(existsSync(join(dir, "PAPER.yaml"))).toBe(true)
    expect(exec(["paper", "init", dir, "--study", "s=../s", "--claim", "c"]).exit).toBe(EXIT.FAILED)
  })

  it("passes with no issues when the paper takes a report section and accounts for the hypothesis", () => {
    const b = build()
    expect(b.issues()).toEqual([])
    expect(b.pf("validate", b.paper).exit).toBe(EXIT.OK)
  })

  it("passes for a paper that draws on two studies", () => {
    const b = build({ studies: 2 })
    expect(b.issues()).toEqual([])
  })

  it("accepts a section with its own text that cites a cell", () => {
    expect(build({ section: "own" }).issues()).toEqual([])
  })

  it("reports a study that is missing, or that has errors", () => {
    const b = build()
    b.edit("PAPER.yaml", (t) => t.replace("../study-s", "../nowhere"))
    expect(b.codes()).toContain("E-STUDY")
    const c = build()
    c.editStudy("hypotheses/H-001.yaml", (t) => t.replace("report_slot: R-1", "report_slot: R-9"))
    expect(c.codes()).toContain("E-STUDY")
  })
})

describe("scope", () => {
  it("warns about a hypothesis that is neither selected nor excluded, and takes an exclusion with a reason", () => {
    const b = build()
    b.edit("scope.yaml", (t) => t.replace(/selected:[\s\S]*?excluded: \[\]/, "selected: []\nexcluded: []"))
    expect(b.issues().filter((i) => i.code === "W-UNACCOUNTED")).toHaveLength(1)
    b.edit("scope.yaml", (t) => t.replace("excluded: []", "excluded:\n  - {ref: 's:H-001', reason: 'not part of this paper'}"))
    expect(b.codes()).not.toContain("W-UNACCOUNTED")
  })

  it("does not accept an untested hypothesis as a result", () => {
    const b = build()
    b.editStudy("hypotheses/H-001.yaml", (t) => t.replace("status: supported", "status: untested"))
    expect(b.codes()).toContain("E-UNTESTED-RESULT")
    b.edit("scope.yaml", (t) => t.replace("role: result", "role: limitation"))
    expect(b.codes()).not.toContain("E-UNTESTED-RESULT")
  })

  it("reports an unknown alias, an unknown object and a hypothesis listed twice", () => {
    const b = build()
    b.edit("scope.yaml", (t) =>
      t.replace(
        /selected:[\s\S]*?excluded: \[\]/,
        "selected:\n  - {ref: 'zz:H-001', role: result}\n  - {ref: 's:H-009', role: result}\n  - {ref: 's:H-001', role: result}\nexcluded:\n  - {ref: 's:H-001', reason: 'both'}",
      ),
    )
    const issues = b.issues()
    expect(
      issues
        .filter((i) => i.code === "E-REF")
        .map((i) => i.message)
        .join("\n"),
    ).toMatch(/alias zz is not in the studies/)
    expect(issues.map((i) => i.code)).toContain("E-SCOPE-CONFLICT")
  })
})

describe("materials", () => {
  it("warns about an object of the inventory without a role, and about a role given twice", () => {
    const b = build()
    b.edit("materials.yaml", (t) => stringify({ schema_version: "1.0", items: (parse(t).items as { ref: string }[]).filter((i) => i.ref !== "s:P-001") }))
    expect(
      b
        .issues()
        .filter((i) => i.code === "W-UNSORTED")
        .map((i) => i.id),
    ).toEqual(["s:P-001"])
    b.edit("materials.yaml", (t) => `${t}  - {ref: s:P-001, role: evidence}\n  - {ref: s:P-001, role: dropped}\n`)
    expect(b.codes()).toContain("E-MATERIAL-DUP")
  })

  it("does not accept a role for an object that does not exist", () => {
    const b = build()
    b.edit("materials.yaml", (t) => `${t}  - {ref: s:S-099, role: background}\n`)
    expect(b.codes()).toContain("E-REF")
  })
})

describe("outline", () => {
  it("rejects a bare number, a cell that does not exist and an unknown source in the paper's own text", () => {
    const b = build({ section: "own" })
    writeFileSync(join(b.paper, "text.md"), "## ps-1\n\nThere were 5 cases, {{cell:s:P-001#zz@v}}, {{cell:s:P-001#a@nope}} and {{cite:s:S-009}}.\n")
    const issues = b.issues()
    expect(issues.map((i) => i.code)).toEqual(expect.arrayContaining(["E-NUMBER", "E-KEY", "E-REF"]))
    expect(issues.filter((i) => i.code === "E-KEY")).toHaveLength(2)
  })

  it("reports a text anchor that is missing", () => {
    const b = build({ section: "own" })
    writeFileSync(join(b.paper, "text.md"), "## other\n\nx\n")
    expect(b.issues().some((i) => i.code === "E-REF" && /not found/.test(i.message))).toBe(true)
  })

  it("asks that a selected result is answered by a section", () => {
    const b = build({ section: "own" })
    b.edit("outline.yaml", (t) => t.replace("answers:\n      - s:H-001\n    ", ""))
    expect(b.codes()).toContain("W-HYPOTHESIS-OMITTED")
  })

  it("warns about a product the paper shows that is stale", () => {
    const b = build({ fixture: "w-stale-rule-changed" })
    expect(b.issues().some((i) => i.code === "W-PRODUCT-NOT-OK" && /stale/.test(i.message))).toBe(true)
  })

  it("records an override with the hash of what it replaced, and warns when that changes", () => {
    const b = build({ section: "own" })
    const report = (): string => {
      const out = exec(["paper", "snapshot", b.paper, "--json"])
      return out.out
    }
    expect(report()).toContain('"ok": true')
    // The paper's section replaces the study's R-1: record the hash from a snapshot of the study's own text.
    const snapshot = parse(readFileSync(join(b.paper, "snapshots/v1.yaml"), "utf8")) as { objects: { ref: string; sha256: string }[] }
    const r1 = snapshot.objects.find((o) => o.ref === "s:R-1")!
    b.edit("outline.yaml", (t) => t.replace("uses:", `overrides: s:R-1\n    overrides_sha256: ${r1.sha256}\n    uses:`))
    expect(b.codes()).not.toContain("W-OVERRIDE-SOURCE-CHANGED")
    b.editStudy("presentation/text.md", (t) => `${t}\nAnother plain sentence.\n`)
    expect(b.codes()).toContain("W-OVERRIDE-SOURCE-CHANGED")
  })
})

describe("snapshots and staleness", () => {
  it("refuses a snapshot while there are errors", () => {
    const b = build()
    b.edit("outline.yaml", (t) => t.replace("from: s:R-1", "from: s:R-7"))
    expect(b.pf("snapshot", b.paper).exit).toBe(EXIT.FAILED)
    expect(existsSync(join(b.paper, "snapshots/v1.yaml"))).toBe(false)
  })

  it("writes v1 and then v2 based on it, with sorted, hashed entries and no timestamp", () => {
    const b = build({ studies: 2 })
    expect(b.pf("snapshot", b.paper).exit).toBe(EXIT.OK)
    expect(b.pf("snapshot", b.paper).exit).toBe(EXIT.OK)
    const v1 = parse(readFileSync(join(b.paper, "snapshots/v1.yaml"), "utf8"))
    const v2 = parse(readFileSync(join(b.paper, "snapshots/v2.yaml"), "utf8"))
    expect(v1.version).toBe("v1")
    expect(v2.based_on).toBe("v1")
    expect(v1.objects.map((o: { ref: string }) => o.ref)).toEqual(v1.objects.map((o: { ref: string }) => o.ref).toSorted())
    expect(v1.objects.length).toBeGreaterThan(5)
    expect(JSON.stringify(v1)).not.toMatch(/taken_at/)
    expect(v1).toEqual({ ...v2, version: "v1", based_on: undefined })
  })

  it("marks the sections affected when a study object changes after the snapshot, and not otherwise", () => {
    const b = build()
    b.pf("snapshot", b.paper)
    expect(b.codes()).not.toContain("W-PAPER-STALE")
    b.editStudy("presentation/text.md", (t) => `${t}\nAnother plain sentence.\n`)
    const stale = b.issues().filter((i) => i.code === "W-PAPER-STALE")
    expect(stale.map((i) => i.id)).toEqual(["s:R-1"])
    expect(stale[0]!.message).toContain("PS-1")
  })
})

describe("review comments", () => {
  it("is a warning while pending, needs a snapshot to be about, and links to what exists", () => {
    const b = build()
    expect(b.pf("new", "review", b.paper, "--on", "v1", "--label", "R1", "--gist", "More data please.", "--concern", "s:P-001").exit).toBe(EXIT.OK)
    let issues = b.issues()
    expect(issues.map((i) => i.code)).toEqual(expect.arrayContaining(["W-REVIEW-PENDING", "E-REF"]))
    expect(issues.find((i) => i.code === "E-REF")!.message).toMatch(/v1, which has no snapshot/)
    // A comment is about a version that was submitted, so its snapshot exists first.
    writeFileSync(join(b.paper, "snapshots/v1.yaml"), "schema_version: '1.0'\nversion: v1\nobjects: []\nsections: []\n")
    expect(b.issues().filter((i) => i.code === "E-REF")).toEqual([])
    b.edit("reviews/V-001.yaml", (t) => t.replace("concerns:\n  - s:P-001", "concerns:\n  - s:P-777"))
    issues = b.issues()
    expect(issues.some((i) => i.code === "E-REF" && i.id === "V-001")).toBe(true)
    expect(b.pf("new", "review", b.paper, "--on", "v1", "--label", "R2", "--gist", "g").out).toMatch(/V-002/)
  })

  it("turns into an error when it is answered without a response", () => {
    const b = build()
    b.pf("snapshot", b.paper)
    b.pf("new", "review", b.paper, "--on", "v1", "--label", "R1", "--gist", "g")
    b.edit("reviews/V-001.yaml", (t) => t.replace("pending", "addressed"))
    expect(b.codes()).toContain("E-SCHEMA")
    b.edit("reviews/V-001.yaml", (t) => `${t}response: "Added a control."\n`)
    expect(b.codes()).not.toContain("E-SCHEMA")
    expect(b.codes()).not.toContain("W-REVIEW-PENDING")
  })
})

describe("new section", () => {
  it("adds a section that takes a report section, or one with its own text and a heading in text.md", () => {
    const b = build()
    b.pf("new", "section", b.paper, "--title", "Discussion", "--kind", "discussion")
    b.pf("new", "section", b.paper, "--title", "Detail", "--kind", "results", "--parent", "PS-2")
    b.pf("new", "section", b.paper, "--title", "More", "--kind", "results", "--from", "s:R-1")
    const outline = parse(readFileSync(join(b.paper, "outline.yaml"), "utf8")) as { sections: { id: string; text?: string; from?: string }[] }
    expect(outline.sections.map((s) => s.id)).toEqual(["PS-1", "PS-2", "PS-2.1", "PS-3"])
    expect(outline.sections[1]!.text).toBe("text.md#ps-2")
    expect(outline.sections[3]!.from).toBe("s:R-1")
    expect(readFileSync(join(b.paper, "text.md"), "utf8")).toContain("## ps-2")
    expect(b.pf("new", "section", b.paper, "--title", "x", "--kind", "nonsense").exit).toBe(EXIT.USAGE)
    expect(b.pf("new", "section", b.paper, "--title", "x", "--parent", "PS-9").exit).toBe(EXIT.USAGE)
  })

  it("records the hash of the report section it replaces, and rejects a section that both takes and replaces", () => {
    const b = build()
    expect(b.pf("new", "section", b.paper, "--title", "Reworded", "--kind", "results", "--overrides", "s:R-1").exit).toBe(EXIT.OK)
    const outline = parse(readFileSync(join(b.paper, "outline.yaml"), "utf8")) as { sections: { id: string; text?: string; overrides?: string; overrides_sha256?: string }[] }
    const added = outline.sections.at(-1)!
    expect(added.overrides).toBe("s:R-1")
    expect(added.overrides_sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(added.text).toBeDefined()
    expect(b.pf("new", "section", b.paper, "--title", "x", "--from", "s:R-1", "--overrides", "s:R-1").exit).toBe(EXIT.USAGE)
    expect(b.pf("new", "section", b.paper, "--title", "x", "--overrides", "s:R-9").exit).toBe(EXIT.USAGE)
    expect(b.pf("new", "section", b.paper, "--title", "x", "--overrides", "s:H-001").exit).toBe(EXIT.USAGE)
  })
})

describe("export", () => {
  it("refuses without a snapshot, with pending comments, and after the paper changed", () => {
    const b = build({ section: "own" })
    expect(b.pf("export", b.paper).exit).toBe(EXIT.FAILED)
    b.pf("snapshot", b.paper)
    expect(b.pf("export", b.paper).exit).toBe(EXIT.OK)
    b.pf("new", "review", b.paper, "--on", "v1", "--label", "R1", "--gist", "g")
    expect(b.pf("export", b.paper).exit).toBe(EXIT.FAILED)
    b.edit("reviews/V-001.yaml", (t) => t.replace("pending", "declined") + 'response: "Out of scope."\n')
    expect(b.pf("export", b.paper).exit).toBe(EXIT.OK)
    b.edit("text.md", (t) => t.replace("for the sample", "for this sample"))
    const refused = b.pf("export", b.paper)
    expect(refused.exit).toBe(EXIT.FAILED)
    expect(refused.err).toMatch(/changed since v1 \(PS-1\)/)
  })

  it("lists locations and hashes relative to the paper, in a fixed order, and resolves nothing", () => {
    const b = build({ studies: 2 })
    b.pf("snapshot", b.paper)
    const first = b.pf("export", b.paper)
    expect(first.exit).toBe(EXIT.OK)
    expect(b.pf("export", b.paper).out).toBe(first.out)
    const index = JSON.parse(first.out)
    expect(index.paper).toEqual({ name: "demo-paper", language: "en", snapshot: "v1" })
    expect(index.sections.map((s: { id: string }) => s.id)).toEqual(["PS-1", "PS-2"])
    const section = index.sections[0]
    expect(section.content).toEqual({ type: "report", ref: "s:R-1", record: "../study-s/presentation/report.yaml", texts: [{ file: "../study-s/presentation/text.md", anchor: "r-1" }] })
    expect(section.products).toEqual([
      {
        ref: "s:P-001",
        as: "table",
        record: "../study-s/products/P-001/product.json",
        files: [{ role: "data", path: "../study-s/products/P-001/data.csv", sha256: "01a90a081d6971b86840c3fcaa8df879ab940529e676216b603a9d5ea5db45c7" }],
      },
    ])
    expect(index.appendix.verdicts).toEqual(expect.arrayContaining([{ ref: "s:H-001", status: "supported", record: "../study-s/hypotheses/H-001.yaml" }]))
    expect(index.appendix.datasets[0].manifest).toMatch(/manifest\.json$/)
    expect(JSON.stringify(index)).not.toMatch(/violations|Plain text without numbers/)
  })

  it("points to the paper's own text and keeps the markers as written", () => {
    const b = build({ section: "own" })
    b.pf("snapshot", b.paper)
    const index = JSON.parse(b.pf("export", b.paper).out)
    expect(index.sections[0].content).toEqual({ type: "own", file: "text.md", anchor: "ps-1" })
    expect(index.sections[0].products[0].ref).toBe("s:P-001")
  })
})

describe("blocks in a section with its own text", () => {
  /** Puts blocks after the text of PS-1 of an own-text paper. */
  const place = (b: Built, blocks: string) => b.edit("outline.yaml", (t) => t.replace("    uses:", `    blocks:\n${blocks}    uses:`))

  it("resolves each product, checks a named chart against the product, and counts the products as used", () => {
    const b = build({ section: "own" })
    place(b, "      - {product: s:P-001, as: table}\n")
    expect(b.issues()).toEqual([])
    const c = build({ section: "own" })
    place(c, "      - {product: s:P-009, as: chart}\n      - {product: s:P-001, as: chart, chart: nope}\n")
    const issues = c.issues()
    expect(issues.find((i) => i.code === "E-REF")!.message).toMatch(/P-009 does not exist/)
    expect(issues.filter((i) => i.code === "E-CHART").map((i) => [i.id, i.message])).toEqual([["PS-1", "s:P-001 declares no chart nope"]])
  })

  it("warns about a placed product that is not sound, even when the text does not cite it", () => {
    const b = build({ section: "own", fixture: "w-stale-rule-changed" })
    b.edit("outline.yaml", (t) => t.replace(/ {4}uses:\n {6}- s:P-001\n/, ""))
    writeFileSync(join(b.paper, "text.md"), "## ps-1\n\nPlain words.\n")
    expect(b.codes()).not.toContain("W-PRODUCT-NOT-OK")
    b.edit("outline.yaml", (t) => t.replace("    text:", "    blocks:\n      - {product: s:P-001, as: table}\n    text:"))
    expect(b.issues().some((i) => i.code === "W-PRODUCT-NOT-OK" && i.id === "s:P-001")).toBe(true)
  })

  it("keeps the hash of a section without blocks, and sees a block added, reordered or removed as a change", () => {
    const b = build({ section: "own" })
    b.pf("snapshot", b.paper)
    const v1 = parse(readFileSync(join(b.paper, "snapshots/v1.yaml"), "utf8")) as { sections: { id: string; sha256: string }[] }
    // The hash of the text alone, as before blocks existed: old snapshots stay valid.
    expect(v1.sections.find((x) => x.id === "PS-1")!.sha256).toBe(sha256(extractAnchor(readFileSync(join(b.paper, "text.md"), "utf8"), "ps-1")!))
    const changed = () => b.pf("export", b.paper).err
    place(b, "      - {product: s:P-001, as: chart}\n      - {product: s:P-001, as: table}\n")
    expect(changed()).toMatch(/changed since v1 \(PS-1\)/)
    b.pf("snapshot", b.paper)
    expect(b.pf("export", b.paper).exit).toBe(EXIT.OK)
    b.edit("outline.yaml", (t) => t.replace("as: chart}\n      - {product: s:P-001, as: table}", "as: table}\n      - {product: s:P-001, as: chart}"))
    expect(changed()).toMatch(/changed since v2 \(PS-1\)/)
    b.pf("snapshot", b.paper)
    b.edit("outline.yaml", (t) => t.replace(/ {4}blocks:\n(?: {6}- .*\n)+/, ""))
    expect(changed()).toMatch(/changed since v3 \(PS-1\)/)
  })

  it("lists the blocks of an own text in the export index, in order, and leaves the key out without blocks", () => {
    const b = build({ section: "own" })
    b.pf("new", "section", b.paper, "--title", "Plain", "--kind", "discussion")
    b.edit("text.md", (t) => `${t}Nothing to show.\n`)
    place(b, "      - {product: s:P-001, as: chart}\n      - {product: s:P-001, as: table}\n")
    b.pf("snapshot", b.paper)
    const index = JSON.parse(b.pf("export", b.paper).out)
    expect(index.sections[0].content).toEqual({
      type: "own",
      file: "text.md",
      anchor: "ps-1",
      blocks: [
        { product: "s:P-001", as: "chart" },
        { product: "s:P-001", as: "table" },
      ],
    })
    expect(index.sections[0].products.map((p: { ref: string }) => p.ref)).toEqual(["s:P-001"])
    expect(index.sections[1].content).toEqual({ type: "own", file: "text.md", anchor: "ps-2" })
  })

  it("a section that replaces a report section keeps that section's product blocks, with the alias added", () => {
    const b = build()
    b.editStudy("presentation/report.yaml", (t) => t.replace("      - {product: P-001, as: table}", "      - {product: P-001, as: table}\n      - {product: P-001}"))
    expect(b.pf("new", "section", b.paper, "--title", "Reworded", "--kind", "results", "--overrides", "s:R-1").exit).toBe(EXIT.OK)
    const outline = parse(readFileSync(join(b.paper, "outline.yaml"), "utf8")) as { sections: { blocks?: unknown }[] }
    expect(outline.sections.at(-1)!.blocks).toEqual([
      { product: "s:P-001", as: "table" },
      { product: "s:P-001", as: "table" },
    ])
    b.edit("text.md", (t) => `${t}In other words.\n`)
    expect(b.issues().filter((i) => i.severity === "error")).toEqual([])
  })
})

describe("a paper never writes to a study", () => {
  it("leaves every study file as it was after every command", () => {
    const b = build({ studies: 2, section: "report" })
    const before = tree(b.root + "/study-s")
    const beforeT = tree(b.root + "/study-t")
    for (const argv of [["validate"], ["status"], ["snapshot"], ["export"]]) b.pf(argv[0]!, b.paper)
    b.pf("new", "section", b.paper, "--title", "x", "--kind", "other")
    expect(tree(b.root + "/study-s")).toEqual(before)
    expect(tree(b.root + "/study-t")).toEqual(beforeT)
    mkdirSync(join(b.root, "keep"), { recursive: true })
  })
})

describe("status", () => {
  it("counts scope, sections, comments and the snapshot", () => {
    const b = build()
    const first = JSON.parse(b.pf("status", b.paper, "--json").out)
    expect(first).toMatchObject({ paper: "demo-paper", studies: ["s"], selected: [{ ref: "s:H-001", role: "result" }], snapshot: null, errors: 0 })
    b.pf("snapshot", b.paper)
    const second = JSON.parse(b.pf("status", b.paper, "--json").out)
    expect(second).toMatchObject({ snapshot: "v1", changedSinceSnapshot: [] })
    expect(b.pf("status", b.paper).out).toMatch(/snapshot: v1/)
  })
})
