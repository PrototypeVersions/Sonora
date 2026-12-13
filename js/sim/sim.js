// Simulated rig: a Web Audio stand-in for the Tone Master Pro, MOOD and Blooper.
//
// It receives exactly the MIDI bytes the real pedals would (through a virtual
// MIDI port), decodes them by channel, and drives an approximate audio chain.
// That means demo mode exercises the same code path as the hardware.

import { PROFILES } from '../devices/profiles.js';
import { loadLabSlots, LAB_PRESETS } from '../devices/labpresets.js';
import { VirtualGuitar, arrange } from './guitar.js';
import { Emitter } from '../core/bus.js';

const AMP_CURVES = {
  clean: { drive: 1.2, tone: 7000, level: 0.9 },
  crunch: { drive: 6, tone: 5200, level: 0.55 },
  heavy: { drive: 30, tone: 4200, level: 0.35 },
};

function makeCurve(drive) {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
  }
  return curve;
}

function makeIR(ctx, seconds, decay, seed = 1) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  let s = seed;
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < len; i++) {
      s = (s * 16807) % 2147483647;
      const t = i / len;
      d[i] = ((s / 2147483647) * 2 - 1) * Math.pow(1 - t, decay) * (i < 200 ? i / 200 : 1);
    }
  }
  return ir;
}

export class SimRig extends Emitter {
  constructor({ rig, transport }) {
    super();
    this.rig = rig;
    this.transport = transport;
    this.ctx = null;
    this.ready = false;
    this.chain = 'blooper-mood';
    this.amp = 'clean';
    this.blooperState = { state: 'empty', layers: 0, len: 0, pos: 0, slots: [] };
    this.mood = { mix: 0.5, time: 0.5, modifyWet: 0.4, wetMode: 'reverb', routing: 'in', channels: 'both' };
    this.cc8 = 0;
    this.cc24 = 2;
    this.tmpBank = 0;
    this.volume = 0.8;
    this.mic = null;
  }

  async init() {
    if (this.ready) { await this.ctx.resume(); return; }
    const ctx = new (globalThis.AudioContext || globalThis.webkitAudioContext)({ latencyHint: 'interactive' });
    this.ctx = ctx;
    await ctx.audioWorklet.addModule(new URL('./worklet.js', import.meta.url));
    const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };

    // Guitar input.
    this.guitarBus = g(1);
    this.guitar = new VirtualGuitar(ctx, this.guitarBus);
    this.chainIn = g(1); // re-wired when the chain order changes; guitarBus keeps its taps
    this.guitarBus.connect(this.chainIn);

    // Amp (TMP amp block).
    this.ampIn = g(1);
    this.shaper = ctx.createWaveShaper();
    this.shaper.oversample = '2x';
    this.ampTone = ctx.createBiquadFilter();
    this.ampTone.type = 'lowpass';
    this.ampOut = g(0.9);
    this.ampIn.connect(this.shaper).connect(this.ampTone).connect(this.ampOut);

    // MOOD.
    this.moodIn = g(1);
    this.moodOut = g(1);
    this.moodDry = g(1);
    this.moodIn.connect(this.moodDry).connect(this.moodOut);
    this.wetIn = g(1);
    this.wetFromInput = g(1);
    this.wetFromLoop = g(0);
    this.moodIn.connect(this.wetFromInput).connect(this.wetIn);
    this.irs = [makeIR(ctx, 1.2, 3, 3), makeIR(ctx, 3.2, 2.4, 5), makeIR(ctx, 7, 1.8, 7)];
    this.verb = ctx.createConvolver();
    this.verb.buffer = this.irs[1];
    this.verbGain = g(0.8);
    this.delay = ctx.createDelay(3);
    this.delayFb = g(0.4);
    this.delayGain = g(0);
    this.delay.connect(this.delayFb).connect(this.delay);
    this.slip = ctx.createDelay(1);
    this.slip.delayTime.value = 0.05;
    this.slipLfo = ctx.createOscillator();
    this.slipLfo.frequency.value = 0.3;
    this.slipDepth = g(0.01);
    this.slipLfo.connect(this.slipDepth).connect(this.slip.delayTime);
    this.slipLfo.start();
    this.slipGain = g(0);
    this.wetOut = g(0.5);
    this.wetIn.connect(this.verb).connect(this.verbGain).connect(this.wetOut);
    this.wetIn.connect(this.delay).connect(this.delayGain).connect(this.wetOut);
    this.wetIn.connect(this.slip).connect(this.slipGain).connect(this.wetOut);
    // moodFx: 0 while the Tone Master Pro's MOOD loop block is off (FS1 in lab presets).
    this.moodFx = g(1);
    this.moodFx.connect(this.moodOut);
    this.wetOut.connect(this.moodFx);
    this.looper = new AudioWorkletNode(ctx, 'sonora-microlooper', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    this.moodIn.connect(this.looper);
    this.looperGain = g(0.8);
    this.looper.connect(this.looperGain).connect(this.moodFx);
    this.looperGain.connect(this.wetFromLoop).connect(this.wetIn);
    this.looper.port.onmessage = (e) => this.emit('mood-captured', e.data);

    // Blooper.
    this.blooper = new AudioWorkletNode(ctx, 'sonora-blooper', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
    this.blooper.port.onmessage = (e) => {
      if (e.data.type === 'state') { this.blooperState = e.data; this.emit('blooper', e.data); }
    };
    this.blooperIn = g(1);
    this.blooperIn.connect(this.blooper);

    // TMP effects after the loops: delay (Exp 4) and reverb (Exp 3).
    this.fxIn = g(1);
    this.fxDry = g(1);
    this.fxDelay = ctx.createDelay(2);
    this.fxDelayFb = g(0.35);
    this.fxDelayGain = g(0.15);
    this.fxDelay.connect(this.fxDelayFb).connect(this.fxDelay);
    this.fxVerb = ctx.createConvolver();
    this.fxVerb.buffer = makeIR(ctx, 4.5, 2.2, 11);
    this.fxVerbGain = g(0.25);
    this.master = g(0.8);
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -16;
    this.comp.ratio.value = 3;
    this.fxIn.connect(this.fxDry).connect(this.master);
    this.fxIn.connect(this.fxDelay).connect(this.fxDelayGain).connect(this.master);
    this.fxIn.connect(this.fxVerb).connect(this.fxVerbGain).connect(this.master);
    this.master.connect(this.comp).connect(ctx.destination);

    // Taps for the listener and meters.
    this.inputTap = this.guitarBus;
    this.outputTap = this.master;

    this.setAmp('clean');
    this.setChain('blooper-mood');
    this.ready = true;
    this._applyAll();
    this.transport.on('tempo', (bpm) => this.blooper.port.postMessage({ type: 'tempo', bpm }));
    this.blooper.port.postMessage({ type: 'tempo', bpm: this.transport.bpm });
  }

  setAmp(type) {
    const a = AMP_CURVES[type] ?? AMP_CURVES.clean;
    this.amp = type;
    if (!this.ctx) return;
    this.shaper.curve = makeCurve(a.drive);
    this.ampTone.frequency.value = a.tone;
    this.ampOut.gain.value = a.level;
  }

  setChain(chain) {
    this.chain = chain;
    if (!this.ctx) return;
    for (const n of [this.chainIn, this.ampOut, this.moodOut, this.blooper]) {
      try { n.disconnect(); } catch { /* not connected */ }
    }
    // The looper and wet paths stay wired; only the series order changes.
    this.looperGain.disconnect();
    this.looperGain.connect(this.moodFx);
    this.looperGain.connect(this.wetFromLoop);
    if (chain === 'mood-blooper') {
      this.chainIn.connect(this.ampIn);
      this.ampOut.connect(this.moodIn);
      this.moodOut.connect(this.blooperIn);
      this.blooper.connect(this.fxIn);
    } else if (chain === 'mood-pre') {
      this.chainIn.connect(this.moodIn);
      this.moodOut.connect(this.ampIn);
      this.ampOut.connect(this.blooperIn);
      this.blooper.connect(this.fxIn);
    } else {
      this.chainIn.connect(this.ampIn);
      this.ampOut.connect(this.blooperIn);
      this.blooper.connect(this.moodIn);
      this.moodOut.connect(this.fxIn);
    }
    this.emit('chain', chain);
  }

  /** Configure from a lab preset key such as 'B'. */
  useLabPreset(key) {
    const lp = LAB_PRESETS[key];
    if (!lp) return;
    this.setChain(lp.chain);
    this.setAmp(lp.amp);
    // Loading a preset puts its blocks back as saved: every lab footswitch on.
    for (const id of ['fs1', 'fs2', 'fs3', 'fs4']) this._param('tmp', id, true);
    this.emit('lab', key);
  }

  async enableMic(deviceId) {
    if (!this.ctx) await this.init();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    this.disableMic();
    this.mic = { stream, node: this.ctx.createMediaStreamSource(stream) };
    this.mic.node.connect(this.guitarBus);
  }

  disableMic() {
    if (!this.mic) return;
    try { this.mic.node.disconnect(); } catch { /* ignore */ }
    this.mic.stream.getTracks().forEach((t) => t.stop());
    this.mic = null;
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  audioTime(perfMs) {
    if (perfMs == null) return this.ctx.currentTime;
    return this.ctx.currentTime + Math.max(0, (perfMs - performance.now()) / 1000);
  }

  /** Virtual MIDI port entry point. */
  receive(bytes, timestamp, role) {
    if (!this.ready) return;
    const status = bytes[0];
    if (status >= 0xf8) return; // clock and realtime: the sim follows the transport directly
    const type = status & 0xf0;
    const channel = (status & 0x0f) + 1;
    const devs = Object.values(this.rig.devices).filter((d) => d.profile.port === role && d.channel === channel);
    const dev = devs[0];
    if (!dev) return;
    if (type === 0xb0) this._cc(dev, bytes[1], bytes[2], timestamp);
    else if (type === 0xc0) this._pc(dev, bytes[1], timestamp);
  }

  _cc(dev, cc, value, ts) {
    const id = dev.id;
    if (id === 'tmp' && cc === 0) { this.tmpBank = value; return; }
    if (id === 'blooper') {
      if (cc === 8) this.cc8 = value;
      if (cc === 24) this.cc24 = value;
      const action = Object.entries(dev.profile.actions).find(([, a]) => a.cc === cc);
      if (action && cc !== 8) {
        if (value > 0) this.blooper.port.postMessage({ type: 'action', name: action[0], atFrame: Math.round(this.audioTime(ts) * this.ctx.sampleRate) });
        return;
      }
    }
    const spec = dev.profile.params.find((p) => p.cc === cc);
    if (!spec) return;
    let v;
    if (spec.kind === 'knob') v = value / 127;
    else if (spec.kind === 'toggle') v = value > 0;
    else v = spec.options.find((o) => o.midi === value)?.id ?? spec.def;
    this._param(id, spec.id, v, ts);
  }

  _pc(dev, program, ts) {
    if (dev.id === 'blooper') {
      const save = this.cc8 > 0 || this.cc24 === 3;
      this.blooper.port.postMessage(save
        ? { type: 'action', name: 'save', slot: program, atFrame: Math.round(this.audioTime(ts) * this.ctx.sampleRate) }
        : { type: 'load', slot: program, atFrame: Math.round(this.audioTime(ts) * this.ctx.sampleRate) });
    } else if (dev.id === 'tmp') {
      const n = this.tmpBank * 128 + program + 1;
      const slots = loadLabSlots();
      const key = Object.keys(slots).find((k) => Number(slots[k]) === n);
      if (key) this.useLabPreset(key);
      this.emit('tmp-preset', n);
    }
  }

  _param(device, id, v, ts) {
    const t = this.audioTime(ts);
    const set = (param, value, tc = 0.03) => param.setTargetAtTime(value, t, tc);
    if (device === 'blooper') {
      this.blooper.port.postMessage({ type: 'param', id, value: v });
      return;
    }
    if (device === 'tmp') {
      // Lab presets: FS1 MOOD loop, FS2 Blooper loop, FS3 delay, FS4 hall (presets/footswitches.json).
      this.tmpState = { fs1: true, fs2: true, fs3: true, fs4: true, exp3: 0, exp4: 0, ...this.tmpState, [id]: v };
      const st = this.tmpState;
      if (id === 'exp3' || id === 'fs4') set(this.fxVerbGain.gain, st.fs4 ? st.exp3 * 0.9 : 0, 0.08);
      if (id === 'exp4' || id === 'fs3') set(this.fxDelayGain.gain, st.fs3 ? st.exp4 * 0.7 : 0, 0.08);
      if (id === 'fs1') set(this.moodFx.gain, v ? 1 : 0, 0.05);
      if (id === 'fs2') this.blooper.port.postMessage({ type: 'fxloop', on: !!v });
      return;
    }
    if (device !== 'mood') return;
    this.mood[id] = v;
    const m = this.mood;
    const wetOn = m.channels === 'both' || m.channels === 'wet';
    const loopOn = m.channels === 'both' || m.channels === 'loop';
    switch (id) {
      case 'time': {
        const ir = v < 0.33 ? this.irs[0] : v < 0.7 ? this.irs[1] : this.irs[2];
        if (this.verb.buffer !== ir) this.verb.buffer = ir;
        set(this.delay.delayTime, 0.06 + v * 1.4, 0.2);
        set(this.slipLfo.frequency, 0.05 + v * 1.5, 0.2);
        break;
      }
      case 'modifyWet':
        set(this.delayFb.gain, Math.min(0.92, v * 0.95));
        set(this.slipDepth.gain, 0.001 + v * 0.02);
        set(this.verbGain.gain, 0.5 + v * 0.6);
        break;
      case 'length': case 'clock': case 'loopMode':
        this.looper.port.postMessage({ type: 'param', id: id === 'loopMode' ? 'mode' : id, value: v });
        break;
      case 'modifyLoop':
        this.looper.port.postMessage({ type: 'param', id: 'modify', value: v });
        break;
      default: break;
    }
    // Mix, mode, routing and channels shape the overall balance.
    const mix = m.mix ?? 0.5;
    set(this.moodDry.gain, 1 - mix * 0.6);
    set(this.wetOut.gain, wetOn ? mix * 0.9 : 0);
    set(this.looperGain.gain, loopOn ? 0.3 + mix * 0.7 : 0);
    set(this.verbGain.gain, m.wetMode === 'reverb' ? 0.6 + (m.modifyWet ?? 0.4) * 0.5 : 0);
    set(this.delayGain.gain, m.wetMode === 'delay' ? 0.8 : 0);
    set(this.slipGain.gain, m.wetMode === 'slip' ? 0.9 : 0);
    set(this.wetFromInput.gain, m.routing === 'loop' ? 0 : 1);
    set(this.wetFromLoop.gain, m.routing === 'in' ? 0 : 1);
    if (id === 'channels') this.looper.port.postMessage({ type: 'param', id: 'engaged', value: loopOn });
  }

  _applyAll() {
    for (const dev of Object.values(this.rig.devices)) {
      if (!dev.profile.port) continue;
      for (const spec of dev.profile.params) {
        // Lazy params (expression, footswitches) mean nothing until a world touches them.
        if (spec.lazy && !dev.touched.has(spec.id)) continue;
        this._param(dev.id, spec.id, dev.values[spec.id]);
      }
    }
  }

  /** Play the world's music on the virtual guitar, starting at a bar. */
  perform({ music, startBar, bars, play }) {
    if (!this.ready || !music) return;
    const tr = this.transport;
    const startMs = tr._startTime + startBar * tr.barMs;
    const t0 = this.audioTime(startMs);
    const beatSec = 60 / tr.bpm;
    const notes = arrange(music, bars, tr.beatsPerBar, { style: play?.pattern });
    for (const n of notes) {
      this.guitar.play(n.midi, t0 + n.beat * beatSec, { gain: n.gain ?? 0.6, harmonic: n.harmonic, pan: (Math.random() - 0.5) * 0.3, length: n.length });
    }
    return notes.length;
  }

  /** Audition a single chord or note on the virtual guitar. */
  audition(midis) {
    if (!this.ready) return;
    const t = this.ctx.currentTime + 0.02;
    midis.forEach((m, i) => this.guitar.play(m, t + i * 0.03, { gain: 0.6 }));
  }
}

export const DEVICE_IDS = Object.keys(PROFILES);
