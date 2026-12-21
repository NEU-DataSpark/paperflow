import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"

import { EXIT } from "../src/exit-codes.ts"
import { textWidth, wrapText } from "../src/svg.ts"
import { DEMO_DIR, demoAvailable, exec, FIXTURES_DIR } from "./helpers.ts"

const temp = () => mkdtempSync(join(tmpdir(), "paperflow-draw-"))
const minimal = join(FIXTURES_DIR, "valid-minimal")

describe("wrapText", () => {
  it("breaks at word boundaries", () => {
    expect(wrapText("Addition of integers (including zero and negatives) is associative", 212)).toEqual(["Addition of integers (including", "zero and negatives) is", "associative"])
  })

  it("ends the last line with an ellipsis when the text needs more lines", () => {
    expect(wrapText("Integer triples (zero and negatives included) and the results of both addition orders", 176, 2)).toEqual(["Integer triples (zero and", "negatives included) and…"])
  })

  it("shortens the last line until the ellipsis fits", () => {
    const [, last] = wrapText("Control: 64-bit binary floating-point triples and the results", 176, 2)
    expect(last).toBe("floating-point triples an…")
    expect(textWidth(last!)).toBeLessThanOrEqual(1760)
  })

  it("counts a CJK character as 12 px and a Latin one as 6.6 px", () => {
    expect(textWidth("ab")).toBe(132)
    expect(textWidth("中文")).toBe(240)
  })

  it("breaks a word that is wider than a line between characters", () => {
    const lines = wrapText("中".repeat(30), 120)
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join("")).toBe("中".repeat(30))
    for (const line of lines) expect(textWidth(line)).toBeLessThanOrEqual(1200)
  })

  it("gives no lines for an empty text", () => {
    expect(wrapText("   ", 100)).toEqual([])
  })
})

describe("graph command", () => {
  it("prints Mermaid with one group per kind and a class line per group", () => {
    const result = exec(["graph", minimal, "--format", "mermaid"])
    expect(result.exit).toBe(EXIT.OK)
    expect(result.out).toMatch(/^flowchart LR\n {2}subgraph grp_S\["Sources"\]/)
    expect(result.out).toContain('H_001 -->|"expects"| P_001')
    expect(result.out).toContain("class rule_r c_rule")
  })

  it("draws the same bytes on every run", () => {
    expect(exec(["graph", minimal]).out).toBe(exec(["graph", minimal]).out)
  })

  it("rejects an unknown format as a usage error", () => {
    expect(exec(["graph", minimal, "--format", "png"]).exit).toBe(EXIT.USAGE)
  })

  it("reports a folder that is not a study with exit 1", () => {
    const result = exec(["graph", tmpdir()])
    expect(result.exit).toBe(EXIT.FAILED)
    expect(result.err).toContain("not a study root")
  })

  it("writes a file with --out and checks it with --check", () => {
    const file = join(temp(), "g.mmd")
    expect(exec(["graph", minimal, "--format", "mermaid", "--out", file]).exit).toBe(EXIT.OK)
    expect(exec(["graph", minimal, "--format", "mermaid", "--out", file, "--check"]).exit).toBe(EXIT.OK)
    writeFileSync(file, "changed\n")
    expect(exec(["graph", minimal, "--format", "mermaid", "--out", file, "--check"]).exit).toBe(EXIT.FAILED)
    expect(readFileSync(file, "utf8")).toBe("changed\n")
  })

  it("treats a missing file as different under --check", () => {
    expect(exec(["graph", minimal, "--out", join(temp(), "none.svg"), "--check"]).exit).toBe(EXIT.FAILED)
  })

  it("needs a target for --check when the study has no overview product", () => {
    expect(exec(["graph", minimal, "--check"]).exit).toBe(EXIT.USAGE)
  })

  it("shows the recorded verdict on the node and draws the legend once", () => {
    const svg = exec(["graph", minimal]).out
    expect(svg).toContain(">supported</text>")
    expect(svg.match(/RECORDED VERDICT/g)).toHaveLength(1)
  })
})

describe.skipIf(!demoAvailable)("graph --check on the demo", () => {
  it("finds the overview product up to date", () => {
    expect(exec(["graph", DEMO_DIR, "--check"]).exit).toBe(EXIT.OK)
  })
})

describe("readme command", () => {
  it("needs --out-dir", () => {
    expect(exec(["readme", minimal]).exit).toBe(EXIT.USAGE)
  })

  it("writes README.md and graph.mmd, and --check agrees until a file changes", () => {
    const out = temp()
    expect(exec(["readme", minimal, "--out-dir", out]).exit).toBe(EXIT.OK)
    expect(existsSync(join(out, "README.md"))).toBe(true)
    expect(exec(["readme", minimal, "--out-dir", out, "--check"]).exit).toBe(EXIT.OK)
    writeFileSync(join(out, "README.md"), "edited by hand\n")
    const checked = exec(["readme", minimal, "--out-dir", out, "--check", "--json"])
    expect(checked.exit).toBe(EXIT.FAILED)
    expect(JSON.parse(checked.out).files.map((f: { ok: boolean }) => f.ok)).toEqual([false, true])
    expect(readFileSync(join(out, "README.md"), "utf8")).toBe("edited by hand\n")
  })

  it("leaves out the picture when the study has no overview product", () => {
    const out = temp()
    exec(["readme", minimal, "--out-dir", out])
    const text = readFileSync(join(out, "README.md"), "utf8")
    expect(text).not.toContain("![")
    expect(text).not.toContain("The picture above")
    expect(text).toContain("## Report sections")
  })
})

describe.skipIf(!demoAvailable)("readme command on the demo", () => {
  it("links the image relative to an output folder inside the study", () => {
    const root = temp()
    cpSync(DEMO_DIR, root, { recursive: true, filter: (src) => !src.includes(".git") && !src.includes(".paperflow") })
    exec(["readme", root, "--out-dir", join(root, "docs/overview")])
    expect(readFileSync(join(root, "docs/overview/README.md"), "utf8")).toContain("(../../products/P-002/overview.svg)")
  })
})
