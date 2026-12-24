import { readFileSync } from "node:fs"
import { describe, expect, it } from "vite-plus/test"

import { generate, OUTPUT_FILE, parseMetamodel, SHARED_FILE } from "../scripts/metamodel.ts"
import { SHARED_METAMODEL } from "../src/generated/metamodel-shared.ts"
import { declaredReferences, forEachObject, isRetired, linkTargets, retiredField, retiredIds, withoutRetired } from "../src/metamodel.ts"
import { listEntries } from "../src/query.ts"
import { IssueLog } from "../src/issues.ts"
import { registeredObjects, type Study } from "../src/study.ts"

/** A study in memory. Only the fields the metamodel reads are filled in. */
function study(parts: Partial<Record<"sources" | "hypotheses" | "innovations" | "questions" | "datasets" | "rules" | "products" | "sections", unknown[]>>): Study {
  return { root: "/study", sources: [], hypotheses: [], innovations: [], questions: [], datasets: [], rules: [], products: [], sections: [], issues: new IssueLog(), ...parts } as unknown as Study
}

const loaded = (id: string, file: string, data: Record<string, unknown>) => ({ id, file, dir: "", sha256: "", data })

describe("metamodel", () => {
  it("src/generated/metamodel.ts and metamodel-shared.ts are generated from metamodel/study.pfm", async () => {
    const files = await generate()
    expect(readFileSync(OUTPUT_FILE, "utf8"), "run `pnpm metamodel`").toBe(files.get(OUTPUT_FILE))
    expect(readFileSync(SHARED_FILE, "utf8"), "run `pnpm metamodel`").toBe(files.get(SHARED_FILE))
  })

  it("requires every path of a kind with json views to be in one of them", async () => {
    const { errors } = await parseMetamodel(`
      kind product {
        collection products
        retired when declared.status is "retired"
        json declared as data.declared, envelope.data[] as data.envelope
        link tests to product: declared.tests[], built.tests[]
      }`)
    expect(errors.join("\n")).toMatch(/a json view of 'product' cannot step into a list/)
    expect(errors.join("\n")).toMatch(/'built.tests\[\]' of 'product' is in none of its json views/)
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
      innovation: [],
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

describe("version fields", () => {
  it("allows a version field only on a path of a versioned link, beside a field", async () => {
    const { errors } = await parseMetamodel(`
      kind rule { collection rules retired when data.status with version is "retired" }
      kind product {
        collection products
        retired when declared.status is "retired"
        link inputs to rule: declared.inputs[] with version
        link rules to rule@version: declared.rules[] with version, envelope.data.rules[].name with version
      }`)
    expect(errors.join("\n")).toMatch(/only a path of a versioned link can name a version field/)
    expect(errors.join("\n")).toMatch(/the link 'inputs' of 'product' is not versioned/)
    expect(errors.filter((e) => e.includes("version field sits beside"))).toHaveLength(1)
  })
})

describe("the shared metamodel", () => {
  /** Reads a path of the shared metamodel from a `--json` entry, as paperflow-viewer does. */
  function read(value: unknown, path: readonly string[]): unknown[] {
    if (path.length === 0) return [value]
    if (value === null || typeof value !== "object") return []
    const [head = "", ...rest] = path
    const field = (value as Record<string, unknown>)[head.replace(/\[\]$/, "")]
    if (!head.endsWith("[]")) return read(field, rest)
    return Array.isArray(field) ? field.flatMap((item) => read(item, rest)) : []
  }

  const full = study({
    hypotheses: [
      loaded("H-001", "hypotheses/H-001.yaml", {
        lifecycle: "retired",
        basis: [{ source: "S-001" }],
        expects: ["P-001"],
        decision_rule: { questions: ["Q-001"], tests: [{ question: "Q-002", product: "P-001" }] },
        report_slot: "R-1",
      }),
    ],
    questions: [loaded("Q-001", "questions/Q-001.yaml", { status: "active", hypothesis: "H-001", data_needs: ["D-001"] })],
    datasets: [loaded("D-001", "data/D-001/dataset.yaml", { status: "retired", derived_from: ["D-002"], method: { cites: [{ source: "S-001" }] }, derive: { rules: ["r@2"] } })],
    rules: [loaded("r", "rules/r.yaml", { status: "active", cites: [{ source: "S-002" }] })],
    products: [
      {
        id: "P-001",
        declared: { id: "P-001", status: "retired", inputs: ["D-001"], rules: ["r@1"], answers: ["Q-001"], tests: ["H-001"] },
        envelope: loaded("P-001", "products/P-001/product.json", { inputs: [{ ref: "D-002" }], rules: [{ name: "q", version: 4 }], answers: ["Q-002"], tests: ["H-002"] }),
      },
      { id: "P-002" },
    ],
    sections: [{ id: "R-1", file: "presentation/report.yaml", section: { id: "R-1", status: "retired", answers: ["H-001"], uses: ["P-001"], blocks: [{ text: "x" }, { product: "P-002" }] } }],
  })

  it("names the field that holds the version of a rule in a product envelope", () => {
    const rules = SHARED_METAMODEL.product.links.find((l) => l.rel === "rules")
    expect(rules?.versions).toEqual([null, "version"])
    const [entry] = listEntries(full).filter((e) => e.id === "P-001")
    expect(read(entry, ["data", "envelope", "rules[]", rules?.versions[1] ?? ""])).toEqual([4])
  })

  it("reads the same references and retired markers from the --json entries as the CLI reads from the study", () => {
    const objects = new Map<string, unknown>()
    forEachObject(full, (kind, object) => objects.set(`${kind}:${object.id}`, object))
    const entries = listEntries(full)
    expect(entries).toHaveLength(objects.size)
    for (const entry of JSON.parse(JSON.stringify(entries)) as { id: string; kind: keyof typeof SHARED_METAMODEL }[]) {
      const spec = SHARED_METAMODEL[entry.kind]
      const object = objects.get(`${entry.kind}:${entry.id}`) as never
      const where = `${entry.kind} ${entry.id}`
      expect(read(entry, spec.retired.path).includes(spec.retired.value), where).toBe(isRetired(entry.kind, object))
      for (const link of spec.links) {
        const values = link.paths.flatMap((path) => read(entry, path)).filter((v): v is string => typeof v === "string")
        const targets = [...new Set(link.versioned ? values.map((v) => v.split("@")[0]) : values)]
        expect(targets.sort(), `${where} ${link.rel}`).toEqual(linkTargets(entry.kind, link.rel, object).sort())
      }
    }
  })
})
