/*
 * Genes, and how genes become a body.
 *
 * A genome is a string. Every gene is one character with 64 possible values, so a whole animal
 * fits in a link. The first GLOBALS characters belong to the whole animal; after that come
 * blocks of GENES characters, one block per kind of limb.
 *
 * The first block is the trunk, which can repeat into a chain of segments. Every later block
 * describes a limb: which earlier block it grows from, where, at what angle, whether it comes
 * as a mirrored pair, whether it appears on every segment, how many links it has, and how each
 * joint moves. One changed character can therefore add a whole pair of legs, or lengthen all of
 * them, which is the trick real bodies use too. The idea of growing a body from a small graph
 * with repeats and mirrors is Karl Sims's (1994).
 */

export const GLOBALS = 8;
export const GENES = 25;
export const MAX_BLOCKS = 7;
export const MAX_PARTS = 20;
export const SPEC = 32;

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const VALUE = new Uint8Array(128).fill(255);
for (let i = 0; i < 64; i++) VALUE[ABC.charCodeAt(i)] = i;

export const encode = (g) => { let s = ''; for (const v of g) s += ABC[v & 63]; return s; };
export function decode(s) {
  if (typeof s !== 'string' || s.length < GLOBALS + GENES * 2) return null;
  if ((s.length - GLOBALS) % GENES || (s.length - GLOBALS) / GENES > MAX_BLOCKS) return null;
  const g = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const v = s.charCodeAt(i) < 128 ? VALUE[s.charCodeAt(i)] : 255;
    if (v === 255) return null;
    g[i] = v;
  }
  return g;
}

/* whole-animal genes */
export const G = { tempo: 0, posture: 1, hue: 2, accent: 3, pattern: 4, scale: 5, eyes: 6, spare: 7 };
/* genes of a block */
export const B = {
  from: 0, pair: 1, at: 2, serial: 3, around: 4, sweep: 5, length: 6, thick: 7, taper: 8, links: 9,
  shrink: 10, bend: 11, swing: 12, swingAt: 13, lift: 14, liftAt: 15, lag: 16, mirror: 17,
  double: 18, skew: 19, touch: 20, pitch: 21, roll: 22, strength: 23, steer: 24,
};

/* ---------------------------------------------------------------- random numbers */

/* sfc32: small, fast, and the same everywhere. Seeds are any list of integers. */
export function rng(...seeds) {
  let a = 0x9e3779b9, b = 0x243f6a88, c = 0xb7e15162, d = 1;
  const next = () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0; a = b ^ (b >>> 9); b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11); c = (c + t) | 0;
    return t >>> 0;
  };
  for (const s of seeds) { a ^= s | 0; b = (b + Math.imul(s | 0, 0x85ebca6b)) | 0; for (let i = 0; i < 12; i++) next(); }
  const r = () => next() / 4294967296;
  r.int = (n) => Math.floor(r() * n);
  /* roughly normal, without Math.log or Math.cos, which differ between browsers */
  r.normal = () => (r() + r() + r() + r() + r() + r() - 3) * 1.4142;
  return r;
}

/* ---------------------------------------------------------------- making and changing genomes */

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const blocks = (g) => (g.length - GLOBALS) / GENES;
const at = (b, k) => GLOBALS + b * GENES + k;

function randomBlock(r) {
  const b = new Uint8Array(GENES);
  for (let k = 0; k < GENES; k++) b[k] = r.int(64);
  /* reflexes start switched off: a newborn has rhythm but no sense */
  for (const k of [B.touch, B.pitch, B.roll, B.steer]) b[k] = 28 + r.int(8);
  return b;
}

export function randomGenome(r) {
  const n = 2 + r.int(3) + (r() < 0.3 ? 1 : 0);
  const g = new Uint8Array(GLOBALS + n * GENES);
  for (let k = 0; k < GLOBALS; k++) g[k] = r.int(64);
  g[G.posture] = clamp(Math.round(16 + r.normal() * 8), 0, 63);
  for (let b = 0; b < n; b++) g.set(randomBlock(r), at(b, 0));
  g[at(0, B.bend)] = clamp(Math.round(15 + r.normal() * 5), 0, 63);
  return g;
}

const NEUTRAL = new Set([G.hue, G.accent, G.pattern, G.scale, G.eyes, G.spare]);

/* A child's typing errors. `what` limits them to the body or the nerves for the experiments. */
export const NERVE_GENES = new Set([B.swing, B.swingAt, B.lift, B.liftAt, B.lag, B.mirror, B.double, B.skew,
  B.touch, B.pitch, B.roll, B.strength, B.steer]);

export function mutate(g0, r, { what = 'all', rate = 1 } = {}) {
  let g = g0.slice();
  const n = blocks(g);
  /* structural change: a limb appears, is copied, or is lost */
  if (what !== 'nerves' && r() < 0.16 * rate) {
    const k = r();
    if (k < 0.62 && n < MAX_BLOCKS) {
      const add = new Uint8Array(g.length + GENES);
      add.set(g);
      let b;
      if (k < 0.34 && n > 1) { b = g.slice(at(1 + r.int(n - 1), 0)); b = b.slice(0, GENES); b[B.at] = r.int(64); b[B.around] = clamp(b[B.around] + Math.round(r.normal() * 12), 0, 63); }
      else b = randomBlock(r);
      add.set(b, g.length);
      g = add;
    } else if (n > 2) {
      const cut = 1 + r.int(n - 1);
      const less = new Uint8Array(g.length - GENES);
      less.set(g.subarray(0, at(cut, 0)));
      less.set(g.subarray(at(cut + 1, 0)), at(cut, 0));
      g = less;
    }
  }
  const p = (2.4 * rate) / g.length * (r() < 0.25 ? 2.5 : 1);
  let changed = 0;
  for (let tries = 0; tries < 4 && !changed; tries++) {
    for (let i = 0; i < g.length; i++) {
      const isGlobal = i < GLOBALS;
      const gene = isGlobal ? -1 : (i - GLOBALS) % GENES;
      if (what === 'nerves' && !(isGlobal ? i === G.tempo : NERVE_GENES.has(gene))) continue;
      if (what === 'body' && (isGlobal ? i === G.tempo : NERVE_GENES.has(gene))) continue;
      const skin = isGlobal && NEUTRAL.has(i);
      if (r() >= (skin ? 0.12 : p)) continue;
      if (skin) { g[i] = i === G.hue || i === G.accent ? (g[i] + 64 + Math.round(r.normal() * 3)) & 63 : clamp(g[i] + Math.round(r.normal() * 4), 0, 63); continue; }
      const round = gene === B.swingAt || gene === B.liftAt || gene === B.lag || gene === B.mirror;
      let v = r() < 0.12 ? r.int(64) : g[i] + Math.round(r.normal() * 5) || g[i] + (r() < 0.5 ? 1 : -1);
      g[i] = round ? (v + 128) & 63 : clamp(v, 0, 63);
      changed++;
    }
  }
  return g;
}

/* Two parents. Limb blocks line up; each comes whole from one of them, so limbs stay limbs. */
export function cross(a, b, r) {
  const n = blocks(a);
  const g = a.slice();
  for (let k = 0; k < GLOBALS; k++) if (r() < 0.5) g[k] = b[k];
  for (let k = 0; k < n && k < blocks(b); k++) {
    const u = r();
    if (u < 0.35) g.set(b.subarray(at(k, 0), at(k + 1, 0)), at(k, 0));
    else if (u < 0.55) for (let j = 0; j < GENES; j++) if (r() < 0.5) g[at(k, j)] = b[at(k, j)];
  }
  return g;
}

/* ---------------------------------------------------------------- growing a body */

const u = (v) => v / 63;                    // 0..1
const s = (v) => (v - 31.5) / 31.5;         // -1..1
const cube = (v) => { const x = s(v); return x * x * x; };   // mostly "no effect" in the middle
const TAU = 6.283185307179586;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mad = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => mul(a, 1 / Math.sqrt(dot(a, a)));
const across = (v, d) => norm(mad(v, d, -dot(v, d)));     // the part of v at right angles to d

/* swing carries the tip forwards, lift carries it outwards */
function axes(d) {
  const f = across(Math.abs(d[0]) < 0.85 ? [1, 0, 0] : [0, 1, 0], d);
  return { s: cr(d, f), l: mul(f, -1) };
}

/*
 * grow(genome, trig) returns the limbs in the pose the animal stands in, scaled so that it
 * weighs `mass` kilograms, or null if the genes describe something that cannot stand on the
 * start line (too many limbs, or too big for the lane). trig is the engine's own sine, cosine
 * and volume, so that bodies come out the same on every machine.
 */
export function grow(g, trig, { mass = 30, density = 1000 } = {}) {
  const { sin, cos, volume } = trig;
  const spin = (v, k, a) => { const c = cos(a), q = sin(a); return mad(mad(mul(v, c), cr(k, v), q), k, dot(k, v) * (1 - c)); };
  const n = blocks(g);
  const gene = (b, k) => g[at(b, k)];
  const parts = [];
  /* chains[b] lists every place block b grew: arrays of part numbers */
  const chains = [];

  const tilt = g[G.posture] > 16 ? ((g[G.posture] - 16) / 47) * 1.25 : ((g[G.posture] - 16) / 16) * 0.3;

  const sprout = (b, start, dir, r0, parent, side, seg, phase0) => {
    const out = [];
    const links = [1, 1, 1, 2, 2, 2, 3, 4][gene(b, B.links) >> 3];
    const bendGene = gene(b, B.bend);
    const zig = bendGene >= 32;
    const bend = s((bendGene & 31) * 2 + 0.5) * 1.05;
    let L = b === 0 ? 0.55 + u(gene(b, B.length)) * 1.5 : 0.35 + u(gene(b, B.length)) * 1.75;
    let ra = r0, A = start, d = dir;
    const ax0 = axes(d);
    for (let k = 0; k < links; k++) {
      if (parts.length >= MAX_PARTS + 4) return out;
      if (k > 0) d = norm(spin(d, ax0.s, zig && k % 2 ? -bend : bend));
      const taper = 0.45 + u(gene(b, B.taper)) * (b === 0 ? 0.8 : 0.85);
      const rb = Math.max(0.07, ra * taper);
      const len = Math.max(L, Math.abs(ra - rb) * 1.15 + 0.05);
      const ax = axes(d);
      const lag = s(gene(b, B.lag)) * TAU * 0.5;
      const p = {
        parent: k ? out[k - 1] : parent, block: b, link: k, seg, side, A, d, L: len, ra, rb,
        s: ax.s, l: ax.l, rj: ra,
        swing: u(gene(b, B.swing)) * (b === 0 ? 0.7 : 1.05), swingAt: (gene(b, B.swingAt) / 64) * TAU + lag * k + phase0,
        lift: u(gene(b, B.lift)) * (b === 0 ? 0.6 : 0.85), liftAt: (gene(b, B.liftAt) / 64) * TAU + lag * k + phase0,
        double: gene(b, B.double) >= 52 ? 2 : 1, skew: s(gene(b, B.skew)) * 0.75,
        strength: 0.35 + 0.65 * u(gene(b, B.strength)), steer: cube(gene(b, B.steer)) * 1.6,
        pitch: cube(gene(b, B.pitch)) * 1.4, roll: cube(gene(b, B.roll)) * 1.4, touch: cube(gene(b, B.touch)) * 0.9,
        turn: (gene(b, B.mirror) / 64) * TAU,
      };
      parts.push(p); out.push(parts.length - 1);
      A = mad(A, d, len);
      ra = rb; L *= 0.6 + u(gene(b, B.shrink)) * 0.55;
    }
    return out;
  };

  /* the trunk runs from the head backwards */
  chains[0] = [sprout(0, [0, 0, 0], [-cos(tilt), -sin(tilt), 0], 0.2 + u(gene(0, B.thick)) * 0.42, -1, 0, 0, 0)];

  for (let b = 1; b < n; b++) {
    chains[b] = [];
    const from = gene(b, B.from) % 3 === 0 ? gene(b, B.from) % b : 0;    // two in three grow from the trunk
    const pair = gene(b, B.pair) >= 20;
    const serial = gene(b, B.serial) >= 34;
    for (const chain of chains[from]) {
      let spots;
      const along = u(gene(b, B.at));
      if (serial) spots = chain.map((p, k) => [p, along, k]);
      else { const q = along * chain.length, k = Math.min(chain.length - 1, Math.floor(q)); spots = [[chain[k], q - k, 0]]; }
      const segLag = serial ? s(gene(b, B.serial) * 2 - 64) * TAU * 0.5 : 0;
      for (const [pi, t, k] of spots) {
        if (parts.length > MAX_PARTS) return null;
        const P = parts[pi];
        const sided = P.side !== 0;
        const lone = !sided && !pair;
        const forward = P.block === 0 ? mul(P.d, -1) : P.d;
        const refA = P.block === 0 ? across([0, -1, 0], P.d) : across(Math.abs(P.d[0]) < 0.9 ? [1, 0, 0] : [0, -1, 0], P.d);
        const refB = P.block === 0 ? [0, 0, 1] : cr(P.d, refA);
        let phi = u(gene(b, B.around)) * 3.1416, psi = s(gene(b, B.sweep)) * 1.45;
        if (lone) phi = phi < 1.5708 ? 0 : 3.1416;
        else if (!sided) phi = 0.25 + phi * 0.85;
        const d = norm(mad(mul(mad(mul(refA, cos(phi)), refB, sin(phi)), cos(psi)), forward, sin(psi)));
        if (lone) d[2] = 0;
        const R = P.ra + (P.rb - P.ra) * t;
        const r0 = Math.max(0.08, R * (0.28 + 0.67 * u(gene(b, B.thick))));
        const A = mad(mad(P.A, P.d, P.L * t), d, Math.max(0, R - r0 * 0.7) * 0.9);
        const grown = sprout(b, A, d, r0, pi, sided ? P.side : pair ? 1 : 0, k, segLag * k);
        if (grown.length) parts[grown[0]].rj = Math.sqrt(r0 * R);
        chains[b].push(grown);
      }
    }
  }
  if (parts.length < 2 || parts.length > MAX_PARTS) return null;

  /* the left side is the right side in a mirror */
  const twin = new Map();
  const half = parts.length;
  for (let i = 0; i < half; i++) {
    const p = parts[i];
    if (p.side !== 1) continue;
    if (parts.length >= MAX_PARTS) return null;
    /* limbs growing out of a paired limb keep that limb's timing between left and right */
    let top = p; while (parts[top.parent].side === 1) top = parts[top.parent];
    const flip = (v) => [v[0], v[1], -v[2]], back = (v) => [-v[0], -v[1], v[2]];
    twin.set(i, parts.length);
    parts.push({
      ...p, side: -1, A: flip(p.A), d: flip(p.d), s: back(p.s), l: back(p.l),
      parent: twin.has(p.parent) ? twin.get(p.parent) : p.parent,
      swingAt: p.swingAt + top.turn, liftAt: p.liftAt + top.turn, mirrorOf: i,
    });
  }

  /* same flesh for everyone */
  let V = 0;
  for (const p of parts) V += volume(p.L, p.ra, p.rb);
  /* a cube root by Newton's method, because Math.cbrt is allowed to differ between browsers */
  const root3 = (v) => { let k = 0.3; for (let i = 0; i < 40; i++) k = (2 * k + v / (k * k)) / 3; return k; };
  const k = root3(mass / density / V);
  let lo = 1e9, hi = -1e9, x0 = 1e9, x1 = -1e9, z1 = 0;
  for (const p of parts) {
    p.A = mul(p.A, k); p.L *= k; p.ra *= k; p.rb *= k; p.rj *= k;
    const E = mad(p.A, p.d, p.L);
    for (const [c, r] of [[p.A, p.ra], [E, p.rb]]) {
      lo = Math.min(lo, c[1] - r); hi = Math.max(hi, c[1] + r);
      x0 = Math.min(x0, c[0] - r); x1 = Math.max(x1, c[0] + r); z1 = Math.max(z1, Math.abs(c[2]) + r);
    }
  }
  const size = { length: x1 - x0, height: hi - lo, width: 2 * z1, unit: k };
  /* must fit on the start line. Giants and dwarfs are judged by the shape they would have at 30 kg. */
  const fit = root3(mass / 30);
  if (size.length > 2.6 * fit || size.height > 2.4 * fit || z1 > 0.95 * fit) return null;
  for (const p of parts) p.A = [p.A[0] - x0, p.A[1] - lo + 0.01, p.A[2]];

  return { parts, size, tempo: 0.55 + u(g[G.tempo]) * u(g[G.tempo]) * 2.6 };
}

/* the numbers the engine reads */
export function write(body, spec) {
  body.parts.forEach((p, i) => {
    spec.set([p.parent, ...p.A, ...p.d, p.L, p.ra, p.rb, ...p.s, ...p.l, p.side, p.swing, p.swingAt, p.lift, p.liftAt,
      p.double, p.skew, p.strength, p.steer, p.pitch, p.roll, p.touch, p.rj], i * SPEC);
  });
  return body.parts.length;
}
