import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"
import { parse, stringify } from "yaml"

import { copyFixture, issuesOf } from "./helpers.ts"

const PRODUCT = "products/P-001/product.json"

/** A copy of valid-minimal whose P-001 has the given `charts` (and, optionally, other changed fields). */
function studyWith(charts: unknown[], change: (p: Record<string, unknown>) => void = () => {}): string {
  const dir = copyFixture("valid-minimal")
  const product = JSON.parse(readFileSync(join(dir, PRODUCT), "utf8")) as Record<string, unknown>
  product.charts = charts
  change(product)
  writeFileSync(join(dir, PRODUCT), JSON.stringify(product, null, 2))
  return dir
}

const chartMessages = (dir: string) =>
  issuesOf(dir)
    .filter((i) => i.code === "E-CHART")
    .map((i) => i.message)

const line = { id: "v-by-k", type: "line", title: "v by k", alt: "v for each k", x: { column: "k" }, y: [{ column: "v" }] }

describe("charts", () => {
  it("accepts a chart that names declared columns", () => {
    expect(issuesOf(studyWith([line])).filter((i) => i.severity === "error")).toEqual([])
  })

  it("rejects an unknown type or intent, a duplicate id and an undeclared column", () => {
    const messages = chartMessages(
      studyWith([
        { ...line, type: "pie", intent: "drama" },
        { ...line, y: [{ column: "missing" }] },
      ]),
    )
    expect(messages).toContainEqual(expect.stringContaining("type pie is not one of"))
    expect(messages).toContainEqual(expect.stringContaining("intent drama is not one of"))
    expect(messages).toContainEqual(expect.stringContaining("the id is used by another chart"))
    expect(messages).toContainEqual(expect.stringContaining("y names missing, which is not in `columns`"))
  })

  it("needs numbers on a measure axis and on a linear x axis", () => {
    const messages = chartMessages(studyWith([{ ...line, x: { column: "k", scale: "linear" }, y: [{ column: "k" }] }]))
    expect(messages).toContainEqual(expect.stringContaining("y k is string; it must be int or float"))
    expect(messages).toContainEqual(expect.stringContaining("a linear x axis needs int, float or date"))
  })

  it("needs both bounds of an interval and a name for it", () => {
    const messages = chartMessages(studyWith([{ ...line, y: [{ column: "v", low: "v" }] }]))
    expect(messages).toContainEqual(expect.stringContaining("needs both low and high"))
    expect(messages).toContainEqual(expect.stringContaining("`interval` must say what low and high are"))
  })

  it("keeps a bar on a zero baseline and a dumbbell to two columns", () => {
    const messages = chartMessages(
      studyWith([
        { ...line, type: "bar", axes: { y: { zero: false } } },
        { ...line, id: "pair", type: "dumbbell" },
      ]),
    )
    expect(messages).toContainEqual(expect.stringContaining("a bar is read from zero"))
    expect(messages).toContainEqual(expect.stringContaining("a dumbbell chart joins exactly two y columns"))
  })

  it("refuses a log axis over a value that is not positive", () => {
    const dir = studyWith([{ ...line, axes: { y: { scale: "log" } } }])
    writeFileSync(join(dir, "products/P-001/data.csv"), "k,v\na,0\n")
    expect(chartMessages(dir)).toContainEqual(expect.stringContaining("cannot go on a log axis"))
  })

  it("lets a chart product declare charts instead of a drawn chart output", () => {
    const declared = (kind: string, charts: unknown[]) => {
      const dir = studyWith(charts, (p) => (p.kind = kind))
      const registry = join(dir, "products/products.yaml")
      const yaml = parse(readFileSync(registry, "utf8")) as { products: { kind: string }[] }
      yaml.products[0]!.kind = kind
      writeFileSync(registry, stringify(yaml))
      return issuesOf(dir).filter((i) => i.code === "E-KIND")
    }
    expect(declared("chart", [line])).toEqual([])
    expect(declared("chart", [])).toHaveLength(1)
  })

  it("checks that a report block names a chart the product declares", () => {
    const dir = studyWith([line])
    const report = join(dir, "presentation/report.yaml")
    const yaml = parse(readFileSync(report, "utf8")) as { sections: { blocks: Record<string, string>[] }[] }
    yaml.sections[0]!.blocks = [
      { product: "P-001", as: "chart", chart: "v-by-k" },
      { product: "P-001", as: "chart", chart: "nope" },
    ]
    writeFileSync(report, stringify(yaml))
    expect(chartMessages(dir)).toEqual(["P-001 declares no chart nope"])
  })
})
