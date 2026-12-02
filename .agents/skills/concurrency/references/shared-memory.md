# SharedArrayBuffer for concurrency

When data must be shared across Workers without serialization overhead, back the
typed array with a `SharedArrayBuffer`. Use `Atomics` operations
(`Atomics.load`, `Atomics.store`, `Atomics.add`, `Atomics.compareExchange`,
`Atomics.wait` in Workers or Node/Bun — a browser main thread may not block,
so use `Atomics.waitAsync` there) for all accesses to shared state to avoid
data races. Document the memory ordering assumptions with each `Atomics` call —
`Atomics` provides sequentially-consistent ordering for individual operations
but not for multi-step sequences without explicit coordination.

```ts
// Shared ring-buffer header: [head, tail, capacity] — one Int32Array per worker
const header = new Int32Array(new SharedArrayBuffer(3 * Int32Array.BYTES_PER_ELEMENT));
Atomics.store(header, 0, 0); // head
Atomics.store(header, 1, 0); // tail
Atomics.store(header, 2, N); // capacity
```

Consider `SharedArrayBuffer` when:
- Multiple Workers produce or consume the same data structure.
- Serialization cost via `postMessage` is measurable (profile first).
- The data structure's mutation protocol can be expressed via `Atomics`.

Do not use `SharedArrayBuffer` for structures that require non-atomic
multi-field updates without a clear lock or lock-free protocol — that is a
correctness hazard.

### When to use SharedArrayBuffer vs postMessage

In browsers `SharedArrayBuffer` exists only when the page is
`crossOriginIsolated` (COOP + COEP headers).

```
Do multiple Workers need to share the same data?
  ├─ NO → Use postMessage (structured clone). Simple and safe.
  └─ YES → Is the data read-only after initialization?
            ├─ YES → SharedArrayBuffer written once, then handed off (postMessage
            │        synchronises); reads need no Atomics. A plain ArrayBuffer is
            │        cloned per Worker, or detached from the sender if transferred.
            └─ NO → Can mutations be expressed as single Atomics operations?
                     ├─ YES → Use SharedArrayBuffer + Atomics.
                     └─ NO → Design a lock protocol or reconsider the architecture.
                              Multi-field updates without a lock are a correctness hazard.
```
