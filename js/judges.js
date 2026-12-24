/* A pool of workers. Work is cut small so that a slow core never holds everyone up. */
export class Judges {
  constructor(module, size) {
    this.free = []; this.queue = []; this.waiting = new Map(); this.id = 0; this.speed = 0;
    this.workers = Array.from({ length: size }, () => {
      const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      w.onmessage = ({ data }) => {
        if (!data.ready) { this.waiting.get(data.id)(data.out); this.waiting.delete(data.id); }
        this.free.push(w); this.next();
      };
      w.postMessage({ wasm: module });
      return w;
    });
  }
  next() {
    while (this.free.length && this.queue.length) {
      const w = this.free.pop(), job = this.queue.shift();
      this.waiting.set(job.id, job.done); w.postMessage({ id: job.id, genomes: job.genomes, env: job.env });
    }
  }
  run(genomes, env) {
    const jobs = [];
    for (let i = 0; i < genomes.length; i += 4) jobs.push(new Promise((done) => this.queue.push({ id: ++this.id, genomes: genomes.slice(i, i + 4), env, done })));
    this.next();
    return Promise.all(jobs).then((r) => r.flat());
  }
}
