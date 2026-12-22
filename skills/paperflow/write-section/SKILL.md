---
name: write-section
description: Write a report section in a paperflow study so that every number is a reference to a product cell and every claim cites a registered source - create the section, link the hypotheses it answers and the products it uses, write the prose with cell and cite references, and check it. Use when the user wants the results, a summary, a report or a page written from a study, or when validate reports E-NUMBER, E-KEY, E-CHART, E-REF for a text block, E-LIMITS or W-UNUSED-SECTION.
---

# Write a report section

A report section is prose over products. **No number is typed by hand.** A number in the prose is a reference to a cell of a product, so it can be traced to its data, rule, hypothesis and sources with `paperflow trace`, and it changes when the product is rebuilt.

## Steps

1. `paperflow new section --title "<what the section answers>"` adds `R-N` to `presentation/report.yaml`.
2. Link what it answers and uses: `paperflow link R-N H-00K` (answers) and `paperflow link R-N P-00J` (uses). Every product the section shows must have `limits` (`E-LIMITS`).
3. Write `opening`: one sentence with the answer, no digits (write a number as a cell reference or `{{literal: n}}` even here if you need one).
4. Add `blocks` in the order they appear: `{product: P-00J, as: table}` (also `image`, `chart`), `{product: P-00J, as: chart, chart: <id>}` for one chart the product declares in `charts`, and `{text: "text.md#r-n"}`. Show the chart that answers the question, not every chart; the analysis behind it is in [analyze-data](../analyze-data/SKILL.md).
5. Write the prose in `presentation/text.md` under a heading whose slug equals the anchor (`## r-1` for `R-1`, case-insensitive):
   - A number from data: `{{cell:P-001#integer@violations}}` (product, row key value, column name). The key value and the column must exist (`E-KEY`); formatting follows the column's `format`.
   - An estimate with its uncertainty: cite the estimate and both bounds as cells (`{{cell:P-001#1.5@wer}}`, `{{cell:P-001#1.5@wer_low}}` to `{{cell:P-001#1.5@wer_high}}`) and say what the interval is, as the chart's `interval` does.
   - A reference: `{{cite:S-001}}`. Cite only registered sources; an unverified one shows up as `W-UNVERIFIED`.
   - A number that is not data (a year, "two groups"): `{{literal: 2}}`. Use it sparingly; if the number could be computed from a product, make it a cell.
   - IDs such as `H-001` and `P-001`, headings and code spans are exempt from the bare-number check.
6. State the limits in the prose, from the products' `limits`: say what a result does **not** show. Do not turn a "no counterexample found" into "proved". Keep the wording consistent with the recorded verdicts (`paperflow status`).
7. `paperflow validate --json`. `E-NUMBER` names the bare number. Then trace a few cells: `paperflow trace P-001#integer@violations` prints the value and the chain back to data, rules, hypotheses and sources; the value must match what the prose claims.

## Do not

- Do not copy a value out of a CSV into the text. If the cell you need does not exist, add a column to the product and rebuild it.
- Do not describe a verdict the hypothesis does not record. Judge first (`judge-hypothesis`), then write.
- Do not hide a failed, partial or stale product: say so in the text, or rebuild it first.
