# UC-1: Read a study

**Role:** Reader. A collaborator, reviewer, supervisor or later team member who did not build the study and has to decide whether to rely on its conclusions. The reader may or may not install the CLI, and does not edit anything.

**Goal:** Read the study's key places in the right order, and leave knowing what was claimed, what supports it, and how far to trust it.

## Preconditions

- A study folder exists (it has `STUDY.yaml`) and is available as a checkout or an archive.
- The Reader has either the CLI (`paperflow`) or only a text viewer. Both paths are described. The CLI path is the full one.

## The key places

The reader should not have to browse the folder tree. Seven places carry the whole argument, and they are read in this order.

| # | Key place | Where | The question it answers |
| --- | --- | --- | --- |
| 1 | Purpose and overview | `STUDY.yaml`, generated `README.md` and the overview diagram | What is this study for, and what is in it? |
| 2 | Recorded verdicts | `paperflow status`, `verdict` in `hypotheses/H-00N.yaml` | What was concluded, by whom, and on what evidence? |
| 3 | Decision rules | `decision_rule` in each hypothesis | What would have counted as support or refutation, and was that fixed before the data? |
| 4 | Report | `presentation/report.yaml`, `presentation/text.md` | What does the study say in prose, and which numbers does it rely on? |
| 5 | Numbers and their products | `paperflow trace P-001#<row>@<column>`, `products/P-00N/product.json` | Where does this number come from, and what are the limits of the product? |
| 6 | Sources and their checks | `sources/S-00N/source.yaml` | What does the study stand on, and was it actually read and quote-checked? |
| 7 | Warnings | `paperflow status`, `paperflow validate` | What is weak, stale, unverified or unfinished? |

## Main flow

1. **Get the overview.** Open the generated `README.md` (written by `paperflow readme`) and the overview diagram `products/P-002/overview.svg`. The diagram reads left to right: sources, hypotheses coloured by their recorded verdict, data, products, result.
2. **Ask for the state.** Run `paperflow status`. The reader sees the recorded verdicts first, then stale products, then what needs attention:

   ```
   Study associativity: 0 errors, 4 warnings

   Recorded verdicts
     H-001  supported (llm)  Addition of integers (including zero and negatives) is associative
     ...
     H-005  refuted (llm)  Control: addition of 64-bit binary floating-point numbers is associative

   No stale products

   Needs attention
     W-UNVERIFIED  S-001  the source is used as evidence but is not verified
     ...
   ```

   Zero errors says the structure and hashes hold. It says nothing about whether the conclusion is right. The verdict column says who judged: `(llm)` is a different weight from a named person.
3. **Read one hypothesis end to end.** `paperflow get H-001` shows the statement, the prediction, the `basis` (which source motivates it, with a verbatim quote), the frozen `decision_rule` and the `verdict` with its `reasons`. The reader checks three things: the rule has `frozen_at` and `frozen_by`; there is a `counterexample` or `baseline` in the basis (otherwise `W-NO-COUNTER`); the `reasons` state the limits.
4. **Read the report.** In `presentation/text.md` each paragraph sits under a heading such as `## r-1`. Numbers appear as `{{cell:P-001#integer@violations}}` and citations as `{{cite:S-001}}`. A bare number in this prose would have been rejected by `validate` (`E-NUMBER`), so every figure the reader sees has a product behind it.
5. **Trace a number that matters.** `paperflow trace 'P-001#integer@violations'` prints the cell value and the chain behind it:

   ```
   cell  P-001#integer@violations = 0
   source  S-001  Associative property  (distance 2)
   hypothesis  H-001  Addition of integers ... is associative  (distance 1)
   dataset  D-001  Integer triples ... (distance 1)
   rule  equality  version 2  (distance 1)
   ```

   The reader then opens the product's `product.json` and reads `limits` and `status`. A product that is not `ok`, or that is stale, is not evidence yet.
6. **Check what the study stands on.** For each source behind a verdict, read `verified` and `copy`. A source marked `verified` with a stored copy had its quotes checked mechanically (`E-QUOTE`). A source that is `unverified`, or link-only (`W-SRC-LINK-ONLY`), is a claim the reader has to check themselves.
7. **Confirm nothing was altered.** `paperflow verify` re-checks every recorded hash: dataset manifests, source copies and product outputs. With `--offline`, files kept in external storage that are absent are reported as not checked. The reader says so rather than calling the study verified.
8. **Decide.** The reader now has a position: rely on it, rely on part of it, or send questions back to the Driver (UC-2). The questions come from the warnings and the limits, not from a feeling.

## Alternate flows

- **The reader has no CLI.** Everything above except `trace`, `status` and `verify` is plain YAML, Markdown and SVG. The generated `README.md` and the `expected/` output of the demo give the verdict table and the counts. The reader loses the ability to re-check hashes and traces, and the study should say that (see the gaps below).
- **The reader doubts one number.** Start at step 5 for that cell, then `paperflow used-by P-001` to see which hypotheses and report sections depend on the same product, so the doubt is scoped.
- **The reader wants to know whether a change would matter.** `paperflow impact equality` lists the datasets, products, hypotheses and report sections that rely on a rule. This is read-only.
- **A verdict looks too good.** The reader looks for `W-SAME-ACTOR` (the same actor verified the source, froze the rule and judged), `W-RULE-LATE` (the rule was frozen after the data) and `W-EVIDENCE-PARTIAL` (the verdict cites a product that is not `ok`). Their presence does not mean the verdict is wrong. Their absence does not mean it is right.

## Expectation checks

The product meets this use case when each statement is true for the demo study and for any study that passes `paperflow validate`.

- [ ] The reader reaches the verdict of every hypothesis within one command (`paperflow status`) or one file (the generated `README.md`).
- [ ] The verdict is shown together with who judged it. A verdict is never shown without its actor.
- [ ] From any number in the report the reader reaches its product, data, rule, hypothesis and source with one command (`trace`), with no knowledge of the folder layout.
- [ ] The reader can tell whether a decision rule was frozen before the data was collected, from the hypothesis file or from a `W-RULE-LATE` warning.
- [ ] The limits of each product used in the report are visible to the reader (`E-LIMITS` makes them mandatory).
- [ ] An unverified, link-only or stale piece of evidence is flagged, and `status` lists it before anything else the reader might trust.
- [ ] The reader's commands never write into the study. `status`, `get`, `trace`, `verify` and `impact` are read-only; `readme` and `graph` write only when given an output location, and `--check` writes nothing.
- [ ] Output is deterministic (sorted by ID, no timestamps), so two readers of the same commit see the same thing.
- [ ] The tool never states a conclusion about the research question that no recorded verdict states.

### Expectations for the `render` command (once it exists)

These close gap 1. They follow from the checks above, not from a finished design, so adjust them to the command as built.

- [ ] The rendered report contains no placeholder: every `{{cell:...}}` is replaced by the product's value, shown with the column's `unit` and `format`, and every `{{cite:...}}` by a citation with a reference list built from the sources.
- [ ] Render refuses to produce a report from a study that has errors, and says why. It never prints a number that `validate` would have rejected.
- [ ] The rendered report keeps what the reader needs to doubt it: the section's hypotheses with their recorded verdicts and actors, and each product's `limits` and `status`.
- [ ] A rendered number can be traced back. The reader can go from a figure to its `trace` chain, for example through the cell reference kept next to it, or a link, or a table of figures.
- [ ] Render is read-only on the study, deterministic (same commit, same output) and has a `--check` mode like `readme` and `graph`, so CI can confirm the committed report is current.
- [ ] Stale or non-`ok` products are visible in the rendered report, not hidden.

## Gaps against these expectations today

These are real differences between what this use case expects and what the current CLI and demo do. They are listed so they get decided, not hidden.

1. **The report cannot be read as prose yet: a `render` command is not built.** The placeholders are not the problem. `presentation/text.md` deliberately stores `{{cell:...}}` and `{{cite:...}}` instead of values, because that is what lets `validate` reject a bare number (`E-NUMBER`) or a dangling reference (`E-REF`) and lets `trace` walk from a sentence to its data. What is missing is the output step: nothing turns that source text into a finished report with the numbers filled in and a reference list. The `render` command now being built is the intended fix, and it needs no change to the placeholder design. Until it ships, the reader substitutes values by hand or uses `trace` cell by cell. This is the largest gap for step 4. The expectations the command should meet for this use case are in the next section.
2. **The generated overview shows verdicts but not their reasons.** The `README.md` table lists the recorded verdict, basis, data and products. The `reasons`, the evidence list, the actor, and warnings are in `status` and the hypothesis file, not in the overview a no-CLI reader opens first.
3. **`paperflow get` shows raw YAML.** Step 3 works, but the reader sees the whole file, and there is no focused "one hypothesis, its rule, its evidence and its warnings" view.
4. **No statement of what was not checked.** A reader who runs only `validate` may take `0 errors` as more than it is. Neither `status` nor the overview says that `validate` does not test whether the products can be rebuilt or whether the conclusion is right.
5. **A reader without the CLI cannot re-check hashes.** The study does not say which of its guarantees depend on running the CLI.
