# UC-2: Drive a study

**Role:** Driver. The person who moves the research forward: sets the question, decides what counts as an answer, and signs off the records. The Driver usually works with an agent that does the legwork by following the Skills in `skills/paperflow/`. The agent drafts, collects and writes; the Driver decides and is accountable. The records never name the agent: every step is recorded under the team member who did it, with or without an agent.

**Goal:** Take a study from a question to recorded, checkable verdicts, and keep it honest when sources, data or rules change.

## Preconditions

- Node and the `paperflow` CLI are available (`pnpm build` writes `dist/cli.mjs`).
- The study has a team (`TEAM.yaml`, see [UC-4](uc-4-team.md)) and the Driver is a member of it.
- The Paperflow Skills are installed for the agent, starting from `skills/paperflow/SKILL.md`.
- The Driver has a research question, or an existing project to bring in (the `migrate` Skill).
- The study folder is its own git repository, so every change is a commit the Reader can inspect.

## Roles within the Driver's work

| Who | Does | Does not |
| --- | --- | --- |
| Driver | Chooses the question, approves hypotheses and decision rules, decides what to do about warnings, names the verdict's actor | Compute hashes or edit references by hand |
| Agent (via the Skills) | Registers sources, drafts hypotheses and rules, designs and records products, writes report sections, judges when asked, always recording the member it works for | Loosen the truth to pass a check, or record itself as the actor |
| CLI | Validates, allocates IDs, edits links, freezes rules, writes manifests and seals, generates overviews | Build products, judge, or decide |

## Main flow

The `guide-study` Skill leads this flow: at the start of a session it reads the study, finds the earliest unfinished stage, and says what to do next and which decision belongs to the Driver. Without a hypothesis it asks the Driver for one; when every hypothesis has a verdict and the report is shown it asks what to test next, and the cycle starts again. Each step ends with `paperflow validate --json`. The loop is always: change one object, validate, read every issue, fix errors, then read or accept the warnings.

1. **Start the study.** `paperflow init <dir> --name <n> --title <t> --purpose <one sentence>`. The Driver writes the purpose. For an existing project, use the `migrate` Skill instead: copy, never move; record what happened, not what should have; never backdate.
2. **Register sources.** For each reference, `paperflow new source --type paper|web|...`, then fill in the metadata and, where the license allows, a stored copy with its extracted text. `paperflow seal S-001` fills the copy hashes. The source is `verified` only after someone read it and a quote check passed; otherwise it stays `unverified` and `W-UNVERIFIED` will say so. Skill: `register-source`.
3. **Draft hypotheses.** `paperflow new hypothesis --title "..."`, then write the statement, the prediction and a `basis` that cites sources with verbatim quotes (checked by `E-QUOTE`). Include a source that could contradict it (`W-NO-COUNTER` otherwise). Skill: `draft-hypothesis`.
4. **Establish what is new.** Search for the same or similar results, register and read the closest work, then `paperflow new innovation --hypothesis H-001 --type advance|new ...` with the searches, the prior work and what goes beyond it. The Driver judges whether it has been done; only `not_done` establishes it. When it has been done and the Driver still wants the research, `paperflow waive H-001 --by <who> --reason "<reason>"` records that, before or after the rule is written (`freeze --without-innovation "<reason>"` does the same while freezing). Skill: `survey-innovation`.
5. **Split the hypothesis into questions.** Decide with the agent which separate studies the claim needs: `paperflow new question --hypothesis H-001 --title "..." --question "..." --approach "..."`, one per study. Each question links the data it needs (`paperflow link Q-001 D-001`); several datasets may be derived from the same raw material (`paperflow link D-002 D-001`), and a product may answer several questions (`paperflow link P-001 Q-001`). `paperflow status` keeps a hypothesis at the `questions` stage until it has one. Skill: `draft-questions`.
6. **Fix the decision rule before the data exists.** Write the rule's `questions`, its `tests` (each belongs to a question), `support_if` and `refute_if`, then `paperflow freeze H-001 --by <who>`. The frozen hash, version and actor are recorded. Skill: `draft-hypothesis`.
7. **Collect data.** `paperflow new dataset`, describe the method in `method.md`, collect into `raw/` and `derived/` with whatever tooling suits the study, then `paperflow manifest D-001` to record every file's SHA-256 and `dir_sha256`. Definitions that decide results (what is counted, how things are compared) go in a versioned rule file, `paperflow new rule --name <n>`.
8. **Build products.** Declare the lineage in `products/products.yaml`, build the table, statistic or chart with your own tools, write the envelope `products/P-001/product.json` with empty hashes, include honest `limits` and a `status`, then `paperflow seal P-001`. Paperflow never runs the build. Skill: `design-product`.
   Before building, choose for each question the number that answers it, its interval and the chart that shows it (a trend is a line, two conditions on the same units a dumbbell, a trade-off a scatter; a bar only for an amount read from zero). Record the estimate and both bounds as columns and declare the charts in the envelope's `charts`; `validate` checks them (`E-CHART`) and Paperflow Viewer draws them with Chart.js from the recorded cells. Skill: `analyze-data`, which wraps the upstream statistical-analysis and scientific-visualization Skills.
9. **Judge.** When the evidence exists and `validate` and `verify` are clean, the Driver, or the agent working for a member, compares the product values to the frozen rule, exactly as registered, and writes the `verdict` with `judged_by` (the member ID of whoever judged), `evidence` and honest `reasons`. A product that is partial, failed or stale is not evidence: judge `inconclusive` or rebuild first. Skill: `judge-hypothesis`.
10. **Write the report.** `paperflow new section`, then prose in `presentation/text.md` where every figure is `{{cell:P-001#key@column}}` and every source is `{{cite:S-001}}`. A bare number is rejected (`E-NUMBER`). Skill: `write-section`. Write it from the recorded verdicts.
11. **Present and hand off.** `paperflow status` for what needs attention, `paperflow verify`, then `paperflow readme --out-dir <dir>` and `paperflow graph --format svg --out <file>`. Commit the generated files, and let CI run `validate`, `readme --check` and `graph --check`. The study is now ready for the Reader (UC-1).

## Keeping it honest when things change

- **A rule has to change.** Run `paperflow impact <rule>` first; it lists what relies on it. Change the rule only with a higher `version` and a `changes` entry. A frozen rule edited without that is an error (`E-RULE-FROZEN`). Freeze it again with `paperflow freeze`. Dependent products become stale (`W-STALE`) until rebuilt, and a verdict that cites a stale product raises `W-EVIDENCE-PARTIAL`. Rebuild, seal, judge again, update `judged_at`.
- **The data changes.** Rewrite the manifest. Every product built from the old `dir_sha256` becomes stale. Same loop.
- **A source turns out wrong or is replaced.** `paperflow retire S-001 --superseded-by S-004`. IDs are never reused and nothing is deleted.
- **The rule was wrong after seeing the data.** Do not bend the verdict. Record `inconclusive` or `mixed`, explain, and revise the rule as a new version. The late freeze is visible as `W-RULE-LATE`, on purpose.
- **A warning stays.** Either fix it or accept it and say so in the hand-off. Never silence it by deleting what it points at: do not invent a quote, mark a source verified without reading it, or write a number without a cell reference.
- **One member did everything.** The same member may verify the sources, freeze the rule and judge the verdict. Paperflow records who did each step and does not warn about it; whether a second person should check a step is the team's decision.

## Where the Driver looks to know what to do next

| Question | Command |
| --- | --- |
| What is wrong or unfinished? | `paperflow status`, `paperflow validate --json` |
| What is stale? | `paperflow status` |
| What would this change touch? | `paperflow impact <id or rule name>` |
| Where does this number come from? | `paperflow trace 'P-001#key@column'` |
| What does this object refer to, and what refers to it? | `paperflow refs <id>`, `paperflow used-by <id>` |
| Do the recorded hashes still hold? | `paperflow verify [--offline]` |

## Expectation checks

The product meets this use case when each statement is true.

- [ ] A Driver who has only a question can reach a study that passes `paperflow validate` with the Skills and the CLI alone, with no hand-computed hashes.
- [ ] A decision rule cannot be frozen before an innovation is established, unless the Driver forces past it with a reason that stays reported.
- [ ] No step in the flow needs the CLI to build a product or give a verdict, and the CLI never does either.
- [ ] A verdict that disagrees with its frozen decision rule on the product values is reported as a warning, and the recorded verdict is left as it is.
- [ ] A decision rule cannot be changed after freezing without leaving a visible trace (a higher `version`, a `changes` entry, a new freeze), and a late freeze is visible as `W-RULE-LATE`.
- [ ] Deleting the freeze fields does not open a committed rule again: other tests, conditions or an earlier `frozen_at` still need a higher `version` and a `changes` entry.
- [ ] Every change that invalidates earlier work (a rule, a dataset, a source) is reported by `impact` before it is made and by `status` (stale) after.
- [ ] A verdict always names its actor, and one member may hold all three steps (verify, freeze, judge) without an error or a warning.
- [ ] A number cannot enter the report without a product behind it.
- [ ] Every Skill works with the commands as they exist: each command, option and issue code a Skill names is real. `tests/skills.test.ts` replays a study built by following them.
- [ ] The Driver can recover from a failed validation using only the issue's `code`, `id`, `file` and `message` and [`skills/paperflow/references/issues.md`](../../skills/paperflow/references/issues.md).
- [ ] The generated overview and graph match the study (`readme --check`, and `graph --check --out <file>` when the study keeps a graph file, exit `0`), so what the Reader sees is what the Driver recorded.
- [ ] All generated output is deterministic, so it can be committed and compared in CI.

## Gaps against these expectations today

1. **Closed in the Skills: "what to do next".** `guide-study` maps the state of the study to the next stage, the Skill that handles it and the decision the Driver owns. The CLI still does not map a warning to a Skill.
2. **Closed: step-level progress.** `paperflow status` shows the stage of every hypothesis (`innovation`, `questions`, `rule`, `data`, `products`, `verdict`, `report`, `done`), the Skill that handles it and why, read from the records only. It says where the work stands, not whether the research is good.
3. **Reviewer sign-off is not a first-class record.** Paperflow allows one member to do every step and has no record for "a second person reviewed this verdict".
4. **Data collection and product building are outside Paperflow by design.** The Driver gets no help knowing whether a product can be rebuilt from the recorded `code`, `inputs` and `rules`. This is by design (the CLI never builds), and the use case relies on the `code` fields in the envelope being honest. Whether that is enough is a decision for the Driver's team.
