# UC-4: Coordinate a team

**Role:** Coordinator. The person who shares the work of one or more studies among several people: who takes which stage of which hypothesis, and when. Often the Driver (UC-2) of the study; in a group it may be the one who leads the group.

**Goal:** Know who is in the team and for which period, assign each stage of each hypothesis to a person with a planned period, and see from the records who finished each stage and when, so the work can be read as a schedule and drawn as a gantt chart.

## Why this is separate from the research records

A study already records who did what: `drafted_by`, `verified.by`, `decision_rule.frozen_by`, `verdict.judged_by`. Before this use case those were free text (often a model name such as `llm`), and nothing said who was in the team, who was supposed to do the next step or by when. Four decisions shape the design:

- **Every actor is a team member.** Most research work is now done with agents, so naming the model says nothing about who is accountable. Every study has a team, and every actor field and assignee is a member ID; work done with an agent is recorded under the member who did it.
- **People are base data, shared across studies.** A group works on several studies with the same people. The team is a file of its own, `TEAM.yaml`, that a study either keeps in its root or names with a relative path (`team: ../team/TEAM.yaml` in `STUDY.yaml`). Several studies name the same file.
- **The plan is not a research record.** Who is assigned a stage and when it is planned changes often and says nothing about the evidence. It lives in `PLAN.yaml`, not in the hypothesis. A paper hashes the hypothesis file to see whether it changed since the paper last looked (`W-PAPER-STALE`); reassigning work must not look like a change of the research.
- **Finished is read from the records, not typed twice.** Who finished a stage and when is already in the records of that stage (`frozen_by` and `frozen_at`, `judged_by` and `judged_at`, ...). The schedule reads them; the plan only adds what the records cannot know: the assignee, the planned start and due day, and the day the work started.

## The records

### The team (`TEAM.yaml`)

```yaml
schema_version: "1.0"
name: neu-dataspark                # optional
members:
  - {id: alice, name: Alice Zhang, role: driver, from: 2026-09-01}
  - {id: bob, name: Bob Li, role: reviewer, from: 2026-09-01, to: 2027-06-30}
```

- `id` is the handle written in every actor field and in the plan: lower case letters, digits and hyphens, starting with a letter.
- Every member has a period: `from` (first day, required) and `to` (last day; absent while the member is still in the team).
- There are no reserved actors: `llm` or any other model name is not a member and is rejected (`E-ACTOR`).
- Only names, roles and periods belong here: no e-mail addresses, accounts or other personal data.
- `ai_reviewers` (optional) declares the AI reviewers a paper may call for a battle test (UC-3): each has an ID of its own, an agent program, optionally a model and a thinking effort, a persona and/or a brief. They are not members: an AI reviewer is never an actor, and its ID may not repeat a member's (`E-TEAM`).

Every study has a team: without `TEAM.yaml` in its root or `team:` in `STUDY.yaml`, `validate` reports `E-NO-TEAM`, and `new`, `freeze` and `assign` refuse to record an actor. `paperflow init --member alice --member-name "Alice Zhang"` writes `TEAM.yaml` with the first member.

### The plan (`PLAN.yaml`)

```yaml
schema_version: "1.0"
assignments:
  - {hypothesis: H-001, stage: rule, assignee: alice, start: 2027-01-04, due: 2027-01-08, started: 2027-01-05}
  - {hypothesis: H-001, stage: verdict, assignee: bob, start: 2027-02-01, due: 2027-02-05}
```

- One assignment per stage of a hypothesis. The stages are those of `paperflow status`: `questions`, `rule`, `data`, `products`, `verdict`, `report`.
- `start` and `due` are the planned first and last day; `started` is the day the work actually started. All three are optional.
- `paperflow assign` writes this file; it may also be edited by hand.
- **Every stage that is being worked on has an assignee.** The current stage of each active hypothesis (the one `paperflow status` shows) must be assigned, or `validate` reports `E-UNASSIGNED`. Finished stages and stages still to come may be assigned ahead or left open.

### The finisher of each stage

The schedule reads who finished a stage, and the latest day of that work, from these records. The fields marked new were added for this use case, so that every stage has both an actor and a day:

| Stage | Who | When |
| --- | --- | --- |
| `questions` | `drafted_by` of its active questions | `drafted_at` (new) |
| `rule` | `decision_rule.frozen_by` | `decision_rule.frozen_at` |
| `data` | `collected_by` (new) of the datasets its questions need | `collected_at` |
| `products` | `built_by` (new) in the envelopes of the expected products | `built_at` |
| `verdict` | `verdict.judged_by` | `verdict.judged_at` |
| `report` | `written_by` (new) of the sections that answer it | `written_at` (new) |

Sources keep `verified.by` and `verified.date`. Every actor field, old and new, is checked against the team.

## Main flow

1. **Set up the team once.** Write `TEAM.yaml` in a place every study can reach, for example a `team` repository checked out next to the studies, and add `team: ../team/TEAM.yaml` to each `STUDY.yaml`. A single study may keep `TEAM.yaml` in its root instead. `paperflow team` lists the members and their periods.
2. **Assign the work.** Whenever a hypothesis reaches a new stage, someone takes it: `paperflow assign H-001 rule --to alice --start 2027-01-04 --due 2027-01-08`. Until then `validate` reports `E-UNASSIGNED`. Running it again for the same stage updates only the options given, for example `--started 2027-01-05` when the work starts. A member who is not in the team is refused.
3. **Do the work as before.** The Skills record the actor and the day of each step with the member's ID (`paperflow freeze H-001 --by alice`, `judged_by: bob`, `collected_by`, `built_by`, `written_by`).
4. **Read the schedule.** `paperflow status` shows the assignee and due day of the current stage of each hypothesis. `paperflow schedule` lists every stage of every hypothesis: assignee, planned period, started, state (`finished`, `current`, `waiting`), and who finished it on which day. `paperflow schedule --by alice` keeps the stages assigned to or finished by one member.
5. **Draw it.** `paperflow graph --format gantt --out schedule.mmd` writes a Mermaid gantt chart: a bar for each planned period and a bar (from `started`) or a milestone for the recorded work. Paperflow Viewer shows the team, the schedule and a timeline, and marks what is overdue or late.

## What the CLI checks

| Code | When |
| --- | --- |
| `E-NO-TEAM` | The study has no team: no `TEAM.yaml` in its root and no `team:` in `STUDY.yaml` |
| `E-TEAM` | The team file named in `STUDY.yaml` does not exist; a member is declared twice; a member leaves before joining |
| `E-ACTOR` | An actor field or an assignee is not a member, for example `llm` or a free name |
| `E-UNASSIGNED` | The current stage of an active hypothesis is assigned to nobody |
| `E-PLAN` | An assignment names a hypothesis that does not exist, the same stage of a hypothesis is assigned twice, or `due` is before `start` |
| `W-ACTOR-PERIOD` | A recorded act, or a planned or started day, falls outside the member's period in the team |

## Overdue is for the reader

Whether a stage is overdue depends on today's date. Paperflow's output must be the same on every run (it is committed and compared in CI), so **the CLI never says that something is overdue or late**: `schedule`, `status` and the gantt chart only carry the recorded and planned days, and the gantt chart has no today marker. Paperflow Viewer compares them with today when it shows the page: a stage that is not finished and whose `due` day has passed is overdue; a finished stage whose last recorded day is after `due` was late.

## Expectation checks

- [ ] A study without a team fails `validate` with `E-NO-TEAM`, and `new`, `freeze` and `assign` refuse to record an actor in it.
- [ ] Two studies that name the same team file are checked against the same members, and `paperflow viewer` can read that file from inside its container.
- [ ] The current stage of every active hypothesis has an assignee (`E-UNASSIGNED` otherwise).
- [ ] Every member has a recorded period, and every recorded actor is a member (`E-ACTOR` otherwise, `llm` included).
- [ ] Assigning or reassigning work never changes a hypothesis, question, dataset, product or section file.
- [ ] For every stage of every active hypothesis, `paperflow schedule --json` gives the assignee and planned period (when assigned) and who finished it and on which day (when the records say so).
- [ ] `paperflow graph --format gantt` gives the same text on every run and can be kept in the study and checked with `--check`.
- [ ] No CLI output depends on today's date; overdue and late appear only in the Viewer.

## Gaps against these expectations today

1. **Actual start is optional.** A stage only has a bar for the actual work when `started` is recorded in the plan; otherwise the gantt chart shows a milestone on the day it finished.
2. **Papers have no plan yet.** `PAPER.yaml` actors (`decided_by`, `responded_by`) are not checked against a team and paper sections cannot be assigned.
3. **Older records have no day.** Questions drafted before `drafted_at` existed, and sections written before `written_at`, have no day, so the schedule cannot say when those stages finished.
