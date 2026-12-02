# Message-bus producers and consumers

Read this when the change **publishes to or consumes from a message bus**
(visibility timeout, dead-letter, batch pull, broker publish).

This is **not** vjuga `Queue` (an in-memory ring: `kHead` / `kTail`). It is
distinct from local backpressure (in-process `write` returns `false`, bounded buffer,
await flush). For external effects see [operation identity](operation-identity.md).

Examples use `orders`, `events`, and `attempts` only.

---

## Producer

The producer sets the consumer’s topology. A successful publish is not
consumed work.

### You set the consumer’s batch

The consumer must fit N = items per message (the producer's grouping) ×
messages per delivery (the consumer's `max_batch_size` on
Cloudflare Queues, the event source mapping's `BatchSize` on Lambda + SQS —
up to 10,000 with a batching window — or `MaxNumberOfMessages` (≤ 10) for a
hand-rolled `ReceiveMessage` poller) inside the platform's kill: the
visibility timeout for a pull consumer or SQS poller, the function timeout
on Lambda (AWS: queue visibility timeout ≥ 6× the function timeout plus the
batching window, since the poller can hold a batch while invocations
throttle or retry), the invocation's
wall-clock and CPU limits for a Cloudflare push consumer. Chunking `sendBatch`
calls does not bound the second factor; the consumer config does. Unbounded publish “because the broker will
handle it” is how a sequential consumer dies on item 1 of N.

**Forbidden:** publishing a batch the consumer cannot finish inside the
visibility window.

```ts
// Items per message. N = CONSUMER_BATCH × the consumer's max batch size.
const CONSUMER_BATCH = 10;

function chunkIds(ids: readonly number[]): readonly (readonly number[])[] {
  const out: number[][] = [];
  for (let i = 0; i < ids.length; i += CONSUMER_BATCH) {
    out.push(ids.slice(i, i + CONSUMER_BATCH));
  }
  return out;
}
```

### Publish ack is not completion

A broker accept means the message is on the bus. It does not mean a consumer
ran, wrote `orders`, or will run. Completion is a row the consumer owns
(`attempts`, `orders.status`), not the publish `Result`.

**Forbidden:** treating enqueue success as job success.

### Do not enqueue poison you can detect

If an item exceeds the consumer’s per-item cap, leave it out of the work set
at the producer (sentinel on `orders`, advance the cursor). Do not put it on
the bus hoping the consumer will “always take one”.

**Forbidden:** publishing an oversize `orders.amount` so the consumer’s
anti-deadlock take becomes the kill.

```ts
import * as Result from '@dolphin278/vjuga/Result.js';

function publishable(
  amount: number,
  maxAmount: number,
): Result.Result<number, 'oversize'> {
  if (amount > maxAmount) return Result.err('oversize');
  return Result.ok(amount);
}
```

### Broker backpressure is not an in-memory `false`

A custom bounded buffer’s `write() → false` is an in-process ring. A full or rate-limited
broker is `Result.err` (or a bounded retry with backoff). Do not document
`return false` / `await flush` here.

**Forbidden:** swallowing a broker 429 as “enqueued”.

### Database write and publish are a dual write

Commit-then-publish loses the message on a crash between the two;
publish-then-commit sends a message for a rolled-back row. Write the message
to an outbox row in the same transaction as the state change; a relay
publishes it and marks it sent (at-least-once, so consumers stay
idempotent). Or reconcile from the store on a sweep.

**Forbidden:** a broker publish inside, or right after, the transaction as
the only record that work was enqueued.

### Partial publish: one Result per message

Ack only what the broker accepted. A failed remainder stays in the producer’s
cursor. **Forbidden:** all-or-nothing that leaves no record of which `orders`
the broker has.

Idempotency keys on retry: see [operation identity](operation-identity.md). Derive them from the payload
(`orders.id`, `amount`), not from a UUID minted at send time.

---

## Consumer

Last delivery is a different function from a retried delivery. A claim that
returns a success-shaped value on error will be acknowledged as “already
claimed”.

### Size broker timeouts from topology

Visibility timeout, max retries, and the platform kill must fit the
consumer’s batch shape (sequential vs windowed). Raising `max_retries` does
not fix a timeout that is topology.

**Forbidden:** using a delivery-count field as original-attempt budget
without reading which hop the platform counts (this queue’s deliveries,
including dead-letter redeliveries, vs the original attempts).

### Last delivery is a different function

A retried delivery can skip-and-continue. A last-chance / dead-letter
delivery cannot. Do not copy the retried-path handler onto the dead-letter
path.

**Forbidden:** one function for both hops.

### No success-shaped value on error

A claim/lock that returns `false` or `ok` on transport error will be read as
“someone else owns this” and acknowledged. Recoverable failure is
`Result.err`. Split the API; do not flip `if (!claimed)` on the last-chance
path.

**Forbidden:** `claim(id) → boolean` where `false` means both “held by
another worker” and “the table was unreachable”.

A claim is a **lease**, not the terminal status: a worker that crashes
after claiming must not leave the order "held" forever. Lease columns
(`claimed_by`, `claimed_until`) expire; a redelivery after expiry
re-claims. Completion (`orders.status = 1`) is written only by the work,
**fenced on the lease**: `UPDATE orders SET status = 1 WHERE id = ? AND
claimed_by = ? AND claimed_until >= ?`; 0 changes means the lease was lost
and the worker must not run side effects after it. The fence guards only
that row write: a side effect inside the lease (charge, webhook) needs a
payload-derived idempotency key, and work longer than the
lease renews it (heartbeat / visibility extension) and re-checks it before
each side effect. `now` comes from worker
clocks, so clock skew shortens the effective lease — size it with margin.

```ts
type ClaimErr = 'held' | 'done' | 'missing' | 'io';

async function claim(
  exec: (sql: string, params: readonly unknown[]) => Promise<number>,
  statusOf: (orderId: number) => Promise<number | null>, // SELECT status by PK
  orderId: number,
  worker: string,
  now: number,
  leaseMs: number,
): Promise<Result.Result<true, ClaimErr>> {
  try {
    const n = await exec(
      'UPDATE orders SET claimed_by = ?, claimed_until = ? ' +
        'WHERE id = ? AND status = 0 AND ' +
        '(claimed_until IS NULL OR claimed_until < ? OR claimed_by = ?)',
      [worker, now + leaseMs, orderId, now, worker], // re-claim by the holder is idempotent
      // `worker` is unique per delivery attempt (message id + attempt, or a random
      // token per invocation) — never a process id, or two duplicate deliveries
      // in one process both pass the claim and the fence
    );
    if (n === 0) {
      // 0 changes has three causes; read back by PK before choosing ack or retry
      const status = await statusOf(orderId);
      return Result.err(status === null ? 'missing' : status !== 0 ? 'done' : 'held');
    }
    return Result.ok(true);
  } catch {
    return Result.err('io'); // not 'held' — last-chance must not ack this
  }
}
```

`'held'` → retry later, no ack. `'done'` → ack (already completed).
`'missing'` → dead-letter and alert. `'io'` → retry; never ack.

### Anti-deadlock take: cap at the full budget, defer on the remaining one

An unconditional take of the head item is the kill under a tight visibility
window. Two thresholds: the **per-item cap** is a fresh batch's full
budget — an item over it **leaves the work set** (sentinel + advance cursor),
at the producer or here; the **remaining** budget only decides defer. They do not pin the
batch forever.

**Forbidden:** “always process the head item” with no cap.
**Forbidden:** describing this as batch amortization.

```ts
function take(
  amount: number,
  remaining: number,
  budget: number, // a fresh batch's full budget
): Result.Result<number, 'oversize' | 'defer'> {
  if (amount > budget) return Result.err('oversize'); // can never fit
  if (amount > remaining) return Result.err('defer'); // fits a fresh batch
  return Result.ok(amount);
}
```

On `'oversize'`: write a sentinel on `orders` (computed, not a deleted
`amount`), advance the cursor, count the refusal. On `'defer'`: leave the
item for the next batch, no sentinel, on a separate counter. A defer through
`message.retry()` / `batchItemFailures` consumes a delivery attempt: budget
defers into `max_retries`, or re-publish the item, so a defer never reaches
dead-letter. The first item
of a batch sees `remaining === budget`, so only true oversize is refused.

### Broker timeout is not your catch

A visibility timeout or redelivery can happen with no exception in user
code. Bound work so one item cannot consume the whole visibility window.

**Forbidden:** relying on `try/catch` around the handler as the timeout
path.

### Dead-letter is a different consumer

An upsert on `attempts` — keyed on the message id or on `order_id` —
buries the first error under a later delivery. Append one row per delivery
and preserve the first failure (separate append-only history from current state).

**Forbidden:** `ON CONFLICT (order_id) DO UPDATE` on `attempts` — that
buries the first failure of the same order.

### Partial batch: ack only successes

Do not collapse “skip this pass” and “failed, last chance” into one branch.
Ack the items that completed; leave the rest for retry or dead-letter.
Ack granularity is the **message**: with several items per message, failing
one retries all of them. Make every item idempotent (operation key, or a
`WHERE status = 0` guard — enough only when that row write is the item's
sole effect; a side effect needs the payload key or a status check under
the lease before it runs), or re-publish the unfinished ids as a new message
and ack the original. The
platform default is batch-granular: a normal return acks the whole batch
(failed items lost), a throw redelivers all of it (successes run twice).
Use the per-message mechanism — `message.ack()` / `message.retry()`
(Cloudflare Queues), `batchItemFailures` with `ReportBatchItemFailures`
(Lambda + SQS) — and assert it in a test.
