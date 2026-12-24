/* A small pool of worker threads that race genomes, for the experiments and tests in Node. */
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import { Engine, EARTH } from '../js/sim.js';

const WASM = new URL('../engine/physics.wasm', import.meta.url);
if (!isMainThread && workerData?.pool) {
  const engine = await Engine.load(fs.readFileSync(WASM));
  parentPort.on('message', ({ id, genomes, env }) => parentPort.postMessage({ id, out: genomes.map((g) => engine.race(g, env)) }));
}
export const engine = () => Engine.load(fs.readFileSync(WASM));
export function pool(size = 4) {
  const workers = Array.from({ length: size }, () => new Worker(new URL(import.meta.url), { workerData: { pool: true } }));
  const waiting = new Map(); let id = 0, turn = 0;
  for (const w of workers) w.on('message', (m) => { waiting.get(m.id)(m.out); waiting.delete(m.id); });
  const send = (genomes, env) => new Promise((ok) => { waiting.set(++id, ok); workers[turn++ % size].postMessage({ id, genomes, env }); });
  return {
    runner: (env = EARTH) => async (genomes) => {
      const jobs = [];
      for (let i = 0; i < genomes.length; i += 6) jobs.push(send(genomes.slice(i, i + 6), env));
      return (await Promise.all(jobs)).flat();
    },
    close: () => workers.forEach((w) => w.terminate()),
  };
}
