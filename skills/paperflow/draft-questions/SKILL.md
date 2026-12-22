---
name: draft-questions
description: Split a paperflow hypothesis into questions together with the person - each question is something that can be studied and answered on its own, with its own approach and its own data - and record the split before the decision rule is frozen. Use when a hypothesis has no questions yet (stage `questions`), when the person asks how a hypothesis should be tested or what experiments it needs, when one result has to be combined from several separate studies, when a question must be added, split, merged or retired, or when validate reports W-NO-QUESTION, W-Q-NO-DATA, W-Q-NO-PRODUCT, W-Q-NO-TEST or E-DERIVE-CYCLE.
---

# Split a hypothesis into questions

A hypothesis is a claim. It is usually too big to test in one go: "compressing audio is a net benefit for ASR" contains at least "how much time does compression cost?" and "how much accuracy does ASR lose on compressed audio?". Those are different studies with different methods and different data, and the claim is judged only when their results are put together.

**What to split into, and how many questions, is a decision the person owns.** Do not decide it alone. Propose a split, show it in plain words, and change it until the person agrees. Only then record it, and only then freeze the decision rule: the list of questions is part of the frozen rule.

## What a question is

A question is one thing that can be studied and answered separately:

- it is phrased as a question, in full (`question`), with a short title;
- it has its own **approach** (`approach`): how it will be studied, in plain language, as agreed with the person;
- it needs its own **data** (`data_needs`), which may be derived from the same raw material as another question's data;
- it belongs to exactly one hypothesis.

Two questions that need the same data and the same method are one question. A question that cannot be answered without another one is a sign that the split is wrong. A single column of a table is not a question: if two columns come from the same study, they belong to the same question.

## Steps

1. Read the hypothesis (`paperflow get H-00N --json`): the `statement` and the `prediction`.
2. **Propose the split.** For each candidate question write one sentence of what it asks, one sentence of how it would be studied, and what data it needs. Say which questions can be studied independently and which results must be combined to judge the hypothesis. Ask the person what is missing, what is out of scope and what should be merged. Show a split that has few questions first; add more only when the person asks.
3. `paperflow new question --hypothesis H-00N --title "<short title>" --question "<the question in full>" --approach "<how it will be studied>" --by <member>`. One command per question. It creates `questions/Q-00N.yaml` as `active`.
4. Link the data each question needs. Create datasets with `paperflow new dataset` (see [design-product](../design-product/SKILL.md)) and link them: `paperflow link Q-00N D-00K`. When several datasets come from the same raw material, keep that material in one dataset and link the others to it with `paperflow link D-00K D-00J` (`derived_from`: D-00K is derived from D-00J). A dataset that is derived from another one is not a second collection.
5. Plan the products. A product answers one or more questions: `paperflow link P-00J Q-00N` for each. A product that combines the results of several questions lists all of them. Then `paperflow link H-00N P-00J` records that the hypothesis expects it ([draft-hypothesis](../draft-hypothesis/SKILL.md)).
6. Go on to the decision rule. Each test in the rule belongs to a question (`question: Q-00N`) and reads a column of a product that answers that question. The list of questions goes into `decision_rule.questions` (or `paperflow link H-00N Q-00N`). Freezing the rule freezes the split.
7. `paperflow validate --json`; fix errors, read the warnings.

## Changing the split later

- A question added, removed or replaced **after the rule is frozen** is a change to the rule: bump `decision_rule.version`, add a `changes` entry with that `version` and the reason, and freeze again (see [draft-hypothesis](../draft-hypothesis/SKILL.md)). Say so to the person; do not do it silently.
- To drop a question: `paperflow retire Q-00N [--superseded-by Q-00M]`. Its ID is never reused. Remove it from `decision_rule.questions` and its tests in the same change.
- To move a question to another hypothesis, link it: `paperflow link Q-00N H-00M`. This is also a change to both rules if they are frozen.

## What to show the person

Show the split as a short table (question, approach, data, which product answers it) and say which results are combined for the verdict. Example for a hypothesis "compressing audio before ASR is a net benefit":

| Question | Approach | Data | Answered by |
| --- | --- | --- | --- |
| Q-001: how long do compression and concatenation take compared with the audio length? | time each step on the same recordings, report time per audio hour | D-001 (timings, derived from D-000) | P-001 |
| Q-002: how much accuracy does ASR lose on compressed audio? | run the same recognizer on original and compressed audio, compare error rates | D-002 (error rates, derived from D-000) | P-001 |

P-001 is the table that puts both results side by side; the decision rule has a test on each.
