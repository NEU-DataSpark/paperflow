---
name: survey-innovation
description: Investigate existing work before a paperflow hypothesis is researched and record what is new as an innovation - search for the same or similar results, register and read the closest work, state whether the idea advances prior work or is entirely new, and have a person judge that it has not already been done. Use when a hypothesis has no established innovation (stage `innovation`), the user asks whether something has been done before, what the contribution or novelty is or for related work before starting, or when validate reports E-NO-INNOVATION, W-NO-INNOVATION, W-INNOVATION-OPEN, W-INNOVATION-WAIVED or E-INNOVATION, or `freeze` refuses for lack of an innovation.
---

# Survey existing work and establish the innovation

Citing references is not an investigation. Before a hypothesis is researched, find out **whether the same or a similar result already exists**, and write down **what is new**. Research needs at least one innovation that has not been done: either a clear advance on prior work, or something no prior work addresses. It is an object of its own (`innovations/I-001.yaml`), and `paperflow freeze` refuses without it.

Paperflow checks that the record is complete. It cannot know whether the idea is new: a person judges that, on the evidence you collect.

## Steps

1. Read the hypothesis (`paperflow get H-00N --json`). Say in one sentence what would be new if it held.
2. **Search for the same result**, not only for background. Use the search tools you have (web search, scholarly indexes such as OpenAlex, Semantic Scholar, arXiv, PubMed or Google Scholar; also patents, code repositories and product documentation when the idea could live there). The bundled [citation-management](../../third-party/citation-management/SKILL.md) Skill helps to find papers and their metadata. Try several wordings: the method, the result, the problem, synonyms and the opposite claim. From the closest works, follow what they cite and what cites them. **Your own memory is not a search**: without a search tool, say so and ask the person to search.
3. **Register and read the closest work** ([register-source](../register-source/SKILL.md)). Read what each one actually did; a title or an abstract is not enough to say a gap is open.
4. **Record the innovation.** `paperflow new innovation --hypothesis H-00N --title "<what is new, short>" --type advance|new --by <member>`. `advance` goes beyond named prior work; `new` opens something no prior work addresses. Write `statement`. For each close work run `paperflow link I-00N S-00M --done "<what it did>" --difference "<what this does beyond it>"`; an `advance` needs at least one. Record every search, the fruitless ones too:

   ```yaml
   statement: "What is new, in one or two sentences."
   search:
     - {where: "OpenAlex", query: "time-compressed speech recognition accuracy", date: <today>, by: <member>, result: "12 hits, two close: S-002, S-003"}
   prior_work:
     - {source: S-002, done: "Measured accuracy at one speed on one model.", difference: "Measures several speeds and reports the cost per hour." }
   ```

5. **Ask the person to judge.** Show a short table: the closest work, what it did, what it leaves open. Say what you searched and what you could not reach. Then ask: has this been done? Record the answer, under the member who gave it:

   ```yaml
   assessment: {result: not_done, by: <member>, date: <today>, reasons: "Why the closest work does not already answer it."}
   ```

   `result` is `not_done`, `done` or `unclear`. Only `not_done` establishes the innovation. Do not write `not_done` on your own judgment, and never soften what a source did to keep the gap open.
6. `paperflow validate --json`. `W-INNOVATION-OPEN` says what is still missing.

## When it has already been done

Tell the person plainly, with the source. Then they choose:

- sharpen or change the hypothesis so that it goes beyond that work, and establish an innovation for it;
- retire the hypothesis (`paperflow retire H-00N`);
- **force past the gate** when the research is worth doing anyway, such as a replication or a check in another setting: `paperflow waive H-00N --by <member> --reason "<reason>"`, with or without a decision rule (`paperflow freeze H-00N --by <member> --without-innovation "<reason>"` does the same while freezing). It writes `innovation_waiver` into the hypothesis, and `W-INNOVATION-WAIVED` stays on the study. This is the person's decision only: never run it because `freeze` refused.

Keep the `done` record: it shows the work was looked at.

## Later

Work published during the research can overtake it. Search again before the report or a paper is written. If it has now been done, add the source, change the assessment with a new date and reasons, and tell the person. A paper states its contribution from the established innovations and says so when the study has a waiver.

## Older studies

A study with `schema_version` `1.0` is warned only while a rule is not frozen. From `1.1` on (what `paperflow init` writes), a frozen rule without an established innovation or a waiver is an error (`E-NO-INNOVATION`). Raise the version when the team wants the requirement for the whole study. Do not write a search or a judgment that did not happen to fill the gap for old work.
