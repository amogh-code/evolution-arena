/* Puts it together: the endless race, and the things to try. */
import { Engine } from './sim.js';
import { Stage, WORLDS, worldEnv, LANE } from './stage.js';
import { Judges } from './judges.js';
import { Evolution, ancestry } from './evolve.js';
import { Chart, lineupAt } from './chart.js';
import { rng, randomGenome, encode, decode, mutate } from './genome.js';
import { latin } from './names.js';
import { fromKnobs, newNerves, KNOBS, knobIcon } from './builder.js';
import * as noise from './sound.js';

const $ = (s) => document.querySelector(s);
export const LANES = ['#E5384F', '#FFB52E', '#FFF3DC', '#FF9CC6', '#BDDC4B', '#74E0C8', '#B79BFF', '#8FD3FF'];
const ICON = {
  pause: '<svg viewBox="0 0 24 24"><path d="M5 4h5v16H5zM14 4h5v16h-5z"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M6 3l15 9-15 9z"/></svg>',
  loud: '<svg viewBox="0 0 24 24"><path d="M3 9h4l6-5v16l-6-5H3z"/><path d="M16 8q3 4 0 8M19 5q5 7 0 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M3 9h4l6-5v16l-6-5H3z"/><path d="M16 9l6 6M22 9l-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
};
const phone = () => innerWidth <= 820 || innerHeight > innerWidth;
const lite = (navigator.hardwareConcurrency || 4) <= 4 || matchMedia('(pointer:coarse)').matches;

const query = new URLSearchParams(location.search);
const shared = decodeURIComponent(location.hash.slice(1)).split('.');
const seed = +query.get('seed') || 1 + Math.floor(Math.random() * 99999);

const wasm = await WebAssembly.compile(await (await fetch(new URL('../engine/physics.wasm', import.meta.url))).arrayBuffer());
const engine = await Engine.load(wasm);
await Promise.race([document.fonts.load('900 20px Anybody'), new Promise((r) => setTimeout(r, 1500))]);
const stage = new Stage($('#stage'), engine, $('#tags'));
stage.quality = lite ? 1.6 : 2; stage.resize();
const judges = new Judges(wasm, Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 2)));

let world = WORLDS[query.get('world')] ? query.get('world') : 'earth';
let evo = null, mode = 'asleep', running = false, paused = false, looping = false, wait = 0, after = null, shownGen = 0, said = 0;
let best = JSON.parse(localStorage.getItem('evolution-arena') || '{}');

const say = (big, small = '') => { $('#say').textContent = big; $('#sub').textContent = small; };
const choices = (list) => {
  $('#choices').replaceChildren(...(list || []).map(([text, act, quiet]) => {
    const b = document.createElement('button'); b.textContent = text; b.onclick = act; if (quiet) b.className = 'quiet'; b.dataset.touch = ''; return b;
  }));
};
const body = document.body.classList;
const chart = new Chart($('#chart'), (gen) => replay(gen));
const metres = (v) => `${v.toFixed(1)}\u00a0m`;

/* ---------------------------------------------------------------- the engine room */

async function evolve() {
  if (looping) return; looping = true;
  while (running && !paused && !document.hidden && evo) {
    const e = evo; await e.step();
    if (e !== evo) continue;
    chart.set(evo, LANES, best[world]?.score);
    const top = evo.record;
    if (evo.o.what === 'all' && (!best[world] || top.score > best[world].score)) { best[world] = { g: top.g, score: top.score }; localStorage.setItem('evolution-arena', JSON.stringify(best)); }
    if (mode === 'arena') headline();
    /* a fast machine would be done before anyone had looked, so ease off once it has raced ahead */
    const ahead = evo.gen - shownGen;
    await new Promise((r) => setTimeout(r, evo.gen > 600 ? 1200 : ahead > 60 ? 260 : ahead > 30 ? 60 : 0));
  }
  looping = false;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) evolve(); });

const news = [];
function headline() {
  while (said < evo.events.length) { const e = evo.events[said++]; news.push(`Family ${e.lane + 1} died out. A stranger takes its lane.`); }
  const b = metres(evo.record.score);
  $('#say').textContent = `Generation ${shownGen}`;
  if (mode !== 'arena') return;
  $('#sub').textContent = news.length && wait > 0 ? news[0] : shownGen === 0 ? 'Random bodies. Nobody designed them.' : `Best so far ${b}`;
}

/* ---------------------------------------------------------------- races */

function start(entries, options, then) { stage.asleep = false; stage.line(entries, options); wait = options?.hold ?? 0.7; after = then; }

let next = null;
const lineup = () => ({ evo, gen: evo.gen, record: evo.record.score, entries: [...evo.families].sort((a, b) => a.lane - b.lane).map((f) => ({ g: f.best.g, color: LANES[f.lane], tag: f.lane + 1, who: f.best })) });

function arena() {
  mode = 'arena'; stage.close = 1; body.remove('trial', 'asleep', 'trying', 'told'); choices(); $('#card').hidden = true; $('#builder').hidden = true; stage.solo = null; stage.slide = 0;
  const now = next?.evo === evo ? next : lineup(); next = null;
  shownGen = now.gen; news.shift();
  start(now.entries, { lanes: 8, record: now.record }, () => { if (mode === 'arena') arena(); });
  headline(); running = true; evolve();
}

/* before anything: eight sleeping strangers */
function sleep() {
  const r = rng(seed, 77, 0, 0), list = [];
  for (let i = 0; list.length < 8 && i < 400; i++) { const g = randomGenome(r), b = engine.grow(g); if (b && b.parts.length > 3) list.push(encode(g)); }
  stage.asleep = true; stage.world(world);
  stage.line(list.map((g, i) => ({ g, color: LANES[i], tag: i + 1 })), { lanes: 8 });
  stage.close = 0.96; stage.draw(0, true);
}

async function wakeUp() {
  if (mode !== 'asleep') return;
  mode = 'first'; noise.wake(); stage.close = 1; body.remove('asleep'); window.Amogh?.tuck?.();
  say('Go!', 'Ten seconds. As far as you can.'); stage.asleep = false; wait = 0.9;
  after = () => { if (evo?.families.length && mode === 'first') arena(); else setTimeout(after, 200); };
  await found({});
}

async function found(options) {
  running = false; const e = new Evolution((g) => judges.run(g, worldEnv(world)), seed, options);
  evo = e; said = 0; shownGen = 0; news.length = 0;
  await e.begin(); if (evo !== e) return;
  chart.set(evo, LANES, best[world]?.score); running = true; evolve();
}

function replay(gen) {
  if (!evo || body.contains('trial')) return;
  mode = 'replay'; closeAll(); shownGen = gen;
  say(`Generation ${gen}`, gen < evo.gen ? 'A race from the past' : 'The race right now');
  start(lineupAt(evo, gen).map(({ lane, who }) => ({ g: who.g, color: LANES[lane], tag: lane + 1, lane, who })), { lanes: 8, record: evo.record.score }, () => { if (mode === 'replay') arena(); });
}

/* ---------------------------------------------------------------- things to try */

/* your own best, unless it is still hopeless: then one from a long run, so the experiment has something to show */
const champion = () => { const own = [evo?.record, best[world]].filter(Boolean).sort((a, b) => b.score - a.score)[0]; return own && (own.score > 4 || !CHAMPION[world]) ? own : CHAMPION[world] || own; };
const CHAMPION = await fetch(new URL('../champions.json', import.meta.url)).then((r) => r.json()).catch(() => ({}));

function trial(big, small, entries, options, result, opts) {
  mode = 'trial'; running = false; closeAll(); body.add('trial'); body.remove('trying', 'told'); stage.solo = null; choices(); $('#go').textContent = 'Go'; $('#go').hidden = false;
  say(big, small); stage.close = opts?.far || 1;
  start(entries, { ...options, hold: Infinity }, () => {
    $('#go').textContent = phone() ? 'Back' : 'Back to the arena'; $('#go').hidden = false; body.add('told'); result(stage.runners); noise.cheer();
  });
  guess = null; guessing = !!opts?.guess;
  if (opts?.auto) { wait = 1; $('#go').hidden = true; }
}
let guessing = false, guess = null;
function pick(r) {
  if (guessing && stage.state === 'line') {
    guess = r; stage.runners.forEach((q) => q.label?.classList.toggle('pick', q === r)); $('#sub').textContent = 'That one? Press Go.'; return;
  }
  if (stage.crowd || mode === 'asleep') return wakeUp();
  inspect(r);
}
const verdict = (won) => (!guess ? '' : guess === won ? 'You called it. ' : '');
const crown = (r) => r.label?.classList.add('win');

const TRIES = {
  line: { name: 'Race its ancestors', b: '#ffb52e', run: (who = champion()) => {
    let line = who.line || ancestry(who); if (line.length < 4) line = CHAMPION.earth?.line || line;
    const n = Math.min(8, line.length), picks = [...Array(n)].map((_, i) => line[Math.round((i / (n - 1)) * (line.length - 1))]);
    trial('Its whole family line', 'The first ancestor is in the front lane.', picks.map((p, i) => ({ g: p.g, color: LANES[(evo ? who.lane : 1) ?? 1], tag: `gen ${p.gen}` })), { lanes: n },
      (r) => { r.forEach((q) => q.dist === Math.max(...r.map((z) => z.dist)) && crown(q)); say(`From ${metres(r[0].dist)} to ${metres(r[r.length - 1].dist)}`, `${line.length - 1} small changes. Nobody planned any of them.`); }, { auto: true });
  } },
  giant: { name: 'Make it giant', b: '#ff9cc6', run: () => {
    const g = champion().g, sizes = [3, 30, 300, 3000], z = [6.6, 4.9, 2.1, -3.4];
    trial('Same animal, four sizes', 'Who runs best for its size? Tap one.', sizes.map((m, i) => ({ g, color: LANES[[7, 1, 3, 0][i]], tag: m < 1000 ? `${m} kg` : '3 tonnes', env: { mass: m, lane: 0 }, z: z[i], place: true })), { lanes: 8 },
      (r) => { const f = (q) => q.dist / q.body.size.length; const w = [...r].sort((a, b) => f(b) - f(a))[0]; r.forEach((q) => { q.label.children[2].textContent = `${f(q).toFixed(1)} body lengths`; }); crown(w);
        say(f(r[3]) < f(r[1]) * 0.6 ? 'Giants are weak' : 'Size changes everything', `${verdict(w)}Ten times longer is 1,000 times heavier, but only 100 times stronger.`); }, { guess: true, far: 1.3 });
  } },
  planets: { name: 'Send it to space', b: '#141629', run: () => {
    const g = champion().g, ws = ['moon', 'mars', 'earth', 'jupiter'], c = ['#c9ccd8', '#e8784a', '#7fb0ff', '#e9c39b'];
    trial('Same animal, four worlds', 'Where does it go farthest? Tap one.', ws.map((w, i) => ({ g, home: w, color: c[i], tag: WORLDS[w].name, env: { gravity: WORLDS[w].gravity } })), { lanes: 4 },
      (r) => { const w = [...r].sort((a, b) => b.dist - a.dist)[0], home = r.find((q) => q.home === world); crown(w);
        say(w === home ? `It was built for ${WORLDS[world].name}` : `Farthest on ${WORLDS[w.home].name}`, w === home ? `${verdict(w)}Fit means fit for one place, not better.` : `${verdict(w)}Now let a family grow up there and see what changes.`);
        const other = w === home ? 'moon' : w.home; if (other !== world) choices([[`Evolve on ${other === 'moon' ? 'the ' : ''}${WORLDS[other].name}`, () => settle(other), true]]); }, { guess: true });
  } },
  kids: { name: 'Have 100 children', b: '#bddc4b', run: () => {
    const n = phone() ? 40 : 100, mum = champion(), g = decode(mum.g), r = rng(seed, 5, Date.now() & 65535), kids = [];
    while (kids.length < n) { const k = mutate(g, r); if (engine.grow(k)) kids.push(encode(k)); }
    const cols = phone() ? 5 : 10, rows = n / cols, gap = 1.5, w0 = LANES[mum.lane ?? 1];
    const picks = [5, 25, 60].map((p) => [`About ${Math.round((p * n) / 100)}`, () => { bet = p; choices(); $('#sub').textContent = 'Watch.'; stage.gun(); noise.gun(); }]);
    let bet = 0;
    trial('How many beat their parent?', `${n} children, each a copy with a few typing errors.`, kids.map((k, i) => ({ g: k, color: w0, x0: -Math.floor(i / rows) * 1.35, z: ((i % rows) - (rows - 1) / 2) * gap })), { lanes: 8, crowd: true, record: -9 },
      (rs) => {
        const par = engine.race(mum.g, worldEnv(world)).score, up = rs.filter((q) => q.dist > par + 0.005).length, pc = (100 * up) / n;
        rs.forEach((q) => { if (q.dist > par + 0.005) { q.hop = true; q.tag = '✓'; stage.label(q); crown(q); } });
        const right = bet && Math.abs(pc - bet) === Math.min(...[5, 25, 60].map((v) => Math.abs(pc - v)));
        say(`${up} of ${n} beat their parent`, `${right ? 'You called it. ' : ''}Most mistakes hurt. Evolution keeps the few that help.`);
      });
    choices(picks); $('#go').hidden = true;
  } },
  copies: { name: 'Copy of a copy', b: '#b79bff', run: () => {
    const r = rng(seed, 9, Date.now() & 65535); let g = decode(champion().g); const at = [0, 5, 10, 20, 30, 40, 60, 80], list = []; let last = g;
    for (let i = 0; i <= 80; i++) { if (at.includes(i)) list.push(encode(last)); g = mutate(last, r); if (engine.grow(g)) last = g; }
    trial('A copy of a copy of a copy', 'Everyone has one child. Nobody is chosen.', list.map((k, i) => ({ g: k, color: LANES[champion().lane ?? 1], tag: i ? `copy ${at[i]}` : 'original' })), { lanes: 8 },
      (rs) => { const worn = rs[7].dist < rs[0].dist * 0.6; crown([...rs].sort((a, b) => b.dist - a.dist)[0]); say(worn ? 'Without choosing, it falls apart' : 'Lucky so far', worn ? 'Mistakes pile up. Choosing is what builds.' : 'Mistakes piled up without doing much harm. Try it again.'); choices([['Again', () => TRIES.copies.run(), true]]); }, { auto: true });
  } },
  build: { name: 'Build your own', b: '#74e0c8', run: openBuilder },
};

function settle(w) {
  world = w; stage.world(w); worlds(); body.remove('trial'); evo = null; running = false; mode = 'first'; say(WORLDS[w].name, 'New strangers arrive.'); choices();
  stage.clear(); found({}).then(() => arena());
}

/* ---------------------------------------------------------------- one animal, close up */

let seen = null, gaitBuf = [];
function inspect(r) {
  if (seen === r) return closeCard();
  seen = r; stage.solo = r; stage.slide = 0; $('#card').hidden = false; gaitBuf = [];
  const who = r.who; $('#card h2').textContent = r.dist > 0.05 ? metres(r.dist) : '';
  $('#card .latin').textContent = latin(r.body, 0);
  $('#card [data-do=line]').hidden = !(who && ancestry(who).length > 3); clear($('#card'));
}
/* on a phone the card covers the lower part, so lift the animal clear of it */
stage.lift = 0;
function clear(el) { stage.lift = phone() ? (el.offsetHeight + 10) / 2 / $('#view').clientHeight : 0; }
function closeCard() { seen = null; stage.solo = null; $('#card').hidden = true; }
function closeAll() { closeCard(); $('#builder').hidden = true; body.remove('trying'); }

/* which foot is down, drawn the way animal walks have been drawn since the 1890s */
function gait() {
  if (!seen || $('#card').hidden) return;
  const r = seen, c = $('#gait'), g = c.getContext('2d'), x = engine.x;
  if (!stage.runners.includes(r)) return closeCard();
  if (stage.state === 'race' && x.status(r.w) === 1) {
    const f = r.body.parts.map((p, i) => x.load(r.w, i) > 6);
    gaitBuf.push(f); if (gaitBuf.length > 190) gaitBuf.shift();
    $('#card h2').textContent = metres(r.dist);
  }
  const used = r.body.parts.map((_, i) => i).filter((i) => gaitBuf.some((f) => f[i])).slice(0, 8);
  $('#card .latin').textContent = latin(r.body, used.length);
  g.clearRect(0, 0, 560, 150); g.fillStyle = '#17204f';
  const h = 150 / Math.max(4, used.length);
  used.forEach((i, k) => { let s = -1; for (let t = 0; t <= gaitBuf.length; t++) { const on = t < gaitBuf.length && gaitBuf[t][i]; if (on && s < 0) s = t; if (!on && s >= 0) { g.beginPath(); g.roundRect(s * 2.95, k * h + h * 0.2, Math.max(4, (t - s) * 2.95), h * 0.6, 4); g.fill(); s = -1; } } });
}

/* ---------------------------------------------------------------- build your own */

let knobs = { legs: 2, leg: 0.5, thick: 0.45, knees: 1, trunk: 0.4, neck: 1, tail: 0 };
function openBuilder() {
  mode = 'build'; running = false; closeAll(); body.add('trial'); body.remove('trying'); choices(); $('#go').textContent = phone() ? 'Back' : 'Back to the arena'; $('#go').hidden = false; $('#builder').hidden = false;
  say('Build an animal', phone() ? '' : 'Your body. Evolution only gets to teach it.');
  $('#knobs').replaceChildren(...KNOBS.map((k) => {
    const l = document.createElement('label'); l.innerHTML = `${knobIcon(k.id)}<input type="range" min="${k.min}" max="${k.max}" step="${k.step}" value="${knobs[k.id]}" aria-label="${k.name}">`; l.title = k.name;
    l.lastChild.oninput = (e) => { knobs[k.id] = +e.target.value; model(); }; return l;
  }));
  clear($('#builder')); model();
}
function model() {
  const g = fromKnobs(knobs), b = engine.grow(g); if (!b) return;
  stage.asleep = false; stage.line([{ g: encode(g), color: LANES[1], tag: '' }], { lanes: 1 }); stage.runners[0].label.hidden = true;
  stage.solo = stage.runners[0]; wait = Infinity; stage.slide = phone() ? 0 : -0.12; stage.draw(1, false);
}
async function teach() {
  const g = fromKnobs(knobs); $('#builder').hidden = true; stage.slide = 0; stage.solo = null; $('#go').hidden = true;
  const rival = best[world]?.score || 0;
  say('Same body, eight sets of nerves', 'Only the nerves can change now.'); mode = 'first';
  body.remove('trial'); await found({ what: 'nerves', nursery: 0, tryouts: 24, make: (r) => newNerves(g, r) });
  if (rival) news.push(`Evolution’s own best is ${metres(rival)}. Beat it.`);
  arena();
}

/* ---------------------------------------------------------------- buttons */

const PIC = {
  line: '<path d="M4 50h48" stroke="#17204f" stroke-width="3"/><g fill="#17204f"><circle cx="11" cy="45" r="4"/><rect x="19" y="36" width="9" height="13" rx="4"/><rect x="32" y="28" width="17" height="10" rx="5"/><path d="M33 34h4v16h-4zM44 34h4v16h-4z"/></g>',
  giant: '<g fill="#17204f"><rect x="18" y="10" width="34" height="25" rx="12"/><path d="M21 28h9v24h-9zM41 28h9v24h-9z"/><rect x="4" y="43" width="9" height="5" rx="2.5"/><path d="M4 46h2v6H4zM11 46h2v6h-2z"/></g><circle cx="46" cy="19" r="3" fill="#fff"/>',
  planets: '<circle cx="28" cy="31" r="15" fill="#e8784a"/><path d="M8 40Q28 52 50 22" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="12" cy="13" r="1.6" fill="#fff"/><circle cx="46" cy="50" r="1.6" fill="#fff"/><circle cx="44" cy="9" r="2" fill="#fff"/>',
  kids: '<g fill="#17204f">' + [...Array(12)].map((_, i) => `<g transform="translate(${5 + (i % 4) * 12} ${12 + Math.floor(i / 4) * 14})"><rect width="10" height="5" rx="2.5"/><path d="M1 3h2v6H1zM7 3h2v6H7z"/></g>`).join('') + '</g>',
  copies: '<g fill="none" stroke="#17204f" stroke-width="3"><rect x="8" y="10" width="22" height="22" rx="3"/><rect x="17" y="19" width="22" height="22" rx="3" fill="#b79bff" stroke-dasharray="9 2"/><rect x="26" y="28" width="22" height="22" rx="3" fill="#b79bff" stroke-dasharray="3 4"/></g>',
  build: '<g fill="#17204f"><rect x="8" y="20" width="28" height="13" rx="6.5"/><path d="M11 30h5v18h-5zM28 30h5v18h-5z"/></g><path d="M43 14v16M35 22h16" stroke="#fff" stroke-width="5" stroke-linecap="round"/>',
};
for (const [id, t] of Object.entries(TRIES)) {
  const b = document.createElement('button'); b.style.setProperty('--b', t.b); b.innerHTML = `<svg viewBox="0 0 56 58" aria-hidden="true">${PIC[id]}</svg><span>${t.name}</span>`; b.dataset.try = id;
  b.onclick = () => { noise.wake(); tried.add(id); t.run(); }; $('#tries').append(b);
}
const DISC = { moon: '<circle cx="20" cy="20" r="17" fill="#c9ccd8"/><circle cx="14" cy="15" r="4" fill="#9b9fae"/><circle cx="26" cy="25" r="5" fill="#9b9fae"/>', mars: '<circle cx="20" cy="20" r="17" fill="#d0613a"/><path d="M6 26q14-8 29 2" stroke="#8f3b20" stroke-width="4" fill="none"/>', earth: '<circle cx="20" cy="20" r="17" fill="#2f63d8"/><path d="M8 13q8-6 13 0t-4 9-6 7q-7-5-3-16zM26 20q6-2 9 3-2 7-8 9-4-6-1-12z" fill="#bddc4b"/>', jupiter: '<circle cx="20" cy="20" r="17" fill="#e9c39b"/><path d="M5 14h30M4 24h32" stroke="#b9774d" stroke-width="4"/><ellipse cx="26" cy="29" rx="5" ry="3" fill="#a9502f"/>' };
function worlds() {
  $('#worlds').replaceChildren(...Object.keys(DISC).map((w) => {
    const b = document.createElement('button'); b.innerHTML = `<svg viewBox="0 0 40 40" aria-hidden="true">${DISC[w]}</svg>${WORLDS[w].name}`; b.setAttribute('aria-pressed', w === world); b.title = `Evolve on ${WORLDS[w].name}`; b.ariaLabel = WORLDS[w].name; b.onclick = () => w !== world && settle(w); return b;
  }));
}
worlds();

function setPaused(v) { paused = v; $('#pause').innerHTML = v ? ICON.play : ICON.pause; $('#pause').setAttribute('aria-label', v ? 'Play' : 'Pause'); if (!v) evolve(); }
setPaused(false);
$('#hush').innerHTML = ICON.loud;
$('#pause').onclick = () => setPaused(!paused);
$('#fast').onclick = () => { stage.speed = { 1: 2, 2: 4, 4: 1 }[stage.speed]; $('#fast').textContent = `${stage.speed}x`; };
$('#hush').onclick = () => { noise.wake(); noise.sound.on = !noise.sound.on; $('#hush').innerHTML = noise.sound.on ? ICON.loud : ICON.mute; };
$('#open').onclick = () => { $('#card').hidden = true; stage.solo = null; body.toggle('trying'); };
const tried = new Set(); let told = false; // after three experiments, sum it up once
function goButton() {
  noise.wake();
  if (mode === 'asleep') return wakeUp();
  if (mode === 'trial' && stage.state === 'line') { wait = 0; stage.gun(); noise.gun(); $('#go').hidden = true; return; }
  if (tried.size >= 3 && !told && mode === 'trial') { told = true; $('#know').hidden = false; $('#know .main').focus(); return; }
  if (evo) { $('#go').hidden = false; arena(); } else if (mode === 'trial' || mode === 'build') { body.remove('trial'); settle(world); }
}
$('#go').onclick = goButton;
document.addEventListener('click', (e) => {
  const d = e.target.closest('[data-do]')?.dataset.do;
  if (e.target.closest('[data-close]')) { if (mode === 'build') goButton(); else closeCard(); }
  if (d === 'known') { $('#know').hidden = true; goButton(); }
  if (d === 'teach') { noise.wake(); teach(); }
  if (d === 'line' && seen) TRIES.line.run(seen.who);
  if (d === 'share' && seen) {
    const url = `${location.origin}${location.pathname}#${world}.${seen.g}`, b = e.target;
    (navigator.share && phone() ? navigator.share({ title: 'My animal', url }) : navigator.clipboard.writeText(url)).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy link'; }, 1600); }).catch(() => {});
  }
});
addEventListener('keydown', (e) => {
  if (e.target.matches('input,#chart') || e.metaKey || e.ctrlKey) return;
  if (e.key === 'Escape') { if (mode === 'trial' || mode === 'build') { stage.state = 'done'; goButton(); } else closeAll(); }
  if (e.target.matches('button')) return;
  if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (mode === 'arena' || mode === 'replay') setPaused(!paused); else goButton(); }
});
stage.onpick = pick;
stage.ontap = () => { if (mode === 'asleep') wakeUp(); else { body.remove('trying'); } };
stage.onstep = (r, f) => noise.step(r, f, stage.lanes);
stage.onfinish = (rs) => {
  if (!body.contains('trial')) { const w = [...rs].sort((a, b) => b.dist - a.dist)[0]; if (w.dist > 0.3) crown(w); }
  if ((mode === 'arena' || mode === 'first') && evo?.families.length === 8) { next = lineup(); stage.prepare(next.entries); }
  wait = -1; const f = after; setTimeout(() => { if (after === f && f) f(); }, body.contains('trial') ? 500 : 1300);
};

/* ---------------------------------------------------------------- go */

if (shared.length === 2 && WORLDS[shared[0]] && decode(shared[1]) && engine.grow(shared[1])) {
  world = shared[0]; worlds(); stage.world(world); body.remove('asleep'); mode = 'trial'; body.add('trial');
  stage.line([{ g: shared[1], color: LANES[1], tag: 'Hello' }], { lanes: 1 }); stage.solo = stage.runners[0]; wait = Infinity; $('#go').textContent = 'Go';
  say('Someone sent you an animal', 'See how far it gets.');
  after = () => { const d = stage.runners[0].dist; stage.solo = null; say(metres(d), 'Can you evolve one that beats it?'); $('#go').textContent = 'Evolve my own'; $('#go').hidden = false; };
} else sleep();

let last = performance.now(), slow = 0, frames = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!document.hidden && !stage.frozen) {
    if (stage.state === 'line' && wait >= 0 && mode !== 'asleep' && !paused) { wait -= dt; if (wait < 0) { stage.gun(); noise.gun(); } }
    if (paused && mode !== 'trial') stage.draw(dt); else stage.update(dt);
    gait();
    /* a slow graphics chip gets fewer pixels rather than fewer frames */
    if (dt > 0.028) slow++; if (++frames === 90) { if (slow > 50 && stage.quality > 0.8) { stage.quality *= 0.75; stage.resize(); } frames = slow = 0; }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.arena = { stage, get evo() { return evo; }, TRIES, goButton };
document.documentElement.dataset.ready = '';
