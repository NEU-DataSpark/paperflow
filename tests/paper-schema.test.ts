import { describe, expect, it } from "vite-plus/test"

import { formatRef, kindOfLocalId, parseCellRef, parseRef } from "../src/paper-ref.ts"
import { MaterialsSchema, OutlineSchema, PaperSchema, ReviewSchema, ScopeSchema, SnapshotSchema } from "../src/paper-schema.ts"
import { CELL_RE } from "../src/text.ts"

const sha = "a".repeat(64)
const base = { schema_version: "1.0" }

describe("references into a study", () => {
  it("splits an alias and a local ID and names the kind", () => {
    expect(parseRef("assoc:H-001")).toEqual({ alias: "assoc", id: "H-001", kind: "hypothesis" })
    expect(parseRef("assoc:R-3.2")).toEqual({ alias: "assoc", id: "R-3.2", kind: "section" })
    expect(parseRef("b2:S-010")?.kind).toBe("source")
    expect(parseRef("assoc:Q-002")).toEqual({ alias: "assoc", id: "Q-002", kind: "question" })
    expect(parseRef("assoc:float-rule@3")).toEqual({ alias: "assoc", id: "float-rule@3", kind: "rule" })
    expect(formatRef(parseRef("assoc:D-002")!)).toBe("assoc:D-002")
  })

  it("rejects a bare ID, a bad alias and a malformed ID", () => {
    for (const text of ["H-001", ":H-001", "Assoc:H-001", "1a:H-001", "assoc:H-1", "assoc:R-", "assoc:S-1", "assoc:", "assoc:a b"]) expect(parseRef(text), text).toBeUndefined()
  })

  it("tells a rule from a malformed numbered ID", () => {
    expect(kindOfLocalId("float-rule")).toBe("rule")
    expect(kindOfLocalId("P-1")).toBeUndefined()
  })

  it("reads a cell reference with an alias and agrees with the marker grammar of the text", () => {
    expect(parseCellRef("assoc:P-001#integer@violations")).toEqual({ alias: "assoc", product: "P-001", key: "integer", column: "violations" })
    expect(parseCellRef("assoc:P-001#@total")).toEqual({ alias: "assoc", product: "P-001", key: "", column: "total" })
    expect(parseCellRef("assoc:H-001#a@b")).toBeUndefined()
    expect(parseCellRef("assoc:P-001#key@")).toBeUndefined()
    expect(parseCellRef("P-001#key@col")).toBeUndefined()
    const marker = [...`{{cell:assoc:P-001#integer@violations}}`.matchAll(CELL_RE)][0]!
    expect(parseCellRef(`${marker[1]}#${marker[2]}@${marker[3]}`)).toMatchObject({ product: "P-001", column: "violations" })
  })
})

describe("PAPER.yaml", () => {
  it("accepts one or many studies and keeps unknown fields", () => {
    const parsed = PaperSchema.parse({ name: "float-paper", ...base, venue: "free text", studies: { assoc: "../associativity", b2: "../other" }, extra: 1 })
    expect(parsed.extra).toBe(1)
  })

  it("needs a study and a valid alias", () => {
    expect(PaperSchema.safeParse({ name: "p", ...base, studies: {} }).success).toBe(false)
    expect(PaperSchema.safeParse({ name: "p", ...base, studies: { "Bad Alias": "../s" } }).success).toBe(false)
    expect(PaperSchema.safeParse({ name: "p", ...base }).success).toBe(false)
  })
})

describe("scope.yaml", () => {
  it("selects hypotheses of any verdict and excludes with a reason", () => {
    const scope = ScopeSchema.parse({
      ...base,
      main_claim: "Floating-point addition is not associative.",
      selected: [
        { ref: "assoc:H-001", role: "result" },
        { ref: "assoc:H-004", role: "limitation" },
      ],
      excluded: [{ ref: "assoc:H-002", reason: "out of scope for this paper" }],
    })
    expect(scope.selected).toHaveLength(2)
  })

  it("refuses an exclusion without a reason, a bare ID and an object that is not a hypothesis", () => {
    expect(ScopeSchema.safeParse({ ...base, main_claim: "x", excluded: [{ ref: "assoc:H-002", reason: "" }] }).success).toBe(false)
    expect(ScopeSchema.safeParse({ ...base, main_claim: "x", selected: [{ ref: "H-001", role: "result" }] }).success).toBe(false)
    expect(ScopeSchema.safeParse({ ...base, main_claim: "x", selected: [{ ref: "assoc:P-001", role: "result" }] }).success).toBe(false)
  })
})

describe("questions", () => {
  it("are detail: usable as material and as a concern, never as a selected hypothesis", () => {
    expect(MaterialsSchema.safeParse({ ...base, items: [{ ref: "assoc:Q-001", role: "method" }] }).success).toBe(true)
    expect(ReviewSchema.safeParse({ id: "V-002", ...base, on: "v1", label: "R2", gist: "g", concerns: ["assoc:Q-001"] }).success).toBe(true)
    expect(OutlineSchema.safeParse({ ...base, sections: [{ id: "PS-1", title: "t", kind: "methods", text: "text.md#ps-1", uses: ["assoc:Q-001"] }] }).success).toBe(true)
    expect(ScopeSchema.safeParse({ ...base, main_claim: "x", selected: [{ ref: "assoc:Q-001", role: "result" }] }).success).toBe(false)
  })
})

describe("materials.yaml", () => {
  it("gives each object a role from the fixed list", () => {
    expect(
      MaterialsSchema.safeParse({
        ...base,
        items: [
          { ref: "assoc:P-001", role: "evidence" },
          { ref: "assoc:S-001", role: "background" },
        ],
      }).success,
    ).toBe(true)
    expect(MaterialsSchema.safeParse({ ...base, items: [{ ref: "assoc:P-001", role: "decoration" }] }).success).toBe(false)
  })
})

describe("outline.yaml", () => {
  const section = { title: "Results", kind: "results" }

  it("takes content from a report section, from own text, or from own text that overrides a report section", () => {
    const outline = OutlineSchema.parse({
      ...base,
      sections: [
        { id: "PS-1", ...section, from: "assoc:R-1" },
        { id: "PS-2", ...section, text: "text.md#ps-2" },
        { id: "PS-2.1", ...section, text: "text.md#ps-2-1", overrides: "assoc:R-2", overrides_sha256: sha },
      ],
    })
    expect(outline.sections.map((s) => s.id)).toEqual(["PS-1", "PS-2", "PS-2.1"])
  })

  it("needs exactly one source of content", () => {
    expect(OutlineSchema.safeParse({ ...base, sections: [{ id: "PS-1", ...section }] }).success).toBe(false)
    expect(OutlineSchema.safeParse({ ...base, sections: [{ id: "PS-1", ...section, from: "assoc:R-1", text: "text.md#ps-1" }] }).success).toBe(false)
  })

  it("records an override together with the hash it replaced, and only for own text", () => {
    expect(OutlineSchema.safeParse({ ...base, sections: [{ id: "PS-1", ...section, text: "text.md#ps-1", overrides: "assoc:R-1" }] }).success).toBe(false)
    expect(OutlineSchema.safeParse({ ...base, sections: [{ id: "PS-1", ...section, text: "text.md#ps-1", overrides_sha256: sha }] }).success).toBe(false)
    expect(OutlineSchema.safeParse({ ...base, sections: [{ id: "PS-1", ...section, from: "assoc:R-1", overrides: "assoc:R-1", overrides_sha256: sha }] }).success).toBe(false)
  })

  it("places product blocks after an own text only, as a chart, a table or an image", () => {
    const own = { id: "PS-1", ...section, text: "text.md#ps-1" }
    const parsed = OutlineSchema.parse({ ...base, sections: [{ ...own, blocks: [{ product: "assoc:P-001", as: "chart", chart: "rate" }] }] })
    expect(parsed.sections[0]!.blocks).toEqual([{ product: "assoc:P-001", as: "chart", chart: "rate" }])
    expect(OutlineSchema.parse({ ...base, sections: [own] }).sections[0]!.blocks).toEqual([])
    expect(OutlineSchema.safeParse({ ...base, sections: [{ ...own, blocks: [{ product: "assoc:P-001", as: "figure" }] }] }).success).toBe(false)
    expect(OutlineSchema.safeParse({ ...base, sections: [{ ...own, blocks: [{ as: "chart", chart: "rate" }] }] }).success).toBe(false)
    expect(OutlineSchema.safeParse({ ...base, sections: [{ ...own, blocks: [{ product: "assoc:R-1", as: "table" }] }] }).success).toBe(false)
    const taken = { id: "PS-1", ...section, from: "assoc:R-1", blocks: [{ product: "assoc:P-001", as: "table" }] }
    const refused = OutlineSchema.safeParse({ ...base, sections: [taken] })
    expect(refused.success).toBe(false)
    expect(refused.error?.issues.map((i) => i.message).join("\n")).toMatch(/blocks needs the paper's own text/)
    expect(OutlineSchema.safeParse({ ...base, sections: [{ ...taken, status: "retired" }] }).success).toBe(true)
  })

  it("accepts a retired section without content and rejects bad IDs", () => {
    expect(OutlineSchema.safeParse({ ...base, sections: [{ id: "PS-1", ...section, status: "retired" }] }).success).toBe(true)
    expect(OutlineSchema.safeParse({ ...base, sections: [{ id: "R-1", ...section, from: "assoc:R-1" }] }).success).toBe(false)
  })
})

describe("reviews/V-001.yaml", () => {
  const review = { id: "V-001", ...base, on: "v1", label: "R1", gist: "The float control is too small." }

  it("starts as pending and links to what it concerns", () => {
    const parsed = ReviewSchema.parse({ ...review, concerns: ["assoc:P-002", "PS-3"] })
    expect(parsed.disposition).toBe("pending")
  })

  it("needs a response once it is no longer pending", () => {
    expect(ReviewSchema.safeParse({ ...review, disposition: "addressed" }).success).toBe(false)
    expect(ReviewSchema.safeParse({ ...review, disposition: "addressed", response: "Added P-004." }).success).toBe(true)
  })

  it("needs a reason when declined", () => {
    expect(ReviewSchema.safeParse({ ...review, disposition: "declined" }).success).toBe(false)
    expect(ReviewSchema.safeParse({ ...review, disposition: "declined", response: "Out of scope: the study fixes the sample." }).success).toBe(true)
  })

  it("refuses a concern that is neither a qualified study object nor a paper section", () => {
    expect(ReviewSchema.safeParse({ ...review, concerns: ["P-002"] }).success).toBe(false)
    expect(ReviewSchema.safeParse({ ...review, on: "first" }).success).toBe(false)
  })
})

describe("snapshots/v1.yaml", () => {
  it("lists the hashes of the used objects and of the section texts", () => {
    const snapshot = SnapshotSchema.parse({ ...base, version: "v1", objects: [{ ref: "assoc:P-001", sha256: sha }], sections: [{ id: "PS-1", sha256: sha }] })
    expect(snapshot.objects).toHaveLength(1)
    expect(SnapshotSchema.safeParse({ ...base, version: "v1", objects: [{ ref: "assoc:P-001", sha256: "abc" }] }).success).toBe(false)
  })
})
