# Paperflow

Paperflow is a repository made of a CLI and a matching set of Skills. It supports the construction process of basic research.

The CLI manages the folder structure, the common definitions and queries, and the links between research objects, and it validates that a study follows the agreed structure and is complete. It does not build products and does not judge conclusions. See [docs/decisions.md](docs/decisions.md) for the scope and the decisions made so far.

## Skills

`skills/paperflow/` holds the Skills that guide an LLM through the research chain with the CLI: register a source, draft and freeze a hypothesis, design a product, write a report section, judge a hypothesis, read the status, and migrate an existing project. Start from `skills/paperflow/SKILL.md`. The hash helper in `skills/paperflow/scripts/hashes.py` needs Python 3.11 or later.

## Development

```sh
pnpm install
pnpm check      # format and lint
pnpm typecheck
pnpm test
pnpm build      # writes dist/cli.mjs
```

## License

This project is licensed under the [Apache License 2.0](./LICENSE). Copyright belongs to NEU DataSpark; see [NOTICE](./NOTICE).
