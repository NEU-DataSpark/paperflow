import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"
import { parse, stringify } from "yaml"

import { EXIT } from "../src/exit-codes.ts"
import { commitAll, exec, FIXTURES_DIR, git, gitInit, type Issue } from "./helpers.ts"

const TEXT = "## question\n\nThe value is {{cell:s:P-001#a@v}} for the sample.\n\n## close\n\nSee the study.\n"

const PANELS = {
  schema_version: "1.0",
  panels: [
    { title: "Motivation", blocks: [{ heading: "The question", text: "text.md#question" }, { hypotheses: [{ ref: "s:H-001", label: "x is positive" }] }] },
    {
      title: "Results",
      blocks: [
        { stats: [{ value: "{{cell:s:P-001#a@v}}", label: "value" }] },
        {
          row: [
            { product: "s:P-001", as: "table" },
            { asset: "assets/pipeline.svg", alt: "The pipeline" },
          ],
        },
      ],
    },
    { title: "Conclusions", blocks: [{ text: "text.md#close", style: "banner" }] },
  ],
}

/** A poster over a copy of the minimal study, inside the study repository the way `posters/<name>/` sits. */
function build(name = "roadshow", root = mkdtempSync(join(tmpdir(), "paperflow-poster-"))) {
  const study = join(root, "study")
  if (!existsSync(study)) cpSync(join(FIXTURES_DIR, "valid-minimal"), study, { recursive: true })
  const poster = join(study, "posters", name)
  expect(exec(["poster", "init", poster, "--title", "Is x positive", "--study", "s=../..", "--author", "Ada Lovelace"]).exit).toBe(EXIT.OK)
  const at = (file: string) => join(poster, file)
  writeFileSync(at("panels.yaml"), stringify(PANELS, { lineWidth: 0 }))
  writeFileSync(at("text.md"), TEXT)
  writeFileSync(at("assets/pipeline.svg"), '<svg xmlns="http://www.w3.org/2000/svg"/>\n')

  const change = (file: string, edit: (value: any) => void) => {
    const value = parse(readFileSync(file, "utf8"))
    edit(value)
    writeFileSync(file, stringify(value, { lineWidth: 0 }))
  }
  const run = (...argv: string[]) => exec(["poster", ...argv, poster])
  const issues = () => (JSON.parse(run("validate", "--json").out) as { issues: Issue[] }).issues
  return {
    root,
    study,
    poster,
    at,
    run,
    issues,
    codes: () => [...new Set(issues().map((i) => i.code))].sort(),
    config: (edit: (v: any) => void) => change(at("POSTER.yaml"), edit),
    panels: (edit: (v: any) => void) => change(at("panels.yaml"), edit),
    /** Edits the envelope of the built product. */
    product: (edit: (v: any) => void) => {
      const file = join(study, "products/P-001/product.json")
      const value = JSON.parse(readFileSync(file, "utf8"))
      edit(value)
      writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
    },
  }
}

describe("poster init and validate", () => {
  it("starts with four empty panels and a 36 by 24 inch format, with no issue", () => {
    const root = mkdtempSync(join(tmpdir(), "paperflow-poster-"))
    cpSync(join(FIXTURES_DIR, "valid-minimal"), join(root, "study"), { recursive: true })
    const dir = join(root, "p")
    expect(exec(["poster", "init", dir, "--title", "A poster", "--study", "s=../study"]).exit).toBe(EXIT.OK)
    expect(parse(readFileSync(join(dir, "panels.yaml"), "utf8")).panels).toHaveLength(4)
    expect(parse(readFileSync(join(dir, "POSTER.yaml"), "utf8")).format).toEqual({ width: 36, height: 24, unit: "in" })
    expect(exec(["poster", "validate", dir, "--json"]).out).toBe(`${JSON.stringify({ issues: [] }, null, 2)}\n`)
    expect(exec(["poster", "init", dir, "--title", "A poster", "--study", "s=../study"]).exit).toBe(EXIT.FAILED)
  })

  it("needs a title and a study", () => {
    const dir = join(mkdtempSync(join(tmpdir(), "paperflow-poster-")), "p")
    expect(exec(["poster", "init", dir, "--study", "s=../study"]).exit).toBe(EXIT.USAGE)
    expect(exec(["poster", "init", dir, "--title", "A poster"]).exit).toBe(EXIT.USAGE)
    expect(existsSync(dir)).toBe(false)
  })

  it("accepts a poster that shows a chosen part of a study, without accounting for the rest", () => {
    expect(build().issues()).toEqual([])
  })

  it("holds the number rule for every word of the poster", () => {
    for (const edit of [
      (p: ReturnType<typeof build>) => p.config((v) => (v.subtitle = "From 41 models")),
      (p: ReturnType<typeof build>) => p.panels((v) => (v.panels[0].title = "Top 3")),
      (p: ReturnType<typeof build>) => p.panels((v) => (v.panels[0].blocks[1].hypotheses[0].label = "Holds for 2 systems")),
      (p: ReturnType<typeof build>) => p.panels((v) => (v.panels[1].blocks[0].stats[0].value = "41")),
      (p: ReturnType<typeof build>) => writeFileSync(p.at("text.md"), TEXT.replace("See the study.", "See all 4.")),
    ]) {
      const p = build()
      edit(p)
      expect(p.codes()).toEqual(["E-NUMBER"])
    }
    const p = build()
    p.config((v) => (v.subtitle = "From {{literal: 41}} models"))
    expect(p.issues()).toEqual([])
  })

  it("reports references, cells, charts, texts and assets that do not resolve", () => {
    const cases: [string, (panels: any) => void][] = [
      ["E-REF", (v) => (v.panels[0].blocks[1].hypotheses[0].ref = "s:H-009")],
      ["E-REF", (v) => (v.panels[2].blocks[0].text = "text.md#missing")],
      ["E-REF", (v) => (v.panels[2].blocks[0].text = "../../presentation/text.md#r-1")],
      ["E-KEY", (v) => (v.panels[1].blocks[0].stats[0].value = "{{cell:s:P-001#zz@v}}")],
      ["E-CHART", (v) => (v.panels[1].blocks[1].row[0] = { product: "s:P-001", as: "chart", chart: "nope" })],
      ["E-ASSET", (v) => (v.panels[1].blocks[1].row[1].asset = "assets/missing.png")],
      ["E-ASSET", (v) => (v.panels[1].blocks[1].row[1].asset = "../../STUDY.yaml")],
    ]
    for (const [code, edit] of cases) {
      const p = build()
      p.panels(edit)
      expect(p.codes(), code).toEqual([code])
      expect(p.run("validate").exit).toBe(EXIT.FAILED)
    }
    const logo = build()
    logo.config((v) => (v.theme = { logo: "assets/logo.png" }))
    expect(logo.codes()).toEqual(["E-ASSET"])
  })

  it("rejects a block with two contents, a nested row and a verdict typed by hand", () => {
    for (const edit of [
      (v: any) => (v.panels[2].blocks[0].product = "s:P-001"),
      (v: any) => (v.panels[1].blocks[1].row[0] = { row: [{ text: "text.md#close" }, { text: "text.md#close" }] }),
      (v: any) => (v.panels[0].blocks[1].hypotheses[0].verdict = "supported"),
      (v: any) => delete v.panels[1].blocks[1].row[1].alt,
      (v: any) => (v.panels[1].blocks[0].style = "callout"),
    ]) {
      const p = build()
      p.panels(edit)
      expect(p.codes()).toContain("E-SCHEMA")
    }
  })

  it("shows a partial product only when the poster says the results are preliminary", () => {
    const p = build()
    p.product((product) => Object.assign(product, { status: "partial", status_note: "Some runs are missing." }))
    const warning = p.issues().find((i) => i.code === "W-PRODUCT-NOT-OK")
    expect(warning?.message).toContain("preliminary")
    p.config((v) => (v.preliminary = "Some runs are still missing."))
    expect(p.codes()).not.toContain("W-PRODUCT-NOT-OK")
    p.product((product) => (product.status = "failed"))
    expect(p.codes()).toContain("W-PRODUCT-NOT-OK")
  })
})

describe("poster status", () => {
  it("lays out the panels with the recorded verdicts before there is a snapshot", () => {
    const p = build()
    const status = JSON.parse(p.run("status", "--json").out)
    expect(status.snapshot).toBeNull()
    expect(status.poster).toMatchObject({ name: "roadshow", authors: ["Ada Lovelace"] })
    const verdict = parse(readFileSync(join(p.study, "hypotheses/H-001.yaml"), "utf8")).verdict?.status ?? "untested"
    expect(status.panels[0].blocks[1].items).toEqual([{ ref: "s:H-001", label: "x is positive", status: verdict, record: "../../hypotheses/H-001.yaml" }])
    expect(status.products.map((x: { ref: string }) => x.ref)).toEqual(["s:P-001"])
    expect(p.run("status").out).toContain("snapshot: none")
  })
})

describe("poster snapshot and export", () => {
  const prepare = () => {
    const p = build()
    gitInit(p.study)
    return p
  }

  it("exports only the latest snapshot, and tags it", () => {
    const p = prepare()
    expect(p.run("export").err).toContain("no snapshot")
    expect(p.run("snapshot").exit).toBe(EXIT.OK)
    expect(git(p.study, "tag", "--list")).toBe("poster/roadshow/v1")
    expect(git(p.study, "status", "--porcelain")).toBe("")
    const first = p.run("export")
    expect(first.exit).toBe(EXIT.OK)
    expect(p.run("export").out).toBe(first.out)
    const index = JSON.parse(first.out)
    expect(index.snapshot).toBe("v1")
    expect(index.files.map((f: { path: string }) => f.path)).toEqual(["POSTER.yaml", "assets/pipeline.svg", "panels.yaml", "text.md"])
    expect(index.panels[1].blocks[1]).toEqual({
      type: "row",
      blocks: [
        { type: "product", product: "s:P-001", as: "table" },
        { type: "asset", path: "assets/pipeline.svg", alt: "The pipeline" },
      ],
    })

    writeFileSync(p.at("assets/pipeline.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="1"/>\n')
    expect(p.issues().map((i) => [i.code, i.id])).toEqual([["W-POSTER-STALE", "assets/pipeline.svg"]])
    expect(p.run("export").exit).toBe(EXIT.FAILED)
    commitAll(p.study, "new drawing")
    expect(p.run("snapshot").exit).toBe(EXIT.OK)
    expect(p.run("export").exit).toBe(EXIT.OK)
  })

  it("reports a change of a shown study record", () => {
    const p = prepare()
    expect(p.run("snapshot").exit).toBe(EXIT.OK)
    const file = join(p.study, "hypotheses/H-001.yaml")
    writeFileSync(file, `${readFileSync(file, "utf8")}\n# reworded\n`)
    expect(p.issues().map((i) => [i.code, i.id])).toEqual([["W-POSTER-STALE", "s:H-001"]])
  })

  it("is not held back by another poster in progress, and is by an uncommitted change of the study", () => {
    const p = prepare()
    build("booth", p.root)
    git(p.study, "add", "posters/roadshow")
    expect(p.run("snapshot").exit).toBe(EXIT.OK)

    mkdirSync(join(p.study, "notes"))
    writeFileSync(join(p.study, "notes/draft.md"), "draft\n")
    writeFileSync(p.at("text.md"), TEXT.replace("See the study.", "Read the study."))
    git(p.study, "add", "posters/roadshow")
    git(p.study, "commit", "-q", "-m", "wording")
    const refused = p.run("snapshot")
    expect(refused.exit).toBe(EXIT.FAILED)
    expect(refused.err).toContain("notes/draft.md")
    expect(refused.err).not.toContain("posters/booth")
    rmSync(join(p.study, "notes"), { recursive: true })
    expect(p.run("snapshot").exit).toBe(EXIT.OK)
  })
})
