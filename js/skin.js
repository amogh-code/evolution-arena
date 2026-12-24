/*
 * Skin. The physics knows only round cones; this wraps them in one smooth hide.
 *
 * Every limb gets its own patch of skin. Each point of the patch is pushed outwards until it
 * sits on the smooth union of that limb and its neighbours, so patches meet without a seam and
 * the hollow of a hip fills in, yet two legs that merely stand close never fuse.
 */
import { SkinnedMesh, Skeleton, Bone, BufferGeometry, BufferAttribute, Matrix4, Vector3, Quaternion, Color,
  MeshStandardMaterial } from '../vendor/three.js';
import { decode, G } from './genome.js';


/* distance from a point to a round cone, and the direction away from it */
function cone(p, l, out) {
  const x = p[0] - l.A[0], y = p[1] - l.A[1], z = p[2] - l.A[2];
  const t = x * l.d[0] + y * l.d[1] + z * l.d[2];
  const rx = x - l.d[0] * t, ry = y - l.d[1] * t, rz = z - l.d[2] * t;
  const q = Math.hypot(rx, ry, rz) || 1e-9;
  const b = (l.ra - l.rb) / l.L, a = Math.sqrt(Math.max(1e-6, 1 - b * b)), k = -b * q + a * t;
  let dist, gq, gt;
  if (k < 0) { const m = Math.hypot(q, t) || 1e-9; dist = m - l.ra; gq = q / m; gt = t / m; }
  else if (k > a * l.L) { const m = Math.hypot(q, t - l.L) || 1e-9; dist = m - l.rb; gq = q / m; gt = (t - l.L) / m; }
  else { dist = q * a + t * b - l.ra; gq = a; gt = b; }
  out[0] = (rx / q) * gq + l.d[0] * gt; out[1] = (ry / q) * gq + l.d[1] * gt; out[2] = (rz / q) * gq + l.d[2] * gt;
  return dist;
}

const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };

/* spots, stripes and bands: genes that change nothing but looks */
function coat(genome, base, unit) {
  const g = decode(genome), kind = g[G.pattern] >> 4, size = unit * (0.32 + (g[G.scale] / 63) * 0.6);
  const main = new Color(base), hsl = {};
  main.getHSL(hsl);
  main.setHSL((hsl.h + ((g[G.hue] - 32) / 64) * 0.05 + 1) % 1, hsl.s, hsl.l);
  const dark = hsl.l > 0.8 ? new Color(0x2b2350) : new Color().setHSL((hsl.h + 0.93 + (g[G.accent] / 64) * 0.14) % 1, Math.min(1, hsl.s * 0.95), hsl.l * 0.52);
  const belly = new Color(base).lerp(new Color(0xffffff), 0.55);
  const seed = g[G.accent] * 3.7;
  return (p, n, limb, along, c) => {
    c.copy(main);
    let m = 0;
    if (kind === 1) m = Math.sin((p[0] / size) * 5.2 + Math.sin(p[1] / size * 2) * 0.6 + seed) > 0.45 ? 1 : 0;
    else if (kind === 2) {
      const s = size * 0.75, ix = Math.floor(p[0] / s), iy = Math.floor(p[1] / s), iz = Math.floor(Math.abs(p[2]) / s);
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let d = -1; d < 2; d++) {
        const x = ix + a, y = iy + b, z = iz + d;
        if (hash(x + seed, y, z) < 0.35) continue;
        const cx = (x + 0.2 + 0.6 * hash(x, y + seed, z)) * s, cy = (y + 0.2 + 0.6 * hash(y, z, x + seed)) * s, cz = (z + 0.5) * s;
        if (Math.hypot(p[0] - cx, p[1] - cy, Math.abs(p[2]) - cz) < s * (0.24 + 0.2 * hash(z, x, y))) m = 1;
      }
    } else if (kind === 3) m = limb.block ? (along > 0.62 ? 1 : 0) : 0;
    if (n[1] < -0.35 && limb.block === 0) { c.copy(belly); m *= 0.0; }
    if (m) c.lerp(dark, 0.9);
  };
}

export const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0 });

/* where the face goes: the foremost end of anything on the midline */
function face(parts) {
  const t = parts[0];
  let best = { bone: 0, c: t.A, r: t.ra, f: t.d.map((v) => -v), x: t.A[0] + t.ra };
  parts.forEach((p, i) => {
    if (p.side || i === 0 || p.rb < t.ra * 0.36) return;
    const c = [0, 1, 2].map((k) => p.A[k] + p.d[k] * p.L);
    if (c[0] + p.rb > best.x + 0.04 && p.d[0] > 0.1) best = { bone: i, c, r: p.rb, f: p.d, x: c[0] + p.rb };
  });
  return best;
}

/* fine: false makes a lighter skin, for crowds */
export function hatch(body, genome, color, fine = true) {
  const [AROUND, CAP, BODY] = fine ? [16, 6, 7] : [10, 4, 4];
  const parts = body.parts, n = parts.length, unit = body.size.unit;
  const pos = [], nor = [], col = [], si = [], sw = [], idx = [];
  const kids = parts.map(() => []);
  parts.forEach((p, i) => { if (p.parent >= 0) kids[p.parent].push(i); });
  const paint = coat(genome, color, unit), c = new Color(), g = [0, 0, 0], gd = [0, 0, 0];

  parts.forEach((l, i) => {
    const near = [i, ...(l.parent >= 0 ? [l.parent] : []), ...kids[i]];
    const thin = Math.min(l.ra, ...near.slice(1).map((j) => parts[j].ra));
    const K = 1 / Math.max(0.006, thin * 0.24);
    /* two directions at right angles to the limb */
    const e1 = Math.abs(l.d[1]) < 0.9 ? [l.d[2], 0, -l.d[0]] : [1, 0, 0];
    let k = e1[0] * l.d[0] + e1[1] * l.d[1] + e1[2] * l.d[2];
    for (let q = 0; q < 3; q++) e1[q] -= l.d[q] * k;
    k = Math.hypot(...e1); for (let q = 0; q < 3; q++) e1[q] /= k;
    const e2 = [l.d[1] * e1[2] - l.d[2] * e1[1], l.d[2] * e1[0] - l.d[0] * e1[2], l.d[0] * e1[1] - l.d[1] * e1[0]];
    const lean = Math.asin(Math.max(-0.999, Math.min(0.999, (l.ra - l.rb) / l.L)));   // where cap meets cone
    const rows = [];
    for (let a = 0; a <= CAP; a++) { const th = Math.PI - (a / CAP) * (Math.PI / 2 + lean); rows.push([Math.cos(th) * l.ra, Math.sin(th) * l.ra]); }
    const [x0, y0] = rows[CAP], x1 = l.L + Math.sin(lean) * l.rb, y1 = Math.cos(lean) * l.rb;
    rows[CAP] = [Math.sin(lean) * l.ra, Math.cos(lean) * l.ra];
    for (let a = 1; a < BODY; a++) { const t = a / BODY; rows.push([rows[CAP][0] + (x1 - rows[CAP][0]) * t, rows[CAP][1] + (y1 - rows[CAP][1]) * t]); }
    for (let a = 0; a <= CAP; a++) { const th = Math.PI / 2 - lean - (a / CAP) * (Math.PI / 2 - lean); rows.push([l.L + Math.cos(th) * l.rb, Math.sin(th) * l.rb]); }
    const first = pos.length / 3;
    for (const [t, r] of rows) for (let s = 0; s < AROUND; s++) {
      const an = (s / AROUND) * 2 * Math.PI, ca = Math.cos(an), sa = Math.sin(an);
      const p = [0, 1, 2].map((q) => l.A[q] + l.d[q] * t + (e1[q] * ca + e2[q] * sa) * Math.max(r, 1e-4));
      cone(p, l, g); const out = [...g];
      let moved = 0;
      const w = [];
      for (let it = 0; it < 5; it++) {
        let sum = 0; gd[0] = gd[1] = gd[2] = 0;
        near.forEach((j, q) => {
          const e = Math.exp(-K * Math.min(50 / K, Math.max(-20 / K, cone(p, parts[j], g))));
          w[q] = e; sum += e; gd[0] += g[0] * e; gd[1] += g[1] * e; gd[2] += g[2] * e;
        });
        const F = -Math.log(sum) / K;
        const step = Math.min(Math.max(0, -F), thin * 0.5 - moved);
        if (it === 4 || step < 1e-5) break;
        for (let q = 0; q < 3; q++) p[q] += out[q] * step;
        moved += step;
      }
      const m = Math.hypot(...gd) || 1;
      const nn = gd.map((v) => v / m);
      pos.push(...p); nor.push(...nn);
      paint(p, nn, l, t / l.L, c); col.push(c.r, c.g, c.b);
      const top = near.map((j, q) => [j, w[q] ** 1.5]).sort((a, b) => b[1] - a[1]).slice(0, 4);
      while (top.length < 4) top.push([0, 0]);
      const tot = top.reduce((a, b) => a + b[1], 0) || 1;
      for (const [j, v] of top) { si.push(j); sw.push(v / tot); }
    }
    for (let a = 0; a < rows.length - 1; a++) for (let s = 0; s < AROUND; s++) {
      const p = first + a * AROUND + s, q = first + a * AROUND + ((s + 1) % AROUND);
      idx.push(p, q, p + AROUND, q, q + AROUND, p + AROUND);
    }
  });

  /* eyes: one bone each, so they can blink and look about */
  const h = face(parts), eyes = [];
  const side = [0, 0, 1];
  let up = [h.f[1] * -h.f[0], 1 - h.f[1] * h.f[1], h.f[1] * -h.f[2]];
  if (Math.hypot(...up) < 0.35) up = [-1, 0, 0]; else { const m = Math.hypot(...up); up = up.map((v) => v / m); }
  const er = Math.max(h.r * 0.36, unit * 0.075);
  for (const z of [1, -1]) {
    const dir = [0, 1, 2].map((q) => h.f[q] * 0.66 + up[q] * 0.52 + side[q] * z * 0.62);
    const m = Math.hypot(...dir), o = dir.map((v, q) => h.c[q] + (v / m) * (h.r - er * 0.25));
    const look = [0.86, 0.12, z * 0.42], lm = Math.hypot(...look), bone = n + eyes.length;
    eyes.push({ at: o, bone: h.bone });
    const ball = (radius, limit, color, push) => {
      const first = pos.length / 3, A = 9, S = 16;
      const f = look.map((v) => v / lm), a = [f[2], 0, -f[0]], am = Math.hypot(...a); for (let q = 0; q < 3; q++) a[q] /= am;
      const b = [f[1] * a[2] - f[2] * a[1], f[2] * a[0] - f[0] * a[2], f[0] * a[1] - f[1] * a[0]];
      for (let i = 0; i <= A; i++) for (let s = 0; s < S; s++) {
        const th = (i / A) * limit, an = (s / S) * 2 * Math.PI;
        const v = [0, 1, 2].map((q) => f[q] * Math.cos(th) + (a[q] * Math.cos(an) + b[q] * Math.sin(an)) * Math.sin(th));
        pos.push(...v.map((x, q) => o[q] + x * radius + f[q] * push)); nor.push(...v); col.push(...color);
        si.push(bone, 0, 0, 0); sw.push(1, 0, 0, 0);
      }
      for (let i = 0; i < A; i++) for (let s = 0; s < S; s++) {
        const p = first + i * S + s, q = first + i * S + ((s + 1) % S);
        idx.push(p, p + S, q, q, p + S, q + S);
      }
    };
    ball(er, Math.PI, [1, 1, 1], 0);
    ball(er * 1.02, 0.86, [0.012, 0.01, 0.03], er * 0.02);
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  geo.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  geo.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(si), 4));
  geo.setAttribute('skinWeight', new BufferAttribute(new Float32Array(sw), 4));
  geo.setIndex(idx);

  const bones = Array.from({ length: n + 2 }, () => { const b = new Bone(); b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false; return b; });
  const mesh = new SkinnedMesh(geo, material);
  mesh.bindMode = 'detached';
  mesh.bind(new Skeleton(bones, bones.map(() => new Matrix4())), new Matrix4());
  mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
  mesh.userData.eyes = eyes;
  return mesh;
}

const P = new Vector3(), R = new Quaternion(), ONE = new Vector3(1, 1, 1), M = new Matrix4(), T = new Matrix4();

/* remember how the animal stood when its skin was made */
export function measure(mesh, pose) {
  mesh.userData.rest = [];
  for (let i = 0; i < mesh.skeleton.bones.length - 2; i++) {
    const o = i * 7;
    mesh.userData.rest.push(new Matrix4().compose(P.set(pose[o], pose[o + 1], pose[o + 2]), R.set(pose[o + 3], pose[o + 4], pose[o + 5], pose[o + 6]), ONE).invert());
  }
}
export function follow(mesh, pose, dx, dz, open = 1, scale = 1) {
  const { bones } = mesh.skeleton, { rest, eyes } = mesh.userData, n = rest.length;
  for (let i = 0; i < n; i++) {
    const o = i * 7;
    M.compose(P.set(pose[o] + dx, pose[o + 1], pose[o + 2] + dz), R.set(pose[o + 3], pose[o + 4], pose[o + 5], pose[o + 6]), ONE);
    bones[i].matrixWorld.multiplyMatrices(M, rest[i]);
  }
  eyes.forEach((e, k) => {
    T.makeScale(1, open, 1); T.setPosition(e.at[0], e.at[1] * (1 - open), e.at[2]);
    M.makeTranslation(-e.at[0], 0, -e.at[2]);
    bones[n + k].matrixWorld.multiplyMatrices(bones[e.bone].matrixWorld, T.multiply(M));
  });
}
