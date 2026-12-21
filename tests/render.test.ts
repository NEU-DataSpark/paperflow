import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"

import { EXIT } from "../src/exit-codes.ts"
import { loadStudy } from "../src/study.ts"
import { formatValue, renderMarkdown } from "../src/render.ts"
import { copyFixture, DEMO_DIR, exec, FIXTURES_DIR, skipDemo } from "./helpers.ts"

const temp = () => mkdtempSync(join(tmpdir(), "paperflow-render-"))
const minimal = join(FIXTURES_DIR, "valid-minimal")
/** A copy of valid-minimal whose report section also shows the text under \`## r-1\` in presentation/text.md. */
function withText(text: string): string {
  const dir = copyFixture("valid-minimal")
  const report = join(dir, "presentation/report.yaml")
  writeFileSync(report, readFileSync(report, "utf8").replace("      - {product: P-001, as: table}", '      - {text: "text.md#r-1"}\n      - {product: P-001, as: table}'))
  writeFileSync(join(dir, "presentation/text.md"), `## r-1\n\n${text}\n`)
  return dir
}
const page = (outDir: string) => readFileSync(join(outDir, "index.html"), "utf8")

describe("formatValue", () => {
  it("shows a value as its column declares", () => {
    expect(formatValue("0.3145", { format: "0.0%", unit: "ratio" })).toBe("31.5%")
    expect(formatValue("1234567.891", { format: "#,##0.00" })).toBe("1,234,567.89")
    expect(formatValue("12", { format: "0", unit: "ms" })).toBe("12 ms")
    expect(formatValue("2000", {})).toBe("2000")
  })

  it("shows what it cannot format as recorded", () => {
    expect(formatValue("n/a", { format: "0.0%" })).toBe("n/a")
    expect(formatValue("5", { format: "yyyy" })).toBe("5")
    expect(formatValue("", { format: "0" })).toBe("")
  })
})

describe("renderMarkdown", () => {
  const study = loadStudy(minimal)

  it("turns paragraphs, lists, code and emphasis into HTML and escapes everything else", () => {
    const html = renderMarkdown(study, "## r-1\n\nA **bold** and *plain* `x<y` <script>alert(1)</script>.\n\n- one\n- two\n\n```\n<b>\n```")
    expect(html).toContain("<h5>r-1</h5>")
    expect(html).toContain("<p>A <strong>bold</strong> and <em>plain</em> <code>x&lt;y</code> &lt;script&gt;alert(1)&lt;/script&gt;.</p>")
    expect(html).toContain("<ul><li>one</li><li>two</li></ul>")
    expect(html).toContain("<pre><code>&lt;b&gt;</code></pre>")
    expect(html).not.toContain("<script>")
  })

  it("reads a cell from its product and links a citation to its source", () => {
    const html = renderMarkdown(study, "Value {{cell:P-001#a@v}} from {{cite:S-001}}, and {{literal: 3 samples}}.")
    expect(html).toContain('<span class="cell" title="P-001#a@v">1</span>')
    expect(html).toContain('<a class="cite" href="#S-001">[S-001]</a>')
    expect(html).toContain("and 3 samples.")
  })

  it("only links to http and https addresses", () => {
    const html = renderMarkdown(study, "[ok](https://example.org/a) [bad](javascript:alert(1))")
    expect(html).toContain('<a href="https://example.org/a" rel="noopener">ok</a>')
    expect(html).not.toContain('<a href="javascript')
  })
})

describe("render command", () => {
  it("writes one self-contained index.html with the overview, verdicts, report, sources, products and warnings", () => {
    const outDir = temp()
    const result = exec(["render", minimal, "--out-dir", outDir])
    expect(result.exit).toBe(EXIT.OK)
    const html = page(outDir)
    expect(html).toMatch(/^<!doctype html>/)
    for (const id of ["overview", "verdicts", "report", "sources", "products", "warnings", "limits"]) expect(html).toContain(`id="${id}"`)
    expect(html).toContain("<svg")
    expect(html).not.toMatch(/<script|<link |src="http|href="[^#h]/)
  })

  it("gives the same bytes on every run, and has no timestamp", () => {
    const a = temp()
    const b = temp()
    exec(["render", minimal, "--out-dir", a])
    exec(["render", minimal, "--out-dir", b])
    expect(page(a)).toBe(page(b))
  })

  it("refuses a study with errors: lists them, writes nothing and exits 1", () => {
    const outDir = join(temp(), "site")
    const result = exec(["render", join(FIXTURES_DIR, "e-ref-dangling"), "--out-dir", outDir])
    expect(result.exit).toBe(EXIT.FAILED)
    expect(result.err).toContain("refusing to render")
    expect(result.err).toContain("E-REF")
    expect(existsSync(outDir)).toBe(false)
  })

  it("refuses in --check mode too, and reports the errors as JSON", () => {
    const outDir = temp()
    const result = exec(["render", join(FIXTURES_DIR, "e-ref-dangling"), "--out-dir", outDir, "--check", "--json"])
    expect(result.exit).toBe(EXIT.FAILED)
    const parsed = JSON.parse(result.out) as { ok: boolean; refused: boolean; errors: { code: string }[] }
    expect(parsed.ok).toBe(false)
    expect(parsed.refused).toBe(true)
    expect(parsed.errors.map((e) => e.code)).toContain("E-REF")
  })

  it("needs --out-dir", () => {
    expect(exec(["render", minimal]).exit).toBe(EXIT.USAGE)
  })

  it("does not write into the study, not even the registry cache", () => {
    const dir = copyFixture("valid-minimal")
    expect(exec(["render", dir, "--out-dir", temp()]).exit).toBe(EXIT.OK)
    expect(existsSync(join(dir, ".paperflow"))).toBe(false)
  })

  it("--check compares with the existing page and writes nothing", () => {
    const outDir = temp()
    expect(exec(["render", minimal, "--out-dir", outDir, "--check"]).exit).toBe(EXIT.FAILED)
    expect(existsSync(join(outDir, "index.html"))).toBe(false)
    exec(["render", minimal, "--out-dir", outDir])
    expect(exec(["render", minimal, "--out-dir", outDir, "--check"]).exit).toBe(EXIT.OK)
    writeFileSync(join(outDir, "index.html"), "changed")
    const result = exec(["render", minimal, "--out-dir", outDir, "--check", "--json"])
    expect(result.exit).toBe(EXIT.FAILED)
    expect((JSON.parse(result.out) as { ok: boolean }).ok).toBe(false)
  })

  it("shows the report text with its numbers read from the product, and the limits of the product", () => {
    const dir = withText("The value is {{cell:P-001#a@v}} ({{cite:S-001}}).")
    const outDir = temp()
    expect(exec(["render", dir, "--out-dir", outDir]).exit).toBe(EXIT.OK)
    const html = page(outDir)
    expect(html).toContain('<span class="cell" title="P-001#a@v">1</span>')
    expect(html).toContain('<a class="cite" href="#S-001">[S-001]</a>')
    expect(html).toContain('class="limits"')
  })

  it("escapes text from the records", () => {
    const dir = withText("Plain <img src=x onerror=alert()> text.")
    const outDir = temp()
    expect(exec(["render", dir, "--out-dir", outDir]).exit).toBe(EXIT.OK)
    expect(page(outDir)).toContain("&lt;img src=x onerror=alert()&gt;")
    expect(page(outDir)).not.toContain("<img src=x")
  })

  it("shows the recorded verdict with its actor, and the warnings", () => {
    const outDir = temp()
    exec(["render", join(FIXTURES_DIR, "w-same-actor"), "--out-dir", outDir])
    const html = page(outDir)
    expect(html).toContain("W-SAME-ACTOR")
    expect(html).toMatch(/<span class="badge"[^>]*>(supported|refuted|mixed|not_supported|inconclusive|untested)<\/span><\/td><td>llm/)
  })
})

describe("render command: what the reader needs to doubt the report", () => {
  it("lists every number with its recorded value and the command that traces it", () => {
    const outDir = temp()
    exec(["render", withText("The value is {{cell:P-001#a@v}}."), "--out-dir", outDir])
    const html = page(outDir)
    expect(html).toContain('id="figures"')
    expect(html).toContain("<code>paperflow trace &#39;P-001#a@v&#39;</code>".replace("&#39;", "'").replace("&#39;", "'"))
  })

  it("flags a product that is not ok where the report shows it", () => {
    const dir = withText("Plain.")
    const file = join(dir, "products/P-001/product.json")
    const envelope = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>
    envelope.status = "partial"
    envelope.status_note = "only half of the rows were built"
    writeFileSync(file, JSON.stringify(envelope, null, 2))
    const outDir = temp()
    const result = exec(["render", dir, "--out-dir", outDir])
    expect(result.exit).toBe(EXIT.OK)
    expect(page(outDir)).toContain("P-001 is not fully reliable")
    expect(page(outDir)).toContain("only half of the rows were built")
  })

  it("shows the verdict and actor of each hypothesis a section answers", () => {
    const outDir = temp()
    exec(["render", minimal, "--out-dir", outDir])
    expect(page(outDir)).toContain("Hypotheses answered here, with their recorded verdicts:")
  })
})

describe.skipIf(skipDemo)("render command on paperflow-demo", () => {
  it("writes the overview, the verdict of every hypothesis and the resolved report numbers", () => {
    const outDir = temp()
    expect(exec(["render", DEMO_DIR, "--out-dir", outDir]).exit).toBe(EXIT.OK)
    const html = page(outDir)
    for (const id of ["H-001", "H-002", "H-003", "H-004", "H-005"]) expect(html).toContain(`id="${id}"`)
    expect(html).toContain("refuted")
    expect(html).toContain('<span class="cell" title="P-001#float64@violations">')
    expect(html).not.toContain("{{")
  })

  it("is the same on every run", () => {
    const a = temp()
    const b = temp()
    exec(["render", DEMO_DIR, "--out-dir", a])
    exec(["render", DEMO_DIR, "--out-dir", b])
    expect(page(a)).toBe(page(b))
  })
})
