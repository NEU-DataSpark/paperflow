import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"

import { EXIT } from "../src/exit-codes.ts"
import { DEFAULT_VIEWER_IMAGE, UPDATE_INTERVAL_MS, type SpawnResult, type ViewerEnv } from "../src/commands/viewer.ts"
import { run, type Io } from "../src/main.ts"

const HOUR = 60 * 60 * 1000

interface Fake {
  env: ViewerEnv
  /** Every program call as one string: "docker pull image". */
  calls: string[]
  /** Images that exist, as "runtime image". */
  images: Set<string>
  clock: { now: number }
  state: string
  /** Runtimes that work (`info` succeeds). */
  working: Set<string>
  /** Make `pull` fail. */
  pullFails: boolean
  /** Exit status of `run`. */
  runStatus: number
}

function fake(working: string[] = ["docker", "podman"]): Fake {
  const dir = mkdtempSync(join(tmpdir(), "paperflow-viewer-"))
  const f: Fake = {
    calls: [],
    images: new Set(),
    clock: { now: Date.parse("2026-01-10T12:00:00Z") },
    state: join(dir, "state", "viewer.json"),
    working: new Set(working),
    pullFails: false,
    runStatus: 0,
    env: undefined as unknown as ViewerEnv,
  }
  f.env = {
    env: {},
    now: () => new Date(f.clock.now),
    stateFile: f.state,
    spawn: (command, args): SpawnResult => {
      f.calls.push(`${command} ${args.join(" ")}`)
      const ok: SpawnResult = { status: 0, stdout: "", stderr: "" }
      const fail = (status: number, stderr = ""): SpawnResult => ({ status, stdout: "", stderr })
      if (!f.working.has(command)) return { status: null, stdout: "", stderr: "", error: `spawn ${command} ENOENT` }
      const [verb, sub, ref] = args
      if (verb === "info") return ok
      if (verb === "image" && sub === "inspect") return f.images.has(`${command} ${ref}`) ? ok : fail(1)
      if (verb === "image" && sub === "rm") return f.images.delete(`${command} ${ref}`) ? ok : fail(1)
      if (verb === "pull") {
        if (f.pullFails) return fail(1, "network is down")
        f.images.add(`${command} ${sub}`)
        return ok
      }
      if (verb === "run") return fail(f.runStatus)
      return fail(125)
    },
  }
  return f
}

function viewer(f: Fake, argv: string[]): { code: number; out: string; err: string } {
  const out: string[] = []
  const err: string[] = []
  const io: Io = { out: (t) => out.push(t), err: (t) => err.push(t) }
  const code = run(["viewer", ...argv], io, f.env)
  return { code, out: out.join(""), err: err.join("") }
}

const study = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "paperflow-study-"))
  writeFileSync(join(dir, "STUDY.yaml"), "name: x\n")
  return dir
}

const runCall = (f: Fake): string => f.calls.find((c) => /^\w+ run /.test(c)) ?? ""
const pulls = (f: Fake): string[] => f.calls.filter((c) => / pull /.test(c))
const recorded = (f: Fake) => JSON.parse(readFileSync(f.state, "utf8")) as { pulls: Record<string, string> }

describe("viewer", () => {
  it("pulls a missing image, then runs a throwaway container that mounts the study read-only", () => {
    const f = fake()
    const dir = study()
    const r = viewer(f, [dir])
    expect(r.code).toBe(EXIT.OK)
    expect(pulls(f)).toEqual([`docker pull ${DEFAULT_VIEWER_IMAGE}`])
    const call = runCall(f)
    expect(call).toContain("run --rm --init --name paperflow-viewer-8080")
    expect(call).toContain("-p 127.0.0.1:8080:8080")
    expect(call).toContain(`-v ${dir}:/study:ro`)
    expect(call.endsWith(DEFAULT_VIEWER_IMAGE)).toBe(true)
    expect(r.out).toContain("http://localhost:8080")
    // The image is kept: nothing removes it.
    expect(f.calls.some((c) => /\b(rm|rmi)\b/.test(c) && !c.includes(" run "))).toBe(false)
    expect(recorded(f).pulls[`docker ${DEFAULT_VIEWER_IMAGE}`]).toBe("2026-01-10T12:00:00.000Z")
  })

  it("uses the local image without pulling when the last pull is less than a day old", () => {
    const f = fake()
    const dir = study()
    viewer(f, [dir])
    f.calls.length = 0
    f.clock.now += UPDATE_INTERVAL_MS - HOUR
    expect(viewer(f, [dir]).code).toBe(EXIT.OK)
    expect(pulls(f)).toEqual([])
    expect(runCall(f)).not.toBe("")
  })

  it("updates the image when the last pull is more than a day old, and records the new time", () => {
    const f = fake()
    const dir = study()
    viewer(f, [dir])
    f.calls.length = 0
    f.clock.now += UPDATE_INTERVAL_MS + HOUR
    expect(viewer(f, [dir]).code).toBe(EXIT.OK)
    expect(pulls(f)).toHaveLength(1)
    expect(recorded(f).pulls[`docker ${DEFAULT_VIEWER_IMAGE}`]).toBe(new Date(f.clock.now).toISOString())
  })

  it("--no-update skips the refresh of an existing image", () => {
    const f = fake()
    const dir = study()
    viewer(f, [dir])
    f.calls.length = 0
    f.clock.now += 3 * UPDATE_INTERVAL_MS
    expect(viewer(f, [dir, "--no-update"]).code).toBe(EXIT.OK)
    expect(pulls(f)).toEqual([])
  })

  it("treats a pulled image with no recorded time as stale", () => {
    const f = fake()
    f.images.add(`docker ${DEFAULT_VIEWER_IMAGE}`)
    viewer(f, [study()])
    expect(pulls(f)).toHaveLength(1)
  })

  it("keeps going with the local image when the refresh fails", () => {
    const f = fake()
    const dir = study()
    viewer(f, [dir])
    f.calls.length = 0
    f.clock.now += 2 * UPDATE_INTERVAL_MS
    f.pullFails = true
    const r = viewer(f, [dir])
    expect(r.code).toBe(EXIT.OK)
    expect(r.err).toContain("could not update")
    expect(runCall(f)).not.toBe("")
    // A failed refresh does not move the recorded time.
    expect(recorded(f).pulls[`docker ${DEFAULT_VIEWER_IMAGE}`]).toBe("2026-01-10T12:00:00.000Z")
  })

  it("fails when the image is missing and cannot be pulled", () => {
    const f = fake()
    f.pullFails = true
    const r = viewer(f, [study()])
    expect(r.code).toBe(EXIT.INTERNAL)
    expect(r.err).toContain("cannot pull")
    expect(r.err).toContain("network is down")
    expect(runCall(f)).toBe("")
  })

  it("picks Podman when Docker does not work, and keeps pull times per runtime", () => {
    const f = fake(["podman"])
    const r = viewer(f, [study()])
    expect(r.code).toBe(EXIT.OK)
    expect(f.calls[0]).toBe("docker info")
    expect(runCall(f).startsWith("podman run")).toBe(true)
    expect(Object.keys(recorded(f).pulls)).toEqual([`podman ${DEFAULT_VIEWER_IMAGE}`])
  })

  it("honours --runtime and PAPERFLOW_CONTAINER_RUNTIME, and rejects an unknown runtime", () => {
    const f = fake()
    viewer(f, [study(), "--runtime", "podman"])
    expect(runCall(f).startsWith("podman run")).toBe(true)

    const g = fake()
    g.env.env.PAPERFLOW_CONTAINER_RUNTIME = "podman"
    viewer(g, [study()])
    expect(runCall(g).startsWith("podman run")).toBe(true)

    const h = fake()
    const r = viewer(h, [study(), "--runtime", "nerdctl"])
    expect(r.code).toBe(EXIT.USAGE)
    expect(h.calls).toEqual([])
  })

  it("fails with a clear message when neither runtime is available", () => {
    const f = fake([])
    const r = viewer(f, [study()])
    expect(r.code).toBe(EXIT.INTERNAL)
    expect(r.err).toContain("no container runtime is available")
  })

  it("takes the image from --image or PAPERFLOW_VIEWER_IMAGE", () => {
    const f = fake()
    viewer(f, [study(), "--image", "local/viewer:dev"])
    expect(runCall(f).endsWith("local/viewer:dev")).toBe(true)
    const g = fake()
    g.env.env.PAPERFLOW_VIEWER_IMAGE = "example.test/v:1"
    viewer(g, [study()])
    expect(runCall(g).endsWith("example.test/v:1")).toBe(true)
  })

  it("validates the port and the study folder before touching a container", () => {
    const f = fake()
    expect(viewer(f, [study(), "--port", "70000"]).code).toBe(EXIT.USAGE)
    expect(viewer(f, [study(), "--port", "abc"]).code).toBe(EXIT.USAGE)
    expect(viewer(f, [join(tmpdir(), "paperflow-no-such-folder")]).code).toBe(EXIT.USAGE)
    expect(f.calls).toEqual([])
    expect(runCall(f)).toBe("")
    expect(existsSync(f.state)).toBe(false)
  })

  it("passes the chosen port", () => {
    const f = fake()
    viewer(f, [study(), "--port", "9090"])
    expect(runCall(f)).toContain("-p 127.0.0.1:9090:8080")
  })

  it("treats a stop by Ctrl+C as a normal end and any other failure as an error", () => {
    const f = fake()
    const dir = study()
    f.runStatus = 130
    expect(viewer(f, [dir]).code).toBe(EXIT.OK)
    f.runStatus = 143
    expect(viewer(f, [dir]).code).toBe(EXIT.OK)
    f.runStatus = 125
    const r = viewer(f, [dir])
    expect(r.code).toBe(EXIT.INTERNAL)
    expect(r.err).toContain("exited with 125")
  })

  it("prints one JSON record with --json", () => {
    const f = fake()
    const r = viewer(f, [study(), "--json"])
    const data = JSON.parse(r.out) as { runtime: string; url: string; pulled: boolean }
    expect(data).toMatchObject({ runtime: "docker", url: "http://localhost:8080", pulled: true })
  })

  it("warns when the folder has no STUDY.yaml but still starts", () => {
    const f = fake()
    const dir = mkdtempSync(join(tmpdir(), "paperflow-empty-"))
    const r = viewer(f, [dir])
    expect(r.code).toBe(EXIT.OK)
    expect(r.err).toContain("no STUDY.yaml")
  })
})

describe("viewer update, remove and status", () => {
  it("update pulls and records the time even when the image is fresh", () => {
    const f = fake()
    const dir = study()
    viewer(f, [dir])
    f.calls.length = 0
    f.clock.now += HOUR
    const r = viewer(f, ["update"])
    expect(r.code).toBe(EXIT.OK)
    expect(pulls(f)).toHaveLength(1)
    expect(recorded(f).pulls[`docker ${DEFAULT_VIEWER_IMAGE}`]).toBe(new Date(f.clock.now).toISOString())
  })

  it("update fails when the pull fails", () => {
    const f = fake()
    f.pullFails = true
    expect(viewer(f, ["update"]).code).toBe(EXIT.INTERNAL)
  })

  it("remove deletes the image and forgets the pull time, and a second remove is harmless", () => {
    const f = fake()
    viewer(f, [study()])
    const r = viewer(f, ["remove", "--json"])
    expect(r.code).toBe(EXIT.OK)
    expect(JSON.parse(r.out)).toMatchObject({ removed: true })
    expect(f.images.size).toBe(0)
    expect(recorded(f).pulls).toEqual({})
    const again = viewer(f, ["remove"])
    expect(again.code).toBe(EXIT.OK)
    expect(again.out).toContain("nothing to remove")
  })

  it("remove only touches the chosen runtime", () => {
    const f = fake()
    viewer(f, [study(), "--runtime", "docker"])
    viewer(f, [study(), "--runtime", "podman"])
    viewer(f, ["remove", "--runtime", "podman"])
    expect([...f.images]).toEqual([`docker ${DEFAULT_VIEWER_IMAGE}`])
    expect(Object.keys(recorded(f).pulls)).toEqual([`docker ${DEFAULT_VIEWER_IMAGE}`])
  })

  it("status reports whether the image is pulled, when, and whether the next start updates it", () => {
    const f = fake()
    expect(JSON.parse(viewer(f, ["status", "--json"]).out)).toMatchObject({ present: false, pulledAt: null, updateDue: true })
    viewer(f, [study()])
    expect(JSON.parse(viewer(f, ["status", "--json"]).out)).toMatchObject({ present: true, pulledAt: "2026-01-10T12:00:00.000Z", updateDue: false })
    f.clock.now += 2 * UPDATE_INTERVAL_MS
    expect(JSON.parse(viewer(f, ["status", "--json"]).out)).toMatchObject({ updateDue: true })
    expect(viewer(f, ["status"]).out).toContain("next start: pulls the image")
  })

  it("options after a subcommand belong to the subcommand", () => {
    const f = fake()
    const r = viewer(f, ["status", "--runtime", "podman", "--json"])
    expect(JSON.parse(r.out)).toMatchObject({ runtime: "podman" })
  })

  it("survives a damaged state file", () => {
    const f = fake()
    const dir = study()
    viewer(f, [dir])
    writeFileSync(f.state, "not json")
    f.calls.length = 0
    expect(viewer(f, [dir]).code).toBe(EXIT.OK)
    expect(pulls(f)).toHaveLength(1)
  })
})
