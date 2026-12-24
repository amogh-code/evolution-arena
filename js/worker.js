/* One of several judges. Gets genomes, runs their races, sends back the distances. */
import { Engine } from './sim.js';
let engine;
onmessage = async ({ data }) => {
  if (data.wasm) { engine = await Engine.load(data.wasm); postMessage({ ready: true }); return; }
  postMessage({ id: data.id, out: data.genomes.map((g) => engine.race(g, data.env)) });
};
