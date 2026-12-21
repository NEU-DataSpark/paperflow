# UC-3: Author a paper

**Status:** Draft. Nothing in this use case is implemented yet. Command names, file names, ID prefixes and issue codes are provisional and marked as such; the behaviour and the expectation checks are what the design commits to.

**Role:** Author. The person who turns recorded studies into a paper: chooses which hypotheses the paper is about, decides how the material is arranged and worded, and answers the reviewers. The Author usually works with an LLM that does the legwork by following the Skills; the Author decides and is accountable. The Author is often the Driver of the studies (UC-2), but does not have to be.

**Goal:** Produce one or more papers from the studies' records, whatever the verdicts were, so that every number, claim and citation in a paper leads back to the studies' data, rules and sources, and keep the paper honest through submission, review and revision.

![The paper flow: a paper root that reads studies, nine steps, and an external typesetting tool](uc-3-flow.svg)

## What this use case adds, and what it leaves out

- A paper is **a separate flow with its own root**, not a stage of a study. It reads one or more studies and never writes to them. A study does not know which papers rely on it.
- **Paperflow records and checks metadata and links. It never typesets.** Layout, fonts, citation style and the output format belong to an external typesetting tool. That tool gets what it needs from Paperflow's export index (below), because Paperflow manages the content of every section.
- **Selection is not limited by verdict.** A paper may be about `supported`, `refuted`, `mixed` or `inconclusive` hypotheses. Being chosen or left out is recorded with a reason, so a paper cannot quietly show only the results that worked.
- The CLI still never writes prose, builds products or judges. Everything in UC-2's ground rules holds here.

## Preconditions

- The studies the paper draws on exist and pass `paperflow validate` (UC-2). A study with errors makes the paper invalid.
- Node and the `paperflow` CLI are available, and the Skills are installed for the LLM.
- The paper folder is its own git repository, so every change, snapshot and review response is a commit.

## Roles within the Author's work

| Who | Does | Does not |
| --- | --- | --- |
| Author | Chooses the main claim and the hypotheses, approves the material roles and the outline, decides what to do about warnings, answers reviewers | Copy numbers by hand or edit references by hand |
| LLM (via the Skills) | Takes inventory, proposes roles and an outline, drafts sections, drafts review responses | Hide a refuted or inconclusive result, or write a claim no record supports |
| CLI | Validates, allocates IDs, edits links, takes snapshots, writes the export index | Write prose, typeset, judge, or change a study |
| Typesetting tool (external) | Reads the export index and the files it points to, produces the formatted paper | Change records; it only reads |

## Layout of a paper

A paper is a folder whose root holds `PAPER.yaml`, next to the studies rather than inside one. All names below are provisional.

```
PAPER.yaml                 name, title, schema_version, language, venue (free text),
                           studies: { assoc: ../associativity, ... }   alias -> relative path
scope.yaml                 main_claim; selected: [{ref: assoc:H-001, role}]; excluded: [{ref, reason}]
materials.yaml             [{ref: assoc:P-001, role, note}]
                           role: claim | evidence | background | method | limits | dropped
outline.yaml               sections PS-1, PS-2.1 (not padded, like R-N), each with kind, uses, and one source of content:
                             from: assoc:R-1                      reference a study's report section
                             text: text.md#ps-3                   own text
                             overrides: assoc:R-2 + overrides_sha256   own text that replaces a referenced section
text.md                    the paper's own prose, one `## ps-3` heading per section, same markers as a study
reviews/V-001.yaml         one review comment: version, anonymous label, gist, links, disposition, response
snapshots/v1.yaml          hashes of every object the paper used, and of every section's text
.paperflow/registry.json   cache written by `validate`; git-ignored
```

- **References across studies carry an alias:** `assoc:H-001`, `assoc:P-001#integer@violations`. Each study numbers its objects from 001, so a bare ID would collide. The alias is defined in `PAPER.yaml`, and it is required even when the paper draws on one study.
- **`scope.yaml` and `materials.yaml` hold decisions** that the CLI cannot derive: what the paper is about and what role each object plays. The set of objects the paper actually uses is derived by the CLI from the references, not stored.
- A paper may draw on any number of studies. Nothing in the structure limits it.

## Main flow

1. **Scope.** The Author states the main claim and picks hypotheses from the referenced studies, with any verdict. The paper is about hypotheses. When a study splits a hypothesis into questions (`Q-001`), the questions are detail: they need not be selected or excluded one by one, and they may be used as material, cited in an outline section or named in a review comment like any other study object. Every active hypothesis of a referenced study is either selected or excluded with a reason (`W-UNACCOUNTED`, provisional). A hypothesis with verdict `untested` can only support limitations or future work, never a result (`E-UNTESTED-RESULT`).
2. **Inventory.** The CLI follows the references of the selected hypotheses through their questions, rules, datasets, products, sources and report sections, and lists what the paper could use, with gaps and orphans.
3. **Sort.** Each object gets a role in `materials.yaml`. Anything in the inventory without a role is `W-UNSORTED`; a role on an object outside the inventory is an error. Sorting is repeated as the paper takes shape: moving, dropping and re-assigning are normal edits.
4. **Outline.** Sections are laid out with the material assigned to each. For a Results section, the default content is a reference to a study's report section (`from: assoc:R-1`). Report sections the Driver marked as meant for papers (an optional marker, written in UC-2 step 8) are the suggested first choice; unmarked ones can be referenced just as well. Gaps found here that need new evidence go back to the studies (UC-2); the paper waits.
5. **Draft.** The Author or the LLM writes the sections that are not referenced, in `text.md`. Every figure is `{{cell:assoc:P-001#key@column}}`, every source `{{cite:assoc:S-001}}`, a non-data number `{{literal: n}}`; a bare number is rejected (`E-NUMBER`). A claim sentence must link to a verdict or to a product cell it rests on (`E-CLAIM-UNBACKED`, provisional).
6. **Override when needed.** The Author may replace a referenced section with their own text for this paper. This is never blocked. Paperflow records which section was replaced and its hash at that moment. If the replaced section changes later, the paper gets `W-OVERRIDE-SOURCE-CHANGED` so the Author can decide whether to follow it. Numbers inside overriding text are still cell references.
7. **Check.** `paperflow validate --json` on the paper. Beyond the study checks: numbers are references, claims are backed, no product the paper uses is stale, partial or failed, every selected hypothesis appears, cited sources are verified, and referenced studies are valid. Gaps send the Author back to Sort or Outline.
8. **Snapshot.** `v1` records the hash of every object the paper used and of every section's text. It is the version that is submitted.
9. **Export index.** A read-only command writes an index that points to everything a typesetting tool needs (see below). It refuses to run while there are errors, stale inputs or pending review comments.
10. **Typeset (outside Paperflow).** The external tool reads the index and the files it names. Optionally it writes back a record of the product: file hash, template name and the snapshot it was built from. Paperflow does not read or judge the product.
11. **Review and revise.** Each reviewer comment becomes a small record (`reviews/V-001.yaml`): an anonymous label, a one-line gist, links to the hypotheses, products or sections it concerns, a disposition (`addressed`, `partly`, `declined`, `pending`) and the response. Revising goes back to Inventory or Sort, then Draft, Check and a new snapshot, `v2`.

## Review comments as records

- A comment links to what it concerns, so `paperflow trace` and `impact` connect the reason for a change to the change.
- A `pending` comment is a warning, and blocks the export. A `declined` one needs a reason.
- A response that says "we added an analysis" must link to a product that exists and is `ok`. One that says "we changed the rule" needs the rule's new `version` and `changes` entry (UC-2).
- Anything added because of a comment (a hypothesis, a product) carries `origin: V-00N`. A reader can see that it was done after the results and the review were known, so it counts as exploratory.
- Only the gist and the response are stored, never the full text of a review, and never the identity of a reviewer. Reviews are usually confidential.

## The export index

The index is a manifest of locations, not of content. It lists, in a fixed order:

- the paper: name, title, venue, snapshot version;
- the sections, in order and nesting, each with the file and anchor of its text (the paper's own text, or the study's report text it references) and the products it shows;
- for each product: the location of its record and of its data files, with hashes, and how it is shown (table, chart or image);
- the location of each cited source's record, which holds its bibliography data;
- the locations of the dataset manifests, rules, verdicts and the declared deviations from frozen rules, for an appendix.

Paths are relative to the paper's root and every file has its hash, so the tool can tell that a file is not the one in the snapshot. Markers in text (`{{cell:...}}`, `{{cite:...}}`, `{{literal:...}}`) are left as they are: the tool parses them (the grammar is documented in `skills/paperflow/references/study-layout.md`) and gets a cell's value from the product's data file or from `paperflow trace --json`. Output is sorted by ID and has no timestamps.

## Keeping it honest when things change

- **A study changes.** A study does not know its papers, so staleness is found on the paper's side: `validate` compares the current hashes of the objects the paper uses with the latest snapshot and names the affected sections (`W-PAPER-STALE`, provisional). Changes to objects the paper does not use do not make it stale.
- **A verdict changes.** Sections that cite that hypothesis are affected. The text is the Author's to update; Paperflow only makes sure it is noticed.
- **A referenced report section changes after an override.** `W-OVERRIDE-SOURCE-CHANGED`, as in step 6.
- **A result was unwelcome.** The hypothesis stays selected, or is excluded with a written reason. A paper cannot drop it silently.
- **The same source is registered in two studies.** The two records are different objects. The bibliography is de-duplicated by DOI or bibliographic data and a note says so (`W-DUP-SOURCE`, provisional).
- **A warning stays.** As in UC-2: fix it, or accept it and say so. Never silence it by deleting what it points at.

## Where the Author looks to know what to do next

| Question | Command (names provisional) |
| --- | --- |
| What is wrong or unfinished in the paper? | `paperflow status`, `paperflow validate --json` |
| What could the paper use that is not sorted yet? | the inventory listing from step 2 |
| Where does this number come from? | `paperflow trace 'assoc:P-001#key@column'` |
| What changed since the submitted version? | `paperflow validate` against the latest snapshot |
| Which comments are still open? | `paperflow status` |

## Expectation checks

The product meets this use case when each statement is true.

- [ ] A paper can be built from one study or from several, and every reference to a study's object carries an alias that `PAPER.yaml` defines.
- [ ] A paper can select hypotheses with any verdict. Every active hypothesis of a referenced study is selected or excluded with a reason, and an `untested` one never appears as a result.
- [ ] No number reaches a paper without a product cell behind it, including in text that overrides a referenced section.
- [ ] Referencing a report section is the default, overriding is never blocked, and a change to a replaced section after the override is reported.
- [ ] A paper never changes a study. Commands run in a paper's root do not write into a referenced study.
- [ ] A change to an object a paper uses makes the affected sections visible as stale, and a change to an object it does not use does not.
- [ ] The export index lists every location and hash a typesetting tool needs, and is refused while the paper has errors, stale inputs or pending comments. Paperflow produces no formatted output.
- [ ] Every review comment can be followed to what it changed, and anything added because of one is marked as done after the fact.
- [ ] A snapshot lets a reader compare two versions of a paper: which used objects and which section texts differ.
- [ ] All generated output is deterministic, so it can be committed and compared in CI.
- [ ] No Skill or command names an option or issue code that does not exist, and `tests/skills.test.ts` replays a paper built by following the Skills against the `paperflow-demo` study.

## Open points

1. **Names are provisional:** the root file, the section prefix `PS-`, the comment prefix `V-`, the issue codes, and the commands. They are to be fixed when the schema is written.
2. **Override granularity** is a whole paper section. Replacing only one block of a referenced section is not supported yet.
3. **Typesetter write-back** (the product record in step 10) is optional and may be left out of the first version.
4. **Math and other inline formatting** are carried in the Markdown text as written. Whether equations need their own marker is not decided.
5. **Reviewer sign-off** on a verdict (UC-2, gap 3) is related but separate: review comments here concern the paper, not the study's verdicts.
