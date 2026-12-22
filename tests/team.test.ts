import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vite-plus/test"

import { sharedTeamMount } from "../src/commands/viewer.ts"
import { EXIT } from "../src/exit-codes.ts"
import { nextDay } from "../src/gantt.ts"
import { copyFixture, exec, FIXTURES_DIR, issuesOf } from "./helpers.ts"

const TEAM = `schema_version: "1.0"
name: lab
members:
  - {id: alice, name: Alice Example, role: driver, from: 2026-09-01}
  - {id: bob, name: Bob Example, role: reviewer, from: 2026-09-01, to: 2026-12-10}
`

const read = (dir: string, file: string) => readFileSync(join(dir, file), "utf8")
const write = (dir: string, file: string, text: string) => writeFileSync(join(dir, file), text)
const change = (dir: string, file: string, from: string, to: string) => {
  const text = read(dir, file)
  expect(text).toContain(from)
  write(dir, file, text.replace(from, to))
}
const codes = (dir: string, wanted: string[]) => issuesOf(dir).filter((i) => wanted.includes(i.code))

/** A copy of valid-minimal with this team in the study root and no plan yet. */
function withTeam(): string {
  const dir = copyFixture("valid-minimal")
  write(dir, "TEAM.yaml", TEAM)
  rmSync(join(dir, "PLAN.yaml"))
  return dir
}

/** A copy of valid-minimal without a team file, which every study needs. */
function withoutTeam(): string {
  const dir = copyFixture("valid-minimal")
  rmSync(join(dir, "TEAM.yaml"))
  return dir
}

/** A study next to a team folder it shares with other studies, the way a group keeps one team for every study. */
function besideSharedTeam(): string {
  const root = mkdtempSync(join(tmpdir(), "paperflow-team-"))
  mkdirSync(join(root, "team"))
  write(join(root, "team"), "TEAM.yaml", TEAM)
  cpSync(join(FIXTURES_DIR, "valid-minimal"), join(root, "study"), { recursive: true })
  return join(root, "study")
}

describe("the team file", () => {
  it("is required: a study without one is E-NO-TEAM", () => {
    const dir = withoutTeam()
    expect(codes(dir, ["E-NO-TEAM", "E-ACTOR", "E-TEAM"])).toMatchObject([{ code: "E-NO-TEAM", id: "", file: "TEAM.yaml" }])
  })

  it("accepts actors who are members", () => {
    expect(issuesOf(withTeam()).filter((i) => i.severity === "error")).toEqual([])
  })

  it("has no reserved actors: llm is not a member, so it is E-ACTOR like any other name", () => {
    const dir = withTeam()
    change(dir, "hypotheses/H-001.yaml", "judged_by: alice", "judged_by: llm")
    change(dir, "sources/S-001/source.yaml", "by: alice", "by: llm-draft")
    expect(
      codes(dir, ["E-ACTOR"])
        .map((i) => i.id)
        .sort(),
    ).toEqual(["H-001", "S-001"])
  })

  it("reports an actor who is not a member as E-ACTOR, naming the field", () => {
    const dir = withTeam()
    change(dir, "hypotheses/H-001.yaml", "judged_by: alice", "judged_by: carol")
    const found = codes(dir, ["E-ACTOR"])
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ id: "H-001", file: "hypotheses/H-001.yaml" })
    expect(found[0]!.message).toContain("verdict.judged_by")
  })

  it("checks the new actor fields of datasets, products and sections", () => {
    const dir = withTeam()
    change(dir, "data/D-001/dataset.yaml", "collected_at:", "collected_by: carol\ncollected_at:")
    change(dir, "products/P-001/product.json", '"built_at"', '"built_by": "dave",\n  "built_at"')
    expect(
      codes(dir, ["E-ACTOR"])
        .map((i) => i.id)
        .sort(),
    ).toEqual(["D-001", "P-001"])
  })

  it("warns when an act is dated outside the member's time in the team", () => {
    const dir = withTeam()
    change(dir, "hypotheses/H-001.yaml", "judged_by: alice", "judged_by: bob")
    const found = codes(dir, ["W-ACTOR-PERIOD"])
    expect(found).toHaveLength(1)
    expect(found[0]!.message).toContain("2026-12-20")
    expect(found[0]!.message).toContain("2026-09-01 to 2026-12-10")
  })

  it("rejects duplicate members and a member who leaves before joining", () => {
    const dir = withTeam()
    write(dir, "TEAM.yaml", `${TEAM}  - {id: alice, name: Again, from: 2026-09-01}\n  - {id: erin, name: Erin, from: 2026-10-01, to: 2026-09-01}\n`)
    expect(
      codes(dir, ["E-TEAM"])
        .map((i) => i.id)
        .sort(),
    ).toEqual(["alice", "erin"])
  })

  it("needs a start date for every member", () => {
    const dir = withTeam()
    write(dir, "TEAM.yaml", `schema_version: "1.0"\nmembers:\n  - {id: alice, name: Alice}\n`)
    expect(codes(dir, ["E-SCHEMA"]).some((i) => i.file === "TEAM.yaml" && i.message.includes("from"))).toBe(true)
  })

  it("can be shared: STUDY.yaml names a team file outside the study", () => {
    const dir = besideSharedTeam()
    change(dir, "STUDY.yaml", "language: en", "language: en\nteam: ../team/TEAM.yaml")
    change(dir, "hypotheses/H-001.yaml", "judged_by: alice", "judged_by: carol")
    const found = codes(dir, ["E-ACTOR"])
    expect(found).toHaveLength(1)
    expect(found[0]!.message).toContain("team/TEAM.yaml")
    expect(JSON.parse(exec(["team", dir, "--json"]).out).team.members.map((m: { id: string }) => m.id)).toEqual(["alice", "bob"])
  })

  it("reports a named team file that does not exist as E-TEAM, not E-NO-TEAM", () => {
    const dir = copyFixture("valid-minimal")
    change(dir, "STUDY.yaml", "language: en", "language: en\nteam: ../nowhere/TEAM.yaml")
    expect(codes(dir, ["E-TEAM", "E-NO-TEAM"])).toMatchObject([{ code: "E-TEAM", id: "", file: "STUDY.yaml" }])
  })
})

describe("PLAN.yaml and paperflow assign", () => {
  it("writes an assignment, keeps it sorted, and updates only the options given", () => {
    const dir = withTeam()
    expect(exec(["assign", "H-001", "verdict", dir, "--to", "alice", "--start", "2026-12-14", "--due", "2026-12-18"]).exit).toBe(EXIT.OK)
    expect(exec(["assign", "H-001", "rule", dir, "--to", "alice", "--due", "2026-12-10"]).exit).toBe(EXIT.OK)
    expect(exec(["assign", "H-001", "verdict", dir, "--started", "2026-12-15"]).exit).toBe(EXIT.OK)
    expect(read(dir, "PLAN.yaml")).toBe(
      [
        'schema_version: "1.0"',
        "assignments:",
        "  - {hypothesis: H-001, stage: rule, assignee: alice, due: 2026-12-10}",
        "  - {hypothesis: H-001, stage: verdict, assignee: alice, start: 2026-12-14, due: 2026-12-18, started: 2026-12-15}",
        "",
      ].join("\n"),
    )
    expect(issuesOf(dir).filter((i) => i.severity === "error")).toEqual([])
  })

  it("refuses an unknown stage, a bad date, a non-member and a new assignment without --to", () => {
    const dir = withTeam()
    expect(exec(["assign", "H-001", "done", dir, "--to", "alice"]).exit).toBe(EXIT.USAGE)
    expect(exec(["assign", "H-001", "rule", dir, "--to", "alice", "--due", "next week"]).exit).toBe(EXIT.USAGE)
    expect(exec(["assign", "H-001", "rule", dir, "--to", "carol"]).exit).toBe(EXIT.USAGE)
    expect(exec(["assign", "H-001", "rule", dir, "--due", "2026-12-10"]).exit).toBe(EXIT.USAGE)
    expect(exec(["assign", "H-009", "rule", dir, "--to", "alice"]).exit).toBe(EXIT.USAGE)
    expect(exec(["assign", "H-001", "rule", dir, "--to", "alice", "--start", "2026-12-10", "--due", "2026-12-01"]).exit).toBe(EXIT.USAGE)
  })

  it("reports duplicates, unknown hypotheses, reversed periods and unknown assignees", () => {
    const dir = withTeam()
    write(
      dir,
      "PLAN.yaml",
      [
        'schema_version: "1.0"',
        "assignments:",
        "  - {hypothesis: H-001, stage: rule, assignee: alice}",
        "  - {hypothesis: H-001, stage: rule, assignee: alice}",
        "  - {hypothesis: H-002, stage: data, assignee: alice}",
        "  - {hypothesis: H-001, stage: data, assignee: alice, start: 2026-12-10, due: 2026-12-01}",
        "  - {hypothesis: H-001, stage: report, assignee: carol}",
        "  - {hypothesis: H-001, stage: verdict, assignee: bob, due: 2026-12-20}",
        "",
      ].join("\n"),
    )
    const found = issuesOf(dir).filter((i) => i.file === "PLAN.yaml")
    expect(found.map((i) => i.code).sort()).toEqual(["E-ACTOR", "E-PLAN", "E-PLAN", "E-PLAN", "W-ACTOR-PERIOD"])
  })

  it("rejects a stage that cannot be assigned", () => {
    const dir = withTeam()
    write(dir, "PLAN.yaml", 'schema_version: "1.0"\nassignments:\n  - {hypothesis: H-001, stage: done, assignee: alice}\n')
    expect(codes(dir, ["E-SCHEMA"]).some((i) => i.file === "PLAN.yaml")).toBe(true)
  })

  it("refuses to assign work in a study without a team", () => {
    const dir = withoutTeam()
    const result = exec(["assign", "H-001", "rule", dir, "--to", "alice"])
    expect(result.exit).toBe(EXIT.USAGE)
    expect(result.err).toContain("no team")
  })

  it("does not show a team file that cannot be read as no team", () => {
    const dir = withTeam()
    change(dir, "TEAM.yaml", "from: 2026-09-01}", "from: not-a-date}")
    expect(exec(["assign", "H-001", "rule", dir, "--to", "carol"]).exit).toBe(EXIT.USAGE)
    write(dir, "PLAN.yaml", 'schema_version: "1.0"\nassignments:\n  - {hypothesis: H-001, stage: rule, assignee: alice}\n')
    expect(codes(dir, ["E-SCHEMA", "E-NO-TEAM"]).map((i) => [i.code, i.file])).toEqual([["E-SCHEMA", "TEAM.yaml"]])
    const team = exec(["team", dir, "--json"])
    expect(team.exit).toBe(EXIT.FAILED)
    expect(JSON.parse(team.out)).toMatchObject({ team: null, teamError: expect.stringContaining("TEAM.yaml cannot be read") })
    const schedule = exec(["schedule", dir, "--json"])
    expect(schedule.exit).toBe(EXIT.OK)
    expect(JSON.parse(schedule.out)).toMatchObject({ team: null, teamError: expect.stringContaining("TEAM.yaml") })
  })
})

describe("the current stage must have an assignee", () => {
  /** The fixture with its verdict removed, so H-001 is at the verdict stage. */
  function atVerdict(dir: string): string {
    write(dir, "hypotheses/H-001.yaml", read(dir, "hypotheses/H-001.yaml").replace(/\nverdict:[\s\S]*$/, "\n"))
    return dir
  }

  it("reports E-UNASSIGNED for an unassigned current stage when the study has a team", () => {
    const dir = atVerdict(withTeam())
    expect(codes(dir, ["E-UNASSIGNED"]).map((i) => [i.id, i.file, i.message])).toEqual([
      ["H-001", "PLAN.yaml", "the current stage of H-001 (verdict) is assigned to nobody; run paperflow assign H-001 verdict --to <member>"],
    ])
    expect(exec(["assign", "H-001", "verdict", dir, "--to", "alice"]).exit).toBe(EXIT.OK)
    expect(codes(dir, ["E-UNASSIGNED"])).toEqual([])
  })

  it("does not count an assignment of another stage", () => {
    const dir = atVerdict(withTeam())
    exec(["assign", "H-001", "report", dir, "--to", "alice"])
    expect(codes(dir, ["E-UNASSIGNED"])).toHaveLength(1)
  })

  it("needs no assignee for a finished hypothesis; a study without a team is E-NO-TEAM instead", () => {
    expect(codes(withTeam(), ["E-UNASSIGNED"])).toEqual([])
    expect(codes(atVerdict(withoutTeam()), ["E-UNASSIGNED", "E-NO-TEAM"]).map((i) => i.code)).toEqual(["E-NO-TEAM"])
  })
})

describe("paperflow schedule, status and graph --format gantt", () => {
  function planned(): string {
    const dir = withTeam()
    // Take the study back to the verdict stage, so one stage is current and one is waiting.
    const h = read(dir, "hypotheses/H-001.yaml").replace(/\nverdict:[\s\S]*$/, "\n")
    write(dir, "hypotheses/H-001.yaml", h)
    exec(["assign", "H-001", "rule", dir, "--to", "alice", "--start", "2026-12-14", "--due", "2026-12-18", "--started", "2026-12-15"])
    exec(["assign", "H-001", "verdict", dir, "--to", "alice", "--due", "2027-01-08"])
    exec(["assign", "H-001", "report", dir, "--to", "bob", "--start", "2027-01-11", "--due", "2027-01-15"])
    return dir
  }

  it("lists every stage with its plan, its state and who finished it when", () => {
    const dir = planned()
    const result = JSON.parse(exec(["schedule", dir, "--json"]).out) as { team: { file: string }; rows: Record<string, unknown>[] }
    expect(result.team.file).toBe("TEAM.yaml")
    const byStage = Object.fromEntries(result.rows.map((r) => [r.stage, r]))
    expect(byStage.rule).toEqual({
      hypothesis: "H-001",
      title: expect.any(String),
      stage: "rule",
      state: "finished",
      assignee: "alice",
      start: "2026-12-14",
      due: "2026-12-18",
      started: "2026-12-15",
      finishedBy: ["alice"],
      finishedAt: "2026-12-20",
    })
    expect(byStage.verdict).toMatchObject({ state: "current", assignee: "alice", due: "2027-01-08", finishedBy: [] })
    expect(byStage.report).toMatchObject({ state: "waiting", assignee: "bob" })
    expect(byStage.products).toMatchObject({ state: "finished", finishedAt: "2026-12-20" })
  })

  it("filters by member", () => {
    const dir = planned()
    const rows = (JSON.parse(exec(["schedule", dir, "--json", "--by", "bob"]).out) as { rows: { stage: string }[] }).rows
    expect(rows.map((r) => r.stage)).toEqual(["report"])
  })

  it("shows the assignee of the current stage in status", () => {
    const dir = planned()
    expect(exec(["status", dir]).out).toContain("H-001  verdict -> judge-hypothesis  [alice, due 2027-01-08]")
    const stages = JSON.parse(exec(["status", dir, "--json"]).out).stages.hypotheses
    expect(stages[0]).toMatchObject({ stage: "verdict", assignee: "alice", due: "2027-01-08" })
  })

  it("draws the plan and the recorded work as a gantt chart that is the same on every run", () => {
    const dir = planned()
    const first = exec(["graph", dir, "--format", "gantt"])
    expect(first.exit).toBe(EXIT.OK)
    expect(first.out).toBe(exec(["graph", dir, "--format", "gantt"]).out)
    expect(first.out).toContain("todayMarker off")
    expect(first.out).toContain("rule planned · alice :h001_rule_plan, 2026-12-14, 2026-12-19")
    expect(first.out).toContain("rule done · alice :done, h001_rule_done, 2026-12-15, 2026-12-21")
    expect(first.out).toContain("verdict due · alice :milestone, h001_verdict_due, 2027-01-08, 0d")
    expect(first.out).toContain("report planned · bob :h001_report_plan, 2027-01-11, 2027-01-16")
    expect(first.out).not.toContain("verdict done")

    const file = join(dir, "schedule.mmd")
    exec(["graph", dir, "--format", "gantt", "--out", file])
    expect(exec(["graph", dir, "--format", "gantt", "--check", "--out", file]).exit).toBe(EXIT.OK)
  })

  it("counts an inclusive last day across month and year ends", () => {
    expect(nextDay("2026-12-31")).toBe("2027-01-01")
    expect(nextDay("2028-02-28")).toBe("2028-02-29")
  })
})

describe("paperflow viewer and a shared team", () => {
  it("mounts a team file outside the study where the CLI in the container looks for it", () => {
    const root = mkdtempSync(join(tmpdir(), "paperflow-team-"))
    mkdirSync(join(root, "team"))
    mkdirSync(join(root, "study"))
    write(join(root, "team"), "TEAM.yaml", TEAM)
    write(join(root, "study"), "STUDY.yaml", 'name: s\nschema_version: "1.0"\nteam: ../team/TEAM.yaml\n')
    expect(sharedTeamMount(join(root, "study"))).toEqual({ host: join(root, "team", "TEAM.yaml"), container: "/team/TEAM.yaml" })
  })

  it("mounts nothing for a team file inside the study", () => {
    const dir = withTeam()
    change(dir, "STUDY.yaml", "language: en", "language: en\nteam: TEAM.yaml")
    expect(sharedTeamMount(dir)).toBeUndefined()
  })
})
