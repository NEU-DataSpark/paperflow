import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { describe, expect, it } from "vite-plus/test"
import { parse } from "yaml"

const REPO = resolve(import.meta.dirname, "..")
const ROOT = join(REPO, "skills/third-party")

interface Skill {
  name: string
  path: string
  license: string
  licenseSource?: string
}
interface Source {
  id: string
  repo: string
  commit: string
  license: string
  skills: Skill[]
}

const lock = parse(readFileSync(join(ROOT, "UPSTREAM.yaml"), "utf8")) as { sources: Source[]; files: Record<string, string> }
const skills = lock.sources.flatMap((s) => s.skills.map((k) => ({ ...k, source: s })))

describe("third-party skills", () => {
  it("are byte-for-byte the upstream copies recorded in UPSTREAM.yaml", () => {
    const out = execFileSync(process.execPath, [join(REPO, "scripts/sync-third-party-skills.mjs"), "--check", "--json"], { encoding: "utf8" })
    const result = JSON.parse(out) as { ok: boolean; problems: string[] }
    expect(result.problems).toEqual([])
    expect(result.ok).toBe(true)
  })

  it("pin every source to a full commit and name each skill after its folder", () => {
    expect(skills.length).toBeGreaterThan(0)
    for (const source of lock.sources) expect(source.commit, source.id).toMatch(/^[0-9a-f]{40}$/)
    for (const skill of skills) {
      const name = /^name: (.*)$/m.exec(readFileSync(join(ROOT, skill.name, "SKILL.md"), "utf8"))?.[1]?.trim()
      expect(name, skill.name).toBe(skill.name)
    }
  })

  it("carry a permissive license whose text ships with them", () => {
    const ids = new Set(lock.sources.map((s) => s.id))
    for (const skill of skills) {
      expect(["MIT", "Apache-2.0", "BSD-3-Clause", "LicenseRef-Matplotlib"], skill.name).toContain(skill.license)
      if (skill.licenseSource) expect(ids.has(skill.licenseSource), skill.name).toBe(true)
    }
  })

  it("are named in NOTICE and listed in the reference page of the paperflow Skill", () => {
    const notice = readFileSync(join(REPO, "NOTICE"), "utf8")
    const page = readFileSync(join(REPO, "skills/paperflow/references/third-party.md"), "utf8")
    for (const source of lock.sources) expect(notice, source.id).toContain(source.repo.replace(/\.git$/, ""))
    for (const skill of skills) {
      expect(notice, skill.name).toContain(`skills/third-party/${skill.name}`)
      expect(page, skill.name).toContain(`../../third-party/${skill.name}/SKILL.md`)
    }
  })

  it("ship in the npm package", () => {
    const pkg = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as { files: string[] }
    expect(pkg.files).toContain("skills")
    expect(pkg.files).toContain("NOTICE")
  })
})
