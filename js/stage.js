/* The stadium: track, light, camera, and the race itself. Physics runs here live, step for step
   the same as in the workers, so the distance you see is the distance that was judged. */
import { WebGLRenderer, Scene, PerspectiveCamera, Color, MeshStandardMaterial, MeshBasicMaterial, DirectionalLight, HemisphereLight,
  PlaneGeometry, Mesh, CanvasTexture, Fog, PCFShadowMap, SRGBColorSpace, Raycaster, Vector2, Vector3, Plane, NoToneMapping,
  SphereGeometry } from '../vendor/three.js';
import { hatch, measure, follow } from './skin.js';
import { EARTH } from './sim.js';

export const LANE = 2;
/* one stadium per world: track, lines, the ground beyond, sky, light */
export const WORLDS = {
  earth: { name: 'Earth', gravity: 9.81, track: 0x2f63d8, alt: 0x2a5acb, near: 0x1c3f9e, far: 0xf7a8b8, sky: 0xfde3d3, line: 0xffffff, sun: 0xfff3df, power: 2.5, fill: 1.55, ink: '#17204f' },
  moon: { name: 'Moon', gravity: 1.62, track: 0x9b9fae, alt: 0x9296a6, near: 0x6d7183, far: 0xb9bcc7, sky: 0x141629, line: 0xffffff, sun: 0xffffff, power: 3.1, fill: 0.8, ink: '#ffffff' },
  mars: { name: 'Mars', gravity: 3.71, track: 0xb5502f, alt: 0xab492a, near: 0x7f2f1b, far: 0xd98a55, sky: 0xf3cf9e, line: 0xfff1dc, sun: 0xffe2bd, power: 2.5, fill: 1.3, ink: '#4a1a10' },
  jupiter: { name: 'Jupiter', gravity: 24.79, track: 0x8a5a8f, alt: 0x825387, near: 0x5b3563, far: 0xe9c39b, sky: 0xf6dfc0, line: 0xfff6e8, sun: 0xffeccf, power: 2.4, fill: 1.4, ink: '#43224c' },
};
export const worldEnv = (w) => ({ ...EARTH, gravity: WORLDS[w].gravity });

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Stage {
  constructor(canvas, engine, labels) {
    this.engine = engine; this.labels = labels; this.canvas = canvas;
    const r = this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.outputColorSpace = SRGBColorSpace; r.toneMapping = NoToneMapping;
    r.shadowMap.enabled = true; r.shadowMap.type = PCFShadowMap;
    const s = this.scene = new Scene();
    s.fog = new Fog(0xffffff, 26, 95);
    this.camera = new PerspectiveCamera(32, 1, 0.1, 200);
    this.sun = new DirectionalLight(0xffffff, 2.5);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.012; this.sun.shadow.radius = 3.5;
    this.fill = new HemisphereLight(0xffffff, 0x8899ff, 1.5);
    s.add(this.sun, this.sun.target, this.fill);
    this.lanes = 8; this.runners = []; this.marks = [];
    this.uniforms = { uLanes: { value: 8 }, uTrack: { value: new Color() }, uAlt: { value: new Color() }, uNear: { value: new Color() },
      uFar: { value: new Color() }, uLine: { value: new Color() }, uRecord: { value: -99 }, uPlain: { value: 0 } };
    this.ground(); this.world('earth');
    this.eye = new Vector3(6, 5, 12); this.look = new Vector3(1.5, 0.3, 0);
    this.az = 0; this.el = 0; this.zoom = 1; this.speed = 1; this.state = 'idle'; this.clock = 0;
    this.listen();
    this.nest = new Map(); this.eggs = [];
    this.resize(); new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
  }

  ground() {
    const u = this.uniforms;
    const m = this.groundMaterial = new MeshStandardMaterial({ roughness: 0.94, metalness: 0 });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vW; uniform float uLanes,uRecord,uPlain; uniform vec3 uTrack,uAlt,uNear,uFar,uLine;
        float band(float d,float w){float a=fwidth(d);return 1.-smoothstep(w-a,w+a,abs(d));}
        float grit(vec2 p){return fract(sin(dot(floor(p),vec2(127.1,311.7)))*43758.5453);}`)
        .replace('#include <color_fragment>', `
        float half_=uLanes*${(LANE / 2).toFixed(2)}, z=vW.z, x=vW.x;
        vec3 g=z>half_?uNear:uFar;
        if(abs(z)<half_&&uPlain<.5){
          float l=floor((z+half_)/${LANE.toFixed(2)}); g=mod(l,2.)<.5?uTrack:uAlt;
          float e=fract((z+half_)/${LANE.toFixed(2)}); e=min(e,1.-e)*${LANE.toFixed(2)};
          float line=band(e,.028);
          line=max(line,band(x,.045));
          float five=abs(fract(x/5.+.5)-.5)*5.; line=max(line,band(five,.022)*step(1.,x)*.9);
          float one=abs(fract(x+.5)-.5); line=max(line,band(one,.012)*step(.5,x)*step(e,.16)*.8);
          float near=smoothstep(60.,20.,length(vViewPosition));
          g=mix(g,uLine,line*mix(.55,1.,near));
          float r=band(x-uRecord,.05)*step(.5,uRecord)*step(.5,fract(z*3.2)); g=mix(g,vec3(1.,.83,.12),r);
        } else if(uPlain<.5) g=mix(g,uLine,band(abs(z)-half_,.05));
        g*=1.+(grit(vW.xz*90.)-.5)*.10*smoothstep(16.,5.,length(vViewPosition));
        diffuseColor.rgb=g;`);
    };
    const p = this.floor = new Mesh(new PlaneGeometry(400, 400), m);
    p.rotation.x = -Math.PI / 2; p.receiveShadow = true;
    this.scene.add(p);
    this.numbers = [];
  }

  /* distances painted right across the track, tall and narrow so perspective makes them readable */
  paintNumbers(upTo = 60) {
    for (const n of this.numbers) { this.scene.remove(n); n.geometry.dispose(); n.material.map.dispose(); n.material.dispose(); }
    this.numbers = [];
    const deep = Math.min(this.lanes * LANE - 0.7, 15);
    for (let m = 5; m <= upTo; m += 5) {
      const c = document.createElement('canvas'), tall = this.portrait;
      c.width = tall ? 1024 : 300; c.height = tall ? 256 : 1024;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      g.font = '900 100px Anybody'; if ('fontStretch' in g) g.fontStretch = tall ? 'ultra-expanded' : 'ultra-condensed';
      const s = g.measureText(String(m)), hh = s.actualBoundingBoxAscent, ww = s.actualBoundingBoxRight + s.actualBoundingBoxLeft;
      g.setTransform(Math.min((c.width - 20) / ww, tall ? 9 : 2.4 * (c.height / 100)), 0, 0, (c.height - 16) / hh, c.width / 2, c.height - 8);
      g.fillText(m, (s.actualBoundingBoxLeft - s.actualBoundingBoxRight) / 2, 0);
      const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
      const q = new Mesh(new PlaneGeometry(tall ? deep : 3.9, tall ? 3.4 : deep), new MeshBasicMaterial({ map: t, transparent: true, opacity: 0.17, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      q.material.color.set(this.theme.line);
      q.rotation.x = -Math.PI / 2; if (tall) q.rotation.z = Math.PI / 2;
      q.position.set(m + (tall ? -2.2 : -2.5), 0.004, 0);
      this.scene.add(q); this.numbers.push(q);
    }
  }

  world(name) {
    const t = this.theme = WORLDS[name]; this.worldName = name;
    const u = this.uniforms;
    u.uTrack.value.set(t.track); u.uAlt.value.set(t.alt); u.uNear.value.set(t.near); u.uFar.value.set(t.far); u.uLine.value.set(t.line);
    this.scene.background = new Color(t.sky); this.scene.fog.color.set(t.sky);
    this.sun.color.set(t.sun); this.sun.intensity = t.power; this.fill.intensity = t.fill;
    this.fill.groundColor.set(t.track).lerp(new Color(0xffffff), 0.35);
    for (const n of this.numbers) n.material.color.set(t.line);
    document.documentElement.style.setProperty('--sky-ink', t.ink);
    document.documentElement.style.setProperty('--sky', '#' + new Color(t.sky).getHexString());
  }

  /*
   * line(entries) puts animals on the start line. Each entry: { g, color, env, tag }.
   * They stand there, looking about, until gun().
   */
  line(entries, { lanes = entries.length, crowd = false, record = -99, seconds = 10, spacing = LANE } = {}) {
    this.clear(); this.eggs = [];
    this.crowd = crowd; this.spacing = crowd ? spacing : LANE;
    if (this.lanes !== lanes || !this.numbers.length || this.paintedFor !== this.portrait) { this.lanes = lanes; this.uniforms.uLanes.value = lanes; this.paintNumbers(); this.paintedFor = this.portrait; }
    this.uniforms.uRecord.value = record; this.uniforms.uPlain.value = crowd ? 0 : 0;
    entries.forEach((e, i) => {
      const env = { ...worldEnv(this.worldName), seconds, ...e.env };
      const body = this.engine.grow(e.g, env);
      if (!body) return;
      const w = this.engine.place(i, body, env);
      const mesh = this.nest.get(e.g + e.color) || hatch(body, e.g, e.color, !crowd); this.nest.delete(e.g + e.color);
      this.engine.x.write_pose(w); measure(mesh, this.engine.pose);
      this.scene.add(mesh);
      const z = crowd || e.place ? e.z : ((lanes - 1) / 2 - i) * LANE;
      const run = { ...e, i, w, body, mesh, z, x0: e.x0 || 0, shift: 0, blink: 1, next: 0.5 + Math.random() * 3, dist: 0, feet: [], label: null };
      if (!crowd && this.labels) this.label(run);
      this.runners.push(run);
    });
    for (const m of this.nest.values()) { m.geometry.dispose(); m.skeleton.dispose(); }
    this.nest.clear();
    this.state = 'line'; this.stroll = 0; this.wait = 0; this.elapsed = 0; this.seconds = seconds;
    this.draw(0, true);
    return this.runners;
  }

  /* skins for the next race are made one per screen frame, so the change of line-up never stutters */
  prepare(entries) { this.eggs = entries.filter((e) => !this.nest.has(e.g + e.color)); }
  brood() {
    const e = this.eggs.shift(); if (!e) return;
    const body = this.engine.grow(e.g, { ...worldEnv(this.worldName), ...e.env }); if (body) this.nest.set(e.g + e.color, hatch(body, e.g, e.color));
  }

  gun() { if (this.state === 'line') this.state = 'race'; }

  clear() {
    for (const r of this.runners) { this.scene.remove(r.mesh); r.mesh.geometry.dispose(); r.mesh.skeleton.dispose(); r.label?.remove(); }
    this.runners = []; this.state = 'idle';
  }

  get left() { return this.runners.filter((r) => this.engine.x.status(r.w) < 2).length; }

  /* one physics frame for everybody */
  tick() {
    const x = this.engine.x;
    this.elapsed += 1 / 60;
    for (const r of this.runners) {
      const st = x.status(r.w);
      if (st === 5) continue;
      const before = r.feet;
      x.step_frame(r.w);
      if (this.held && this.held.r === r) x.tug(r.w, this.held.part, this.held.to.x - r.x0 + r.shift0, this.held.to.y, this.held.to.z - r.z, 2.2);
      const now = x.status(r.w);
      if (now >= 1 && r.shift0 === undefined) r.shift0 = x.start_x(r.w);
      if (st < 2) r.dist = Math.max(0, x.score(r.w));
      if (now >= 2 && st < 2) { r.done = true; r.status = now; this.onstop?.(r); }
      /* footfalls, for the ears */
      if (this.onstep && now === 1) {
        const f = r.body.parts.map((p, i) => x.load(r.w, i) > 6);
        for (let i = 0; i < f.length; i++) if (f[i] && !before[i]) this.onstep(r, x.load(r.w, i));
        r.feet = f;
      }
    }
    if (this.elapsed >= 1.2 && this.left === 0 && this.state === 'race') { this.state = 'done'; this.onfinish?.(this.runners); }
  }

  /* called every screen frame */
  update(dt) {
    if (this.state === 'race' || (this.state === 'done' && !this.crowd)) {
      this.clock = Math.min(this.clock + dt * this.speed, 6 / 60);
      while (this.clock >= 1 / 60) { this.clock -= 1 / 60; this.tick(); }
    }
    if (this.eggs.length) this.brood();
    this.draw(dt);
  }

  draw(dt, snap = false) {
    const x = this.engine.x;
    let lead = 0, mean = 0;
    for (const r of this.runners) {
      x.write_pose(r.w);
      const want = r.shift0 ?? 0; r.shift += (want - r.shift) * Math.min(1, dt * 6);
      r.next -= dt; if (r.next < 0) { r.next = 1.5 + Math.random() * 4; r.wink = 0.16; }
      r.wink = Math.max(0, (r.wink || 0) - dt);
      const asleep = this.asleep && this.state === 'line';
      r.blink += ((asleep ? 0.08 : r.wink > 0 ? 0.08 : 1) - r.blink) * Math.min(1, dt * 26 + (snap ? 1 : 0));
      follow(r.mesh, this.engine.pose, r.x0 - r.shift, r.z, r.blink);
      if (r.hop) { r.t = (r.t || Math.random()) + dt; r.up = Math.abs(Math.sin(r.t * 6)) * 0.45; r.mesh.position.y = r.up; }
      r.x = x.com(r.w, 0) - r.shift + r.x0; r.y = x.com(r.w, 1); r.dz = x.com(r.w, 2);
      lead = Math.max(lead, r.x); mean += r.x / this.runners.length;
    }
    this.lead = lead; this.mean = mean;
    this.aim(dt, snap);
    this.renderer.render(this.scene, this.camera);
    this.tags();
  }

  aim(dt, snap) {
    const p = this.portrait, half = (this.lanes * LANE) / 2, cam = this.camera;
    const spread = Math.max(0, this.lead - Math.max(0, this.mean));
    let tx, dist, az, el, ty = 0.35, tz = 0;
    if (this.solo) { tx = this.solo.x; tz = this.solo.z; dist = 4.6 * (p ? 1.35 : 1); az = p ? 0.9 : 0.5; el = 0.24; ty = 0.45; }
    else if (p) {
      /* phone: stand past the leader and watch them come */
      const wide = this.crowd ? 6.6 : Math.min(this.lanes * LANE, 7.4), room = Math.max(0, half - wide / 2);
      dist = wide / (2 * Math.tan((cam.fov * Math.PI) / 360) * cam.aspect); az = 1.32; el = 0.42; tx = this.lead * 0.75 + this.mean * 0.25 + 0.2; ty = 0;
      /* eight lanes do not fit, so stroll along the line-up, then stay with whoever leads */
      if (this.state === 'line') tz = room * Math.cos((this.stroll += dt) * (this.asleep ? 0.5 : 2.2));
      else { const r = this.runners.reduce((a, q) => (q.dist > (a?.dist ?? -1) ? q : a), null); if (this.elapsed > 1.5 && r) tz = Math.max(-room, Math.min(room, r.z)); }
      if (this.crowd) { tz = 0; el = 0.5; az = 1.5; tx = this.lead * 0.5 - 1; }
    } else {
      dist = 9 + half * 0.62 + Math.min(9, spread * 0.55); az = 0.6; el = 0.33;
      tx = Math.max(0.9, this.lead * 0.62 + this.mean * 0.38 - 0.1); tz = half * 0.1; ty = 0.1;
      if (this.crowd) { dist = 15; el = 0.36; az = 0.7; tz = 0; tx = Math.max(-2, this.lead * 0.5 - 2.5); }
    }
    if (this.close) dist *= this.close;
    az += this.az; el = Math.max(0.08, Math.min(1.45, el + this.el)); dist *= this.zoom;
    const k = snap || calm ? 1 : 1 - Math.exp(-dt * 2.6);
    this.look.x += (tx - this.look.x) * k; this.look.y += (ty - this.look.y) * k; this.look.z += (tz - this.look.z) * k;
    this.d = this.d === undefined || snap ? dist : this.d + (dist - this.d) * k;
    this.a = this.a === undefined || snap ? az : this.a + (az - this.a) * k * (this.dragging ? 4 : 1);
    this.e = this.e === undefined || snap ? el : this.e + (el - this.e) * k * (this.dragging ? 4 : 1);
    cam.position.set(this.look.x + this.d * Math.cos(this.e) * Math.sin(this.a), this.look.y + this.d * Math.sin(this.e), this.look.z + this.d * Math.cos(this.e) * Math.cos(this.a));
    cam.lookAt(this.look);
    /* leave the lower part of the screen to the controls */
    const { w, h } = this, shift = this.rise = (this.rise || 0) + ((this.solo ? this.lift || 0 : 0) - (this.rise || 0)) * k;
    cam.setViewOffset(w, h, (this.slide || 0) * w, shift * h, w, h);
    const sx = this.look.x + (p ? -4 : 0);
    this.sun.position.set(sx - 7, 15, 7); this.sun.target.position.set(sx, 0, 0);
    const c = this.sun.shadow.camera, q = this.crowd ? 15 : Math.max(9, half + 3);
    if (c.right !== q) { c.left = -q; c.right = q; c.top = q; c.bottom = -q; c.near = 1; c.far = 45; c.updateProjectionMatrix(); }
  }

  tags() {
    const v = this.v ||= new Vector3(), placed = [];
    for (const r of this.runners) {
      if (!r.label) continue;
      const run = this.state === 'race' || this.state === 'done', t = run ? r.dist.toFixed(1) : '';
      if (r.shown !== t) { r.shown = t; r.label.children[1].textContent = t; r.wide = 0; }
      v.set(r.x, r.y + r.body.size.height * 0.5 + 0.42 + (r.up || 0), r.z + r.dz).project(this.camera);
      r.on = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05 && !this.asleep;
      r.sx = ((v.x + 1) / 2) * this.w; r.sy = ((1 - v.y) / 2) * this.h; r.wide ||= r.label.offsetWidth;
      if (r.on) placed.push(r);
    }
    /* nearest first; anything that would cover another tag steps up out of its way */
    placed.sort((a, b) => b.sy - a.sy);
    placed.forEach((r, i) => {
      let y = r.sy;
      for (let k = 0; k < i; k++) { const o = placed[k]; if (Math.abs(o.sx - r.sx) < (o.wide + r.wide) / 2 + 3 && Math.abs(o.ty - y) < 29) y = o.ty - 29; }
      r.ty = y; const off = y - r.sy; r.off = r.off === undefined ? off : r.off + (off - r.off) * 0.18;
    });
    for (const r of this.runners) if (r.label) r.label.style.transform = r.on ? `translate(${r.sx}px,${r.sy + r.off}px) translate(-50%,-100%)` : 'translate(-999px,0)';
  }
  label(run) {
    const d = run.label = document.createElement('button');
    d.className = 'tag'; d.type = 'button'; d.style.setProperty('--c', run.color); d.innerHTML = `<i></i><b></b><span></span>`;
    d.children[0].textContent = run.tag ?? run.i + 1; d.onclick = () => this.onpick?.(run);
    this.labels.append(d);
  }

  /* drag to look around, pinch or wheel to zoom, grab an animal to pull it about */
  listen() {
    const c = this.canvas, ray = new Raycaster(), at = new Vector2(), touches = new Map(), floor = new Plane(), hit = new Vector3();
    const point = (e) => { const b = c.getBoundingClientRect(); at.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2); ray.setFromCamera(at, this.camera); };
    const grab = (e) => {
      point(e); let best = null;
      const fat = e.pointerType === 'mouse' ? 0.05 : 0.18;
      for (const r of this.runners) {
        this.engine.x.write_pose(r.w);
        r.body.parts.forEach((p, i) => {
          v.set(this.engine.pose[i * 7] - r.shift + r.x0, this.engine.pose[i * 7 + 1], this.engine.pose[i * 7 + 2] + r.z);
          const d = ray.ray.distanceToPoint(v);
          if (d < Math.max(p.ra, p.L * 0.35) + fat && (!best || d < best.d)) best = { d, r, part: i, at: v.clone() };
        });
      }
      return best;
    };
    const v = new Vector3(); let moved = 0, last = null;
    c.addEventListener('pointerdown', (e) => {
      touches.set(e.pointerId, [e.clientX, e.clientY]); c.setPointerCapture(e.pointerId); moved = 0; last = [e.clientX, e.clientY];
      const g = touches.size === 1 && grab(e);
      this.target = g || null;
      if (g && (this.state === 'race' || this.state === 'done') && !this.crowd) {
        floor.setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new Vector3()), g.at);
        this.held = { r: g.r, part: g.part, to: g.at };
      } else this.held = null;
      this.dragging = !this.held;
    });
    c.addEventListener('pointermove', (e) => {
      if (!touches.has(e.pointerId)) { if (e.pointerType === 'mouse') c.style.cursor = grab(e) ? 'grab' : ''; return; }
      const p = touches.get(e.pointerId);
      if (touches.size === 2) {
        const o = [...touches].find(([k]) => k !== e.pointerId)[1];
        const a = Math.hypot(p[0] - o[0], p[1] - o[1]), b = Math.hypot(e.clientX - o[0], e.clientY - o[1]);
        this.zoom = Math.max(0.35, Math.min(2.2, this.zoom * (a / b)));
      } else if (this.held) { point(e); if (ray.ray.intersectPlane(floor, hit)) this.held.to = hit.clone().setY(Math.max(0.1, hit.y)); }
      else { this.az -= (e.clientX - p[0]) * 0.005; this.el += (e.clientY - p[1]) * 0.004; this.el = Math.max(-0.5, Math.min(1, this.el)); }
      moved += Math.hypot(e.clientX - p[0], e.clientY - p[1]);
      touches.set(e.pointerId, [e.clientX, e.clientY]);
    });
    const up = (e) => {
      touches.delete(e.pointerId); this.held = null; this.dragging = false;
      if (moved < 7 && this.target) this.onpick?.(this.target.r); else if (moved < 7) this.ontap?.();
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => { if (e.ctrlKey || Math.abs(e.deltaY) > 0) { e.preventDefault(); this.zoom = Math.max(0.35, Math.min(2.2, this.zoom * Math.exp(e.deltaY * 0.0012))); } }, { passive: false });
    c.addEventListener('dblclick', () => { this.az = this.el = 0; this.zoom = 1; });
  }

  resize() {
    const b = this.canvas.parentElement.getBoundingClientRect();
    this.w = b.width; this.h = b.height; this.portrait = b.height > b.width * 1.05;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, this.quality || 2));
    this.renderer.setSize(b.width, b.height, false);
    this.camera.aspect = b.width / b.height; this.camera.fov = this.portrait ? 40 : 32; this.camera.updateProjectionMatrix();
    if (this.numbers.length && this.paintedFor !== this.portrait) { this.paintNumbers(); this.paintedFor = this.portrait; }
  }
}
