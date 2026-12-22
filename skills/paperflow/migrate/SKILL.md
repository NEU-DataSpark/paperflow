---
name: migrate
description: Bring an existing research project - notes, a reference list, scripts and result files, a draft report - into the paperflow study structure without losing or inventing anything, in small validated steps. Use when the user has an existing project, bibliography, data folder or report and wants it organised as a paperflow study, or asks to adopt, import or convert a project.
---

# Migrate an existing project

The goal is a study folder that passes `paperflow validate` and tells the truth about the original: what was registered in advance and what was not, what was checked and what was not. Migration must never make an old result look more rigorous than it was.

## Principles

- **Copy, never move or edit originals.** Work in a new study folder (or a new branch); the original files stay where they are.
- **Record what happened, not what should have.** A hypothesis written after the data is registered with `drafted_by` and a `changes` entry saying it was written afterwards, and its rule gets a `frozen_at` of the real date; `W-RULE-LATE` will show it. Never backdate.
- **Do not invent.** Missing details stay missing: a source without a quote is allowed; a verdict without evidence is not.
- Validate after every step, and stop to ask the user when the original is ambiguous.

## Steps

1. **Inventory** the original: references, questions or claims, datasets and raw files, scripts, result tables and figures, the report text. Tell the user what you found and what you will treat as what.
2. `paperflow init <dir> --name <name> --title "<title>" --purpose "<one sentence>"`, keeping the study folder as its own git repository.
3. **Sources.** Register every reference that the work actually cites (`register-source`). Keep stored copies only where the license allows. Mark them `unverified` with `by: <member>` (the member you work for) unless someone actually read them.
4. **Datasets.** For each data folder, `paperflow new dataset`, copy the files into `raw/` and `derived/`, describe the method, write the manifest (`paperflow manifest D-00N`).
5. **Rules.** Move definitions and thresholds that decide results out of code and prose into `paperflow new rule` files, with `changes` entries. Record the version the existing results were built with.
6. **Hypotheses and questions.** For each claim the original tests, `draft-hypothesis`. Split each claim into the separate studies the original actually ran (`draft-questions`) and ask the user whether that split is right; link each question to the data it used. Be explicit that the rule was formalised after the fact. Do not freeze a rule you made up to match a result; if the original had no criteria, say so in `changes` and let the verdict be `inconclusive` or `not_supported` as the rule honestly allows.
7. **Products.** For each result table or figure, `design-product`: declare lineage, copy the output into `products/P-00N/`, write the envelope with empty hashes and run `paperflow seal P-00N`. If you cannot rebuild a product, record that in `status_note` and the `limits`; do not claim it was built from the data by the recorded rule.
8. **Report.** Convert the draft report with `write-section`: numbers become cell references; text that cites a source becomes `{{cite:...}}`. A number that has no product behind it needs a product first.
9. **Verdicts** only when the user asks and the evidence is there (`judge-hypothesis`).
10. `paperflow validate --json`, `paperflow verify`, `paperflow status`, `paperflow readme --out-dir <dir>`. Give the user the remaining warnings as an honest list of gaps in the original.
