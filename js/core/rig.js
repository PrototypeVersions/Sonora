// The rig model: the single source of truth for every device setting.
//
// Chase Bliss pedals only receive MIDI, so Sonora must remember what it sent.
// Every change goes through Rig.set(); Rig.flush() turns changed values into
// MIDI, sending each parameter only when its 0-127 value actually changes.

import { Emitter } from './bus.js';
import { PROFILES, toMidiValue, coerceValue, ccBytes, pcBytes, tmpPresetMessages } from '../devices/profiles.js';
import { clamp, lerp, deepClone } from './util.js';
import { loadLabSlots } from '../devices/labpresets.js';

const CURVES = {
  linear: (t) => t,
  ease: (t) => t * t * (3 - 2 * t),
  in: (t) => t * t,
  out: (t) => 1 - (1 - t) * (1 - t),
  exp: (t) => (Math.exp(3 * t) - 1) / (Math.exp(3) - 1),
};

export class Rig extends Emitter {
  constructor({ send, now } = {}) {
    super();
    this.send = send ?? (() => {});
    this.now = now ?? (() => globalThis.performance.now());
    this.devices = {};
    this.glides = new Map();
    this.minIntervalMs = 40; // per-parameter rate limit (25 Hz) - kind to TRS MIDI inputs
    this.calibration = loadJSON('sonora.calibration', {});
    const channels = loadJSON('sonora.channels', {});
    for (const [id, profile] of Object.entries(PROFILES)) {
      const values = {};
      for (const p of profile.params) values[p.id] = p.def;
      this.devices[id] = {
        id,
        profile,
        channel: channels[id] ?? profile.defaultChannel ?? 1,
        enabled: !!profile.port,
        values,
        sent: {},
        sentAt: {},
        locks: new Set(), // params the player is holding by hand
        touched: new Set(), // params explicitly set (lazy params are only sent once touched)
      };
    }
    // Blooper transport state as Sonora believes it to be.
    this.blooper = { state: 'empty', layers: 0, slot: null, generation: 0 };
    this.simOnly = true; // set by the app: true when no real pedal MIDI port is connected
  }

  setChannel(deviceId, channel) {
    const d = this.devices[deviceId];
    if (!d) return;
    d.channel = Math.min(16, Math.max(1, Math.round(channel)));
    d.sent = {};
    const ch = {};
    for (const [id, dev] of Object.entries(this.devices)) ch[id] = dev.channel;
    saveJSON('sonora.channels', ch);
    this.emit('config', { deviceId });
  }

  setEnabled(deviceId, on) {
    if (this.devices[deviceId]) this.devices[deviceId].enabled = !!on;
    this.emit('config', { deviceId });
  }

  setCalibration(deviceId, paramId, mapping) {
    this.calibration[deviceId] = this.calibration[deviceId] ?? {};
    this.calibration[deviceId][paramId] = mapping;
    saveJSON('sonora.calibration', this.calibration);
    if (this.devices[deviceId]) this.devices[deviceId].sent = {};
    this.emit('config', { deviceId });
  }

  calibrationFlag(key) {
    return this.calibration.flags?.[key];
  }

  setCalibrationFlag(key, value) {
    this.calibration.flags = { ...(this.calibration.flags ?? {}), [key]: value };
    saveJSON('sonora.calibration', this.calibration);
    this.emit('config', {});
  }

  spec(path) {
    const [d, p] = path.split('.');
    const dev = this.devices[d];
    if (!dev) return null;
    return dev.profile.params.find((x) => x.id === p) ?? null;
  }

  get(path) {
    const [d, p] = path.split('.');
    return this.devices[d]?.values[p];
  }

  /**
   * Set a parameter. opts.glide (seconds) moves knobs smoothly; selects and
   * toggles always change immediately. opts.force bypasses hand locks.
   */
  set(path, value, opts = {}) {
    const [d, p] = path.split('.');
    const dev = this.devices[d];
    const spec = this.spec(path);
    if (!dev || !spec) return false;
    if (dev.locks.has(p) && !opts.force) return false;
    const v = coerceValue(spec, value);
    dev.touched.add(p);
    const glide = Number(opts.glide) || 0;
    if (spec.kind === 'knob' && glide > 0) {
      this.glides.set(path, {
        from: dev.values[p],
        to: v,
        start: this.now(),
        dur: glide * 1000,
        curve: CURVES[opts.curve] ?? CURVES.ease,
      });
    } else {
      this.glides.delete(path);
      dev.values[p] = v;
    }
    this.emit('change', { path, value: v, source: opts.source });
    return true;
  }

  /**
   * Record a value the device now has without sending anything, e.g. the
   * footswitch states a preset restores when it loads.
   */
  assume(path, value) {
    const [d, p] = path.split('.');
    const dev = this.devices[d];
    const spec = this.spec(path);
    if (!dev || !spec) return false;
    const v = coerceValue(spec, value);
    this.glides.delete(path);
    dev.values[p] = v;
    const mv = toMidiValue(spec, v, this.calibration[d]);
    if (mv != null) dev.sent[p] = mv;
    this.emit('change', { path, value: v, source: 'device' });
    return true;
  }

  setMany(map, opts = {}) {
    for (const [path, value] of Object.entries(map ?? {})) this.set(path, value, opts);
  }

  /** Apply a nested device state object: { mood: { time: .5 }, blooper: {...} }. */
  applyState(state, opts = {}) {
    for (const [d, params] of Object.entries(state ?? {})) {
      if (!this.devices[d] || typeof params !== 'object') continue;
      for (const [p, v] of Object.entries(params)) this.set(`${d}.${p}`, v, opts);
    }
  }

  lock(path, on = true) {
    const [d, p] = path.split('.');
    const dev = this.devices[d];
    if (!dev) return;
    if (on) dev.locks.add(p); else dev.locks.delete(p);
    this.emit('lock', { path, on });
  }

  /** Advance glides and send what changed. Call at control rate (~20 Hz). */
  update(when) {
    const now = this.now();
    for (const [path, g] of this.glides) {
      const t = clamp((now - g.start) / g.dur);
      const [d, p] = path.split('.');
      this.devices[d].values[p] = lerp(g.from, g.to, g.curve(t));
      if (t >= 1) this.glides.delete(path);
    }
    this.flush(when);
  }

  flush(when) {
    const now = this.now();
    for (const dev of Object.values(this.devices)) {
      if (!dev.enabled || !dev.profile.port) continue;
      const cal = this.calibration[dev.id];
      for (const spec of dev.profile.params) {
        if (spec.lazy && !dev.touched.has(spec.id)) continue;
        const mv = toMidiValue(spec, dev.values[spec.id], cal);
        if (mv == null) continue;
        if (dev.sent[spec.id] === mv) continue;
        if (spec.kind === 'knob' && now - (dev.sentAt[spec.id] ?? 0) < this.minIntervalMs) continue;
        this.send(dev.profile.port, ccBytes(dev.channel, spec.cc, mv), when);
        dev.sent[spec.id] = mv;
        dev.sentAt[spec.id] = now;
      }
    }
  }

  /** Forget what was sent so the next flush re-sends every value. */
  resendAll(when) {
    for (const dev of Object.values(this.devices)) {
      dev.sent = {};
      dev.sentAt = {};
    }
    this.flush(when);
  }

  /** Fire a momentary action such as blooper.record. */
  action(deviceId, name, opts = {}) {
    const dev = this.devices[deviceId];
    const act = dev?.profile.actions?.[name];
    if (!dev || !act || !dev.enabled) return false;
    this.send(dev.profile.port, ccBytes(dev.channel, act.cc, act.value ?? 127), opts.when);
    if (deviceId === 'blooper') this._trackBlooper(name);
    this.emit('action', { deviceId, name, when: opts.when });
    return true;
  }

  _trackBlooper(name) {
    const b = this.blooper;
    if (name === 'record') {
      if (b.state === 'empty' || (b.state === 'stopped' && b.layers === 0)) { b.state = 'recording'; b.layers = 1; }
      else if (b.state === 'stopped') b.state = 'playing';
      else if (b.state === 'recording') b.state = 'playing';
      else if (b.state === 'playing') { b.state = 'overdubbing'; b.layers++; }
      else if (b.state === 'overdubbing') b.state = 'playing';
    } else if (name === 'overdub') {
      if (b.state === 'overdubbing') b.state = 'playing';
      else { b.state = 'overdubbing'; b.layers++; }
    } else if (name === 'play') b.state = b.layers ? 'playing' : 'empty';
    else if (name === 'stop') b.state = b.layers ? 'stopped' : 'empty';
    else if (name === 'erase') { b.state = 'empty'; b.layers = 0; b.generation = 0; }
    else if (name === 'undo') b.layers = Math.max(0, b.layers - 1);
    else if (name === 'redo') b.layers++;
    this.emit('blooper', { ...b });
  }

  /** Recall a Blooper loop slot (1-16) with a Program Change. */
  blooperRecall(slot, opts = {}) {
    const dev = this.devices.blooper;
    const s = Math.min(16, Math.max(1, Math.round(slot)));
    this.send(dev.profile.port, pcBytes(dev.channel, s - 1), opts.when);
    this.blooper.slot = s;
    this.blooper.state = 'playing';
    this.blooper.generation = 0;
    this.blooper.layers = Math.max(1, this.blooper.layers);
    this.emit('blooper', { ...this.blooper });
  }

  /**
   * Try to save the current Blooper loop to a slot by MIDI. The manual describes
   * holding the right footswitch while a PC arrives; the "hold" method below sends
   * CC 8 (Hold) around the PC. Which method works is confirmed in Hardware Lab.
   */
  blooperSave(slot, opts = {}) {
    const dev = this.devices.blooper;
    // Simulator-only sessions can always save; real hardware uses the method confirmed in Hardware Lab.
    const method = this.calibrationFlag('blooperSave') ?? (this.simOnly ? 'hold' : 'manual');
    const s = Math.min(16, Math.max(1, Math.round(slot)));
    const t = opts.when;
    if (method === 'hold') {
      this.send(dev.profile.port, ccBytes(dev.channel, 8, 127), t);
      this.send(dev.profile.port, pcBytes(dev.channel, s - 1), t == null ? undefined : t + 20);
      this.send(dev.profile.port, ccBytes(dev.channel, 8, 0), t == null ? undefined : t + 60);
      return 'sent';
    }
    if (method === 'toggle') {
      this.send(dev.profile.port, ccBytes(dev.channel, 24, 3), t);
      this.send(dev.profile.port, pcBytes(dev.channel, s - 1), t == null ? undefined : t + 20);
      this.send(dev.profile.port, ccBytes(dev.channel, 24, 2), t == null ? undefined : t + 400);
      return 'sent';
    }
    return 'manual';
  }

  /** Recall a MOOD preset (1-122) or 0 for live. */
  moodPreset(n, opts = {}) {
    const dev = this.devices.mood;
    this.send(dev.profile.port, pcBytes(dev.channel, Math.min(122, Math.max(0, Math.round(n)))), opts.when);
  }

  /** Recall a Tone Master Pro preset by its number (1-504). */
  tmpPreset(n, opts = {}) {
    const dev = this.devices.tmp;
    if (!dev.enabled) return false;
    const [bank, pc] = tmpPresetMessages(dev.channel, n);
    this.send('tmp', bank, opts.when);
    this.send('tmp', pc, opts.when == null ? undefined : opts.when + 5);
    // Loading a preset restores its blocks' on/off states, so what Sonora last
    // sent to the footswitches no longer holds. Lab presets load with every
    // assigned block on; for any other preset the state is unknown.
    const isLab = Object.values(opts.labSlots ?? loadLabSlots()).map(Number).includes(Number(n));
    for (const spec of dev.profile.params) {
      if (!/^fs\d$/.test(spec.id)) continue;
      if (isLab) this.assume(`tmp.${spec.id}`, true);
      else delete dev.sent[spec.id];
    }
    this.emit('tmpPreset', n);
    return true;
  }

  snapshot() {
    const out = {};
    for (const [id, dev] of Object.entries(this.devices)) {
      if (dev.profile.params.length) out[id] = deepClone(dev.values);
    }
    return out;
  }

  restore(snap, opts = {}) {
    this.applyState(snap, opts);
  }
}

function loadJSON(key, fallback) {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJSON(key, value) {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch { /* ignore */ }
}
