// AudioWorklet processors for the simulator.
//
// These are honest approximations, not emulations. They exist so a world can
// be heard and debugged without hardware: loops record and play on the bar,
// layers stack and fade, modifiers bend time, the micro-looper catches
// fragments. The real pedals will sound far better.

const MAX_LOOP_SEC = 24;

// ---------------------------------------------------------------------------
// Blooper (simplified)
// ---------------------------------------------------------------------------
class BlooperSim extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sr = sampleRate;
    this.max = Math.floor(MAX_LOOP_SEC * this.sr);
    this.layers = []; // Float32Array each, length this.len
    this.redo = [];
    this.len = 0;
    this.state = 'empty'; // empty | recording | playing | overdubbing | stopped
    this.recBuf = null;
    this.recPos = 0;
    this.pos = 0; // playback position (float, samples)
    this.writeLayer = null;
    this.p = { volume: 0.8, layers: 1, repeats: 1, modA: 0.5, modB: 0.5, stability: 0, modAOn: false, modBOn: false, modASlot: '1', modBSlot: '4', mode: 'normal' };
    this.slots = new Array(16).fill(null);
    this.queue = [];
    this.lp = 0;
    this.hpState = 0;
    this.wow = 0;
    this.dropGate = 1;
    this.dropTimer = 0;
    this.scrambleTimer = 0;
    this.seed = 12345;
    this.bpm = 90;
    this.reportTimer = 0;
    this.inLoop = 1; // 0 while the Tone Master Pro's FX loop block is off (footswitch)
    this.inLoopTarget = 1;
    this.port.onmessage = (e) => this.onMessage(e.data);
  }

  rand() {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  onMessage(m) {
    if (m.type === 'param') this.p[m.id] = m.value;
    else if (m.type === 'fxloop') this.inLoopTarget = m.on ? 1 : 0;
    else if (m.type === 'tempo') this.bpm = m.bpm;
    else if (m.type === 'action' || m.type === 'load') {
      if (m.atFrame != null && m.atFrame > currentFrame) this.queue.push(m);
      else this.apply(m);
      this.queue.sort((a, b) => a.atFrame - b.atFrame);
    }
  }

  apply(m) {
    if (m.type === 'load') return this.load(m.slot);
    switch (m.name) {
      case 'record':
        if (this.state === 'empty') this.startRecord();
        else if (this.state === 'recording') this.closeLoop();
        else if (this.state === 'playing') this.startOverdub();
        else if (this.state === 'overdubbing') this.endOverdub();
        else if (this.state === 'stopped') this.state = 'playing';
        break;
      case 'play':
        if (this.state === 'recording') this.closeLoop();
        else if (this.state === 'overdubbing') this.endOverdub();
        else if (this.len) { this.state = 'playing'; }
        break;
      case 'overdub':
        if (this.state === 'overdubbing') this.endOverdub();
        else if (this.state === 'recording') { this.closeLoop(); this.startOverdub(); }
        else if (this.len) this.startOverdub();
        else this.startRecord();
        break;
      case 'stop':
        if (this.state === 'recording') this.closeLoop();
        if (this.state === 'overdubbing') this.endOverdub();
        if (this.len) this.state = 'stopped';
        break;
      case 'undo':
        if (this.layers.length > 1) this.redo.push(this.layers.pop());
        break;
      case 'redo':
        if (this.redo.length) this.layers.push(this.redo.pop());
        break;
      case 'erase':
        this.layers = [];
        this.redo = [];
        this.len = 0;
        this.state = 'empty';
        break;
      case 'save':
        if (this.len) this.slots[m.slot] = this.mixdown();
        break;
      default:
        break;
    }
    this.report();
  }

  startRecord() {
    this.recBuf = new Float32Array(this.max);
    this.recPos = 0;
    this.state = 'recording';
  }

  closeLoop() {
    this.len = Math.max(64, this.recPos);
    this.layers = [this.recBuf.slice(0, this.len)];
    this.redo = [];
    this.recBuf = null;
    this.pos = 0;
    this.state = 'playing';
  }

  startOverdub() {
    this.writeLayer = new Float32Array(this.len);
    this.additive = this.p.mode === 'additive';
    this.state = 'overdubbing';
  }

  endOverdub() {
    if (this.writeLayer) {
      if (this.additive) {
        // Additive: the pass replaces everything (modifiers are baked in).
        this.layers = [this.writeLayer];
      } else {
        const r = this.p.repeats;
        if (r < 0.999) for (const l of this.layers) for (let i = 0; i < l.length; i++) l[i] *= r;
        this.layers.push(this.writeLayer);
        if (this.layers.length > 8) {
          // Merge the two oldest so memory stays bounded.
          const a = this.layers.shift();
          const b = this.layers[0];
          for (let i = 0; i < b.length; i++) b[i] += a[i];
        }
      }
    }
    this.writeLayer = null;
    this.redo = [];
    this.state = 'playing';
  }

  mixdown() {
    const out = new Float32Array(this.len);
    for (const l of this.layers) for (let i = 0; i < this.len; i++) out[i] += l[i];
    return out;
  }

  load(slot) {
    const buf = this.slots[slot];
    if (!buf) return;
    this.layers = [buf.slice()];
    this.len = buf.length;
    this.redo = [];
    this.pos = 0;
    this.state = 'playing';
    this.report();
  }

  report() {
    this.port.postMessage({ type: 'state', state: this.state, layers: this.layers.length, len: this.len / this.sr, pos: this.len ? this.pos / this.len : 0, slots: this.slots.map((s) => !!s) });
  }

  // Modifier behaviour by slot number (Sonora's simplified stand-ins).
  modRate() {
    let rate = 1;
    const apply = (slot, amt) => {
      if (slot === '1') rate *= Math.pow(2, (amt - 0.5) * 2.4); // smooth speed
      if (slot === '4') rate *= Math.pow(2, Math.round((amt - 0.5) * 4) / 2 * 1); // stepped speed
    };
    if (this.p.modAOn) apply(this.p.modASlot, this.p.modA);
    if (this.p.modBOn) apply(this.p.modBSlot, this.p.modB);
    if (this.p.modAOn && this.p.modASlot === '1' && this.p.modA < 0.08) rate = -1;
    return rate;
  }

  process(inputs, outputs) {
    const input = inputs[0]?.[0];
    const out = outputs[0];
    const L = out[0];
    const R = out[1] ?? out[0];
    const n = L.length;
    while (this.queue.length && this.queue[0].atFrame <= currentFrame + n) this.apply(this.queue.shift());
    const vol = this.p.volume;
    const visible = Math.max(1, Math.ceil(this.p.layers * this.layers.length - 1e-6));
    const rate = this.modRate();
    const stab = this.p.stability;
    const dropOn = (this.p.modAOn && this.p.modASlot === '2') || (this.p.modBOn && this.p.modBSlot === '5');
    const filterOn = (this.p.modBOn && this.p.modBSlot === '6') || (this.p.modAOn && this.p.modASlot === '3');
    const filterAmt = this.p.modBSlot === '6' ? this.p.modB : this.p.modA;
    const lpCoef = 1 - Math.exp(-2 * Math.PI * (filterOn ? 200 + Math.pow(filterAmt, 2) * 9000 : 12000 - stab * 9000) / this.sr);
    const beatSamples = (60 / this.bpm) * this.sr;
    for (let i = 0; i < n; i++) {
      // With its FX loop block off, the pedal hears nothing and isn't heard,
      // but keeps running: the dry guitar goes around it.
      this.inLoop += (this.inLoopTarget - this.inLoop) * 0.002;
      const dry = input ? input[i] : 0;
      const x = dry * this.inLoop;
      let y = 0;
      if (this.state === 'recording') {
        if (this.recPos < this.max) this.recBuf[this.recPos++] = x;
        else this.closeLoop();
      }
      if (this.len && (this.state === 'playing' || this.state === 'overdubbing')) {
        this.wow += 1 / this.sr;
        const wobble = stab * (0.004 * Math.sin(2 * Math.PI * 0.6 * this.wow) + 0.002 * Math.sin(2 * Math.PI * 5.3 * this.wow));
        const p = this.pos;
        const i0 = Math.floor(p);
        const frac = p - i0;
        const a = ((i0 % this.len) + this.len) % this.len;
        const b = (a + 1) % this.len;
        for (let l = 0; l < Math.min(visible, this.layers.length); l++) {
          const buf = this.layers[l];
          y += buf[a] + (buf[b] - buf[a]) * frac;
        }
        if (dropOn) {
          this.dropTimer -= 1;
          if (this.dropTimer <= 0) { this.dropTimer = beatSamples / 2; this.dropGate = this.rand() < 0.35 ? 0 : 1; }
          y *= this.dropGate;
        }
        if (this.p.modBOn && this.p.modBSlot === '5') {
          this.scrambleTimer -= 1;
          if (this.scrambleTimer <= 0) { this.scrambleTimer = beatSamples; this.pos = Math.floor(this.rand() * 8) * (this.len / 8); }
        }
        if (stab > 0) y += (this.rand() * 2 - 1) * stab * 0.004;
        this.lp += lpCoef * (y - this.lp);
        y = this.lp;
        if (this.state === 'overdubbing' && this.writeLayer) {
          const w = ((Math.floor(p) % this.len) + this.len) % this.len;
          this.writeLayer[w] = this.additive ? y * this.p.repeats + x : this.writeLayer[w] + x;
        }
        this.pos += rate * (1 + wobble);
        if (this.pos >= this.len) this.pos -= this.len;
        if (this.pos < 0) this.pos += this.len;
      }
      const o = y * vol * this.inLoop + dry; // Blooper passes the dry signal through
      L[i] = o;
      R[i] = o;
    }
    this.reportTimer += n;
    if (this.reportTimer > this.sr / 15) { this.reportTimer = 0; this.report(); }
    return true;
  }
}

// ---------------------------------------------------------------------------
// MOOD micro-looper (Drolo channel) + clock degradation, simplified.
// Input 0: signal feeding the looper. Output 0: looper output.
// ---------------------------------------------------------------------------
class MicroLooperSim extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sr = sampleRate;
    this.ringLen = Math.floor(8 * this.sr);
    this.ring = new Float32Array(this.ringLen);
    this.w = 0;
    this.loop = null;
    this.pos = 0;
    this.p = { length: 0.6, modify: 0.5, clock: 0.6, mode: 'tape', engaged: false };
    this.hold = 0;
    this.holdCount = 0;
    this.grainPos = 0;
    this.grainPhase = 0;
    this.env = 0;
    this.slice = 0;
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'param') {
        const was = this.p.engaged;
        this.p[m.id] = m.value;
        if (m.id === 'engaged' && m.value && !was) this.capture();
      } else if (m.type === 'capture') this.capture();
    };
  }

  capture() {
    // Grab the most recent stretch of audio as the new micro-loop.
    const sec = 0.12 + Math.pow(this.p.length, 1.6) * 3.8;
    const len = Math.min(this.ringLen - 1, Math.floor(sec * this.sr));
    this.loop = new Float32Array(len);
    for (let i = 0; i < len; i++) this.loop[i] = this.ring[(this.w - len + i + this.ringLen) % this.ringLen];
    // Short fades so the loop doesn't click.
    const f = Math.min(400, len >> 3);
    for (let i = 0; i < f; i++) { this.loop[i] *= i / f; this.loop[len - 1 - i] *= i / f; }
    this.pos = 0;
    this.port.postMessage({ type: 'captured', seconds: sec });
  }

  process(inputs, outputs) {
    const input = inputs[0]?.[0];
    const out = outputs[0][0];
    const n = out.length;
    const crush = Math.max(1, Math.round((1 - this.p.clock) * 10)); // lower clock = grainier
    const mod = this.p.modify;
    for (let i = 0; i < n; i++) {
      const x = input ? input[i] : 0;
      this.ring[this.w] = x;
      this.w = (this.w + 1) % this.ringLen;
      this.env = Math.max(Math.abs(x), this.env * 0.9995);
      let y = 0;
      if (this.p.engaged && this.loop) {
        const L = this.loop.length;
        if (this.p.mode === 'stretch') {
          // Two overlapping grains crawling slowly through the loop at normal pitch.
          const grain = Math.floor(0.09 * this.sr);
          this.grainPhase++;
          if (this.grainPhase >= grain) { this.grainPhase = 0; this.grainPos = (this.grainPos + grain * (0.1 + mod * 0.8)) % L; }
          const w1 = Math.sin(Math.PI * this.grainPhase / grain);
          const idx1 = Math.floor(this.grainPos + this.grainPhase) % L;
          const idx2 = Math.floor(this.grainPos + this.grainPhase + grain / 2) % L;
          y = this.loop[idx1] * w1 + this.loop[idx2] * (1 - w1) * 0.7;
        } else if (this.p.mode === 'env') {
          // Slices jump when you play louder.
          if (this.env > 0.08 && Math.random() < 0.0008 * (1 + mod * 4)) this.slice = Math.floor(Math.random() * 8);
          const sliceLen = Math.floor(L / 8);
          this.pos += 1;
          if (this.pos >= sliceLen) this.pos = 0;
          y = this.loop[(this.slice * sliceLen + Math.floor(this.pos)) % L];
        } else {
          // Tape: speed and direction from Modify.
          const rate = mod < 0.5 ? -Math.pow(2, (0.5 - mod) * 4 - 1) : Math.pow(2, (mod - 0.5) * 4 - 1);
          this.pos += rate;
          if (this.pos >= L) this.pos -= L;
          if (this.pos < 0) this.pos += L;
          y = this.loop[Math.floor(this.pos) % L];
        }
      }
      // Clock: sample-and-hold decimation.
      if (this.holdCount++ % crush === 0) this.hold = y;
      out[i] = this.hold;
    }
    return true;
  }
}

registerProcessor('sonora-blooper', BlooperSim);
registerProcessor('sonora-microlooper', MicroLooperSim);
