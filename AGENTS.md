# Paperflow agent guide

Paperflow is a TypeScript CLI plus a matching set of Skills for the construction process of basic research. The scope and all decisions are in `docs/decisions.md`; read it before changing anything. The spec copy in `docs/spec/SPEC.md` is background, and `docs/decisions.md` takes precedence over it.

## Language

**Everything in this repository is in English.** This covers:

- documentation, including `README.md`, `AGENTS.md`, `docs/` and the spec copy;
- source code, identifiers and comments;
- commit messages, branch names and pull request titles and descriptions;
- CLI output, help text and error messages;
- test names, fixtures (`tests/fixtures/`) and their expected results.

Do not add content in another language. If you meet content in another language, translate it. The language of a conversation with a person follows that person; only what is written into the repository must be English.

## Commands

Use pnpm. The build tool is Vite Plus (`vp`).

- `pnpm install`
- `pnpm check` (format and lint), `pnpm typecheck`, `pnpm test`, `pnpm build`
- `pnpm dev` rebuilds on change.

Formatting: no semicolons, `printWidth: 200`. Run `pnpm check` before finishing.

## Rules of the project

- The Skills are in `skills/paperflow/` (a parent Skill with nested sub-Skills). When a command, option or issue code changes, update the Skills and `references/issues.md` in the same commit. `tests/skills.test.ts` checks the Skills and replays a study built by following them.
- The CLI never builds products and never computes or judges a verdict. It only validates structure, format and completeness, manages links, and generates the overview and graphs (decisions D2 and D12).
- Output must be deterministic: sort by ID, no timestamps.
- Every command supports `--json`. Exit codes: `0` OK, `1` validation errors, `2` usage error, `3` internal error or not implemented (`src/exit-codes.ts`).
- Test fixtures with deliberate mistakes live in `tests/fixtures/` with expected codes in `tests/fixtures/EXPECTED.yaml`. The example study lives in the separate `paperflow-demo` repository.
- This repository is a child repository of the NEU-DataSpark monorepo. Commit inside this repository, never in the root repository.
