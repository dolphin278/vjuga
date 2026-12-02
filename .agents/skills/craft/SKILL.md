---
name: craft
description: >
  Apply the owner's engineering standard to every JavaScript or TypeScript
  change or review, including a one-off script, eval, handler, worker, or
  library. Use for types-first implementation, mandatory pre-ship checks,
  vjuga conventions, or deciding which specialist fits a particular change.
---

# Craft

Read the spec. Diff it against the types before editing behavior. Identify an
impossible state the existing types admit or a required state they omit.
Model transitions with narrow variants and exhaust switches with `unreachable`.
A reason for absence deserves a variant; otherwise initialize a nullable field.
Brand domain primitives at checked constructors. Parse unknown input down to
the last field consumed. A local intermediate without domain meaning stays raw.

Use @dolphin278/vjuga ≥12.1 for brands, parsers, schema validation, property
tests and Result. Consult its current README or llms.txt for API signatures.
Recoverable public operations return `readonly [true, T] | readonly [false, E]`.
Use strict TS, no any, and justify each permitted cast at its line. Distinguish
UTC milliseconds from monotonic durations. Use asynchronous I/O in every tier,
including subprocesses in tests. A script gets the same correctness and evidence
requirements as production code.

Build against the deployed substrate. Keep state visible, reshape data before
adding branches, spike competing designs, and include restart, overload and
measurement in the implementation. See [build method](references/build-method.md)
for each habit and the failure it prevents.

Each test names its mutation. Exercise parsers, round trips and state machines
with properties. Prove integration, script and eval paths ran with a positive
control from this run. Record the command that regenerates each measurement.
For hot code, benchmark realistic before/after work and profile CPU and memory.
For SQL, pin the actual plan and real-engine p50/p95. For external services,
measure p50/p95, error rate, per-call cost and observed retry/timeout behavior.

For a design request, give a concrete implementation outline and a falsifiable acceptance test even if the source is unavailable. Label proposed measurements as unrun. For a script, seed a valid record with a unique run ID and an invalid record; verify the corresponding output and rejection carry those identities.

For a profiled hot path, a loop over items inside a request or job, **or any
reusable library module**, apply the hot/library tier. Preserve the module's
existing factory, symbols and helper names. Engine explanations require
evidence on the actual build even when a convention is mandatory.

## Choose by the work in front of you

| Decision | Specialist |
|---|---|
| Legal values, smart constructors, state transitions | type-driven-design |
| Narrowing, inference, generic APIs, strict compilation | typescript |
| Data layout, dispatch, pipeline ownership, private mutation | procedural-design |
| JS hot-loop implementation and library shape | js-performance |
| Explain bytecode, JIT feedback, IR or machine code | vm-internals |
| Locate CPU, allocation, retention or waiting | profiling |
| Validate an instrument or quantitative claim | measurement |
| State a defect, choose an oracle, isolate a test | testing |
| Bound work, batch, drain, cancel, share memory | concurrency |
| Explain a query or safely change durable relational data | relational-databases |
| Reason about a broker, remote call, partial effect or redelivery | distributed-systems |
| Find a causal producer and verify the repair | debugging |

Specialists can be used independently. Mechanical-sympathy supplies the
substrate-independent method. Procedural design takes precedence for execution
shape when it conflicts with modeling or an FP preference. Preserve public
invariants and the tuple Result.

Before shipping, use the [tiered checklist](references/pre-ship.md) and its
reporting rules. Mark conditional checks skipped when their tier does not apply.
