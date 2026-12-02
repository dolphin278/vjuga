---
name: testing
description: >
  Design or review tests and CI gates that would actually fail for a named
  defect. Use for mutation checks, properties, differential or state-machine
  tests, flaky integration tests, runner isolation and coverage. Applies to
  validating behavior across generated inputs, time, retries and migrations.
---

# Testing

Write the defect first. Demonstrate the failing test with a broken implementation,
then restore the implementation and run the same command. For an integration,
give the observation a run-specific identity so an old row cannot satisfy it.
Check that the runner discovers the intended tests and propagates failures.

Choose the strongest independent constraint the contract warrants.

| Behavior | Property | Mutation to try |
|---|---|---|
| Parse and render | Valid values round-trip; invalid input returns Err | Accept a timezone-free date |
| Normalize or replay | A second application preserves the first result | Append a second suffix |
| Transfer | Total value conserved across accounts | Debit without credit |
| Order | Ordered output and unchanged multiset | Drop a duplicate |
| Batch | Same per-item outcomes as individual execution, including order where contracted | Skip the trailing partial batch |
| Retry | Replaying one logical request leaves one durable effect | Generate a new identity per attempt |
| Migration | Surviving rows preserve meaning under old and new readers | Re-read a mutable field during backfill |
| State machine | Legal generated action histories agree with a simpler model | Permit a refund before capture |
| Optimization | Compare against an independent obvious implementation | Reuse stale scratch between calls |
| Metamorphic relation | Change the input in a way with a known effect on output | A unit conversion changes a dimensionless ratio |

Generate valid data by construction, count accepted cases, and include
boundaries and deliberately invalid transitions. Save the smallest failing
input and its action history. Replay against the specification and oracle:
a bad generator, an invalid property and an implementation bug require
different repairs. Prefer a concrete example when no useful invariant exists.

An intermittent failure has a cause. Inject the clock or dependency and share
it across process boundaries. Keep a live multi-process check in its sequential
gate if that gate already runs it. Give a child a timeout well inside its test
budget so its hang is identifiable. A production race needs a product fix.
Increasing timeouts, pinning a random seed or retrying CI cannot establish
isolation. A captured seed reproduces a failure during diagnosis.

Own each spawned child for the duration of its test. Register teardown before awaiting readiness, stop the child on success, failure or timeout, await its exit, and assert no process or port survives the test. Inject the shared clock through the same startup path used by the real child.

Read [test design](references/test-design.md) for positive controls, misleading
assertions, production seams and one-clock integration. Apply [runner and
coverage](references/runner.md) for JS/TS and the mandatory hot/library gate.
