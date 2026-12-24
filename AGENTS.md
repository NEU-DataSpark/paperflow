# Paperflow agent guide

Paperflow is a TypeScript CLI plus a matching set of Skills for the construction process of basic research. Product design lives in `docs/` (start from `docs/README.md`); read the use cases there before changing behaviour.

## Language

**Everything in this repository is in English.** This covers:

- documentation, including `README.md`, `AGENTS.md`, `docs/` and the spec copy;
- source code, identifiers and comments;
- commit messages, branch names and pull request titles and descriptions;
- CLI output, help text and error messages;
- test names, fixtures (`tests/fixtures/`) and their expected results.

Do not add content in another language. If you meet content in another language, translate it. The one exception is `skills/third-party/`, which holds verbatim upstream copies: never translate or edit them. The language of a conversation with a person follows that person; only what is written into the repository must be English.

## Commands

Use pnpm. The build tool is Vite Plus (`vp`).

- `pnpm install`
- `pnpm check` (format and lint), `pnpm typecheck`, `pnpm test`, `pnpm build`
- `pnpm dev` rebuilds on change.

Formatting: no semicolons, `printWidth: 200`. Run `pnpm check` before finishing.

## Rules of the project

- The Skills are in `skills/paperflow/` (a parent Skill with nested sub-Skills). When a command, option or issue code changes, update the Skills and `references/issues.md` in the same commit. `tests/skills.test.ts` checks the Skills and replays a study built by following them.
- The kinds of object, their ID prefixes, their retired markers and the references each kind declares live in `metamodel/study.pfm`, a small language defined with Langium (`metamodel/paperflow.langium`). `pnpm metamodel` writes `src/generated/metamodel.ts` and `src/generated/metamodel-shared.ts` from it; never edit them by hand. The shared file imports nothing and gives the paths as the `--json` output shows them (the `json` views in `study.pfm` map internal paths to those), so paperflow-viewer copies it as is; after changing the metamodel, the viewer picks up the new copy on its next commit (`pnpm sync:metamodel` there). `src/metamodel.ts` reads the generated table for the references, the registry of IDs, the retired checks, the `retire` command and the overview, and `src/schema.ts` takes the ID prefixes from it. Code that needs a per-kind fact asks the metamodel (`isRetired`, `retiredField`, `linkTargets`) instead of naming the field. Langium is a development dependency only. `tests/metamodel.test.ts` fails when a generated file is out of date or when the `--json` paths read differently from the internal ones, and `pnpm typecheck` fails when a path in the metamodel does not exist in the schema.
- The CLI never builds products and never records or changes a verdict. It validates structure, format and completeness, manages links, and generates the overview and graphs. The one thing it reads a decision rule for is a consistency warning (`W-VERDICT-RULE`, `src/decision-rule.ts`) when a recorded verdict disagrees with it.
- Output must be deterministic: sort by ID, no timestamps.
- Every command supports `--json`. Exit codes: `0` OK, `1` validation errors, `2` usage error, `3` internal error or not implemented (`src/exit-codes.ts`).
- `skills/third-party/` holds unmodified copies of public Skills, tracked in `skills/third-party/UPSTREAM.yaml` (repository, commit, license, SHA-256 per file). Change them only with `pnpm skills:sync` after editing that file, then update `skills/paperflow/references/third-party.md`, the wrapping sub-skills and `NOTICE` in the same commit. Only permissive licenses (MIT, Apache-2.0, BSD and the like) may be added; `tests/third-party-skills.test.ts` checks the hashes and the listings.
- Test fixtures with deliberate mistakes live in `tests/fixtures/` with expected codes in `tests/fixtures/EXPECTED.yaml`. The example study lives in the separate `paperflow-demo` repository.
- This repository is a child repository of paperflow-mono. Commit inside this repository, never in the root repository.
