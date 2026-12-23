# Design: from review comments to the next version

**Status:** Implemented in `paperflow`, except `paperflow paper verify` (see [New issue codes](#new-issue-codes)). `paperflow-viewer` shows the history (`papers/<paper>/history`, from the `history` field of `paper status`); it shows each version's tag and comments, not the old text read from the tag. The demo migration is still to do. It extends step 11 of [UC-3 Author a paper](../use-cases/uc-3-author.md) and replaces gap 3 there (`origin: V-00N` is not enforced). When it is implemented, the parts that hold move into UC-3 and this file is removed.

## The problem

Paperflow records review comments (`reviews/V-001.yaml`) and versions of a paper (`snapshots/v1.yaml`). A comment names the snapshot it is about (`on`) and the one that settled it (`resolved_in`), and a snapshot names the one before it (`based_on`). What happens between two snapshots is not recorded:

- **No state between "decided" and "settled".** `disposition` is `pending`, `addressed`, `partly` or `declined`. A comment that the Author has decided to act on, and that is being worked on, looks the same as one nobody has read. In `paperflow-demo-asr-compressed-audio`, the paper `time-compression` has 20 comments from AI reviewers on `v2`, all `pending`. Nothing shows which of them are planned for `v3`.
- **No grouping.** Reviewers often raise the same point. `V-001` and `V-012` both question the time threshold of `asr:H-003`. There is no place to answer them as one piece of work, and no record of the round as a whole that a viewer or a response letter could use.
- **`resolved_in` is typed by hand.** `paperflow paper validate` checks only that the named snapshot exists. It does not check that it comes after `on`, or that anything listed under `changes` actually changed between the two.
- **Work in the study is linked the wrong way round.** A comment often sends the Author back to the study: a new question, a new dataset, another product, a new report section. The `revise-paper` Skill asks that such an object carry `origin: V-00N`. A study does not know its papers, so a paper's comment ID in a study record is ambiguous once two papers use the study, and the CLI cannot check it.
- **Old versions stay tied to current data.** A snapshot lists the objects it used with their hashes. Nothing says how to get the old content back, so the only way to keep an old version readable would be to version every study object, which Paperflow does not want.

## Decisions

1. **One new record, a revision, per step from one version to the next.** It holds the work items of that step. No record per link between a comment and a version: those links already exist (`on`), or are derived (see 4).
2. **Links go from the paper to the study, never back.** A work item lists the paper sections and the study objects it changed, as `PS-N` and `alias:ID`. Study records get no field that names a paper or a comment. `origin: V-00N` is dropped.
3. **Git keeps the old versions. The snapshot pins them.** A snapshot records, for each study, the commit it was taken at. `paperflow paper snapshot` commits the snapshot file and tags that commit in the paper's repository, one tag per snapshot. The hashes in the snapshot stay the proof of content, because they work without Git; the commit and the tag say where to get that content back.
4. **What the CLI can derive, it derives.** Whether a listed object was added, newly used, modified or left unchanged since the previous version; which comments a version settled; what lies downstream of a change. None of this is typed by hand.
5. **Only the current version is in the graph.** An earlier version is a node on its own. It connects to the next version only through its comments and the revision, never to the current study objects.
6. **Study objects are edited in place and have no versions of their own.** Questions, datasets, products and report sections are changed where they are. The exception stays as it is: a frozen decision rule still needs a `version` bump and a `changes` entry when it changes (UC-2), because that entry declares a departure from what was registered. A Git diff cannot tell a fixed typo from a threshold moved after the results were known.
7. **Every change has a reason, and the reason says who may read it.** Whatever changed between two versions is listed in an item with a reason, whether a comment asked for it or not. An item is `public`, and may go into what is published about the revision, or `internal`, and stays a record for the team.

## The revision record

`revisions/v3.yaml` is the work that turns `v2` into `v3`. It is named after the version it produces. `paperflow paper new revision` creates it from the latest snapshot, and there is at most one open revision: the one whose version has no snapshot yet.

```yaml
schema_version: "1.0"
version: v3          # the snapshot this revision produces
from: v2             # the latest snapshot when the revision was opened
items:
  - id: A-1
    comments: [V-001, V-012]
    reason: Repeat the timing runs and report the time saving with its interval; separate refuting H-003 from a poor practical trade-off.
    visibility: public   # public | internal
    status: done         # planned | in_progress | done | dropped
    owner: kun-yu        # a member ID, like every actor field
    changes: [asr:Q-006, asr:D-008, asr:P-005, asr:R-4, PS-6, PS-9]
  - id: A-2
    comments: [V-020]
    reason: State the WER of chunked decoding in the abstract and conclusion; show both decodings on one time-vs-WER chart.
    visibility: public
    status: planned
    owner: kun-yu
    changes: []
  - id: A-3
    comments: []         # a change no comment asked for
    reason: The description of D-003 gave the sampling rate in kHz where the files are in Hz.
    visibility: internal
    status: done
    owner: kun-yu
    changes: [asr:D-003]
```

- **What stays on the comment:** `disposition`, `response` and `responded_by`. A comment remains the one place that says what was decided and why.
- **What moves to the item:** `changes`. Several comments answered by one change are written once.
- **`resolved_in` becomes derived:** a comment is settled in the version of the revision whose `done` item lists it, once that version has a snapshot.
- A `declined` comment needs no item. A comment that is `addressed` or `partly` needs one, in the open revision or an earlier one.
- **Every item has a non-empty `reason` and a `visibility`,** with no default, so nothing is published or held back by accident (`E-SCHEMA` otherwise). An item with no comments is a change the team made on its own: a fix in the study, a change for another paper that this one picked up, a correction found while revising. It needs a reason like any other.
- **`public`** items go into the export index under the revision, with their reason, comment IDs and classed changes, for a response letter or a summary of changes. **`internal`** items stay in `revisions/`, show in `paper status` and in the viewer marked as internal, and never reach the export index. Their changes are still in the snapshot's hashes, as every change is; only the reason is not published. Answers to AI reviewers before submission will often be internal.
- The reason is free text, like a response. The CLI does not judge whether the reason or the change answers the comment, or which visibility is right.

Commands, following the existing `paperflow paper new` and the study's `link`:

- `paperflow paper new revision [paper-dir]` opens `revisions/vN.yaml` with `from` set to the latest snapshot.
- `paperflow paper new item [--comment V-001 ...] --reason "<text>" --visibility public|internal [--owner <member>]` adds `A-N` to the open revision. `--comment` is optional and repeatable; `--reason` and `--visibility` are required.
- `paperflow paper item A-1 --status in_progress|done|dropped`, `--change <PS-N|alias:ID>` (repeatable), `--reason` and `--visibility` update an item. As with every command, `--json` is supported.

## How the CLI reads a change

For each entry under `changes` the CLI compares the current state with the `from` snapshot and with the study as it was at that snapshot's commit (read with Git, read-only):

| Class | Meaning | Derived from |
| --- | --- | --- |
| `added` | The object did not exist in the study at `from` | The study's records at the commit recorded in `from` |
| `newly_used` | The object existed, but the paper did not use it at `from` | Not in the `from` snapshot's `objects` |
| `modified` | The paper used it at `from`, and its record hash differs now | Hash in the `from` snapshot |
| `unchanged` | The paper used it at `from`, and the hash is the same | Hash in the `from` snapshot |
| `removed` | The paper used it at `from` and no longer does | In the `from` snapshot's `objects`, not used now |
| `unused` | The paper used it neither at `from` nor now | Neither |

A paper section (`PS-N`) is `added`, `modified` or `removed` by the same comparison against the snapshot's `sections`. `removed` and `unused` are shown by `paper status` but need no reason: nothing of them is in the next version.

- An `added` object is work done after the results and the review were known. The export index and the viewer show it as such, and the `revise-paper` Skill asks that the text treat its results as exploratory. This replaces `origin: V-00N`, and needs nothing in the study record.
- The Author lists what was touched, not the whole chain. A new question usually brings a dataset, a product and a report section with it; what lies downstream of a listed object is derived from the existing links (the same walk as `paperflow impact`) and shown in `paper status` and the viewer. It is not stored.
- Hypotheses keep their own rule: one registered or frozen late, or changed, is already a warning in the study (UC-2).
- **Nothing changes without a reason.** Every study object the paper uses that is `added`, `newly_used` or `modified` since `from`, and every paper section that is `added` or `modified`, must be listed in an item or be covered by one: downstream of a listed object, a section that takes a listed report section (`from`), or an `added` or `newly_used` object that a listed section uses. Otherwise it is `W-CHANGE-UNLISTED`, which blocks the snapshot and the export. `--force` does not lift it; it only concerns uncommitted changes. The fix is an item with a reason, `internal` when the reason is not for publication.

## Snapshots, commits and tags

`paperflow paper snapshot` keeps what it writes today and adds the commit of each study:

```yaml
schema_version: "1.1"
version: v3
based_on: v2
studies:
  asr: { commit: 3f2c9e1… }   # full SHA-1 or SHA-256 of the study repository's HEAD
                               # dirty: true only when the snapshot was forced over uncommitted changes
objects: [...]
sections: [...]
```

- **It refuses** while the open revision has a `planned` or `in_progress` item (finish it, drop it and say why in its reason, or move it to the next revision).
- **It refuses on uncommitted changes** in the paper or under the root of a study it uses, and names the files. `--force` takes the snapshot anyway and records `dirty: true` for each study that had uncommitted changes. The hashes are then those of the working tree, which the recorded commit cannot reproduce, so such a snapshot is reported as `W-SNAPSHOT-DIRTY` from then on.
- **It commits and tags.** After writing `snapshots/vN.yaml`, the CLI commits that one file (`paper(<name>): snapshot vN`) and puts an annotated tag `paper/<name>/vN` on the commit, with `<name>` from `PAPER.yaml`, so several papers in one repository do not collide. It commits nothing else, also with `--force`. It refuses when the tag already exists or when Git has no committer identity. These are the CLI's only Git writes; everything else it does with Git is reading.
- **It does not know the host.** Paperflow assumes no GitHub, GitLab or local server. With `--push` it pushes the branch and the new tag to the remote the current branch tracks (`branch.<branch>.remote`), whatever that remote is, and refuses when the branch tracks none. Without `--push` the commit and the tag stay local, and the Skill tells the Author to push them. How the remote passes them on (a relay, a mirror) is that remote's business.
- **When the paper lives inside the study's repository** (as in `paperflow-demo-asr-compressed-audio`, where `studies: {asr: ../..}`), the recorded study commit is the parent of the tagged commit. The two have the same study content, so one tag pins both.
- **When a study lives in another repository,** its recorded commit pins it. That repository needs no tag, but the commit must reach its remote.
- An older snapshot without `studies` still works: the CLI looks for its tag and uses the tag's commit. Without either, `added` and `newly_used` cannot be told apart, and both are reported as `newly_used`.

## The graph

- **The study's lineage graph** keeps one card for the paper, its current sections and their links to the current study objects, as now.
- **The paper's history** is a separate view in Paperflow Viewer: `v1 → comments → revision v2 → v2 → comments → revision v3 → current`. Each item links to the objects it changed, labelled with its class. An earlier version is shown from its tag, read-only, and has no edges into the current study. The viewer reads it from `paperflow paper status --json`, field `history`: every snapshot (`version`, `based_on`, `dirty`, and its `tag` when the tag exists) and every revision with all its items, internal ones too, each change classed against `from` and with what lies downstream. The viewer never classes a change itself.

```
v1 ──(V-00N on v1)──▶ revisions/v2 ──▶ v2 ──(V-00N on v2)──▶ revisions/v3 ──▶ current ──▶ study objects
                         │ items                                 │ items
                         └─▶ changed objects (class)             └─▶ changed objects (class)
```

## New issue codes

| Code | Severity | Meaning |
| --- | --- | --- |
| `E-REVISION-FROM` | error | `from` is not the snapshot before `version`, or a second revision is open |
| `E-COMMENT-TWICE` | error | A comment is in two items of the same revision |
| `E-ITEM-EMPTY` | error | A `done` item lists no change |
| `E-SNAPSHOT-COMMIT` | error | A commit or tag named for a snapshot does not exist in the repository |
| `W-REVISION-UNPLANNED` | warning | A comment is `addressed` or `partly` but in no item. Blocks the export |
| `W-CHANGE-UNCHANGED` | warning | An item lists an object or section that did not change since `from` |
| `W-CHANGE-UNLISTED` | warning | An object the paper uses, or a paper section, changed since `from` and is neither listed in an item nor downstream of one. Blocks the snapshot and the export |
| `W-SNAPSHOT-UNTAGGED` | warning | A committed snapshot has no `paper/<name>/vN` tag, for example one taken before this change |
| `W-SNAPSHOT-DIRTY` | warning | A snapshot was forced over uncommitted changes (`dirty: true`), so its commit cannot reproduce it |
| `W-REVIEW-RESOLVED` | warning | A comment's stored `resolved_in` differs from the version the revisions settle it in |
| `W-NO-GIT` | warning | The paper or a study is not in a Git repository, so changes cannot be classed and old versions cannot be recovered. `paper validate` reports it only for a paper with revisions; `paper snapshot` reports it and writes the snapshot without a commit or tag |

Not implemented yet: `paperflow paper verify vN` (a separate, slower command) reads every study at its recorded commit, recomputes the hashes and reports `E-SNAPSHOT-HASH` when they differ from the snapshot, for example after a tag was moved or history was rewritten. A study recorded with `dirty: true` is skipped and named instead, since no commit holds its content.

`E-REF`, `E-SCHEMA` and `E-ACTOR` apply to revisions as to other records; `E-SCHEMA` includes an item without a `reason` or a `visibility`. `W-REVIEW-PENDING` is unchanged.

## What changes where

| Repository | Change |
| --- | --- |
| `paperflow` | `RevisionSchema` and snapshot `studies` in `src/paper-schema.ts`; the checks above in `src/paper-validate.ts`; Git access in one module (reads; the snapshot commit and tag; the push with `--push`); `--force`, `--push` and `--trailer` on `paper snapshot`; `paper new revision`, `paper new item`, `paper item` (`paper verify` is still to do); classes and downstream in `paper status`; `public` items in the export index; the AI reviewer prompt reads changes from items (`src/ai-review.ts`); `revise-paper`, `battle-test-paper` and `write-paper` Skills; `references/issues.md`; tests and fixtures in one commit with the code |
| `paperflow-viewer` | The paper history view, with internal items marked; comments show their item, and settled-in is derived |
| `paperflow-demo-asr-compressed-audio` | Tag the existing `v1` and `v2` by hand (they were committed before this change); open `revisions/v3.yaml`; add an `internal` item for any change since `v2` that no comment asked for; work `V-012` (repeat the timing runs) through the study; snapshot `v3` |

## Compatibility

- A review record with `changes` or `resolved_in` stays valid. A comment with `resolved_in` and no item is not `W-REVISION-UNPLANNED`; where `resolved_in` disagrees with the revisions, `paperflow paper validate` reports `W-REVIEW-RESOLVED`. A one-time step in the `revise-paper` Skill moves those `changes` into an item of `revisions/<resolved_in>.yaml`.
- `origin` fields already written in study records are left alone. They are ignored, as every unknown field is.
- Snapshot `schema_version` `1.0` files keep working, as described above.

## Settled questions

1. **Uncommitted changes:** the snapshot refuses; `--force` takes it with `dirty: true` and a lasting `W-SNAPSHOT-DIRTY`.
2. **Who tags:** the CLI, after committing only the snapshot file.
3. **Where tags go:** to the remote the current branch tracks, with `--push`. Paperflow assumes no host.
4. **Changes nobody asked for:** they need an item with a reason too (`W-CHANGE-UNLISTED` blocks the snapshot). The reason is `public` or `internal`.
