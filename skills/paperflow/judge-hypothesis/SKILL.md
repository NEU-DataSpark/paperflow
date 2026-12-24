---
name: judge-hypothesis
description: Judge a hypothesis in a paperflow study and record the verdict (untested, inconclusive, supported, refuted, mixed, not_supported) with its evidence and reasons, by reading the pre-registered decision rule against the product values, and treating an interval that crosses a threshold as inconclusive. Use when evidence for a hypothesis is ready or has changed, the user asks whether a hypothesis is supported, or when validate reports E-VERDICT, W-NO-VERDICT, W-VERDICT-RULE or W-EVIDENCE-PARTIAL.
---

# Judge a hypothesis

Paperflow never records or changes a verdict. **You judge it** by comparing the product values with the decision rule that was frozen in advance, and you record the result and your reasons. The tool then checks that the record is complete and that the evidence exists.

## Before judging

1. `paperflow validate --json` must have no errors. Run `paperflow verify` so you know the recorded hashes hold.
2. `paperflow get H-00N` shows the hypothesis; `paperflow refs H-00N` its sources, data and products. Read the frozen `decision_rule` as it stands, not as you remember it.
3. Read the product values the tests name. A product that is `partial`, `failed`, `not_computed` or **stale** (`paperflow status`) is not evidence yet: rebuild it first, or judge `inconclusive`.
4. Check what each test selects: `paperflow trace P-001#<row>@<column>` prints the cell value and its chain.

## Choose the status

| Status | Use it when |
| --- | --- |
| `untested` | There is no evidence yet |
| `inconclusive` | There is evidence but not enough to judge: a product is missing, stale, failed or partial, too few samples, or an interval the rule reads crosses its threshold |
| `supported` | The values meet `support_if` and not `refute_if` |
| `refuted` | The values meet `refute_if` and not `support_if` |
| `mixed` | Both conditions are met. The rule is badly written; tell the user, who must decide |
| `not_supported` | The evidence is sufficient, but neither condition is met (and no interval crossing a threshold explains it) |

### Read the interval

When the tests read interval bounds (`*_low`, `*_high`, see [draft-hypothesis](../draft-hypothesis/SKILL.md)), an interval that crosses the threshold meets neither condition: the data cannot tell the two sides apart, so the status is `inconclusive`, not `not_supported`. Name the test whose interval crosses and give its bounds in `reasons`. Keep `not_supported` for a rule whose conditions leave a gap that is not an interval crossing a threshold.

When the rule tests only a point estimate but the product also records an interval, apply the rule as registered and say in `reasons` whether the interval agrees with the verdict. A verdict that the interval does not back is reported as fragile, and the person decides whether to revise the rule through a new version. Do not quietly switch the test to the bound.

Apply the rule exactly as registered: `support_if` / `refute_if` combine test IDs with `all` or `any`. Do not reinterpret a threshold after seeing the data. If the rule turns out to be wrong, do not bend the verdict: record `inconclusive` or `mixed`, explain, and (with the user) revise the rule through a new version (see `draft-hypothesis`).

## Record it

Write into the hypothesis file:

```yaml
verdict:
  status: supported
  judged_by: bob            # member ID of whoever judged
  judged_at: <today>
  evidence: [P-001]         # the products the judgment relies on; required for supported, refuted, mixed and not_supported
  reasons: "One or two sentences: which tests held and what the result does not show."
```

Record in `judged_by` the member who judged: the person, or the person you judged for, never a model name. The same member may also have verified the sources and frozen the rule: Paperflow does not ask for a second person.

`reasons` must be honest about limits (a sample finds no counterexample, it does not prove anything). If the rule was frozen after the data (`W-RULE-LATE`), say so here.

## Validate

`paperflow validate --json`. `W-VERDICT-RULE` means the recorded status and the frozen rule disagree on the product values, or a test cannot be read: show the person the tests named, and never edit the rule or the data to silence it. `E-VERDICT` means a missing field or an unknown status. An evidence ID that does not exist is `E-REF`, and one that is not a product is `E-REF-KIND`. `W-EVIDENCE-PARTIAL` means a supported or refuted verdict cites a product that is not `ok` or is stale: fix the product or lower the verdict. After a rebuild, products a verdict cites may change; judge again and update `judged_at`. `E-EVIDENCE-RETIRED` means the verdict cites a product that was retired since: the judgment no longer stands, so judge again on products that are not retired.
