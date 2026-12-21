# Paperflow

Paperflow is a repository made of a CLI and a matching set of Skills. It supports the construction process of basic research.

The CLI manages the folder structure, the common definitions and queries, and the links between research objects, and it validates that a study follows the agreed structure and is complete. It does not build products and does not judge conclusions.

## Skills

`skills/paperflow/` holds the Skills that guide an LLM and the person it works with through the whole research cycle with the CLI: `guide-study` finds the current stage and says what to do next (it asks for a hypothesis when there is none, and offers the next one when a loop is done); the other Skills cover how to register a source, draft and freeze a hypothesis, design a product, write a report section, judge a hypothesis, read the status, and migrate an existing project. Start from `skills/paperflow/SKILL.md`. No other tool is needed for hashes: `paperflow manifest` and `paperflow seal` write them.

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
| `render --out-dir <dir>` | Write the presentation page `index.html`: overview, recorded verdicts with their actors, the report with its numbers read from the products, sources, products with their limits, warnings. Refuses a study with errors (exit `1`, nothing written); `--check` compares without writing |

The CLI never builds products and never judges a verdict. `manifest` and `seal` only read files and fill in hash fields.

## Presentation in CI

`paperflow render` turns the records of a study into one self-contained HTML page. It arranges what the records already say and analyses nothing, so CI can produce it on every run: `validate`, then `render`, then publish the file. The same commit always gives the same bytes. [docs/examples/study-presentation.yml](docs/examples/study-presentation.yml) is a workflow for a study repository (artifact upload and optional GitHub Pages); this repository's own CI renders the demo study the same way. The page lists every active report section in file order.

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
