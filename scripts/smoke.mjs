// Headless wasm check: run 3 game days, verify determinism and tick cost.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { createSim } from '../web/sim.js';
const wasm = readFileSync(new URL('../web/sim.wasm', import.meta.url));
const defs = readFileSync(new URL('../web/defs.json', import.meta.url), 'utf8');
async function run(seed, ticks) {
  const s = await createSim(wasm, defs);
  s.init(seed);
  let worst = 0, total = 0, evs = 0;
  for (let i = 0; i < ticks; i++) { const t = performance.now(); s.tick(); const d = performance.now() - t; total += d; worst = Math.max(worst, d); if (i % 50 === 0) evs += s.events().length; }
  return { snap: s.snapshot(), save: s.save(), hash: s.stateHash(), worst, avg: total / ticks, evs };
}
const a = await run(7, 21600), b = await run(7, 21600);
assert.equal(a.save, b.save, 'same seed must give identical state');
assert.match(a.hash, /^[0-9a-f]{16}$/, 'state hash format');
assert.equal(a.hash, b.hash, 'same seed must give identical state hash');
assert.equal(a.snap.cmdLogTruncated, false, 'cmd log not truncated in smoke run');
assert(a.snap.sims.every((x) => x.needs.reduce((p, q) => p + q) / 8 > 20), 'sims stay healthy');
console.log(`3 days: avg tick ${(a.avg * 1000).toFixed(0)}us, worst ${a.worst.toFixed(2)}ms, save ${a.save.length} bytes, funds ${a.snap.funds}`);
console.log('smoke OK');
