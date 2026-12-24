/*
 * The genetic algorithm.
 *
 * Eight families race in eight lanes. A family is everyone descended from one founder, so
 * families only mix when a rare graft carries a limb across. Each generation a family's best
 * few have children, every child is a copy with typing errors (sometimes a mix of two parents),
 * everyone runs the ten-second race, and only the best few live to have children again.
 *
 * New body plans walk badly at first because their nerves were tuned for the old body. So each
 * family keeps a small nursery where a new body gets a few generations to learn before it is
 * judged against its elders (after Cheney, Bongard, SunSpiral and Lipson, 2018).
 *
 * A family that stops improving and trails the others dies out, and a stranger takes its lane.
 *
 * Given a seed, the whole history is fixed. It does not depend on how many workers ran it.
 */
import { rng, randomGenome, mutate, cross, encode, decode, blocks } from './genome.js';

export const DEFAULTS = {
  lanes: 8, parents: 6, children: 16, favour: 0.5, nursery: 5, childhood: 9,
  tryouts: 80,          // strangers tried for each empty lane; the best one founds the family
  grace: 24,            // generations a family is safe for
  extinction: true, selection: true,
  make: randomGenome,   // where strangers come from
  what: 'all',          // 'all', or 'nerves' or 'body' to freeze the other half
};

let nextId = 1;
const person = (g, gen, mum, lane, extra) => ({ id: nextId++, g, gen, mum, lane, score: 0, ...extra });
const byScore = (a, b) => b.score - a.score || a.id - b.id;

export class Evolution {
  /* run(genomeStrings) must return a promise of [{score, status, limbs}, ...] in the same order */
  constructor(run, seed = 1, options = {}) {
    this.run = run; this.seed = seed; this.o = { ...DEFAULTS, ...options };
    this.gen = 0; this.tried = 0; this.families = []; this.dead = []; this.events = []; this.founded = 0;
    this.record = null;
  }

  async judge(people) {
    const out = await this.run(people.map((p) => p.g));
    out.forEach((r, i) => { people[i].score = r.score; people[i].status = r.status; });
    this.tried += people.length;
    return people;
  }

  newFamily(lane, founder) {
    const f = { id: ++this.founded, lane, born: this.gen, founder, adults: [founder], best: founder, young: null, stale: 0, history: [] };
    founder.family = f.id;
    f.history.push({ gen: this.gen, who: founder });
    return f;
  }

  /* strangers: entirely random genomes. Most cannot even stand up. */
  async strangers(lanes, tryouts = this.o.tryouts) {
    const all = [];
    for (const lane of lanes) {
      const r = rng(this.seed, 77, this.founded + lane, this.gen);
      for (let i = 0; i < tryouts; i++) all.push(person(encode(this.o.make(r)), this.gen, null, lane));
    }
    await this.judge(all);
    return lanes.map((lane) => {
      const f = this.newFamily(lane, all.filter((p) => p.lane === lane).sort(byScore)[0]);
      return f;
    });
  }

  async begin(founders = null) {
    if (founders) {
      const people = await this.judge(founders.map((g, lane) => person(g, 0, null, lane)));
      this.families = people.map((p) => this.newFamily(p.lane, p));
    } else this.families = await this.strangers([...Array(this.o.lanes).keys()]);
    this.note();
    return this;
  }

  child(f, r, pool, what = this.o.what) {
    const pick = () => {
      if (!this.o.selection) return pool[r.int(pool.length)];
      return pool[Math.min(r.int(pool.length), r.int(pool.length))];     // better parents, more children
    };
    const mum = pick();
    let g = decode(mum.g);
    if (what !== 'body' && what !== 'nerves' && r() < 0.22 && pool.length > 1) g = cross(g, decode(pick().g), r);
    g = mutate(g, r, { what });
    return person(encode(g), this.gen, mum, f.lane, { family: f.id });
  }

  async step() {
    this.gen++;
    const o = this.o, born = [];
    /* families that do well have more children, families that do badly have fewer */
    const rank = [...this.families].sort((a, b) => b.best.score - a.best.score), last = Math.max(1, rank.length - 1);
    for (const f of this.families) {
      const r = rng(this.seed, f.id, this.gen);
      f.kids = [];
      const n = Math.round(o.children * (1 + o.favour * (1 - (2 * rank.indexOf(f)) / last)));
      for (let i = 0; i < n; i++) f.kids.push(this.child(f, r, f.adults, o.what === 'all' && r() < 0.45 ? 'nerves' : o.what));
      if (o.nursery && o.what === 'all' && o.selection) {
        if (!f.young) {
          /* a new body plan: keep trying until a limb was gained, lost or doubled */
          let g = decode(f.adults[r.int(Math.min(3, f.adults.length))].g), mum = f.best;
          const n = blocks(g); let h = g;
          for (let i = 0; i < 24 && blocks(h) === n; i++) h = mutate(g, r, { rate: 2, what: 'body' });
          f.young = { since: this.gen, adults: [person(encode(h), this.gen, mum, f.lane, { family: f.id })], fresh: true };
        }
        f.youngKids = [];
        for (let i = 0; i < o.nursery; i++) f.youngKids.push(this.child(f, r, f.young.adults, r() < 0.8 ? 'nerves' : 'all'));
        if (f.young.fresh) { f.youngKids.push(f.young.adults[0]); f.young.adults = []; f.young.fresh = false; }
      } else f.youngKids = [];
      born.push(...f.kids, ...f.youngKids);
    }
    await this.judge(born);

    for (const f of this.families) {
      if (o.selection) f.adults = [...f.adults, ...f.kids].sort(byScore).slice(0, o.parents);
      else { f.adults = f.kids.slice(0, o.parents); f.best = [...f.adults].sort(byScore)[0]; }
      if (f.youngKids.length) {
        f.young.adults = [...f.young.adults, ...f.youngKids].sort(byScore).slice(0, 3);
        if (this.gen - f.young.since >= o.childhood || f.young.adults[0].score > f.best.score) {
          /* grown up: from here on they are judged like everyone else */
          f.adults = [...f.adults, ...f.young.adults].sort(byScore).slice(0, o.parents);
          f.young = null;
        }
      }
      f.kids = f.youngKids = null;
      if (f.adults[0].score > f.best.score * 1.02) f.stale = 0; else f.stale++;
      if (o.selection && f.adults[0].score > f.best.score) { f.best = f.adults[0]; f.history.push({ gen: this.gen, who: f.best }); }
      if (!o.selection) f.history.push({ gen: this.gen, who: f.best });
    }
    if (o.extinction && o.selection && this.gen % 4 === 0) await this.cull();
    this.note();
    return this;
  }

  /* the weakest family goes, if it has had its chance */
  async cull() {
    const alive = [...this.families].sort((a, b) => b.best.score - a.best.score);
    const last = alive[alive.length - 1], top = alive[0];
    if (this.gen - last.born < this.o.grace || last.stale < 6 || last.best.score > top.best.score * 0.6) return;
    last.died = this.gen; this.dead.push(last);
    const i = this.families.indexOf(last);
    const [f] = await this.strangers([last.lane]);
    this.families[i] = f;
    this.events.push({ gen: this.gen, lane: last.lane, died: last, born: f });
  }

  note() {
    const top = [...this.families].sort((a, b) => b.best.score - a.best.score)[0].best;
    if (!this.record || top.score > this.record.score) this.record = top;
  }
}

/* everyone from the first ancestor to this one */
export function ancestry(p) { const line = []; while (p) { line.push(p); p = p.mum; } return line.reverse(); }
