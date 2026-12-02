// Two valid representations of an order line. Change only the receiver map.
const mode = process.argv[2] ?? 'stable';
if (!['stable', 'mixed'].includes(mode)) throw new Error('expected stable or mixed');

function lineTotal(line) {
  return line.price * line.count;
}
const usual = { price: 7, count: 3 };
const alternate = { count: 3, price: 7 };
const ledger = new Uint32Array(256);
for (let i = 0; i < 500_000; i++) ledger[i & 255] = lineTotal(usual);
const before = ledger.reduce((total, value) => total + value, 0);
for (let i = 0; i < ledger.length; i++) {
  ledger[i] = lineTotal(mode === 'mixed' && (i & 1) ? alternate : usual);
}
const after = ledger.reduce((total, value) => total + value, 0);
if (before !== 5376 || after !== before) throw new Error('order totals diverged');
console.log(JSON.stringify({ mode, before, after }));
