# Target runtimes

- Node.js LTS
- Bun.sh
- Modern evergreen browsers (Chrome, Firefox, Safari, Edge)

# Performance orientation

Code should be optimized with performance according to recent developments in
most popular JavaScript engines.

## Monomorphic code patterns should be preferred over polymorphic ones

In the order of importance:

1. Avoid polymorphism - use monomorphic code patterns whenever possible.
2. Avoid megamorphic code patterns - if polymorphism is necessary, try to limit
   the number of different shapes to a minimum.
3. Avoid polymorphic code patterns in hot code paths - if polymorphism is
   necessary, try to avoid it in hot code paths.

Modern JavaScript JIT compilers (V8/TurboFan, JSC/FTL, SpiderMonkey/Ion)
can specialize a property access with one observed receiver shape (monomorphic).
Multiple receiver shapes may still specialize through a polymorphic inline cache.
The transition to generic/megamorphic handling depends on the operation and build.
Four receiver shapes is a historical V8 example; inspect the actual site.

To enforce monomorphism:

- **Use factory functions, not classes, for hot-path objects.** A class with
  fixed-order constructor assignments has one map, like a factory; the risk
  is subclasses and overrides putting several receiver maps or callees on
  one call site, and conditional or late field assignment. A single factory
  per record type rules both out by construction.
- **Dispatch with free-floating functions.** A method call on one receiver
  shape is monomorphic too; the win is a codebase convention — one function
  per operation, one shape per argument — so no subclass or override can
  introduce a second receiver shape at the call site.
- **Private fields use `unique symbol` keys** declared at module scope, for
  encapsulation: no collision with user or prototype keys, and not reachable
  by string access. Speed is the same as fixed string keys; an object drops
  to dictionary mode from `delete` or many dynamically added keys, not from
  string names.

```ts
// Declare at module scope — one symbol, one shape across all instances
const kHead: unique symbol = Symbol('head');
const kTail: unique symbol = Symbol('tail');

export interface Queue<T> {
  [kHead]: number;
  [kTail]: number;
}

export function make<T>(): Queue<T> {
  return { [kHead]: 0, [kTail]: 0 };
}

// Free-floating functions — call site always sees the same arg shapes
export function size<T>(q: Queue<T>): number {
  return (q[kTail] - q[kHead] + ...) & ...;
}
```

## Pay attention to if code is optimized by JavaScript engines

Chrome DevTools, `node --cpu-prof` / `--prof` and other profiling tools can be used to check if
code is optimized by JavaScript engines.

Benchmarks should be designed in a way that they will resemble real-world usage
to detect possible polymorphic code patterns.

## Same keys are not always the same shape

Fixed-order literals can share a map. Separate constructors, prototypes or realms can
produce distinct maps even with identical keys. They may also diverge when key
order differs, when a field holds a
different representation (Smi vs double vs object), or when a field is added
after construction. One factory per record type rules out key order and
late-added fields; representation needs each field initialised in its final
representation (procedural-design D5 — a double field starts as a double).

## Avoid long prototype chains

A monomorphic IC caches a prototype-chain lookup behind a validity cell, so a
short chain costs nothing per access there. The costs are megamorphic sites
and mutating a prototype after use, which invalidates every such cache.

## Avoid using classes

Classes can introduce polymorphism and megamorphism, so it's generally better to
use factory functions and plain objects instead.

Classes can be used when they are required by external APIs or to subclass Error
class.

Prefer free-floating functions and plain objects over classes.

## Avoid dynamic dispatch

A call on a function **value** (`map.get(k)(x)`, a callback) went generic at
a second distinct callee in a previously observed V8 workload. A **method** call
`o.m(x)` over a small set of receiver maps (≤ 4 in that workload) can instead
retain a polymorphic load and inline each callee. Inspect the caller before rewriting. Past that — more receiver maps, or
many callees through one value-call site — the fix is a `switch` per kind or
partitioning
(procedural-design § Where pipelines need help).

The rewrite below only hoists a repeated property-chain load out of a loop.
Instead of `obj1.obj2.obj3.method(...args)` inside the loop, do:

```ts
   const fn = obj1.obj2.obj3.method;

   // ...

   fn(...args) // if function is free-floating, or

   fn.call(obj1.obj2.obj3, ...args) // if function needs `this` context
```

Such replaces require profiling to prove that they do not make performance worse.

## Write mutable fields twice at construction time

When a field will be mutated after the object is first created, JIT compilers
may initially classify it as a *constant* and constant-fold reads. The first
write after warm-up can invalidate compiled code that depends on field constness.
Writing the field a second time in the factory can expose mutability before those
dependencies form. Confirm this with a compiled reader, a literal-only positive
control, and the target engine’s dependency trace; the convention remains required.

Apply this pattern to **every field that is written to outside the initial
object literal**: counters, pointers, capacity masks, size trackers.

```ts
export function make<T>(capacity: number): Pool<T> {
  const pool: Pool<T> = { [kSize]: 0, [kCapacity]: capacity, [kItems]: [] };
  pool[kSize] = 0; // Expose mutability during construction on our measured engine.
  //               Check dependent reader invalidation on first release().
  return pool;
}
```

## Be mindful about capturing variables in closures

Having large values in closures can lead to memory leaks and performance issues.
Oftentimes we can define function at the top level and use `.call()` or
`.bind()`.

## Avoid creating closures in hot code paths

Creating closures in hot code paths can lead to performance issues, as it can
lead to increased memory usage and garbage collection overhead. If a closure is
necessary, try to create it outside of the hot code path and reuse it whenever
possible.

Closures capture their lexical scope, allocate a heap object per creation, and
can block inlining across closure boundaries. In hot code:

- Capture loop-invariant references in local variables before the loop rather
  than letting the closure re-read them through the scope chain.
- When `this` must be provided, prefer a fixed-arity `fn.call(ctx, a, b)`.
  building a fresh `args` array for `Reflect.apply(fn, thisArg, args)` can allocate per call;
  keep it in a hot path only where a benchmark shows it wins.
- Use arity-specialized `switch` cases with captured variables to eliminate
  per-call dispatch overhead:

```ts
switch (fns.length) {
  case 2: {
    const f0 = fns[0]; // captured once — no re-read inside returned closure
    const f1 = fns[1];
    return (a) => f1(f0(a)); // fixed arity: rest/spread would allocate per call
  }
  // ...
  default:
    return variadicFallback(fns); // extracted to named fn — avoids Bun
    //                             coverage-marking bug on {} blocks in switch
}
```

## Prefer loops over functional methods like `map`, `filter`, `reduce`

Their lambdas sometimes are not inlined, and they can lead to increased memory
usage due to creating intermediate arrays and closures. In hot code paths, it's
often better to use traditional loops for better performance. However, this is
not a hard rule and should be evaluated on a case-by-case basis, as modern
JavaScript engines have been improving their optimizations for functional
methods. Always profile and benchmark to determine the best approach for your
specific use case.

Higher-order methods are fine for initialization, configuration, and code that
is not on the hot path.

## Typed arrays for numeric and binary data

Typed arrays (`Int32Array`, `Uint32Array`, `Float64Array`, `Uint8Array`, etc.)
store values in contiguous, unboxed memory. They are appropriate wherever the
element type maps cleanly to a numeric or binary representation — not only for
integers. Choose the narrowest typed array that accurately represents the
domain (e.g., `Float64Array` for timestamps or weights, `Uint8Array` for byte
buffers, `Int32Array` for linked-list slot indices).

Benefits over a mixed, holey or kind-transitioning `Array`:
- A fixed element type: no elements-kind transitions (a packed
  `Array<number>` of doubles is already unboxed in V8, so the win over a
  well-typed array is stability, not unboxing).
- Direct `ArrayBuffer` access enables zero-copy transfer and sharing.

Short-lived or push-grown numeric arrays stay `Array<number>` unless a
benchmark shows a typed array wins: typed arrays cost more per allocation
and grow only through a resizable `ArrayBuffer` (`maxByteLength`) with a
length-tracking view.

### When to use typed arrays vs plain arrays

```
Is the element type numeric or binary?
  ├─ YES → Long-lived and fixed-size?
  │        ├─ YES → Typed array (Int32Array, Float64Array, Uint8Array, …),
  │        │        the narrowest type that fits the domain.
  │        └─ NO → Array<number>, unless a benchmark shows a typed array wins.
  └─ NO → Plain Array<T>. Grow with push() into [] (stays PACKED);
           `new Array(n)` + index writes is HOLEY for good.
```

## Strings should not be used as enums

String `===` always compares content, so correctness is never at risk; the
cost is speed. Literals from source are internalized and compare by pointer,
but a string built at runtime (concatenation, I/O, long `JSON.parse` values — V8 internalizes short ones) compares
character by character until internalized. In hot/lib code, use numbers or
symbols for internal enums. Literal-typed discriminants written as source
literals (`kind: 'queued'`, type-driven-design) are internalized and fine;
a discriminant parsed from input should be mapped to a constant at the
boundary.

It is okay to use strings for values on the border of the system, e.g. for JSON
serialization or for values that are used in external APIs, but they should not
be used internally in the library - we encode them as symbols or numbers and
convert them to strings on the border of the system.

## Choose the right map type for the key set

Using objects as maps can lead to polymorphism and megamorphism, especially if
the keys are not known in advance. It's better to use Map or WeakMap as a
baseline for maps, and only use plain objects when the keys are known and fixed,
or if profiling shows that using plain objects is faster in a specific case.

When the set of keys is **known and fixed at compile time**, use a plain object
— V8 compiles fixed-shape property access to a direct memory offset load,
avoiding `Map`'s per-lookup hashing overhead. When keys are **dynamic or
unknown at compile time**, use `Map` or `WeakMap` — plain objects with
arbitrary string keys degrade to dictionary mode.

## Pre-compute at initialization, not per-call

When a computation depends only on configuration known at startup — schemas,
format strings, lookup tables, dispatch maps — generate the specialized
function or data structure **once** during initialization. The hot path should
execute pre-compiled code, not re-derive it on every call.

```ts
// Good: compile once at module load
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
function isSlug(s: string): boolean {
  return SLUG.test(s);
}

// Bad: re-derive per call — builds the pattern string and a new RegExp each time
function isSlugBad(s: string, sep = '-'): boolean {
  return new RegExp(`^[a-z0-9]+(?:${sep}[a-z0-9]+)*$`).test(s);
}
```

This is the pattern behind `fast-json-stringify` (pre-compiled serializers)
and Fastify's startup-time schema compilation. Move work to initialization
so the hot path pays zero derivation cost.

## Offload non-critical work from hot paths

Operations not on the critical response path — logging, metrics collection,
analytics, serialization for external systems — should be **deferred or
offloaded**. Hot code appends a record to a preallocated buffer and arms
one flush if none is pending — never one deferred callback per item, which
allocates a closure and a timer object each time:

- `setImmediate(fn)` (Node, Bun) — after pending I/O callbacks;
  `setTimeout(fn, 0)` — next timer phase, clamped to ≥ 1 ms
- **Not** `queueMicrotask(fn)` — microtasks drain before the loop reaches
  I/O, so the work still delays the next request in the same tick
- `worker_threads` — for CPU-heavy processing (logging transports, encoding)

Use the platform's built-in event loop monitoring to measure impact:
- Node.js: `perf_hooks.monitorEventLoopDelay()`, `performance.eventLoopUtilization()`
- Bun: `monitorEventLoopDelay` from `node:perf_hooks` works;
  `eventLoopUtilization` is missing or reads all zeros — measure ELU under Node

Do **not** reinvent event loop monitoring — the platform APIs are
well-optimized and well-maintained.

## GC-aware allocation patterns

V8 uses a **generational garbage collector**:

- **Young generation** (Scavenger): small, fast, collects short-lived objects
  cheaply via copying. Most allocations land here.
- **Old generation** (Mark-Sweep / Mark-Compact): larger, slower, collects
  long-lived objects. Objects that survive multiple Scavenger cycles are
  promoted here.

Implications for hot-path code:

1. **Short-lived temporaries are cheap** — objects allocated and discarded
   within one function call can have low individual collection cost; aggregate bytes still consume CPU.
   Do not contort code to avoid them unless profiling shows GC pressure.

2. **Long-lived mutable objects are expensive to collect** — once promoted to
   old generation, they persist until a Mark-Compact cycle, and every young
   pointer written into them costs a write barrier and a remembered-set entry
   at each scavenge. Whether to pool is item 3's call: only on measured GC
   pressure.

3. **Allocation in tight loops is a measured cost, not a rule** — scavenge
   work grows with bytes allocated, and one scavenge collects many
   iterations' garbage. When the allocation rate (profiling’s allocation-rate procedure) shows
   GC pressure, use pre-allocated typed arrays or reuse one scratch object.
   For a sampled heap profile, distinguish surviving objects from total bytes allocated. A pool turns temporaries into long-lived objects (item 2's cost), so pool
   only what profiling shows is expensive.

4. **`WeakRef` + `FinalizationRegistry`** — a `WeakRef` target may be
   collected at any GC once nothing else holds it, regardless of memory
   pressure, so a `WeakRef`-only cache can have a near-zero hit rate. A cache
   that must retain entries needs a strong (LRU) tier. Cleanup callbacks are
   non-deterministic — never rely on them for correctness.

```ts
// When profiling shows GC pressure: one scratch object, reset per iteration
const scratch = { x: 0, y: 0 };
for (let i = 0; i < N; i++) {
  scratch.x = 0; scratch.y = 0;
  process(scratch); // process must not retain scratch
}

// Default: a temporary per iteration — cheap unless the allocation rate says otherwise
for (let i = 0; i < N; i++) {
  process({ x: 0, y: 0 });
}
```

## No synchronous I/O

A synchronous call parks the whole thread until the disk or the child process answers. Nothing else runs meanwhile: timers fire late, an in-process `Bun.serve` stops answering, abort signals go unobserved, and a parallel test runner serialises behind it. Observed failure behind this rule: an in-process HTTP server stalled because a helper on the same event loop ran `spawnSync`. The cost is not the call; it is the whole wait, landing on whatever else shares the loop.

| Instead of | Bun | Node |
| --- | --- | --- |
| `readFileSync(p, "utf8")` | `await Bun.file(p).text()` / `.json()` | `await readFile(p, "utf8")` (`node:fs/promises`) |
| `writeFileSync(p, s)` | `await Bun.write(p, s)` | `await writeFile(p, s)` |
| `appendFileSync(p, s)` | `await appendFile(p, s)` (`node:fs/promises`) | same |
| `mkdirSync(d, { recursive: true })` | `await mkdir(d, { recursive: true })` | same |
| `existsSync(p)` before a read | `await Bun.file(p).exists()`, or read and handle the error | read and handle `ENOENT` |
| `spawnSync` / `Bun.spawnSync` / `execSync` | `await $` shell (`import { $ } from "bun"`) | promisified `execFile` (`node:child_process`) |

Tests drive a CLI or hook end to end through the same shell. Interpolated values are escaped, and a `Response` or `Blob` redirects into stdin:

```ts
import { $ } from "bun";

const r = await $`bun ${HOOK} < ${new Response(JSON.stringify(payload))}`
  .env({ ...process.env, STATE_DIR: dir })
  .quiet() // capture instead of printing
  .nothrow(); // assert on exitCode yourself
expect(r.exitCode).toBe(0);
const out = r.stdout.toString();
```

Check: `grep -n 'Sync(' <changed files>` returns nothing. A sync call that must stay (a CLI's one-shot config read before anything else is on the loop) carries a comment naming why, the same way a kept cast does.

## Common anti-patterns

### Do NOT create closures inside loops

Each iteration allocates a new closure object on the heap. Capture
loop-invariant references in a local variable before the loop, or use a
module-level helper function.

### Do NOT use recursion in tree traversals on untrusted input

Recursive traversal is bounded by call-stack depth (~10K frames in V8).
Malicious or deeply nested input causes a stack overflow. Use an explicit
stack array instead.

### Do NOT use `Object.keys()` + `forEach` in hot paths

Redesign the data structure to avoid property enumeration in hot code
(fixed-shape access or a `Map`). Do not swap in `for...in` + `Object.hasOwn()`:
V8 serves `Object.keys()` from the enum cache, and the swap measured ~2×
slower on a 20-key object. Benchmark any enumeration rewrite.

## Any trade-offs should be documented and revised regularly

If a trade-off is made for performance reasons, it should be documented in the
codebase and revised regularly to ensure that it is still valid and does not
introduce any performance issues. JS engines are constantly evolving, and what
might be a good trade-off today might not be in the future. Regularly revisiting
these trade-offs can help ensure that the library remains performant over time.

Every unusual pattern — double-write, `Reflect.apply`, typed array,
loop-instead-of-map, switch-unroll, SharedArrayBuffer, Atomics — **must** carry
a comment that:
1. States the JIT behavior being exploited or avoided.
2. Describes what breaks without it (deopt cascade, megamorphic IC, etc.).
3. Names the specific case where this matters.

The *what* is the code. The comment explains the *why*.

