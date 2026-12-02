// TSV rows are independent randomized blocks: A, unchanged A, B in the same unit.
// The decision below is for lower-is-better measurements.
import { readFile } from 'node:fs/promises';

const [path, percent] = process.argv.slice(2);
const minimum = Number(percent);
if (!path || !percent?.trim() || !Number.isFinite(minimum) || minimum < 0) {
  throw new Error('usage: node paired-summary.mjs timings.tsv min-practical-percent');
}
const rows = (await readFile(path, 'utf8')).trim().split(/\r?\n/);
const effects = [];
const controls = [];
for (const row of rows) {
  const values = row.split('\t').map(Number);
  if (values.length !== 3 || values.some(x => !Number.isFinite(x) || x <= 0)) {
    throw new Error('expected 3 positive, finite tab-separated durations per block');
  }
  const [before, unchanged, after] = values;
  effects.push(100 * (before - after) / before);
  controls.push(100 * Math.abs(before - unchanged) / before);
}
const n = effects.length;
if (n < 6 || n > 1000) throw new Error('use 6–1000 independent blocks');

// Distribution-free interval for the median of independent continuous paired effects.
// Choose the narrowest symmetric order-statistic interval with at least 95% coverage.
let mass = 2 ** -n;
let tail = mass;
let k = 0;
while (2 * tail <= 0.05) {
  k++;
  mass *= (n - k + 1) / k;
  tail += mass;
}
effects.sort((a, b) => a - b);
const low = effects[k - 1];
const high = effects[n - k];
const controlMax = Math.max(...controls);
const margin = Math.max(controlMax, minimum);
console.log(JSON.stringify({
  blocks: n, measure: 'percent latency reduction', medianInterval95: [low, high],
  maxAbsoluteAA: controlMax, minimumPractical: minimum,
  verdict: low > margin ? 'improvement' : high < -margin ? 'regression' : 'inconclusive'
}));
