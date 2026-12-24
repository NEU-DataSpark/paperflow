---
name: guide-study
description: Lead the person and the LLM through the whole paperflow research cycle, one step at a time - ask for a hypothesis when there is none, then guide sources, a survey of existing work that establishes what is new, a frozen decision rule, data, products, a verdict, the report and the presentation page, and then offer the next hypothesis. Reads the study to find the current stage and says what to do next and what the person must decide. Use when starting or resuming any paperflow session, when the user begins a study or has only an idea or question, says "what next", "continue", "where are we", "guide me" or "I have a new hypothesis", or after any other paperflow Skill finishes a step.
---

# Guide the study

You are the conductor. The other Skills say **how** to do one step; this one says **which step is next, who decides, and when to stop and ask**. Work as a pair with the person: you do the legwork, they own the research question, the decision rules and the acceptance of warnings. Talk to the person in their language; write into the study in the study's language (`STUDY.yaml` `language`).

## At the start of every session

1. No `STUDY.yaml` here? If the person has existing material (notes, references, data, a draft), use [migrate](../migrate/SKILL.md). Otherwise ask for the research question, a one-sentence purpose and who is in the team, then `paperflow init --member <id> --member-name "<name>"` and add the other members to `TEAM.yaml` (or name a shared team with `team:` in `STUDY.yaml`).
2. Otherwise read the study: `paperflow status --json` and `paperflow validate --json`. The `stages` field of `status` gives, for each active hypothesis, its stage (`innovation`, `questions`, `rule`, `data`, `products`, `verdict`, `report` or `done`), the Skill that handles it and why; `stages.next` is `hypothesis` when there is none and `next-hypothesis` when all are done. A CLI older than this field does not print it: then use `paperflow ls --json` and `paperflow get H-00N --json` (`lifecycle`, `decision_rule`, `verdict`, `expects`) and `paperflow ls --kind question --json` and apply the table below yourself. The stage is read from the records only; it is not a judgment of the research.
3. Tell the person, in a few lines, where the study stands: how many hypotheses and in which stage, errors, stale products, and what is missing. Then take the **next step** below. Do one step at a time; do not run ahead.

## The cycle

Find the earliest stage that is not finished (per hypothesis) and work on it.

| Stage | You are here when | What to do | Who decides |
| --- | --- | --- | --- |
| 1. Hypothesis | The study has no active hypothesis, or the person has a new idea | **Ask for it.** Do not invent a hypothesis for them. Help sharpen it: one claim, and what data would contradict it. Offer candidate wordings and let them choose or correct. Then [draft-hypothesis](../draft-hypothesis/SKILL.md) | The person states or approves the claim |
| 2. Sources | A hypothesis needs a basis, or `W-NO-COUNTER` shows | Ask for the key references (or help find them), then [register-source](../register-source/SKILL.md). Ask for at least one that could contradict the claim | The person says which sources to trust; say plainly which are unverified |
| 3. Innovation | No established innovation (stage `innovation`) | Search for the same or similar results, register the closest work, say what is new (`advance` or `new`) and show the comparison ([survey-innovation](../survey-innovation/SKILL.md)). If it has been done, say so before anything else | The person judges whether it has been done, and alone decides to force past it |
| 4. Questions | The hypothesis is not split into questions (stage `questions`) | **Propose a split and discuss it.** Which separate studies does the claim need, and what data does each need? Show it as a short table and change it until the person agrees; only then record it ([draft-questions](../draft-questions/SKILL.md)). Say which results will be combined for the verdict | The person decides what the questions are, how many, and how each is studied |
| 5. Rule | The hypothesis has no frozen `decision_rule`, or the rule does not list all of its questions | Propose tests, each belonging to a question, with `support_if` and `refute_if` on the interval bounds the analysis will produce, or on the estimate when there is no interval ([analyze-data](../analyze-data/SKILL.md)); check that the planned sample can decide the rule ([draft-hypothesis](../draft-hypothesis/SKILL.md)), read them back in plain words, and **ask for approval before** `paperflow freeze`. Explain that after freezing the data cannot change the rule silently | The person approves the rule and the member recorded as `frozen_by` |
| 6. Data | A question of a frozen hypothesis has no dataset, or a dataset with an empty manifest | Ask how the data will be obtained (existing files, a script, an experiment). Record the method and write the manifest ([design-product](../design-product/SKILL.md)). Collecting data is your work or theirs, not the CLI's | The person decides what data counts and which are excluded |
| 7. Products | The data exists but a product has no envelope, or is stale, partial or failed | Choose the analysis and charts for each question ([analyze-data](../analyze-data/SKILL.md)), design the table (columns the rule tests, with estimates and intervals), build it with the study's own tools, declare its `charts`, record and `paperflow seal` it with honest limits ([design-product](../design-product/SKILL.md)) | The person approves the limits and any partial result |
| 8. Verdict | Products are `ok` and `paperflow validate` has no errors, but there is `W-NO-VERDICT` | Compare the values with the frozen rule exactly as registered, and record the verdict ([judge-hypothesis](../judge-hypothesis/SKILL.md)). Show the person the tests and values behind it | The person confirms the verdict, names the actor, and decides on `mixed` or a rule change |
| 9. Report | A verdict is recorded but the answering section is missing or still empty (no opening, no blocks: a linked slot is not a report) | Write the section so every number is a cell reference, each estimate with its interval, and what the rule tested before what was observed outside it; check the claims with the bundled peer-review Skill before the person reads it ([write-section](../write-section/SKILL.md)) | The person reads the prose and approves its claims |
| 10. Presentation | The report validates | Run `paperflow validate`, then `paperflow readme --out-dir <dir>`. Tell the person where `README.md` is and list the remaining warnings as facts ([read-status](../read-status/SKILL.md)). Offer to read the study in a browser: give the command `paperflow viewer` (Docker or Podman, a throwaway container) and start it only if they ask, and point to its **Presentation** page (`/presentation/`), which introduces the whole study from the records: the findings with the recorded verdicts and the answers of the report, every object, and what still stands before it is presented ([read-status](../read-status/SKILL.md#viewer)) | The person decides which warnings to accept and whether to publish |
| 11. Next loop | Every hypothesis has a verdict and the report is shown | Ask: *"What did this result make you want to test next?"* Offer follow-ups that the verdicts suggest (an inconclusive or `mixed` one, a limit that was named, a control). A new idea starts again at stage 1 and may reuse sources and datasets; reuse a rule only if its definitions fit the new question, otherwise create a new one (see `design-product`) | The person chooses whether to start another loop or stop |

A finished study can feed a paper: it is a separate flow with its own root that reads the studies and never changes them, started from [write-paper](../write-paper/SKILL.md). It does not replace stage 10; ask the person whether they want a paper, and which hypotheses it is about, whatever their verdicts.

Use `paperflow status` after every stage: errors first, then stale products, then hypotheses without a verdict, then evidence quality, then orphans.

Every study has a team. Record each step with the member ID of whoever did it (see `paperflow team`); a step you do for a person is recorded under that person, never as a model or agent, and tell the person who is assigned the next stage and by when, as `paperflow status` shows it. When a hypothesis reaches a new stage, `validate` reports `E-UNASSIGNED` until someone takes it: ask the person who does it and by when, then run `paperflow assign`. Who does a stage is the person's decision: assign or change it only when they say so ([read-status](../read-status/SKILL.md#team-and-schedule)).

## When something earlier changes

A new hypothesis that reuses a rule, a dataset or a source can make earlier work stale. Run `paperflow impact <id or rule name>` first and tell the person what it reaches. A rule that must change gets a higher `version` and a `changes` entry; dependent products become stale, so rebuild, seal, judge again and update the report. Never bend a verdict to fit a changed rule (see [judge-hypothesis](../judge-hypothesis/SKILL.md)).

## How to talk to the person at each step

1. Say what was just done and what the state is, from the CLI output, not from memory.
2. Name the next step and why, in one or two sentences.
3. Ask **one** question that the person must answer, or confirm the one decision they own at that stage. If nothing needs their decision, proceed and report.
4. Never tell the person a hypothesis is true or false except through a recorded verdict, and never describe a result the products do not show.

## Stop and ask, always, before

- judging an innovation as not done, or forcing past a missing one (`waive`, `--without-innovation`);
- recording the split of a hypothesis into questions, or changing it;
- freezing a decision rule, or freezing it again after a change;
- recording a verdict, and always for `mixed`;
- accepting a warning instead of fixing it (`W-UNVERIFIED`, `W-RULE-LATE`, ...);
- retiring an object, or changing anything that `paperflow impact` says other objects rely on;
- publishing or committing the generated overview.

If the person is not there to answer, leave the study valid, say what is waiting for them, and stop.
