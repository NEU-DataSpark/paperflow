---
name: analyze-data
description: Choose and record the analysis between the data and the report in a paperflow study - decide what number answers each question (estimate, interval, effect size, test), plan it before the data when a decision rule reads it, profile the data, compute the result with the study's own tools into product columns, and declare charts (`charts` in the product envelope) that Paperflow Viewer draws with Chart.js instead of a bar per column. Wraps the upstream statistical-analysis, statistical-power, exploratory-data-analysis and scientific-visualization Skills of K-Dense Scientific Agent Skills and adds the rules a paperflow study needs. Use when a question needs a statistic, comparison, trend, trade-off or distribution, when the user asks which test or chart to use, when a product is only a table or only bar charts, when a decision rule needs an estimand and interval, or when validate reports E-CHART.
---

# Analyze data and choose charts

The data of a study is only useful through the analysis that turns it into an answer. This Skill sits between [design-product](../design-product/SKILL.md) (which records datasets and products) and [write-section](../write-section/SKILL.md) (which writes the report). It decides **what number answers each question, how sure that number is, and how it is shown**. A table of means drawn as one bar chart per column answers almost nothing: say how big an effect is, how uncertain it is, and draw it in the form the question has.

Paperflow still never computes: you compute with the study's own tools (`tools/` in the study), record the result as product columns, and declare the charts. The CLI checks the declarations (`E-CHART`); Paperflow Viewer draws them with Chart.js from the recorded cells.

## Upstream Skills this one wraps

The method comes from [K-Dense Scientific Agent Skills](https://github.com/K-Dense-AI/scientific-agent-skills) (MIT license). Paperflow ships verbatim copies of them in `skills/third-party/`, pinned to the commit recorded in [UPSTREAM.yaml](../../third-party/UPSTREAM.yaml) (all bundled Skills are listed in [references/third-party.md](../references/third-party.md)). Load them for the details; the tables below are enough for the common cases.

| Upstream Skill | Use it for | What paperflow changes |
| --- | --- | --- |
| [exploratory-data-analysis](../../third-party/exploratory-data-analysis/SKILL.md) | Profiling a dataset: missing values, outliers, units, leakage, distribution shape | Findings go into `method.md` and the product `limits`, never silently into the data. Raw files stay unedited (`raw/`); a cleaned copy goes to `derived/` with a new manifest |
| [statistical-analysis](../../third-party/statistical-analysis/SKILL.md) | Test selection, assumption checks, effect sizes with intervals, reporting | The estimand and test are chosen **before** the data when a decision rule reads them, and frozen with the rule. Every reported statistic is a product column, and the prose cites it as a cell |
| [statistical-power](../../third-party/statistical-power/SKILL.md) | How many runs, recordings or seeds are needed, and what a small sample can show | A sample too small for the rule is a `limits` entry with `severity: warn`, and a reason to ask the person before collecting more |
| [scientific-visualization](../../third-party/scientific-visualization/SKILL.md) | Honest encoding, uncertainty display, accessibility | Charts are **declared** in `charts` instead of exported as images; the viewer draws them. A static figure is only for a paper, recorded as a `chart` output with its hash |

For a static figure in a paper, draw it with the bundled [matplotlib](../../third-party/matplotlib/SKILL.md) or [seaborn](../../third-party/seaborn/SKILL.md) Skill, or [academic-plotting](../../third-party/academic-plotting/SKILL.md) for an ML venue, from the product's recorded cells, and record the file as a `chart` output with its hash.

When an upstream Skill and this one disagree, this one wins inside a paperflow study: the frozen rule, the cell references and the hashed outputs come first.

## Steps

1. **Name the shape of each question.** Read the question and its decision rule. Write down, for each question: the estimand (the number that answers it, in words), the unit of replication (recording, run, seed, participant), how many units there are, and the shape from the table below. Do this while drafting the rule ([draft-hypothesis](../draft-hypothesis/SKILL.md)): a rule that tests a column needs that column to exist, and the method that fills it belongs to the frozen plan.
2. **Profile the data** before computing anything that answers a question: counts per group, missing values, outliers, units, ranges. Record what you found and what you excluded (and why) in the dataset's `method.md`. An exclusion that changes a result is the person's decision, and it goes into `limits`.
3. **Choose the method** from the table, or from the upstream `statistical-analysis` Skill for designs it does not cover. Prefer an estimate with an interval to a bare p-value. Paired data is analysed as differences; repeated measures on the same unit are not independent. With very few units, say so and show every unit rather than a summary.
4. **Compute it with the study's tools** and write the result as columns of the product table: the estimate, `*_low` and `*_high` for the interval, `n`, the effect size, and the test statistic when the rule needs one. Record the method, seed, number of resamples and confidence level in the product `params`, and the script in `code`. When a decision rule reads the bounds, also keep these settings in a rule file the product links (`rules/<name>.yaml` `params`), so the frozen plan covers them and a change makes the product stale. Write `limits` for what the method cannot show.

   Resample the unit that varies, and keep paired data paired:
   - **Few large units with many small parts** (three long recordings of thousands of words, a handful of documents): resample contiguous blocks of the parts within each unit (a stratified block bootstrap), because errors next to each other are not independent. Record the block size. Say in `limits` that the interval covers variation within these units, not across units of the same kind that were not sampled.
   - **Several conditions measured on the same parts** (the same words at several speeds): draw one set of resampled blocks and use it for every condition, so a difference or ratio gets its interval from the paired resample.
   - **Repeated timings of the same configuration**: resample the repetitions of each configuration and recompute the statistic the product reports (for example the median).
   - **One run per setting**: there is nothing to resample. Record no interval and say so in `limits`; the rule then reads the value (see [draft-hypothesis](../draft-hypothesis/SKILL.md)).
5. **Declare the charts** in the product envelope's `charts` (fields in [study-layout](../references/study-layout.md#product)): one chart per thing a reader must see, picked by its intent from the table. Give each an `alt` sentence that says what the chart shows. Draw the threshold of the decision rule as a `references` line, copied from the frozen rule.
6. **Seal and check**: `paperflow seal P-00J`, then `paperflow validate --json`. Fix every `E-CHART`. Look at the charts in the browser with `paperflow viewer` when the person wants to see them.
7. **Hand over to the report**: [write-section](../write-section/SKILL.md) places a chart with `{product: P-00J, as: chart, chart: <id>}` and cites the estimate and both bounds of the interval as cells.

## Method and chart by the shape of the question

| Shape of the question | Analysis | Columns to record | Chart (`type`, `intent`) |
| --- | --- | --- | --- |
| How does a measure change along an ordered setting (speed, size, dose, time)? | Estimate per level with an interval; the slope, or where the change speeds up (a knee) | `level`, estimate, `*_low`, `*_high`, `n` | `line`, `trend`, x `scale: linear` (or `log` for doubling steps), interval as a band |
| Do two conditions differ, on the same units? | Per-unit difference; mean or median difference with an interval; a paired test | one row per unit with both values and the difference; a summary row or a second product | `dumbbell`, `paired`: one row per unit, both values joined |
| Do several independent groups differ? | Estimate per group with an interval; differences to a reference group with intervals; an effect size | group, estimate, `*_low`, `*_high`, `n`, difference, effect size | `bar`, `comparison` only for amounts read from zero, with the interval; otherwise `scatter` of estimates with intervals |
| What do we gain and what do we pay (accuracy against time, cost against quality)? | Both measures per setting; the settings no other setting beats on both (Pareto front); the setting where the gain stops paying (break-even) against the rule's threshold | setting, both measures, a column that marks the front | `scatter` or `line`, `tradeoff`: one measure per axis, the threshold as a `references` line. Avoid a second y axis; use it only when both measures share the x axis and are in different units |
| How are the values spread? | Quantiles, a cumulative distribution, or counts per bin (record the bin edges) | value and cumulative share, or bin and count | `line`, `distribution` for a cumulative curve; `bar` for counts per bin |
| Do two measures move together across units? | Correlation with an interval, or a regression slope with an interval and its residuals checked | one row per unit with both measures; a summary product with the coefficient | `scatter`, `relation`; `bubble` when a third measure (such as `n`) matters |
| How does a measure depend on two settings at once? | Estimate per pair of settings with intervals | one row per pair (long format) | `line`, `trend`, x the ordered setting, `series` the other one |
| What share of a whole goes where? | Shares that sum to one, with the total recorded | part, share, total | `bar`, `composition` (shares read from zero) |

## Rules

- **Not only bars.** A bar is right for an amount read from zero. A setting with an order (a speed, a size, a date) is a `line` or `scatter`; two conditions on the same units are a `dumbbell`; a trade-off is a `scatter`. A product whose only charts are bars must have a reason in its design.
- **No estimate without its uncertainty.** A chart that compares shows an interval (`low`, `high`, `interval` saying what it is) or the product `limits` say why there is none (for example a single deterministic run).
- **Show the units when there are few.** With fewer than about ten units, draw each one (a `dumbbell` or `scatter` per unit) rather than only the mean.
- **The rule reads the bound, not the estimate.** A test meant to show that a measure stays under a limit reads `*_high`; a test meant to show that it exceeds the limit reads `*_low`. Draw the limit as a `references` line, so a reader sees where the interval sits against it.
- **The analysis that decides a verdict is planned before the data.** A method chosen after seeing the data is exploratory: say so in `limits`, keep it out of the decision rule, and do not let it change the recorded verdict.
- **Honest axes.** The CLI refuses a bar axis with `zero: false` or on a log scale, and a log axis over values that are not positive. Use the same axis range for charts that are compared side by side; a second y axis needs a reason.
- **Every chart says what it shows.** `alt` is a sentence a reader without the picture can use, and the data table stays on the product page.
