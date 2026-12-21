import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { describe, expect, it } from "vite-plus/test"

import { EXIT } from "../src/exit-codes.ts"
import { DEMO_DIR, copyFixture, exec, issuesOf, skipDemo } from "./helpers.ts"

const read = (dir: string, file: string) => readFileSync(join(dir, file), "utf8")
const write = (dir: string, file: string, text: string) => {
  mkdirSync(dirname(join(dir, file)), { recursive: true })
  writeFileSync(join(dir, file), text)
}
const json = (argv: string[]) => JSON.parse(exec([...argv, "--json"]).out)
const errors = (dir: string) => issuesOf(dir).filter((i) => i.severity === "error")

describe("manifest", () => {
  it("rewrites the manifest byte for byte, with dir_sha256 as validate expects", () => {
    const dir = copyFixture("valid-minimal")
    const original = read(dir, "data/D-001/manifest.json")
    rmSync(join(dir, "data/D-001/manifest.json"))
    const result = exec(["manifest", "D-001", dir])
    expect(result.exit).toBe(EXIT.OK)
    expect(read(dir, "data/D-001/manifest.json")).toBe(original)
    expect(result.out).toContain("data/D-001/manifest.json")
    expect(errors(dir)).toEqual([])
  })

  it("lists files under raw/ and derived/ (nested too) and nothing else, sorted by path", () => {
    const dir = copyFixture("valid-minimal")
    write(dir, "data/D-001/derived/b/z.csv", "z\n")
    write(dir, "data/D-001/derived/a.csv", "a\n")
    write(dir, "data/D-001/notes.txt", "not data\n")
    const result = json(["manifest", "D-001", dir])
    expect(result).toMatchObject({ id: "D-001", file: "data/D-001/manifest.json", changed: true })
    const manifest = JSON.parse(read(dir, "data/D-001/manifest.json"))
    expect(manifest.files.map((f: { path: string }) => f.path)).toEqual(["derived/a.csv", "derived/b/z.csv", "raw/t.csv"])
    expect(manifest.files[0]).toMatchObject({ bytes: 2 })
    expect(result.dir_sha256).toBe(manifest.dir_sha256)
    expect(errors(dir).filter((e) => e.code === "E-HASH-DATA")).toEqual([])
  })

  it("is idempotent", () => {
    const dir = copyFixture("valid-minimal")
    write(dir, "data/D-001/raw/more.csv", "m\n")
    expect(json(["manifest", "D-001", dir]).changed).toBe(true)
    const first = read(dir, "data/D-001/manifest.json")
    expect(json(["manifest", "D-001", dir]).changed).toBe(false)
    expect(read(dir, "data/D-001/manifest.json")).toBe(first)
  })

  it("leaves no temporary file behind", () => {
    const dir = copyFixture("valid-minimal")
    write(dir, "data/D-001/raw/more.csv", "m\n")
    exec(["manifest", "D-001", dir])
    expect(readdirSync(join(dir, "data/D-001")).sort()).toEqual(["dataset.yaml", "manifest.json", "method.md", "raw"])
  })

  it("rejects an unknown dataset", () => {
    expect(exec(["manifest", "D-999", copyFixture("valid-minimal")]).exit).toBe(EXIT.USAGE)
  })

  it("refuses to drop files that are in external storage and not on this machine", () => {
    const dir = copyFixture("valid-minimal")
    write(dir, "data/D-001/dataset.yaml", read(dir, "data/D-001/dataset.yaml").replace("raw: {storage: git, readonly: true}", 'raw: {storage: external, uri: "hpc:/scratch/d1", readonly: true}'))
    rmSync(join(dir, "data/D-001/raw"), { recursive: true })
    const before = read(dir, "data/D-001/manifest.json")
    expect(exec(["manifest", "D-001", dir]).exit).toBe(EXIT.FAILED)
    expect(read(dir, "data/D-001/manifest.json")).toBe(before)
  })
})

describe.skipIf(skipDemo)("manifest on the demo", () => {
  it("reproduces the manifests of the demo byte for byte", () => {
    const root = mkdtempSync(join(tmpdir(), "paperflow-seal-demo-"))
    cpSync(DEMO_DIR, root, { recursive: true, filter: (src) => !src.includes(".git") && !src.includes(".paperflow") })
    for (const id of ["D-001", "D-002", "D-003", "D-004", "D-005"]) {
      const original = read(root, `data/${id}/manifest.json`)
      rmSync(join(root, `data/${id}/manifest.json`))
      expect(exec(["manifest", id, root]).exit).toBe(EXIT.OK)
      expect(read(root, `data/${id}/manifest.json`), id).toBe(original)
    }
  })

  it("seals the product envelope of the demo to what it already has", () => {
    const root = mkdtempSync(join(tmpdir(), "paperflow-seal-demo-"))
    cpSync(DEMO_DIR, root, { recursive: true, filter: (src) => !src.includes(".git") && !src.includes(".paperflow") })
    for (const id of ["P-001", "P-002"]) {
      const original = read(root, `products/${id}/product.json`)
      expect(json(["seal", id, root]).changed, id).toBe(false)
      expect(read(root, `products/${id}/product.json`)).toBe(original)
    }
  })
})

describe("seal", () => {
  /** The envelope of valid-minimal with every hash blanked. */
  function blank() {
    const dir = copyFixture("valid-minimal")
    const original = read(dir, "products/P-001/product.json")
    const envelope = JSON.parse(original)
    for (const entry of [...envelope.inputs, ...envelope.rules, ...envelope.outputs]) entry.sha256 = ""
    write(dir, "products/P-001/product.json", `${JSON.stringify(envelope, null, 2)}\n`)
    return { dir, original }
  }

  it("fills outputs, inputs and rules hashes and nothing else", () => {
    const { dir, original } = blank()
    expect(errors(dir).map((e) => e.code)).toContain("E-HASH-OUT")
    const result = json(["seal", "P-001", dir])
    expect(result).toMatchObject({ id: "P-001", file: "products/P-001/product.json", changed: true })
    expect(read(dir, "products/P-001/product.json")).toBe(original)
    expect(errors(dir)).toEqual([])
    expect(issuesOf(dir).map((i) => i.code)).not.toContain("W-STALE")
  })

  it("reports what it sealed, in a deterministic order", () => {
    const { dir } = blank()
    const result = json(["seal", "P-001", dir])
    expect(Object.keys(result)).toEqual(["id", "file", "changed", "inputs", "rules", "outputs"])
    expect(result.inputs).toEqual([{ ref: "D-001", sha256: "d4e3598fa82e34513221a1294fd08d75fe5547531cdb11a70548d1694bb2254e" }])
    expect(result.outputs).toEqual([{ path: "data.csv", sha256: "01a90a081d6971b86840c3fcaa8df879ab940529e676216b603a9d5ea5db45c7" }])
    expect(result.rules).toHaveLength(1)
  })

  it("is idempotent and does not rewrite an envelope that is already sealed", () => {
    const { dir } = blank()
    exec(["seal", "P-001", dir])
    const first = read(dir, "products/P-001/product.json")
    expect(json(["seal", "P-001", dir]).changed).toBe(false)
    expect(read(dir, "products/P-001/product.json")).toBe(first)
  })

  it("adds a missing sha256 key to an entry but invents no other field", () => {
    const dir = copyFixture("valid-minimal")
    const envelope = JSON.parse(read(dir, "products/P-001/product.json"))
    delete envelope.outputs[0].sha256
    write(dir, "products/P-001/product.json", `${JSON.stringify(envelope, null, 2)}\n`)
    exec(["seal", "P-001", dir])
    const sealed = JSON.parse(read(dir, "products/P-001/product.json"))
    expect(Object.keys(sealed.outputs[0]).sort()).toEqual(["path", "role", "sha256"])
    expect(Object.keys(sealed).sort()).toEqual(Object.keys(envelope).sort())
  })

  it("picks up a changed output file", () => {
    const { dir } = blank()
    write(dir, "products/P-001/data.csv", "k,v\na,2\n")
    exec(["seal", "P-001", dir])
    expect(errors(dir).map((e) => e.code)).not.toContain("E-HASH-OUT")
  })

  it("fails without writing when an output file is missing", () => {
    const { dir } = blank()
    rmSync(join(dir, "products/P-001/data.csv"))
    const before = read(dir, "products/P-001/product.json")
    const result = exec(["seal", "P-001", dir])
    expect(result.exit).toBe(EXIT.FAILED)
    expect(result.err).toContain("data.csv")
    expect(read(dir, "products/P-001/product.json")).toBe(before)
  })

  it("fails without writing when the envelope records another rule version than the rule has", () => {
    const { dir } = blank()
    write(dir, "rules/r.yaml", read(dir, "rules/r.yaml").replace("version: 1", "version: 2"))
    const before = read(dir, "products/P-001/product.json")
    const result = exec(["seal", "P-001", dir])
    expect(result.exit).toBe(EXIT.FAILED)
    expect(result.err).toContain("version")
    expect(read(dir, "products/P-001/product.json")).toBe(before)
  })

  it("fails for a dataset or a rule that does not exist", () => {
    const { dir } = blank()
    write(dir, "products/P-001/product.json", read(dir, "products/P-001/product.json").replace('"D-001"', '"D-009"'))
    expect(exec(["seal", "P-001", dir]).exit).toBe(EXIT.FAILED)
  })

  it("rejects an unknown product, and a product that has no envelope yet", () => {
    const dir = copyFixture("valid-minimal")
    expect(exec(["seal", "P-009", dir]).exit).toBe(EXIT.USAGE)
    exec(["new", "product", dir])
    const result = exec(["seal", "P-002", dir])
    expect(result.exit).toBe(EXIT.FAILED)
    expect(result.err).toContain("envelope")
  })

  it("does not accept an output path that leaves the product folder", () => {
    const { dir } = blank()
    write(dir, "products/P-001/product.json", read(dir, "products/P-001/product.json").replace('"data.csv"', '"../../STUDY.yaml"'))
    expect(exec(["seal", "P-001", dir]).exit).toBe(EXIT.FAILED)
  })
})

describe("seal on a source", () => {
  it("fills copy.sha256 and copy.text_sha256 from the stored files and nothing else", () => {
    const dir = mkdtempSync(join(tmpdir(), "paperflow-seal-source-"))
    expect(exec(["init", dir]).exit).toBe(EXIT.OK)
    exec(["new", "source", dir, "--type", "document", "--title", "Notes"])
    write(dir, "sources/S-001/original.txt", "text\n")
    write(dir, "sources/S-001/text.txt", "text\n")
    write(dir, "sources/S-001/source.yaml", `${read(dir, "sources/S-001/source.yaml")}copy: {file: original.txt, text: text.txt}\n`)
    expect(errors(dir).map((e) => e.code)).not.toContain("E-HASH-SRC")
    const result = json(["seal", "S-001", dir])
    expect(result).toMatchObject({ id: "S-001", file: "sources/S-001/source.yaml", changed: true })
    const text = read(dir, "sources/S-001/source.yaml")
    expect(text).toMatch(/copy: \{file: original.txt, sha256: "?[0-9a-f]{64}"?, text: text.txt, text_sha256: "?[0-9a-f]{64}"?\}/)
    expect(errors(dir).filter((e) => e.code === "E-HASH-SRC")).toEqual([])
    expect(json(["seal", "S-001", dir]).changed).toBe(false)
  })
})
