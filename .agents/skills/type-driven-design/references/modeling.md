# Modeling examples

Imports below are vjuga ≥ 12.1 (flat `__brand_<Kind>` brand):

```ts
import { type Branded, brand, unreachable } from '@dolphin278/vjuga/FunctionUtils.js';
import * as Result from '@dolphin278/vjuga/Result.js';
```

---

## Smart constructors: the only door into a brand

Every domain primitive (an id, an email, a money amount, a slug, a model
name, a score in `[0, 1]`) gets a `Branded` type and a parser that returns
`Result`. The parser (or guard, or a total constructor such as
`now()` whose source cannot be invalid) is the **only** place `brand()`
or `as Brand` may appear. Everywhere else, the brand is obtained by calling the parser, so a
value of type `OrderId` *is* a checked order id.

```ts
export type OrderId = Branded<string, 'OrderId'>;

const ORDER_ID = /^ord_[0-9a-z]{12}$/;

export function parseOrderId(raw: string): Result.Result<OrderId, 'not-order-id'> {
  if (!ORDER_ID.test(raw)) return Result.err('not-order-id');
  return Result.ok(brand<string, 'OrderId'>(raw)); // cast-ok: OrderId parser
}

// A guard, when the caller needs narrowing rather than a Result:
export function isOrderId(raw: string): raw is OrderId {
  return ORDER_ID.test(raw);
}
```

Compound brands compose by intersection and are built by chaining parsers,
each adding one brand. vjuga ships `positiveInteger`, `nonNegativeInteger`,
`integer`, `positiveNumber` (throwing constructors: at a boundary that sees
many invalid inputs, write a `Result` check returning a string code instead —
each throw captures a stack; keep `Result.fromThrowable` for programmer-error
inputs) and `ISOTimestamp` / `ISODate` /
`UUID`. Use them; do not re-roll `Branded`, `brand`, `Result` or an
ISO-timestamp brand per project. vjuga's `UnixTimestamp` is epoch
**seconds**; in-process instants are `UtcMillis` (wall-clock milliseconds, distinct from monotonic durations), a local brand that is not a re-roll.

**Wrap** when the value has validation rules, could be swapped with
another value of the same primitive (`userId` vs `orderId`), or crosses a
boundary (HTTP, file, DB row, queue payload, LLM output). **Leave raw** a
local intermediate with no domain meaning.

## Parse `unknown` to the last field at the boundary

Data from the network, a file, a DB text column, a subprocess or a model
is `unknown` until a parser has checked **every field the code reads**.
Prefer a schema that does the whole walk in one pass:

```ts
import * as S from '@dolphin278/vjuga/schema/Schema.js';
import * as SJSON from '@dolphin278/vjuga/schema/JSON.js';

// Compile once at module scope.
const parseVerdict = SJSON.parse(S.object({
  claimId: S.string({ minLength: 1 }),
  verdict: S.enum_('true', 'false', 'unresolved'),
  confidence: S.number({ minimum: 0, maximum: 1 }),
}));

const r = parseVerdict(text);          // Result<{ claimId; verdict; confidence }, SchemaError>
if (!r[0]) return Result.err(r[1]);
const claimId = parseClaimId(r[1].claimId); // then brand the primitives
```

`JSON.safeParse` + `schema/Validate` is the two-step form. For `fetch`,
read the body as a capped stream (enforce a byte ceiling while reading) inside the retryable region and schema-parse
**outside** it. A hand-written walk is
fine when no schema fits; it narrows `unknown` with `typeof` / `in` /
`Array.isArray` and never casts.

## Unions as state machines

Replace boolean flags and optional-field soup with a discriminated union
in which each state carries exactly its own data.

```ts
// BAD: four flags/optionals → 16+ combinations, most illegal
type Job = { started: boolean; done: boolean; error?: string; output?: string };

// GOOD: every value is a legal state
type Job =
  | { readonly kind: 'queued'; readonly id: JobId }
  | { readonly kind: 'running'; readonly id: JobId; readonly startedAt: UtcMillis }
  | { readonly kind: 'done'; readonly id: JobId; readonly output: Output }
  | { readonly kind: 'failed'; readonly id: JobId; readonly error: JobError; readonly attempts: number };
```

Transitions take the narrow variant and return the union, so an illegal
call does not compile:

```ts
function finish(job: Extract<Job, { kind: 'running' }>, output: Output): Job {
  return { kind: 'done', id: job.id, output };
}
```

Handle every variant with an exhaustive `switch` whose `default` passes the
value to `unreachable` (a `never` parameter). Adding a state then breaks
the build at every switch that forgot it.

```ts
function label(job: Job): string {
  switch (job.kind) {
    case 'queued': return 'queued';
    case 'running': return `running since ${job.startedAt}`;
    case 'done': return 'done';
    case 'failed': return `failed after ${job.attempts}`;
    default: return unreachable(job);
  }
}
```

**A fallback lists the kinds it serves, never the kinds it skips.** A cache
served "every outcome except `refused`", so three other deliberate
refusals were answered from a stale copy and undid the fix
one function up. Write `case 'technical': return serveCache(...)` and let
every other kind, including one added later, reach the branch that does
not serve; with the exhaustive `switch` above, a new kind breaks the build
until someone decides. Before keying on a kind, read **every place that
assigns it**: a retry path relabelled its own failure `stop` so
nothing would retry it, and a cache keyed on `technical` then never fired in
production while the unit test, which never reached that path, stayed
green.

Count states to right-size the model: product types multiply
(`{ a: boolean; b: boolean }` = 4), unions add. Too many states means
illegal combinations are representable; too few means distinct concepts
are conflated.

**Hot loops.** Variants with different fields are different hidden
classes; a loop over a mixed `Job[]` is a polymorphic call site
(more than one receiver shape). Off the
hot path, use unions freely. In a profiled hot loop, either give every
variant the same field set with typed sentinels for their eventual field representation (`0` for Smi-range integers,
`Number.NaN` for doubles such as `UtcMillis`, `""`, `null`) and a
numeric `kind` typed as a literal union (`0 | 1 | 2`), or partition by
`kind` into homogeneous arrays first. With one row type, exhaustiveness
switches on the field: `default: return unreachable(row.kind)`.
The state machine still owns cross-event state; the pipeline reads it.

## Explicit optionality

`field?: T` says nothing about *why* the value is missing. When the
reason matters, name it:

```ts
type Bio =
  | { readonly state: 'not_set' }
  | { readonly state: 'set'; readonly value: string }
  | { readonly state: 'cleared'; readonly clearedAt: UtcMillis };
```

When it does not, use `T | null` initialised to `null`, never an absent
key, preserving the shape established at construction. Using `null` over
`undefined` for an object-reference slot is a codebase convention.

## Property-based testing

Example tests check the cases you thought of; properties check the
invariant over generated input and shrink a failure to a minimal case.
Use vjuga `Property.assert` with `Arbitrary` generators (or fast-check)
inside `node:test`. Good targets, in order of payoff:

- **Parsers** — `parse(print(x))` equals `x` for every valid `x`; every
  generated invalid input returns `Err`, never throws.
- **Round-trips** — serialize/deserialize, encode/decode, DB write/read.
- **Idempotency** — `normalize(normalize(x)) === normalize(x)`; a
  backfill or retry run twice leaves the same rows.
- **State machines** — random transition sequences never reach a state
  the union forbids; a model-based test (vjuga `StatefulTest`) compares
  against a simple reference.
- **Oracle** — the fast implementation equals the slow obvious one.

A property is still a test: name the mutation it catches.

## Security at parse boundaries

Validate and sanitize at system boundaries where **untrusted data enters**.
Internal code paths between trusted modules need not re-validate.

Specific threats to address at parse boundaries:
- **Prototype pollution**: filter `__proto__` and `constructor` keys from
  parsed JSON
- **Schema compliance**: validate before processing, reject early with
  `Result.err()`. `as T` over `JSON.parse` is an escape hatch equal to
  `any` — narrow with a runtime check, then trust the result
- **Input size**: bound input length before parsing to prevent DoS
- **Numeric coercion**: `parseInt` is a silent truncator
  (`parseInt("1e9", 10) === 1`, `parseInt("12abc", 10) === 12`). Parse
  with `Number` + `Number.isSafeInteger` (or `BigInt` for ids past 2^53:
  `Number('9007199254740993') === 9007199254740992`) after rejecting empty or
  whitespace input (`Number('') === 0`) and anything not matching
  `/^-?\d+$/` if hex/exponent forms are not wanted (`Number('0x10') === 16`).
  Test `''`, `'0x10'`, `1e9`, `'9007199254740993'` and trailing junk. Do not put `parseInt` in front of a clamp.

Do **not** add validation in internal hot paths between trusted modules —
that is wasted CPU. Validate once at the boundary, then trust the result.
