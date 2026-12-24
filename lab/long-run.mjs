/*
 * One long evolution on one world, written to lab/runs/. Usage: node lab/long-run.mjs earth 7 150
 * The same seed gives the same animals on any computer.
 */
import fs from 'node:fs';
import { engine } from './pool.mjs';
import { Evolution, ancestry } from '../js/evolve.js';
import { EARTH } from '../js/sim.js';

const GRAVITY = { earth: 9.81, moon: 1.62, mars: 3.71, jupiter: 24.79 };
const [world = 'earth', seed = '1', gens = '150'] = process.argv.slice(2);
const E = await engine(), env = { ...EARTH, gravity: GRAVITY[world] };
const e = await new Evolution(async (g) => g.map((x) => E.race(x, env)), +seed).begin();
const curve = [e.record.score];
while (e.gen < +gens) { await e.step(); curve.push(e.record.score); }
const slim = (p) => ({ g: p.g, gen: p.gen, score: +p.score.toFixed(4) });
fs.mkdirSync(new URL('./runs/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL(`./runs/${world}-${seed}.json`, import.meta.url), JSON.stringify({
  world, seed: +seed, gens: e.gen, tried: e.tried, extinct: e.dead.length, record: slim(e.record),
  curve: curve.map((v) => +v.toFixed(3)), families: e.families.map((f) => ({ born: f.born, best: slim(f.best) })),
  line: ancestry(e.record).map(slim),
}));
console.log(world, seed, e.record.score.toFixed(2), 'm', e.tried, 'tried');
