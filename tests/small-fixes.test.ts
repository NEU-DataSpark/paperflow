import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vite-plus/test"

import { EXIT } from "../src/exit-codes.ts"
import { writeAtomic } from "../src/fs.ts"
import { localDate, localTimestamp } from "../src/time.ts"
import { copyFixture, exec } from "./helpers.ts"

const read = (dir: string, file: string) => readFileSync(join(dir, file), "utf8")
const verify = (dir: string) => ({ ...exec(["verify", dir, "--json"]), json: undefined as unknown })
const checked = (dir: string) => (JSON.parse(exec(["verify", dir, "--json"]).out) as { checked: number }).checked

afterEach(() => vi.useRealTimers())

describe("verify counts only the hashes it checked", () => {
  it("counts every hash of a study that matches", () => {
    // valid-minimal: one manifest entry, the directory hash and one product output.
    expect(checked(copyFixture("valid-minimal"))).toBe(3)
  })

  it("does not count an output file that is missing", () => {
    const dir = copyFixture("valid-minimal")
    rmSync(join(dir, "products/P-001/data.csv"))
    const result = verify(dir)
    expect(result.exit).toBe(EXIT.FAILED)
    expect(JSON.parse(result.out)).toMatchObject({ ok: false, checked: 2 })
    expect(result.out).toContain("E-HASH-OUT")
  })

  it("does not count a file whose hash does not match", () => {
    const dir = copyFixture("valid-minimal")
    writeFileSync(join(dir, "products/P-001/data.csv"), "changed\n")
    writeFileSync(join(dir, "data/D-001/raw/t.csv"), "changed\n")
    expect(checked(dir)).toBe(1)
  })

  it("counts the text of a source only when it has a recorded hash to check", () => {
    const dir = copyFixture("one-actor-all-steps")
    expect(checked(dir)).toBe(4)
    writeFileSync(join(dir, "sources/S-001/text.txt"), "text\n")
    writeFileSync(join(dir, "sources/S-001/source.yaml"), `${read(dir, "sources/S-001/source.yaml").replace("sha256:", "text: text.txt, sha256:")}`)
    expect(checked(dir)).toBe(4)
  })

  it("counts a missing file in external storage as not checked, not as checked", () => {
    const dir = copyFixture("valid-minimal")
    writeFileSync(
      join(dir, "data/D-001/dataset.yaml"),
      read(dir, "data/D-001/dataset.yaml").replace("raw: {storage: git, readonly: true}", 'raw: {storage: external, uri: "hpc:/scratch/d1", readonly: true}'),
    )
    rmSync(join(dir, "data/D-001/raw"), { recursive: true })
    expect(JSON.parse(exec(["verify", dir, "--offline", "--json"]).out)).toMatchObject({ ok: true, checked: 2 })
  })
})

describe("dates use the local calendar date", () => {
  const at = (...local: [number, number, number, number, number]) => {
    vi.useFakeTimers({ toFake: ["Date"] })
    // Built from local components, so these tests give the same answer in every time zone.
    vi.setSystemTime(new Date(...local))
  }

  it("localDate is the date on the local calendar, also just before and after midnight", () => {
    expect(localDate(new Date(2026, 11, 20, 23, 59))).toBe("2026-12-20")
    expect(localDate(new Date(2026, 11, 21, 0, 1))).toBe("2026-12-21")
    expect(localDate(new Date(2026, 0, 5, 12, 0))).toBe("2026-01-05")
  })

  it("localTimestamp is RFC 3339 with the local offset and starts with the local date", () => {
    const now = new Date(2026, 11, 20, 23, 5, 9)
    const text = localTimestamp(now)
    expect(text).toMatch(/^2026-12-20T23:05:09[+-]\d{2}:\d{2}$/)
    expect(Date.parse(text)).toBe(now.getTime())
    expect(text.startsWith(localDate(now))).toBe(true)
  })

  it("`new source` and `new rule` write the local date", () => {
    for (const [hour, minute] of [
      [23, 30],
      [0, 30],
    ] as const) {
      const dir = copyFixture("valid-minimal")
      at(2026, 11, 20, hour, minute)
      exec(["new", "source", dir, "--type", "web", "--url", "https://example.org/x", "--title", "A page"])
      exec(["new", "rule", dir, "--name", "metrics"])
      vi.useRealTimers()
      expect(read(dir, "sources/S-002/source.yaml")).toContain("accessed: 2026-12-20")
      expect(read(dir, "rules/metrics.yaml")).toContain("2026-12-20")
    }
  })
})

describe("files are written atomically", () => {
  it("writeAtomic replaces the file and leaves no temporary file", () => {
    const dir = mkdtempSync(join(tmpdir(), "paperflow-atomic-"))
    writeFileSync(join(dir, "a.txt"), "old")
    writeAtomic(join(dir, "a.txt"), "new")
    writeAtomic(join(dir, "b.txt"), "created")
    expect(readFileSync(join(dir, "a.txt"), "utf8")).toBe("new")
    expect(readdirSync(dir).sort()).toEqual(["a.txt", "b.txt"])
  })

  it("a failed write leaves the target as it was and removes the temporary file", () => {
    const dir = mkdtempSync(join(tmpdir(), "paperflow-atomic-"))
    // A directory cannot be replaced by a file, so the rename fails after the temporary file was written.
    mkdirSync(join(dir, "target"))
    writeFileSync(join(dir, "target", "keep.txt"), "kept")
    expect(() => writeAtomic(join(dir, "target"), "content")).toThrow()
    expect(readdirSync(dir)).toEqual(["target"])
    expect(readFileSync(join(dir, "target", "keep.txt"), "utf8")).toBe("kept")
  })

  it("editing a file with link leaves no temporary file behind", () => {
    const dir = copyFixture("valid-minimal")
    expect(exec(["link", "H-001", "S-001", dir, "--role", "baseline"]).exit).toBe(EXIT.OK)
    expect(readdirSync(join(dir, "hypotheses"))).toEqual(["H-001.yaml"])
  })
})
