# Testing: a guard that can fail

Read this when you write or review a test, a CI gate, or any check whose
green you will quote as evidence. [Runner and coverage](runner.md)
holds the mechanics (runner, coverage, layout); the evidence gate says every test
names its mutation; the craft skill § The instrument is
part of the build says ship a positive control. This file is how those
fail in practice, and what a guard needs so it cannot fail silently.

Each rule carries the defect that taught it, from an agent-written codebase.

---

## An unfailed guard is an untested guard

Writing a guard feels like checking, so the author stops checking it. In one
audit, every hole in a set of fresh guards was found by someone who had
**not** written them. Guard-checking is a separate step from review:
review asks "is this correct?", guard-checking asks "can this fail?". Give
test code the same second reader as product code.

Three failure modes, each found in the fix for the one before:

1. **A green suite is not evidence that code runs.** One cleanup removed 49
   tests asserting the behaviour of code that never executed in production.
2. **Nor that behaviour is correct.** Three tests certified a defect as
   intended: the fixture was the only place the defective path fired.
3. **An absence assertion with no positive companion passes against
   nothing.** `not.toContain(x)` over an empty string, an error response or
   a failed import is free.

## Companion and control are properties, not steps

A procedural rule ("add a positive", "run one control") invites stopping at
the first rung. State the two as properties:

| | must be |
|---|---|
| **companion** | a string only the system under test could have **produced** for this fixture |
| **control** | a break the test could only **survive** if the property under test were really absent |

Both demand the same thing: rule out every path except the one you claim to
test. Severing at the point of use is convenient; severing at the source is
decisive.

**Four ways a companion fails:**

- **wrong subject**: the positive lands on the response header while the
  absences run on the body; on the system message while the absences run on
  the user message;
- **wrong producer**: a page that inlines a client bundle satisfies a markup
  assertion from the bundle's source text; a prompt builder satisfies it
  from its own template literal;
- **too loose**: `toContain('order-card')` also matches `order-card-title`;
  legacy `node:assert` `equal` / `deepEqual` coerce with `==`, so `'200'`
  passes for `200` — import `node:assert/strict`; Vitest/Jest `toEqual`
  ignores `undefined`-valued keys — use `toStrictEqual`;
- **absent**: the guard cannot fail at all.

Scope is the **subject**, not the module. Two builders producing the same
string is a shared fixture; two producers *inside the thing asserted on* is
the hole.

**The pair is the unit.** A template string proves the path executed; a
fixture string proves the data arrived. Neither alone suffices.

**When no companion can exist, use a differential.** If every input is
absent by design, run the same builder on a populated fixture and require
the material there while it is absent from the emptied one. Absence then
means omission, not breakage.

**The obligation recurses.** A control is a guard and needs its own
control. It ends at a break decisive enough that surviving it is
impossible, not after a fixed number of rungs.

## A control nobody reads is an absent control

A control's design ends at "does the firing reach someone who will act, when
it matters?", not at "does it fire?".

- **False-flag rate is a correctness property.** A query classifier that
  flagged 4 of 5 safe queries was acknowledged on reflex; a firing that is
  always dismissed is equivalent to no firing.
- **Progress of a long mutation goes on screen, unbuffered**
  (the relational-databases skill § Hosted / shared-budget SQLite).
- **A health check that writes to a table nobody opens is detection without
  an alarm.** A pipeline was dead for 11 days while its failure-rate metric
  wrote `critical` every 15 minutes. An alarm is complete when a failure
  changes something a person already watches (an issue in their queue).
  An unreadable input is its own state (`blind`), never "clear", so a
  revoked token cannot close an open alert. Replay the trigger against the
  real series: silent on ordinary nights, fires within N minutes of the
  real outage. Probe the credential the alarm job actually has, not yours.

## Property or diff

A guard works when the correct end state is a **property** of one tree. If
the old text is right on its own branch and wrong only relative to a
sibling's change, no test on either branch can express it; the hazard lives
in the merge. Run the mutation battery on the **integration tree**: two
stacked PRs each passing says nothing about the merge, and git merges a
semantic conflict cleanly (one branch's test asserted an upsert ran once,
the other made it run twice).

---

## Assertions that cannot fail

- **"Touched nothing" forbids instrumentation.**
  `expect(db.prepare).not.toHaveBeenCalled()` is satisfied only by
  recording nothing, so the change that would expose the defect turns the
  suite red. Assert what was done, not that nothing was.
- **A shared mock object reports the wrong call.** A mock DB that returns
  one statement object for every `prepare` makes `bind.mock.calls[0]` the
  first bind of the whole run. When two writers hit one table the table
  name does not separate them; assert on a literal in the `VALUES`.
- **A region computed from the artifact can be empty.** "The score must not
  appear between this heading and the next `##`" was vacuous: real content
  has `##` subheadings, the region was two characters, and the test passed on
  the defect it targeted. Anchor on a marker **you** emit, and assert the
  region is non-empty before asserting on its contents.
- **Extract-then-compare can compare the wrong thing.** `/ORDER BY [^)]*?(?= LIMIT)/g`
  cannot cross `)`, so any clause with a function call fell through to a
  different clause. It still went red on desync, comparing wrong strings.
  Assert that extraction matched what you meant, then compare. Read the
  failure message, not the red tick.
- **An assertion that never runs cannot fail.** The only `expect` inside a
  `catch` passes when nothing throws; an `expect` in an un-awaited `.then`
  or callback, or an un-awaited `expect(p).rejects`, finishes after the
  test. Use `await expect(p).rejects.toThrow(...)` and `expect.assertions(n)`
  (Vitest/Jest), or `await assert.rejects(p, ...)` and `t.plan(n)` (`node:test` — it counts only `t.assert.*` calls and subtests, so assert
  through `t.assert` in the callback, and pass `{ wait: true }` when it fires later),
  where a callback must run.
- **An absence over a sweep needs a positive hit in the same sweep.**
  `rg` skips a file containing a NUL byte without a word; `grep -r` may
  print only "Binary file matches", with no line. Use `-a` with either.
  `pgrep -f <pattern>` can match the shell or wrapper that invoked it: match
  the exact process (`pgrep -x <name>`, or anchor the `-f` regex on the
  interpreter plus script path) or exclude the wrapper's PID.

## Runners that report green over a failure

- **Read the `Test Files` line, not the test count.** A syntax error made 2
  of 3 files fail to build; the runner printed `Tests 7 passed (7)` from
  the survivor. Know the expected count, and assert it: `node --test` with a
  glob that matches nothing prints `tests 0` and exits 0 (as does
  `passWithNoTests`), so an exit code alone is green over zero tests.
- **A mutation harness reads the exit code, not a glyph.** Grepping the
  runner's `✗` missed an ANSI code after it, so every killed mutant read as
  survived.
- **A surviving mutant can be equivalent.** Prove it before writing a test:
  `pa <= pb` to `pa < pb` survived because when `pa == pb` the other
  constraints force the same output. No input distinguishes them.
- **A focused test hides its siblings.** Under `node --test --test-only` a
  committed `test.only` runs one test, reports `fail 0`, and does not list
  the rest even as skipped. Vitest lists them as `skipped` — a non-zero
  skipped count on a green run is the tell — and fails a focused file only
  when `CI` is set (`allowOnly` defaults to `!CI`), so a CI job without `CI`
  passes. Fail CI on a committed `.only(` / `only: true` with a
  no-focused-tests lint rule, never pass `--test-only` in CI, and assert the
  expected count per file.
- **A cached task runner is not a verification.** A build cache replays
  success for inputs it has seen; force the run when the green is evidence.
- **An updated snapshot is a new expectation.** `vitest -u` or a regenerated
  fixture turns red green by recording whatever the code now does, defect
  included. Diff the snapshot hunk and classify every line before
  committing it, as with a corpus diff (§ Seams between modules).
- **A drift test over a gitignored file passes only where it was built.**
  Enumerate the files the generator emits (not the committed list) and
  require `git ls-files --error-unmatch <f>` to succeed for each — plain
  `git check-ignore` never reports a tracked path as ignored, so it cannot
  fail on a committed file (use `--no-index` if you check ignore rules).
  Seed one deliberately ignored output and watch the check fire.

## The suite tests a different program than production

- **The runner can resolve modules differently from the runtime.** In a
  monorepo the test runner aliased a workspace package to source; a script
  loading it through Node's resolution got CommonJS semantics (no
  `"type": "module"`), and every `export *` in the barrel was dropped: the
  namespace had three keys. 850 tests were green. Run each new entry point
  once for real (`import * as m from 'pkg'; console.log(Object.keys(m).length)`),
  and prefer explicit named re-exports in a barrel that non-bundler code
  imports.
- **A workspace can sit outside every gate.** A monorepo reported
  `10 successful` for test and `9 successful` for typecheck: one workspace
  had no `typecheck` script, and its test `include` glob missed the new
  directory. Compare task counts across gates before quoting either; read
  the runner's include globs for a file you just added. Outside a gate,
  check by hand and say so in the PR.
- **The package you edited is not the artifact that builds.** A schema
  string held in a template literal broke five dependants on one backtick
  while its own package stayed green. Build the dependants.

## Use one clock for time-sensitive integration tests

A test fixed the application clock, but its SQL used the database's
`now()` to select recent rows. The fixtures fell out of the query's
rolling window as CI days passed. Freezing JavaScript time only affects
the JavaScript process.

For a rule evaluated as of a particular instant, capture that instant at
the operation's entry point and pass it to each layer that applies the
rule, including SQL. Bind the instant as a query parameter and derive both
window bounds in the rule's time zone. Anchor fixture timestamps read by
the rule to that same clock, including timestamps that a database default
would otherwise fill. When order matters, seed distinct timestamps so the
expected order stays deterministic.

For a rolling window, keep the stored rows fixed and move the as-of
instant across each boundary the rule enforces. For example, assert that a
row qualifies within the window and disappears once it ages out. If the
rule also excludes future rows, check that the row is absent before it
becomes eligible. A test of aging out can pass when only the lower bound
uses the supplied clock.

## Seams between modules

- **Test a gate with the generator it reads.** One module emitted
  `<span class="x">`; the gate that read its output recognised only
  `x-ref, sup`. Both suites were green, and most real outputs failed the
  gate. Run the generator's samples through the gate in
  one test, in whichever repo vendors both.
- **A matcher shared by two readers needs a corpus diff.** Tightening a
  matcher for one reader silently changed the other's answers; 54 unit
  tests stayed green. Save the old module (`git show HEAD:<file>`), run old
  and new over the real corpus, diff the outputs, and explain every hunk.
  When replacing a regex alternation with a scanner, keep the alternation's
  tie-break.
- **A transform's positive control is identity on the unchanged input.**
  Before re-rendering an artifact with a new template, run the splicer with
  the **old** template: it must reproduce the artifact byte for byte (a
  diff is a stale spec or a lossy parse, caught before it hides in the
  intended change). Then require idempotence, then diff the visible text
  old vs new and classify every hunk.

## Diagnostics that blame the wrong party

- **`spawnSync` beside an in-process server deadlocks, and the error blames
  the child.** The child called back into a server whose event loop
  `spawnSync` was blocking, and reported itself busy. Use async spawn whenever the process also serves.
- **A driver's encoding bug surfaces as a protocol error, and the client
  does not say which parameter.** Bun 1.4.3's built-in Postgres client
  mis-encoded a JS `number[]` parameter; the server rejected the message
  with "insufficient data left in message". Bun 1.4.4 on macOS did not
  reproduce it; whether that is a fix or a platform difference is
  unchecked, so keep the workaround until a test on the production
  platform passes without it. The same client bound a JS `number` of 2^31
  or more as `int4`, which overflows. Read the server log (it names the statement), then pass the
  array as a literal string with an explicit cast (`$2::int[]` with
  `'{1,2,3}'`) and large integers as `BigInt`. Pin the runtime version in
  CI to the one production runs; a different patch release is a different
  driver.
