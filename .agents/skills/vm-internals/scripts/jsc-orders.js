// Plain JavaScript for the WebKit shell. With Bun use its DFG counter after warm-up.
function lineTotal(line) {
  return line.price * line.count;
}
const usual = { price: 7, count: 3 };
const ring = new Uint32Array(256);
for (let i = 0; i < 500_000; i++) ring[i & 255] = lineTotal(usual);
if (ring.reduce((a, b) => a + b, 0) !== 5376) throw new Error('wrong order total');
if (typeof Bun !== 'undefined') {
  import('bun:jsc').then(jsc => console.log('DFG compiles:', jsc.numberOfDFGCompiles(lineTotal)));
}
