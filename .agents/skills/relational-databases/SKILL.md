---
name: relational-databases
description: Design or review relational schemas, queries, indexes, transactions, bulk writes and live migrations. Use when a change emits SQL, a DELETE slows down, a LIMIT appears to bound a sweep, transactions conflict, a backfill needs recovery, or a query plan looks cheap despite high latency. Covers local SQLite, hosted shared-budget SQLite and client-server engines.
---

Start with the statement that runs, its bound parameters, the engine build and settings, and the rows the caller needs. Identify the writers, cardinality and skew, concurrent traffic and failure budget. Run diagnostic writes on a representative disposable copy. PostgreSQL’s EXPLAIN ANALYZE executes the statement; rollback cannot undo every external trigger effect or sequence increment.

## Model a transaction

Name the row or set invariant and every writer that can violate it. Choose a primary key for identity, unique keys for alternate identities, foreign keys for relationships, and column or row checks for legal values. Keep an append-only attempt history separate from current state. An update to a role timestamp can silently change cohort membership. Trace its writer before using it. For SQLite affinity traps, NULL semantics, event identity and schema examples read [database design](references/database-design.md).

To reserve the last unit, make the condition part of the write, e.g. `UPDATE inventory SET available = available - 1 WHERE sku = ? AND available > 0`. Check the affected row count inside the transaction. Two successful prior reads of one available unit grant no right to two reservations. For an invariant spanning rows, identify what serializes the decision. PostgreSQL READ COMMITTED takes a new snapshot for each statement. REPEATABLE READ can allow two transactions, each observing two on-call doctors, to take different doctors off call. Lock a shared coordinating row in a consistent order or use SERIALIZABLE with bounded retries of the entire transaction, including the predicate read. Keep externally visible effects outside a retried transaction. Exercise the losing interleaving using two sessions and a barrier.

## Explain the work

1. Record the actual driving relation, join strategy, loops, indexes and filters. Include referencing tables and constraint triggers for a DELETE. A parent primary-key lookup can hide repeated child scans. Bind the limit in SQL and inspect work done before that LIMIT, including sorts, aggregation and correlated inner scans.
2. In PostgreSQL, compare estimated and actual rows at the earliest divergent node. Multiply per-loop actual rows by loops for total output there. A thousand cheap probes can cost more than one scan. Look for stale statistics, correlated columns, skew or an average-key generic plan. Check buffer hits, reads and temporary spill. A nested loop can suit selective outer keys, a hash join can suit large equality joins if the build fits memory, and a merge join can exploit already ordered inputs. Compare competing shapes on equal results.
3. Read physical costs with the plan. A wider B-tree fits fewer keys per page. An extra index can save heap visits but adds page writes, WAL and maintenance to the write path. PostgreSQL MVCC leaves old tuple versions; an old snapshot can delay vacuum reclamation. A covering index may still need heap visibility checks. In SQLite WAL mode readers can overlap a writer, but writers serialize; a long-lived reader can hold back checkpoint progress. Check lock waits, checkpoint or vacuum progress and WAL growth before attributing tail latency to SQL execution.
4. Report plan and repeated p50/p95 on the production engine at representative row count and distribution. Include rows read, engine duration, command and settings. Test small and hot keys, including prepared executions six and later. Separate engine cost from time queued behind another query. The [plan and migration casebook](references/database-design.md) includes the generic-plan, JIT and shared-budget failure cases.

## Change a live store

Expand schema, deploy the forward writer, freeze the inputs needed by the backfill, then apply race-safe updates by primary key. Use the [migration procedure](references/database-design.md#large-migrations-must-not-take-the-store-down) for the required sizing, halt, retry, frozen warm tripwire and store reconciliation controls. Contract only after verifying old readers and writers can retire. Budget an index build, validation scan or exploratory SELECT against concurrent callers too.

A restart test must interrupt the actual unit of work, replay and compare the store with the frozen cohort, including moved, missing and legitimately NULL results. For changes that depend on backup or point-in-time recovery, restore a backup plus its required log chain into an isolated database. Verify the target transaction boundary and query representative constraints and application-visible rows. Record observed recovery time and the last recoverable transaction.

Choose transaction and protocol batch sizes separately. Compare local prepared reads and grouped writes, remote round trips, and hosted shared CPU/IO using [database batching](references/database-batching.md).
