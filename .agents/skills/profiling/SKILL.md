---
name: profiling
description: Locate CPU consumption, allocation churn, retained heap, off-CPU latency, event-loop stalls or contention in a running workload. Use when a service slows, a queue grows, memory creeps, or a hot-path change needs before/after CPU and memory evidence.
---

Pick one affected unit (request, job, batch or frame) and reproduce its distribution. Record wall time, completed work, error count, process/thread scope, runtime version, host, concurrency and clock. Compare a healthy run under the same traffic. If throughput drops while CPU stays low, collect queue, wait and scheduling evidence before changing a loop.

| Observation | Collect | Read and challenge |
|---|---|---|
| Cores busy, throughput capped | Time-based CPU samples with stacks, on and off the changed path | Sum leaf self samples to locate executing code. Inclusive weight also includes descendants. Flame graph width is event count, horizontal order usually stack grouping. A timeline or flame chart preserves chronology. |
| Wall latency high with few CPU samples | Timestamp queue admission/start/end, I/O start/end, wakeup and runnable-to-running gaps | Partition each request's critical path. Concurrent spans overlap; summing all spans overcounts wall time. An idle JS thread cannot tell which remote service stalled. Correlate trace/attempt IDs across the handoff, and check omitted or sampled-out failures. |
| Event loop misses deadlines | Sample built-in loop delay and utilization; record interval and convert ns to ms | A high-utilization loop can be doing productive work. A slow dependency can make requests slow with low loop delay. Pair with stack or scheduler samples over the same window. Let the monitor tick before and after the suspect interval. |
| Heap grows between collections | Record heap, external, ArrayBuffer and RSS time series with live-set size and workload | Distinguish allocation rate, post-GC retention, native/external growth and allocator fragmentation. Snapshot equivalent lifecycle points on an isolated replica with memory headroom. Compare object counts, dominators, retained size and paths to roots. Find the owner that should release the reference. |
| CPU time increases with threads | On supported Linux, `perf stat -e cycles,instructions,branches,branch-misses,cache-misses -- <workload>`; inspect available events with `perf list` | Divide by equal completed work. Check multiplexing, topology, frequency, permissions and kernel visibility. Context switches alone cannot identify a lock. Collect blocking/wakeup stacks and lock owner or queue wait. Test reduced contention with fixed work. |

**Collect a profile.** In this skill directory, run the commands below. The [bounded profiling fixture](scripts/profile-orders.mjs) makes the same 4.8 million pricing calculations in every mode and checks the result against a closed-form sum. The wait arm sleeps between equal batches. Churn overwrites a 128-slot ring; retain also keeps every eighth record.

```sh
out=$(mktemp -d)
for mode in cpu wait churn retain; do node --expose-gc scripts/profile-orders.mjs "$mode"; done
node --cpu-prof --cpu-prof-interval=200 --cpu-prof-dir="$out" scripts/profile-orders.mjs churn
node --heap-prof --heap-prof-interval=4096 --heap-prof-dir="$out" scripts/profile-orders.mjs retain
```

Open CPU profiles in DevTools Performance and sampling heap profiles in Memory, or inspect the JSON. Match CPU sample IDs to `nodes[].id` and read the stack; use `timeDeltas` if periods vary. In a heap profile traverse `head.children` to the allocation site and inspect `selfSize`. A sampled heap file can omit allocations already collected. For short-lived churn use a cumulative allocation counter where supported or a GC trace over a fixed workload. Retained-size snapshots answer a different question from sampled allocation stacks. In this fixture the churn and retain counters both climb; only retain keeps hundreds of thousands of extra objects alive after GC. Forced GC perturbs latency: use separate runs for timing.

**Native code and observer effects.** For a native CPU hotspot on Linux, sample a scoped process with `perf record -F 99 -g -- <command>`, then inspect `perf report`. Enable runtime-supported JIT symbol maps (check Node's V8 options for `--perf-basic-prof` or `--perf-prof`) before recording. Verify named JS frames and the percentage of unresolved frames. Missing symbols, optimized-away frames, GC helper threads, safepoint bias, async gaps and sparse samples all change interpretation. On macOS use Instruments Time Profiler or System Trace for scheduling. Compare instrumented/uninstrumented throughput and tail latency; collect shorter isolated captures if collection changes the symptom.

Return the dominant resource and observation, competing explanation, command and artifact, equal-work check, and the smallest intervention that would distinguish the explanations. The [hot-path verification procedure](references/hot-path-gates.md) includes native/JSC tier checks, caller IC evidence, an allocation-rate probe and the 5% review threshold. A stack locates a cost. Compiler traces explain a suspected optimization mechanism; a fresh-process benchmark determines the size of its effect.
