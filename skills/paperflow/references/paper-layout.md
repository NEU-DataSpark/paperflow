# Paper layout and object fields

A paper root holds `PAPER.yaml`. It sits next to the studies it draws on and never writes to them. `paperflow paper init` creates the skeleton; `paperflow paper new` allocates IDs. Use [write-paper](../write-paper/SKILL.md) and [revise-paper](../revise-paper/SKILL.md).

```
PAPER.yaml                 name, title, schema_version, language, venue (free text), studies: {alias: relative path}
scope.yaml                 main_claim; selected: [{ref, role: result|limitation}]; excluded: [{ref, reason}]
materials.yaml             items: [{ref, role: claim|evidence|background|method|limits|dropped, note}]
outline.yaml               sections: PS-1, PS-2.1 (not padded); each takes content from `from` or `text`
text.md                    the paper's own prose, one `## ps-1` heading per section with its own text
reviews/V-001.yaml         one reviewer comment (a person's, or an AI reviewer's)
snapshots/v1.yaml          hashes of the study objects and section texts at a version
.paperflow/registry.json   git-ignored cache
```

References into a study are `alias:ID`: `assoc:H-001` (hypothesis), `assoc:Q-001` (question), `assoc:S-001`, `assoc:D-001`, `assoc:P-001`, `assoc:R-1` (report section), `assoc:rule-name`. A cell is `assoc:P-001#key@column`. The alias is a lowercase name from `studies` in `PAPER.yaml`.

## Scope

```yaml
main_claim: "Floating-point addition is not associative, and the exact number systems are."
selected:
  - {ref: assoc:H-001, role: result}
  - {ref: assoc:H-005, role: result}
excluded:
  - {ref: assoc:H-003, reason: "Not part of this paper's story."}
```

A hypothesis with no verdict can only be `role: limitation`. Every active hypothesis of a referenced study is selected or excluded.

## Outline

```yaml
sections:
  - {id: PS-1, title: "Results", kind: results, from: assoc:R-1}            # takes the report section as it is
  - id: PS-2
    title: "Discussion"
    kind: discussion
    text: text.md#ps-2                                                       # own text under `## ps-2`
    answers: [assoc:H-005]
    uses: [assoc:P-001]
    blocks:                                                                  # products shown after the own text, in this order
      - {product: assoc:P-001, as: chart, chart: violation-rate-by-domain}   # as: chart | table | image; chart names one the product declares
      - {product: assoc:P-001, as: table}
  - id: PS-3
    title: "Results, reworded"
    kind: results
    text: text.md#ps-3
    overrides: assoc:R-2                                                     # own text that replaces a report section (`paper new section --overrides assoc:R-2` writes the hash)
    overrides_sha256: "<hash of assoc:R-2 when it was replaced>"
    blocks: [{product: assoc:P-002, as: table}]                              # `--overrides` copies the product blocks of assoc:R-2
```

Kinds: `abstract`, `introduction`, `related_work`, `methods`, `results`, `discussion`, `limitations`, `conclusion`, `appendix`, `other`. A section has exactly one of `from` and `text`; `overrides` needs `text` and `overrides_sha256`. `blocks` needs `text`: a section with `from` shows the blocks of its report section. A block's product must exist (`E-REF`) and a named chart must be one the product declares (`E-CHART`).

## Review comment

```yaml
id: V-001
schema_version: "1.0"
on: v1                       # the snapshot the comment is about
label: R1                    # anonymous; for an AI reviewer, its ID in the team (ai_reviewers)
reviewer: human              # human (the default when absent) | ai: written by `paperflow paper ai-review`
# agent: claude              # only with reviewer: ai, the program that played the reviewer (manual when the answer was pasted in)
# model: opus                # only with reviewer: ai, the reviewer's model and effort when its own agent answered
# effort: high
gist: "The control sample is small."
concerns: [assoc:P-001, PS-2]
disposition: addressed       # pending | addressed | partly | declined
response: "Added the larger control as P-002."
changes: [assoc:P-002, PS-2]
resolved_in: v2
```

## Snapshot

`snapshots/v1.yaml` lists `objects` (`ref` and the SHA-256 of that object's record; a report section is hashed by its opening and text) and `sections` (`id` and the SHA-256 of the text; with blocks, of the text, a newline and the canonical JSON of the blocks, so changing a block changes the section). Lists are sorted and there is no timestamp.

## Export index (`paperflow paper export`)

JSON with `paper`, `sections` and `appendix`. It holds paths relative to the paper root and SHA-256 hashes, in a fixed order. It holds no section text and resolves no marker. The typesetting tool reads the files it names.
