/* Checks on the physics, the genes and evolution. Run: node test/engine.mjs */
import assert from 'node:assert';
import { engine } from '../lab/pool.mjs';
import { EARTH } from '../js/sim.js';
import { rng, randomGenome, encode, decode, mutate } from '../js/genome.js';
import { Evolution, ancestry } from '../js/evolve.js';
const E = await engine(), F = await engine(), x = E.x, ok = (t) => console.log('ok  ' + t);
const r = rng(4242, 1, 2, 3), zoo = [];
while (zoo.length < 60) { const g = randomGenome(r); if (E.grow(g)) zoo.push(encode(g)); }

for (const g of zoo) assert.equal(encode(decode(g)), g);
ok('genes survive being written down and read back');

const one = zoo.map((g) => E.race(g, EARTH).score), two = [...zoo].reverse().map((g) => F.race(g, EARTH).score).reverse();
assert.deepEqual(one, two); ok('the same animal runs exactly the same race, in any order, in another engine');

/* limp animals (a pascal of muscle) must not gain energy, and joints must hold */
let worst = 0, gain = 0;
for (const g of zoo.slice(0, 20)) {
  const env = { ...EARTH, stress: 1 }, b = E.grow(g, env), w = E.place(0, b, env); let top = -1e9, first = null;
  for (let i = 0; i < 300; i++) { x.step_frame(w); const e = x.energy(w); if (i === 5) first = e; if (i > 5) top = Math.max(top, e); worst = Math.max(worst, x.gap(w)); }
  gain = Math.max(gain, (top - first) / (30 * 9.81));
}
console.log(`    most energy gained: a lift of ${(gain * 100).toFixed(2)} cm; widest joint gap ${(worst * 100).toFixed(1)} cm`);
assert(gain < 0.02 && worst < 0.06); ok('limp animals fall and stay down');

/* free fall takes the time it should */
{ const env = { ...EARTH, stress: 1 }, b = E.grow(zoo[0], env), w = E.place(0, b, env); const y0 = x.com(w, 1); x.step_frame(w); assert(Math.abs(y0 - x.com(w, 1)) < 0.05); ok('nobody starts inside the ground'); }

const kids = [...Array(200)].map(() => mutate(decode(zoo[1]), r)); assert(kids.every((k) => k.every((v) => v >= 0 && v < 64))); ok('mutations stay inside the alphabet');

const run = async (g) => g.map((k) => E.race(k, EARTH)), shuffled = async (g) => { const o = g.map((k, i) => [k, i]).reverse(), out = []; for (const [k, i] of o) out[i] = F.race(k, EARTH); return out; };
const a = await new Evolution(run, 5, { tryouts: 40 }).begin(), b = await new Evolution(shuffled, 5, { tryouts: 40 }).begin(), start = a.record.score;
for (let i = 0; i < 8; i++) { await a.step(); await b.step(); }
assert.equal(a.record.g, b.record.g); assert.equal(a.record.score, b.record.score); ok('the same seed gives the same evolution, however the work is shared out');
assert(a.record.score > start * 1.3); ok(`eight generations help: ${start.toFixed(1)} m to ${a.record.score.toFixed(1)} m`);
const line = ancestry(a.record); assert(line[0].gen === 0 && line.every((p, i) => !i || p.gen > line[i - 1].gen)); ok('the family line runs back to generation 0');
console.log('all passed'); process.exit(0);
