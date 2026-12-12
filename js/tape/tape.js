// The living tape: Sonora's own looper, built from your playing.
//
// It listens all the time (a few minutes of memory, no record button), finds
// phrases, cuts the most loopable part of each and plants it in a garden. The
// ecology (ecology.js) decides which fragments play, how loud, and when they
// have transformed offspring. A harmonic bed follows the current season. You
// can also keep "that last thing I played" after the fact, or record exact
// bars from a world.
//
// Input: the Tone Master Pro's USB audio (or the simulator). Output: the Mac's
// audio output. Run Hardware Lab → "no feedback loop" once so playback isn't
// re-recorded.

import { Emitter } from '../core/bus.js';
import { Ecology } from './ecology.js';
import { features, phrases, findLoop, cutLoop, chromaOf, normalize, reverse, resample, stretch, seamless, rmsOf, NOTE_NAMES } from './analysis.js';
import { clamp, rng, hashSeed } from '../core/util.js';

const ANALYSIS_SR = 24000;

function downsample(samples, sr) {
  const f = Math.max(1, Math.round(sr / ANALYSIS_SR));
  if (f === 1) return { data: samples, sr };
  const out = new Float32Array(Math.floor(samples.length / f));
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    for (let k = 0; k < f; k++) s += samples[i * f + k];
    out[i] = s / f;
  }
  return { data: out, sr: sr / f };
}

function peaks(samples, n = 64) {
  const out = new Array(n).fill(0);
  const step = Math.max(1, Math.floor(samples.length / n));
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let k = i * step; k < Math.min(samples.length, (i + 1) * step); k += 4) m = Math.max(m, Math.abs(samples[k]));
    out[i] = m;
  }
  return out;
}

export class LivingTape extends Emitter {
  constructor({ rig, transport, metrics }) {
    super();
    this.rig = rig;
    this.transport = transport;
    this.metrics = metrics;
    this.ctx = null;
    this.ready = false;
    this.memorySec = 240;
    this.inputLatency = 0.02; // seconds; adjustable in Rig
    this.minScore = 0.45;
    this.harvestMode = 'auto';
    this.eco = new Ecology({ random: rng(hashSeed('tape')) });
    this.buffers = new Map(); // fragment id -> { buffer, samples, peaks }
    this.players = new Map(); // voice id -> nodes
    this.activity = 0;
    this.phraseCount = 0;
    this.busy = false;
    this._phrase = null; // { startFrame, lastLoud }
    this.inputLabel = '';
    this.awake = false; // plays only when a world uses it or the player wakes it
  }

  // ------------------------------------------------------------ setup

  async init(ctx) {
    if (this.ready) return;
    this.ctx = ctx;
    await ctx.audioWorklet.addModule(new URL('./capture-worklet.js', import.meta.url));
    const g = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    this.sr = ctx.sampleRate;
    this.ring = new Float32Array(Math.floor(this.memorySec * this.sr));
    this.ringFrame = 0; // audio frame of the next sample written
    this.inputGain = g(1);
    this.capture = new AudioWorkletNode(ctx, 'sonora-capture', { numberOfInputs: 1, numberOfOutputs: 0 });
    this.inputGain.connect(this.capture);
    this.capture.port.onmessage = (e) => this._onBlock(e.data);

    // Output: voices + bed → duck → tilt → (dry + space) → limiter → out.
    this.voicesBus = g(0.8);
    this.bedBus = g(0.25);
    this.duck = g(1);
    this.voicesBus.connect(this.duck);
    this.bedBus.connect(this.duck);
    this.tilt = ctx.createBiquadFilter();
    this.tilt.type = 'lowpass';
    this.tilt.frequency.value = 9000;
    this.tilt.Q.value = 0.5;
    this.duck.connect(this.tilt);
    this.space = ctx.createConvolver();
    this.space.buffer = this._ir(5.5);
    this.spaceSend = g(0.3);
    this.dry = g(1);
    this.out = g(1);
    this.tilt.connect(this.dry).connect(this.out);
    this.tilt.connect(this.spaceSend).connect(this.space).connect(this.out);
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -10;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.005;
    this.limiter.release.value = 0.25;
    this.out.connect(this.limiter).connect(ctx.destination);
    this.outputTap = this.out;
    this._buildBed();
    this.ready = true;
  }

  _ir(seconds) {
    const len = Math.floor(this.sr * seconds);
    const ir = this.ctx.createBuffer(2, len, this.sr);
    let s = 7;
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) {
        s = (s * 16807) % 2147483647;
        d[i] = ((s / 2147483647) * 2 - 1) * Math.pow(1 - i / len, 2.2);
      }
    }
    return ir;
  }

  /** Feed the tape from an audio node (TMP USB input or the simulator). */
  connectInput(node, label = '') {
    if (!this.ready) return;
    try { this.source?.disconnect(this.inputGain); } catch { /* not connected */ }
    this.source = node;
    this.inputLabel = label;
    node.connect(this.inputGain);
    this.emit('input', label);
  }

  /** Apply a world's (and phase's) tape settings. */
  configure(cfg = {}, { bpm = 80, meter = 4, key = null, scale = null } = {}) {
    // Durations arrive in seconds (validateWorld normalizes them).
    const barSec = (60 / bpm) * meter;
    let k = 'auto';
    if (cfg.key && cfg.key !== 'auto') k = parseKey(cfg.key, cfg.mode ?? scale);
    else if (!cfg.key && key) k = parseKey(key, scale);
    this.eco.configure({
      capacity: cfg.capacity ?? this.eco.config.capacity,
      seasonEvery: cfg.seasons?.every ?? 16 * barSec,
      progression: cfg.seasons?.progression ?? 'drift',
      key: k,
      transforms: cfg.transforms,
      lifespan: cfg.lifespan ?? this.eco.config.lifespan,
      maturity: cfg.maturity ?? this.eco.config.maturity,
    });
    if (cfg.harvest) this.harvestMode = cfg.harvest;
    if (cfg.minScore != null) this.minScore = cfg.minScore;
    if (cfg.bed?.voicing) this.bedVoicing = cfg.bed.voicing;
    this._updateBedChord(true);
  }

  // ------------------------------------------------------------ capture

  _onBlock({ frame, data }) {
    const n = data.length;
    const start = frame - n;
    const len = this.ring.length;
    for (let i = 0; i < n; i++) this.ring[(start + i) % len] = data[i];
    this.ringFrame = frame;
    // Phrase tracking for automatic harvest.
    const r = rmsOf(data);
    const loud = r > 0.006;
    if (loud) {
      if (!this._phrase) this._phrase = { startFrame: start, lastLoud: frame, peak: r };
      this._phrase.lastLoud = frame;
      this._phrase.peak = Math.max(this._phrase.peak, r);
    } else if (this._phrase && frame - this._phrase.lastLoud > 0.9 * this.sr) {
      const p = this._phrase;
      this._phrase = null;
      this.lastPhrase = { startFrame: p.startFrame, endFrame: p.lastLoud };
      const dur = (p.lastLoud - p.startFrame) / this.sr;
      if (this.awake && this.harvestMode === 'auto' && this.rig.get('tape.harvest') !== false && dur >= 1.5 && !this.busy) {
        this._harvest(p.startFrame - Math.floor(0.15 * this.sr), p.lastLoud + Math.floor(0.3 * this.sr), { auto: true });
      }
    }
  }

  /** Copy frames [from, to) from the ring buffer (clipped to what's still held). */
  read(from, to) {
    const len = this.ring.length;
    const oldest = Math.max(0, this.ringFrame - len);
    const a = Math.max(oldest, Math.floor(from));
    const b = Math.min(this.ringFrame, Math.floor(to));
    if (b <= a) return new Float32Array(0);
    const out = new Float32Array(b - a);
    for (let i = 0; i < out.length; i++) out[i] = this.ring[(a + i) % len];
    return out;
  }

  /** Audio frame for a performance.now() timestamp, compensating input latency. */
  frameAt(perfMs) {
    const t = this.ctx.currentTime + (perfMs - performance.now()) / 1000 + this.inputLatency;
    return Math.round(t * this.sr);
  }

  async _harvest(from, to, { auto = false, label, force = false } = {}) {
    const raw = this.read(from, to);
    if (raw.length < this.sr * 1.2) return null;
    const { data, sr } = downsample(raw, this.sr);
    const feat = features(data, sr);
    const bpm = this.transport.running ? this.transport.bpm : null;
    let best = null;
    for (const ph of phrases(feat, { minLength: 1.2 })) {
      const loop = findLoop(feat, { start: ph.start, end: ph.end, bpm, beatsPerBar: this.transport.beatsPerBar });
      if (loop && (!best || loop.score > best.score)) best = { ...loop, phrase: ph };
    }
    if (!best) return null;
    if (!force && best.score < this.minScore) {
      this.emit('rejected', { score: best.score, auto });
      return null;
    }
    const scale = this.sr / sr;
    const startSample = Math.floor(best.start * feat.hop * scale);
    const lengthSamples = Math.floor(best.length * feat.hop * scale);
    const loop = cutLoop(raw, startSample, lengthSamples, 384);
    this.phraseCount++;
    return this.addFragment(loop, {
      label: label ?? `${auto ? 'Phrase' : 'Kept'} ${this.phraseCount}`,
      score: best.score,
      chroma: chromaOf(feat, best.start, best.start + best.length),
      source: auto ? 'harvest' : 'keep',
    });
  }

  /** Keep what was just played: the last phrase, or the last few bars. */
  keep() {
    if (!this.ready) return null;
    const now = this.ringFrame;
    let from;
    let to;
    if (this._phrase && now - this._phrase.startFrame > 1.5 * this.sr) {
      from = this._phrase.startFrame - 0.15 * this.sr;
      to = now;
    } else if (this.lastPhrase && now - this.lastPhrase.endFrame < 12 * this.sr) {
      from = this.lastPhrase.startFrame - 0.15 * this.sr;
      to = this.lastPhrase.endFrame + 0.3 * this.sr;
    } else {
      const bars = this.transport.running ? Math.max(2, Math.round(10 / (this.transport.barMs / 1000))) : 0;
      to = now;
      from = now - (bars ? bars * (this.transport.barMs / 1000) : 10) * this.sr;
    }
    return this._harvest(from, to, { force: true, label: `Kept ${this.phraseCount + 1}` });
  }

  /**
   * Record exact bars (for world seeds and invitations). startMs/endMs are the
   * bar timestamps from the transport. Plays the result straight away if asked.
   */
  recordBars(startMs, endMs, { label = 'Recording', play = true } = {}) {
    if (!this.ready) return;
    this.busy = true;
    const from = this.frameAt(startMs);
    const to = this.frameAt(endMs);
    const wait = Math.max(0, endMs - performance.now()) + 400;
    setTimeout(() => {
      this.busy = false;
      const raw = this.read(from, to);
      if (raw.length < this.sr * 0.5) { this.emit('rejected', { score: 0, auto: false }); return; }
      const loop = cutLoop(raw, 0, raw.length, 256);
      const { data, sr } = downsample(loop, this.sr);
      const feat = features(data, sr);
      const frag = this.addFragment(loop, { label, score: 0.8, chroma: chromaOf(feat), source: 'bars', bars: true });
      if (frag && play) this._apply(this.eco.bloomFragment(frag.id));
    }, wait);
  }

  /** Add audio to the garden: normalize, analyse, make an AudioBuffer. */
  addFragment(samples, meta = {}) {
    if (!this.ready || samples.length < 2048) return null;
    const norm = normalize(samples, 0.1);
    const { data, sr } = downsample(norm, this.sr);
    const feat = features(data, sr);
    let cs = 0;
    for (const c of feat.centroid) cs += c;
    const centroid = feat.centroid.length ? cs / feat.centroid.length : 800;
    const buffer = this.ctx.createBuffer(1, norm.length, this.sr);
    buffer.copyToChannel(norm, 0);
    const frag = this.eco.addFragment({
      seconds: norm.length / this.sr,
      chroma: meta.chroma ?? chromaOf(feat),
      centroid,
      score: meta.score ?? 0.5,
      generation: meta.generation ?? 0,
      parent: meta.parent ?? null,
      transform: meta.transform ?? null,
      label: meta.label ?? 'Fragment',
      source: meta.source ?? 'harvest',
    });
    this.buffers.set(frag.id, { buffer, samples: norm, peaks: peaks(norm) });
    for (const id of this.eco.lastPruned ?? []) this.buffers.delete(id);
    this.eco.lastPruned = [];
    this.emit('fragment', frag);
    return frag;
  }

  // ------------------------------------------------------------ voices

  _apply(events) {
    for (const e of events) {
      if (e.type === 'spawn') this._startVoice(e.voice, e.fragment);
      else if (e.type === 'wither') this._fadeVoice(e.voice);
      else if (e.type === 'kill') this._stopVoice(e.voice);
      else if (e.type === 'reproduce') this._reproduce(e.fragment, e.transform);
      else if (e.type === 'season') { this._updateBedChord(); this.emit('season', e); }
    }
  }

  _startVoice(v, frag) {
    const b = this.buffers.get(frag.id);
    if (!b) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = b.buffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 6000 + this.eco.random() * 8000;
    const pan = ctx.createStereoPanner();
    pan.pan.value = v.pan;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(pan).connect(gain).connect(this.voicesBus);
    // Start somewhere inside the loop so repeated voices don't line up.
    src.start(ctx.currentTime + 0.05, this.eco.random() * b.buffer.duration * 0.9);
    this.players.set(v.id, { src, gain, filter, pan, fragId: frag.id });
    this.emit('voice', { id: v.id, fragId: frag.id, label: frag.label });
  }

  _fadeVoice(v) {
    const p = this.players.get(v.id);
    if (!p) return;
    p.gain.gain.cancelScheduledValues(this.ctx.currentTime);
    p.gain.gain.setTargetAtTime(0, this.ctx.currentTime, v.fadeTime / 4);
    p.fading = true;
  }

  _stopVoice(v) {
    const p = this.players.get(v.id);
    if (!p) return;
    try { p.src.stop(); } catch { /* already stopped */ }
    p.src.disconnect();
    p.gain.disconnect();
    this.players.delete(v.id);
  }

  _reproduce(frag, tf) {
    const b = this.buffers.get(frag.id);
    if (!b) return;
    let out;
    let name;
    const sr = this.sr;
    switch (tf.type) {
      case 'reverse': out = reverse(b.samples); name = 'reversed'; break;
      case 'octaveDown': out = resample(b.samples, 0.5); name = 'octave down'; break;
      case 'octaveUp': out = resample(b.samples, 2); name = 'octave up'; break;
      case 'stretch': out = stretch(b.samples, tf.factor, sr, { jitter: 0.12, seed: this.eco.births + 1 }); name = `stretched ×${tf.factor}`; break;
      case 'smear': out = seamless(stretch(b.samples, tf.factor, sr, { grain: 0.22, jitter: 0.9, seed: this.eco.births + 7 }), Math.floor(sr * 0.8)); name = 'smeared'; break;
      case 'slice': {
        const a = Math.floor(tf.from * b.samples.length);
        const n = Math.floor(tf.length * b.samples.length);
        out = cutLoop(b.samples, a, n, 256);
        name = 'sliced';
        break;
      }
      default: return;
    }
    if (out.length > sr * 30) out = out.slice(0, sr * 30);
    this.eco.births++;
    const child = this.addFragment(out, {
      label: `${frag.label.replace(/ ·.*$/, '')} · ${name}`,
      generation: frag.generation + 1,
      parent: frag.id,
      transform: tf.type,
      chroma: frag.chroma,
      score: frag.score * 0.95,
      source: 'offspring',
    });
    if (child) this.emit('offspring', { parent: frag, child, transform: name });
  }

  // ------------------------------------------------------------ harmonic bed

  _buildBed() {
    const ctx = this.ctx;
    this.bedFilter = ctx.createBiquadFilter();
    this.bedFilter.type = 'lowpass';
    this.bedFilter.frequency.value = 900;
    this.bedFilter.Q.value = 0.7;
    this.bedLfo = ctx.createOscillator();
    this.bedLfo.frequency.value = 0.04;
    const lfoAmt = ctx.createGain();
    lfoAmt.gain.value = 350;
    this.bedLfo.connect(lfoAmt).connect(this.bedFilter.frequency);
    this.bedLfo.start();
    this.bedFilter.connect(this.bedBus);
    this.bedTones = [];
    for (let i = 0; i < 4; i++) {
      const g = ctx.createGain();
      g.gain.value = 0;
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      o1.type = 'sine';
      o2.type = 'triangle';
      o2.detune.value = 5 + i;
      o1.connect(g);
      o2.connect(g);
      g.connect(this.bedFilter);
      o1.start();
      o2.start();
      this.bedTones.push({ g, o1, o2 });
    }
    this.bedVoicing = 'pad';
  }

  _updateBedChord(immediate = false) {
    if (!this.ready) return;
    const chord = this.eco.chord;
    if (!chord) return;
    const ivs = { maj: [0, 7, 16, 11], min: [0, 7, 15, 10], dim: [0, 6, 15, 9], sus: [0, 7, 17, 14], maj7: [0, 7, 16, 11], m7: [0, 7, 15, 10], 7: [0, 7, 16, 10], '5': [0, 7, 12, 19] }[chord.quality] ?? [0, 7, 16, 11];
    const base = 36 + ((chord.root - 0 + 12) % 12); // C2..B2
    const tc = immediate ? 0.01 : 2.5;
    const now = this.ctx.currentTime;
    const voicing = this.bedVoicing;
    this.bedTones.forEach((t, i) => {
      const midi = base + ivs[i] + (i >= 2 ? 12 : 0);
      const f = 440 * Math.pow(2, (midi - 69) / 12);
      t.o1.frequency.setTargetAtTime(f, now, tc);
      t.o2.frequency.setTargetAtTime(f, now, tc);
      const on = voicing === 'off' ? 0 : voicing === 'drone' ? (i < 2 ? 1 : 0) : 1;
      t.g.gain.setTargetAtTime(on * (i === 0 ? 0.32 : i === 1 ? 0.22 : 0.14), now, tc);
    });
  }

  // ------------------------------------------------------------ time

  /** Called ~10 times a second by the app. */
  tick(dt) {
    if (!this.ready) return;
    const v = (p, d) => { const x = this.rig.get(p); return x == null ? d : Number(x); };
    const now = this.ctx.currentTime;
    if (!this.awake) {
      // Asleep: still listening (so "keep that" works), but silent.
      this.voicesBus.gain.setTargetAtTime(0, now, 1.5);
      this.bedBus.gain.setTargetAtTime(0, now, 1.5);
      if (this.eco.voices.size && this.eco.t - (this._sleptAt ?? 0) > 6) {
        for (const voice of [...this.eco.voices.values()]) this._stopVoice(voice);
        this.eco.voices.clear();
      }
      this.activity = 0;
      this.metrics.tapeActivity = 0;
      return;
    }
    this._sleptAt = this.eco.t;
    const level = v('tape.level', 0.7);
    this.voicesBus.gain.setTargetAtTime(level * 1.1, now, 0.3);
    this.bedBus.gain.setTargetAtTime(v('tape.bed', 0.2) * 0.5, now, 0.5);
    this.spaceSend.gain.setTargetAtTime(v('tape.space', 0.3) * 0.8, now, 0.5);
    this.tilt.frequency.setTargetAtTime(400 * Math.pow(40, v('tape.tilt', 0.65)), now, 0.4);
    const duck = v('tape.duck', 0.5);
    const playing = this.metrics.playing && this.metrics.listening;
    this.duck.gain.setTargetAtTime(playing ? 1 - duck * clamp((this.metrics.intensity ?? 0.5) * 1.4) * 0.8 : 1, now, playing ? 0.15 : 1.2);

    const events = this.eco.step(dt, { density: v('tape.density', 0.5), mutation: v('tape.mutation', 0.4) });
    this._apply(events);
    // Voice gains follow energy.
    for (const voice of this.eco.voices.values()) {
      const p = this.players.get(voice.id);
      if (!p || p.fading) continue;
      const e = voice.stage === 'sprouting' ? Math.min(voice.energy, voice.age / voice.sproutTime) : voice.energy;
      p.gain.gain.setTargetAtTime(0.15 + Math.pow(e, 1.3) * 0.85, now, voice.stage === 'sprouting' ? voice.sproutTime / 3 : 2);
    }
    const st = this.eco.stats();
    this.activity = clamp((st.voices / Math.max(1, this.eco.config.capacity)) * level * 1.4 + (this.bedVoicing === 'off' ? 0 : v('tape.bed', 0.2) * 0.3));
    this.metrics.tapeActivity = this.activity;
  }

  // ------------------------------------------------------------ actions

  action(name) {
    switch (name) {
      case 'keep': return this.keep();
      case 'bloom': this._apply(this.eco.bloom(1)); return true;
      case 'thin': this._apply(this.eco.thin(1)); return true;
      case 'rebirth': this._apply(this.eco.rebirth()); return true;
      case 'clear': this.clear(); return true;
      default: return false;
    }
  }

  clear() {
    for (const v of [...this.eco.voices.values()]) this._stopVoice(v);
    this.eco.voices.clear();
    this.eco.garden.clear();
    this.buffers.clear();
    this.emit('cleared');
  }

  /** Play or stop a particular fragment by hand. */
  toggleFragment(id) {
    const voice = [...this.eco.voices.values()].find((v) => v.fragId === id && v.stage !== 'withering');
    if (voice) { voice.stage = 'withering'; voice.witherAt = this.eco.t; voice.fadeTime = 3; this._fadeVoice(voice); }
    else this._apply(this.eco.bloomFragment(id));
  }

  snapshot() {
    const voices = new Map([...this.eco.voices.values()].map((v) => [v.fragId, v]));
    return {
      stats: this.eco.stats(),
      fragments: [...this.eco.garden.values()].map((f) => ({ ...f, peaks: this.buffers.get(f.id)?.peaks ?? [], voice: voices.get(f.id) ?? null, fit: this.eco.fitness(f) })),
      key: this.eco.key,
      chord: this.eco.chord,
    };
  }

  /**
   * Feedback check: play a quiet chirp and see whether it comes back through
   * the input. Don't play while it runs.
   */
  async echoCheck() {
    if (!this.ready) return { ok: false, message: 'Turn on sound first.' };
    if (!this.source || /simulator/i.test(this.inputLabel)) return { ok: false, message: 'Choose the Tone Master Pro as the listening input (Rig → Listening) first; the check needs the real input.' };
    const ctx = this.ctx;
    const dur = 0.35;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    g.gain.value = 0;
    osc.frequency.setValueAtTime(500, ctx.currentTime + 0.05);
    osc.frequency.exponentialRampToValueAtTime(2500, ctx.currentTime + 0.05 + dur);
    g.gain.setValueAtTime(0.25, ctx.currentTime + 0.05);
    g.gain.setValueAtTime(0, ctx.currentTime + 0.05 + dur);
    osc.connect(g).connect(ctx.destination);
    const startFrame = Math.round((ctx.currentTime + 0.05) * this.sr);
    osc.start();
    osc.stop(ctx.currentTime + 0.1 + dur);
    await new Promise((r) => setTimeout(r, 900));
    const before = this.read(startFrame - this.sr * 0.4, startFrame);
    const during = this.read(startFrame, startFrame + this.sr * 0.6);
    const base = rmsOf(before);
    const level = rmsOf(during);
    // Correlate against the chirp's shape (energy in the 500-2500 Hz band rising in pitch).
    const { data, sr } = downsample(during, this.sr);
    const feat = features(data, sr, { size: 1024, hop: 512 });
    let rising = 0;
    for (let i = 1; i < feat.centroid.length; i++) if (feat.centroid[i] > feat.centroid[i - 1] && feat.rms[i] > base * 2) rising++;
    const echo = level > Math.max(0.002, base * 3) && rising >= 3;
    return echo
      ? { ok: false, message: 'Echo found: Sonora’s playback is coming back into its input. Change the Fender’s USB routing or the Mac’s output before using the living tape.' }
      : { ok: true, message: 'No echo: the living tape won’t record its own playback.' };
  }
}

function parseKey(key, mode) {
  const m = String(key).match(/^([A-Ga-g])([#b]?)/);
  if (!m) return 'auto';
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()];
  const root = (base + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
  const minorish = /minor|aeolian|dorian|phrygian|locrian|blues|minor pentatonic|hirajoshi|in sen/i.test(mode ?? '') && !/major pentatonic/i.test(mode ?? '');
  return { root, mode: minorish ? 'minor' : 'major', strength: 1 };
}

export { NOTE_NAMES };
