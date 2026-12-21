# Paperflow

Paperflow is a repository made of a CLI and a matching set of Skills. It supports the construction process of basic research.

The CLI manages the folder structure, the common definitions and queries, and the links between research objects, and it validates that a study follows the agreed structure and is complete. It does not build products and does not judge conclusions.

## Skills

`skills/paperflow/` holds the Skills that guide an LLM and the person it works with through the whole research cycle with the CLI: `guide-study` finds the current stage and says what to do next (it asks for a hypothesis when there is none, and offers the next one when a loop is done); the other Skills cover how to register a source, draft a hypothesis, split it into questions, write and freeze its decision rule, design a product, write a report section, judge a hypothesis, read the status, and migrate an existing project. Start from `skills/paperflow/SKILL.md`. No other tool is needed for hashes: `paperflow manifest` and `paperflow seal` write them.

## Commands

Every command takes an optional study folder (default `.`) and `--json`. Exit codes: `0` ok, `1` validation errors or a refused change, `2` usage error, `3` internal error.

| Command | What it does |
| --- | --- |
| `init`, `new`, `link`, `unlink`, `retire` | Create a study, allocate IDs and templates, edit references, retire an object |
| `validate`, `verify`, `status` | Check structure and hashes, check recorded hashes only, show verdicts, the stage of each hypothesis and what needs attention |
| `freeze <H-001> --by <who>` | Freeze a decision rule. A frozen rule changes only with a higher `version` and a `changes` entry for it; unchanged content never gets another `frozen_by` |
| `manifest <D-001>` | Write the dataset manifest (file hashes and `dir_sha256`) |
| `seal <P-001>` or `seal <S-001>` | Fill in the hashes of a product envelope (inputs, rules, outputs) or of a source copy |
| `ls`, `get`, `refs`, `used-by`, `trace`, `impact` | Look up objects and what depends on them |
| `readme`, `graph` | Generate the overview and the relationship graphs (`--check` compares without writing) |
| `viewer [study-dir]` | Show the study in [Paperflow Viewer](https://github.com/NEU-DataSpark/paperflow-viewer): run the published image in a throwaway Docker or Podman container (see below) |
| `viewer update`, `viewer remove`, `viewer status` | Pull the viewer image now, delete it, show whether it is pulled and when it was last pulled |

The CLI never builds products and never judges a verdict. `manifest` and `seal` only read files and fill in hash fields.

### Viewer

`paperflow viewer [study-dir]` needs Docker or Podman. It runs `ghcr.io/neu-dataspark/paperflow-viewer:edge` with the study mounted read-only, prints `http://localhost:8080` (reachable from this machine only) and stays in the foreground. Press Ctrl+C to stop: the container is deleted (`--rm`), the pulled image is kept. The command never writes to the study.

- **Runtime.** `--runtime docker|podman`, or `PAPERFLOW_CONTAINER_RUNTIME`; otherwise the first of Docker and Podman whose `info` works. The two keep separate image stores, so each has its own pull record.
- **Image.** Pulled when it is missing. When it is there but the last pull is more than a day old (or unknown), the next start tries to refresh it; if that fails (offline), it warns and uses the local copy. `--no-update` skips the refresh. `--image <ref>` or `PAPERFLOW_VIEWER_IMAGE` selects another image or tag.
- **Pull time.** Kept in `$XDG_STATE_HOME/paperflow/viewer.json` (default `~/.local/state/paperflow/`), outside the study.
- **Port.** `--port <n>` (default `8080`).
- **Manage the image.** `paperflow viewer update` pulls now, `paperflow viewer remove` deletes the image and the pull record, `paperflow viewer status` shows what is pulled and whether the next start will refresh it.
- **Name clash.** A study folder named `update`, `remove` or `status` is written `./update`.

The container is started with `--security-opt label=disable`, so the read-only mount also works on SELinux hosts (Fedora) without relabelling the study folder.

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
