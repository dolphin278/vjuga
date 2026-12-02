# Network I/O

Read this when the change **calls `fetch` or another streamed HTTP API** and
classifies the failure for retry, or calls any external service whose
behaviour must be measured (last section). Keep the body untrusted until its size and schema are validated. Keep the transport outside pure transforms.

---

## `fetch` resolves on headers

`fetch` fulfills when **response headers** arrive. The body is still a
stream. An `AbortSignal` passed into that `fetch` stays **armed over the
body read**. A `try/catch` around `fetch` alone does not cover the **body stream**
(`res.text()`, `res.arrayBuffer()`). `res.json()` is the stream **and**
`JSON.parse` — do not put it in the transport `try`.

**Forbidden:** wrapping only `fetch`. **Forbidden:** `res.json()` inside
the transport `try` (a `SyntaxError` then looks like a flaky network).

```ts
import * as Result from '@dolphin278/vjuga/Result.js';
import * as S from '@dolphin278/vjuga/schema/Schema.js';
import * as SJSON from '@dolphin278/vjuga/schema/JSON.js';

const OrderSchema = S.object({ id: S.integer({ minimum: 1 }), total: S.number() });
type Order = S.Infer<typeof OrderSchema>;
const parseOrder = SJSON.parse(OrderSchema); // compiled once; never throws

const MAX_BODY = 1 << 20; // bytes; size it from the API's real responses

type Failure =
  | { kind: 'request'; cause: unknown }                       // bad URL: never retryable
  | { kind: 'too-large'; bytes: number }                      // never retryable
  | { kind: 'transport'; retryable: boolean; cause: unknown } // network, timeout, cancel
  | { kind: 'status'; retryable: boolean; status: number; retryAfter: string | null }
  | { kind: 'parse'; cause: unknown };                         // never retryable

async function readOrder(
  url: string,
  caller: AbortSignal, // caller cancel / overall deadline
  attemptMs: number,
): Promise<Result.Result<Order, Failure>> {
  let target: URL; // validate the request outside the retryable region
  try { target = new URL(url); } catch (cause) { return Result.err({ kind: 'request', cause }); }
  if (target.protocol !== 'https:' && target.protocol !== 'http:') {
    return Result.err({ kind: 'request', cause: `unsupported scheme ${target.protocol}` });
  }
  if (target.username || target.password) {
    return Result.err({ kind: 'request', cause: 'credentials in URL' });
  }
  const attempt = AbortSignal.timeout(attemptMs); // per-attempt timeout
  const signal = AbortSignal.any([caller, attempt]);
  let raw: string;
  try {
    const res = await fetch(target, { signal });
    if (!res.ok) {
      await res.body?.cancel(); // free the connection; the body is not parsed
      const retryable = (res.status >= 500 && res.status !== 501 && res.status !== 505)
        || res.status === 429 || res.status === 408;
      return Result.err({ kind: 'status', retryable, status: res.status,
        retryAfter: res.headers.get('retry-after') });
    }
    const body = await readCapped(res, MAX_BODY); // stream only — signal still armed
    if (!body[0]) return Result.err({ kind: 'too-large', bytes: body[1] });
    raw = body[1];
  } catch (cause) {
    // the caller's abort is a stop; the attempt timeout or a network error is not
    return Result.err({ kind: 'transport', retryable: !caller.aborted, cause });
  }
  const order = parseOrder(raw); // outside the transport region
  return order[0] ? order : Result.err({ kind: 'parse', cause: order[1] });
}

// Count bytes as they arrive; cancel past the cap instead of buffering it all.
async function readCapped(res: Response, max: number): Promise<Result.Result<string, number>> {
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared > max) { await res.body?.cancel(); return Result.err(declared); }
  if (res.body === null) return Result.ok('');
  const reader = res.body.getReader(); // cancel the reader: the stream is locked
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Result.ok(text + decoder.decode());
    bytes += value.byteLength;
    if (bytes > max) { await reader.cancel(); return Result.err(bytes); }
    text += decoder.decode(value, { stream: true });
  }
}
```

`fetch` and the body stream are **one retryable region**. `JSON.parse` is
not. `fetch` rejects on network failure, on abort, and with a `TypeError`
on an invalid request (bad URL, credentials in the URL) — build and check
`new URL(url)` before the region, since that one is never retryable. Cap the
body **as it streams**: a size check after `res.text()` has already
buffered whatever the upstream sent. A 4xx/5xx
**resolves**, so classify `res.status` inside the region before reading a
body: 5xx (except `501` and `505`, which are deterministic), `429` and `408` are retryable (honour `Retry-After`), other 4xx
are not, and only a 2xx body reaches the parser.

Two signals, two meanings. The **caller's** signal (cancel, overall
deadline) aborted → stop. The **per-attempt** timeout fired → retryable
while the overall budget remains. Retry a non-idempotent request (`POST`)
only with an idempotency key derived from the payload (see [operation identity](operation-identity.md)).

Retry with exponential backoff and full jitter, capped in attempts, and
under a process-wide retry budget (e.g. a token bucket: retries at most a
fixed fraction of requests per window) that turns a retryable failure into
a stop once spent — per-call caps alone multiply load on a failing service.
Retry at one layer only. Parse
`Retry-After` as delta-seconds or an HTTP-date; if it exceeds the caller's
remaining budget, stop instead of sleeping.

**Forbidden:** a retry predicate that retries `parse` failures or
non-retryable statuses. **Forbidden:** parsing a non-2xx body as the
success type.

---

## Classify abort on the signal, not `err.name`

`fetch` rejects with `signal.reason`, so `err.name` is whatever the aborter
chose: `'TimeoutError'` from `AbortSignal.timeout`, `'AbortError'` from a
bare `abort()`, or any name from `abort(new Error(...))`. Which signal fired
is the fact: `caller.aborted` (stop) versus the attempt signal (retry).

**Forbidden:** a retry predicate that keys only on `err.name`.

---

## Retry is a second attempt that went out

A predicate `isRetryable(err) === true` is not evidence that attempt 2 ran.
Test that the second `fetch` was issued (mock counter, wire log), not only
that the classifier returns true on a constructed error.

**Forbidden:** shipping a retry loop whose tests only construct errors and
never drive the loop.

---

## Measure the service, not the client

An external service (HTTP API, model provider, SaaS) is not done until
its behaviour is **measured from your runtime** on a realistic sample:

- latency p50 / p95 (and the distribution's tail if p95 is near your
  timeout);
- error rate by class (4xx, 5xx, timeout, abort, malformed body);
- cost per call, from the provider's usage field or invoice, not the
  price page;
- observed timeout and retry behaviour: what the server does at your
  timeout, whether a retry was issued (§ above), whether rate limits
  return `429` with `Retry-After`.

Set timeouts and retry budgets from those numbers, not defaults. Record
them with the date and the command that regenerates them; providers
drift.

The response body is `unknown` until parsed. Read the body as a capped stream
(`readCapped` above) in the retryable region and parse it with a schema outside it; never
`(await res.json()) as T`.
