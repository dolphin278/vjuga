# Tests

**Every change.** Each test names the mutation it catches: a comment or the
test title says which plausible bug (`off-by-one at capacity`, `retry not
issued`, `naive timestamp accepted`) turns it red. A test you cannot name a
mutation for is decoration; delete it or make it bite. Revert or break the
code under test once and watch the test fail before trusting it green.
Parsers, round-trips and state machines get property tests
(the property selection table in this skill).
An integration path also carries a **positive control**: an observation
that would be absent if the code never ran (a row with this run's id, a
log line, a counter that moved). A zero indicts the instrument first.
How a guard fails silently, and what makes one able to fail:
[test design](test-design.md).

Benchmarks and profiling are part of testing for hot code. Use `mitata` to
author benchmarks and get statistics.

**Hot path / library modules** add a 100% coverage threshold. Coverage rules:
- Test every code branch: each conditional, each early return, every fallible
  path, capacity boundaries (N=0, N=1, at-capacity, over-capacity).
- Use the coverage tool's ignore comment (`/* c8 ignore next */` for c8,
  `/* node:coverage ignore next */` for `node --test --experimental-test-coverage`;
  c8 honours both, Node only its own) **only** for platform-specific code that cannot
  be exercised in the current runtime (e.g., a Bun-only path when running
  under Node.js, or vice versa). Always add a same-line comment stating why.
- Test `Result`-returning functions by checking `result[0]` (the discriminant)
  and `result[1]` (the payload) directly. That does not prove the return
  shape is monomorphic — check that with the IC / deopt check in
  the profiling skill.
- For concurrent code using `SharedArrayBuffer`, test both single-threaded
  behavior (deterministic) and, where possible, concurrent access patterns
  using multiple Workers.

Structure:
- Tests live in `src/tests/`, named `<Module>.test.ts` so the runner finds
  them (`node --test` defaults: `*.test.*`, `*-test.*`, `*_test.*`, `test-*`, `test.*`, `test/`), or the
  test script passes an explicit glob — and CI asserts the test count is > 0.
- Use the project's configured test runner and assertion library.
- Group related operation families with `describe`; use flat `test()` for
  small focused modules.
- Library modules (vjuga style) use `node:test` + `node:assert/strict`, adding no
  runner dependency; app code keeps its configured runner. Dev-only tools for
  benchmarks (`mitata`) and property tests (vjuga `Property`, else fast-check)
  are allowed in both.
