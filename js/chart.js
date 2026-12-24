/* How far each family's best got, generation by generation. Point at it, or tap, to race that moment again. */
export class Chart {
  constructor(canvas, onpick) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.at = null; this.onpick = onpick;
    const where = (e) => { const b = canvas.getBoundingClientRect(); return Math.max(0, Math.min(this.gen, Math.round(((e.clientX - b.left - this.L) / (b.width - this.L - this.R)) * this.gen))); };
    canvas.addEventListener('pointermove', (e) => { this.at = where(e); this.draw(); });
    canvas.addEventListener('pointerdown', (e) => { this.at = where(e); this.draw(); });
    canvas.addEventListener('pointerleave', () => { this.at = null; this.draw(); });
    canvas.addEventListener('click', (e) => { if (this.gen > 0) this.onpick(where(e)); });
    canvas.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { this.at = Math.max(0, Math.min(this.gen, (this.at ?? this.gen) + (e.key === 'ArrowLeft' ? -1 : 1))); this.draw(); e.preventDefault(); }
      if ((e.key === 'Enter' || e.key === ' ') && this.gen) { this.onpick(this.at ?? this.gen); e.preventDefault(); }
    });
    new ResizeObserver(() => this.draw()).observe(canvas);
  }
  set(evo, colors, goal) { this.evo = evo; this.colors = colors; this.goal = goal; this.draw(); }
  get gen() { return this.evo ? this.evo.gen : 0; }
  draw() {
    const { c, g } = this, w = c.clientWidth, h = c.clientHeight, k = Math.min(2, devicePixelRatio || 1);
    if (!w) return;
    if (c.width !== Math.round(w * k)) c.width = Math.round(w * k);
    if (c.height !== Math.round(h * k)) c.height = Math.round(h * k);
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h);
    const L = this.L = 34, R = this.R = 26, T = 12, B = 20;
    const top = Math.max(4, this.goal || 0, this.evo?.record?.score || 0) * 1.08, G = Math.max(this.gen, 10);
    const X = (n) => L + (n / G) * (w - L - R), Y = (m) => h - B - (m / top) * (h - T - B);
    g.font = '600 11px Anybody'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(255,255,255,.72)'; g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 1;
    const st = [1, 2, 5, 10, 20, 50].find((v) => Y(0) - Y(v) > 13) || 50;
    g.textAlign = 'right';
    for (let m = 0; m <= top; m += st) { g.beginPath(); g.moveTo(L, Y(m)); g.lineTo(w - R, Y(m)); g.stroke(); g.fillText(m + ' m', L - 5, Y(m)); }
    if (!this.evo) return;
    g.textAlign = 'center';
    const xs = G > 400 ? 100 : G > 150 ? 50 : G > 60 ? 20 : G > 20 ? 10 : 5;
    for (let n = 0; n <= G; n += xs) g.fillText(n, X(n), h - 8);
    const line = (f, dead) => {
      g.strokeStyle = this.colors[f.lane]; g.globalAlpha = dead ? 0.4 : 1; g.lineWidth = 2; g.lineJoin = 'round'; g.beginPath();
      f.history.forEach((p, i) => { const x = X(p.gen), y = Y(p.who.score); if (!i) g.moveTo(x, y); else { g.lineTo(x, Y(f.history[i - 1].who.score)); g.lineTo(x, y); } });
      const e = f.history.at(-1), x = X(dead ? f.died : this.gen), y = Y(e.who.score); g.lineTo(x, y); g.stroke();
      if (dead) { g.beginPath(); g.moveTo(x - 3, y - 3); g.lineTo(x + 3, y + 3); g.moveTo(x + 3, y - 3); g.lineTo(x - 3, y + 3); g.stroke(); }
      else { g.fillStyle = g.strokeStyle; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }
      g.globalAlpha = 1;
    };
    this.evo.dead.slice(-24).forEach((f) => line(f, true)); this.evo.families.forEach((f) => line(f));
    if (this.at !== null && this.gen) {
      const x = X(this.at); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, T - 6); g.lineTo(x, h - B); g.stroke();
      const t = `Race generation ${this.at}`; g.font = '700 12px Anybody'; const tw = g.measureText(t).width + 16, tx = Math.max(L, Math.min(w - R - tw, x - tw / 2));
      g.fillStyle = '#fff'; g.beginPath(); g.roundRect(tx, 2, tw, 22, 4); g.fill(); g.fillStyle = '#17204f'; g.textAlign = 'left'; g.fillText(t, tx + 8, 14);
    }
  }
}
/* who led each family at a given generation */
export function lineupAt(evo, gen) {
  const all = [...evo.dead, ...evo.families].filter((f) => f.born <= gen && !(f.died <= gen));
  return all.sort((a, b) => a.lane - b.lane).map((f) => ({ lane: f.lane, who: f.history.filter((p) => p.gen <= gen).at(-1).who }));
}
