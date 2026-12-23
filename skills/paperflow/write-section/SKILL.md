---
name: write-section
description: Write a report section in a paperflow study so that every number is a reference to a product cell and every claim cites a registered source - create the section, link the hypotheses it answers and the products it uses, write the prose with cell and cite references (estimates with their intervals, confirmatory results before exploratory ones, series as tables or charts), check its claims against the evidence with the bundled peer-review Skill and its wording with humanizer, and validate it. Use when the user wants the results, a summary, a report or a page written from a study, or when validate reports E-NUMBER, E-KEY, E-CHART, E-REF for a text block, E-LIMITS or W-UNUSED-SECTION.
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
   - An estimate with its uncertainty: cite the estimate and both bounds as cells (`{{cell:P-001#1.5@wer}}`, `{{cell:P-001#1.5@wer_low}}` to `{{cell:P-001#1.5@wer_high}}`) and say what the interval is, as the chart's `interval` does. Give the result in one pattern throughout: the estimate, then the interval, then the number of units, for example `{{cell:P-001#1.5@wer_rel_increase}} (CI {{cell:P-001#1.5@wer_rel_increase_low}} to {{cell:P-001#1.5@wer_rel_increase_high}})`. The confidence level is a number too: name it once per section as `{{literal: 95%}}`, then write `CI`. When the rule reads a bound, say which bound decided the test.
   - A reference: `{{cite:S-001}}`. Cite only registered sources; an unverified one shows up as `W-UNVERIFIED`.
   - A number that is not data (a year, "two groups"): `{{literal: 2}}`. Use it sparingly; if the number could be computed from a product, make it a cell.
   - IDs such as `H-001` and `P-001`, headings and code spans are exempt from the bare-number check.
6. **Let tables and charts carry the series.** When the prose would list more than about three values of the same column, show the product as a `table` or `chart` block and cite only the values the argument turns on (the threshold crossing, the largest effect, the baseline). A sentence that reads out a whole column is a table written as text.
7. **Keep confirmatory and exploratory results apart.** First what the frozen rule tested and the recorded verdict, in the order of the rule's tests; then, in a paragraph of its own that says so in its first words, what was observed outside the rule (other settings, other cuts, analyses chosen after the data). An exploratory result never goes into the `opening` and never reads as the answer.
8. State the limits in the prose, from the products' `limits`: say what a result does **not** show. Do not turn a "no counterexample found" into "proved". Keep the wording consistent with the recorded verdicts (`paperflow status`).
9. **Check the claims, then the wording.** Before the person reads the section, go through it with the bundled [peer-review](../../third-party/peer-review/SKILL.md) Skill as a self-check: every claim has a cell, a cite or a verdict behind it, no sentence is stronger than its interval or its limits, and nothing exploratory reads as confirmed. Fix what it finds in the text, or in the study when evidence is missing. Then a last pass over the prose with the `humanizer` Skill (HagiCode's built-in one when it is loaded, otherwise the bundled [humanizer](../../third-party/humanizer/SKILL.md)); it may change wording only and keeps every `{{cell:...}}`, `{{cite:...}}` and `{{literal:...}}` marker, every limit and the meaning of every claim.
10. `paperflow validate --json`. `E-NUMBER` names the bare number. Then trace a few cells: `paperflow trace P-001#integer@violations` prints the value and the chain back to data, rules, hypotheses and sources; the value must match what the prose claims.

## Bundled Skills for the writing

Paperflow ships public writing Skills in `skills/third-party/` ([references/third-party.md](../references/third-party.md)). They give the craft; the steps above still decide what may be claimed and how numbers and sources are written.

- How to report a result (effect size and interval with every test, the order of a results paragraph, consistency of terms): [scientific-writing](../../third-party/scientific-writing/SKILL.md). Its advice to give exact values is met with cell references, never typed numbers.
- A self-check of claims against evidence: [peer-review](../../third-party/peer-review/SKILL.md) (step 9).
- A last pass over the wording: [humanizer](../../third-party/humanizer/SKILL.md) (step 9).
- A method or pipeline diagram in the section text: Mermaid with [markdown-mermaid-writing](../../third-party/markdown-mermaid-writing/SKILL.md).

## Do not

- Do not copy a value out of a CSV into the text. If the cell you need does not exist, add a column to the product and rebuild it.
- Do not describe a verdict the hypothesis does not record. Judge first (`judge-hypothesis`), then write.
- Do not hide a failed, partial or stale product: say so in the text, or rebuild it first.
- Do not describe a difference whose interval includes zero, or an interval that crosses the rule's threshold, as an effect or a pass: say that the data cannot tell.
