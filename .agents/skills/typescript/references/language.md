# Types

Types should be used to ensure type safety and improve developer experience. The
library should be fully type-checked using TypeScript.

## Use strict mode

- `strict: true` with `isolatedModules: true`, `verbatimModuleSyntax: true` and
  `noUncheckedIndexedAccess: true` (`strict` leaves `rows[0].id` unchecked on
  an empty array). Narrow with `if (v === undefined) continue` or a guard,
  not `!`.
- `erasableSyntaxOnly: true` (TS ≥ 5.8) — the gate for § Erasable types only,
  except decorators: it passes them, and Node fails at load with a plain
  `SyntaxError`. Catch decorators with a lint rule or grep.
- `noEmit` under type stripping / Bun (required by `allowImportingTsExtensions`);
  omit it when `tsc` emits.
- Relative import extensions follow the execution model (`verbatimModuleSyntax`
  does not check them, and `tsc` under `nodenext` resolves `./a.js` to
  `a.ts`, so it never flags the type-stripping mistake — gate that by
  running the entry under `node` or grepping `from '\./.*\.js'`):
  - **`.ts` run directly** (Node type stripping, Bun): import `./a.ts`, with
    `allowImportingTsExtensions` — under Node, `./a.js` throws
    `ERR_MODULE_NOT_FOUND` (Bun maps `.js` to `.ts`, so it hides this).
  - **`tsc` emits `.js`**: import `./a.js`, or `./a.ts` with
    `rewriteRelativeImportExtensions`.

## Branded types

Prefer branded types over primitive values. They prevent accidental misuse of
values and make the code more self-documenting. Import `Branded` and `brand`
from `@dolphin278/vjuga/FunctionUtils.js` (≥ 12.1); do not re-roll them. The
shape is:

```ts
type Branded<Base, Kind extends string> = Base & {
  readonly [K in `__brand_${Kind}`]: true;
};
```

One flat `true` property per kind lets brands merge by intersection
(`PositiveNumber & Integer`), and scriptc compiles it. A nested
`__brand: { [K in Kind]: true }` record does not compile under scriptc; a single
`__brand: Kind` literal collapses compound brands to `never`.

Every brand ships with a parser returning `Result` (or a type guard); that
parser, guard or total constructor is the only place `brand()` / `as Brand`
appears. An id parser checks the input format before constructing the branded value.

```ts
type EmailAddress = Branded<string, 'EmailAddress'>;
type UUID = Branded<string, 'UUID'>;
```

## Result<T, E> as a readonly tuple

The `Result<T, E>` type is defined as:
```ts
type Ok<T>  = readonly [true, T];
type Err<E> = readonly [false, E];
type Result<T, E> = Ok<T> | Err<E>;
```

The shape is always `[boolean, value]` regardless of `T` or `E`, giving callers one indexing convention. Verify the optimized representation on the target engine when performance matters.

Never represent failure as a thrown exception for recoverable conditions. Return
`Result.err(...)` instead. Use `Result.fromThrowable` and `Result.fromPromise`
to wrap APIs that throw. Never return a *legitimate success-shaped value* on
error — a `false` that already means “held” must not also mean “IO failed”.
That widens the domain; coverage exercises only the benign cause. Split the
API. For a claim operation, distinguish acquired, already-held, and I/O failure.

```ts
import * as Result from '@dolphin278/vjuga/Result.js';

function divide(a: number, b: number): Result.Result<number, 'division by zero'> {
  if (b === 0) return Result.err('division by zero');
  return Result.ok(a / b);
}

// Index zero discriminates both cases.
const r = divide(10, x);
if (r[0]) {
  console.log(r[1]); // number
} else {
  console.error(r[1]); // string
}
```

Existing libraries or platform APIs that might throw exceptions by design,
should be wrapped with utility functions that will turn them into `Result<T, E>`.

### Extracting inner types from Result

```ts
type UnwrapOk<R> = R extends Ok<infer T> ? T : never;
type UnwrapErr<R> = R extends Err<infer E> ? E : never;
```

## Start with types

When implementing a new module, it's often helpful to start by defining the
types and the public API. This can help clarify the design and ensure that the
implementation is aligned with the intended usage.

If we figure out more performant way to implement the module, we can change both
implementation and types.

## Erasable types only

TypeScript syntax used in the library should be erasable so that the library can
be used without any build step. No `enum` or `const enum`, no `namespace`,
no constructor parameter properties (`constructor(private x)`), no
decorators — Node type stripping rejects the first three with
`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX` and decorators with a `SyntaxError`, while
`tsc --noEmit` passes.

## Time is UTC

All wall-clock timestamps inside the process are UTC, typed as `number`
milliseconds since the Unix epoch (or `bigint` nanoseconds when
sub-millisecond precision is required). Local time is a rendering format,
not a storage format.

```ts
type UtcMillis = Branded<number, 'UtcMillis'>;
type UtcNanos  = Branded<bigint, 'UtcNanos'>;
// Monotonic readings from performance.now() — NOT interchangeable with UtcMillis.
type MonoMillis = Branded<number, 'MonoMillis'>;

// Total constructor: Date.now() cannot produce a non-UTC-ms value.
const now = (): UtcMillis => brand<number, 'UtcMillis'>(Date.now()); // cast-ok: UtcMillis constructor

// Not total: Date.UTC maps years 0–99 to 1900+, rolls over out-of-range
// month/day (Feb 30 → Mar 1), and returns NaN only for NaN/infinite parts or out-of-range results.
const utcOf = (
  year: number, monthIdx: number, day: number,
): Result.Result<UtcMillis, 'bad-date'> => {
  if (!Number.isInteger(year) || year < 100) return Result.err('bad-date');
  const ms = Date.UTC(year, monthIdx, day);
  const d = new Date(ms); // round-trip: reject any rollover
  return Number.isNaN(ms) || d.getUTCMonth() !== monthIdx || d.getUTCDate() !== day
    ? Result.err('bad-date')
    : Result.ok(brand<number, 'UtcMillis'>(ms)); // cast-ok: UtcMillis parser
};
```

Rules:

- **Construction.** Use `Date.now()` or `Date.UTC(...)`. Never use the
  multi-arg `new Date(y, m, d, ...)` form — it interprets arguments in
  local time. Never use single-string `new Date(s)` either; it inherits
  `Date.parse`'s implementation-defined behavior. `performance.now()` and
  `performance.timeOrigin + performance.now()` are **not** wall-clock UTC:
  `performance.now()` is monotonic and does not track NTP corrections, so
  the sum drifts from `Date.now()`. Keep monotonic readings under
  `MonoMillis` and use them only for measuring durations.
- **Serialization out.** Emit ISO 8601 only via `new Date(ms).toISOString()`
  so the trailing `Z` is always present. Do not hand-format date strings. A
  `Number.NaN` sentinel (unset slot) must be mapped to an explicit absent
  value first: `new Date(NaN).toISOString()` throws `RangeError`, and
  `JSON.stringify` writes `null`.
- **Parsing in.** At every parse boundary (HTTP body, file, DB text column,
  message bus), reject naive strings — require an explicit `Z` or `±HH:MM`
  offset. `Date.parse` is only guaranteed to handle the ISO 8601
  simplification subset, so wrap parsing in a `Result`-returning helper
  that validates the input against a strict regex before passing it to
  `Date.parse`, after validating the regex's local Y-M-D groups (day ≤ days in
  that month, e.g. a `Date.UTC(y, m, d)` round-trip on those fields) — not the
  UTC fields of the result, which an offset shifts. `Date.parse` rolls
  `2024-02-30` over to March 1 instead of returning `NaN`. When `Temporal` is available in the target runtime,
  prefer `Temporal.Instant.from(s)` and convert to `UtcMillis` via
  `epochMilliseconds`.
- **Comparison and arithmetic.** Compare the underlying `number`. Never
  compare `Date` objects with `<`/`>` through coercion in hot paths —
  read `.getTime()`, or keep the value as `UtcMillis` and skip `Date`
  entirely.
- **Storage.** Persist as integer ms (or `bigint` ns). When the database
  has a timezone-aware timestamp type (Postgres `TIMESTAMPTZ`, BigQuery
  `TIMESTAMP`), that is acceptable — read it back as epoch ms at the
  boundary. Reject naive/local timestamp types (Postgres `TIMESTAMP`,
  MySQL `DATETIME`) for storing instants; use `BIGINT` instead, or pair
  the column with an explicit offset column.
- **Display.** Convert to a user's timezone only at the UI boundary, using
  `Intl.DateTimeFormat` with an explicit `timeZone` option. The conversion
  is a one-way derivation — never round-trip a formatted local string back
  into storage.
- **Testing.** Inject a `clock: () => UtcMillis` rather than calling
  `Date.now()` directly inside modules. Tests pass a deterministic clock;
  the production wiring passes `now`. Never freeze
  global `Date` in tests of hot-path modules — it deoptimizes the `Date`
  call site for the rest of the process.

Why integers, not `Date`:

- A `UtcMillis` `number` (~1.8e12) is never a Smi: it is a double — initialise
  its object slots with `Number.NaN`, never `0` or `|0` — and packs into
  `Float64Array` for time-series buffers; `Date` is a heap object with a
  hidden slot. The `bigint` `UtcNanos` variant is heavier (no Smi path)
  but still packs into `BigInt64Array` for bulk storage when nanosecond
  precision is required.
- A branded `UtcMillis` makes "this number is a wall-clock UTC instant"
  unambiguous at every call site and prevents accidental mixing with
  durations, local-time numbers, or `MonoMillis` monotonic readings.

## Make illegal states unrepresentable

Discriminated unions as state machines, explicit optionality, exhaustive
`switch` ending in `unreachable(x)`. A new variant must fail the existing exhaustiveness check.

## No `any`, no casts

If you find `any`, convert it to `unknown` and narrow it. Data accepted from
network, files, databases, subprocesses or models cannot be trusted without
run-time validation: parse it to the last field at the boundary. `as T`,
`JSON.parse(..) as T`, `as unknown as T` and postfix `!` are the same hatch
as `any`. The allowlist marker, the counting grep and the replacements are in
[the cast audit](cast-audit.md).

## Error values should be typed

Parser and validation rejections return string-literal union codes
(`Result.Result<OrderId, 'not-order-id'>`), exported or not: callers branch
on them, and no stack trace is captured per rejected input. Thrown errors are
typed subclasses of the platform `Error`, with `cause`. I/O failures
returned in a `Result` are a tagged-object union carrying the caught value
as `cause` (for example a network failure), so a retry does not capture a stack. Error hierarchies stay
flat — no more than one level of subclassing.

Use standard Error `.cause` property to chain errors and provide more context
about the error.

```ts
export class MyError extends Error {
  constructor(message: string, cause?: unknown) { // catch binds unknown
    super(message, { cause });
    this.name = 'MyError';
  }
}
```

## Advanced TypeScript patterns

### Conditional types for overloaded returns

When a function's return type depends on an argument, use overloads — a
conditional return type cannot be implemented without a cast:

```ts
function get<T>(cache: Cache<T>, key: string): T | undefined;
function get<T>(cache: Cache<T>, key: string, fallback: T): T;
function get<T>(cache: Cache<T>, key: string, fallback?: T): T | undefined {
  const v = cache.get(key);
  return v !== undefined ? v : fallback;
}
```

### Variance annotations

Do not annotate variance by default. `in`/`out` exist for the rare cases
the TypeScript handbook names (checker performance on deep or circular
types, or a variance the checker cannot infer); a wrong annotation silently
changes what type-checks. Add one only with a test that the intended
assignment fails without it.

# Comments

Comments should be used to explain the "why" behind code, for any trade-offs
made for performance reasons. Comments should be clear and concise, and should
not state the obvious. They should provide context for future maintainers and
explain the reasoning behind design decisions.

It's okay to include large comments explaining logic behind module design, but
they should be kept up to date and revised regularly to ensure that they remain
accurate and relevant.

# Modules

Prefer larger modules, named after main concept or problem area. Modules are
just JS objects, so you can use similar approach to OCaml functors, where we
have functions that return module (this is done during startup and code ends
up being performant).

# Linting and formatting

Use oxlint and oxfmt for linting and formatting.
