# Measurement: numbers that are not what they seem

Read this before you quote a number as evidence: a rate, a count, a latency,
a before/after, a threshold you are about to set. Measure the claimed quantity
and include a positive control. The relational-databases skill also covers
SQL cost measurement and profiling covers CPU and memory captures.

Each rule carries the defect that taught it, from an agent-written codebase.
None of them was caught by the author re-reasoning; each was caught by
comparing sets or by running the measurement a caveat had excused.

---

## A process that can only produce a supporting number is not evidence

- A decline rate was computed on an oracle **selected on the outcome**, so it
  measured the selection.
- A mechanical trim of a text index treated markup as prose and orphaned
  five entries while the byte count fell exactly as intended.

**A mechanical pass over a file declares the structure it preserves before
it runs, and verifies it after**: by set comparison, not size.

**A caveat is a debt, not a discharge.** "This is an assumption and would
not change the conclusion" is a reason the measurement is cheap to accept,
not a reason to skip it. A reviewer asking "does this change the
conclusion?" gets a correct "no" and stops.

## The instrument is one stage away from the claim

The commonest lie: the number is real, and it describes a neighbouring
quantity. All of these looked like facts:

| claimed | actually measured |
|---|---|
| upsert rate at onset | events per minute, one stage upstream (1.4× off, unsafe direction) |
| "~8 s per message" | a mixture of two populations; moves 1.8 ↔ 8.3 with the mix |
| a similarity threshold of 0.7 | a vendor `score` that was cosine − 0.095 |
| a 7-day count | one backfill day inside the window (6×) |
| "source X carries none of them" | rows that **cannot** hold X's items: a zero made by the filter |
| a count moved "because of the batch" | a pre-fill step that ran alongside: right number, wrong cause |
| a date-range sweep "complete" | undated rows silently dropped (relational-databases § Sweep cursors) |
| "98% predates the change" | a timestamp a backfill deliberately backdates |

Four one-command checks catch most of them:

1. **A zero indicts your filter first**
   (exercise a known match before trusting a zero).
2. **Bucket any N-per-window by day** before it becomes a denominator
   (`GROUP BY date(ts)` over 2–3× the window); look for one day carrying it.
3. **Identity-probe any managed score.** Query the index with a stored
   item's own vector. Not 1.0 means every threshold is on a different scale
   than its name says.
4. **Ask what population an average is over.** A queue, a corpus and a
   cohort can each be a mixture.

**A counter is not the stage you think it is.** A post-filter count of 0
does not mean the upstream stage returned nothing: reading it that way
turned a 3.7% defect into a claimed 33% outage.

**Before building on a column, ask which two situations it must separate,
and whether it does.** "Index returned nothing", "all failed similarity" and
"all failed the window" wrote identical rows; a breakdown from that column
would have been invented, and would have supported whatever the author
expected. Same shape: a capture log writing nothing for both "refused" and
"never enqueued"; an error column holding two distinct strings across 1,000
rows.

## Units

**Before bounding a quantity, say the unit the acceptance bar is written
in.** In one day: wall-clock age bounded where the bar was a span; a
word count applied to a character truncation; a limit documented in lines
that binds in bytes; a result cap counting chunks where thresholds are
calibrated on documents; a field holding extraction time compared against
fetch time.

**A whitespace word count is a paragraph count in Chinese, Japanese, Thai,
Lao, Khmer and Burmese.** A 70-word floor rejected every Chinese-language input
(1,800 characters counted 38 words), and n-gram rules saw the whole document
as 8 tokens. For scripts without spaces, count code points (`[...s].length`,
not `.length`, which counts astral characters twice; on bulk text use
`s.length` minus the low surrogates counted in a `charCodeAt` loop — the
spread allocates an array and ran ~15× slower on 1.4M code points) and convert with a
per-script characters-per-word ratio measured on your own corpus and
recorded with it; keep the threshold in one unit. Do not gate on
`Intl.Segmenter`: its breaks come from the ICU build and differ across
runtimes, so one threshold gives different answers on different machines.

**A length floor counts the thing it gates.** An extractor kept surrounding
boilerplate, so a 66-word item passed a 70-word floor on chrome alone. A retry trigger and an acceptance floor are two constants.

**A third party's offset is a claim.** The UTC boundary rule rejects offset-less
strings at your own boundary. When you must still place a third party's
timestamp: upstream producers write `Z` or `+00:00` on local times they never
converted, so trust an offset only when something independent corroborates
it, and size any tolerance on the corpus (match quarter-hour offsets, not whole hours: +05:30, +05:45, −03:30
exist; a 5-minute slack around whole
hours flagged 5 of 380 offsets, 4 wrongly). An unknown zone is a window
(wall − 14 h, wall + 12 h), its own state, never folded into UTC.

## Rates and windows

- **A window average is wrong when the rate moved inside the window.** A
  4.4-day average understated the current rate 2.3× while volume tripled.
  A ratio survives only if the cohort mix held still inside the window;
  if the mix moved, bucket by cohort. Absolute counts never survive. Swapping to "today" is the same
  error reversed: a partial period is depressed. Anchor on the longest
  change-free span.
- **Percentiles do not average.** The mean of per-shard or per-minute p95s
  is not a p95 of anything: merge raw samples or histograms (HdrHistogram).
  State the n behind each percentile — p99 of 50 samples is the max. A
  closed-loop load generator (fixed connections) stops sending while the
  server stalls, so the tail reads low (coordinated omission): use an
  open-loop generator at a fixed arrival rate, or one that corrects for it.
- **Know which counts settle.** A count keyed on write time freezes when the
  period ends. A count keyed on creation time but filtered by a status
  evaluated at read time keeps accreting: it is a floor; stamp the read
  time. Find settling time by re-query 30+ minutes apart, not by age. On a
  moving table, "I reproduced your numbers" and "I got the same numbers" are
  different claims.
- **Quote no rate without its window and cohort age**, and run the same
  query on something you are not judging, as a control.
- **Measure blast radius at a grain that can see it.** Hourly error rates
  across a 90-second outage matched the hour before; per minute it was
  85 → 11 → 0 → 28.

## Denominators

- Keep retries out of the denominator; count the unit the business loses.
  A metric whose denominator the defect inflates reports the fix as a
  regression.
- A field that exists only on finished rows misses the group the defect
  destroys.
- Deleting data can **raise** a rate by shrinking the denominator; a deploy
  can zero the window you then read as 0%.
- A status-filtered denominator measures the filter: `status = 'published'`
  cannot tell "input broadened" from "we stopped admitting the thin ones".
- Per-call price is not per-unit-of-output price.
- A ledger cannot audit itself; reconcile against an external source.

## Effects and controls

**An effect smaller than a confound you control is not an effect.** A
reranker beat baseline by 0.010 AUC; changing the text fed to it moved its
score by 0.24. Before crediting a small gain, ask how far you could move it
on purpose.

**A/B needs an A/A.** For any noisy before/after measurement — sampled model
output, a benchmark (JIT tiering, CPU frequency and GC move it by several
percent) — rerun the **unchanged** prompt or build with the same procedure
as the baseline, and credit only an effect larger than that spread. Run A and B in separate
fresh processes, interleaved (A B A B …), so thermal drift and JIT or heap
state left by one run land in the A/A spread, not in the difference. A
benchmark must also consume each result (mitata's `do_not_optimize`, or a
sink you print) and vary its input, or the JIT folds or drops the call and
the A/A of an empty loop is tight. Example of the spread: one adjudicator gave a different verdict on 25% of
identical reruns, the same size as a variant's claimed improvement.

**Direction disqualifies; magnitude does not excuse.** A change whose effect
is unmeasured but whose direction aligns with the metric under measurement
does not ship inside the measurement window. A batching change was
defended as small, but it delayed one population first and so skewed the
very span the window measured.

**Run the probe through the shipped function**, not a hand-written matcher,
and build the fixture from a real line. A report of "30 of 32 finished"
came from a test matcher; a shipped regex anchored on the first JSON key matched 0
of 107 real records, because key order differed.

**A fixture is shared state.** Another run's cleanup emptied a benchmark's
fixture, and the paid run scored what it could not see. Check fixture
preconditions in code, with a positive control, before the first spend.

**Calibrate on the population the instrument reads.** An undersized fixture
makes the control pass; a short window is not a trend; a saturated
benchmark is not a verdict.

**An oracle label is not the rule.** Before tuning a check to "must flag X",
recompute X under the approved rule; report the gap rather than bend the
rule to hit the label. Tuning a check until the final outputs are quiet is
fitting: list what you tuned and classify every leftover flag by hand.

## Re-derive the number you were handed

**Re-derive a number when it is load-bearing for a conclusion you are about
to publish.** Without that qualifier the rule licenses unbounded checking;
with it, it is cheap. Agreeing with a number is when nobody checks it.

**Precision is camouflage.** A wrong claim with dates and a table is harder
to doubt than one without. Check the load-bearing numbers in your own most
polished work first.

**When two of your own measurements disagree, chase it.** The
reconciliation is usually worth more than either number.

**Pre-register the verdict and the denominator**, not only the threshold.
Verdicts written before the first query survive a refuted mechanism and a
corrected scale; that is the whole return on pre-registration.

## Thresholds and constants

**Size a constant against the condition that binds.** A 90 s wait was
justified by "30 of 30 covered within 90 s"; coverage was flat from 60 s to
180 s. Two conditions had to hold; the measured one (median 5 s) never
bound; the unmeasured one (median 67 s, worst ~104 s) did, and 90 s sat
under it. A flat coverage curve means you are measuring a non-binding
constraint.

**Watch a constant playing two roles.** One bound was both headroom and an
eligibility cutoff: inputs already older than it silently skipped the path,
so an upstream slowdown switched the feature off.

**When the counter you need is unreadable, find the event reachable only
once it saturates.** A dead-letter count reads 1 on every row (it counts
dead-letter deliveries). Whether delayed redelivery spends the retry budget
was answered by existence: dead-lettering is reachable only after
`max_retries`, and the table had 659 rows produced under delay. When a step
still cannot be observed, close it in code: guard on a quantity that does
not depend on the unknown, so a wrong assumption fails loud and bounded.

## Paths that have never fired

**A success path that has never fired is a prediction.** A retention job
whose oldest record is younger than its threshold has never deleted
anything; if it also swallows exceptions, both directions are unobserved.
Do not publish a decay schedule computed from constants. The silent no-op is
usually the worse branch: the table grows against the cost the job exists
to cap.

**A CPU- or time-limit kill can leave no trace**: no exception, no log, no
dead letter. A batch job that does not budget per item and fail loud
reports success on a batch that lost work.

**Size a ported defect with a probe before planning the fix.** A bug copied
from a sibling tool looked like it hid every CJK item; a recount of 9,730
stored bodies found 0 affected, so the backfill was empty. The probe's
positive control (the old rule reproduced the stored value on 9,730 of
9,730) is what made the zero trustworthy.

**Loosening a gate wakes the fallback behind it.** After a length floor was
fixed, a metadata fallback began firing and stored a third party's summary
as the source text. After changing a threshold, re-run every branch
it guards. A non-primary text source needs a positive check against the
primary one, and must record where the text came from.

**For declarative config, check whether absent means "unset" or
"unchanged".** Deleting a schedule key from a deploy config left the
deployed schedule firing; the diff looked like the fix.

## Scripted edits lie in both directions

1. `str.replace` returns the string unchanged when nothing matched, so a
   failed edit reports success.
2. `includes(old)` passes on multiple matches and edits the wrong one;
   assert the count is exactly 1.
3. The post-write check must grep a string that cannot span a line break:
   a wrapped marker greps 0 on a correct file, and the instinct is to edit
   it again.
4. A string replacement expands `$$`, `$&`, `` $` ``, `$'` (and `$1`–`$99` / `$<name>` when the pattern is a regex with capture groups):
   `src.replace(old, code)` with `$&` in `code` writes the match, and checks
   1–3 still pass. Pass a function (`() => code`) or escape `$` as `$$`.
