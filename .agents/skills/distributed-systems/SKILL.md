---
name: distributed-systems
description: Build or diagnose work spanning independently failing participants. Use for broker producers and consumers, partial acknowledgements, visibility timeouts, leases, dead letters, transactional outboxes, external API calls, streamed fetch bodies, idempotent writes and recovery when a remote commit may have succeeded despite a timeout.
---

Name the participants and durable facts before choosing retries. For a charge, broker publish, consumer write or acknowledgement, ask what each participant can prove if the process dies immediately afterward. Record an operation identity, durable completion signal and recovery action for every ambiguous transition.

## Delivery and external effects

Separate the caller’s intended operation from a delivery attempt. Carry the same operation ID in the payload across process restarts. A timeout after a provider accepted a charge and a timeout before the request arrived look identical to the caller. Use receiver-enforced uniqueness or reconcile the provider’s record by operation ID before replay. Order identity, deduplication retention, parameter changes and batch-write SQL are covered in [operation identity](references/operation-identity.md).

A local commit followed by a publish has a crash gap. Put an outbox record in the same transaction as the product state, or arrange a store-backed reconciler. A relay can publish twice if it dies before marking a record sent. A consumer’s durable effect, under the operation identity, is the completion signal. An enqueue acknowledgement proves only that the broker accepted the message.

Size a delivery using items per message times messages per invocation, the actual worker topology, measured slow-item latency and fixed overhead. For a sequential handler budget at least N × p99 time plus startup and acknowledgements, with margin; validate the distribution of actual whole batches too. Compare wall and CPU separately to the deployed limits. A fresh-batch cap permanently flags an item that cannot fit, while a remaining-budget shortage defers it. Deferrals can consume a broker retry. Check that repeated deferrals still reach a fresh batch.

Write a final-delivery handler with its own return type. If a final claim read times out, record the unresolved operation durably for reconciliation or fail that delivery into the configured dead-letter path. Ack only a durable success. Trace the retryable and terminal paths separately, including a crash while recording the terminal outcome.

Read [broker producers and consumers](references/queue-management.md) when implementing message grouping, partial publish, lease fencing, separate last-delivery handling or partial acknowledgement. Test the platform’s configured acknowledgement granularity. Several items in one failed message all return; a successful sibling must tolerate replay. Ordered delivery adds an ordering constraint. For Lambda SQS FIFO, after the first failure return the failed and unprocessed IDs and stop processing the batch.

## Remote reads and retries

Validate request construction first. Keep the attempt timeout armed from request dispatch through the capped body stream. Classify HTTP status before parsing a success payload. Separate transport failure, abort, oversized body, deterministic response errors and parse errors. Caller cancellation or the overall deadline stops retries even when the attempt failure would otherwise qualify. An attempt timeout can qualify within the remaining budget. Retry at one layer, with capped attempts, jitter and a process-wide retry budget. Honour both forms of Retry-After. Non-idempotent operations need receiver-enforced identity before transport retry. Use the [streamed fetch example](references/network-io.md) to avoid buffering an oversized response or catching schema mismatch as a transient transport failure.

## Recover and verify

Inject failure after the durable write but before acknowledgement. Redeliver the original payload, then issue a genuinely distinct operation with otherwise identical parameters. Observe one effect for the former and a second effect for the latter. Delay a stale lease holder across expiry and takeover; verify the stale writer loses its fence. Name the source of truth for acknowledgement, what may be stale on a replica and how reconciliation will restore agreement. If the outcome remains unknown, retain that state for recovery.

Give each retry test an explicit per-attempt script and terminal result. A permanent stall exhausts the full attempt budget; a first stall followed by a successful second response must return that response. Verify the attempt count and outcome together.

Make the server return headers followed by a body that stalls. Verify the second request actually arrives for a retryable attempt timeout, then verify caller cancellation or malformed input results in no further request. Record external-service p50/p95, error classes, real per-call cost and observed timeout/retry behaviour from the deployment runtime.
