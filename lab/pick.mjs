/* Copies the best animal on each world, with its family line, from lab/runs/ into champions.json. */
import fs from 'node:fs';
const dir = new URL('./runs/', import.meta.url), out = {};
for (const f of fs.readdirSync(dir)) {
  const r = JSON.parse(fs.readFileSync(new URL(f, dir)));
  if (!out[r.world] || r.record.score > out[r.world].score) out[r.world] = { ...r.record, line: r.line };
}
fs.writeFileSync(new URL('../champions.json', import.meta.url), JSON.stringify(out));
for (const [w, c] of Object.entries(out)) console.log(w, c.score, 'm,', c.line.length, 'ancestors');
