# Issue codes: cause and fix

`paperflow validate --json` prints `{"issues": [{"code", "severity", "id", "file", "message"}]}` sorted by code and then ID. `E-` codes are errors (exit `1`), `W-` codes are warnings. The message names the exact field.

## Errors

| Code | Cause | Fix |
| --- | --- | --- |
| `E-NO-INNOVATION` | A study of `schema_version` 1.1 or later has a frozen rule whose hypothesis has no established innovation and no `innovation_waiver` | Establish one ([survey-innovation](../survey-innovation/SKILL.md)), or let the person force past it: `paperflow waive H-00N --by <member> --reason "<reason>"` |
| `E-INNOVATION` | An `assessment` has an unknown `result` or lacks `by`, `date` or `reasons` | Complete it with what the person judged |
| `E-SCHEMA` | A file does not match the shape of its object (missing or mistyped field, bad ID format) | Fix the field named in the message. Compare with `references/study-layout.md` |
| `E-ID-DUP` | Two objects have the same ID | Keep one, retire or renumber the other with `paperflow new` (never reuse an ID) |
| `E-REF` | A reference points to an object that does not exist, or a text block anchor is missing | Fix the ID, create the object, or `paperflow unlink` the reference |
| `E-REF-KIND` | A reference points to the wrong kind of object (for example `data_needs` pointing to a product) | Use the field that takes that kind, or link the right object |
| `E-HASH-DATA` | A file in a dataset manifest is missing or changed, or `dir_sha256` is wrong | If the change is intended, rewrite the manifest with `paperflow manifest D-00N`, then rebuild the products that use the dataset. If not, restore the file |
| `E-HASH-SRC` | The stored copy of a source (or its text) is missing or changed | Restore the file, or, if the change is intended, run `paperflow seal S-00N` to record the new `copy.sha256` and `text_sha256` |
| `E-HASH-OUT` | An output file of a product is missing or changed | Rebuild the product and run `paperflow seal P-00J` |
| `E-SRC-WEB` | A web source lacks `url` or `accessed` | Add both |
| `E-QUOTE` | A `basis` quote is not found in the source's stored text | Copy the quote verbatim from `copy.text`; if the passage is not there, correct the claim, do not edit the quote to fit |
| `E-VERIFIED` | `verified.status: verified` on a source with no stored copy | Store a copy and set `verified.by` to the member who read it, or set the status to `unverified` |
| `E-BY-MISSING` | `verified.by` or `decision_rule.frozen_by` is missing | Record the member ID of whoever did it |
| `E-LIMITS` | A product used by a report section has no `limits` | Add the honest limits of the product (what it cannot show) |
| `E-STATUS-NOTE` | Product `status` is not `ok` and `status_note` is empty | Explain why in `status_note` |
| `E-KIND` | Unknown product `kind`, or a required output role is missing (`data` for table, stat, matrix and chart; `text` for text; a chart also needs a `chart` output or at least one entry in `charts`) | Fix the kind or add the output, or declare the chart in `charts` |
| `E-COLUMNS` | A table, chart or matrix has no `columns`, or the data file's header does not match them | Describe every column; make names match the header |
| `E-KEY` | The `key` is missing, not in `columns`, not unique, or a key value contains `\|`, `@` or `}`; also a `{{cell:...}}` row or column that does not exist | Fix the key or the cell reference |
| `E-CHART` | A chart in a product's `charts` has an unknown `type` or `intent`, a duplicate `id`, names a column not in `columns`, puts a column that is not `int` or `float` on a measure axis (or, on a linear or log x axis, a column that is neither `int`, `float` nor `date` and has a cell that is not a number), has an interval without both `low` and `high` or without `interval`, a bar axis with `zero: false` or `log`, a log axis over a value that is not positive, a dumbbell without exactly two `y`, a bubble without `size`, or a reference on `y2` that no column uses. Also a report block whose `chart` the product does not declare | Fix the declaration against `columns` and the data; choose the chart with [analyze-data](../analyze-data/SKILL.md) |
| `E-NUMBER` | A bare number in report text | Replace with `{{cell:P-001#key@column}}`, or `{{literal: 2}}` for a number that is not data; a name that contains digits (a software or model name) goes in a code span |
| `E-RULE-FROZEN` | A registered hypothesis has no frozen hash, or its frozen rule changed without a `version` bump and a `changes` entry. From `schema_version` 1.1 on also: the `tests`, `support_if`, `refute_if` or `frozen_at` differ from a committed freeze without a higher `version` and its `changes` entry, or a rule that was committed frozen no longer is | New hypothesis: `paperflow freeze`. Changed rule: bump `decision_rule.version` above `frozen_version`, add a `changes` entry with `version: <new version>` and the reason, run `paperflow freeze` again (it refuses without both). A `frozen_version` that does not match the frozen rule is also this error: restore it, do not edit it by hand |
| `E-RULE-TEST` | A decision-rule test refers to a missing product, column or test ID, a test ID is duplicated, a test belongs to a question that is not in `decision_rule.questions`, the product does not answer that question, or `decision_rule.questions` differs from the active questions of the hypothesis | Fix the test; the product must declare that column and answer the question. To add or drop a question after freezing, bump the rule `version`, add a `changes` entry and freeze again |
| `E-DERIVE-CYCLE` | A dataset is derived from itself through `derived_from` | Remove the link that closes the loop (`paperflow unlink`) |
| `E-VERDICT` | Verdict status unknown, `reasons` or `judged_by` empty, or a claiming verdict without evidence (an evidence ID that is missing or not a product is `E-REF` or `E-REF-KIND`) | See `judge-hypothesis` |
| `E-EVIDENCE-RETIRED` | A verdict of an active hypothesis cites a retired product in `evidence`. `paperflow status` puts the hypothesis back at the `verdict` stage | Judge again with the person (`judge-hypothesis`) on products that are not retired: replace or drop the retired ID, check the status still follows, update `judged_at` and `reasons` |
| `E-TEAM` | The team file named by `team:` in `STUDY.yaml` does not exist, a member or AI reviewer ID is declared twice, or a member's `to` is before `from` | Fix the path or the team file. A shared team is changed where it lives, for every study that names it |
| `E-NO-TEAM` | The study has no team: no `TEAM.yaml` in its root and no `team:` in `STUDY.yaml` | Add `TEAM.yaml` with the members (`paperflow init --member <id>` writes it for a new study), or name a shared one with `team:` in `STUDY.yaml` |
| `E-ACTOR` | An actor field (`drafted_by`, `verified.by`, `frozen_by`, `judged_by`, `collected_by`, `built_by`, `written_by`) or an assignee in `PLAN.yaml` is not a member ID, for example `llm` or a free name | Write the member ID shown by `paperflow team`. Work done by an agent is recorded under the member who did it with the agent. If the person really did the work and is missing, ask the person who keeps the team to add them; do not change who did it |
| `E-PLAN` | `PLAN.yaml` assigns a hypothesis that does not exist, assigns the same stage of a hypothesis twice, or has `due` before `start` | Fix the entry; `paperflow assign` updates an existing entry instead of adding a second one |
| `E-UNASSIGNED` | The current stage of an active hypothesis (the one `paperflow status` shows) is assigned to nobody in `PLAN.yaml` | Ask the person who takes it and run `paperflow assign H-00N <stage> --to <member>`. Finished stages and later stages need no assignee |

## Warnings

| Code | Meaning | Usual action |
| --- | --- | --- |
| `W-NO-INNOVATION` | A hypothesis whose rule is not frozen yet has no established innovation; `freeze` will refuse | [survey-innovation](../survey-innovation/SKILL.md) |
| `W-INNOVATION-OPEN` | An active innovation is not established; the message says what is missing, or that it is assessed `done` or `unclear` | Finish the search and the comparison and ask the person to judge; if it is done, change the idea or retire the record |
| `W-INNOVATION-WAIVED` | The research goes ahead without an established innovation, on a recorded decision | State it, with the reason, wherever the result is presented |
| `W-STALE` | A product was built from a different dataset, rule version, rule `params` or `definitions`, or input list than now. Also reported once for an envelope whose rule hash was written with the old whole-file hash scheme | Rebuild the product if the data or rule changed, then run `paperflow seal P-00J`. For the old-scheme message only `paperflow seal P-00J` is needed. Adding `cites` or `changes` to a rule never causes this |
| `W-UNVERIFIED` | A source used as `basis` or `{{cite}}` is not verified | Read it and verify it (`register-source`), or tell the user it is unverified |
| `W-SRC-LINK-ONLY` | A web source has no stored copy, so its quotes cannot be checked | Store a snapshot if the license allows; otherwise accept and say so |
| `W-NO-COUNTER` | `basis` has no `counterexample` or `baseline` source | Add one that could contradict the hypothesis, or accept |
| `W-RULE-LATE` | The rule was frozen (or frozen again, `frozen_at`) after the data was collected | State it plainly in the verdict `reasons`; do not backdate `frozen_at` |
| `W-VERDICT-RULE` | A `supported`, `refuted`, `mixed` or `not_supported` verdict does not agree with `support_if` and `refute_if` on the product values, or a test cannot be read (no table, a product that is not `ok`, or not exactly one row for `where`). The verdict is not changed | Show the person the tests in the message. Fix a test that selects nothing, judge again, or change the rule with a new version. `inconclusive` and `untested` are never compared |
| `W-NO-VERDICT` | A frozen rule but no verdict yet | Judge when evidence exists |
| `W-EVIDENCE-PARTIAL` | A supported or refuted verdict cites a product that is not `ok` or is stale | Rebuild the product, or downgrade the verdict to `inconclusive` |
| `W-ORPHAN-S`, `-D`, `-P`, `-H` | A source, dataset, product or hypothesis nothing uses (for a dataset: no question needs it and no dataset is derived from it; for `-H`: no built expected product) | Link it, or retire it |
| `W-NO-QUESTION` | A hypothesis is not split into any question | Split it with the person: `draft-questions` |
| `W-Q-NO-DATA` | A question needs no dataset | Link the dataset it will be answered from: `paperflow link Q-00N D-00K` |
| `W-Q-NO-PRODUCT` | No product answers a question | Plan or link the product: `paperflow link P-00J Q-00N` |
| `W-Q-NO-TEST` | A question is in the decision rule but no test belongs to it | Add a test for it (bump the rule `version` if frozen), or retire the question |
| `W-UNUSED-SECTION` | A report section answers no hypothesis and uses no product | Fill `answers` and `uses`, or retire it |
| `W-ACTOR-PERIOD` | A recorded act, or a planned `start`, `due` or `started` day, falls outside the member's period (`from` to `to`) in the team | Check the day and the actor. If both are right (the member's period is wrong), correct the team; otherwise accept and say so. Never change the day of a recorded act to fit |

## Paper issues (`paperflow paper validate --json`)

Same shape as above, with file paths relative to the paper root. A paper also reports `E-SCHEMA`, `E-ID-DUP`, `E-REF`, `E-KEY`, `E-NUMBER` and `W-UNVERIFIED` with the meanings above, applied to its own files and text; references into a study are `alias:ID`. `E-SCHEMA` includes a section with both `from` and `blocks` (blocks need the paper's own text), and `E-REF` a block whose product does not exist. A block's product counts as shown, so `W-PRODUCT-NOT-OK` applies to it.

| Code | Severity | Meaning | Usual action |
| --- | --- | --- | --- |
| `E-STUDY` | error | A study named in `PAPER.yaml` is missing, is not a study root, or has validation errors | Fix the path, or fix the errors in that study with `paperflow validate` there |
| `E-SCOPE-CONFLICT` | error | A hypothesis is listed twice in `scope.yaml`, or is both selected and excluded | Keep one entry |
| `E-UNTESTED-RESULT` | error | A hypothesis with no verdict (or `untested`) is selected with `role: result` | Judge it in the study, or make it a `limitation` |
| `E-MATERIAL-DUP` | error | An object has more than one role in `materials.yaml` | Keep one |
| `E-CHART` | error | A block of a section in `outline.yaml` names a `chart` its product does not declare | Name a chart from the product's `charts`, or leave `chart` out to show them all |
| `W-UNACCOUNTED` | warning | A hypothesis of a referenced study is neither selected nor excluded. A retired one counts too when it was frozen or judged | Select it, or exclude it with a reason |
| `W-EXCLUDED-RESULT` | warning | A hypothesis judged `refuted`, `mixed`, `not_supported` or `inconclusive` is excluded; the message shows the reason | The person checks that the reason holds. It stays reported |
| `W-UNSORTED` | warning | An object the selected hypotheses reach has no role in `materials.yaml` | Give it a role (`dropped` is a role) |
| `W-HYPOTHESIS-OMITTED` | warning | A hypothesis selected as a result, or one selected as a limitation and not supported, is answered by no section | Add `answers`, or take the report section that answers it |
| `W-PRODUCT-NOT-OK` | warning | A product the paper shows is stale, partial, failed or not built. Blocks the export | Rebuild it in the study, or say so in the text |
| `W-OVERRIDE-SOURCE-CHANGED` | warning | A report section that a paper section replaced has changed since | Read it, follow it or not, then copy the new hash from the message into `overrides_sha256` |
| `W-PAPER-STALE` | warning | A study object the paper used changed since the latest snapshot. Blocks the export | Update the affected sections, then `paperflow paper snapshot` |
| `W-REVIEW-PENDING` | warning | A review comment has no disposition yet. Blocks the export | Decide and respond ([revise-paper](../revise-paper/SKILL.md)) |
| `E-REVISION-FROM` | error | A revision's `from` is not the snapshot before its `version`, or a second revision is open | Set `from` to the latest snapshot; keep one open revision |
| `E-COMMENT-TWICE` | error | A comment is in two items of the same revision | Answer it in one item |
| `E-ITEM-EMPTY` | error | A `done` item lists no change | `paperflow paper item A-1 --change <ref>`, or drop the item and say why |
| `E-SNAPSHOT-COMMIT` | error | A commit a snapshot records for a study is not in that study's repository | Fetch the history that has it; do not rewrite history a snapshot names |
| `W-REVISION-UNPLANNED` | warning | A comment is `addressed` or `partly` but in no revision item. Blocks the export | `paperflow paper new item --comment V-00N` ([revise-paper](../revise-paper/SKILL.md)) |
| `W-CHANGE-UNCHANGED` | warning | An item lists an object or section that did not change since `from` | Remove it from `changes`, or make the change |
| `W-CHANGE-UNLISTED` | warning | An object the paper uses, or a paper section, changed since the latest snapshot and is neither listed in an item nor downstream of one. Blocks the snapshot and the export | Add an item with a reason, `internal` when the reason is not for publication |
| `W-REVIEW-RESOLVED` | warning | A comment stores `resolved_in`, and the revisions settle it in another version | Remove `resolved_in`; it is derived |
| `W-SNAPSHOT-UNTAGGED` | warning | A committed snapshot has no `paper/<name>/vN` tag | Tag the commit that added it (`git tag -a`) and push the tag |
| `W-SNAPSHOT-DIRTY` | warning | A snapshot was forced over uncommitted changes, so its commit cannot reproduce it | Nothing to fix; take the next snapshot from committed work |
| `W-NO-GIT` | warning | The paper or a study is not in a Git repository, so changes cannot be classed and old versions cannot be recovered | Put them under Git |

## Poster issues (`paperflow poster validate --json`)

Same shape as above, with file paths relative to the poster root. A poster also reports `E-SCHEMA`, `E-STUDY`, `E-REF`, `E-KEY`, `E-NUMBER`, `E-CHART` and `W-UNVERIFIED` with the meanings above; `W-NO-GIT` appears when a snapshot cannot record a commit. A block is named by its place, as `panels.0.blocks.1`.

| Code | Severity | Meaning | Usual action |
| --- | --- | --- | --- |
| `E-ASSET` | error | An image a block or `theme.logo` names is not a file inside the poster root | Put it under `assets/` and correct the path |
| `W-PRODUCT-NOT-OK` | warning | A product the poster shows is stale, partial, failed or not built. Blocks the export. A `partial` one is accepted when `POSTER.yaml` has `preliminary` | Rebuild it in the study; for unfinished work write the `preliminary` note |
| `W-POSTER-STALE` | warning | A study object or a file of the poster changed since the latest snapshot. Blocks the export | Check the change, commit, then `paperflow poster snapshot` |
