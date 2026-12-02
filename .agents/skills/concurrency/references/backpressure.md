# Backpressure at producer-consumer boundaries

When one component produces data faster than another consumes it, the
producer must be signaled to slow down. Without backpressure, unbounded
memory growth or data loss occurs.

Patterns:
- Return `false` from write operations to signal "buffer full"
- Use bounded buffers with explicit capacity limits
- Await flush completion before producing more

```ts
// write returns false when the buffer is full and the item was NOT taken:
// drain, then retry the same item — never move on without it.
while (!write(buffer, item)) {
  await flush(buffer);
}
```

Node Writable streams give false a different meaning: the chunk was accepted. Wait for drain before the next write; replaying that chunk duplicates it.

Batching (amortization, flush loops, `AsyncLocalStorage` across a batch, partial failure): [batch-processing.md](batch-processing.md).
