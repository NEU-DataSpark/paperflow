---
name: read-status
description: Read where a paperflow study stands and what needs attention - recorded verdicts, stale products, unverified or link-only sources, hypotheses without a verdict, orphaned objects - and answer questions about relationships (what a number comes from, what a change affects). Use when the user asks for the state of a study, what to do next, what is stale or unverified, where a number in a report comes from, what a change to a rule, dataset or source would affect, or wants an overview or graph.
---

# Read the status of a study

Everything here only reads. Use it at the start of a session on an existing study and before reporting to the user.

## Status

`paperflow status [--json]` prints the recorded verdicts, the stage of each hypothesis (`rule`, `data`, `products`, `verdict`, `report`, `done`, with the Skill that handles it), the stale products and the warnings that need attention (stale, orphaned, unused, unverified, link-only, no verdict, partial evidence, late rule). It computes no verdict. Summarise it for the user in this order: errors first (`paperflow validate`), then stale products, then hypotheses without a verdict, then evidence quality (unverified, link-only, partial), then orphans. Offer the next action for each, using the skill that handles it.

## Relationships

| Question | Command |
| --- | --- |
| What objects exist? | `paperflow ls [--kind <kind>]` |
| What is in one object? | `paperflow get <id>` |
| What does it refer to? | `paperflow refs <id>` |
| What refers to it? | `paperflow used-by <id>` |
| Where does a number in the report come from? | `paperflow trace P-001#<key>@<column>` (prints the cell value and the chain to products, data, rules, hypotheses and sources) |
| What does a change to this affect? | `paperflow impact <id or rule name>` |

Run `impact` before changing a rule, a dataset or a source: it lists the datasets, products, hypotheses and report sections that rely on it.

## Overview

`paperflow readme --out-dir <dir>` writes `README.md` (counts, tables of every object kind, the recorded verdicts) and `graph.mmd` (the full relationship graph). `paperflow graph --format svg --out <file>` draws the overview image. Add `--check` to compare with the existing files without writing; a difference is exit code `1`. The output is deterministic, so commit it and let CI check it.

`paperflow render --out-dir <dir>` writes `index.html`: the overview, every recorded verdict with its actor, the report with each `{{cell:...}}` replaced by the product's value (and listed in a table of figures with its `trace` command), the sources, the products with their limits and the warnings. Use it to preview the report before anyone else reads it. It refuses a study that has errors: it exits `1`, writes nothing and lists the errors, so run `paperflow validate` and fix them first. Warnings do not stop it; they appear on the page. The page is a product of the records and is not committed; CI writes it again on every run.

## Hashes

`paperflow verify` checks every recorded hash. With `--offline`, files kept in external storage that are missing on this machine are reported as not checked, not as errors; say so rather than claiming they were verified.

## Report to the user

State facts from the output: number of errors and warnings, which verdicts are recorded and which are missing, which products are stale and why. Do not add a conclusion about the research question that no verdict records.
