# Paperflow

Paperflow is a repository made of a CLI and a matching set of Skills. It supports the construction process of basic research.

The CLI manages the folder structure, the common definitions and queries, and the links between research objects, and it validates that a study follows the agreed structure and is complete. It does not build products and does not judge conclusions.

## Skills

`skills/paperflow/` holds the Skills that guide an LLM and the person it works with through the whole research cycle with the CLI: `guide-study` finds the current stage and says what to do next (it asks for a hypothesis when there is none, and offers the next one when a loop is done); the other Skills cover how to register a source, draft a hypothesis, survey existing work and establish what is new, split it into questions, write and freeze its decision rule, design a product, write a report section, judge a hypothesis, read the status, and migrate an existing project; after the study, `write-paper` builds a paper from one or more studies, `revise-paper` handles review comments and `write-poster` makes a poster. Start from `skills/paperflow/SKILL.md`. No other tool is needed for hashes: `paperflow manifest` and `paperflow seal` write them.

`skills/third-party/` ships verbatim copies of public Skills for statistics, figures, citations and paper writing (K-Dense Scientific Agent Skills, Orchestra Research AI Research Skills and humanizer), each under its own license (see `NOTICE`). `skills/third-party/UPSTREAM.yaml` records the repository, commit and SHA-256 of every copied file: change a commit or the list there and run `pnpm skills:sync`; `pnpm skills:check` and the tests fail when a copy differs. `skills/paperflow/references/third-party.md` says which Skill serves which step.

In HagiCode, registering this repository as a skill base makes one scan Skill Kit of everything under `skills/`. `.hagicode/kit.yaml` gives that Kit the fixed name `paperflow-org:paperflow`, the same on every machine (the Kit id `scan-<baseId>` is not). A study repository requires the Kit by listing that name under `skillKits` in its own `.hagicode/project.yaml` (`hagi project-file set --add-skill-kit paperflow-org:paperflow`), so its sessions load these Skills without a separate install.

## Commands

Every command takes an optional study folder (default `.`) and `--json`. Exit codes: `0` ok, `1` validation errors or a refused change, `2` usage error, `3` internal error.

| Command | What it does |
| --- | --- |
| `init`, `new`, `link`, `unlink`, `retire` | Create a study (`init --member <id>` also writes `TEAM.yaml` with its first member: every study has a team, and every actor is a member ID), allocate IDs and templates, edit references, retire an object |
| `validate`, `verify`, `status` | Check structure and hashes, check recorded hashes only, show verdicts, the stage of each hypothesis and what needs attention |
| `waive <H-001> --by <who> --reason <text>` | Record that a hypothesis is researched without an established innovation, such as a replication; needs no decision rule and never overwrites a recorded waiver |
| `freeze <H-001> --by <who>` | Freeze a decision rule. It needs an established innovation (`--without-innovation "<reason>"` forces past it and records why). A frozen rule changes only with a higher `version` and a `changes` entry for it, which is also held against the committed versions of the file, so deleting the freeze fields does not open it again; unchanged content never gets another `frozen_by` |
| `manifest <D-001>` | Write the dataset manifest (file hashes and `dir_sha256`) |
| `seal <P-001>` or `seal <S-001>` | Fill in the hashes of a product envelope (inputs, rules, outputs) or of a source copy |
| `ls`, `get`, `refs`, `used-by`, `trace`, `impact` | Look up objects and what depends on them |
| `readme`, `graph` | Generate the overview and the relationship graphs (`--check` compares without writing) |
| `poster init`, `poster validate`, `poster status`, `poster snapshot`, `poster export` | Work on a poster, one folder per poster with a `POSTER.yaml`: a header, panels of blocks that show a chosen part of one or more studies, versions tagged in Git, and an export index for a typesetting tool (see below) |
| `paper init`, `paper new`, `paper item`, `paper validate`, `paper status`, `paper snapshot`, `paper export`, `paper ai-review` | Work on a paper that draws on one or more studies, as its own folder with a `PAPER.yaml`: scope, materials, outline, review comments, revisions, versions tagged in Git, and an export index of locations and hashes for a typesetting tool. Paperflow never typesets and never writes to a study (see below) |
| `viewer [study-dir]` | Show the study in [Paperflow Viewer](https://github.com/paperflow-org/paperflow-viewer): run the published image in a throwaway Docker or Podman container (see below) |
| `viewer update`, `viewer remove`, `viewer status` | Pull the viewer image now, delete it, show whether it is pulled and when it was last pulled |

The CLI never builds products and never records or changes a verdict; `validate` warns when a recorded verdict disagrees with its decision rule. `manifest` and `seal` only read files and fill in hash fields.

### Paper

`paperflow paper <command> [paper-dir]` works on a paper, which is a folder of its own next to the studies it draws on (use case UC-3 in `docs/use-cases/uc-3-author.md`). It takes the same `--json` option and exit codes as the study commands.

| Command | What it does |
| --- | --- |
| `paper init [paper-dir]` | Create the folder skeleton. `--study alias=path` (repeat for several studies), `--claim`, `--name`, `--title`, `--language`, `--venue` |
| `paper new section [paper-dir]` | Add a section to the outline. `--title`, `--kind`, `--parent`, `--after` (place it after a section and its subsections instead of last), and one source of content: `--from alias:R-1` (take a study's report section as it is) or `--overrides alias:R-2` (own text that replaces it; records the hash of the replaced section). Without either, the section has its own text in `text.md` |
| `paper new review [paper-dir]` | Add a review comment as a record. `--on` (the snapshot), `--label`, `--gist`, `--concern` (repeat), `--reviewer ai` and `--agent` for a comment from an AI reviewer |
| `paper new revision [paper-dir]` | Open `revisions/vN.yaml`, the record of the work from the latest snapshot to the next |
| `paper new item [paper-dir]` | Add a work item to the open revision. `--reason` and `--visibility public\|internal` are required; `--comment` (repeat) names the comments it answers, `--owner` a team member |
| `paper item <id> [paper-dir]` | Update an item: `--status planned\|in_progress\|done\|dropped`, `--change` (repeat; a study object or a paper section it changed), `--reason`, `--visibility`, `--owner`. An item is not `done` without a change |
| `paper ai-review list [paper-dir]` | List the AI reviewers the paper's teams declare (`ai_reviewers` in `TEAM.yaml`: a profile with an agent, a model, an effort, a persona and a brief) and whether each has reviewed the latest snapshot |
| `paper ai-review prompt [paper-dir] --reviewer <id>` | Battle test, mode 1: print (or `--out`) the prompt that asks that AI reviewer to review the latest snapshot, to run in any agent or chat. A reviewer sees only its own earlier comments, never another reviewer's. It reviews a snapshot once; `--again` reviews it once more |
| `paper ai-review run [paper-dir] --reviewer <id>` | Battle test, mode 2: run each named reviewer's local agent (`claude`, `codex`, `copilot`, `antigravity` or `grok`) read-only with its model and effort, one after another (repeat `--reviewer`; `--bin`, `--timeout`, `--dry-run`, `--again`), and record the comments as pending review records with `reviewer: ai` and the reviewer's ID as the label |
| `paper ai-review import <answer-file> [paper-dir] --reviewer <id>` | Record the JSON answer of a prompt that was run by hand (`-` reads standard input; `--agent` names the program, default `manual`; `--dry-run`, `--again`) |
| `paper validate`, `paper status` | Check the paper and the references into its studies, or show scope, inventory, outline, comments and the latest snapshot |
| `paper snapshot` | Record the hash of every study object and section text the paper uses, and each study's commit, as the next version (`v1`, `v2`). Refused over uncommitted changes (`--force` takes it and marks it dirty), while a change has no item, or while an item is unfinished. In Git it commits only the snapshot file and tags it `paper/<name>/vN`; `--push` pushes the branch and the tag to the remote the branch tracks; `--trailer 'Key: value'` (repeatable) adds trailer lines, such as a co-author, to the snapshot commit |
| `paper export [--out <file>]` | Write the export index: paths and hashes, no content. Refused while there are errors, stale inputs, unproduced products, pending comments, or changes and comments no revision item answers. The public items of closed revisions are listed in it |

A reference into a study carries the alias defined in `PAPER.yaml`, such as `assoc:H-001`, `assoc:Q-001` or `assoc:P-001#key@column`. The example paper is in the sibling repository `paperflow-demo` under `papers/associativity/`.

### Viewer

`paperflow viewer [study-dir]` needs Docker or Podman. It runs `ghcr.io/paperflow-org/paperflow-viewer:edge` with the study mounted read-only, prints `http://localhost:8080` (reachable from this machine only) and stays in the foreground. Press Ctrl+C to stop: the container is deleted (`--rm`), the pulled image is kept. The command never writes to the study.

- **Runtime.** `--runtime docker|podman`, or `PAPERFLOW_CONTAINER_RUNTIME`; otherwise the first of Docker and Podman whose `info` works. The two keep separate image stores, so each has its own pull record.
- **Image.** Pulled when it is missing. When it is there but the last pull is more than a day old (or unknown), the next start tries to refresh it; if that fails (offline), it warns and uses the local copy. `--no-update` skips the refresh. `--image <ref>` or `PAPERFLOW_VIEWER_IMAGE` selects another image or tag.
- **Pull time.** Kept in `$XDG_STATE_HOME/paperflow/viewer.json` (default `~/.local/state/paperflow/`), outside the study.
- **Port.** `--port <n>` (default `8080`).
- **Manage the image.** `paperflow viewer update` pulls now, `paperflow viewer remove` deletes the image and the pull record, `paperflow viewer status` shows what is pulled and whether the next start will refresh it.
- **Name clash.** A study folder named `update`, `remove` or `status` is written `./update`.

The container is started with `--security-opt label=disable`, so the read-only mount also works on SELinux hosts (Fedora) without relabelling the study folder.

## Posters

`paperflow poster <command> [poster-dir]` works on a poster, a folder of its own such as `posters/<name>/`. A study can have any number of posters. The design is in `docs/design/posters.md` and the fields are in `skills/paperflow/references/poster-layout.md`. Numbers are cell references, figures are products and verdicts come from the hypothesis records, as in a paper; unlike a paper, a poster shows only what it chooses to and needs no scope. Paperflow does not draw it.

| Command | What it does |
| --- | --- |
| `poster init [poster-dir]` | Create the folder skeleton with four panels. `--title` and `--study alias=path` (repeat) are required; `--name`, `--subtitle`, `--event`, `--author` (repeat), `--language` |
| `poster validate`, `poster status` | Check the poster and the references into its studies, or show the panels, verdicts, products and the latest snapshot |
| `poster snapshot` | Record the hash of every study object shown and every file of the poster as the next version, commit that file and tag it `poster/<name>/vN`. `--force`, `--push`, `--trailer` as for a paper |
| `poster export [--out <file>]` | Write the export index. Refused without a snapshot, or while there are errors, products that are not ok or changes since the snapshot |

## Development

```sh
pnpm install
pnpm check      # format and lint
pnpm typecheck
pnpm test
pnpm build      # writes dist/cli.mjs
```

The tests use the example study in the sibling repository `paperflow-demo` (next to this one, or `PAPERFLOW_DEMO_DIR`) as the acceptance target. Without it those tests are skipped; with `PAPERFLOW_REQUIRE_DEMO=1`, which CI sets, a missing demo fails them.

## License

This project is licensed under the [Apache License 2.0](./LICENSE). Copyright belongs to NEU DataSpark; see [NOTICE](./NOTICE).
