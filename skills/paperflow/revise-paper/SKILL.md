---
name: revise-paper
description: Record reviewer comments on a paperflow paper and revise the paper without losing the link between a comment and what changed - one record per comment with its disposition and response, links to the objects it concerns, marking anything added afterwards as done after the results were known, and a new snapshot. Use when the user has reviewer or co-author comments on a paper, a revision or rebuttal to prepare, or when `paperflow paper validate` reports W-REVIEW-PENDING or W-PAPER-STALE, or an E-REF or E-SCHEMA in reviews/.
---

# Revise a paper

A comment is a small record, so that the reason for a change and the change stay connected. Comments from AI reviewers ([battle-test-paper](../battle-test-paper/SKILL.md), `reviewer: ai`) are decided in the same way. **Store only the gist and the response, never the full text of a review and never who wrote it.** Reviews are usually confidential; the label is anonymous (`R1`, `R2`).

## Steps

1. **Record each comment.** `paperflow paper new review [paper-dir] --on v1 --label R1 --gist "<one line>" --concern assoc:P-002 --concern PS-3`. `--on` is the snapshot the comment is about, so the paper has been snapshotted (`write-paper`, step 8). `--concern` takes study objects (`assoc:H-001`) and paper sections (`PS-3`); repeat it. The comment starts as `pending` (`W-REVIEW-PENDING`), which also blocks the export.
2. **Decide with the person, one comment at a time.** The bundled [peer-review](../../third-party/peer-review/SKILL.md) Skill helps sort the comments, check each claim against its evidence and plan the response; keep the review text in the conversation only, never in the repository. A comment can be `addressed`, `partly` addressed or `declined`. Ask the person; do not decide a `declined` for them. Every disposition except `pending` needs a `response`, and a `declined` one needs the reason in it.
3. **Make the change where it belongs.**
   - A change to the text: edit the paper's own section, or override a report section (`write-paper`, step 6).
   - New evidence (a control, another dataset, another analysis): do it **in the study** with the usual Skills (`draft-hypothesis`, `design-product`, `judge-hypothesis`). Do not change a frozen rule to fit the comment; bump its `version` and add a `changes` entry as always.
   - Anything added because of a comment (a hypothesis, a product, a section) gets `origin: V-00N` in its own record, so a reader can see that it was done after the results and the review were known. Treat such results as exploratory in the text.
4. **Fill in the record.** In `reviews/V-00N.yaml` set `disposition`, `response`, `responded_by` (the member ID of whoever responded), and list what changed under `changes` (study objects and sections). Only list objects that exist; `E-REF` names the ones that do not.
5. **Validate.** `paperflow paper validate <dir>`. `W-PAPER-STALE` names the study objects that changed since the last snapshot and the sections they affect: update those sections. Add `W-PRODUCT-NOT-OK` and `E-STUDY` from [write-paper](../write-paper/SKILL.md).
6. **Snapshot and export.** `paperflow paper snapshot <dir>` makes the next version (`v2`, based on `v1`); set `resolved_in: v2` on the comments it settles. Then `paperflow paper export`.

## Do not

- Do not paste a review into the repository, and do not record the reviewer's name or affiliation.
- Do not mark a comment `addressed` for a change that is not in the study or the paper.
- Do not hide a result that the new analysis made unwelcome: record it, and say it in the text.
