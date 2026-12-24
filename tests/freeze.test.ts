import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vite-plus/test"
import { parse } from "yaml"

import { EXIT } from "../src/exit-codes.ts"
import { addInnovation, copyFixture, exec, issuesOf } from "./helpers.ts"

const FILE = "hypotheses/H-001.yaml"
const read = (dir: string) => readFileSync(join(dir, FILE), "utf8")
const write = (dir: string, text: string) => writeFileSync(join(dir, FILE), text)
const rule = (dir: string) => (parse(read(dir)) as { decision_rule: Record<string, unknown> }).decision_rule
const errorCodes = (dir: string) =>
  issuesOf(dir)
    .filter((i) => i.severity === "error")
    .map((i) => i.code)
const json = (argv: string[]) => JSON.parse(exec([...argv, "--json"]).out)

/** Edits the frozen rule the way a person would: a new test value, a new version and (optionally) a `changes` entry for that version. */
function edit(dir: string, { version = 2, entry = true }: { version?: number; entry?: boolean } = {}) {
  let text = read(dir).replace('op: ">", value: 0', 'op: ">", value: 5').replace("  version: 1\n", `  version: ${version}\n`)
  if (entry) text = text.replace("changes:\n", `changes:\n  - {date: 2026-12-25, version: ${version}, what: "Raised the threshold", why: "Test"}\n`)
  write(dir, text)
}

afterEach(() => vi.useRealTimers())

describe("freeze: closing the re-freeze loophole", () => {
  it("records the frozen version on the first freeze", () => {
    const dir = copyFixture("valid-minimal")
    addInnovation(dir)
    write(
      dir,
      read(dir)
        .replace(/ {2}frozen_sha256: .*\n/, "")
        .replace(/ {2}frozen_by: .*\n/, "")
        .replace(/ {2}frozen_version: .*\n/, ""),
    )
    expect(json(["freeze", "H-001", dir, "--by", "alice"])).toMatchObject({ changed: true, frozen_version: 1 })
    expect(rule(dir).frozen_version).toBe(1)
    expect(errorCodes(dir)).toEqual([])
  })

  it("refuses to re-freeze a changed rule when version was not bumped", () => {
    const dir = copyFixture("valid-minimal")
    edit(dir, { version: 1 })
    const before = read(dir)
    const result = exec(["freeze", "H-001", dir, "--by", "alice"])
    expect(result.exit).toBe(EXIT.FAILED)
    expect(result.err).toContain("version")
    expect(read(dir)).toBe(before)
    expect(errorCodes(dir)).toContain("E-RULE-FROZEN")
  })

  it("refuses to re-freeze when the version is bumped but there is no changes entry for it", () => {
    const dir = copyFixture("valid-minimal")
    edit(dir, { entry: false })
    const before = read(dir)
    const result = exec(["freeze", "H-001", dir, "--by", "alice"])
    expect(result.exit).toBe(EXIT.FAILED)
    expect(result.err).toContain("changes")
    expect(read(dir)).toBe(before)
  })

  it("refuses a version that is not higher than the last frozen version", () => {
    const dir = copyFixture("valid-minimal")
    // The rule was frozen at version 2; the content changes again but the version is lowered to 1.
    edit(dir, { version: 2 })
    expect(exec(["freeze", "H-001", dir, "--by", "alice"]).exit).toBe(EXIT.OK)
    write(dir, read(dir).replace("value: 5", "value: 6").replace("  version: 2\n", "  version: 1\n"))
    const before = read(dir)
    const result = exec(["freeze", "H-001", dir, "--by", "alice"])
    expect(result.exit).toBe(EXIT.FAILED)
    expect(result.err).toContain("not higher")
    expect(read(dir)).toBe(before)
  })

  it("re-freezes with a higher version and a matching changes entry, and writes the new date and version into the file", () => {
    const dir = copyFixture("valid-minimal")
    const old = rule(dir)
    edit(dir)
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 11, 25, 23, 30, 0)) // local time, so the test does not depend on the time zone
    const result = json(["freeze", "H-001", dir, "--by", "bob"])
    expect(result).toMatchObject({ changed: true, refrozen: true, frozen_version: 2, frozen_by: "bob" })
    const frozen = rule(dir)
    expect(frozen.frozen_version).toBe(2)
    expect(frozen.frozen_by).toBe("bob")
    expect(frozen.frozen_sha256).not.toBe(old.frozen_sha256)
    const at = String(frozen.frozen_at)
    expect(at).toMatch(/^2026-12-25T23:30:00(Z|[+-]\d{2}:\d{2})$/)
    expect(Date.parse(at)).toBe(new Date(2026, 11, 25, 23, 30, 0).getTime())
    expect(errorCodes(dir)).toEqual([])
  })

  it("does not print the timestamp in text output", () => {
    const dir = copyFixture("valid-minimal")
    edit(dir)
    const out = exec(["freeze", "H-001", dir, "--by", "alice"]).out
    expect(out).not.toMatch(/\d{4}-\d{2}-\d{2}T/)
  })

  it("lets W-RULE-LATE fire after a re-freeze when data was collected before it", () => {
    const dir = copyFixture("valid-minimal")
    expect(issuesOf(dir).map((i) => i.code)).not.toContain("W-RULE-LATE")
    edit(dir)
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 11, 25, 12, 0, 0))
    expect(exec(["freeze", "H-001", dir, "--by", "alice"]).exit).toBe(EXIT.OK)
    vi.useRealTimers()
    expect(issuesOf(dir).map((i) => i.code)).toContain("W-RULE-LATE")
  })

  it("refuses to change frozen_by when the content is unchanged, and leaves the file alone", () => {
    const dir = copyFixture("valid-minimal")
    const before = read(dir)
    const result = exec(["freeze", "H-001", dir, "--by", "bob"])
    expect(result.exit).toBe(EXIT.FAILED)
    expect(result.err).toContain("frozen_by")
    expect(read(dir)).toBe(before)
    expect(exec(["freeze", "H-001", dir, "--by", "alice"]).exit).toBe(EXIT.OK)
    expect(read(dir)).toBe(before)
  })

  it("fills a missing frozen_by on an unchanged rule", () => {
    const dir = copyFixture("valid-minimal")
    write(dir, read(dir).replace(/ {2}frozen_by: .*\n/, ""))
    expect(errorCodes(dir)).toContain("E-BY-MISSING")
    expect(exec(["freeze", "H-001", dir, "--by", "alice"]).exit).toBe(EXIT.OK)
    expect(rule(dir).frozen_by).toBe("alice")
    expect(errorCodes(dir)).toEqual([])
  })

  it("backfills frozen_version for a rule frozen before it was recorded, but only when the content is unchanged", () => {
    const dir = copyFixture("valid-minimal")
    write(dir, read(dir).replace(/ {2}frozen_version: .*\n/, ""))
    expect(json(["freeze", "H-001", dir, "--by", "alice"])).toMatchObject({ changed: true, refrozen: false, frozen_version: 1 })
    expect(rule(dir).frozen_version).toBe(1)

    const legacy = copyFixture("valid-minimal")
    write(legacy, read(legacy).replace(/ {2}frozen_version: .*\n/, ""))
    edit(legacy)
    const before = read(legacy)
    const result = exec(["freeze", "H-001", legacy, "--by", "alice"])
    expect(result.exit).toBe(EXIT.FAILED)
    expect(result.err).toContain("frozen_version")
    expect(read(legacy)).toBe(before)
  })

  it("reports E-RULE-FROZEN when frozen_version does not match the frozen version", () => {
    const dir = copyFixture("valid-minimal")
    expect(errorCodes(dir)).toEqual([])
    write(dir, read(dir).replace("frozen_version: 1", "frozen_version: 7"))
    expect(errorCodes(dir)).toContain("E-RULE-FROZEN")
  })
})
