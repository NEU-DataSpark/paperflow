import { readFileSync } from "node:fs"
import { describe, expect, it } from "vite-plus/test"

import { generate, OUTPUT_FILE, parseMetamodel } from "../scripts/metamodel.ts"
import { declaredReferences, isRetired, linkTargets, retiredField, retiredIds, withoutRetired } from "../src/metamodel.ts"
import { IssueLog } from "../src/issues.ts"
import { registeredObjects, type Study } from "../src/study.ts"

/** A study in memory. Only the fields the metamodel reads are filled in. */
function study(parts: Partial<Record<"sources" | "hypotheses" | "questions" | "datasets" | "rules" | "products" | "sections", unknown[]>>): Study {
  return { root: "/study", sources: [], hypotheses: [], questions: [], datasets: [], rules: [], products: [], sections: [], issues: new IssueLog(), ...parts } as unknown as Study
}

const loaded = (id: string, file: string, data: Record<string, unknown>) => ({ id, file, dir: "", sha256: "", data })

describe("metamodel", () => {
  it("src/generated/metamodel.ts is generated from metamodel/study.pfm", async () => {
    expect(readFileSync(OUTPUT_FILE, "utf8"), "run `pnpm metamodel`").toBe(await generate())
  })

  it("reports an unknown kind, a link declared twice and a retired field inside a list", async () => {
    const text = `
      kind source { prefix "S" collection sources retired when data.status is "retired" }
      kind hypothesis {
        collection hypotheses
        retired when data.history[].lifecycle is "retired"
        link basis to source: data.basis[].source
        link basis to source: data.cites[]
        link expects to prodct: data.expects[]
      }`
    const { errors } = await parseMetamodel(text)
    expect(errors.join("\n")).toMatch(/Could not resolve reference to Kind named 'prodct'/)
    expect(errors.join("\n")).toMatch(/declares the link 'basis' twice/)
    expect(errors.join("\n")).toMatch(/retired field of 'hypothesis' cannot step into a list/)
  })

  it("reads field names that are keywords of the metamodel language", async () => {
    const { errors, kinds } = await parseMetamodel(
      `kind product { collection products file envelope.file default "x" retired when declared.status is "retired" link links to product: declared.link[], declared.kind }`,
    )
    expect(errors).toEqual([])
    expect(kinds[0]?.file?.segments.map((s) => s.name)).toEqual(["envelope", "file"])
    expect(kinds[0]?.links[0]?.paths.map((p) => p.segments.map((s) => s.name))).toEqual([
      ["declared", "link"],
      ["declared", "kind"],
    ])
  })
})

describe("declared references", () => {
  it("keeps only the rule name of a versioned reference and skips missing values", () => {
    const refs = declaredReferences(
      study({
        products: [{ id: "P-001", declared: { id: "P-001", inputs: ["D-001"], rules: ["r@2"], answers: [], tests: [] } }],
        sections: [{ id: "R-1", file: "presentation/report.yaml", section: { id: "R-1", answers: [], uses: [], blocks: [{ text: "no product" }, { product: "P-001" }] } }],
      }),
    )
    expect(refs).toEqual([
      { from: "P-001", to: "D-001", rel: "inputs", expects: "dataset", file: "products/products.yaml" },
      { from: "P-001", to: "r", rel: "rules", expects: "rule", file: "products/products.yaml" },
      { from: "R-1", to: "P-001", rel: "uses", expects: "product", file: "presentation/report.yaml" },
    ])
  })
})

describe("helpers for the commands and the checks", () => {
  const product = {
    id: "P-001",
    declared: { id: "P-001", status: "retired", inputs: [], rules: ["r@1"], answers: ["Q-001"], tests: [] },
    envelope: loaded("P-001", "products/P-001/product.json", { answers: ["Q-001", "Q-002"], rules: [{ name: "r" }] }),
  }

  it("tells whether an object is retired by the field its kind uses", () => {
    expect(isRetired("product", product as never)).toBe(true)
    expect(isRetired("hypothesis", loaded("H-001", "h.yaml", { lifecycle: "retired", status: "active" }) as never)).toBe(true)
    expect(isRetired("hypothesis", loaded("H-001", "h.yaml", { status: "retired" }) as never)).toBe(false)
    expect(retiredField("hypothesis")).toBe("lifecycle")
    expect(retiredField("section")).toBe("status")
  })

  it("reads the distinct targets of one reference from every path", () => {
    expect(linkTargets("product", "answers", product as never)).toEqual(["Q-001", "Q-002"])
    expect(linkTargets("product", "rules", product as never)).toEqual(["r"])
    expect(() => linkTargets("product", "basis", product as never)).toThrow(/no 'basis' reference for product/)
  })

  it("registers every object with its kind and the file that declares it", () => {
    const registered = registeredObjects(study({ products: [product], rules: [loaded("r", "rules/r.yaml", {})] }))
    expect([...registered.values()]).toEqual([
      { kind: "rule", id: "r", file: "rules/r.yaml" },
      { kind: "product", id: "P-001", file: "products/P-001/product.json" },
    ])
  })
})

describe("withoutRetired", () => {
  const full = study({
    sources: [loaded("S-001", "sources/S-001/source.yaml", { status: "active" }), loaded("S-002", "sources/S-002/source.yaml", { status: "retired" })],
    hypotheses: [
      loaded("H-001", "hypotheses/H-001.yaml", {
        lifecycle: "registered",
        basis: [
          { source: "S-001", role: "motivates" },
          { source: "S-002", role: "context" },
        ],
        expects: ["P-001", "P-002"],
        decision_rule: {
          questions: ["Q-001"],
          tests: [
            { id: "T1", question: "Q-001", product: "P-001" },
            { id: "T2", question: "Q-001", product: "P-002" },
          ],
        },
      }),
      loaded("H-002", "hypotheses/H-002.yaml", { lifecycle: "retired", basis: [], expects: [] }),
    ],
    questions: [loaded("Q-001", "questions/Q-001.yaml", { status: "active", hypothesis: "H-002", data_needs: ["D-001", "D-002"] })],
    datasets: [
      loaded("D-001", "data/D-001/dataset.yaml", { status: "active", derived_from: ["D-002"], derive: { rules: ["r@1", "old@1"] } }),
      loaded("D-002", "data/D-002/dataset.yaml", { status: "retired", derived_from: [] }),
    ],
    rules: [loaded("r", "rules/r.yaml", { status: "active", cites: [] }), loaded("old", "rules/old.yaml", { status: "retired", cites: [] })],
    products: [
      {
        id: "P-001",
        declared: { id: "P-001", inputs: ["D-001", "D-002"], rules: ["r@1", "old@1"], answers: ["Q-001"], tests: ["H-001", "H-002"] },
        envelope: loaded("P-001", "products/P-001/product.json", { inputs: [{ ref: "D-001" }, { ref: "D-002" }], rules: [{ name: "old" }], answers: [], tests: [] }),
      },
      { id: "P-002", declared: { id: "P-002", status: "retired", inputs: [], rules: [], answers: [], tests: [] } },
    ],
  })
  const kept = withoutRetired(full)

  it("finds the retired objects of every kind", () => {
    const gone = retiredIds(full)
    expect(Object.fromEntries(Object.entries(gone).map(([kind, ids]) => [kind, [...ids]]))).toEqual({
      source: ["S-002"],
      hypothesis: ["H-002"],
      question: [],
      dataset: ["D-002"],
      rule: ["old"],
      product: ["P-002"],
      section: [],
    })
  })

  it("drops retired objects", () => {
    expect(kept.sources.map((s) => s.id)).toEqual(["S-001"])
    expect(kept.hypotheses.map((h) => h.id)).toEqual(["H-001"])
    expect(kept.datasets.map((d) => d.id)).toEqual(["D-001"])
    expect(kept.rules.map((r) => r.id)).toEqual(["r"])
    expect(kept.products.map((p) => p.id)).toEqual(["P-001"])
  })

  it("drops list entries that point to a retired object, versioned rule references included", () => {
    const h = kept.hypotheses[0]!.data
    expect(h.basis.map((b) => b.source)).toEqual(["S-001"])
    expect(h.expects).toEqual(["P-001"])
    expect(h.decision_rule?.tests.map((t) => t.id)).toEqual(["T1"])
    expect(kept.questions[0]!.data.data_needs).toEqual(["D-001"])
    expect(kept.datasets[0]!.data.derived_from).toEqual([])
    expect(kept.datasets[0]!.data.derive?.rules).toEqual(["r@1"])
    const p = kept.products[0]!
    expect(p.declared?.inputs).toEqual(["D-001"])
    expect(p.declared?.rules).toEqual(["r@1"])
    expect(p.declared?.tests).toEqual(["H-001"])
    expect(p.envelope?.data.inputs.map((i) => i.ref)).toEqual(["D-001"])
    expect(p.envelope?.data.rules).toEqual([])
  })

  it("keeps a single-valued reference, such as the hypothesis of a question", () => {
    expect(kept.questions[0]!.data.hypothesis).toBe("H-002")
  })

  it("leaves the study it was given unchanged", () => {
    expect(full.datasets).toHaveLength(2)
    expect(full.hypotheses[0]!.data.basis).toHaveLength(2)
  })

  it("returns the same study when nothing is retired", () => {
    const active = study({ sources: [loaded("S-001", "sources/S-001/source.yaml", { status: "active" })] })
    expect(withoutRetired(active)).toBe(active)
  })
})
