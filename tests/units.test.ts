import { describe, expect, it } from "vite-plus/test"

import { parseCsv, readTable } from "../src/csv.ts"
import { canonicalJson, dirSha256, frozenRuleHash, sha256 } from "../src/hash.ts"
import { extractAnchor, findBareNumber } from "../src/text.ts"
import { shouldSkipDemo } from "./helpers.ts"

describe("hash", () => {
  it("hashes a known string", () => {
    expect(sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
  })

  it("canonicalises JSON with sorted keys and no whitespace", () => {
    expect(canonicalJson({ b: 1, a: [true, null, "x"], c: { z: 1, y: 2 } })).toBe('{"a":[true,null,"x"],"b":1,"c":{"y":2,"z":1}}')
  })

  it("ignores frozen_sha256 and frozen_by when hashing a rule", () => {
    const rule = { version: 1, tests: [{ id: "T1" }] }
    expect(frozenRuleHash({ ...rule, frozen_sha256: "x", frozen_by: "alice" })).toBe(frozenRuleHash(rule))
  })

  it("does not depend on the order of the files in a directory hash", () => {
    const a = { path: "a", sha256: "1" }
    const b = { path: "b", sha256: "2" }
    expect(dirSha256([b, a])).toBe(dirSha256([a, b]))
  })
})

describe("csv", () => {
  it("reads quoted fields, doubled quotes and CRLF", () => {
    expect(parseCsv('a,b\r\n"x,y","he said ""hi"""\r\n')).toEqual([
      ["a", "b"],
      ["x,y", 'he said "hi"'],
    ])
  })

  it("reads a file without a final newline", () => {
    expect(readTable("k,v\na,1").rows).toEqual([{ k: "a", v: "1" }])
  })

  it("keeps empty fields", () => {
    expect(parseCsv("a,b,c\n1,,3\n")[1]).toEqual(["1", "", "3"])
  })
})

describe("text", () => {
  it("finds a bare number in prose", () => {
    expect(findBareNumber("We drew 2000 triples.")).toBe("2000")
  })

  it("ignores references, IDs, headings and code", () => {
    const text = ["## r-1", "", "See {{cite:S-001}} and {{cell:P-001#integer@n}} for P-001, H-002 and `x = 3`.", "{{literal: 42}} is fine.", "```", "7", "```"].join("\n")
    expect(findBareNumber(text)).toBeUndefined()
  })

  it("does not flag numbers written as words", () => {
    expect(findBareNumber("Sixty-four-bit numbers, four systems.")).toBeUndefined()
  })

  it("extracts the text under a heading up to the next heading of the same level", () => {
    const md = "## r-1\n\nfirst\n\n### sub\n\nstill first\n\n## r-2\n\nsecond\n"
    expect(extractAnchor(md, "r-1")).toBe("first\n\n### sub\n\nstill first")
    expect(extractAnchor(md, "r-2")).toBe("second")
    expect(extractAnchor(md, "r-3")).toBeUndefined()
  })
})

describe("demo requirement", () => {
  it("skips the demo tests only when the demo is missing and not required", () => {
    expect(shouldSkipDemo(false, false)).toBe(true)
    expect(shouldSkipDemo(false, true)).toBe(false)
    expect(shouldSkipDemo(true, false)).toBe(false)
    expect(shouldSkipDemo(true, true)).toBe(false)
  })
})
