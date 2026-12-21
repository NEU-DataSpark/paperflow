# Paperflow decision log

Status: 2026-12-20. This records the decisions made so far, the changes to the research structure spec, and the open items. A copy of the draft spec is in [`spec/SPEC.md`](spec/SPEC.md) (v0.1, from `docs/research-structure/` in `aicr-asr-research`). Section numbers below refer to it.

"Decided" means the project owner said so explicitly. "Proposed" means it was suggested but not yet confirmed, and must be confirmed before implementation. "Implemented, to confirm" means the implementation had to fix a detail the spec leaves open and the project owner has not confirmed it yet. Sections 3.5 to 3.9 and the layout of the Skills in section 4 were all confirmed by the project owner. D29 to D34 and section 3.9 came from the review follow-ups, which the project owner approved (including the change of V6 in D30); the implementation details that section 3.9 had listed as "to confirm" were confirmed as well.

## 1. Scope

Paperflow is a repository made of a TypeScript command-line tool (the CLI) and a matching set of Skills. It supports the construction process of basic research.

**The CLI is the constraint gate and the structure-and-relationship manager of a research project.** It is responsible for:

- Folder structure: `init` creates the skeleton, `new` allocates an ID and writes a template, `retire` marks an object retired.
- Common definitions: the metadata schema of each object kind, exported as JSON Schema.
- Common queries: `get`, `ls`, `refs`, `used-by`, `trace`, `impact`, and the orphaned and stale objects reported by `status`.
- Link management: `link` and `unlink` add and remove reference edges between objects, and the CLI checks for dangling references and disallowed edges.
- Validation: `validate`, `verify`, `freeze`. It checks that the format is correct, the files are complete, references and hashes are consistent, and rules follow the constraints.

**The CLI is not responsible for:**

- How products are produced, or what format the data has. Both are left very free.
- **Judging whether a research conclusion holds.** Every step of the research chain is iterated by an LLM: the data comes from code written by an LLM, the intermediate research comes from an LLM analysing the raw data with that code, and the interface is assembled by an LLM from the intermediate research. Whether a conclusion holds is also judged by an LLM (or a person) and recorded in the agreed format. The CLI only checks that the record is complete and that the evidence it cites exists. It does not recompute the verdict and does not replace the judgment.

## 2. Decided

| # | Decision | Notes |
| --- | --- | --- |
| D1 | The CLI is written in TypeScript, with a matching set of Skills | |
| D2 | **The CLI does not build products** | Remove the `builder` field, `study build`, `study derive` and incremental builds from the spec (§8.1, §11, §15 step 3). The producer writes the product envelope itself; the CLI only validates it |
| D3 | **Data format is free** | The spec has three layers. The fixed core (directories, IDs, metadata, reference edges, hashes, status, `limits`) is validated strictly. The free payload (`raw/`, `derived/`, product output files) only has its path and hash registered. The optional convention (`kind`, `columns`, `key`, `{{cell:...}}`) is validated only when declared (columns exist, keys are unique, cited cells exist), and **is not used to compute conclusions** |
| D4 | Rendering moves out of Paperflow | A free data format cannot be rendered uniformly. The rendering rules in §9 become a contract for renderers, and rendering is implemented elsewhere |
| D5 | The runtime is Node, published to npm as `@neu-dataspark/paperflow`, and `npx @neu-dataspark/paperflow` is supported | `engines.node` in `package.json` is provisionally `>=22`, see Q2. The installed command is still `paperflow` (the `bin` name). See D20 |
| D6 | **No single-file binary (exe)** | Users are assumed to have a Node runtime. Distribution is only through npm and `npx`. (`vp pack --exe` was tried and works, but is not used) |
| D7 | pnpm is the package manager and Vite Plus (`vp`) is the build tool | Same as the other frontends in this monorepo. `packageManager` is pinned to `pnpm@12.16.1` |
| D8 | License Apache-2.0, copyright NEU DataSpark | Already in `LICENSE` and `NOTICE` |
| D9 | Formatting: no semicolons, `printWidth: 200` | The project owner's rule for all repositories. `fmt` ignores Markdown, JSON, YAML, SVG, lockfiles and `docs/spec/` |
| D10 | The example is in `paperflow-demo`; test fixtures are in this repository | The root of `paperflow-demo` is the root of the example study (associativity of addition; expected results in `expected/validate.yaml`), with no `studies/` subdirectory. Test fixtures with deliberate mistakes are in `paperflow/tests/fixtures/` (expected error codes in `tests/fixtures/EXPECTED.yaml`) |
| D11 | **Cell references use `@` between key and column** (was G1) | `{{cell:P-003#key@column}}`. Multi-part keys are joined with `\|`. A key may not contain `\|`, `@` or `}`. `paperflow-demo` already uses this. The `docs/spec/SPEC.md` copy keeps the old syntax; this document takes precedence |
| D12 | **The CLI does not compute or judge conclusions** (was §3.3) | The verdict of a hypothesis is judged by an LLM (or a person) and recorded in the hypothesis file in the format in 3.2. The CLI only validates the format, completeness and evidence references. The structured `tests` in `decision_rule` become a record of criteria registered in advance. The CLI does not evaluate them; it only checks that the products they cite exist (`E-RULE-TEST`) |
| D13 | **Freeze hash plus a `freeze` command** (was G2) | `decision_rule.frozen_sha256` is the SHA-256 of the `decision_rule` content, canonicalised with RFC 8785 (JCS), excluding `frozen_sha256` itself, `frozen_by` and `frozen_version` (D29). `frozen_at` is part of the hash. `paperflow freeze H-001` writes it. The validator recomputes it, and reports `E-RULE-FROZEN` when it differs and there is no `version` bump and no `changes` entry. How a frozen rule may be frozen again is D29 |
| D14 | **A hypothesis verdict has six values** (was G3) | One more than the five in the spec: `not_supported`, see 3.2. This is a vocabulary for records, not something the CLI computes |
| D15 | **G4 to G10 are adopted as a whole**, with G4 adjusted because of D12 | See 3.3 |
| D16 | **`verified` and freezing are open to LLMs** (was Q8) | The spec §14 restriction that models may not mark `verified` or freeze rules is not adopted. Both an LLM and a person may set a source's `verified` and freeze a decision rule, but the actor must be recorded: `verified.by` and `decision_rule.frozen_by` (the value is `llm` or a person's name). `frozen_by` does not take part in the D13 hash. A missing actor record is reported as `E-BY-MISSING`. A source without a `verified` record still gets `W-UNVERIFIED` |
| D17 | **The CLI generates a study overview and relationship graphs programmatically from existing data** | `paperflow readme` generates the overview `README.md`. `paperflow graph` generates the relationship graph of all objects (Mermaid, `.mmd`) or an SVG. They read only object metadata, never product contents, and the output is deterministic (objects sorted by ID, no timestamps), so the same input gives byte-identical output. See 3.4 |
| D18 | **The overview SVG is a product of the study and part of the report** | The overview diagram is registered as a product (`kind: study-overview`, `purpose: context`, `tests: []`, output role `image`) and the report section embeds it with `{product: P-002, as: image}`. So it has an envelope, `limits` and hashes like any other product, and it appears in the relationship graph. It is produced with `paperflow graph --format svg --out <file in the product>`. The CLI only writes the file; the producer writes the envelope (D2, G10). See 3.4 |
| D19 | **All repository content is in English** | Documentation, code, comments, commit messages, pull request text, CLI output and error messages, fixtures, and the demo. This is also written in `AGENTS.md` |
| D20 | **The npm package name is `@neu-dataspark/paperflow`** (was Q1) | Checked on public npm on 2026-12-20: the unscoped name `paperflow` is taken by an unrelated package (a PDF API). The scoped name is free. The project owner decided to use the scope `@neu-dataspark`. The scope is not registered yet, and the project owner will register it. `publishConfig.access` is `public` because scoped packages are private by default |
| D21 | **YAML library `yaml`, schema library `zod`** (was Q4) | `zod` exports JSON Schema for the common definitions in section 1 |
| D22 | **Minimum Node version is 22** (was Q2) | `engines.node` is `>=22` |
| D23 | **This repository is authoritative over the spec copy** (was Q5) | `docs/decisions.md` and the code take precedence. `docs/spec/SPEC.md` is background and is not kept in sync |
| D24 | **Cited PDFs and web snapshots are stored in the study repository when they can be; otherwise the source is a hyperlink** (was part of Q6) | The reference library does not restrict the metadata format (no required CSL-JSON or BibTeX). What a link-only source means for validation is open, see Q8 |
| D25 | **Skills do not name a CLI version** | Skills and the CLI are released together at the same version, so no mapping is needed |
| D26 | **Command-line parsing uses `commander`** (was Q3) | Chosen by the project owner. About 207 KB unpacked, no dependencies |
| D27 | **The command-line contract in 3.1 is confirmed** | `--json` output for Skills and CI, the exit codes, `registry.json` as a cache outside git, and `verify --offline`. `registry.json` is at `.paperflow/registry.json`, and `.paperflow/` is ignored by git |
| D28 | **A web source may be link-only** (was Q8) | A web source needs `url` and `accessed`; without either it is `E-SRC-WEB`. With no stored copy (`copy`) it is allowed, but reports `W-SRC-LINK-ONLY`. `E-QUOTE` is skipped for it, and it cannot be `verified` (`E-VERIFIED`), even by a person. This replaces the spec rule that a web source must have a snapshot |
| D29 | **A frozen rule can be frozen again only with a declared change** (closes a loophole found in review) | Before this, editing a frozen `decision_rule` and running `freeze` again made `E-RULE-FROZEN` disappear without a version bump, kept the old `frozen_at` (so `W-RULE-LATE` could never fire) and silently overwrote `frozen_by`. Now `freeze` records `frozen_version` next to `frozen_sha256` (it does not take part in the D13 hash, like `frozen_by`). When a hash already exists and the content changed, `freeze` exits 1 unless `decision_rule.version` is higher than `frozen_version` and `changes` has an entry with `version: <the new version>`. On success it writes `frozen_at` (an RFC 3339 timestamp in local time with its UTC offset, G5) so that `W-RULE-LATE` can fire. With unchanged content it refuses to change `frozen_by` (exit 1). See 3.9 |
| D30 | **A rule hash covers only `version`, `params` and `definitions`** (changes V6; approved by the owner) | The hash a product records for a rule, and that staleness compares, is the SHA-256 of the canonical JSON (RFC 8785, the same helper as D13) of `{definitions, params, version}`; a missing `params` or `definitions` counts as `{}`. `cites` and `changes` and every other field are excluded. Before this, adding a citation (`link <rule> <source>`) made every product `W-STALE` and every verdict `W-EVIDENCE-PARTIAL`. An envelope hash written with the old whole-file scheme is not accepted silently: see 3.9 |
| D31 | **`paperflow manifest` and `paperflow seal`** (realises G10) | `manifest <dataset-id>` writes the manifest of a dataset (files under `raw/` and `derived/`, their SHA-256 and sizes, and `dir_sha256` as `validate` expects). `seal <id>` fills in hash fields only: `outputs[].sha256`, `inputs[].sha256` and `rules[].sha256` of a product envelope (D30 scheme), and, for a source ID, `copy.sha256` and `copy.text_sha256`. Both read files and write hashes; they produce no content and invent no field (D2). Both support `--json` and are idempotent and deterministic. They replace `skills/paperflow/scripts/hashes.py`, so the Skills no longer need Python |
| D32 | **`W-SAME-ACTOR`** | One warning for a hypothesis when the same actor is recorded as `verified.by` of a source in its `basis`, as `decision_rule.frozen_by` and as `verdict.judged_by`. It only compares the three records and never evaluates a verdict (D12). See 3.9 |
| D33 | **The demo is a mandatory acceptance target in CI** | With `PAPERFLOW_REQUIRE_DEMO=1` the tests that use `paperflow-demo` fail when the demo is missing instead of skipping; the workflow of this repository sets it. Without the variable they still skip locally. `paperflow-demo` has its own workflow that builds the CLI and compares `validate`, `graph --check` and `readme --check` with `expected/` |
| D34 | **Small fixes from the review** | `verify` counts only the hashes that were compared and matched. Dates the CLI writes (`accessed`, a new rule's first `changes` entry) are the **local** calendar date, and tests build their dates from local components so they do not depend on the time zone. `editYaml`, `manifest` and `seal` write atomically (a temporary file in the same folder, then a rename), as the registry already did |

## 3. Specification details

### 3.1 Command-line contract (confirmed, D27)

Skills and CI both depend on it, so it is fixed first:

- Every command supports `--json`. Each issue has a stable code (`E-REF` and so on), an object ID and a file location.
- `paperflow validate [study-dir] --json` prints `{"issues": [{"code", "severity", "id", "file", "message"}]}`. `severity` is `error` or `warning`, `id` is the object ID (empty for the whole study), and issues are sorted by `code`, then `id`. Commands that read a study take an optional `[study-dir]` (default `.`). `tests/fixtures.test.ts` and `tests/demo.test.ts` depend on this shape.
- Exit codes: `0` no issues, `1` validation errors, `2` command-line usage error, `3` internal error or not implemented yet. Already in `src/exit-codes.ts`.
- `registry.json` is a cache at `.paperflow/registry.json` and is not in git. It is written atomically (write a temporary file, then rename).
- Offline mode: when `raw` is in external storage and not on this machine, `verify --offline` only checks the hashes recorded in git and clearly marks the result as "not checked".

### 3.2 Format of the hypothesis verdict (D12, D14)

A hypothesis file gains a `verdict`, written by whoever judged it (usually an LLM):

```yaml
verdict:
  status: supported      # untested | inconclusive | supported | refuted | mixed | not_supported
  judged_by: llm         # llm or a person's name
  judged_at: 2026-12-20
  evidence: [P-001]      # IDs of the products the judgment relies on
  reasons: "One or two sentences on why"
```

| Value | Meaning |
| --- | --- |
| `untested` | There is no evidence yet |
| `inconclusive` | There is evidence, but not enough to judge (product missing, stale, failed or partial, or too few samples) |
| `supported` | The evidence meets the support condition registered in advance |
| `refuted` | The evidence meets the refute condition registered in advance |
| `mixed` | Both the support and the refute condition are met, which means the rule is badly written and a person must handle it |
| `not_supported` | The evidence is sufficient, but neither the support nor the refute condition is met |

What the CLI checks:

- `E-VERDICT`: `status` is not in the table above; `reasons` is empty; `evidence` contains an ID that does not exist; `evidence` is empty for `supported`, `refuted`, `mixed` or `not_supported`.
- `W-EVIDENCE-PARTIAL`: a `supported` or `refuted` verdict cites a product whose status is not `ok`, or that is stale.
- `W-NO-VERDICT`: the hypothesis has a frozen decision rule but no `verdict`.

### 3.3 How the remaining gaps are handled (G4 to G10, adopted)

| # | Gap | Handling |
| --- | --- | --- |
| G4 | Where the evidence count of `min_evidence` comes from | Remove the field. The required sample size is written in the criteria text or in `tests` of the `decision_rule` as a record; the CLI does not evaluate it (D12). Already removed in `paperflow-demo` |
| G5 | `W-RULE-LATE` cannot tell the order of freezing and collecting on the same day | Dates may be written as RFC 3339 timestamps. With dates only, the same day does not count as "late" |
| G6 | What is hashed: file bytes or canonicalised content | Files are always hashed by bytes, which is simple and reproducible. Canonicalisation is used only for the rule content in D13. The cost is that a formatting change makes dependent objects stale |
| G7 | The CLI cannot recompute `code.sha256` and `params` in a product envelope | They are declared information. Only their format is checked, and they are not used to decide staleness |
| G8 | A data source has no suitable `role` in references | Add `data_source` |
| G9 | What counts as a "bare number" for `E-NUMBER` | Arabic digits in prose. Headings, IDs, code spans and `{{literal: ...}}` are exempt. Numerals written as words are not checked |
| G10 | Who writes the product envelope | The producer. `paperflow seal P-003` (D31) only reads the output files, datasets and rules and fills in the hash fields, and produces no content |

### 3.3a Changes to the source error codes (D28)

- `E-SRC-WEB`: a web source has no `url` or no `accessed` date (the spec also said "or no snapshot"; that part is dropped).
- `W-SRC-LINK-ONLY` (new): a source has no stored copy.
- `E-VERIFIED`: `verified.status` is `verified` and `by` is `llm-draft` or the source has no stored copy.

### 3.4 Overview, overview diagram and relationship graph (D17)

- `paperflow readme --out-dir <dir> [--check]` writes two files into the directory: `README.md` (the study overview, embedding the overview-diagram product) and `graph.mmd` (the complete relationship graph).
- `paperflow graph --format svg|mermaid [--out <file>]` writes only one of the graphs.
- Without `--out` or `--out-dir`, output goes to standard output (`readme` requires `--out-dir`). With `--check`, nothing is written; the output is compared with the existing files, and a difference gives exit code 1. This is for CI.
- The SVG is drawn by the CLI itself and needs no external renderer or browser. The layout has five columns from left to right: the **start** (sources), hypotheses, data, products, and the **result** (the report section). Hypothesis nodes are coloured by the recorded `verdict` and show its value. The result card on the right shows the report section title, its `opening`, which hypotheses it answers and the number of each verdict value. The study title is at the top and a colour legend for the verdict values is at the bottom.
- The SVG draws only the main lineage: hypothesis to source (`basis`), hypothesis to data (`data_needs`), product to data (`inputs`) and report to product (`uses`). Other references (rules, `expects`, `answers`) are only in the complete graph in `graph.mmd`.
- The overview `README.md` contains: the title and purpose, the overview diagram, the number of objects of each kind, and tables of hypotheses (with the recorded `verdict`), datasets, products, rules, sources and report sections.
- `graph.mmd` is a Mermaid flowchart with one group per object kind. Edges come from references: hypothesis to source (`basis`), data (`data_needs`) and product (`expects`); dataset to source (`cites`) and rule (`derive.rules`); product to data (`inputs`) and rule (`rules`); report section to hypothesis (`answers`) and product (`uses`). Declarations that are the inverse of each other (such as `data_needs` in a hypothesis and `serves` in a dataset) give a single edge.
- The output is deterministic: objects are sorted by ID, there are no timestamps, and the same input gives byte-identical output. In the SVG, titles are wrapped to the node width and broken at word boundaries (CJK characters are estimated at 12 px and Latin characters at 6.6 px), and truncated with an ellipsis beyond the line limit. In `graph.mmd`, a node label is the ID plus the title, with the title truncated at 20 characters.
- The generated text (headings, table headers, column names in the diagram) is always English and does not change with the study's `language`. Object titles are written as they are.
- It reads only object metadata, never product contents.
- **The overview diagram is a product of the study (D18).** It is a product of `kind: study-overview` whose file is `products/<ID>/overview.svg`. The report section references it, so it appears in the README and in the report. `paperflow readme` finds this product (at most one) and embeds the image in the README with a relative path. Without such a product, the README has no picture.
- **Avoiding a cycle.** The diagram does not draw this product or anything that only references it. The rule: the product column of the SVG draws only products with a non-empty `tests` (products that provide evidence for a hypothesis). A product with `purpose: context` is not drawn, so the content of the diagram does not depend on itself. The complete graph in `graph.mmd` draws all products.
- **Freshness.** This product has no `inputs` (its input is the whole study). `paperflow graph --check` regenerates the diagram and compares it byte by byte with the product file; a difference gives exit code 1. `validate` does not regenerate it.
- Expected results: `paperflow-demo/products/P-002/overview.svg` is itself the expected diagram, and `paperflow-demo/expected/` holds `README.md` and `graph.mmd` (the validation result is in `validate.yaml`). They were produced by a throwaway script following the rules above. The real implementation must reproduce them byte by byte.

### 3.5 Validation details fixed by the implementation (confirmed)

These are details the spec and the decisions above leave open. They were fixed while implementing `validate` (steps 1 to 4), are covered by the fixtures and the demo, and were confirmed by the project owner.

| # | Detail | Fixed as |
| --- | --- | --- |
| V1 | What "in use" means for `W-UNVERIFIED` | A source is "in use" when a hypothesis `basis` or a `{{cite:...}}` in report text relies on it. A source only listed in a dataset's `method.cites` or a rule's `cites` does not warn. `valid-minimal` and the demo both need this reading |
| V2 | `W-SRC-LINK-ONLY` | Only for `type: web` sources without a stored copy. Other source types without a copy do not warn, but still cannot be `verified` (`E-VERIFIED`) |
| V3 | `E-RULE-FROZEN` without version history (extended by D29) | The CLI has no git history to compare with, so `validate` reports the error when the recomputed hash differs from `frozen_sha256`, when a registered hypothesis has no `frozen_sha256`, when a frozen rule has no `changes` entry, or when `frozen_version` differs from the rule's `version` while the hash matches (it was edited by hand). The last frozen version is recorded as `frozen_version`, so `freeze` can enforce the rest: a changed rule is frozen again only with a higher `version` and a `changes` entry with that `version` (D29). Merely running `freeze` no longer makes the error go away |
| V4 | `E-HASH-OUT` (new code) | A product output file is missing, or its SHA-256 differs from the one recorded in `product.json`. A stale product is a different thing (`W-STALE`): its inputs or rules changed, not its outputs |
| V5 | `E-VERDICT` also covers a missing `judged_by` | The format in 3.2 lists it. `E-BY-MISSING` stays for `verified.by` and `frozen_by` (D16) |
| V6 | What makes a product stale (rule hash narrowed by D30) | An input hash in `product.json` differs from the `dir_sha256` of that dataset's manifest; a rule's `version` differs from the one recorded; the rule hash (D30: `version`, `params`, `definitions` only) differs from the one recorded; a rule declared as `name@version` in `products.yaml` is at another version; the inputs declared in `products.yaml` differ from the ones in `product.json`. The `cites` and `changes` of a rule, the product `params` and the code hashes are not used (G7). The first version of V6 hashed the whole rule file |
| V7 | `E-LIMITS` | An empty `limits` is an error only when a report section uses the product, as in the spec |
| V8 | `W-ORPHAN-H` | The hypothesis expects no product, or none of them has a `product.json` yet |
| V9 | Files in external storage | If `raw.storage` is `external` and a file listed in a manifest is not on this machine, `validate` does not report it. The other hash checks still run |
| V10 | The registry | `validate` writes `.paperflow/registry.json` unless `--no-registry` is given. It has no timestamp and the same study gives the same bytes. `.paperflow/` is ignored by git in both repositories |

### 3.6 Overview details fixed by the implementation (confirmed)

Fixed while implementing `readme` and `graph`. The layout rules of the SVG were read from `paperflow-demo/products/P-002/overview.svg` and `expected/`, which the output matches byte for byte. The details below are what that one example does not decide.

| # | Detail | Fixed as |
| --- | --- | --- |
| O1 | Link to the overview image in `README.md` | A true relative path when `--out-dir` is inside the study. When it is outside (as in the tests, which write to a temporary folder), the link is `../` plus the path from the study root, which assumes the folder will be placed directly under the root, like `expected/` |
| O2 | The "Cited by" column of the Sources table | Lists the hypotheses whose `basis` uses the source. `{{cite:...}}` in report text and `cites` of datasets and rules are not listed, because `expected/README.md` lists only hypotheses even though the report cites all three sources |
| O3 | A hypothesis without a recorded verdict | Shown as `-` in the README and drawn in the `untested` colour in the diagram. An unknown status is drawn in the `untested` colour with its own text |
| O4 | The verdict counts on the report card | Sorted alphabetically by status (`1 refuted · 4 supported`) |
| O5 | Folded declarations in `graph.mmd` | The inverse pairs give one edge: `serves` and `data_needs` (`needs`), a product's `tests` and a hypothesis's `expects` and decision-rule tests (`expects`), `report_slot` and `answers` (`answers`). `{{cite:...}}` in text and the `cites` of rules draw no edge, as in `expected/graph.mmd`. A dataset's `cites` is drawn as `cites` |
| O6 | Sizes in the SVG | A node is 72 px high on a 86 px row. Columns are 176, 232, 196, 176 and 244 px wide with 56 px gaps. Text is wrapped to the node width minus 20 px (the report card: minus 28 px). Title lines per node: 3 for hypotheses and 2 for the others. A report card is as tall as a whole number of rows. Columns are centred on the tallest column |
| O7 | Known limit | The `Answers ...` line on the report card is not wrapped, so a section that answers many hypotheses runs past the card edge, as it already does in the example |
| O8 | An empty table in the README | Printed as `None.` |
| O9 | `--check` | `graph --check` compares with `--out`, or else with the image of the `study-overview` product (svg only). `readme --check` compares both files in `--out-dir`. A missing file counts as different. Neither writes anything |

### 3.7 Query commands (confirmed)

| # | Detail | Fixed as |
| --- | --- | --- |
| Q-a | Kind order and sorting | Output lists objects by kind (source, hypothesis, dataset, rule, product, section) and then by ID. Rules are addressed by their name |
| Q-b | `refs` and `used-by` | `refs <id>` lists the references declared by the object, `used-by <id>` the references that point to it. Both show the relation (`basis`, `expects`, `data_needs`, `inputs` and so on) and the kind of the other end. Inverse declarations are not folded here: every declaration is listed |
| Q-c | `trace` | Everything the object relies on, directly or not, by number of references. A hypothesis relies on its sources, data and the products that are evidence for it; a product on its data and rules; a section on what it uses and answers. A product is also traced to the hypotheses it tests. The target may be a cell reference `P-001#key@column`, which also prints the value read from the data table (read only, nothing is computed) |
| Q-d | `impact` | The reverse of the dependencies above: everything that relies on the object. A change to a rule reaches the datasets and products that use it, the hypotheses they support and the report sections that answer them |
| Q-e | Exit codes | An ID or cell that does not exist, or an unknown `--kind`, is a usage error (2). A folder that is not a study is 1. `status` exits 1 when `validate` would |
| Q-f | `status` | Recorded verdicts, stale products, and the warnings about objects that need attention (stale, orphaned, unused, unverified, link-only, no verdict, partial evidence, late rule, same actor). It computes no verdict |

### 3.8 Editing commands (confirmed)

Two points were decided by the project owner: `link` and `unlink` edit only the target field and keep everything else (comments, layout) as it is, and an object that has no status marker may get a new `status: retired`.

| # | Detail | Fixed as |
| --- | --- | --- |
| E-a | Which side is edited | A link is written only on the side that declares it (see the table below). The inverse is never written, so `validate` treats the two ends of a relation as one (for example `W-ORPHAN-D` counts `data_needs` in a hypothesis). A duplicate link is a no-op, and a link to a rule whose version changed updates the version |
| E-b | Link pairs | hypothesis to source (`basis`, needs `--role`), dataset (`data_needs`), product (`expects`), section (`report_slot`, one value); dataset to hypothesis (`serves`), source (`method.cites`), rule (`derive.rules`, as `name@version`); rule to source (`cites`); product to hypothesis (`tests`), dataset (`inputs`), rule (`rules`); section to hypothesis (`answers`), product (`uses`). Any other pair is a usage error (2) |
| E-c | YAML editing | Files are edited with the `yaml` document API, which keeps comments and layout. `unlink` after `link` restores the file byte for byte |
| E-d | Products after `link` | Linking a product changes its declared lineage only. A product that has been built becomes stale until the producer rebuilds it, and `link` prints a note saying so. A product with no envelope yet gets no note |
| E-e | `retire` | Sets `lifecycle: retired` on a hypothesis and `status: retired` on every other object, adding the marker when it is missing. `--superseded-by` must name an object of the same kind. Nothing is deleted and no new warning code is added. Retired products and sections are skipped by `W-ORPHAN-P` and `W-UNUSED-SECTION`. The command lists the objects that still refer to the retired one (`stillUsedBy`) |
| E-f | `freeze` (extended by D29) | Requires `--by`. Writes `frozen_sha256` after `frozen_at`, `frozen_by` after it and `frozen_version` after that. Freezing a draft makes it registered with `registered_at` equal to `frozen_at`. A rule already frozen with the same content is left unchanged; `freeze` then only fills in a missing `frozen_by` or `frozen_version`, and exits 1 when `--by` differs from the recorded `frozen_by`. A changed rule is refused (exit 1) without a higher `version` and a `changes` entry for it, and otherwise gets a new `frozen_at` |
| E-g | `init` | Creates `STUDY.yaml`, an empty `products/products.yaml`, the three `presentation/` files, `.gitkeep` files and a `.gitignore` containing `.paperflow/`. An existing study is exit code 1 |
| E-h | `new` and IDs | The next ID is the highest one ever used plus one, counting loaded objects and folder or file names, so a retired ID is never reused. Report sections are `R-1`, `R-2` (not padded), the other kinds are padded to three digits. A new dataset gets an empty manifest. A new product gets a registry entry only, no envelope, because the producer writes it |
| E-i | `verify` | Runs only the hash checks (`E-HASH-DATA`, `E-HASH-SRC`, `E-HASH-OUT`). A file kept in external storage and missing locally is an error, or is reported as not checked with `--offline`. `checked` counts only hashes that were compared and matched (D34) |
| E-j | Exit codes | An unknown ID or an impossible link is 2. `verify` exits 1 when a hash differs. `freeze`, `manifest` and `seal` exit 1 when they refuse (see D29, D31) |

### 3.9 Review follow-ups (implemented and confirmed)

**Freezing again (D29).**

| # | Detail | Fixed as |
| --- | --- | --- |
| F-a | What "a `changes` entry for it" means | A hypothesis `changes` entry has an optional `version`. A re-freeze needs an entry whose `version` equals the new `decision_rule.version`. The first entry of a rule needs none. (Confirmed. The spec's `changes` entries had no version field; this adds an optional one) |
| F-b | Rules frozen before `frozen_version` existed | If the content is unchanged, `freeze` backfills `frozen_version` from `version` (the hash covers `version`, so it is known). If the content has changed, the last frozen version is unknown and `freeze` refuses until the frozen content is restored and `freeze` has recorded it. (Confirmed: strict, no guessing) |
| F-c | Timestamp | A re-freeze writes `frozen_at` as an RFC 3339 timestamp in local time with the UTC offset, for example `2026-12-20T09:03:22-05:00`, so its first ten characters are the local date that G5 compares. It is written into the hypothesis file and is not printed by the text output. It is the only value the CLI writes that depends on the clock; the first freeze keeps the `frozen_at` the author wrote. (Confirmed: local time with an offset, not `Z`) |
| F-d | `frozen_at` and the hash | `frozen_at` stays inside the D13 hash, so a changed date is itself a change of the rule. After a re-freeze the hash is computed over the new `frozen_at` |
| F-e | `frozen_by` | `freeze --by X` on an unchanged rule frozen by `Y` exits 1. A legitimate re-freeze (changed content, higher version, `changes` entry) records the new `--by`. A missing `frozen_by` is filled in |

**The rule hash (D30).** The scheme replaces the whole-file hash, so envelopes written before it hold a hash that no longer matches. `validate` recognises that case: the recorded hash equals the SHA-256 of the unchanged rule file. It reports `W-STALE` once per product with the message "the recorded hash uses the old whole-file hash scheme; run `paperflow seal <ID>`". It never accepts the old hash silently, and nothing is migrated automatically; `paperflow seal` records the new hash and the warning is gone. If the rule file also changed, the old hash cannot be told apart from any other mismatch and the normal message "changed without a version bump" is given. `paperflow-demo` and the fixtures were re-sealed with the new scheme.

**`manifest` and `seal` (D31).**

| # | Detail | Fixed as |
| --- | --- | --- |
| S-a | `manifest` content | Files under `raw/` and `derived/` (also nested), sorted by path, each with `path`, `sha256` and `bytes`; `schema_version` is `1.0`. Other files of the dataset folder (`dataset.yaml`, `method.md`, `runs.csv`) are not listed. The output of the old Python script was byte-identical, and so is this one for the five demo datasets |
| S-b | External storage | A dataset with `raw.storage: external` whose manifest lists files that are not on this machine is not rewritten (exit 1), so files are never silently dropped |
| S-c | `seal` on a product | Reads `products/<ID>/product.json` as plain JSON (not through the schema, so a missing `sha256` can be added), sets `inputs[].sha256` to the `dir_sha256` of the dataset's manifest, `rules[].sha256` to the D30 hash and `outputs[].sha256` to the SHA-256 of the file. Nothing is written when anything is wrong: a missing dataset, manifest, rule or output file, an output path outside the product folder, or a recorded rule `version` that is not the rule's current version (the producer must rebuild first). The envelope is rewritten as JSON with two-space indentation only when a hash changes |
| S-d | `seal` on a source (confirmed) | `seal S-001` fills in `copy.sha256` and `copy.text_sha256` of a stored copy. The spec text for G10 names only products, but the Skills have no other way to hash stored copies without a second tool, so the same command covers them. It edits the YAML in place and keeps comments |

**`W-SAME-ACTOR` (D32).**

| # | Detail | Fixed as |
| --- | --- | --- |
| A-a | Which sources count | Sources in the `basis` of the hypothesis whose `verified.status` is `verified` and whose `verified.by` is set. (Confirmed: a `stale` or `unverified` record does not count as verifying) |
| A-b | How actors are compared | After trimming spaces and ignoring case. `llm` and `LLM` are the same actor; `llm` and `llm-draft` are not |
| A-c | When it applies | `decision_rule.frozen_by` and `verdict.judged_by` must both be recorded and equal the verifier of at least one such source. One warning per hypothesis, naming the sources. Missing records are reported by their own codes (`E-BY-MISSING`, `E-VERDICT`), not here |
| A-d | In the demo | The three demo sources are not verified, so the demo does not trigger it and `expected/validate.yaml` is unchanged |

## 4. Skills

Every step of the research chain is iterated by an LLM, so Skills are the main way in. They guide the LLM to produce objects in the agreed structure, run `paperflow validate --json` in a loop and fix the reported issues until it passes.

### Layout (confirmed)

The Skills live in `skills/paperflow/`, which follows the layout of `hpc-operator` in DataSpark-Skills: one parent Skill that routes, and sub-Skills in nested folders, each with its own `SKILL.md`. Shared material is inside the parent folder so that every link stays inside the Skill.

| Path | Content |
| --- | --- |
| `skills/paperflow/SKILL.md` | What Paperflow is, the CLI table, the validate loop, the order of work, the hard rules |
| `register-source/` | Register a reference: stored copy, hashes, verbatim quotes, the `verified` record |
| `draft-hypothesis/` | Draft a hypothesis and its decision rule, link basis, data and products, freeze before the data |
| `design-product/` | Datasets and manifests, rules, product lineage, columns, limits, the envelope after the build |
| `write-section/` | Report text where every number is `{{cell:...}}` and every claim `{{cite:...}}` |
| `judge-hypothesis/` | Read the frozen rule against the product values and record the verdict (the CLI never judges) |
| `read-status/` | `status`, `ls`, `get`, `refs`, `used-by`, `trace`, `impact`, `readme`, `graph`, `verify` |
| `migrate/` | Bring an existing project in without backdating or inventing anything |
| `references/study-layout.md`, `references/issues.md` | Fields of every object; cause and fix for every issue code |

Skills do not name a CLI version (D25). `tests/skills.test.ts` checks that every Skill has a valid front matter, that its links resolve, that it is in English and that every `paperflow <command>` it mentions exists. It also checks that no Skill needs Python, and replays the acceptance of step 7: a study built from an empty folder by the commands and edits the Skills describe (hashes come from `paperflow manifest` and `paperflow seal`), which must give no errors and no warnings. The replay always runs: it no longer depends on `python3`.

One rule changed while doing the acceptance run: `W-ORPHAN-D` no longer fires for a dataset that a hypothesis lists in `data_needs`, because `serves` and `data_needs` are two ends of the same relation and `link` writes only one end (3.8, E-a).

## 5. Open questions

| # | Item | Notes |
| --- | --- | --- |
| Q1 | ~~npm package name~~ | Resolved by D20. Still to do: the project owner registers the `@neu-dataspark` scope (npm organisation) before the first publish |
| Q2 | ~~Minimum Node version~~ | Resolved by D22 |
| Q3 | ~~Command-line argument parsing~~ | Resolved by D26 |
| Q4 | ~~YAML library and schema library~~ | Resolved by D21 |
| Q5 | ~~Ownership of the spec copy~~ | Resolved by D23 |
| Q6 | The other open items in spec §17 | Storage and metadata format are decided (D24). Still open: where the root directory lives, the numbering range, privacy. Language is covered by D19 |
| Q8 | ~~Link-only sources~~ | Resolved by D28 |
| Q9 | ~~Binding the Skills to a Skill Kit~~ | Out of scope for this repository: the project owner handles how the Skills are published. `.hagicode/project.yaml` is not changed here |
| Q7 | Intranet npm mirror | `pnpm install` could not reach the intranet mirror `truenas.local` from the sandbox, so the skeleton's dependencies were installed from public npm. The lockfile contains no mirror address (checked). On a machine that can reach the intranet mirror, `pnpm install --frozen-lockfile` should reproduce it, but this has not been verified |
| Q10 | Checkout of `paperflow` in the demo workflow | `paperflow-demo/.github/workflows/ci.yml` checks out `NEU-DataSpark/paperflow` without a token (D33). This works only while that repository is public. The workflow has been run step by step locally but not yet on GitHub. If the repository is private, a token or a deploy key must be added |

## 6. Implementation order

Adjusted from spec §15. Each step is accepted against the example in `paperflow-demo` and the fixtures in `tests/fixtures/` (all fixture names in the table are under `tests/fixtures/`):

| Step | Content | Acceptance |
| --- | --- | --- |
| 0 | Skeleton (done): `vp` toolchain, `--help`, `--version`, exit-code contract, tests | `pnpm typecheck`, `pnpm test`, `pnpm check` and `pnpm build` pass |
| 1 (done) | Scan all objects, write `registry.json`, report duplicate IDs, dangling references and disallowed edges | `tests/fixtures/e-ref-dangling`, `e-ref-kind-bad-edge` and `e-id-dup` give the matching error codes |
| 2 (done) | Reference library and data manifest: hash checks, web snapshots, quote matching | `e-src-web-no-accessed`, `w-src-link-only`, `e-verified-link-only`, `e-hash-data-mismatch`; the three web sources in `paperflow-demo` pass |
| 3 (done) | Product envelope validation: `limits`, `status`, stale detection | `e-limits-missing`, `e-status-note-missing`, `w-stale-rule-changed` |
| 4 (validation done) | Hypotheses: freeze hash, `freeze`, verdict record validation. The `freeze` command itself is built in step 6 | The five verdict records in `paperflow-demo` are complete; `e-rule-frozen-changed`, `e-verdict-invalid`, `w-evidence-partial` |
| 5 (done) | Query commands: `get`, `ls`, `refs`, `used-by`, `trace`, `impact`, plus `status`, `readme` and `graph` | A number in the report can be traced to its product, data, rule, hypothesis and references. The output of `readme` and `graph` (`README.md`, `graph.mmd`, and the overview diagram from `graph --format svg`) is byte-identical to `expected/` and `products/P-002/overview.svg` in `paperflow-demo` |
| 6 (done) | `link`/`unlink`, `new`, `init`, `retire`, `freeze`, `verify` | `validate` still passes after changing a reference |
| 7 (done) | Skills | Using the Skills, build from scratch in an empty directory a small study that passes `validate` |

| 8 (done) | Review follow-ups: D29 (re-freeze), D30 (rule hash), D31 (`manifest`, `seal`, no Python), D32 (`W-SAME-ACTOR`), D33 (mandatory demo in CI), D34 (small fixes) | `pnpm check`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass with `PAPERFLOW_REQUIRE_DEMO=1` and the demo next to this repository, nothing skipped; `validate`, `graph --check` and `readme --check` against `paperflow-demo` match `expected/` |

`valid-minimal` must keep passing at every step.

## 7. Conventions

- Everything in this repository is in English: documentation, code, comments, commit messages, pull request text, CLI output and error messages, and fixtures (D19). `AGENTS.md` states this for agents.
- `paperflow-demo` is also entirely in English (README, object files, report text, expected results).
- Commit inside the child repository. Do not commit the contents of `repos/` to the root repository.
