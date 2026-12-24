import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"
import { parse } from "yaml"

import { EXIT } from "../src/exit-codes.ts"
import { frozenRuleHash } from "../src/hash.ts"
import { addInnovation, commitAll, copyFixture, exec, gitInit, issuesOf } from "./helpers.ts"

const FILE = "hypotheses/H-001.yaml"
const read = (dir: string) => readFileSync(join(dir, FILE), "utf8")
const write = (dir: string, text: string) => writeFileSync(join(dir, FILE), text)
const frozenErrors = (dir: string) =>
  issuesOf(dir)
    .filter((i) => i.code === "E-RULE-FROZEN")
    .map((i) => i.message)

const unfreeze = (text: string) => text.replace(/ {2}frozen_(sha256|by|version): .*\n/g, "")
const loosen = (text: string) => text.replace('op: ">", value: 0', 'op: ">", value: -5')
/** Writes the hash that fits the rule as it now reads, as someone avoiding `freeze` could. */
const rehash = (text: string) => text.replace(/frozen_sha256: .*/, `frozen_sha256: ${frozenRuleHash((parse(text) as { decision_rule: Record<string, unknown> }).decision_rule)}`)

/** A committed study with a frozen rule, at a schema version whose history `validate` reads. */
function committed(schema = "1.1"): string {
  const dir = copyFixture("valid-minimal")
  addInnovation(dir)
  const config = join(dir, "STUDY.yaml")
  writeFileSync(config, readFileSync(config, "utf8").replace('schema_version: "1.0"', `schema_version: "${schema}"`))
  gitInit(dir)
  return dir
}

describe("a frozen rule against the committed history", () => {
  it("refuses to freeze loosened criteria after the freeze fields were deleted", () => {
    const dir = committed()
    write(dir, loosen(unfreeze(read(dir))))
    const before = read(dir)
    const result = exec(["freeze", "H-001", dir, "--by", "alice"])
    expect(result.exit).toBe(EXIT.FAILED)
    expect(result.err).toContain("higher than 1")
    expect(read(dir)).toBe(before)
  })

  it("reports loosened criteria with a hash written by hand, also after they are committed", () => {
    const dir = committed()
    write(dir, rehash(loosen(read(dir))))
    expect(frozenErrors(dir)).toEqual([expect.stringContaining("frozen with other tests, conditions or `frozen_at` as version 1")])
    commitAll(dir, "loosen")
    expect(frozenErrors(dir)).toHaveLength(1)
  })

  it("refuses to freeze a rule again under an earlier date", () => {
    const dir = committed()
    write(dir, unfreeze(read(dir)).replace("frozen_at: 2026-12-20", "frozen_at: 2026-12-01"))
    expect(exec(["freeze", "H-001", dir, "--by", "alice"]).exit).toBe(EXIT.FAILED)
  })

  it("reports a rule that was frozen and no longer is", () => {
    const dir = committed()
    write(dir, unfreeze(read(dir)).replace("lifecycle: registered", "lifecycle: draft"))
    expect(frozenErrors(dir)).toEqual([expect.stringContaining("is not frozen now")])
  })

  it("asks for a changes entry when only the version was raised", () => {
    const dir = committed()
    write(dir, loosen(unfreeze(read(dir))).replace("  version: 1\n", "  version: 2\n"))
    const result = exec(["freeze", "H-001", dir, "--by", "alice"])
    expect(result.exit).toBe(EXIT.FAILED)
    expect(result.err).toContain("`version: 2`")
  })

  it("accepts new criteria with a higher version and a changes entry", () => {
    const dir = committed()
    write(dir, loosen(read(dir)).replace("  version: 1\n", "  version: 2\n").replace("changes:\n", 'changes:\n  - {date: 2026-12-25, version: 2, what: "Lowered the threshold", why: "Test"}\n'))
    expect(exec(["freeze", "H-001", dir, "--by", "alice"]).exit).toBe(EXIT.OK)
    commitAll(dir, "version 2")
    expect(frozenErrors(dir)).toEqual([])
  })

  it("does not take a migration that leaves the criteria alone for a rewrite", () => {
    const dir = committed()
    write(dir, rehash(read(dir).replace("  version: 1\n", "  version: 1\n  note: a field added by a migration\n")))
    expect(frozenErrors(dir)).toEqual([])
  })

  it("leaves validate quiet for an older study, while freeze still refuses", () => {
    const dir = committed("1.0")
    write(dir, rehash(loosen(read(dir))))
    expect(frozenErrors(dir)).toEqual([])
    write(dir, unfreeze(read(dir)))
    expect(exec(["freeze", "H-001", dir, "--by", "alice"]).exit).toBe(EXIT.FAILED)
  })
})
