/* Feet on a track, and a starter's clap. Everything is made on the spot from short noise. */
let ctx, out, noise, last = 0;
export const sound = { on: true };
export function wake() {
  if (ctx) { ctx.resume(); return; }
  const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
  ctx = new A(); out = ctx.createGain(); out.gain.value = 0.5;
  const c = ctx.createDynamicsCompressor(); out.connect(c); c.connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate * 0.3, ctx.sampleRate);
  const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
function hit(freq, len, vol, pan = 0, noisy = 0.5) {
  const t = ctx.currentTime, g = ctx.createGain(), p = ctx.createStereoPanner();
  p.pan.value = pan; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  const o = ctx.createOscillator(); o.frequency.setValueAtTime(freq * 1.8, t); o.frequency.exponentialRampToValueAtTime(freq, t + 0.03);
  const n = ctx.createBufferSource(); n.buffer = noise; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq * 6; const ng = ctx.createGain(); ng.gain.value = noisy;
  o.connect(g); n.connect(f); f.connect(ng); ng.connect(g); g.connect(p); p.connect(out);
  o.start(t); o.stop(t + len); n.start(t); n.stop(t + len);
}
export function step(runner, force, lanes) {
  if (!ctx || !sound.on || document.hidden) return;
  const t = ctx.currentTime; if (t - last < 0.018) return; last = t;
  const big = Math.cbrt((runner.env?.mass || 30) / 30);
  hit((150 + runner.i * 14) / big, 0.09 * Math.sqrt(big), Math.min(0.22, 0.03 + force / 3500), Math.max(-0.5, Math.min(0.5, runner.z / 14)));
}
export function gun() { if (ctx && sound.on) { hit(900, 0.16, 0.35, 0, 2.5); hit(420, 0.2, 0.2, 0, 1.5); } }
export function cheer(n = 0) { if (ctx && sound.on) [0, 4, 7, 12].forEach((k, i) => setTimeout(() => hit(392 * 2 ** ((k + n) / 12), 0.35, 0.09, 0, 0.02), i * 85)); }
