---
name: vm-internals
description: Investigate JavaScript execution through bytecode, inline caches, natural JIT tiering, compiler IR, deoptimization and generated x86-64 or AArch64 assembly. Use to establish or falsify a specific runtime mechanism on an identified Node/V8, Bun/JSC or SpiderMonkey build.
---

Write a falsifiable prediction first. Example: after warming `lineTotal` on one receiver map, reversing property insertion order should trigger a map-guard exit in compiled code while preserving the numeric result. The control changes values or repeats work with the original map. A guard in a listing establishes that an exit *exists*; a runtime trace establishes that it *fired*. A CPU profile or separate benchmark determines whether it matters.

**Pin the execution substrate.** Record engine and embedder versions, architecture/CPU, flags, source revision, actual callers, and workload phase. Start with the user's normal binary, natural inputs and natural tiering. Diagnostic switches, synchronous compilation, disabled inlining, forced-tier intrinsics, and debug builds can all change the result. Mark them and repeat the workload with normal settings before reporting a production effect. Before collecting evidence, list options on the deployed binary (Node: `node --v8-options` plus `node --help` for embedder flags). Verify each selected switch there; save uninstrumented native measurements separately for each claimed target. A fast-properties bit distinguishes storage modes; two fast objects can still have different maps.

### Follow one operation through V8

The [shape-change fixture](scripts/order-total.mjs), [mutable-field fixture](scripts/mutable-field.mjs) and [JSC fixture](scripts/jsc-orders.js) ship with this skill. Run from its installation directory. Each command starts a fresh isolate. Preserve stdout and stderr together. The final command writes compiler side files in the scratch directory.

```sh
fixture="$PWD/scripts/order-total.mjs"
out=$(mktemp -d)
node -p '[process.version, process.versions.v8, process.arch]'
node --v8-options > "$out/options"
rg 'print-bytecode|trace-deopt|trace-turbo|print-opt-code|maglev-inlining|concurrent-recompilation' "$out/options"
node --print-bytecode --print-bytecode-filter=lineTotal "$fixture" stable > "$out/bytecode" 2>&1
for mode in stable mixed; do
  node --trace-opt --trace-deopt "$fixture" "$mode" > "$out/$mode" 2>&1
done
(cd "$out" && node --no-concurrent-recompilation --no-maglev-inlining --no-turbo-inlining \
  --trace-turbo --trace-turbo-filter=lineTotal --print-opt-code \
  --print-opt-code-filter=lineTotal "$fixture" mixed > machine 2>&1)
```

1. **Interpreter and feedback.** Find the named function, its constant pool and bytecode offsets. In this fixture Ignition loads `price` and `count` at separate feedback slots, saves the first operand, multiplies, and returns. Slots belong to an operation in a particular caller. A method lookup can see multiple receiver maps while individual targets still inline. For a real polymorphic caller inspect its feedback vector (e.g. V8 debug print of that caller where the build exposes it), the inlining trace and receiver distribution. Two functions with the same source are distinct objects; identical key names alone cannot prove map identity.
2. **Compilation and exits.** Read target tier, function, OSR marker (entry into optimized code from an executing loop), bytecode offset and bailout reason. Distinguish target function, inlined caller and unrelated harness exit. Cold code can stay interpreted; optimized code can be invalidated later. A one-time warm-up exit differs from repeated deopt/recompile at steady state. Check successful completion in both logs. Equal checksums in the fixture are 5376 before and after. Absence of a bailout is inconclusive unless the relevant function or inlined caller actually compiled and the alternate input reached it.
3. **IR to instructions.** In the completed `turbo-lineTotal-*.json` open the per-phase graphs in a compatible [Turbolizer](https://v8.dev/tools/head/turbolizer/) or inspect the JSON locally. Find property loads, their receiver map checks, value representation and overflow guards; trace their inputs into multiplication and return. Compare early and late phases to see whether two checks collapsed. For an indexed loop, follow induction variable, length, bounds guard, backedge and exits. An absent inner-loop check can be hoisted into a preheader or replaced by a stronger guard. For allocation elimination, track creation through escape analysis and materialization on exit; compare escaping and nonescaping variants with equal consumed outputs and measure allocated bytes. Unused allocations disappearing prove little about escaping production work.
4. **Read the selected machine code.** Identify the function and tier header, prologue, fast block, guards, cold exits, safepoints and deopt translations. Read dependencies and address calculations. In the fixture's AArch64 output two `ldur` field loads feed untagging and `smull`; a separate map compare branches away on mismatch. On x86-64 the corresponding object check is a memory-operand `cmpq`; two `movq` loads precede `imull` and an overflow branch. Displacements can include heap tags. Code bytes, registers and offsets change across builds. On another architecture rerun on that binary and inspect its own output; translation is sufficient to inspect emitted instructions, not to claim native throughput.
5. **Decide which machine cost to test.** Follow dependency chains; a short sequence can serialize cache misses. Compare regular versus shuffled accesses at equal size, fit versus exceed cache capacity, skewed versus mixed branches. Confirm cache/branch counters where available. Spills/reloads into stack slots across pressure peaks can explain regressions; exclude frame setup, GC roots and ABI saves before calling a spill. A vector instruction alone does not prove loop vectorization: show its lanes cover independent items, inspect tail handling/alignment, and measure equal useful work. Report inconclusive when hardware events or symbolization are unavailable.

### Test a historical JIT rationale

```sh
for mode in literal equal different; do
  node --no-concurrent-recompilation --no-maglev-inlining --no-turbo-inlining \
    --trace-opt --trace-deopt scripts/mutable-field.mjs "$mode" > "$out/field-$mode" 2>&1
done
rg 'readCounter|dependent field type constness changed' "$out"/field-*
```

All cases construct a counter at zero before warm-up, then set it to seven. A literal-only factory is the positive control for const-field dependency invalidation. Check whether each compiled reader was marked as dependent when the value changed. One tested V8 build distinguished a literal-only field from a second write of zero; this test cannot guarantee that every embedder does. Leave the owner's double-write convention intact when reporting the result.

### Other engines

**JSC.** Bun's `numberOfDFGCompiles(fn)` from `bun:jsc` can confirm at least one DFG compile after natural warm-up. A count does not identify FTL execution or prove the function stayed optimized. In a matching WebKit `jsc` shell, inspect `--options` for bytecode dump, graph dump/filter and DFG disassembly. Run `bun scripts/jsc-orders.js` for the count and, in an option-compatible shell, `jsc --dumpGeneratedBytecodes=true --dumpDFGDisassembly=true scripts/jsc-orders.js` to inspect the named function and its two property loads. Correlate bytecode offset, Structure checks and OSR exit. Preserve the shell revision separately from Bun's linked JSC.

**SpiderMonkey.** Identify Firefox build ID or SpiderMonkey shell revision. Start with Firefox Profiler's JavaScript stacks for the live workload; use the matching standalone shell for bytecode/CacheIR/Warp investigation. Ask the shell for available disassembly and logging options, then reproduce with script-level inputs independent of the browser DOM. Distinguish Baseline feedback stubs from optimizing compilation and bailout snapshots. Release builds can omit spew and shell-only helpers. Record the missing observation or use an instrumented matching revision; a V8 trace is evidence about V8.

Return the predicted artifact, actual function/tier/site, the changed input and control, correctness result and remaining uncertainty. [Engine source and reading catalog](references/sources.md)
