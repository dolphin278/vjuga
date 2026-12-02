# Database design

Read this when the change **emits SQL** — a schema, query, migration, or sweep.
It is not a batching guide. Amortization, protocol ceilings, and in-process
SQLite vs client-server RTT live in [database batching](database-batching.md). UTC storage follows the application’s timestamp contract.

The bound is the statement that **runs**, the table the planner **drives from**,
and the engine budget that statement actually hits. Schema comments and
TypeScript constants are not the bound.

Examples use `orders`, `events`, and `attempts` only.

---

## Schema is a type system

Encode illegal rows out of the table: `NOT NULL`, `CHECK`, foreign keys,
integer enums for internal state. On SQLite declare tables `STRICT` (SQLite ≥ 3.37; confirm a hosted engine
such as D1 accepts it) or add `typeof()` `CHECK`s: an ordinary table stores `'abc'` in an `INTEGER` column,
and `'abc'` passes `CHECK (amount > 0)` because text sorts above numbers. The application then cannot represent the forbidden state
without a migration.

**Forbidden:** a nullable `status` the app then forbids in every writer.

```sql
-- Bound lives in the table. A writer cannot insert 'pending' as NULL.
CREATE TABLE orders (
  id          INTEGER PRIMARY KEY,
  amount      INTEGER NOT NULL CHECK (amount > 0),
  status      INTEGER NOT NULL CHECK (status IN (0, 1, 2)), -- 0 open, 1 paid, 2 void
  created_at  INTEGER NOT NULL,
  paid_at     INTEGER
) STRICT; -- without STRICT, type affinity lets 'abc' into INTEGER columns
```

---

## A column name is not a writer

Brand the *role* of a timestamp (`orders.created_at` vs `orders.paid_at`), not
only that it is UTC. Before treating a column as “when this existed”, grep
every `INSERT` and `UPDATE` that writes it. A copied column is not a clock —
an `UPDATE` that sets `created_at = paid_at` silently moves “birth” to “pay”.

**Forbidden:** using `created_at` as a cohort filter after any writer can
overwrite it.

```sql
-- Forbidden: copies the birth instant into the pay role. Backfill paid_at
-- from the writer that recorded payment (its attempts / events row).
UPDATE orders SET paid_at = created_at WHERE paid_at IS NULL AND status = 1;
```

---

## A predicate is not a bound

The planner may drive from the unbounded table. A range on the child with an
open parent JOIN is unbounded. Pin the plan — `EXPLAIN QUERY PLAN` on SQLite/D1 (plain `EXPLAIN` there
is VDBE bytecode), `EXPLAIN` on Postgres —
line in a test: driving table + index. On Postgres the cost-based planner
picks a seq scan on a small fixture, so a plan-asserting test needs
representative statistics (real-size data); otherwise pin the plan in the
§ Measure on real-size data record, not a unit test. `EXPLAIN` is a plan *shape*, not a cost.

**Forbidden:** treating `WHERE events.ts > ?` as a bound on
`FROM orders JOIN events`. **Forbidden:** treating a clean PK seek as cheap.

```sql
-- Shape looks bounded. Planner may drive from orders (no predicate) and
-- probe events per row. The bound is the driving table, not the WHERE.
SELECT orders.id
FROM orders
JOIN events ON events.order_id = orders.id
WHERE events.ts > ?;
```

Assert the plan in a test: the first line names `events` (or an index on
`events.ts`), not a scan of `orders`.

---

## DELETE pays every child

An unindexed referencing column turns a parent-key delete into a scan per
child table. Explain the write **and every line** of a `DELETE`, with
`PRAGMA foreign_keys = ON` as in production (D1 enforces it; local SQLite
defaults it off and the child `SCAN` lines vanish from the plan). On
Postgres, foreign keys run as triggers that plain `EXPLAIN` does not show:
run `EXPLAIN ANALYZE` inside `BEGIN … ROLLBACK`, read the `Trigger for
constraint` lines, and index every referencing column (Postgres does not).

**Forbidden:** explaining only the parent PK seek.

```sql
-- Without INDEX on attempts.order_id, DELETE FROM orders WHERE id = ?
-- plans a scan of attempts for every deleted parent.
CREATE TABLE attempts (
  id        INTEGER PRIMARY KEY,
  order_id  INTEGER NOT NULL REFERENCES orders(id),
  amount    INTEGER NOT NULL
);
CREATE INDEX attempts_order_id ON attempts(order_id);
```

---

## Hosted / shared-budget SQLite is a third category

A hosted SQLite with a **shared CPU/IO budget** can reset on a clean
primary-key seek once that budget is spent. The client-server batching-gains
expectation does not apply (its partial-failure and idempotency rules still do) — see [database batching](database-batching.md).

The available signal is **monotone latency across identical units of work**.
Chunk; halt when the tripwire fires; keep progress on the screen. Driver
rules (freeze, tripwire, halt, reconcile): § Large migrations.

**Forbidden:** piping progress away so the climb is invisible.
**Forbidden:** tripping vs the previous chunk’s wall (`dt > prevMs * 2`) —
shrink the batch and duration falls while per-row cost is still climbing.
One tripwire, the frozen per-row baseline in § Large migrations. A
latency-climb error is not a retryable write error.

**An exploratory read counts too** (§ Large migrations: a `SELECT` is not
exempt). A budget breach resets the database for every concurrent caller;
one `SELECT` comparing two query shapes stopped a background backfill.
Before heavy exploratory SQL, check what else is live
against that database (drivers, drains, crons), and bound the exploration:
`LIMIT`, a handful of ids, or a subset first; a previous rows-read is the
cheap predictor. A simulation that is asymptotically different from the
change it stands in for (a correlated aggregate per joined row standing in
for a stored column per row) is neither evidence of cost nor safe to run.

**Generated-SQL batch size is a correctness limit.** Hosts can cap
expression-tree depth below stock SQLite's 1000 (one rejects above 100), so
the failure appears only in production, at scale, on the write you built up
to. Depth comes from shape, not row count:

| shape | depth at N rows |
|---|---|
| `WHERE (id = ? AND col = ?) OR (…) OR …` | ~N (left-deep) |
| `SET col = CASE id WHEN … END` | ~2 (flat) |
| `WHERE id IN (…N ids)` | ~2 (flat) |
| `WHERE (id, col) IN (VALUES (?, ?), …)` | ~2 (flat), keeps the prior-value match |

Hosts may also cap bound parameters per statement (as low as 100): N bound
ids hit that whatever the depth, so probe both ceilings.

Do not "fix" the `OR` chain by rewriting it to `IN`: matching each row on its
exact prior value is what makes the bulk update race-safe and idempotent
(a row already changed matches nothing, so the changes count stays honest).
A row-value `IN` (table above) keeps that exact match flat, leaving bound
parameters (2N) as the ceiling — confirm the host accepts row values first.
Otherwise pay the depth with a smaller batch, set the default low enough that a caller
who omits the flag is safe, and probe the ceiling with a read-only statement
of the same shape before the write.

---

## A TypeScript limit the statement ignores is not a bound

If the SQL does not take the parameter, the constant does not cap the work.

**Forbidden:** `const LIMIT = 100` next to SQL that does not bind `$limit`.

```ts
const LIMIT = 100; // not a bound — the statement never sees it
// Forbidden:
// db.query('SELECT id FROM orders WHERE status = 0')
// Required:
// db.query('SELECT id FROM orders WHERE status = 0 LIMIT ?', [LIMIT])
```

---

## Upsert key must distinguish events

Upsert on a business key collapses an earlier error under a later success.
Distinct failures need distinct rows, or an append-only `events` log plus a
separate current-state row.

**Forbidden:** `ON CONFLICT (order_id)` that overwrites an error row with a
later success.

```sql
-- attempts is the log. orders is current state. Do not upsert attempts
-- on order_id — two failures of the same order are two rows.
INSERT INTO attempts (order_id, amount) VALUES (?, ?);
UPDATE orders SET status = 1, paid_at = ? WHERE id = ?;
```

---

## Identity freeze is not payload freeze

Holding a set of ids does not freeze the cohort if those rows can be
`UPDATE`d. Snapshot the columns the consumer reads, or use an as-of key the
consumer actually uses.

**Forbidden:** `SELECT id FROM orders WHERE status = 0`, then later
`SELECT * FROM orders WHERE id IN (...)` treating the second read as the
first cohort.

```sql
-- Freeze the payload the consumer will use, not just the id.
SELECT id, amount, created_at FROM orders WHERE status = 0;
```

---

## Sweep cursors are not idempotent by default

“Process until empty” without a cursor that moves on poison livelocks on the
head row. Three-valued SQL (`NULL` fails every `=` and every range such as
`ts <= ?`) skips rows you thought you included, and the sweep still reports
complete. Test: run the sweep twice.

**Forbidden:** re-selecting the same `WHERE status = 0` set with no
`ORDER BY` / keyset cursor and no poison path that advances.

```sql
-- Keyset cursor. Poison (oversize amount) still advances last_id.
SELECT id, amount FROM orders
WHERE status = 0 AND id > ?
ORDER BY id
LIMIT ?;
```

---

## Measure on real-size data in the real engine

`EXPLAIN` shows the plan; it does not show the cost. Before a new or
changed statement ships, record both:

- plan output (`EXPLAIN QUERY PLAN` on SQLite/D1, `EXPLAIN` on Postgres): driving table and index;
- latency p50/p95 over repeated runs, on a table at **production row
  count and distribution**, in the **production engine** (hosted D1 is
  not local SQLite; a 100-row fixture is not 3M rows).

Use a copy, a read replica, or a read-only probe against production —
on a shared-budget engine, bounded as § Hosted / shared-budget SQLite requires. A
plan that is fine at 1k rows and scans at 1M is the common miss. Write
the numbers and the command that reproduces them into the PR.

**Forbidden:** "uses the index" from reading the schema, without the plan
of the statement that runs.

---

## The plan says how each step is served, not how often or at what total

An all-`SEARCH`, covering-index plan cost 1.3 s and 337k rows read on an
agent-written codebase. When the plan is already optimal, the row count is
the cost, and the only fix is to remove the work (precompute,
denormalise), not to tune the query.

- **Measure a rewrite before believing it.** Replacing joins with
  correlated `EXISTS`, reasoned to short-circuit and returning the same
  rows, read 2.2× the rows and ran 5.5× slower.
- **Per-query engine metrics, not wall time.** Read rows-read and engine
  duration per statement (most hosted engines return both in the result
  metadata). Five 2 ms queries each showed ~930 ms of wall time because
  they queued behind one 1.3 s query; tuning them would have been waste.
- **`COUNT(*)` before you decide what class of operation you are in.** A
  "corpus backfill that needs an operator" was 39 rows and 2.7 s.
- **A predicate that has never excluded a row still costs.** A `HAVING`
  floor every row cleared by 70× ran on every page view. Keep it if it
  guards a future case; move it where it costs nothing.
- **SQLite: `CROSS JOIN` fixes the join order.** A plain `JOIN` planned a
  scan and read 108k rows; the same query as `CROSS JOIN` read ~48. Read the
  plan, then choose the join form.

**`EXPLAIN QUERY PLAN` does not report `LIMIT`**, nor how many times a
correlated subquery runs. The same statement with and without `LIMIT 5`
plans byte-identically (SQLite 3.51). So a pre-flight check cannot be a
plan-shape classifier: one that refused `CORRELATED SCALAR SUBQUERY` caught
the one query that reset the database and false-flagged 4 of 5 safe ones,
one of them at 1.2 ms. Require a dumb forcing input instead: a `LIMIT`, a
scoped id list, or a measured outer-row count.

```sql
-- Same plan text with or without the LIMIT. Only the LIMIT bounds the
-- number of correlated evaluations.
SELECT orders.id,
       (SELECT max(ts) FROM events WHERE events.order_id = orders.id)
FROM orders
WHERE status = 0
LIMIT 50;
```

## Postgres: plan settings decide the cost, and the local build hides some

The plan that runs depends on the engine build and on per-session
settings, not only on the statement.

- **Benchmark on the production build of the engine.** Homebrew's
  Postgres 17 on macOS (`postgresql@17`) ships without LLVM JIT (`select pg_jit_available()`
  returns `false`); Debian/pgdg packages and images ship with it. A local
  bench cannot show JIT cost. Measured: an indexed page query over a large
  partitioned table ran in 4 ms with JIT off; its cost estimate (1.3M)
  crossed `jit_above_cost`, so with JIT on it compiled 334 functions for
  508 ms on every call. Set `jit = off` for OLTP serving roles
  (`alter role … set jit = off`); keep it for scans and exports.
- **A prepared statement can switch to a generic plan after five runs.**
  Under the default `plan_cache_mode = auto`, from the sixth execution
  Postgres uses the generic plan whenever its estimate is no worse than the
  average custom plan. It is built for an average key; skewed data has none.
  With one key at 86k rows and another at 3, the hot key's page query went
  from 2.6 ms (custom plan) to 190 ms (generic). For skewed lookups set
  `plan_cache_mode = force_custom_plan`, and time executions 6 and later
  of each prepared statement separately from the first five.
- **Parallel workers slow small index lookups.** Paired run, same build:
  a 61-row read took 5.0 ms with a `Gather` and 1.3 ms with
  `max_parallel_workers_per_gather = 0`; the workers' start-up outweighed
  the work. Turn them off for the serving role; keep them for scans.

Read `EXPLAIN (ANALYZE)` for the `JIT:` block and for `Gather` nodes. The
`JIT:` block shows up only on a build with LLVM, so take that plan on the
production build. Parallel plans are on by default in every build; a
`Gather` appears once the table is large enough, so check for it locally
at production row counts.

## Denormalising moves the cost; measure where it lands

- **Diff the two query shapes per row before one replaces the other.** A
  stored value now answers a question a query used to answer; run both on
  production data — bounded as § Hosted / shared-budget SQLite requires
  (`LIMIT` / id subset, check what else is live) — and diff the results first.
- **Per-item incremental maintenance is not automatically cheaper than a
  full rebuild.** Refreshing one item's 8 dependants at write time read
  790k rows, more than rebuilding all 39 (756k), because each recompute
  walked a long history. Compare both numbers; a small table's full rebuild
  can be cheaper, simpler, and double as the reconciler.
- **A denormalised column needs a named reconciler.** Recomputing per
  request self-corrected drift; a stored value freezes a swallowed
  maintenance failure with no signal. Name the job that corrects a wrong
  value and what it logs when it fails, or the change is not finished.

## Predicates that match nothing and exit 0

- **A timestamp window in the wrong string format matches nothing.**
  SQLite's `datetime()` text is `'2026-08-14 10:52:48'`; comparing it to
  `'2026-08-14T05:00:00Z'` is a string compare where space (`0x20`) sorts
  below `T`, so `>=` is false for every row of that day. A canary built on
  it would have passed all four checks on zero rows. `SELECT min(col),
  max(col)` before a timestamp predicate scopes anything.
- **Count entities with `DISTINCT` over a retried pipeline.** One failing
  order wrote three identical rows, one per delivery; `COUNT(*)` was a
  delivery count shaped like an order count.

---

## Fail closed on schema

Application checks that read a column must not ship before the migration that
adds it. The merged default branch is deployable.

**Forbidden:** merging `SELECT paid_at FROM orders` onto a branch whose
migration is still open.

---

## Large migrations must not take the store down

A backfill is not a big version of a small write. Batch size and pacing are a
**correctness constraint on every other caller**, not a throughput preference.
A `SELECT` is not exempt — the query that *finds* the rows can saturate the
engine before the first `UPDATE`.

**Schema order (expand → write → contract).** Add a nullable column. Ship the
code that fills it for *new* rows. Backfill. Then add `NOT NULL` / drop the old
column. Check the deployed engine. SQLite 3.53+ supports `ALTER COLUMN … SET NOT NULL`; validate host support and budget the validation scan. Where this syntax is unavailable, the contract step requires a
full table rebuild (create, copy, drop, rename) under the same budget rules
— chunk it as its own migration, or keep the constraint as a parse at the
writer until a planned rebuild. **Forbidden:** `NOT NULL` in the same deploy as the backfill.
**Forbidden:** a check that reads the new column before the migration that
adds it (see Fail closed). A migration sitting unapplied on the default branch
is not inert — the next deploy runs it.

**Index builds and constraints are migrations too.** On Postgres a plain
`CREATE INDEX` blocks writes for the whole build — use `CREATE INDEX
CONCURRENTLY` outside a transaction, then assert `pg_index.indisvalid` — a
failed or cancelled build leaves an INVALID index that `IF NOT EXISTS`
skips; `DROP INDEX CONCURRENTLY` it and rebuild; add `NOT NULL` as `CHECK (col IS NOT
NULL) NOT VALID`, then `VALIDATE CONSTRAINT`, then `SET NOT NULL`; set a
`lock_timeout` on DDL so a waiting lock does not queue every reader. On
hosted SQLite an index build is one full-table statement under the budget.

**Smallest set.** Name the consumer-visible defect and the narrowest row set
that fixes it. Grep the reader, do not infer “all NULL”. Prefer a cut that
forward-fill will close on its own.

**Three controls, not one knob.**

| Control | Question | Signal | Response |
|---|---|---|---|
| Sizing | how much work per unit? | per-batch duration vs a target, before the tripwire | shrink the batch; never grow it past the size the baseline was taken at |
| Halt | should I be running at all? | datastore health, or the tripwire (per-row latency inflection) | stop. Do not retry into an overload error |
| Retry | is this one failure or a pattern? | failure ratio + attempt count | jittered backoff, capped, then give up |

Wiring all three to one threshold is how a driver retries *into* the overload
it caused. An overload / engine-reset error is the failure you were avoiding,
already happened — **halt**.

**Freeze, then write by primary key.** Run the expensive selecting query
**once**. Write `orders.id` **and the columns the writer reads** (`amount`,
`created_at`, …) to a snapshot. The writer must not `SELECT` those columns
again. Every later statement is `WHERE id = ?` (or a small `IN`).
**Forbidden:** re-running the selecting JOIN in the hot loop, including for
reconciliation. **Forbidden:** a second read of `orders.amount` at write
time. A frozen set misses rows that become eligible mid-run — top up once
at the end with a second snapshot.

**Idempotency lives in the statement.**
`UPDATE orders SET paid_at = ? WHERE id = ? AND paid_at IS NULL AND amount = ? AND created_at = ?`
— a re-run is a no-op by construction, and the frozen columns the writer
read sit in the `WHERE` so a row changed since the freeze matches nothing
(the same prior-value rule as § Hosted). Reconcile counts those 0-change
rows as `changed_since_freeze`. If `NULL` is a legitimate *result*, that
predicate cannot distinguish “not processed” from “processed, answer was
NULL”; then key progress on a marker distinct from the result (a
`backfill_version` column, or a dedicated success row — not `attempts`,
which logs failures too). **Forbidden:** swallowing a write error as
success so the driver log claims completion.

**Tripwire is monotone latency on identical units.** Time the **datastore
write** alone, not the surrounding compute. Measure the fixed
per-statement cost once (a 1-row statement of the same shape) and use
**(duration − fixed) / rows** — ms per row — so a smaller batch is not read
as a slower one. Discard batch 1 (cold start); take the baseline as the
median ms/row of the next ten and **freeze it** — never re-take it, so a
shrink cannot launder a climb into a new baseline. After a size change,
discard one batch (cold start) and keep comparing against the frozen
baseline. Trip when ms/row reaches a stated multiple of that baseline (e.g. 3×) on **two
consecutive** batches — one spike is noise. Progress is one unbuffered line
per batch (index, rows, duration, ms/row, chunk size). A latency-climb
error is distinct from a write error; the retry loop must not see it.
**Forbidden:** calibrating the trip on batch 1. **Forbidden:** tripping vs
the previous chunk. **Forbidden:** piping progress so the climb is invisible.

**Reconcile from the store, not the driver log.** For every frozen id, read
`paid_at` back. Report `match` / `mismatch` / `still_null` / `missing_row`.
A count of matches cannot tell “all correct” from “compared nothing”. An
error can be a succeeded write with a lost response — the log is not
evidence.

**Writer must be the live path.** Import the same function the product uses.
If the column is new, ship the forward-fill writer first and diff against
rows it has already filled, or pre-register a hand-checked control set
(include cases you expect to *fail*). **Forbidden:** computing the backfill
with a private copy of the rule.

```sql
-- Idempotent and race-safe unit of work: a re-run is a no-op, and a row
-- whose frozen input changed since the freeze matches nothing.
UPDATE orders
SET paid_at = ?
WHERE id = ? AND paid_at IS NULL
  AND amount = ? AND created_at = ?; -- every frozen column the writer read
```
