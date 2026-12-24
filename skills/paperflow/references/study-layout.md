# Study layout and object fields

The root of the study holds `STUDY.yaml`. `paperflow init` creates the skeleton; `paperflow new <kind>` allocates the next ID and writes a template that already passes `validate`.

```
STUDY.yaml                       name, title, schema_version (1.1 requires an innovation per hypothesis), language, purpose; team: <path to a shared TEAM.yaml> (default TEAM.yaml)
TEAM.yaml                        the team, when it is kept in the study rather than shared (every study has one)
PLAN.yaml                        optional: who is assigned each stage of each hypothesis, and when (written by paperflow assign)
sources/S-001/source.yaml        a reference; optional stored copy next to it
hypotheses/H-001.yaml            a hypothesis, its decision rule, its verdict
innovations/I-001.yaml           what is new about a hypothesis, and the search of existing work behind it
questions/Q-001.yaml             one question a hypothesis is split into, and the data it needs
data/D-001/dataset.yaml          a dataset; method.md, runs.csv, manifest.json, raw/, derived/
rules/<name>.yaml                a versioned definition set (how things are counted or compared)
products/products.yaml           declared lineage of every product (who built from what)
products/P-001/product.json      envelope written by whoever built the product, plus its output files
presentation/report.yaml         report sections
presentation/text.md             report prose, one `## r-1` heading per section
.paperflow/registry.json         cache written by `validate`; git-ignored
```

IDs: `S-001`, `H-001`, `I-001`, `Q-001`, `D-001`, `P-001` (three or more digits), report sections `R-1`, `R-2`, `R-3.2` (not padded), rules by name.

## Source (`sources/S-001/source.yaml`)

```yaml
id: S-001
schema_version: "1.0"
type: paper            # paper | web | dataset | document | standard | other
status: active         # active | retired
csl: {type: article-journal, title: "...", author: [...], issued: {date-parts: [[2020]]}}
url: "https://..."     # web sources need url and accessed
accessed: 2026-12-20
copy:                  # optional stored copy; without it the source is link-only
  file: original.pdf
  sha256: "<sha256 of the file>"
  text: text.txt       # plain text used for quote checks
  text_sha256: "<sha256 of text.txt>"
license_note: "..."
verified: {status: verified, by: alice, date: 2026-12-20, method: quote-check}   # verified | unverified | stale
tags: []
```

## Hypothesis (`hypotheses/H-001.yaml`)

```yaml
id: H-001
schema_version: "1.0"
drafted_by: alice
drafted_at: 2026-12-20
title: "..."
statement: "what is claimed"
prediction: "what the data should show if it is true"
lifecycle: registered  # draft | registered | retired
registered_at: 2026-12-20
basis:                 # why this hypothesis is asked
  - {source: S-001, role: motivates, locator: "p. 3", claim: "...", quote: "verbatim text from the stored copy"}
expects: [P-001]
report_slot: R-1
decision_rule:
  version: 1
  frozen_at: 2026-12-20
  frozen_sha256: "<written by paperflow freeze>"
  frozen_by: alice
  frozen_version: 1               # written by paperflow freeze: the version that was frozen
  questions: [Q-001]              # every active question of the hypothesis; freezing the rule freezes the split
  tests:
    - {id: T1, question: Q-001, product: P-001, where: {domain: integer}, field: violations, op: "==", value: 0}
  support_if: {all: [T1]}
  refute_if: {any: [T2]}
changes:
  - {date: 2026-12-20, what: "Created", why: "Frozen before the data was collected"}   # a later entry carries `version: N` for the rule version it introduces
verdict: {status: supported, judged_by: bob, judged_at: 2026-12-20, evidence: [P-001], reasons: "..."}
```

Roles in `basis`: `motivates`, `defines_method`, `provides_threshold`, `baseline`, `counterexample`, `context`. Test operators: `not_null`, `>`, `>=`, `<`, `<=`, `==`, `!=`, `in`, `between`.

`innovation_waiver: {by: alice, date: 2026-12-20, reason: "..."}` records that the research goes ahead without an established innovation (`paperflow waive`, or `paperflow freeze --without-innovation`). It is always reported.

## Innovation (`innovations/I-001.yaml`)

```yaml
id: I-001
schema_version: "1.0"
drafted_by: alice
drafted_at: 2026-12-20
title: "Accuracy over a range of speeds"      # short, shown in diagrams
statement: "what is new"
hypothesis: H-001                            # the hypothesis it belongs to (exactly one)
type: advance                                # advance (goes beyond prior work) | new (no prior work addresses it)
status: active                               # active | retired (retired innovations may carry superseded_by)
search:                                      # where existing work was looked for, fruitless searches included
  - {where: "OpenAlex", query: "...", date: 2026-12-20, by: alice, result: "..."}
prior_work:                                  # the closest work; an advance needs at least one
  - {source: S-001, done: "what it did", difference: "what this does beyond it"}
assessment: {result: not_done, by: alice, date: 2026-12-20, reasons: "..."}   # not_done | done | unclear
```

It is established when it is active, has a `statement`, at least one `search` with its `by`, a `done` and a `difference` for every `prior_work`, and a complete `assessment` of `not_done`. See [survey-innovation](../survey-innovation/SKILL.md).

## Question (`questions/Q-001.yaml`)

```yaml
id: Q-001
schema_version: "1.0"
drafted_by: alice
drafted_at: 2026-12-20
title: "Cost of compression"                 # short, shown in diagrams
question: "How long do compression and concatenation take compared with the audio length?"
hypothesis: H-001                            # the hypothesis it belongs to (exactly one)
approach: "Time each step on the same recordings and report the time per audio hour."   # how it will be studied, as agreed with the person
status: active                               # active | retired (retired questions may carry superseded_by)
data_needs: [D-001]                          # datasets that answer it
```

A hypothesis is split into questions that can be studied separately. Several questions may draw on the same raw material through datasets that are `derived_from` a common one. A product answers one or more questions (`answers`), and the decision rule has tests on each question.

## Dataset (`data/D-001/dataset.yaml`) and manifest

```yaml
id: D-001
schema_version: "1.0"
title: "..."
status: active
derived_from: []                         # datasets this one is derived from (shared raw material)
method: {protocol: method.md, cites: [{source: S-001, role: defines_method}], collect: "command or description", params: {seed: 1}}
runs: runs.csv
collected_by: alice                      # member ID of whoever collected or derived it
collected_at: 2026-12-20
raw: {storage: git, readonly: true}      # storage: git | external (external may need uri)
manifest: manifest.json
tables:
  - name: summary
    file: derived/summary.csv
    key: [domain]
    columns: [{name: domain, type: string, role: key}, {name: n, type: int, role: measure}]
derive: {rules: ["equality@2"], command: "..."}
```

`manifest.json` lists every file under `raw/` and `derived/` with its SHA-256, and `dir_sha256`: sort the files by path, hash the string made of `path\0file-sha256\n` for each file in that order. `paperflow manifest D-001` writes it (the same file listing and hashing; it also records each file's `bytes`).

## Rule (`rules/<name>.yaml`)

`name`, `schema_version`, `version` (integer, starts at 1), `params`, `definitions` (plain-language definitions of what is counted and how things are compared), `cites`, and `changes` (a log entry for every version). A product records the rule's `version` and a hash of `version`, `params` and `definitions` (canonical JSON, RFC 8785; a missing `params` or `definitions` counts as empty). `cites` and `changes` are not hashed, so adding a citation or a log entry does not make products stale; changing `version`, `params` or `definitions` does. `paperflow seal P-001` writes the hash.

## Product

`products/products.yaml` declares lineage: `{id: P-001, kind: table, inputs: [D-001], rules: ["equality@2"], answers: [Q-001], tests: [H-001]}`. `kind` is one of `stat`, `table`, `chart`, `matrix`, `text`. Whoever builds the product writes `products/P-001/product.json`:

`id`, `schema_version`, `kind`, `title`, `question` (what this product asks, in words), `answers` (the question IDs it answers), `tests`, `inputs` (`{ref: D-001, sha256: <dir_sha256 of the dataset manifest>}`), `rules` (`{name, version, sha256: <hash of the rule's version, params and definitions>}`), `code` (`{path, commit, sha256}`), `params`, `outputs` (`{role, path, sha256}`; a table needs role `data`), `key`, `columns` (`{name, type, role, unit, format, label}`), `charts` (optional, see below), `limits` (`{text, severity: info|warn}`), `status` (`ok | partial | failed | not_computed`), `status_note` (required when status is not `ok`), `built_by` (who built it), `built_at`, `links`. Write the envelope with empty `sha256` values and run `paperflow seal P-001`: it fills in `inputs[].sha256`, `rules[].sha256` and `outputs[].sha256` and nothing else.

`charts` declares how the data table is drawn. Paperflow Viewer draws each chart with Chart.js from the recorded cells; the CLI only checks the declaration (`E-CHART`). A `chart` product may declare `charts` instead of shipping a drawn `chart` output. How to choose a chart is in [analyze-data](../analyze-data/SKILL.md).

```jsonc
"charts": [
  {
    "id": "wer-by-speed",                      // lower case, unique in the product; a report block names it
    "type": "line",                            // line | scatter | bar | dumbbell | bubble
    "intent": "trend",                         // trend | comparison | paired | tradeoff | distribution | relation | composition
    "title": "Pooled WER by speed factor",
    "alt": "WER rises slowly up to 2.0x and steeply after it",   // what the chart shows, in words
    "x": {"column": "speed", "scale": "linear", "label": "Speed factor"},   // scale: category (default) | linear | log
    "y": [{"column": "wer", "label": "Pooled WER", "low": "wer_ci_low", "high": "wer_ci_high"}],   // axis: y (default) | y2
    "series": "model",                         // optional: one series per value of this column
    "size": "n",                               // bubble only
    "interval": "95% CI, bootstrap over recordings",   // required when low and high are given
    "axes": {"y": {"label": "WER", "zero": true, "scale": "linear"}},
    "references": [{"axis": "y", "value": 0.1, "label": "Rule threshold"}]   // lines at recorded values
  }
]
```

## Report (`presentation/report.yaml`) and text

A section: `id`, `title`, `opening` (one-sentence answer), `answers: [H-001]`, `uses: [P-001]`, `blocks` (`{product: P-001, as: table}`, `{product: P-001, as: chart, chart: wer-by-speed}` for one declared chart, or `{text: "text.md#r-1"}`), and optionally `written_by` and `written_at` (who wrote the section, and when). The text under `## r-1` in `presentation/text.md` may contain `{{cite:S-001}}` and `{{cell:P-001#integer@violations}}` (product, row key, column). Bare Arabic digits in prose are an error (`E-NUMBER`); write a number as a cell reference, or as `{{literal: 2}}` when it is not data.

## Team (`TEAM.yaml`) and plan (`PLAN.yaml`)

Every study has a team (`E-NO-TEAM` without one); `paperflow init --member <id>` writes `TEAM.yaml` with its first member. Every actor field (`drafted_by`, `search.by`, `assessment.by`, `innovation_waiver.by`, `verified.by`, `frozen_by`, `judged_by`, `collected_by`, `built_by`, `written_by`) and every assignee must be a member ID (`E-ACTOR`). There are no reserved actors: work done by an agent is recorded under the member who did it with the agent. The day of each act should fall in the member's period (`W-ACTOR-PERIOD`). A team shared by several studies lives outside them and each `STUDY.yaml` names it: `team: ../team/TEAM.yaml`.

```yaml
schema_version: "1.0"
name: neu-dataspark                     # optional
members:                                # names, roles and periods only: no e-mail addresses or accounts
  - {id: alice, name: Alice Zhang, role: driver, from: 2026-09-01}             # id: lower case, digits, hyphens
  - {id: bob, name: Bob Li, role: reviewer, from: 2026-09-01, to: 2027-06-30}  # to: last day in the team
ai_reviewers:                           # optional: AI reviewers for `paperflow paper ai-review`, never members or actors
  - {id: claude-skeptic, agent: claude, model: opus, effort: high, persona: skeptic, max: 3}
  - id: codex-referee                   # an ID of its own, not a member's (E-TEAM)
    name: Codex as the venue's referee
    agent: codex                        # claude | codex | copilot | antigravity | grok
    model: gpt-6.2-sol                  # optional, passed to the agent as it is
    effort: high                        # optional thinking effort, passed to the agent as it is
    persona: referee                    # referee | skeptic | methods | statistics | evidence | clarity
    brief: Judge it as a systems venue would.  # optional; a persona, a brief or both
```

An AI reviewer is a profile: one program may play several reviewers with different models, efforts, personas and briefs. It runs only when it is named (`paperflow paper ai-review run <paper> --reviewer <id>`) and sees only its own earlier comments (battle-test-paper Skill).

`PLAN.yaml` is optional until a hypothesis is being worked on. It says who is assigned a stage of a hypothesis and when it is planned. The current stage of every active hypothesis must have an assignee (`E-UNASSIGNED`). It is kept apart from the hypothesis so that reassigning work never changes a research record. Write it with `paperflow assign`:

```yaml
schema_version: "1.0"
assignments:      # one per hypothesis and stage; stage: innovation | questions | rule | data | products | verdict | report
  - {hypothesis: H-001, stage: rule, assignee: alice, start: 2027-01-04, due: 2027-01-08, started: 2027-01-05, note: "..."}
```

Who finished a stage, and when, is not written in the plan: `paperflow schedule` reads it from the records of that stage (`drafted_by` and `assessment.by` of the innovations, `drafted_by`/`drafted_at` of the questions, `frozen_by`/`frozen_at`, `collected_by`/`collected_at`, `built_by`/`built_at`, `judged_by`/`judged_at`, `written_by`/`written_at`). Whether a stage is overdue depends on today and is shown only by Paperflow Viewer.
