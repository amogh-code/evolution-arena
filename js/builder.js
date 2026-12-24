/* A body from seven knobs, written straight into genes. */
import { GLOBALS, GENES, B, G, NERVE_GENES } from './genome.js';
export const KNOBS = [
  { id: 'legs', name: 'Pairs of legs', min: 1, max: 4, step: 1 }, { id: 'leg', name: 'Leg length', min: 0, max: 1, step: 0.02 },
  { id: 'thick', name: 'Leg thickness', min: 0, max: 1, step: 0.02 }, { id: 'knees', name: 'Joints in each leg', min: 1, max: 3, step: 1 },
  { id: 'trunk', name: 'Body length', min: 0, max: 1, step: 0.02 }, { id: 'neck', name: 'Neck', min: 0, max: 1, step: 0.02 }, { id: 'tail', name: 'Tail', min: 0, max: 1, step: 0.02 },
];
const S = 'fill="none" stroke="#17204f" stroke-linecap="round"';
const ART = {
  legs: `<path ${S} stroke-width="8" d="M9 10h26"/><path ${S} stroke-width="4" d="M10 13v16M18 13v16M26 13v16M34 13v16"/>`,
  leg: `<path ${S} stroke-width="8" d="M9 7h26"/><path ${S} stroke-width="4" d="M12 9v20M32 9v20"/><path ${S} stroke-width="2" d="M22 14v14M19 17l3-3 3 3M19 25l3 3 3-3"/>`,
  thick: `<path ${S} stroke-width="4" d="M12 6v22"/><path ${S} stroke-width="12" d="M31 9v16"/>`,
  knees: `<path ${S} stroke-width="5" d="M17 4l10 12-9 13"/><circle cx="27" cy="16" r="4.5" fill="#2f63d8"/>`,
  trunk: `<path ${S} stroke-width="9" d="M12 11h20"/><path ${S} stroke-width="2" d="M7 26h30M10 23l-3 3 3 3M34 23l3 3-3 3"/>`,
  neck: `<path ${S} stroke-width="8" d="M8 25h16"/><path ${S} stroke-width="6" d="M25 24l7-14h5"/>`,
  tail: `<path ${S} stroke-width="8" d="M20 22h16"/><path ${S} stroke-width="4" d="M18 21Q8 20 7 7"/>`,
};
export const knobIcon = (id) => `<svg viewBox="0 0 44 34" aria-hidden="true">${ART[id]}</svg>`;

const r63 = (v) => Math.max(0, Math.min(63, Math.round(v)));
export function fromKnobs(k) {
  const n = 2 + (k.neck > 0.05) + (k.tail > 0.05), g = new Uint8Array(GLOBALS + n * GENES).fill(32);
  g.set([24, 16, 32, 20, 40, 30, 32, 32]);
  const set = (b, o) => { for (const [name, v] of Object.entries(o)) g[GLOBALS + b * GENES + B[name]] = r63(v); };
  const links = { 1: 0, 2: 24, 3: 48, 4: 56 };
  set(0, { length: (k.trunk * 63) / (0.45 + k.legs * 0.42) + 4, thick: 22, taper: 45, links: links[k.legs], shrink: 46, bend: 16, swing: 6, lift: 6, lag: 32, double: 0, strength: 50 });
  set(1, { from: 1, pair: 63, at: k.legs === 1 ? 32 : 32, serial: k.legs === 1 ? 0 : 48, around: 14, sweep: 30, length: k.leg * 60 + 2, thick: 8 + k.thick * 50, taper: k.knees > 1 ? 36 : 40,
    links: links[k.knees], shrink: 34, bend: k.knees > 1 ? 50 : 16, swing: 30, lift: 12, mirror: 32, double: 0, strength: 60 });
  let b = 2;
  if (k.neck > 0.05) set(b++, { from: 1, pair: 0, at: 1, serial: 0, around: 63, sweep: 42, length: k.neck * 46, thick: 32, taper: 58, links: 0, swing: 4, lift: 3, double: 0 });
  if (k.tail > 0.05) set(b++, { from: 1, pair: 0, at: 62, serial: 0, around: 63, sweep: 6, length: 6 + k.tail * 36, thick: 20, taper: 28, links: 24, shrink: 40, bend: 20, swing: 8, lift: 10, double: 0 });
  g[G.spare] = 0;
  return g;
}
/* same body, fresh random nerves */
export function newNerves(g0, r) {
  const g = g0.slice(); g[G.tempo] = 12 + r.int(48);
  for (let i = GLOBALS; i < g.length; i++) {
    const k = (i - GLOBALS) % GENES;
    if (!NERVE_GENES.has(k) || k === B.strength) continue;
    g[i] = k === B.touch || k === B.pitch || k === B.roll || k === B.steer ? 28 + r.int(8) : r.int(64);
  }
  return g;
}
