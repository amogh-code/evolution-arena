/*
 * The numbers the site quotes, measured on the champions in lab/runs/. Usage: node lab/measure.mjs
 * How many of 300 children beat their parent; the same champion at other sizes; the same champion on other worlds.
 */
import fs from 'node:fs';
import { engine } from './pool.mjs';
import { EARTH } from '../js/sim.js';
import { rng, decode, encode, mutate } from '../js/genome.js';
const E = await engine(), dir = new URL('./runs/', import.meta.url), G = { earth: 9.81, moon: 1.62, mars: 3.71, jupiter: 24.79 }, all = [];
for (const f of fs.readdirSync(dir)) {
  const r = JSON.parse(fs.readFileSync(new URL(f, dir))), env = { ...EARTH, gravity: G[r.world] }, g = r.record.g, par = E.race(g, env).score;
  const rand = rng(r.seed, 123, 0, 0); let n = 0, up = 0, dead = 0;
  while (n < 300) { const k = mutate(decode(g), rand); if (!E.grow(k)) { dead++; continue; } n++; if (E.race(encode(k), env).score > par + 0.005) up++; }
  const size = [3, 30, 300, 3000].map((mass) => { const e = { ...env, mass, lane: 0 }, b = E.grow(g, e); return +(E.race(g, e).score / b.size.length).toFixed(1); });
  const away = Object.fromEntries(Object.keys(G).map((w) => [w, +E.race(g, { ...env, gravity: G[w] }).score.toFixed(1)]));
  let c = decode(g); for (let i = 0; i < 80; i++) { const k = mutate(c, rand); if (E.grow(k)) c = k; }
  const row = { run: f.replace('.json', ''), metres: +par.toFixed(2), better: +(up / 3).toFixed(1), size, away, copy80: +E.race(encode(c), env).score.toFixed(2) };
  all.push(row); console.log(JSON.stringify(row));
}
console.log('children that beat the parent, average %', (all.reduce((s, r) => s + r.better, 0) / all.length).toFixed(1));
fs.writeFileSync(new URL('./measured.json', import.meta.url), JSON.stringify(all, null, 1));
