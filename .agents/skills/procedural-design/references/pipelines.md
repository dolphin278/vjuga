# Why procedural

Adapted from Brian Will's *Procedural Programming HOWTO*
(<https://brianwill.github.io/polemics/procedural_programming_howto.html>),
distilled to this codex. Credit to the author; any misreadings are mine.

This reference is the architectural premise behind the JIT-level moves in
the `js-performance` skill. Monomorphism, factory functions,
free-floating operations, and typed arrays are *local* enforcement; the
pipeline shape below is the *global* shape they enforce.

## What "OOP" means here

The target of the critique is **runtime-dispatch OOP**: class hierarchies
with virtual methods, deep inheritance, mutable state shared across
object graphs, and a noun-per-file modular layout. It is *not* TypeScript
`interface` + free functions — that is already the procedural recipe
this document advocates, dressed in shape vocabulary. If your "OOP" is
`interface User { ... }` + `function setName(u: User, n: string): User`,
nothing here tells you to delete it; the interface is load-bearing
shape, not dispatch.

---

## The model

Every program transforms data:

- Servers map `request → response`.
- Interactive apps map `state + input → state'`.
- Simulations map `state + input + tick → state'`.
- Jobs map `args + files → result`.

Procedural code makes the pipeline explicit. Runtime-dispatch OOP
scatters it across a graph of mutually-calling objects. The pipeline
is the substrate-honest shape: CPU caches, allocators, the JIT's
inline caches, the reader's working memory, and `git diff` all read a
linear flow more clearly than a graph of mutual dispatch.

## What runtime-dispatch OOP costs the substrate

The V8 mechanisms, thresholds and ratios below describe observations on particular builds and workloads. Preserve the design rules. Before attributing time to a mechanism, check the engine build, actual feedback at the site and allocation or CPU profiles on representative inputs.

Five machine-substrate failures and one human-substrate failure. Each
names the signal you can investigate (or, for the human one, the signal
you can observe at review).

**Machine substrate:**

1. **Scattered data layout.** Object graphs disperse fields across the
   heap; the cache line pulls neighbours that aren't the next field.
   Signal: L1d miss rate per useful field touched; `perf stat
   -e L1-dcache-load-misses`.
2. **Allocation churn.** Fine-grained objects force per-element heap
   allocation where a flat typed array allocates once. Signal: GC
   time as a fraction of wall time; minor-GC frequency from
   `--trace-gc`.
3. **Abstraction tax.** Layered delegation adds frames, deopts, and
   call-site polymorphism the work did not need. Signal: deopt
   reasons from `--trace-deopt`; `--prof` time in stubs.
4. **Virtual / megamorphic dispatch.** Polymorphic method lookup
   blocks inlining and demotes the IC from monomorphic to polymorphic
   to megamorphic. Primary signal: `--log-ic` (read with V8's `tools/ic-processor`) showing IC state; in
   d8, `%GetOptimizationStatus` showing tier and bailout. Portable
   fallbacks for environments without V8 flags (browser, managed
   Node, Bun): a `mitata` microbenchmark where the same call site is
   exercised under (a) a single callee identity vs (b) the real
   distribution of callees — a >2× ratio in the original diagnostic was a lead to check against IC evidence. Timing alone cannot identify an IC transition.
   Heap-snapshot allocation counts and `performance.measure` deltas
   per fixed-iteration block also localise the cost. The gate below
   accepts any of these; "I don't have d8" is not an exemption.
5. **One-at-a-time processing.** Encapsulated objects encourage
   per-element method calls where the work is per-batch. Signal: a
   batched free function over the real input distribution is
   measurably faster than the per-element dispatch.

**Human substrate (the reader and the review process count):**

6. **Long, branching call chains.** Bisecting a failure across mutual
   dispatch is O(N) method hops; bisecting a pipeline is O(log N)
   stages. Signal: time-to-isolate during incident response;
   reviewer can name the stage that owns each mutation. This one is
   stylistic if you treat humans as outside the substrate; this
   codex treats them as inside it.

> If you cannot name the signal for a complaint, you have a stylistic
> preference. The list above is heterogeneous on purpose: machine
> signals are profileable, human signals are observable in review —
> both are real, neither is the other.

## Structural failure modes

**Over-modularity.** "If modules are good, more modules must be
better" is wrong. Module boundaries do not delete complexity; they
push it across lines, where it grows tangled cross-references. A
module's boundary earns its keep only when the abstraction is
*load-bearing* — a queue, a pool, a parser — not when it merely
re-files a record type.

**Data types are not modules.** A `User` record does not need a
module. Data shapes live in `types.ts`; the operations live with the
pipeline stage that owns them. Conflating "this is a noun" with
"this deserves its own file" is the source of most ping-pong call
graphs.

**Ping-pong call graphs.** Tiny objects calling each other to do
anything are unreadable, unprofileable, and inline-cache hostile. The
JIT optimises *along a hot path*; a hot path that zigzags through
fifteen tiny methods is fifteen call sites, not one algorithm.

## Discipline

### D1. Concentrate mutation within the stage that owns it.

Per-element mutation inside a stage is fine and often required to
avoid allocation churn — that is the in-place case D7 carves out.
What is forbidden is mutation *across* stages: the boundary between
stages must be a fresh value (or a typed sentinel-initialised one),
so the bisection in D4 has a clean fence to look at. The stage that
owns mutation is short and obvious; do not dump unrelated logic
there.

### D2. No implicit external state in core logic.

Functions take what they need as arguments. No reads from globals,
no writes to globals, no I/O inside the transform. Acceptable
globals: the runtime's loggers, allocators, and process-lifetime
constants. Mutable config, caches, and clocks must be passed in —
exactly so tests can inject them and benchmarks can hold them still.
When a stage *does* I/O at the pipeline edge, wrap **every await that
consumes the network** — `fetch` and the body *stream* through a capped
`res.body` reader (a byte limit enforced while reading; not `text()` /
`arrayBuffer()` / `json()`) — not the `fetch` call alone; keep
parse/shape-reading outside that `try`. The `distributed-systems` skill covers retry classification.

**Immutability of constants is non-trivial in JS.** `Object.freeze`
is shallow; nested fields remain mutable and writes to frozen props
throw only in strict-mode code (ES modules, TS output) and only on the path
that mutates; a sloppy script ignores them silently. Use `as const` plus
`readonly` types end-to-end for compile-time enforcement, or wrap
deep-freeze at startup (and assert it in tests). A private field restricts access to its name. Both a class and flat data require a separate guarantee for objects reachable through a shared reference.

### D3. Design data first; let code follow.

For every shape, ask: minimal encoding? Pointer-chain or integer
index? Inferable or stored? Flattenable to a typed array?
Runtime-dispatch OOP designs data around the code's noun graph;
procedural design lets the data shape decide the algorithm.

**Typed-array aliasing precondition.** When two stages share an
`ArrayBuffer`, views of different element types (`Int32Array` over
the same bytes a later stage reads as `Float32Array`) silently
alias — TS treats the view classes as unrelated; writes through one
view corrupt reads through the other with no exception. Either
own the buffer per stage, or document the aliased layout at the
buffer's allocation site (the `mechanical-sympathy` discipline of recording a substrate-dependent decision where it lives).

### D4. Keep the pipeline bisectable.

Stages with explicit inputs and outputs let you binary-search a
failure: "stage 3's output is wrong; stage 2's was right." A graph
of mutual calls hides which node is at fault. Bisectability is the
signal that the pipeline is, in fact, a pipeline.

### D5. Lock shape at the first write; use typed sentinels for unknown fields.

Hidden classes are set on the first write order *and* the
representation tag at each slot (Smi / double / tagged). Build the
full record in one object literal at the stage boundary, and
initialise every field with a value of its final representation —
`0` for integer fields, a double for fractional ones (`Number.NaN`, not `0`: a Smi `0`
later overwritten by `1.5` changes the field representation and the map),
`""` for strings, `null` or `undefined` for object references
(equivalent). For a numeric field, `undefined` widens the slot to Tagged in
place — no map change, but the field loses its Smi/double specialisation;
Smi → double is the case that changes the map.

**Include downstream-derived slots from the start.** If a later
stage will compute a `c` field on the record, the upstream literal
must already have `c` initialised to its representation sentinel.
This is the precondition for D7's in-place mutation; without it,
D7 reintroduces the map transition this rule was meant to prevent.
The shape of the record is a *contract across the whole pipeline*,
not just across the stage that constructs it. For the JIT mechanism see
the `js-performance` skill on representation changes; the double-write section covers fields mutated after construction.

### D6. Batch is the procedural answer to one-at-a-time — for homogeneous elements.

When the work is per-element but the cost amortises (DB round-trip,
sort, vectorised op), the pipeline stage processes an *array* of
elements, not a single one. This presumes elements share a shape.

**Heterogeneous input (scene trees, AST walks, mixed-type events):**
partition by type at the stage boundary into homogeneous arrays,
then run the per-type batch. A giant `switch` on a string tag in
the hot loop is a valid first form: source-literal tags compare by
pointer and the arms stay monomorphic (measured: a 6-arm switch beat
megamorphic class dispatch 5×). Partition when the per-kind work is
large enough that per-kind batches pay off — measure; then dispatch
monomorphically per partition.

**Amortise the partition allocation.** Re-allocating buckets per
tick at 60Hz pays Signal 2 (allocation churn) back to itself. Own
the buckets at the stage's lifetime: keep one `Array<T>` per type
on the stage at its high-water length plus an integer count; reset the
count to 0 each tick, write by index, read only `[0, count)`. Not
`length = 0`: V8 then drops the backing store and regrows it every tick
(measured ~172 KB vs ~0.6 KB allocated per tick for 5000 elements).
The arrays' backing storage and hidden class stay stable; only the
count moves. When elements are objects, clear the tail after the tick
(`bucket[i] = undefined` for `i` in `[count, prevCount)`) or store indices in
a typed array — otherwise a spike tick pins its elements until overwritten.

**Small-N carve-out.** Partition has a fixed cost (one pass to
classify, one bucket per type). Below a break-even point the
tagged-callsite (per-element function lookup from a small
function table indexed by type-id) is cheaper than partitioning.
Measure with `mitata` on the real input distribution and record the
element count where partitioning breaks even; skip it below that count.
The decision is empirical, not doctrinal.

### D7. Priority order when disciplines collide.

When D1 (avoid scattered mutation) appears to fight D5 (lock shape at
the first write) on the per-element hot path, the rule is:

- **In-stage, per-element work**: mutate in place. The element does
  not cross a stage boundary; D5's "first write" was the element's
  construction, not this update. Allocation churn (Signal 2) wins
  over "new shape per derivation."
- **Cross-stage handoff with a *different* shape**: return a new
  object literal built monomorphically. D5 applies; the new shape
  is the new contract.
- **Cross-stage handoff with the *same* shape plus one derived
  field**: still mutate in place inside the owning stage and pass
  the same reference — *provided* the slot was sentinel-pre-allocated
  in the upstream construction (D5). Updating an existing slot is
  the boring case; *adding* a slot is the map-transition D5 forbids,
  so D7 here is dependent on D5 having already done its job. If the
  upstream literal does not own this slot, you have a shape change
  and the previous bullet applies: return a new shape.

## Where pipelines need help

Pipelines describe one pass over a domain. Real systems have:

- **Multi-event flows** — async tasks, retried jobs, scripted
  sequences, long-lived sessions. Express the cross-pass state as
  an explicit machine (enumerated states, transitions, persisted).
  Placement rule: the SM transition function *calls* the pipeline,
  passing the current SM state as a named argument to the first
  stage; the pipeline stages read the state but do not mutate it.
  The transition function — not any pipeline stage — produces the
  next SM state from the pipeline's output. This way the pipeline
  remains a pure transform and the SM owns all cross-event
  mutation. A WebSocket session-handler is the canonical case:
  `onMessage(id, msg) { const s = sessions.get(id); const out = pipeline(msg, s);
  sessions.set(id, applyTransition(s, out)); }` — the SM's holder stores
  the next state; reassigning a parameter would only rebind a local.
- **Streaming / unbounded input** — the pipeline still applies per
  chunk; the cross-chunk state is a small, named, owned object
  handed through the stages (bound the buffer and slow the producer when the consumer lags).
- **Plugin / late-bound dispatch** — resolve the function reference
  *once*, at registration. The IC state of the dispatch site is
  fixed by the *callee identity at that site*, not by the body of
  the callee — so a single shared `map.get(key)(args)` will go
  megamorphic at the **second** distinct callee: a call on a function
  value has no polymorphic state (the observed ~4 limit applies to property loads;
  `o.m(x)` over ≤ 4 receiver maps can still be inlined). Three recipes, picked by handler count and shape:
  (a) **Small, known set** (≤ a handful of handler *classes* — same
  invocation shape per class, fixed at startup): emit a `switch` on
  a small literal union of handler kinds, with one call per arm. Each arm is
  its own IC and stays monomorphic.
  (b) **Many handlers, group by invocation shape**: partition the
  registry by handler shape (per D6) into a stage per group, then call a
  stable target from that group’s loop. Sharing a signature alone does not
  unify the identities of different function objects.
  (c) **Many handlers, single shape, truly dynamic**: accept that
  this *is* megamorphic and amortise differently — route to a
  worker per group, batch requests by group so each group's loop
  is hot, or hoist the work out of the latency-sensitive path.
  Pretending recipe (a) scales to hundreds of handlers builds a
  switch too large to keep each arm hot; partition instead (D6).

## When to choose what

A real call site usually maps cleanly to one column:

| Property of the work | Pipeline | State machine | Per-kind partition |
|---|---|---|---|
| Single pass over homogeneous input | yes | — | — |
| Single pass over mixed-type input | — | — | yes |
| Spans multiple events / ticks / retries | as substrate | yes (on top) | — |
| Late-bound dispatch known at startup | as substrate | — | many handlers: yes; small known set: `switch` per kind (recipes (a)–(c)) |
| Late-bound dispatch known per request | — | — | yes, plus monomorphic site per partition |
| Long-lived per-session state | as substrate | yes | — |

Multiple rows can apply to the same call site — e.g. a WebSocket
handler is both "single pass over homogeneous input" *and*
"long-lived per-session state." When rows compose, apply the
placement rule from the "Multi-event flows" bullet above: the
state machine wraps the pipeline; the pipeline is invoked from
the SM transition function and reads SM state as a passed
argument. The procedural pipeline is the default for the
transform itself. State machines, workers, and partitioned
dispatchers sit *around* the pipeline; they do not replace it
and they do not scatter mutation back into it.
