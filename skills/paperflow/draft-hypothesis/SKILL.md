---
name: draft-hypothesis
description: Draft a hypothesis in a paperflow study and its decision rule, link its basis sources and expected products, write tests that read interval bounds (`*_low`, `*_high`) where the measure is uncertain, check with the bundled statistical-power Skill that the planned sample can decide the rule, and freeze the rule (which also freezes the split into questions) before any data is collected. Use when the user states a question or claim to test, asks to register, pre-register, revise or freeze a hypothesis or its criteria, or when validate reports E-RULE-FROZEN, E-RULE-TEST, W-Q-NO-TEST, E-QUOTE, E-BY-MISSING, W-RULE-LATE, W-NO-COUNTER or W-ORPHAN-H.
---

# Draft a hypothesis and freeze its rule

A hypothesis is a claim that the data can contradict. Its decision rule says in advance which results would support it and which would refute it. **Freeze the rule before the data is collected**; this is what makes the later verdict honest. Paperflow records and hashes the rule. It never judges from it; it only warns when a recorded verdict disagrees with it (`W-VERDICT-RULE`).

## Steps

1. `paperflow new hypothesis --title "<short claim>" --by <member>`, with the member ID of the person the hypothesis comes from. It creates `hypotheses/H-00N.yaml` as a `draft`.
2. Write `statement` (the claim) and `prediction` (what the data should look like if it is true). One claim per hypothesis. If you cannot imagine data that would refute it, rewrite it.
3. **Basis.** Register each supporting reference first (`register-source`). Link it: `paperflow link H-00N S-00M --role <role> --locator "<where>" --claim "<what it says>" --quote "<verbatim text>"`. Roles: `motivates`, `defines_method`, `provides_threshold`, `baseline`, `counterexample`, `context`. Include at least one `counterexample` or `baseline` that could contradict the hypothesis, or accept `W-NO-COUNTER` and tell the user.
4. **Innovation.** Citing sources is not enough: before going on, search for existing work and establish what is new ([survey-innovation](../survey-innovation/SKILL.md)). Step 6 refuses without it.
5. **Questions and needs.** Before the rule, split the hypothesis into questions **with the person** ([draft-questions](../draft-questions/SKILL.md)); a hypothesis with no question stays at the `questions` stage. Create the dataset and product placeholders with `paperflow new dataset` and `paperflow new product --kind <kind>`; each question links the data it needs (`paperflow link Q-00N D-00K`) and each product links the questions it answers (`paperflow link P-00J Q-00N`). Then `paperflow link H-00N P-00J` (expected product). Link the report slot with `paperflow link H-00N R-1`; this only reserves the slot, the section stays empty until `write-section` fills it, and `paperflow status` keeps the hypothesis at the `report` stage until it has an opening and blocks. Also link the product back to the hypothesis (`paperflow link P-00J H-00N`, see `design-product`). Design the product's columns first (see `design-product`), because the decision rule tests columns.
6. **Decision rule.** Add to the hypothesis:

   ```yaml
   decision_rule:
     version: 1
     frozen_at: <today>
     questions: [Q-001]
     tests:
       - {id: T1, question: Q-001, product: P-001, where: {domain: integer}, field: violations, op: "==", value: 0}
       - {id: T2, question: Q-001, product: P-001, where: {domain: integer}, field: violations, op: ">", value: 0}
     support_if: {all: [T1]}
     refute_if: {any: [T2]}
   changes:
     - {date: <today>, what: "Created", why: "Frozen before the data was collected"}
   ```

   `questions` lists every active question of the hypothesis; each test belongs to one of them (`question`) and reads a product that answers it. A hypothesis with several questions has tests on each, and `support_if` and `refute_if` combine them. `where` selects the row by its key columns; `field` is a column of the product; `op` is one of `not_null`, `>`, `>=`, `<`, `<=`, `==`, `!=`, `in`, `between`. Thresholds that come from a source belong in the test `value` with the source in `basis` (`provides_threshold`). Write sample-size requirements as tests of the rule, which are compared like any other test, or in `statement`, which paperflow does not evaluate. Each test refers to a product and column that exist in the declared lineage, and to a question that product answers (`E-RULE-TEST`).

   **Test the interval, not only the estimate.** When the measure is uncertain (a sample of recordings, runs, seeds or participants), plan with [analyze-data](../analyze-data/SKILL.md) a product that records the estimate with `*_low` and `*_high`, and let the tests read the bounds: support only when the whole interval is on the supporting side, refute only when the whole interval is on the other side. An interval that crosses the threshold then meets neither condition, and the verdict says the data cannot decide (`inconclusive`, see [judge-hypothesis](../judge-hypothesis/SKILL.md)) instead of letting noise pick a side:

   ```yaml
   tests:
     - {id: T1, question: Q-001, product: P-001, where: {speed: "1.5"}, field: wer_rel_increase_high, op: "<=", value: 0.10}   # the whole interval is within the limit
     - {id: T2, question: Q-001, product: P-001, where: {speed: "1.5"}, field: wer_rel_increase_low, op: ">", value: 0.10}     # the whole interval is beyond it
   support_if: {all: [T1]}
   refute_if: {any: [T2]}
   ```

   Fix how the interval is computed (method, confidence level, resamples, seed, the unit that is resampled) **before the data**, in a rule file (`rules/<name>.yaml` `params` and `definitions`, see [design-product](../design-product/SKILL.md#2-rule)) that the product links: the rule hash then covers the method, and changing it makes the products stale. A measure without replication (one deterministic run, one timing) can still be tested on its value; say in `statement` that no interval exists and why.

   **Ask whether the sample can decide the rule.** Before freezing, estimate with the bundled [statistical-power](../../third-party/statistical-power/SKILL.md) Skill how wide the interval will be for the planned sample, or how many units are needed for it to clear the threshold. If the planned sample cannot decide, tell the person: collect more, widen the threshold with a reason, or accept that the likely verdict is `inconclusive`. Write the planned sample into `statement`.
7. Set `lifecycle: registered` and `registered_at: <today>`, then **freeze**: `paperflow freeze H-00N --by <member>`, the member who approved the rule. It writes `frozen_sha256`, `frozen_by` and `frozen_version` (the version that was frozen; do not edit it by hand).
8. `paperflow validate --json`; fix errors. `W-ORPHAN-H` stays until the expected product is built.

## Changing a frozen rule

Never edit a frozen rule silently (`E-RULE-FROZEN`). To change it (this includes adding, dropping or replacing a question): bump `decision_rule.version` above `frozen_version`, add a `changes` entry with `version: <the new version>`, `what` and `why`, and run `paperflow freeze H-00N --by <who>` again. `freeze` **refuses** (exit `1`) when the content changed but `version` is not higher than `frozen_version`, or when `changes` has no entry for the new version. On success it sets `frozen_at` itself to the time of the new freeze (an RFC 3339 timestamp), so do not edit `frozen_at`. If the data already exists, `W-RULE-LATE` will say the rule was frozen after collection; do not backdate it, and mention it in the verdict reasons.

Commit right after each freeze. The committed versions of the hypothesis file are held against the rule: when the `tests`, `support_if`, `refute_if` or `frozen_at` differ from a committed freeze, the rule needs a higher `version` than that one and a `changes` entry for it, also when the freeze fields were deleted and the hash was written again. `freeze` refuses otherwise, and in a study from `schema_version` 1.1 on `validate` reports `E-RULE-FROZEN`, also for a rule that was frozen and no longer is. A freeze that was never committed leaves no trace.

`freeze` never changes `frozen_by` of an unchanged rule: if the rule is already frozen by someone else, it refuses. The one who froze the rule is part of the record.

## Retiring

A hypothesis you abandon is retired, not deleted: `paperflow retire H-00N --superseded-by H-00M`. Its ID is never reused.
