# Operation identity across attempts

Batched writes against external systems
(webhooks, payments, notifications) duplicate side effects on every
retry of a partially-flushed batch. **Derive deterministic keys from
the request input** — e.g. `hash(tenant, payment_id, amount)` — so a
retry from a different process produces the same key. Random UUIDs
generated afresh on each enqueue cannot identify a retried intent after a process restart. Have downstream enforce uniqueness via
a `UNIQUE` index + `ON CONFLICT DO NOTHING` (Postgres, SQLite) or `INSERT …
ON DUPLICATE KEY UPDATE id = id` (MySQL — not `INSERT IGNORE`, which turns
every ignorable error into a warning: invalid values are adjusted and
inserted) — so the check rides the same statement as the write.
N separate "has this key been seen?" queries reintroduce the round
trips batching exists to eliminate.

Include a stable business operation ID in the request itself when identical parameters can denote different intended operations. Persist the identity before a retry can be scheduled. Compare the stored request parameters on reuse and reject changed intent. Keep the receiver’s deduplication record at least as long as redelivery or replay can occur. A local uniqueness check protects a local transaction; an external charge requires the provider to enforce the same key.
