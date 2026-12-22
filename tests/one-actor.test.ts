import { describe, expect, it } from "vite-plus/test"

import { copyFixture, issuesOf } from "./helpers.ts"

describe("one member may do every step", () => {
  it("reports nothing when the same member verified the source, froze the rule and judged the verdict", () => {
    const issues = issuesOf(copyFixture("one-actor-all-steps"))
    expect(issues.filter((i) => i.severity === "error")).toEqual([])
    expect(issues.filter((i) => i.severity === "warning").map((i) => i.code)).toEqual([])
  })
})
