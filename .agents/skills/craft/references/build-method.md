# How to build

The working habits behind every change, not only library modules. Each
names the failure it prevents.

## Understand to the foundation

Read what executes, not the abstraction over it: the deployed config, the
SQL the ORM emitted, the registered handler and cron list, the runtime's
CPU, memory and request budget, the response the API actually returns.
Those are knowable; the distance between your code and the machine's limit
is waste you chose. Latency is a design constraint from the first line,
not a later optimization pass.

**Prevents:** a fix aimed at the layer you imagined while the failure lives
in the layer that runs.

## Strip to the fast, simple core

Find the inner loop and make it fast; decline the feature that slows it.
The right implementation is often a function, not a class or a framework.
Keep the code under `if` small. Remove layering that hides state; most
defects come from states the author did not know the code could be in, so
make every state explicit (the type-driven-design skill).
Write code you would publish: the next reader sees every state and the
reason for each trade-off.

**Prevents:** a defect in a state nobody enumerated.

## Rewrite when the problem has moved

Working code is disposable once the problem it solved has changed. Sunk
cost is not an argument; reuse for its own sake stretches a design past
the problem it fits.

**Prevents:** a system bent into a shape it was never designed for, paid
for at every later change.

## Measure, don't guess

Profile the loop. Measure the quantity you claim, not a proxy for it.
When unsure between two designs, build both as small spikes and keep the
one that measures better; two spikes settle what a design review argues
about.

**Prevents:** an optimisation that moved a number nobody pays for.

## Data first

Design the data structures and their relationships; the code follows.
Good taste is the special case disappearing: reshape the data so the
edge-case `if` has nowhere to live. If a shape forces a new branch, change
the shape.

**Prevents:** a branch per edge case, each one a place for the next bug.

## Work the first time in the real environment

Target the real runtime, real data size, real engine and real network
from the first run, not a local stand-in that behaves differently.
A local SQLite zero is not a production zero; a mock that never times out
is not the service.

**Prevents:** "works locally" shipped as done.

## Failure lives in the artifact

Error detection and recovery are part of the code, not a runbook. A
one-shot script must be safe to re-run and resumable after a kill. Every
long-running or queued process also has:

- a **priority**: what is shed first under overload, what must land;
- a **safe restart point**: killed halfway, it resumes without redoing or
  skipping work;
- an **overload story**: bounded queues, backpressure,
  shedding;
- a **dead-letter**: a queue without one hides its failures;
- **idempotency**: safe to run twice;
- **distinguishable retries**: a response that arrived and failed is not
  the same as one that never arrived.

Detect errors before acting on them, and keep what the operator sees in
step with what the machine did: a silent hang is not recovery.

**Prevents:** a failure that is invisible until someone notices missing
output.

## The instrument is part of the build

Ship the probe with the code. Include a positive control that would be
absent if the code never ran. When a check reads zero, suspect the check
first and re-run it unfiltered. Ask of every test what it would fail on,
and name that mutation. Never read an exit code through a
pipe; never trust a summary over the artifact it summarises. A green
signal is not a running path: build so that a dead path cannot read as
success. How tests and numbers lie anyway: the testing skill,
the measurement skill.

**Prevents:** a passing suite over a path that never executed.
