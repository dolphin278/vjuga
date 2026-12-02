---
name: debugging
description: >
  Investigate an incorrect value, regression, intermittent failure or conflicting
  observations when the cause is unknown. Trace the first wrong write or
  transition, distinguish competing explanations with a controlled probe, and
  verify the repair across downstream readers and already persisted data.
---

# Debugging

Describe one expected and one observed event with identities, units and a
reproduction command. Establish which binary, configuration, schema and input
actually ran. Find a nearby known-good example or revision. Preserve a failing
sample before retrying or changing logging alters the timing.

Trace one value across boundaries. Compare what entered and left each stage
for the **same** request or row. At the earliest divergence, list two causes
consistent with the evidence and one observation on which they disagree.
Change one input or condition, predict the result first, and run a positive
control showing the probe executed. An absent log with no control is ambiguous.
For a regression, bisect with a repeatable failing predicate; mark an
unbuildable or inconclusive revision skipped. A first bad commit localizes
a change. Reverse or reapply the suspected mechanism to demonstrate causality.

For a wrong displayed value, examine the stored row, every writer of that
column, and an independent reader. Stop the write that mints bad data.
Repair old rows with the **same symbol** used by the live writer. Remove the
surface patch and verify both historical and newly created data through each
reader. Layout/CSS has no producer column; a never-stored derivation is its
own producer; editorial inconsistency that no pipeline minted needs editorial
correction. A correct-looking page is insufficient evidence.

If a race disappears under instrumentation, record event order and identity;
control the scheduler or dependency at the boundary. Test a predicted
interleaving. If evidence implicates the production code, fix that race.
If fresh evidence refutes the working explanation, discard it and return to
the earliest unexplained transition. Stopping evidence includes the original
failure, a specific causal intervention, its predicted effect, and a test that
fails when the repair is reversed.
