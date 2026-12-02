# Database batching

Batching at the database boundary is high-leverage, but the win depends
entirely on the engine's architecture.

**Client-server engines (MySQL, Postgres, Redis, MongoDB):** every query
crosses the network and the protocol framing layer. Batching amortizes
RTT, framing, and parse/plan overhead — usually a large win. Use:

- Multi-row `INSERT` or `COPY` (Postgres) for bulk loads.
- Pipelined commands or `MULTI`/`EXEC` (Redis); `MGET`/`MSET` for
  key-value batch access.
- Bulk write APIs (`bulkWrite`, `insertMany`) on MongoDB.
- Prepared statements reused across the batch — pair with batching, do
  not replace it.

**Protocol limits matter.** A logical batch is not always a single
physical statement — chunk to stay under the engine's wire-protocol
ceilings:

- **Postgres** caps an extended-query bind message at **65 535
  parameters**. Multi-row `INSERT INTO t (a,b,c,d,e) VALUES (...)` with
  5 columns crashes at 13 108 rows. Chunk the logical batch; for very
  large loads prefer `COPY`.
- **MySQL** rejects packets above `max_allowed_packet` (default 64 MiB).
  Bulk `INSERT … VALUES (...)` lists hit this with large blobs.
- **Redis** pipelines have no hard cap, but the client buffers replies —
  pipelined batches of millions of commands can OOM the client.

**In-process engines (SQLite, LMDB, in-memory stores):** there is no
network round trip; per-read cost is already near the floor. Writes are
not: each autocommit statement is its own transaction and journal sync, so
multi-statement writes go in one explicit transaction by default.
Batching can still help via transaction grouping (one `fsync` per
transaction instead of per statement) but can also **regress**: building
large parameter arrays, JSON-encoding bulk payloads, and managing
JS-side batch state can cost more than the per-call overhead saved.
SQLite specifically performs well with many small prepared-statement
calls — see the engine documentation below.

**Hosted / shared-budget SQLite is a third category** — not this
in-process note, and not Postgres-class RTT batching. A clean
primary-key seek can still saturate a shared CPU/IO budget. Schema,
planner, and bound rules: [database-design.md](database-design.md).
Do not copy “batch to amortize RTT” onto that engine.

### Database batching — engine-specific guidance

- **SQLite — "Many Small Queries Are Efficient In SQLite"**:
  https://sqlite.org/np1queryprob.html
  — counter-intuitive but authoritative: in an in-process engine, the
  per-call overhead is already near zero, so naive batching can lose to
  many small prepared-statement calls. Profile before assuming
  otherwise.
- **PostgreSQL — "Populating a Database"**:
  https://www.postgresql.org/docs/current/populate.html
  — when batching crosses the network, the wins are large. Covers
  `COPY` vs multi-row `INSERT`, prepared statements, and transaction
  grouping.
- **Redis — pipelining**:
  https://redis.io/docs/latest/develop/use/pipelining/
  — round-trip amortization for client-server caches; the canonical
  case where batching is almost always a win.
