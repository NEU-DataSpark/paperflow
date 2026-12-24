---
name: paperflow
description: Build and keep a research study as checkable records with the paperflow command-line tool - sources (references), hypotheses, an innovation established by searching existing work, questions, a decision rule frozen before the data, datasets with hashed manifests, products (tables, statistics, charts) with declared lineage, an analysis chosen per question with its uncertainty and charts declared for the viewer (Chart.js), report sections whose numbers are references to product cells, and a recorded verdict per hypothesis. The tool validates structure, hashes and references and manages links; it never builds products and never judges. Starts from the guide-study sub-skill, which finds the current stage of the study and leads the person through the cycle (hypothesis, sources, questions, frozen rule, data, products, verdict, report, presentation, next hypothesis). Routes to sub-skills for registering a source, drafting a hypothesis, surveying existing work for its innovation, splitting it into questions, writing its decision rule, designing a product, choosing the analysis and charts of the data, writing a report section, judging a hypothesis, reading the study status, and migrating an existing project, and (after the study) writing a paper from one or more studies and revising it after review, or making a poster of them. Use when the user mentions paperflow, a study folder with STUDY.yaml, a hypothesis or decision rule to register or freeze, registering a reference or a quote check, a data manifest or hashes, a product or its lineage, tracing a number in a report to its data, a verdict, stale products, a poster or poster presentation of a study, a team, who is assigned a stage or a schedule or gantt chart, reading the study in Paperflow Viewer (`paperflow viewer`), "validate the study", "what next", or the start of any research work.
---

# paperflow

A study is a folder of small files: sources, hypotheses, innovations, questions, datasets, rules, products and a report. A hypothesis is split into questions that can be studied separately; each question has its own data; a product answers one or more questions. The `paperflow` command checks that the folder follows the agreed structure and that every reference, hash and quote holds. **It does not build products and does not judge conclusions.** You (the LLM) or a person do the research work; the tool is the constraint gate you run it against.

## The CLI

Run `paperflow <command> [study-dir]`. If it is not on `PATH`, run `node <paperflow repository>/dist/cli.mjs <command>` (build once with `pnpm build`). Every command takes `--json`. Exit codes: `0` ok, `1` validation errors, `2` usage error, `3` internal error. Skills never name a CLI version; if a command or option is missing, run `paperflow --help` and adapt.

| Task | Command |
| --- | --- |
| Check everything | `paperflow validate --json` |
| Create a study | `paperflow init <dir> --name <n> --title <t> --purpose <p>` |
| New object with a fresh ID | `paperflow new source\|hypothesis\|innovation\|question\|dataset\|rule\|product\|section ...` |
| Add or remove a reference | `paperflow link <from> <to> [--role ...]`, `paperflow unlink <from> <to>` |
| Freeze a decision rule (or freeze it again after a declared change); needs an established innovation | `paperflow freeze H-001 --by <member>` |
| Research without an established innovation, on the person's decision | `paperflow waive H-001 --by <member> --reason "<reason>"` |
| Write a dataset manifest (file hashes and `dir_sha256`) | `paperflow manifest D-001` |
| Fill in the hashes of a product envelope or a source copy | `paperflow seal P-001`, `paperflow seal S-001` |
| Retire an object | `paperflow retire <id> [--superseded-by <id>]` |
| Look things up | `paperflow ls`, `get <id>`, `refs <id>`, `used-by <id>`, `trace <id or P-001#key@column>`, `impact <id>` |
| Where does the study stand | `paperflow status` |
| Check recorded hashes | `paperflow verify [--offline]` |
| Who is in the team, who is assigned what | `paperflow team`, `paperflow schedule [--by <member>]` |
| Assign a stage of a hypothesis to a member (writes `PLAN.yaml`) | `paperflow assign H-001 rule --to <member> [--start <day>] [--due <day>] [--started <day>]` |
| Overview and graph | `paperflow readme --out-dir <dir>`, `paperflow graph --format svg\|mermaid\|gantt` |
| Work on a paper (a separate root, `PAPER.yaml`) | `paperflow paper init\|validate\|status\|new\|item\|snapshot\|export` (see [write-paper](write-paper/SKILL.md)) |
| Work on a poster (a separate root per poster, `POSTER.yaml`) | `paperflow poster init\|validate\|status\|snapshot\|export` (see [write-poster](write-poster/SKILL.md)) |
| Read the study in a browser (Docker or Podman, throwaway container deleted on exit, image kept) | `paperflow viewer [study-dir]`; manage the image with `paperflow viewer update\|remove\|status` (see [read-status](read-status/SKILL.md#viewer)) |

`new`, `link`, `unlink`, `retire`, `waive` and `freeze` edit only the field they own and keep comments and layout. `manifest` and `seal` only read files and fill in hash fields: they produce no content, and no other tool is needed for hashes. Prefer them to hand-editing references. Edit the other fields (titles, statements, rules, definitions) by hand.

## The loop you always run

1. Make a change (one object at a time).
2. Run `paperflow validate --json`.
3. Read each issue: `code`, `severity`, `id`, `file`, `message`. Fix **errors** until the exit code is `0`. Look up an unfamiliar code in [references/issues.md](references/issues.md).
4. Read the **warnings** too. A warning is not an error, but each one is either fixed or deliberately accepted and mentioned to the user. Do not silence a warning by deleting the thing it points at.

Never "fix" an issue by loosening the truth: do not invent a quote to pass `E-QUOTE`, do not mark a source `verified` to pass `W-UNVERIFIED`, do not edit a frozen rule without bumping its version and adding a `changes` entry for it, and do not write a number into a report to avoid a cell reference.

## Start here

At the start of every session, and whenever a step is finished, follow [guide-study](guide-study/SKILL.md). It reads the study, finds the earliest unfinished stage and says what to do next and what the person must decide. With no hypothesis yet it asks the person for one; with a hypothesis it moves on to data, then products, a verdict, the report and the presentation page, and then asks what to test next. The person owns the question, the decision rules and the acceptance of warnings: you do the legwork and stop to ask at those points.

## The order of work

1. **Sources** first: [register-source](register-source/SKILL.md).
2. **Hypotheses** next: [draft-hypothesis](draft-hypothesis/SKILL.md).
3. **Innovation**: before the research starts, search for existing work and record what is new, judged by a person: [survey-innovation](survey-innovation/SKILL.md). Without it `freeze` refuses.
4. **Questions**: split each hypothesis into questions **with the person**, then write the decision rule, which is **frozen before the data exists**: [draft-questions](draft-questions/SKILL.md), then [draft-hypothesis](draft-hypothesis/SKILL.md).
5. **Data and products**: collect or derive data and write its manifest, then design and record products: [design-product](design-product/SKILL.md). Choose what number answers each question, its interval and its charts with [analyze-data](analyze-data/SKILL.md): plan it while writing the decision rule, compute it after the data exists.
6. **Verdicts**: [judge-hypothesis](judge-hypothesis/SKILL.md).
7. **Report text** from the recorded verdicts: [write-section](write-section/SKILL.md).
8. **A paper** from one or more finished studies, as its own root that never changes them: [write-paper](write-paper/SKILL.md), then a battle test by AI reviewers before it goes out ([battle-test-paper](battle-test-paper/SKILL.md)), then [revise-paper](revise-paper/SKILL.md) after review. The layout is in [references/paper-layout.md](references/paper-layout.md).
9. **A poster** that shows a chosen part of the studies, with or without a paper: [write-poster](write-poster/SKILL.md), layout in [references/poster-layout.md](references/poster-layout.md).
10. **Anytime**: [read-status](read-status/SKILL.md) to see what needs attention; [migrate](migrate/SKILL.md) to bring an existing project into this structure. A new hypothesis starts the order again.

Public Skills for statistics, figures, citations and paper writing ship with paperflow in `skills/third-party/`; [references/third-party.md](references/third-party.md) says which one serves which step and what paperflow's rules override.

The folder layout and the fields of every object are in [references/study-layout.md](references/study-layout.md). Hashes are written by `paperflow manifest` and `paperflow seal`; do not compute or type them by hand.

## Hard rules

- The tool never records or changes a verdict; it only warns when a recorded one disagrees with its decision rule (`W-VERDICT-RULE`). A verdict is a record written by whoever judged (`judged_by: <member ID>`). See [judge-hypothesis](judge-hypothesis/SKILL.md).
- Every study has a team (`TEAM.yaml`, or the file named by `team:` in `STUDY.yaml`; `E-NO-TEAM` without one). Always record the actor and the day: `drafted_by`, `verified.by`, `decision_rule.frozen_by`, `verdict.judged_by`, `collected_by`, `built_by`, `written_by` take the member ID from `paperflow team` of the person who did the step, never a free name and never a model or agent (`E-ACTOR`). An agent that does the work for a person, you included, is recorded as that person: ask whose name to use when you do not know. Who is assigned what lives in `PLAN.yaml`, never in the research records; the current stage of every hypothesis must be assigned (`E-UNASSIGNED`).
- IDs are never reused. Retire an object instead of deleting it.
- Everything written into a study is in the study's language (`STUDY.yaml` `language`); the tool's own output is English.
- Do not put secrets, accounts or personal data into a study. A team file holds only member IDs, names, roles and periods: no e-mail addresses or accounts.
