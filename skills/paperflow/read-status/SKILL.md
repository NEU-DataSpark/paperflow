---
name: read-status
description: Read where a paperflow study stands and what needs attention - recorded verdicts, stale products, unverified or link-only sources, hypotheses without a verdict, orphaned objects - and answer questions about relationships (what a number comes from, what a change affects). Use when the user asks for the state of a study, what to do next, what is stale or unverified, where a number in a report comes from, what a change to a rule, dataset or source would affect, wants an overview or graph, or wants to read or browse the study in Paperflow Viewer (`paperflow viewer`: a throwaway Docker or Podman container) or to update or remove the viewer image.
---

# Read the status of a study

Everything here only reads. Use it at the start of a session on an existing study and before reporting to the user.

## Status

`paperflow status [--json]` prints the recorded verdicts, the stage of each hypothesis (`innovation`, `questions`, `rule`, `data`, `products`, `verdict`, `report`, `done`, with the Skill that handles it), the stale products and the warnings that need attention (stale, orphaned, unused, unverified, link-only, no verdict, partial evidence, late rule). It computes no verdict. Summarise it for the user in this order: errors first (`paperflow validate`), then stale products, then hypotheses without a verdict, then evidence quality (unverified, link-only, partial), then orphans. Offer the next action for each, using the skill that handles it. When the study has a plan (`PLAN.yaml`), each stage line also shows its assignee and due day.

## Team and schedule

With a team (`TEAM.yaml`, or a shared file named by `team:` in `STUDY.yaml`), `paperflow team` lists the members and their periods. `paperflow schedule [--by <member>] [--json]` lists every stage of every hypothesis: the assignee and planned `start`, `due` and `started` days from `PLAN.yaml`, the state (`finished`, `current`, `waiting`), and who finished it on which day, read from the records. `paperflow graph --format gantt --out <file>` writes the same as a Mermaid gantt chart. The CLI never says a stage is overdue, because that depends on today: compare `due` with today's date yourself when the person asks, or show them Paperflow Viewer, which marks overdue and late stages. To assign or reschedule a stage, the person says who and when, then run `paperflow assign H-00N <stage> --to <member> [--start <day>] [--due <day>]`; record `--started <day>` when the work starts.

## Relationships

| Question | Command |
| --- | --- |
| What objects exist? | `paperflow ls [--kind <kind>]` |
| What is in one object? | `paperflow get <id>` |
| What does it refer to? | `paperflow refs <id>` |
| What refers to it? | `paperflow used-by <id>` |
| Where does a number in the report come from? | `paperflow trace P-001#<key>@<column>` (prints the cell value and the chain to products, data, rules, hypotheses and sources) |
| What does a change to this affect? | `paperflow impact <id or rule name>` |

Run `impact` before changing a rule, a dataset or a source: it lists the datasets, products, hypotheses and report sections that rely on it.

## Overview

`paperflow readme --out-dir <dir>` writes `README.md` (counts, tables of every object kind, the recorded verdicts) and `graph.mmd` (the full relationship graph). `paperflow graph --format svg --out <file>` draws the overview image. Both are opt-in: a study does not need to keep them, because a viewer such as Paperflow Viewer draws the lineage from the records. Add `--check` (with `--out` for `graph`) to compare with an existing file without writing; a difference is exit code `1`. The output is deterministic.

## Viewer

`paperflow viewer [study-dir]` shows the study in Paperflow Viewer, a documentation site that follows the study while it runs. It needs Docker or Podman and never writes to the study.

- **What it does.** Pulls the image `ghcr.io/paperflow-org/paperflow-viewer:edge` when it is missing, starts a throwaway container with the study mounted read-only, prints `http://localhost:8080` (this machine only; `--port <n>` changes it) and stays in the foreground. When it stops, the container is deleted and the pulled image is kept.
- **Updates.** The time of the last pull is recorded outside the study. When it is more than a day old, the next start tries to pull again; if that fails (offline) it warns and uses the local image. `--no-update` skips the refresh.
- **Runtime and image.** `--runtime docker|podman` (or `PAPERFLOW_CONTAINER_RUNTIME`; otherwise the first one that works), `--image <ref>` (or `PAPERFLOW_VIEWER_IMAGE`). Docker and Podman keep separate images and separate pull records.
- **Manage the image.** `paperflow viewer status` shows whether the image is pulled, when it was last pulled and whether the next start refreshes it; `paperflow viewer update` pulls now; `paperflow viewer remove` deletes the image and its pull record (it asks nothing, so say what will go before running it). Each takes `--runtime`, `--image` and `--json`.
- **Presentation page.** `/presentation/` introduces the whole study on one page, built from the records alone: the purpose and counts, the findings (each hypothesis with its recorded verdict, and each answer of the report with its numbers read from the product cells), every hypothesis, question, dataset, product, rule, source and report section, and what still stands before it is presented (validation, hashes, stale products, verdicts, report). It covers what `paperflow readme` writes, so a study that is read in the viewer does not need `README.md`; it judges nothing, and accepting warnings and publishing stay the person's decisions.
- **Report page.** `/report/` holds every report section on one page, in the order of `report.yaml`; section `R-n` starts at `/report/#r-n` (the lower-case ID). To point the person at one section, give that address. The tables and the map link each section there, and hovering such a link shows that section's title, verdicts and opening.
- **Exit codes.** `0` after a normal stop, `2` for a wrong port, folder or runtime name, `3` when no runtime works, the image cannot be pulled or the container program fails.

The viewer holds the terminal until it is stopped, and a pull downloads an image. So give the person the command to run in their own terminal, and start it yourself only when they ask. If you start it in the background, the container is named `paperflow-viewer-<port>`; stop it with `docker stop paperflow-viewer-<port>` (or `podman stop ...`), which also deletes it. A study folder named `update`, `remove` or `status` is written `./update`.

## Hashes

`paperflow verify` checks every recorded hash. With `--offline`, files kept in external storage that are missing on this machine are reported as not checked, not as errors; say so rather than claiming they were verified.

## Report to the user

State facts from the output: number of errors and warnings, which verdicts are recorded and which are missing, which products are stale and why. Do not add a conclusion about the research question that no verdict records.
