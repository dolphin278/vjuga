## No casts

`as T` asserts what the compiler could not prove. Treat every one as
`any`:

| form | status |
|---|---|
| `as Brand` / `brand()` inside that brand's parser, guard or total constructor | allowed, marked `// cast-ok: <Brand> parser` |
| any other `as T` | allowed only with `// cast-ok: <reason the compiler cannot see>` on the same line |
| `JSON.parse(x) as T`, `(await res.json()) as T`, `body as T` | `any` — parse instead |
| `as unknown as T` | `any` |
| postfix non-null `x!` | `any` — narrow, or restructure so the value cannot be absent |
| `const x: T = JSON.parse(s)` (annotating an `any`-returning call) | `any` — parse instead |
| `// @ts-ignore` / `// @ts-expect-error` | `any` |
| `as const`, `satisfies T` | not casts; fine |

Count violations with one grep over every directory that holds code
(`src`, `scripts`, `evals`, …). A lint rule is the stronger gate where
the linter has one (oxlint ports these under `typescript/` — confirm in its
rules list; typescript-eslint names: `consistent-type-assertions` with
`assertionStyle: "never"` plus `no-non-null-assertion`, and for the "no `any`" half `no-explicit-any`,
`no-unsafe-assignment` / `no-unsafe-argument` and `ban-ts-comment` — the grep
cannot see an annotated `any` or a ts-comment); the grep is the
fallback and the reviewer's quick count:

```sh
# usage: castgrep src scripts evals   (default: .)
P='\bas (typeof|keyof|never|unknown|any|string|number|boolean|bigint|object|symbol|readonly|[A-Z{[(`])|\bbrand[<(]|[]A-Za-z0-9_)]!([^=]|$)'
grep -rnE "$P" --include='*.ts' --include='*.tsx' --include='*.mts' --include='*.cts' --exclude-dir=node_modules "${@:-.}" \
  | grep -vE 'cast-ok:|:[0-9]+:\s*(import|export \*|export \{|export type \{) '
```

Before trusting a zero, seed `const x = JSON.parse(s) as Foo;` and
`const y = m.get(k)! + 1;` and see the grep flag both. It catches `as T`, `as typeof`, `as never`,
`brand(`/`brand<`, and postfix `!`; a lowercase type alias (`as myType`)
and the legacy `<T>x` assertion slip through. Known false positives: an
alias line inside a multi-line `import { … }` (`  type Foo as Bar,`) and
prose in comments ("behaves as (described)") and string or template
literals ending in `!` (`'Hello!'`) — clear those by reading, not
by adding `cast-ok:`.

A non-zero count is the diff's to-do list. A cast that "has to be there"
usually means the type is wrong upstream: fix the producer's type, not
the consumer's view of it.
