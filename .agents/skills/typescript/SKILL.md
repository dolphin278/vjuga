---
name: typescript
description: Implement and review strict TypeScript APIs, generics, overloads, narrowing, vjuga tuple Results, branded clocks, erasable modules and import extensions. Use for casts, hidden any, compiler configuration or a public signature whose inferred type changes with the caller’s input.
---

# TypeScript

For a public API, write representative calls before implementing the body. Include a caller that should compile, its inferred result and an input that should fail. Type-check the real entry point with its project configuration. Run it under its actual execution model as a separate check.

## Call signatures and narrowing

Use a type parameter to describe a relationship the caller needs. For a key lookup in an object, binding the key to the input preserves the exact property type:

```ts
function field<Row extends object, K extends keyof Row>(row: Row, key: K): Row[K] {
  return row[key];
}

const row = { count: 3, label: "open" };
const count: number = field(row, "count");
```

Try `field(row, "missing")` in an isolated negative fixture and require the diagnostic on that line. A broad `string` parameter or a union of *all* field values would lose information. For an argument that may have either of two types with the same return type, use a union. For distinct argument lists with different return guarantees, use overloads and check the implementation against each public promise. A successful type-check of the overload declarations alone cannot prove that callers receive the promised value.

For a fallible lookup, keep the typed key constraint in the implementation. A closed, possibly absent field can be represented by `Partial<Row>`; check the value under the contract for missing versus present-but-undefined. If absence is a row-level fact, accept `Row | null`, reject the null row first and return `Result.ok(row[key])` in the narrowed branch. A separate schema parser handles open string keys at an external boundary. Widening a typed object to a dictionary by assertion loses this proof. For example:

```ts
import * as Result from "@dolphin278/vjuga/Result.js";

function lookup<Row extends object, K extends keyof Row>(
  row: Row | null, key: K,
): Result.Result<Row[K], "missing-row"> {
  if (row === null) return Result.err("missing-row");
  return Result.ok(row[key]);
}
```

Start untrusted data as `unknown`. Narrow the value to a checked structure to the last field read. An annotation on a call returning `any`, a double assertion and a postfix non-null assertion all bypass proof. Prefer primitives from `@dolphin278/vjuga` (≥ 12.1), using its installed documentation for exact imports. In craft code use its `Branded`, `brand`, `unreachable`, `Result`, ISO and UUID brands, schema parsers and property primitives; keep domain-specific constructors local. Plain `as const` and `satisfies` preserve useful inference without claiming an unchecked runtime shape.

## Results and time

Return recoverable failures as vjuga `readonly [true, T] | readonly [false, E]`. Inspect index zero before consuming the payload. Translate a throwing dependency with `Result.fromThrowable` or `Result.fromPromise`. Model input rejection as a literal code, I/O failure as a tagged value carrying its cause, and programmer errors as exceptions. Invalid construction arguments may throw `RangeError` or `TypeError`. A successful payload such as “already claimed” cannot also mean that the read failed.

Use separate branded representations for epoch instants and elapsed time. Store UTC epoch milliseconds, or UTC nanoseconds when required. Emit an ISO string via `toISOString()`; require a zone or offset on input. For nanoseconds obtain an instant from `Temporal.Now.instant().epochNanoseconds` or checked external data. `process.hrtime.bigint()` is a monotonic duration source. Render local time only at the presentation boundary.

## Verification

- Enable strict mode, unchecked-index checks, isolated modules, verbatim module syntax and erasable syntax. Run an actual entry under Node type stripping to exercise import extensions and unsupported syntax, or run emitted JavaScript if deploying a build.
- Run the [cast audit](references/cast-audit.md) over every code directory, including tools and evals. Use the seeded positive controls before trusting a zero. Even a one-off script must account for its external inputs.
- Read [language and runtime conventions](references/language.md) for exact compiler switches, branded representations, wall-clock edge cases, diagnostic examples, variance, lint and formatting.
