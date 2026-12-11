// The loop keeper looks after the Blooper's recordings over time.
//
// It records seeds and invitations on the bar, overdubs, and runs the long-term
// ecology: "mutate" passes that re-record the loop through its modifiers
// (Additive mode), "rotate" between saved slots, "resample" whatever is sounding
// into a new loop, and "renew" when a loop has aged too far.
//
// Everything is scheduled on bar boundaries with exact MIDI timestamps.

import { Emitter } from '../core/bus.js';
import { lerp } from '../core/util.js';

export class LoopKeeper extends Emitter {
  constructor({ rig, transport, log, random, allowDestructive = true }) {
    super();
    this.rig = rig;
    this.transport = transport;
    this.log = log ?? (() => {});
    this.random = random ?? Math.random;
    this.allowDestructive = allowDestructive;
    this.busy = false;
    this.loopBars = null; // length of the current loop in bars
    this.generation = 0; // mutate passes since the loop was fresh
    this.maxGenerations = 6;
    this.saved = new Map(); // slot -> { label, at }
    this.rotateIndex = -1;
    this.lastRecordAt = null;
    this.awaitingManualSave = null; // slot waiting for the player to save by hand
  }

  get state() {
    return this.rig.blooper.state;
  }

  get hasLoop() {
    return this.rig.blooper.layers > 0 && this.rig.blooper.state !== 'empty';
  }

  _at(bar, fn) {
    this.transport.atBar(bar, fn);
  }

  _act(name, when) {
    this.rig.action('blooper', name, { when });
  }

  /**
   * Record on the bar. opts: { bars, as: 'new'|'overdub'|'replace', slot, label, countIn }
   * Returns { startBar, endBar }. Emits 'record-start', 'record-end', 'saved' / 'save-manual'.
   */
  record(opts = {}) {
    const bars = Math.max(1, Math.round(opts.bars ?? 4));
    const countIn = opts.countIn !== false;
    const as = opts.as ?? (this.hasLoop ? 'overdub' : 'new');
    const startBar = this.transport.nextBar() + (countIn ? 1 : 0);
    const endBar = startBar + bars;
    const fresh = as === 'new' || as === 'replace' || !this.hasLoop;
    if (fresh && this.hasLoop && !this.allowDestructive) {
      this.log('This would replace the Blooper loop, but replacing is switched off for this world.', 'warn');
      return null;
    }
    this.busy = true;
    if (countIn) this._at(startBar - 1, ({ when }) => this.emit('count-in', { when, startBar, label: opts.label }));
    if (fresh && this.hasLoop) {
      // Erase just before the downbeat so recording starts clean.
      this._at(startBar - (countIn ? 1 : 0), ({ when }) => {
        if (!countIn) { this._act('erase', when - 40); return; }
        this._act('erase', when + this.transport.barMs * 0.5);
      });
    }
    this._at(startBar, ({ when }) => {
      if (fresh) {
        if (this.rig.blooper.state !== 'empty') this.rig.blooper.state = 'empty';
        this.rig.blooper.layers = 0;
        this._act('record', when);
      } else {
        this._act('overdub', when);
      }
      this.emit('record-start', { when, bars, as: fresh ? 'new' : 'overdub', label: opts.label, endBar });
      this.log(`${fresh ? 'Recording' : 'Overdubbing'} ${bars} bars${opts.label ? `: ${opts.label}` : ''}`, 'loop');
    });
    this._at(endBar, ({ when }) => {
      this._act('play', when);
      if (fresh) { this.loopBars = bars; this.generation = 0; }
      this.lastRecordAt = when;
      this.busy = false;
      this.emit('record-end', { when, bars, label: opts.label });
      if (opts.slot) this._at(endBar + 1, ({ when: w2 }) => this.save(opts.slot, opts.label, w2));
    });
    return { startBar, endBar };
  }

  save(slot, label, when) {
    const result = this.rig.blooperSave(slot, { when });
    if (result === 'sent') {
      this.saved.set(slot, { label: label ?? `Loop ${slot}`, at: when });
      this.log(`Saved loop to Blooper slot ${slot}${label ? ` (${label})` : ''}`, 'loop');
      this.emit('saved', { slot, label });
    } else {
      this.awaitingManualSave = slot;
      this.emit('save-manual', { slot, label });
      this.log(`Save to slot ${slot} by hand: flip the save toggle right, pick slot ${slot}, hold the left footswitch.`, 'warn');
    }
  }

  /** Mark a slot as holding material (used after a manual save). */
  markSaved(slot, label) {
    if (slot) this.saved.set(slot, { label: label ?? `Loop ${slot}`, at: Date.now() });
    this.awaitingManualSave = null;
  }

  recall(slot, when) {
    this.rig.blooperRecall(slot, { when });
    this.generation = 0;
    this.log(`Recalled Blooper slot ${slot}${this.saved.get(slot)?.label ? ` (${this.saved.get(slot).label})` : ''}`, 'loop');
    this.emit('recall', { slot });
  }

  /** Dispatch a world's loop behavior. */
  runBehavior(def, { bar, when }) {
    if (def.maxGenerations) this.maxGenerations = def.maxGenerations;
    switch (def.mode) {
      case 'mutate': return this.mutate(def, { bar, when });
      case 'rotate': return this.rotate(def, { bar, when });
      case 'resample': return this.resample(def, { bar, when });
      case 'renew': return this.renew(def, { bar, when });
      default: return null;
    }
  }

  /**
   * One mutation pass: switch to Additive mode, set modifiers, overdub the loop
   * onto itself for a pass, then restore. The loop changes a little each time,
   * like a tape copied and recopied.
   */
  mutate(def = {}, { bar } = {}) {
    if (!this.hasLoop || this.busy) return null;
    if (this.generation >= (def.maxGenerations ?? this.maxGenerations)) return this.renew(def, { bar });
    const passBars = Math.max(1, Math.round(def.passBars ?? this.loopBars ?? 4));
    const start = (bar ?? this.transport.nextBar()) + 1;
    const rig = this.rig;
    const prev = {
      mode: rig.get('blooper.mode'),
      modAOn: rig.get('blooper.modAOn'),
      modBOn: rig.get('blooper.modBOn'),
      repeats: rig.get('blooper.repeats'),
    };
    const pickIn = (r, fallback) => {
      const [lo, hi] = r ?? fallback;
      return lerp(lo, hi, this.random());
    };
    const use = def.use ?? 'random';
    const useA = use === 'A' || use === 'both' || (use === 'random' && this.random() < 0.6);
    const useB = use === 'B' || use === 'both' || (use === 'random' && (!useA || this.random() < 0.35));
    this.busy = true;
    this._at(start, ({ when }) => {
      if (def.additive !== false) rig.set('blooper.mode', 'additive', { force: true });
      if (useA) { rig.set('blooper.modA', pickIn(def.modA, [0.15, 0.85]), { force: true }); rig.set('blooper.modAOn', true, { force: true }); }
      if (useB) { rig.set('blooper.modB', pickIn(def.modB, [0.15, 0.85]), { force: true }); rig.set('blooper.modBOn', true, { force: true }); }
      if (def.stability) rig.set('blooper.stability', pickIn(def.stability, [0, 0.4]), { force: true });
      // Repeats below max lets older material fade as new generations arrive.
      rig.set('blooper.repeats', def.repeats ?? 0.88, { force: true });
      rig.flush(when - 5);
      this._act('overdub', when);
      this.log(`Mutation pass ${this.generation + 1}: re-recording the loop through modifier${useA && useB ? 's A and B' : useA ? ' A' : ' B'}`, 'loop');
      this.emit('mutate', { generation: this.generation + 1 });
    });
    this._at(start + passBars, ({ when }) => {
      this._act('play', when);
      rig.set('blooper.modAOn', false, { force: true });
      rig.set('blooper.modBOn', false, { force: true });
      rig.set('blooper.mode', prev.mode, { force: true });
      rig.set('blooper.repeats', prev.repeats, { force: true });
      rig.flush(when + 5);
      this.generation++;
      this.rig.blooper.generation = this.generation;
      this.busy = false;
    });
    return { start, end: start + passBars };
  }

  /** Recall the next saved slot from a list. */
  rotate(def = {}, { bar } = {}) {
    const slots = (def.slots ?? [...this.saved.keys()]).filter((s) => s >= 1 && s <= 16);
    if (!slots.length) return null;
    let i;
    if (def.order === 'random') {
      i = Math.floor(this.random() * slots.length);
      if (slots.length > 1 && i === this.rotateIndex) i = (i + 1) % slots.length;
    } else {
      i = (this.rotateIndex + 1) % slots.length;
    }
    this.rotateIndex = i;
    const at = (bar ?? this.transport.nextBar()) + 1;
    this._at(at, ({ when }) => this.recall(slots[i], when));
    return { slot: slots[i], at };
  }

  /**
   * Resample: record whatever is sounding now (for example the MOOD's
   * micro-loop) as a brand-new Blooper loop. Replaces the current loop.
   */
  resample(def = {}, { bar } = {}) {
    if (!this.allowDestructive) return null;
    const bars = Math.max(1, Math.round(def.bars ?? this.loopBars ?? 4));
    let slot = null;
    if (def.slots?.length) slot = def.slots[Math.floor(this.random() * def.slots.length)];
    this.log(`Resampling ${bars} bars of what's sounding into a new loop${slot ? ` (slot ${slot})` : ''}`, 'loop');
    return this.record({ bars, as: 'replace', slot, label: 'Resampled', countIn: false });
  }

  /** Bring an aged loop back: recall a saved seed, undo the mutations, or ask for new material. */
  renew(def = {}, { bar } = {}) {
    const strategy = def.renew ?? (this.saved.size ? 'slot' : 'undo');
    const at = (bar ?? this.transport.nextBar()) + 1;
    if (strategy === 'slot' && this.saved.size) {
      const slots = [...this.saved.keys()];
      const slot = slots[Math.floor(this.random() * slots.length)];
      this._at(at, ({ when }) => this.recall(slot, when));
      this.log('The loop has aged; returning to a saved seed.', 'loop');
    } else if (strategy === 'undo' && this.generation > 0) {
      const n = this.generation;
      this._at(at, ({ when }) => {
        for (let k = 0; k < n; k++) this._act('undo', when + k * 60);
        this.generation = 0;
        this.rig.blooper.generation = 0;
      });
      this.log(`The loop has aged; undoing ${n} mutation passes.`, 'loop');
    } else {
      this.emit('want-material', {});
      this.log('The loop has aged and nothing is saved: inviting new material.', 'loop');
    }
    this.generation = strategy === 'slot' ? 0 : this.generation;
    return { strategy, at };
  }

  /** Re-engage the MOOD micro-looper so it grabs a fresh fragment. */
  moodCapture({ when, keepWet = true } = {}) {
    const rig = this.rig;
    const before = rig.get('mood.channels');
    rig.set('mood.channels', keepWet ? 'wet' : 'off', { force: true });
    rig.flush(when);
    const back = before === 'off' || before === 'wet' ? 'both' : before;
    this.transport.inBeats(0, ({ when: w2 }) => {
      rig.set('mood.channels', back, { force: true });
      rig.flush(w2);
    });
    this.log('MOOD: catching a new micro-loop fragment', 'loop');
    this.emit('mood-capture', {});
  }
}
