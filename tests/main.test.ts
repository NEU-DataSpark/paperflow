import { describe, expect, it } from "vite-plus/test"

import pkg from "../package.json" with { type: "json" }
import { EXIT } from "../src/exit-codes.ts"
import { run, type Io } from "../src/main.ts"

function capture() {
  const out: string[] = []
  const err: string[] = []
  const io: Io = { out: (t) => out.push(t), err: (t) => err.push(t) }
  return { io, out, err }
}

describe("run", () => {
  it("prints help when called without arguments", () => {
    const c = capture()
    expect(run([], c.io)).toBe(EXIT.OK)
    expect(c.out.join("")).toContain("Usage: paperflow")
  })

  it("prints the version", () => {
    const c = capture()
    expect(run(["--version"], c.io)).toBe(EXIT.OK)
    expect(c.out.join("")).toBe(`${pkg.version}\n`)
  })

  it("rejects an unknown command with the usage exit code", () => {
    const c = capture()
    expect(run(["frobnicate"], c.io)).toBe(EXIT.USAGE)
    expect(c.err.join("")).toContain("unknown command")
  })

  it("reports a planned command as not implemented", () => {
    const c = capture()
    expect(run(["validate"], c.io)).toBe(EXIT.INTERNAL)
    expect(c.err.join("")).toContain("not implemented")
  })
})
