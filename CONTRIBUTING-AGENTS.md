# CONTRIBUTING-AGENTS.md

Shared contributor guide for coding agents working in this repository. This is
the authoritative source for repo-specific engineering policy, regardless of
whether the agent is Claude, Codex, or another tool.

## Project

vjuga is a zero-dependency, ESM-only TypeScript/JavaScript utility library.
It provides functional programming primitives, async patterns, data structures,
and resource management utilities.

## Start Here

- Use [AGENTS.md](./AGENTS.md) for package orientation and module selection.
- Use [llms.txt](./llms.txt) for the full public module index.
- Treat `.claude/` as Claude-specific tool configuration only, not project
  policy.
- `CLAUDE.md` is a Claude-specific discovery file. It is not the source of
  truth for repo rules.

`AGENTS.md` and `llms.txt` ship in the npm tarball. Do not link unpublished
repo files (this document, `CLAUDE.md`) from them or from `README.md`. Keep
those two files valid for an agent that only has `node_modules/@dolphin278/vjuga`.
When editing this repository, the source of truth is `src/<Module>.ts` (and
`src/schema/<Module>.ts`), not the generated `.d.ts`.

## Optional engineering skills

The requirements below apply to every contributor. To use the optional
engineering skills, install the family globally:

```sh
npx skills add https://github.com/dolphin278/prj-4187-skills/tree/69f7ae999b9250bfc877d694bb1363e85f39107b \
  --skill craft type-driven-design typescript procedural-design relational-databases \
  js-performance vm-internals profiling measurement testing concurrency distributed-systems debugging \
  --global -y
```

If you previously installed the global `dolphin278-craft` skill, remove it
after the new installation succeeds:

```sh
npx skills remove dolphin278-craft --global -y
```

## Repo Requirements

- **100% code coverage is required** for branches, statements, functions, and
  lines. The `npm run coverage` script enforces this. Every new module must
  ship with tests covering all code paths. Use `/* c8 ignore next */` only for
  platform-specific branches that cannot be exercised in Node.js tests, and
  leave a comment explaining why.
- **Fuzz tests are mandatory.** Every `src/*.ts` module must have a
  corresponding fuzz test in `src/tests/fuzz/` or coverage in a shared fuzz
  file such as `src/tests/fuzz/aggressive-fuzz.test.ts`. Schema module fuzz
  tests live in `src/tests/fuzz/schema/`.
- **Profile and benchmark performance-sensitive changes.** This library is
  performance-oriented; avoid merging hot-path changes without verification.
- **Module-level docstrings are required.** Every `src/*.ts` module must start
  with a JSDoc block before imports or code.
- **Keep AI-facing docs in sync** when public modules change. Update
  [llms.txt](./llms.txt) and the relevant tables in [AGENTS.md](./AGENTS.md) in
  the same change as any public module addition or removal. JSDoc `@example`
  imports must use `@dolphin278/vjuga/<Module>`, not `vjuga/<Module>`.

## Testing

- Unit tests live in `src/tests/`, named after the source module.
- Fuzz tests use the built-in PBT library: `Arbitrary`, `Property`,
  `StatefulTest`, and `CoverageGuided`.
- Stateful modules must have a model-based stateful test with an oracle model.
- Pure-function modules must have property-based tests.
- Property tests should use `{ numRuns: 1_000_000 }`.
- Stateful tests should use
  `{ numRuns: 1_000_000, maxCommands: 50, timeoutMs: 300_000 }`.
- `npm run verify` is the pre-merge gate; run `npm run test:fuzz` separately
  (fuzz tests are intentionally excluded from `npm test`).
- The `test` and `test:fuzz` scripts pass `--expose-gc` (the WeakCache GC tests
  need it). Keep the flag if you run `node --test` by hand.

## Module Docstrings

Each public module docstring should include these sections when applicable:

1. Title line: `ModuleName — one-sentence description.`
2. When to use: practical guidance on when the module is the right tool.
3. Internal design: field-by-field layout for stateful modules.
4. Design tradeoffs: rationale for non-obvious implementation choices.
5. Prior art: external inspiration or source, when applicable.
6. Usage example: short fenced TypeScript example for directly-consumed APIs.

Keep module docstrings at most 40 lines (between the `/**` and `*/` delimiters). Per-function JSDoc remains separate.
`npm run lint:docs` enforces the 40-line limit, the `ModuleName — ` title line,
and that every `name(` cited for a module in `llms.txt` is a real export.

## Verification Commands

Bun at the version in `.bun-version` is required for `format`, `lint:fmt` and `verify` (they run `bun fmt` and `coverage:bun`); Node alone runs `lint`, `coverage` and the tests.

- `npm run lint`
- `npm run coverage`
- `npm run test:fuzz`
- `npm run lint:docs`
- `npm run verify`
