// A bounded fixture. Every mode computes the same result; each adds a different cost.
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { getHeapStatistics } from 'node:v8';

const mode = process.argv[2] ?? 'cpu';
if (!['cpu', 'wait', 'churn', 'retain'].includes(mode)) throw new Error('unknown mode');
const retained = [];
const ring = new Array(128);
function priceOrders() {
  let checksum = 0;
  for (let i = 0; i < 100_000; i++) {
    const cents = i % 199;
    checksum += cents;
    if (mode === 'churn' || mode === 'retain') ring[i % ring.length] = { cents };
    if (mode === 'retain' && i % 8 === 0) retained.push(ring[i % ring.length]);
  }
  return checksum;
}
const delay = monitorEventLoopDelay({ resolution: 10 });
delay.enable();
await sleep(30);
globalThis.gc?.();
const heapBefore = process.memoryUsage().heapUsed;
const allocatedBefore = getHeapStatistics().total_allocated_bytes;
const cpuStart = process.cpuUsage();
const start = performance.now();
let result = 0;
for (let batch = 0; batch < 48; batch++) {
  if (mode === 'wait') await sleep(5);
  result += priceOrders();
}
const wallMs = performance.now() - start;
const cpu = process.cpuUsage(cpuStart);
const allocatedAfter = getHeapStatistics().total_allocated_bytes;
const sumTo = n => n * (n + 1) / 2;
const perBatch = Math.floor(100_000 / 199) * sumTo(198) + sumTo(100_000 % 199 - 1);
if (result !== 48 * perBatch) throw new Error('wrong result: ' + result);
await sleep(30);
delay.disable();
globalThis.gc?.();
const heapDelta = process.memoryUsage().heapUsed - heapBefore;
console.log(JSON.stringify({
  mode, result, wallMs, cpuMs: (cpu.user + cpu.system) / 1000,
  maxLoopDelayMs: delay.max / 1e6, ringLast: ring.at(-1)?.cents,
  retainedRecords: retained.length, forcedGC: Boolean(globalThis.gc),
  heapDelta, allocatedBytes: allocatedAfter === undefined ? null : allocatedAfter - allocatedBefore
}));
