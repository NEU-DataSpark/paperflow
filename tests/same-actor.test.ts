import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"

import { sha256 } from "../src/hash.ts"
import { copyFixture, issuesOf } from "./helpers.ts"

const read = (dir: string, file: string) => readFileSync(join(dir, file), "utf8")
const change = (dir: string, file: string, from: string | RegExp, to: string) => {
  const text = read(dir, file)
  expect(text).toMatch(from)
  writeFileSync(join(dir, file), text.replace(from, to))
}
const same = (dir: string) => issuesOf(dir).filter((i) => i.code === "W-SAME-ACTOR")

describe("W-SAME-ACTOR (decision D32)", () => {
  it("warns once for a hypothesis whose verifier, freezer and judge are the same actor", () => {
    const found = same(copyFixture("w-same-actor"))
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ severity: "warning", id: "H-001", file: "hypotheses/H-001.yaml" })
    expect(found[0]!.message).toContain("llm")
    expect(found[0]!.message).toContain("S-001")
  })

  it("is only a warning: the study has no errors", () => {
    expect(issuesOf(copyFixture("w-same-actor")).filter((i) => i.severity === "error")).toEqual([])
  })

  it("does not warn when the judge is someone else", () => {
    const dir = copyFixture("w-same-actor")
    change(dir, "hypotheses/H-001.yaml", "judged_by: llm", "judged_by: A. Person")
    expect(same(dir)).toEqual([])
  })

  it("does not warn when the rule was frozen by someone else", () => {
    const dir = copyFixture("w-same-actor")
    change(dir, "hypotheses/H-001.yaml", "frozen_by: llm", "frozen_by: A. Person")
    expect(same(dir)).toEqual([])
  })

  it("does not warn when the source was verified by someone else", () => {
    const dir = copyFixture("w-same-actor")
    change(dir, "sources/S-001/source.yaml", "by: llm,", "by: A. Person,")
    expect(same(dir)).toEqual([])
  })

  it("compares only the sources the hypothesis uses, and only verified ones", () => {
    const unused = copyFixture("w-same-actor")
    change(unused, "hypotheses/H-001.yaml", /basis:\n.*\n/, "basis: []\n")
    expect(same(unused)).toEqual([])

    const notVerified = copyFixture("w-same-actor")
    change(notVerified, "sources/S-001/source.yaml", "status: verified", "status: stale")
    expect(same(notVerified)).toEqual([])
  })

  it("ignores case and surrounding spaces in the actor value", () => {
    const dir = copyFixture("w-same-actor")
    change(dir, "hypotheses/H-001.yaml", "judged_by: llm", 'judged_by: " LLM "')
    expect(same(dir)).toHaveLength(1)
  })

  it("does not warn when there is no verdict or no frozen_by to compare", () => {
    const noVerdict = copyFixture("w-same-actor")
    change(noVerdict, "hypotheses/H-001.yaml", /verdict:[\s\S]*$/, "")
    expect(same(noVerdict)).toEqual([])
    const noBy = copyFixture("w-same-actor")
    change(noBy, "hypotheses/H-001.yaml", / {2}frozen_by: llm\n/, "")
    expect(same(noBy)).toEqual([])
  })

  it("reports one warning even when several verified sources match", () => {
    const dir = copyFixture("w-same-actor")
    mkdirSync(join(dir, "sources/S-002"), { recursive: true })
    writeFileSync(join(dir, "sources/S-002/original.txt"), "a second stored copy\n")
    writeFileSync(
      join(dir, "sources/S-002/source.yaml"),
      `id: S-002\nschema_version: "1.0"\ntype: dataset\ncopy: {file: original.txt, sha256: "${sha256("a second stored copy\n")}"}\nverified: {status: verified, by: llm, date: 2026-12-20, method: read}\n`,
    )
    change(dir, "hypotheses/H-001.yaml", /basis:\n.*\n/, "basis:\n  - {source: S-001, role: counterexample}\n  - {source: S-002, role: context}\n")
    const found = same(dir)
    expect(found).toHaveLength(1)
    expect(found[0]!.message).toContain("S-001, S-002")
  })
})
