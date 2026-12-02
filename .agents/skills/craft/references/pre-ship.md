## Pre-ship Checklist

When you report checklist status to the user, output follows the family communication standard
— see [communication](communication.md). Render it as a **Report**: a one-line verdict
(`✔ **PASS**` when every item holds, `✗ **FAIL**` when any gate fails, `⚠` for a skipped/
inconclusive item), then a record table whose status column decorates each item (`✔`/`✗`/`⚠` beside
the item text — the glyph never the sole carrier), then the outcome block (`─────` then
`✔ **PASS** — <reason>`). An item with no data renders as `—`, never invented filler.

Before code considered complete.

**Every change:**

- [ ] Domain model written as types first; for a change, existing types diffed against spec
- [ ] Illegal states unrepresentable: unions for states, no optional-field soup, every union `switch` ends in `unreachable`
- [ ] Every domain primitive branded, with `Result` parser or guard; only that parser, guard or total constructor holds `brand()` / `as Brand`
- [ ] Every boundary (`fetch` body, file, DB text, model output, subprocess) parsed from `unknown` to last field read
- [ ] Cast grep (cast discipline) returns only `cast-ok:` lines; no `any`
- [ ] All fallible public operations return `Result<T, E>`, not throw
- [ ] Timestamps stored and compared as UTC ms (or UTC ns `bigint`), brand types separating wall-clock from monotonic
- [ ] ISO 8601 strings carry `Z` or explicit offset on both emit and parse; local-time conversion only at display
- [ ] Every test names mutation it catches; parsers / round-trips / state machines have property tests
- [ ] Integration / script / eval path: positive control shows code ran (evidence gate)
- [ ] Tests isolated: passing doesn't depend on scheduler luck, raised timeout, pinned seed, or CI rerun (isolation)
- [ ] Effect measured and recorded with command that regenerates it (evidence gate)
- [ ] No synchronous I/O: `grep -n 'Sync(' <changed files>` returns nothing, tests included (async I/O)
- [ ] Relative import extensions match the execution model (`.ts` under type stripping, `.js` or `.ts` + `rewriteRelativeImportExtensions` under `tsc` emit)
- [ ] Linter and formatter pass cleanly

**Hot path / library** (mark `⚠` skipped for code outside this tier):

- [ ] All private state uses module-scope `unique symbol` keys
- [ ] `make()` double-writes every field mutated post-construction
- [ ] Typed arrays for long-lived numeric/binary fields in data structures (short-lived or growing ones per the JS performance selection criteria); `SharedArrayBuffer` + `Atomics` for cross-Worker shared state
- [ ] Hot-path functions use explicit loops, not `map`/`filter`/`reduce`
- [ ] Every performance optimization has comment explaining JIT reason
- [ ] Coverage gate passes at 100% on all metrics
- [ ] Benchmarks written, warm-up verified; before/after numbers on real-size input, A and B in interleaved fresh processes, results consumed, effect larger than the A/A spread (measurement)
- [ ] CPU profiling confirms hot functions reach top JIT tier, no unexpected deoptimizations
- [ ] Memory profiling confirms no unexpected allocation regression (≤5% delta)

SQL / message-bus / external-service items below apply only when change emits SQL,
publishes or consumes on message bus, or calls `fetch` or another external service. Otherwise mark **`⚠` skipped**.
(`—` stays "no measurement", not skip.)

- [ ] `EXPLAIN` of every new/changed query pinned (driving table + index), plus p50/p95 latency on real-size data in real engine
- [ ] Every `DELETE` explained including child foreign-key lines
- [ ] Large migration: nullable column ships before `NOT NULL`; snapshot includes writer input columns (no second read); tripwire on ms/row vs frozen warm baseline (never re-taken); halt on overload (not retried); reconcile from store
- [ ] Producer batch: `N × p99 per-item time + fixed overhead (startup, acks) ≤ the platform kill` (visibility for pull, function timeout on Lambda, wall/CPU on CF push) with margin; claim/lock doesn't return success-shaped value on error; last-chance is not retry handler (poison on last hop not acked as skip); anti-deadlock take has per-item cap
- [ ] `fetch` retryable region is the body **stream** via a capped reader (not `text` / `arrayBuffer` / `json`); `res.status` classified before parsing; caller abort stops, attempt timeout retries; test that **second fetch was issued**
- [ ] External service measured: p50/p95, error rate, cost per call, observed timeout/retry behaviour
