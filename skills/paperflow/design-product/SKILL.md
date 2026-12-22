---
name: design-product
description: Design and record datasets and products in a paperflow study - write a dataset method and manifest with hashes, declare a product's lineage (inputs, rules, hypotheses tested), define its columns and key, write honest limits, and write the product envelope after it is built. Use when the user wants a table, statistic, chart or matrix in a study, adds or changes data or a rule, or when validate reports W-STALE, E-HASH-DATA, E-HASH-OUT, E-KIND, E-COLUMNS, E-KEY, E-CHART, E-LIMITS, E-STATUS-NOTE or W-ORPHAN-P.
---

# Design a dataset and a product

Paperflow does not build products. You build them with whatever tools the study uses (a script, a notebook, a query) and then **record** them so the tool can check structure, hashes and links. The order is: design, declare, build, record, validate.

## 1. Dataset

1. `paperflow new dataset --title "<what it holds>"` creates `data/D-00N/` with `dataset.yaml`, `method.md`, `runs.csv`, an empty `manifest.json`. It does **not** create `raw/` or `derived/`: make them yourself (`mkdir data/D-00N/raw data/D-00N/derived`) before step 3.
2. Write `method.md` (how the data is collected or derived, so someone else could repeat it) and fill `method.collect`, `method.params`, `collected_at`. Link the references behind the method: `paperflow link D-00N S-00M`. **Keep the script that collects or derives the data inside the study** (for example `tools/` at the study root, as in `paperflow-demo`), name it in `method.collect` and `derive.command`, and record its commit or hash in the product's `code`. A script that lives outside the study cannot be rerun by a Reader, so the data is then not repeatable from the study alone; if that is unavoidable, say so in `method.md` and in the product's `limits`.
3. Put source files in `raw/` (never edited afterwards) and derived files in `derived/`. Describe each derived table in `tables` (`name`, `file`, `key`, `columns` with `name`, `type`, `role`, `unit`).
4. Link it from the questions that need it: `paperflow link Q-00K D-00N` (see [draft-questions](../draft-questions/SKILL.md)). If it is derived from another dataset (for example two studies on the same raw recordings), record that: `paperflow link D-00N D-00M` writes `derived_from`. If it is derived with a rule, link it: `paperflow link D-00N <rule-name>` (writes `name@version`).
5. Write the manifest: `paperflow manifest D-00N`. It lists every file under `raw/` and `derived/` with its SHA-256 and writes `dir_sha256`. Rerun it after **any** change under `raw/` or `derived/`, then rebuild and re-seal the products that use the dataset.

## 2. Rule

`paperflow new rule --name <name>` creates `rules/<name>.yaml`. **Reuse a rule only when its definitions are exactly what the new work needs.** A rule named for another question (for example the one that defines "associative" violations) must not be reused to test a different law: create a new rule instead. Before reusing or changing a shared rule, run `paperflow impact <rule-name>`. A rule holds the definitions and parameters that decide how things are counted or compared (what counts as a violation, tolerance, seeds). Put anything that changes a result there rather than in code comments. Changing a rule: bump `version`, add a `changes` entry with the reason. Products built with the old version become stale (`W-STALE`).

## 3. Product design (before building)

1. `paperflow new product --kind <stat|table|chart|matrix|text>` adds an entry to `products/products.yaml`.
2. Declare the lineage with links: `paperflow link P-00J D-00N` (inputs), `paperflow link P-00J <rule-name>` (rules), `paperflow link P-00J Q-00N` (each question it answers; a product that combines several questions links all of them), `paperflow link P-00J H-00K` (hypotheses it tests). The hypothesis side is recorded separately (`paperflow link H-00K P-00J`, its expected product, see `draft-hypothesis`): **record both sides**, because nothing cross-checks them and one side alone leaves the other empty. Repeat the same hypothesis IDs in the envelope's `tests`. A product that tests nothing and is not `purpose: context` raises `W-ORPHAN-P`.
3. Decide the table: one row per entity, a `key` made of columns whose values are unique and contain none of `|`, `@`, `}`, and `columns` with `name`, `type` (`string`, `int`, `float`, `bool`, `date`), `role` (`key`, `measure`, `label`, ...), optional `unit`, `format`, `label`. Decision-rule tests and report `{{cell:...}}` references use exactly these names.
4. Decide the analysis and the charts with [analyze-data](../analyze-data/SKILL.md): which columns hold the estimate, its interval and the effect size, and which `charts` the envelope declares. Do not stop at a table of means: a viewer draws only what the envelope declares, and without `charts` it falls back to a plain chart per column.
5. Write the **limits** now: what the product cannot show (sample, approximations, controls, missing cases). `{text, severity: info|warn}`. A product used by a report section without limits is `E-LIMITS`.

## 4. Build, then record

Build the output (for a table, `products/P-00J/data.csv` with a header equal to the declared column names). Then write `products/P-00J/product.json` with the fields in `../references/study-layout.md`, **leaving every `sha256` empty (`""`)**, and run `paperflow seal P-00J`. It fills in only the hashes:

- `inputs[].sha256` = the `dir_sha256` of each dataset manifest.
- `rules[].sha256` = the hash of the rule's `version`, `params` and `definitions` (not of the whole file), next to the `version` you record. `seal` refuses when the recorded `version` is not the rule's current version.
- `outputs[]` = `{role, path, sha256}`, the SHA-256 of each output file; a `table`, `stat`, `matrix` or `chart` needs role `data`, a `chart` also `chart` (or `charts` declared in the envelope), a `text` product role `text`.
- `charts` (optional) are written by you with the rest of the envelope; `seal` does not touch them. A `chart` product may declare `charts` instead of a drawn `chart` output. `validate` checks them (`E-CHART`).
- `status`: `ok`, `partial`, `failed` or `not_computed`. Anything other than `ok` needs a non-empty `status_note` saying why.
- `built_at`, `code` (script path, commit, hash) and `params` are declared information; paperflow checks their shape only.

If the build failed or is incomplete, record that (`status: failed`, with the reason). Do not leave a stale envelope pretending to be current.

## 5. Validate

`paperflow validate --json`. `W-STALE` names why a product no longer matches its data or rule: rebuild it, update the recorded rule `version` if it changed, and run `paperflow seal P-00J` again. Only `version`, `params` and `definitions` of a rule make products stale; adding a citation (`cites`) or a `changes` entry does not. `paperflow impact D-00N` or `paperflow impact <rule-name>` lists what a change reaches before you make it.
