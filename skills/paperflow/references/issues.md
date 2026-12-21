# Issue codes: cause and fix

`paperflow validate --json` prints `{"issues": [{"code", "severity", "id", "file", "message"}]}` sorted by code and then ID. `E-` codes are errors (exit `1`), `W-` codes are warnings. The message names the exact field.

## Errors

| Code | Cause | Fix |
| --- | --- | --- |
| `E-SCHEMA` | A file does not match the shape of its object (missing or mistyped field, bad ID format) | Fix the field named in the message. Compare with `references/study-layout.md` |
| `E-ID-DUP` | Two objects have the same ID | Keep one, retire or renumber the other with `paperflow new` (never reuse an ID) |
| `E-REF` | A reference points to an object that does not exist, or a text block anchor is missing | Fix the ID, create the object, or `paperflow unlink` the reference |
| `E-REF-KIND` | A reference points to the wrong kind of object (for example `data_needs` pointing to a product) | Use the field that takes that kind, or link the right object |
| `E-HASH-DATA` | A file in a dataset manifest is missing or changed, or `dir_sha256` is wrong | If the change is intended, rewrite the manifest with `scripts/hashes.py manifest`, then rebuild the products that use the dataset. If not, restore the file |
| `E-HASH-SRC` | The stored copy of a source (or its text) is missing or changed | Restore the file, or re-register the copy and recompute `copy.sha256` and `text_sha256` |
| `E-HASH-OUT` | An output file of a product is missing or changed | Rebuild the product and rewrite its `product.json` hashes |
| `E-SRC-WEB` | A web source lacks `url` or `accessed` | Add both |
| `E-QUOTE` | A `basis` quote is not found in the source's stored text | Copy the quote verbatim from `copy.text`; if the passage is not there, correct the claim, do not edit the quote to fit |
| `E-VERIFIED` | `verified.status: verified` on a source with no stored copy or registered as `llm-draft` | Store a copy and set `verified.by` to the one who read it, or set the status to `unverified` |
| `E-BY-MISSING` | `verified.by` or `decision_rule.frozen_by` is missing | Record `llm` or a person's name |
| `E-LIMITS` | A product used by a report section has no `limits` | Add the honest limits of the product (what it cannot show) |
| `E-STATUS-NOTE` | Product `status` is not `ok` and `status_note` is empty | Explain why in `status_note` |
| `E-KIND` | Unknown product `kind`, or a required output role is missing (`data` for table, stat, matrix and chart; `chart` for chart; `text` for text; `image` for study-overview) | Fix the kind or add the output |
| `E-COLUMNS` | A table, chart or matrix has no `columns`, or the data file's header does not match them | Describe every column; make names match the header |
| `E-KEY` | The `key` is missing, not in `columns`, not unique, or a key value contains `\|`, `@` or `}`; also a `{{cell:...}}` row or column that does not exist | Fix the key or the cell reference |
| `E-NUMBER` | A bare number in report text | Replace with `{{cell:P-001#key@column}}`, or `{{literal: 2}}` for a number that is not data |
| `E-RULE-FROZEN` | A registered hypothesis has no frozen hash, or its frozen rule changed without a `version` bump and a `changes` entry | New hypothesis: `paperflow freeze`. Changed rule: bump `decision_rule.version`, add a `changes` entry with the reason, freeze again |
| `E-RULE-TEST` | A decision-rule test refers to a missing product, column or test ID, or a test ID is duplicated | Fix the test; the product must declare that column |
| `E-VERDICT` | Verdict status unknown, `reasons` or `judged_by` empty, evidence missing or not a product | See `judge-hypothesis` |

## Warnings

| Code | Meaning | Usual action |
| --- | --- | --- |
| `W-STALE` | A product was built from a different dataset, rule version or input list than now | Rebuild the product, then rewrite its envelope hashes |
| `W-UNVERIFIED` | A source used as `basis` or `{{cite}}` is not verified | Read it and verify it (`register-source`), or tell the user it is unverified |
| `W-SRC-LINK-ONLY` | A web source has no stored copy, so its quotes cannot be checked | Store a snapshot if the license allows; otherwise accept and say so |
| `W-NO-COUNTER` | `basis` has no `counterexample` or `baseline` source | Add one that could contradict the hypothesis, or accept |
| `W-RULE-LATE` | The rule was frozen after the data was collected | State it plainly in the verdict `reasons`; do not backdate `frozen_at` |
| `W-NO-VERDICT` | A frozen rule but no verdict yet | Judge when evidence exists |
| `W-EVIDENCE-PARTIAL` | A supported or refuted verdict cites a product that is not `ok` or is stale | Rebuild the product, or downgrade the verdict to `inconclusive` |
| `W-ORPHAN-S`, `-D`, `-P`, `-H` | A source, dataset, product or hypothesis nothing uses (or, for `-H`, with no built expected product) | Link it, or retire it |
| `W-UNUSED-SECTION` | A report section answers no hypothesis and uses no product | Fill `answers` and `uses`, or retire it |
