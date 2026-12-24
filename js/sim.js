/* The JavaScript side of the physics engine. */
import { decode, grow, write, SPEC, MAX_PARTS } from './genome.js';

/* The standard race. Everything an experiment changes is one of these. */
export const EARTH = {
  gravity: 9.81, grip: 1.0, lane: 0.8, bump: 0, seed: 1, sub: 8, settle: 0.8, seconds: 10,
  nose: 0,          // 0: measured from the hindmost point, like a long jump. 1: from the foremost
  mass: 30,         // kilograms
  stress: 300000,   // pascals; vertebrate muscle manages 200 to 300 kPa
};

export class Engine {
  static async load(source) {
    const { instance } = source instanceof WebAssembly.Module
      ? { instance: await WebAssembly.instantiate(source) } : await WebAssembly.instantiate(source);
    return new Engine(instance.exports);
  }
  constructor(x) {
    this.x = x;
    this.spec = new Float64Array(x.memory.buffer, x.spec_ptr(), 24 * SPEC);
    this.pose = new Float32Array(x.memory.buffer, x.pose_ptr(), 24 * 7);
    this.trig = { sin: x.sin64, cos: x.cos64, volume: x.solid_volume };
  }
  grow(genome, env = EARTH) {
    const g = typeof genome === 'string' ? decode(genome) : genome;
    return g && grow(g, this.trig, { mass: env.mass });
  }
  /* put a body on the start line of world number `slot` */
  place(slot, body, env = EARTH) {
    const x = this.x, w = x.world(slot);
    x.reset(w, env.gravity, env.grip, env.lane, env.bump, env.seed, env.sub, env.settle, env.seconds, env.nose);
    x.build(w, write(body, this.spec), body.tempo, 1000, env.stress);
    return w;
  }
  /* the whole race at once: how far, and how it ended */
  race(genome, env = EARTH) {
    const body = this.grow(genome, env);
    if (!body) return { score: 0, status: 9, limbs: 0 };
    const w = this.place(0, body, env);
    const score = Math.max(0, this.x.race(w));
    return { score, status: this.x.status(w), limbs: body.parts.length, work: this.x.work(w) };
  }
}
export { MAX_PARTS };
