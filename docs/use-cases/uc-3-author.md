# UC-3: Author a paper

**Status:** Implemented for the first version: the `paperflow paper` commands, the Skills `write-paper` and `revise-paper`, and an example paper in `paperflow-demo`. What is not implemented is listed under "Not in the first version" at the end.

**Role:** Author. The person who turns recorded studies into a paper: chooses which hypotheses the paper is about, decides how the material is arranged and worded, and answers the reviewers. The Author usually works with an agent that does the legwork by following the Skills; the Author decides and is accountable. The Author is often the Driver of the studies (UC-2), but does not have to be.

**Goal:** Produce one or more papers from the studies' records, whatever the verdicts were, so that every number, claim and citation in a paper leads back to the studies' data, rules and sources, and keep the paper honest through submission, review and revision.

![The paper flow: a paper root that reads studies, nine steps, and an external typesetting tool](uc-3-flow.svg)

## What this use case adds, and what it leaves out

- A paper is **a separate flow with its own root**, not a stage of a study. It reads one or more studies and never writes to them. A study does not know which papers rely on it.
- **Paperflow records and checks metadata and links. It never typesets.** Layout, fonts, citation style and the output format belong to an external typesetting tool. That tool gets what it needs from Paperflow's export index (below), because Paperflow manages the content of every section.
- **Selection is not limited by verdict.** A paper may be about `supported`, `refuted`, `mixed` or `inconclusive` hypotheses. Being chosen or left out is recorded with a reason, so a paper cannot quietly show only the results that worked.
- The CLI still never writes prose, builds products or judges. Everything in UC-2's ground rules holds here.

## Preconditions

- The studies the paper draws on exist and pass `paperflow validate` (UC-2). A study with errors makes the paper invalid.
- Node and the `paperflow` CLI are available, and the Skills are installed for the agent.
- The paper folder is its own git repository, so every change, snapshot and review response is a commit.

## Roles within the Author's work

| Who | Does | Does not |
| --- | --- | --- |
| Author | Chooses the main claim and the hypotheses, approves the material roles and the outline, decides what to do about warnings, answers reviewers | Copy numbers by hand or edit references by hand |
| Agent (via the Skills) | Takes inventory, proposes roles and an outline, drafts sections, drafts review responses | Hide a refuted or inconclusive result, or write a claim no record supports |
| CLI | Validates, allocates IDs, edits links, takes snapshots, writes the export index | Write prose, typeset, judge, or change a study |
| Typesetting tool (external) | Reads the export index and the files it points to, produces the formatted paper | Change records; it only reads |

## Layout of a paper

A paper is a folder whose root holds `PAPER.yaml`, next to the studies rather than inside one (or in a folder of a study's repository, as the example in `paperflow-demo` does).

```
PAPER.yaml                 name, title, schema_version, language, venue (free text),
                           studies: { assoc: ../associativity, ... }   alias -> relative path
scope.yaml                 main_claim; selected: [{ref: assoc:H-001, role}]; excluded: [{ref, reason}]
materials.yaml             [{ref: assoc:P-001, role, note}]
                           role: claim | evidence | background | method | limits | dropped
outline.yaml               sections PS-1, PS-2.1 (not padded, like R-N), each with kind, answers, uses, and one source of content:
                             from: assoc:R-1                      reference a study's report section
                             text: text.md#ps-3                   own text
                             overrides: assoc:R-2 + overrides_sha256   own text that replaces a referenced section
                           own text may add blocks: [{product: assoc:P-001, as: chart|table|image, chart}], shown after the text
text.md                    the paper's own prose, one `## ps-3` heading per section, same markers as a study
reviews/V-001.yaml         one review comment: snapshot, anonymous label, gist, links, disposition, response
snapshots/v1.yaml          hashes of every object the paper used, and of every section's text
.paperflow/registry.json   cache written by `validate`; git-ignored
```

- **References across studies carry an alias:** `assoc:H-001`, `assoc:P-001#integer@violations`. Each study numbers its objects from 001, so a bare ID would collide. The alias is defined in `PAPER.yaml`, and it is required even when the paper draws on one study.
- **`scope.yaml` and `materials.yaml` hold decisions** that the CLI cannot derive: what the paper is about and what role each object plays. The set of objects the paper actually uses is derived by the CLI from the references, not stored.
- A paper may draw on any number of studies. Nothing in the structure limits it.

## Main flow

1. **Scope.** `paperflow paper init` creates the paper with its studies and main claim. The Author states the main claim and picks hypotheses from the referenced studies, with any verdict. The paper is about hypotheses. When a study splits a hypothesis into questions (`Q-001`), the questions are detail: they need not be selected or excluded one by one. They are written as `alias:Q-001`, enter the inventory of their hypothesis, and may be given a role as material, cited in an outline section or named in a review comment like any other study object. Every active hypothesis of a referenced study is either selected or excluded with a reason (`W-UNACCOUNTED`); a hypothesis listed twice, or both selected and excluded, is `E-SCOPE-CONFLICT`. A hypothesis with verdict `untested` can only support limitations or future work, never a result (`E-UNTESTED-RESULT`).
2. **Inventory.** The CLI follows the references of the selected hypotheses through their questions, rules, datasets, products, sources and the report sections that answer them, and lists what the paper could use (`paperflow paper status`). The `tests` and `serves` links are not followed, so another hypothesis tested by the same dataset does not enter the inventory.
3. **Sort.** Each object gets a role in `materials.yaml`. Anything in the inventory without a role is `W-UNSORTED`; an object with two roles is `E-MATERIAL-DUP`. A role may also be given to an object outside the inventory, such as extra background reading; only an object that does not exist is an error (`E-REF`). Sorting is repeated as the paper takes shape: moving, dropping and re-assigning are normal edits.
4. **Outline.** Sections are laid out with the material assigned to each. For a Results section, the default content is a reference to a study's report section (`from: assoc:R-1`). A Driver may write report sections with a paper in mind; they are the suggested first choice, but nothing marks them and any report section can be referenced. A section that takes a report section counts as answering what that report section answers; a section with its own text names the hypotheses it answers (`answers`) and the products it uses (`uses`), and places figures and tables after its text with `blocks`, the same vocabulary as a report section's blocks. A section that references a report section shows that section's blocks and has none of its own (`E-SCHEMA`). A selected result that no section answers is `W-HYPOTHESIS-OMITTED`. `paperflow paper new section` adds a section. Gaps found here that need new evidence go back to the studies (UC-2); the paper waits.
5. **Draft.** The Author or the agent writes the sections that are not referenced, in `text.md`. Every figure is `{{cell:assoc:P-001#key@column}}`, every source `{{cite:assoc:S-001}}`, a non-data number `{{literal: n}}`; a bare number is rejected (`E-NUMBER`). The Skill asks that a claim rest on a verdict or a product cell; the CLI does not check claim sentences.
6. **Override when needed.** The Author may replace a referenced section with their own text for this paper (`paperflow paper new section --overrides assoc:R-2`). This is never blocked. Paperflow records which section was replaced and its hash at that moment. If the replaced section changes later, the paper gets `W-OVERRIDE-SOURCE-CHANGED` so the Author can decide whether to follow it. Numbers inside overriding text are still cell references. The overriding section starts with the replaced section's product blocks, so its figures and tables are not lost with the wording.
7. **Check.** `paperflow paper validate --json`. It loads each referenced study and reports `E-STUDY` when one is missing or has errors. Beyond that: numbers are references, no product the paper uses is stale, partial, failed or not built (`W-PRODUCT-NOT-OK`), every selected result appears, cited sources are verified (`W-UNVERIFIED`), and the paper is unchanged since its snapshot or says what changed. Gaps send the Author back to Sort or Outline.
8. **Snapshot.** `paperflow paper snapshot` writes `v1`. It refuses while there are errors, and records the hash of every object the paper used and of every section's text. It is the version that is submitted.
9. **Export index.** `paperflow paper export --out index.json` is read-only for the records and writes an index that points to everything a typesetting tool needs (see below). It refuses (exit 1) while there are errors, `W-PAPER-STALE`, `W-PRODUCT-NOT-OK` or `W-REVIEW-PENDING`, when there is no snapshot, and when a section changed since the latest snapshot.
10. **Typeset (outside Paperflow).** The external tool reads the index and the files it names. Paperflow does not read or judge the product, and has no command for recording it (see the end).
11. **Review and revise.** Each reviewer comment becomes a small record (`paperflow paper new review`, which writes `reviews/V-001.yaml`): an anonymous label, a one-line gist, links to the hypotheses, products or sections it concerns, a disposition (`addressed`, `partly`, `declined`, `pending`) and the response. Revising goes back to Inventory or Sort, then Draft, Check and a new snapshot, `v2`. The work between two snapshots is a revision record (`paperflow paper new revision`, then `paper new item` and `paper item`, which write `revisions/v2.yaml`): items that answer comments, each with a reason that is `public` or `internal` and the changes it made. The snapshot is refused while a change has no item, is committed and tagged `paper/<name>/vN` in Git, and can be pushed with `--push`; see [Design: from review comments to the next version](../design/review-revisions.md).

## Review comments as records

- A comment links to what it concerns, so `paperflow trace` and `impact` connect the reason for a change to the change.
- A `pending` comment is `W-REVIEW-PENDING`, and blocks the export. Every other disposition needs a non-empty `response`, and a `declined` one needs its reason in it. A comment names the snapshot it is about (`on`). The version that settled it is derived from the revision whose `done` item answers it; a stored `resolved_in` is kept from older papers and checked against that (`W-REVIEW-RESOLVED`).
- The objects in a comment's `concerns` and `changes` must exist (`E-REF`), and a product it points at shows up in `W-PRODUCT-NOT-OK` like any other. A response that says "we changed the rule" needs the rule's new `version` and `changes` entry (UC-2); that is a rule of the Skill and of `paperflow validate` in the study.
- Anything added because of a comment (a hypothesis, a product) is told apart from Git: an object that did not exist in the study at the earlier snapshot's commit is `added`, and the export index and `paper status` show it as such, so that a reader can treat it as exploratory. No `origin` field is needed.
- Only the gist and the response are stored, never the full text of a review, and never the identity of a reviewer. Reviews are usually confidential.

## AI reviewers (battle test)

Before the paper goes out, the Author can let AI reviewers attack the latest snapshot (`battle-test-paper` Skill). The CLI only writes the prompt and records the answer; it never decides a comment.

- The AI reviewers are declared in the team, under `ai_reviewers` in `TEAM.yaml`. Each is a profile with an ID of its own: the agent program (`claude`, `codex`, `copilot`, `antigravity`, `grok`), optionally a model and a thinking effort, a persona (`referee`, `skeptic`, `methods`, `statistics`, `evidence`, `clarity`), a brief or both, and the most comments it may give. One program may play several reviewers. `paperflow paper ai-review list` shows them.
- A reviewer runs only when the Author names it with `--reviewer <id>`. `paperflow paper ai-review prompt --reviewer <id>` writes that reviewer's deterministic prompt: its role, the rules, the answer format (one JSON object), the paper's sections in outline order, the records of every study object the paper uses and the reviewer's own earlier comments. The Author runs it in any agent or chat and records the answer with `paperflow paper ai-review import --reviewer <id>`.
- `paperflow paper ai-review run --reviewer <id>` (repeatable) runs each named reviewer's agent program with its model and effort, one after another, in the program's non-interactive, read-only mode, in the paper root: Claude Code, Codex CLI, GitHub Copilot CLI, Antigravity (`agy`) or Grok Build. A reviewer that fails does not stop the others. The prompt and the raw answer are kept in `.paperflow/ai-review/`, which is not committed.
- Reviewers are independent: a prompt never shows another AI reviewer's comments or a person's, so two reviewers raising the same point is a signal.
- Both refuse when there is no snapshot or the paper changed since the latest one, so every comment points at the text the reviewers read (`on`).
- Each comment becomes `reviews/V-00N.yaml` with `reviewer: ai`, `label: <reviewer id>`, `agent`, and `model` and `effort` when the reviewer's own agent answered, `pending`. Claude Code reports the model it really ran, and that one is recorded when it is not the profile's (an organization may restrict a model). Concerns that name nothing are dropped and a gist that reviewer already recorded is skipped.
- A round is idempotent: each reviewer reviews a snapshot once. A reviewer with comments on the latest snapshot is skipped, and an answer from it is not recorded, unless the Author passes `--again`, which tells the agent it is a further pass over its comments already there. A new snapshot is reviewed afresh, and the prompt shows the reviewer's earlier comments with their responses and changes and asks whether an answered one is really fixed. From there it is an ordinary comment: `W-REVIEW-PENDING` blocks the export until the Author answers it, and `paper status` counts AI comments apart.
- An AI reviewer is not a member and not a person, so recording which program played it does not break the rule above about reviewers' identities.

## The export index

The index is a manifest of locations, not of content. It lists, in a fixed order:

- the paper: name, title, venue, snapshot version;
- the sections, in order and nesting, each with the file and anchor of its text (the paper's own text, or the study's report text it references) and the products it shows;
- for each product: the location of its record and of its data files, with hashes, and how it is shown (table, chart or image);
- the location of each cited source's record, which holds its bibliography data;
- the locations of the dataset manifests, rules and verdicts for an appendix, and the declared deviations from frozen rules, which are read from the `changes` of the rule and hypothesis records.

Paths are relative to the paper's root and every file has its hash, so the tool can tell that a file is not the one in the snapshot. Markers in text (`{{cell:...}}`, `{{cite:...}}`, `{{literal:...}}`) are left as they are: the tool parses them (the grammar is documented in `skills/paperflow/references/study-layout.md`) and gets a cell's value from the product's data file or from `paperflow trace --json`. Sections are listed in the order of the outline, everything else is sorted by ID, and there are no timestamps.

## Keeping it honest when things change

- **A study changes.** A study does not know its papers, so staleness is found on the paper's side: `validate` compares the current hashes of the objects the paper uses with the latest snapshot and names the affected sections (`W-PAPER-STALE`). Changes to objects the paper does not use do not make it stale.
- **A verdict changes.** Sections that cite that hypothesis are affected. The text is the Author's to update; Paperflow only makes sure it is noticed.
- **A referenced report section changes after an override.** `W-OVERRIDE-SOURCE-CHANGED`, as in step 6.
- **A result was unwelcome.** The hypothesis stays selected, or is excluded with a written reason. A paper cannot drop it silently.
- **The same source is registered in two studies.** The two records are different objects, and the export lists both. De-duplicating the bibliography is left to the typesetting tool (it can compare DOIs).
- **A warning stays.** As in UC-2: fix it, or accept it and say so. Never silence it by deleting what it points at.

## Where the Author looks to know what to do next

| Question | Command |
| --- | --- |
| What is wrong or unfinished in the paper? | `paperflow paper status`, `paperflow paper validate --json` |
| What could the paper use that is not sorted yet? | `paperflow paper status` (the inventory) and `W-UNSORTED` |
| Where does this number come from? | `paperflow trace 'P-001#key@column'` run in the study |
| What changed since the submitted version? | `paperflow paper validate` (`W-PAPER-STALE`) |
| Which comments are still open? | `paperflow paper status` |

## Expectation checks

The product meets this use case when each statement is true.

- [ ] A paper can be built from one study or from several, and every reference to a study's object carries an alias that `PAPER.yaml` defines.
- [ ] A paper can select hypotheses with any verdict. Every hypothesis of a referenced study is selected or excluded with a reason, a retired one too when it was frozen or judged, and an `untested` one never appears as a result.
- [ ] Excluding a hypothesis that was not supported stays reported with its reason, and selecting it only as a limitation still asks a section to answer it.
- [ ] No number reaches a paper without a product cell behind it, including in text that overrides a referenced section.
- [ ] Referencing a report section is the default, overriding is never blocked, and a change to a replaced section after the override is reported.
- [ ] A section with its own text can show a product as a chart, a table or a drawing after its text, and an override keeps the figures of the section it replaces.
- [ ] A paper never changes a study. Commands run in a paper's root do not write into a referenced study.
- [ ] A change to an object a paper uses makes the affected sections visible as stale, and a change to an object it does not use does not.
- [ ] The export index lists every location and hash a typesetting tool needs, and is refused while the paper has errors, stale inputs or pending comments. Paperflow produces no formatted output.
- [ ] Every review comment can be followed to what it changed, and anything added because of one is marked as done after the fact.
- [ ] A snapshot lets a reader compare two versions of a paper: which used objects and which section texts differ.
- [ ] All generated output is deterministic, so it can be committed and compared in CI.
- [ ] No Skill or command names an option or issue code that does not exist, and `tests/skills.test.ts` checks the paper Skills like the others (names, links, language, commands) and replays them: it builds the "commute" study, then a paper over it from `paper init` through a review comment and a change in the study to a second snapshot and export, with no issue left. `tests/paper.test.ts` builds a paper over fixture studies; `paperflow-demo` holds an example paper that must validate.

## Not in the first version

1. **Claim sentences are not checked** (`E-CLAIM-UNBACKED` was considered). Numbers are checked; whether a sentence is backed is a Skill rule and the Author's judgment.
2. **Duplicate sources across studies are not detected** (`W-DUP-SOURCE` was considered).
3. **`paperflow paper verify vN` is not implemented.** Re-reading every study at its recorded commit and recomputing the hashes (`E-SNAPSHOT-HASH`) is part of the [revision design](../design/review-revisions.md) and still to do.
4. **Typesetter write-back** (a record of the built product) has no command.
5. **Override granularity** is a whole paper section. Replacing only one block of a referenced section is not supported.
6. **Math and other inline formatting** are carried in the Markdown text as written. Whether equations need their own marker is not decided.
7. **Reviewer sign-off** on a verdict (UC-2, gap 3) is related but separate: review comments here concern the paper, not the study's verdicts.
