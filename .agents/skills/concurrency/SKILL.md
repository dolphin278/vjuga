---
name: concurrency
description: Design or diagnose scheduling inside a process or worker group. Use for bounded promise pools, local queues, batching and flush races, stream backpressure, shutdown and cancellation, lost AsyncLocalStorage context or shared-memory synchronization. Applies when a scheduler controls admission and completion, including a broker handler’s internal work pool.
---

Draw the lifetime of one item from submission to settlement. Mark who owns it while queued, running, cancelled and draining. Identify every source of pending work, including the callers suspended waiting for capacity. A concurrency limit bounds active handlers; an eager producer can still create a million promises waiting for them.

## Bound both admission and execution

Choose a capacity in items or bytes according to what consumes memory. Limit individual item size when it varies. Specify what a full write means, who owns the rejected item and how the producer resumes. In a custom reject-on-full queue, retry that item after space becomes available. In Node Writable, a false return means the chunk was accepted; wait for drain before writing the next chunk. Exercise the full path with a paused consumer and signal failure or cancellation while waiting. [Backpressure contracts](references/backpressure.md)

For an iterable of independent I/O jobs, start K workers, let each take its next index before its first await, and capture an outcome per index. As a worker finishes, admit the next job. Fixed waves of K leave slots idle behind the slowest member. For a live stream, pull only when a slot and queue capacity exist. For ordered output, define a separate bound for completed results waiting behind a slow predecessor. Raising K beyond downstream connection limits commonly increases wait time. Record active and pending counts, queue time and observed peak bytes.

## Preserve identity and handle partial progress

A flusher can run under the context of the last caller. Capture the required trace IDs at admission; restore or clear context for each item, including items with no trace. Keep authorization in the payload or partition by tenant. Snapshot the drain before awaiting, settle sync throws and rejections per item, and preserve enqueues arriving during the flush. Choose one owner for the active flush. Stop admission on shutdown, join active work and bound the final drain. Propagate abort to the underlying operation when it supports cancellation. Racing a timeout against a promise can let that work continue after the slot appears free.

Use [batch processing](references/batch-processing.md) for the enqueue/flush implementation, per-tick coalescing, partial failure, drain and measurements. An external effect that may have completed before acknowledgement requires a durable operation identity on replay. Local cancellation can prevent work that has yet to start; it cannot reverse a committed remote effect.

## Share memory deliberately

Use structured clone for independent messages or transfer an owned buffer when the sender can give it up. For concurrently mutated shared state, use a typed view over SharedArrayBuffer with an explicit Atomics protocol. Establish who owns each slot and what operation publishes a fully written record. Atomics on individual fields cannot make a multi-field transition atomic. For read-only data published after initialization, retain the simpler handoff. Browser isolation and main-thread blocking constraints appear in the [shared-memory decision tree](references/shared-memory.md).

## Verify the scheduler

Drive interleavings with barriers. Fill a capacity-one queue, block its worker, enqueue again, cancel the waiter, release the worker, then drain. Check the multiset of accepted IDs against all completed, cancelled and failed IDs, and the maximum simultaneous active count against K. Repeat with a throw during flush and a new arrival while draining. Check trace identity under two submitters and an unscoped submission. Measure arrival-to-completion latency in sparse traffic as well as throughput at saturation before adopting batching.
