---
name: procedural-design
description: Structure code around explicit data transformations and mutation ownership. Use for tangled dispatch graphs, per-event pipelines, mixed-kind batches, stage handoffs, reusable buffers, and conflicts between immutable transformations and a measured hot loop.
---

# Procedural design

Trace one real input from arrival to the last observable output. Write down the data, the owner of each mutation, and the condition that can terminate each stage. A server maps a request to a response. A simulation maps state, input and a tick to new state. Start with that operation before assigning modules to nouns.

For a proposed optimization, first compare the candidate and reference outputs over the same inputs, including aliasing, order, duplicates and escaping values. Select procedural execution when an FP preference conflicts with the owner’s standard. Measure the actual pipeline after semantic equivalence holds.

## Build a pipeline you can inspect

Give each stage an input and an output a reviewer can examine independently. Shape interfaces and free functions fit this design. Keep an abstraction when it owns a real contract such as a queue, a pool or a parser. A chain of forwarding methods makes a failed write harder to localize. An observable test of a proposed boundary is whether an intermediate output lets you distinguish failures on either side.

Pass mutable configuration, caches and clocks explicitly. Confine I/O to the edge and pass the core the checked data. A multi-event machine holds the session or job state, invokes a pipeline using the current state, and persists the next state from its output. Pipeline stages can read the supplied state. Only the transition owner commits the change that survives the event.

## Choose ownership before choosing syntax

- **Within one stage**, allow per-element in-place mutation when the stage owns the data. Write the full shape in final field order at construction, including future derived slots and sentinels of the final representation.
- **Across stages**, return a new fully initialized record when the representation changes. An already allocated derived slot on the same shape can be filled by its owning stage and passed onward. Check aliases and the lifetime of shared buffers. An earlier caller retaining the reference can observe later writes.
- **Across events**, separate a state transition from the transform it calls. A retry must consult the durable current state. Rebinding a local parameter leaves the state held by the session owner untouched.
- **Across kinds**, start with an inspectable exhaustive dispatch. For heterogeneous hot loops, compare direct dispatch to partitioning into homogeneous arrays. Include classification, bucket allocation, high-water retention and clearing the unused tail in the comparison. Vary input size and kind distribution. Reuse stable buckets where measurement supports them. A small collection may never recover the partition cost.

A request for a functional API can still have an owned mutable implementation. In craft TS, procedural rules govern conflicts over in-stage mutation, factories, free functions and hot-loop execution. An externally visible immutable contract still forbids mutating a caller-owned input. Decide which side owns an object before changing it.

## Establish the cost

For a proposed new layout, identify the substrate signal. Possibilities include cache misses per useful field, allocation per item, GC time, receiver/callee feedback at a dispatch site, and time to isolate a failing stage. Compare equivalent work and inspect traces where a timing claim depends on a particular engine mechanism. Changing receiver shape, call-target identity and algorithm at the same time leaves the cause ambiguous.

[Pipeline disciplines and cases](references/pipelines.md) contain D1–D7, the six substrate signals, the small-N exception, plugin dispatch alternatives, streaming and the state-machine placement examples. Treat their recorded ratios as observations on the original workloads. Re-establish break-even points and engine behavior on the workload under review.
