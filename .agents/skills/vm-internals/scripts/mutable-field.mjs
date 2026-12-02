// Read a stable object through optimized code, then change its mutable field.
const mode = process.argv[2];
function makeCounter() {
  const counter = { value: 0 };
  if (mode === 'equal') counter.value = 0;
  if (mode === 'different') {
    counter.value = 1;
    counter.value = 0;
  }
  return counter;
}
if (!['literal', 'equal', 'different'].includes(mode)) throw new Error('unknown mode');
const counter = makeCounter();
function readCounter() { return counter.value; }
let total = 0;
for (let i = 0; i < 500_000; i++) total += readCounter();
counter.value = 7;
if (readCounter() !== 7 || total !== 0) throw new Error('incorrect counter');
console.log(mode, readCounter());
