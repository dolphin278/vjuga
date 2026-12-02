---
name: type-driven-design
description: Design a domain model from its rules. Use when specifying valid states, payment or job transitions, constrained quantities, smart constructors, parser boundaries, temporal invariants, or choosing between a union and a product. Applies across languages, including changes to scripts and existing APIs.
---

# Type-driven design

Read the issue and the code that writes the data. Before implementation, identify one value the current type admits that the specification forbids, or one legitimate value it cannot express. Write the type and public transition signatures first. An existing model may already express the requirement.

## Model what the consumer can rely on

1. Name the units and roles. A payment id, shipment id, currency amount and a duration each deserve a distinct type even when two share the same storage representation. Wrap a primitive when it has validation rules, could be swapped with another value of the same primitive, or crosses a boundary. A local intermediate without domain meaning can remain raw.
2. Multiply independent choices with a product. Add mutually exclusive alternatives with a sum. Enumerate legal combinations before introducing flags. If an absent field can mean either “never supplied” or “deliberately removed,” give each reason a variant. When the reason has no significance, use an explicit empty value. In craft TypeScript use a present key containing `T | null`.
3. Define the narrowest input for each transition. For example, `capture(Authorized, Receipt) → Captured` excludes capture before authorization. A handler receiving the entire payment union first dispatches on its state. An exhaustive match fails the build on a new case. In TypeScript terminate the switch with `default: return unreachable(payment)`. List exactly the cases that may take a fallback and inspect every writer of the discriminant, including retry paths.
4. Make construction carry the proof. Parse the external representation once and return either a checked value or a typed rejection. Only its parser, guard or total constructor can create a brand. Check every field that downstream code reads. A validated container with unchecked elements still admits malformed input. Serialization erases the proof. Rebuild it at the next trust boundary.
5. Separate evidence from continuing authority. An authorization received at noon establishes what was true at noon. A captured payment also needs an unused authorization, a matching currency and a captured amount within the remaining balance. A constructor can compare amounts in one snapshot. Two workers can both hold that valid snapshot. Enforce the remaining-balance check and expected version atomically at the write, and handle a stale version as an explicit transition outcome. A tagged value alone cannot prove single use, freshness, identity of a remote caller, or durable completion.

## Choose a representation

Write down the logical model before selecting its encoding. A closed sum with variant-specific fields fits an in-process lifecycle. A persisted format may need a version, explicit time units and a decoder for historical rows. Decide how old encodings map to current cases and how the reader handles an unknown tag. Passing an arbitrary new tag into a catch-all success branch silently grants it semantics.

For a profiled hot loop, keep the logical constraints even if physical rows use typed sentinels and a numeric tag, or are partitioned by variant. Identify who may populate and mutate those rows. The procedural stage may own mutation while the public transition still rejects invalid input. Type-driven design applies equally to procedural loops and functional transformations. It introduces no requirement to adopt immutable copies or combinator chains.

## Check the model

Exercise valid construction, rejection of malformed input, round-trip preservation and arbitrary transition sequences against a simple independent model. Name the mutation each test detects. Try adding a variant and compiling unchanged consumers. For a transition requiring a narrower input, verify the forbidden call fails for the expected type error. Test a stale writer at the persistence boundary when the invariant spans multiple events or writers.

[Modeling examples](references/modeling.md) cover smart constructors, schema parsing, defensive input handling, hot-loop layouts, optionality and property tests in the vjuga dialect. For TypeScript-specific checker behavior, the separately installable `typescript` skill covers cast audits, strict config, tuple results and clock representations.
