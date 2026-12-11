// The living picture: a slowly moving ecosystem that shows what the rig is doing.
//   Rings      - the Blooper's loop layers, turning with the loop
//   Fragments  - the MOOD: more with Mix, longer trails with Modify, grainier
//                as Clock falls; orbiting seeds when its micro-loop is on
//   Sky        - Tone Master Pro reverb/delay (Exp 3 / Exp 4) and the world palette
//   Core       - your playing (level and note onsets)

const TAU = Math.PI * 2;

function hexToRgb(hex) {
  const m = String(hex).replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [120, 140, 170];
}

const rgba = ([r, g, b], a) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export class Visualizer {
  constructor(canvas, { rig, metrics, getBlooper, getStatus }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.rig = rig;
    this.metrics = metrics;
    this.getBlooper = getBlooper;
    this.getStatus = getStatus;
    this.palette = ['#16324a', '#f0866a', '#7ad1c1', '#e9d8a6'];
    this.particles = [];
    this.sparks = [];
    this.t = 0;
    this.last = performance.now();
    this.lastOnsetDensity = 0;
    this.running = false;
    this._resize = () => this.resize();
    window.addEventListener('resize', this._resize);
    this.resize();
  }

  setPalette(p) {
    if (Array.isArray(p) && p.length >= 2) this.palette = [...p, ...this.palette].slice(0, 4);
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.canvas.getBoundingClientRect();
    this.w = Math.max(320, r.width);
    this.h = Math.max(200, r.height);
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  start() {
    if (this.running) return;
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      this.frame();
      this.raf = requestAnimationFrame(loop);
    };
    loop();
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  frame() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.t += dt;
    const { ctx, w, h, rig } = this;
    const v = (p) => Number(rig.get(p)) || 0;
    const pal = this.palette.map(hexToRgb);
    const sky = pal[0];
    const status = this.getStatus?.() ?? {};
    const vitality = status.vitality ?? 0.4;
    const exp3 = v('tmp.exp3');
    const clock = v('mood.clock');

    // Sky: a deep gradient that brightens with reverb and vitality.
    const g = ctx.createRadialGradient(w * 0.5, h * 0.55, 10, w * 0.5, h * 0.55, Math.max(w, h) * 0.8);
    g.addColorStop(0, rgba(mix(sky, [255, 255, 255], 0.08 + exp3 * 0.12), 1));
    g.addColorStop(1, rgba(mix(sky, [0, 0, 0], 0.75), 1));
    ctx.fillStyle = g;
    ctx.globalAlpha = 0.28 + (1 - v('mood.modifyWet')) * 0.25; // long trails when Modify is high
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;

    const cx = w * 0.5;
    const cy = h * 0.55;
    const R = Math.min(w, h) * 0.34;

    // Faint stars for the delay (Exp 4): echoes as scattered points.
    const echoes = Math.round(v('tmp.exp4') * 40);
    ctx.fillStyle = rgba(pal[3], 0.25);
    for (let i = 0; i < echoes; i++) {
      const a = i * 2.399 + this.t * 0.02;
      const rr = R * (1.1 + ((i * 37) % 50) / 60);
      ctx.fillRect(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.6, 1.5, 1.5);
    }

    // Blooper rings.
    const bl = this.getBlooper?.() ?? {};
    const layersCount = bl.layers ?? rig.blooper.layers ?? 0;
    const visible = layersCount ? Math.max(1, Math.ceil(v('blooper.layers') * layersCount)) : 0;
    const vol = v('blooper.volume');
    const stab = v('blooper.stability');
    const playing = (bl.state ?? rig.blooper.state) === 'playing' || (bl.state ?? rig.blooper.state) === 'overdubbing';
    const recording = (bl.state ?? rig.blooper.state) === 'recording' || (bl.state ?? rig.blooper.state) === 'overdubbing';
    const pos = bl.pos ?? (this.t * 0.1) % 1;
    const modOn = rig.get('blooper.modAOn') || rig.get('blooper.modBOn');
    for (let i = 0; i < Math.max(visible, recording ? 1 : 0); i++) {
      const rr = R * (0.35 + i * 0.09);
      const col = mix(pal[2], pal[1], i / 8);
      ctx.beginPath();
      const segs = 96;
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * TAU;
        const wob = stab * 6 * Math.sin(a * 5 + this.t * 1.7 + i) + (modOn ? 4 * Math.sin(a * 9 - this.t * 3) : 0);
        const x = cx + Math.cos(a) * (rr + wob);
        const y = cy + Math.sin(a) * (rr + wob) * 0.62;
        if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rgba(col, (playing ? 0.35 + vol * 0.5 : 0.18) * (1 - i * 0.06));
      ctx.lineWidth = 1 + vol * 2.5;
      ctx.stroke();
      if (playing) {
        const a = pos * TAU - Math.PI / 2 + i * 0.4;
        ctx.fillStyle = rgba(col, 0.9);
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.62, 2.5 + vol * 2, 0, TAU);
        ctx.fill();
      }
    }
    if (recording) {
      ctx.strokeStyle = 'rgba(255,90,90,0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.22 + Math.sin(this.t * 6) * 3, 0, TAU);
      ctx.stroke();
    }

    // MOOD fragments.
    const moodMix = v('mood.mix');
    const ch = rig.get('mood.channels');
    const wetOn = ch === 'both' || ch === 'wet';
    const loopOn = ch === 'both' || ch === 'loop';
    const time = v('mood.time');
    const spawn = wetOn ? moodMix * 3.5 : 0;
    for (let k = 0; k < spawn * dt * 30; k++) {
      const a = Math.random() * TAU;
      this.particles.push({
        x: cx + Math.cos(a) * R * 0.3, y: cy + Math.sin(a) * R * 0.18,
        vx: Math.cos(a) * (12 + time * 50), vy: Math.sin(a) * (8 + time * 30) - 4,
        life: 1, decay: 0.12 + (1 - v('mood.modifyWet')) * 0.5,
        size: 1 + Math.random() * 2.5,
        col: Math.random() < 0.7 ? pal[1] : pal[3],
      });
    }
    const grain = Math.max(1, Math.round((1 - clock) * 5));
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.995;
      p.vy *= 0.995;
      p.life -= p.decay * dt;
      ctx.fillStyle = rgba(p.col, Math.max(0, p.life) * 0.7);
      const s = p.size * grain;
      ctx.fillRect(Math.round(p.x / grain) * grain, Math.round(p.y / grain) * grain, s, s);
    }
    this.particles = this.particles.filter((p) => p.life > 0).slice(-900);

    // Micro-loop seeds orbiting.
    if (loopOn) {
      const n = 3 + Math.round(v('mood.length') * 5);
      const speed = (v('mood.modifyLoop') - 0.5) * 1.6;
      for (let i = 0; i < n; i++) {
        const a = this.t * speed + (i / n) * TAU;
        const rr = R * 0.24;
        ctx.fillStyle = rgba(pal[1], 0.85);
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.62, 2 + v('mood.length') * 2.5, 0, TAU);
        ctx.fill();
      }
    }

    // Player core.
    const lvl = this.metrics.level ?? 0;
    const core = 6 + lvl * 26 + vitality * 6;
    const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, core * 2.2);
    cg.addColorStop(0, rgba(pal[3], 0.85));
    cg.addColorStop(1, rgba(pal[3], 0));
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(cx, cy, core * 2.2, 0, TAU);
    ctx.fill();
    const dens = this.metrics.density ?? 0;
    if (this.metrics.playing && dens > this.lastOnsetDensity) {
      for (let i = 0; i < 6; i++) this.sparks.push({ a: Math.random() * TAU, r: core, life: 1 });
    }
    this.lastOnsetDensity = dens;
    for (const s of this.sparks) {
      s.r += 60 * dt;
      s.life -= dt * 1.5;
      ctx.fillStyle = rgba(pal[3], Math.max(0, s.life));
      ctx.fillRect(cx + Math.cos(s.a) * s.r, cy + Math.sin(s.a) * s.r * 0.62, 2, 2);
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
  }
}
