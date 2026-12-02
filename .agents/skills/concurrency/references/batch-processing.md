# Batch processing

Batching is one of the highest-leverage performance techniques on every level
of the stack — but it is also one of the easiest to get wrong. Apply it
deliberately, with measurement, not reflexively.

## Why batch — CPU and cache locality

Modern CPUs are designed for tight loops over contiguous memory. The
**instruction cache** stays hot when one loop body executes N times against
fresh data, and the **data cache** + hardware prefetcher can improve
throughput on suitable sequential workloads. Dispatching through unrelated call sites can disrupt that locality; compare the actual access patterns.

This compounds with contiguous typed-array storage: typed arrays + a tight
batch loop is the canonical cache-friendly shape. Per-item dispatch through
unrelated functions, mixed object shapes, or scattered allocations defeats
the prefetcher and leaves the IC churning.

## Batching is more than `map`

A real batch operation is not `items.map(processOne)`. The batch function
gets to do things `map` cannot:

- **Cache derived values once per call** — parsed config, compiled regexes,
  prepared statements, header buffers, schema validators. Hoist them out of
  the per-item path and reuse across all N items.
- **Reuse pre-allocated scratch buffers and pool objects**. One
  `Uint8Array` allocated once and rewound between items avoids N backing-store
  allocations (typed arrays pay more per allocation than plain temporaries);
  reuse other objects when their allocation rate shows GC pressure.
- **Coalesce I/O** — one syscall, one network round trip, one transaction —
  instead of N. This is where `sonic-boom`/`pino` get their throughput:
  buffer batching to amortize syscall overhead.

Name the cost amortized across items. If every item still dispatches and allocates independently, measure whether coalescing the I/O alone pays for queue overhead.

## Always profile — small batches can lose

Batching is not free. It introduces:

- Queue maintenance and array growth on the producer side.
- Iteration overhead on the consumer side.
- Latency from waiting for the batch to fill.
- Sometimes extra allocations (the batch container itself, parameter
  arrays, intermediate result arrays).

For small N, or small per-item work, that overhead can exceed the
amortization gain. **Profile both ends of the expected size distribution**,
not just the favorable one. Measure allocated bytes and elapsed time per completed item. Run with N=1, N=10,
N=100, N=1000, compare per-op cost.

If the curve is flat or worse at the low end, either raise the minimum
batch size with a flush timer, or skip batching for that path.

## `AsyncLocalStorage` and lost async identity (Node / Bun)

A batch handler typically runs in a single async context — whichever one
happened to trigger the flush. If items originated from different requests
or traces, the per-item ALS context is **lost**: request-scoped loggers,
distributed tracers, OpenTelemetry baggage, and tenant scoping silently
attribute work to the wrong request, or to none at all.

This is rarely caught in tests and is brutal to diagnose in production —
logs and traces look superficially correct but reference the wrong
identity.

The fix: at enqueue time, capture **only the trace identifiers** the
downstream observer needs and restore them around the per-item callback
in the flush loop. Capturing the entire ALS store pins request bodies,
spans, and large objects in memory until flush — a slow heap creep at low
traffic.

Production code should wrap this state in a `make()` factory with
`unique symbol` private fields. The example below uses module-scope state for readability.

```ts
import { AsyncLocalStorage } from 'node:async_hooks';
import * as Result from '@dolphin278/vjuga/Result.js';
import { BatchError } from './errors.js'; // Error subclass — typed application error
import type { Payload } from './types.js';
// `handle` is supplied by the caller — an async per-item handler.
declare function handle(p: Payload): Promise<Result.Result<void, BatchError>>;

interface TraceContext {
  readonly traceId: string;
  readonly spanId: string;
}

const als = new AsyncLocalStorage<TraceContext>();
const QUEUE_LIMIT = 1000;

interface QueuedItem {
  readonly payload: Payload;
  // Trace IDs only — capturing the whole ALS store pins request bodies,
  // spans, and large objects in memory until flush. Authorization-relevant
  // identifiers (tenant ID, scopes) need different handling — see below.
  readonly trace: TraceContext | undefined;
}

const queue: QueuedItem[] = [];

// Bounded — caller must back off when this returns false.
export function enqueue(payload: Payload): boolean {
  if (queue.length >= QUEUE_LIMIT) return false;
  const ctx = als.getStore();
  queue.push({
    payload,
    trace: ctx === undefined ? undefined : { traceId: ctx.traceId, spanId: ctx.spanId },
  });
  return true;
}

// Hoisted to module scope — one allocation, not per-iteration.
// Wraps `handle` so synchronous throws AND rejected promises become
// Result.err entries. Without this, the first failure aborts `flush` and
// silently drops every item already removed from `queue` by `splice`.
async function runItem(p: Payload): Promise<Result.Result<void, BatchError>> {
  try {
    return await handle(p);
  } catch (cause) {
    return Result.err(new BatchError('handle threw', { cause }));
  }
}

export async function flush(): Promise<readonly Result.Result<void, BatchError>[]> {
  // splice snapshots-and-clears in one call: items enqueued during the
  // awaits below land in the (now empty) queue and survive to the next flush.
  const drained = queue.splice(0, queue.length);
  const results: Result.Result<void, BatchError>[] = [];
  for (const item of drained) {
    // Variadic `als.run(store, fn, ...args)`. `runItem`
    // already converts every failure mode to Result.err, so sequential
    // `await` actually delivers the per-item isolation it claims.
    results.push(
      item.trace === undefined
        ? await als.exit(runItem, item.payload) // no context: do not inherit the flusher's
        : await als.run(item.trace, runItem, item.payload),
    );
  }
  return results;
}
```

**Authorization context is not trace context.** `TraceContext` above is
deliberately tracing-only. If a tenant ID, user ID, or scope claim is
load-bearing for authorization, do **not** widen `TraceContext` and rely
on it — a `handle` that mistakenly reads the wrong field then leaks
across tenants. Either batch at finer granularity (one queue per
tenant) or push the authorization identifier into the payload itself,
where downstream `WHERE tenant_id = $1` checks can use it.

**Sequential await scales linearly.** `flush` above takes `N × per-item
latency` end-to-end. For 1000 items at 50 ms per item this is 50 s —
longer than any reasonable SIGTERM drain budget or HTTP timeout. If the
per-item handler crosses the network, cap concurrency with K
workers that each pull the next index from a shared cursor (a `p-limit`-style
pool), awaiting `Promise.allSettled` on the K workers — not `allSettled`
over fixed chunks of K, where each chunk waits for its slowest item; keep the `runItem`-wrapping pattern so failures stay isolated.

**ALS overhead is real.** Every `als.run` call has measurable cost
(improved via `AsyncContextFrame`: opt-in by `--experimental-async-context-frame` on Node 22, default from Node 24, still nonzero on Bun and
older Node). On tiny per-item work (microseconds), per-item ALS can
dominate the budget — profile this trade-off explicitly.

**Bun parity is not guaranteed.** Bun supports `AsyncLocalStorage`, but
its propagation across `setTimeout`, `setImmediate`, `queueMicrotask`,
and `Promise.then` boundaries has historically lagged Node. Verify
context survives a flush boundary on your target Bun version before
relying on it; do not assume Node-identical behavior.

## Operational concerns

ALS-correctness and DB protocol limits are the obvious failure modes.
The non-obvious ones bite at runtime, not in tests. Address every item
below before shipping a batched writer:

- **Partial failure.** Decide what happens when item 3 of 100 throws.
  Sequential-await + `Result<T, E>` per item (as in the example above)
  isolates failures and preserves the rest. `Promise.all` does not — it
  rejects on first failure while other tasks continue; its rejection hides their individual outcomes.
- **Graceful drain on shutdown.** SIGTERM with N items queued must
  flush before the process exits, with a bounded drain timeout — without
  this, every deploy silently drops in-flight work. The batcher's job
  is to expose a draining API (one final `flush` plus a guard that
  rejects new `enqueue` calls); wiring SIGTERM, the drain timeout, and
  the load-balancer readiness signal lives in the process supervisor and
  HTTP layer, not in the batcher itself.
- **Cancellation propagation.** When a request is cancelled
  (`AbortSignal` aborted, client disconnected), its queued item should
  be dropped or marked aborted before flush — otherwise the batch wastes
  work and may produce billable side effects against an absent caller.
  Store the `AbortSignal` alongside the payload and check it at the top
  of the per-item handler.
- **Latency at low traffic.** Time-based flush windows that work at peak
  add a fixed latency floor at 3am. Mitigate with a low-watermark
  immediate flush, an "idle flush" trigger, or an adaptive window. The
  per-op throughput curve does not catch this — measure flush latency
  distribution separately from per-op cost. Schedule flushes with
  *chained* `setTimeout` (re-armed at the end of each flush), not
  `setInterval`: under back-pressure, `setInterval` overlaps invocations
  while a chained `setTimeout` self-paces.
- **Batcher telemetry.** Emit queue depth, flush-size histogram,
  flush-interval distribution, and drop count. Without these you cannot
  detect saturation, the low-traffic latency case above, or partial
  failures in production.
- **Bounded queue + backpressure.** A batch with no upper bound is a
  memory leak in waiting. Use the [backpressure contract](backpressure.md) at admission.
- **Cross-realm cost.** Batches that cross a `Worker` boundary via
  `postMessage` pay structured-clone cost per item — for a 1000-item
  batch of 4 KiB records that's 4 MiB of cloning per flush plus old-gen
  pressure on the receiving side. For shared mutable state across
  workers, prefer `SharedArrayBuffer` + `Atomics` over
  per-flush serialization.

For per-tick request coalescing (the GraphQL N+1 / DataLoader pattern —
collect all `loadUser(id)` calls within one tick (until pending promise
jobs drain) and resolve as one
DB query), the same ALS-and-failure-isolation rules apply, but the
queue lives for one tick, not until a flush timer. Schedule the flush after
pending promise jobs, as DataLoader's `enqueuePostPromiseJob` does
(`Promise.resolve().then(() => process.nextTick(flush))` in Node,
`setImmediate` / `setTimeout` elsewhere): a bare `queueMicrotask` flush runs
before resolvers that `await` first have called `load()`, splitting the batch.

### Async context propagation

- **Node.js `AsyncLocalStorage`** (official docs):
  https://nodejs.org/api/async_context.html#class-asynclocalstorage
  — `als.run`, `als.getStore`, `AsyncResource.bind`, propagation rules.
  Required reading before batching across requests in any traced or
  scoped-logging service.
- **OpenTelemetry — JS context propagation**:
  https://opentelemetry.io/docs/languages/js/context/
  — concrete explanation of how losing async context breaks distributed
  traces and what `context.with(...)` expects.

### CPU cache locality and data-oriented design

- **Mike Acton, "Data-Oriented Design and C++"** (CppCon 2014):
  https://www.youtube.com/watch?v=rX0ItVEVjHc
  — language-agnostic foundation for *why* tight loops over packed data
  win at the hardware level. The mental model transfers directly to
  typed-array + batch-loop JS code.
- **Ulrich Drepper, "What Every Programmer Should Know About Memory"**:
  https://www.akkadia.org/drepper/cpumemory.pdf
  — definitive reference on cache hierarchies, prefetching, and access
  patterns. Skim §3 (CPU caches) and §6 (programmer optimizations).

### Applied Node.js batching

See [sonic-boom](https://github.com/mcollina/sonic-boom) for buffered writes and [Pino](https://github.com/pinojs/pino) for worker transports.
