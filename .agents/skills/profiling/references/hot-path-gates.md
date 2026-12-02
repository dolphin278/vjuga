## CPU and memory profiling

**Hot code** is code a profile of the real workload shows in its top
frames, or a loop over items or ticks inside one request or job. A
request handler is not hot merely because it runs per request. Code
outside the hot tier still requires evidence appropriate to its change.

A benchmark result reports: runtime and version, input size and
distribution (real, not a toy), warm-up count, before and after numbers
with spread (p50/p99 or mitata's min/avg/max), and the commit each ran on.
A number without its baseline is not a measurement.

**Profiling is mandatory after every change to a hot-path function or data
structure.** Benchmarks confirm throughput; profiling confirms *why* the
numbers are what they are and catches regressions that aggregate benchmarks
can hide.

### CPU profiling

Use the VM's built-in profiler to verify that JIT compilation is taking the
expected path:

- **V8 (Node.js)**: Run with `--prof` to generate an isolate log, then process
  with `node --prof-process`. Check that hot functions are compiled by
  TurboFan/Maglev (not running in Ignition/Sparkplug). Use
  `--allow-natives-syntax` with `%GetOptimizationStatus(fn)` after natural
  warm-up on realistic input to assert compilation tier in tests. Forcing it
  (`%PrepareFunctionForOptimization` + `%OptimizeFunctionOnNextCall`) makes
  that assertion vacuous; use forcing only to test deopt behaviour.
- **Bun**: read `bun:jsc` `numberOfDFGCompiles(fn)` after natural warm-up to
  verify at least one DFG compilation (FTL needs separate evidence); `optimizeNextInvocation` forces the tier, so
  keep it for deopt-behaviour tests only.
- **General**: Look for unexpected deoptimization entries in profiler output.
  Count exits after warm-up and inspect a matched control.

What to check after every hot-path change:
1. The function reaches the top JIT tier after warm-up, directly or inlined into a top-tier caller. Record insufficient evidence as inconclusive.
2. No unexpected deoptimization events appear in the profile.
3. Call sites into the changed function remain monomorphic: `%DebugPrint(caller)`
   under `--allow-natives-syntax`, for each caller, shows its `Call` slot
   `MONOMORPHIC` — or, for a method call, a `POLYMORPHIC` load whose callees
   `--trace-turbo-inlining` shows inlined (`%DebugPrint(fn)` shows only the
   ICs inside `fn`), or
   `--log-ic` + V8's `tools/ic-processor` shows no transition past it.

### Memory profiling

Heap allocations in hot paths are a latency tax — the GC will collect them.
After every hot-path change:

1. **Measure allocation rate, not retained heap.** Count bytes allocated over
   a fixed number of operations without forcing GC in between:
   `v8.getHeapStatistics().total_allocated_bytes` (Node ≥ 25 — older LTS lacks it;
   Bun exposes the field but it does not count allocation, so run this gate
   under a recent Node), or the
   scavenge count from `--trace-gc`, or a sampling heap profile
   (`--heap-prof`). Default sampling heap profiles may exclude already-collected allocations, and scavenge counts depend on heap sizing. Use the cumulative allocation counter when available; distinguish proxies explicitly. A heap delta taken after a forced GC measures
   **retention** (leaks) only — short-lived garbage is already collected,
   so an allocating function reads ~0.
2. **Check for unintentional closures.** A closure created inside a loop
   allocates a new heap object each iteration.
3. **Validate typed-array choices.** If a data structure switches from
   `Array<number>` to a typed array, verify allocation and retention improve.

```ts
import v8 from 'node:v8';

// Allocation rate (Node ≥ 25): no GC between the two reads. Keep each result
// in a sink read after the loop, or escape analysis deletes the allocation.
let sink: unknown;
const a0 = v8.getHeapStatistics().total_allocated_bytes;
if (a0 === undefined) throw new Error('needs Node >= 25; use --trace-gc or --heap-prof');
for (let i = 0; i < N; i++) { sink = hotFunction(args); }
const a1 = v8.getHeapStatistics().total_allocated_bytes;
console.log(`allocated per op: ${((a1 - a0) / N).toFixed(1)} bytes`, sink !== undefined);

// Retention (leaks): force GC around the run. Fail loudly without a GC hook.
const gc = (): void => {
  if (typeof Bun !== 'undefined') return Bun.gc(true);
  if (typeof globalThis.gc !== 'function') throw new Error('run with --expose-gc');
  globalThis.gc();
};
gc();
const before = process.memoryUsage().heapUsed;
for (let i = 0; i < N; i++) { sink = hotFunction(args); }
gc();
const after = process.memoryUsage().heapUsed;
console.log(`retained per op: ${((after - before) / N).toFixed(1)} bytes`);
```

Any change that increases allocation rate by more than 5% relative to the
baseline **must** be justified with a comment explaining why the trade-off is
acceptable.

