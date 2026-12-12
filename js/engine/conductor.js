// The conductor runs a world: phases, seeds, invitations, rules, behaviors and
// the homeostat, all tied to the transport's bar clock.

import { Emitter } from '../core/bus.js';
import { rng, lerp, clamp, parseDuration, deepClone } from '../core/util.js';
import { createBehavior } from './behaviors.js';
import { compile } from './expr.js';
import { LoopKeeper } from './loopkeeper.js';
import { Homeostat, estimateVitality } from './homeostat.js';
import { NoveltyMemory } from './novelty.js';
import { isLabPresetKey } from './experience.js';
import { TapeRecorder } from './taperecorder.js';

const FADE_SEC = 6;

export class Conductor extends Emitter {
  /**
   * @param {object} o
   * @param {import('../core/rig.js').Rig} o.rig
   * @param {import('../core/transport.js').Transport} o.transport
   * @param {object} o.metrics  live listening features (mutated by the listener)
   * @param {()=>object} [o.labPresets] returns { A: 401, ... } from settings
   */
  constructor({ rig, transport, metrics, labPresets }) {
    super();
    this.rig = rig;
    this.transport = transport;
    this.metrics = metrics ?? {};
    this.labPresets = labPresets ?? (() => ({}));
    this.world = null;
    this.running = false;
    this.autoSeeds = false; // simulator: play and record seeds without waiting
    this.tape = null; // the living tape (set by the app once audio is running)
    this._offBar = this.transport.on('bar', (e) => this._onBar(e));
    this.reset();
  }

  reset() {
    this.t0 = 0;
    this.lastTick = 0;
    this.phaseIndex = -1;
    this.phase = null;
    this.phaseStart = 0;
    this.phaseStartBar = 0;
    this.cycleCount = 0;
    this.instances = [];
    this.globalInstances = [];
    this.ruleState = new Map();
    this.seedIndex = -1;
    this.seedState = 'idle'; // idle | waiting | counting | recording | done
    this.invitation = null;
    this.invitationState = new Map();
    this.lastNoveltySample = 0;
    this.pendingPhaseChange = null;
    this.events = [];
  }

  /** Load a validated (normalized) world. */
  load(world) {
    if (this.running) this.stop();
    this.world = world;
    this.random = rng(world.seed ?? 1);
    this.novelty = new NoveltyMemory({ seed: (world.seed ?? 1) ^ 0x5bd1 });
    this.loops = new LoopKeeper({
      rig: this.rig,
      transport: this.transport,
      log: (t, k) => this.log(t, k),
      random: this.random,
      allowDestructive: world.rig?.destructive !== false,
    });
    this.loops.on('want-material', () => this.invite('any'));
    this.loops.on('record-start', (e) => this.emit('record-start', e));
    this.loops.on('record-end', (e) => { this.lastPlayerMs = this.transport.now(); this.emit('record-end', e); });
    this.loops.on('count-in', (e) => this.emit('count-in', e));
    this.loops.on('save-manual', (e) => this.emit('save-manual', e));
    this.tapeRec = new TapeRecorder({ transport: this.transport, getTape: () => this.tape, log: (t, k) => this.log(t, k) });
    this.tapeRec.on('record-start', (e) => this.emit('record-start', e));
    this.tapeRec.on('record-end', (e) => { this.lastPlayerMs = this.transport.now(); this.emit('record-end', e); });
    this.tapeRec.on('count-in', (e) => this.emit('count-in', e));
    this.homeostat = new Homeostat(world.homeostat, { act: (a) => this.execute(a), log: (t, k) => this.log(t, k) });
    this.reset();
    this.emit('loaded', world);
  }

  /** True while either looper is in the middle of a recording. */
  get recording() {
    return !!(this.loops?.busy || this.tapeRec?.busy);
  }

  /** Which looper a recording goes into: a seed/invitation's "into", else the world's looper. */
  recorderFor(rec) {
    const into = rec?.into ?? this.world?.rig?.looper ?? 'blooper';
    return into === 'tape' ? this.tapeRec : this.loops;
  }

  /** Send the world's (and current phase's) tape settings to the living tape. */
  configureTape() {
    if (!this.tape?.ready || !this.world) return;
    const w = this.world;
    const cfg = { ...(w.tape ?? {}), ...(this.phase?.tape ?? {}) };
    this.tape.configure(cfg, { bpm: this.transport.bpm, meter: w.tempo.meter, key: w.key, scale: w.scale });
  }

  get now() {
    return (this.transport.now() - this.t0) / 1000;
  }

  log(text, kind = 'info') {
    const entry = { t: this.running ? this.now : 0, text, kind };
    this.events.push(entry);
    if (this.events.length > 300) this.events.shift();
    this.emit('log', entry);
  }

  dur(v) {
    return parseDuration(v, this.transport.bpm, this.transport.beatsPerBar);
  }

  start({ phase = 0 } = {}) {
    if (!this.world) throw new Error('No world loaded');
    const w = this.world;
    this.transport.stop();
    this.transport.beatsPerBar = w.tempo.meter;
    this.transport.setTempo(w.tempo.bpm);
    this.running = true;
    this.t0 = this.transport.now();
    this.lastTick = this.t0;
    this.rig.blooper.generation = 0;
    // Starting state: world start + first phase state, applied immediately.
    this.rig.applyState(w.start, { source: 'start' });
    const firstPhase = typeof phase === 'string' ? Math.max(0, w.phases.findIndex((p) => p.id === phase)) : phase;
    this.rig.applyState(w.phases[firstPhase]?.state ?? {}, { source: 'start' });
    const tmp = w.phases[firstPhase]?.tmpPreset ?? w.rig.tmpPreset;
    if (tmp != null) this.recallTmp(tmp);
    this.rig.resendAll();
    this.globalInstances = this._build(w.behaviors);
    if (w.tape?.fresh && this.tape?.ready) this.tape.clear();
    this.transport.start();
    this.log(`World started: ${w.title}`, 'phase');
    this.emit('start', w);
    this._enterPhase(firstPhase, { immediate: true });
  }

  stop() {
    if (!this.running) return;
    for (const inst of [...this.instances, ...this.globalInstances]) inst.stop?.();
    this.running = false;
    this.transport.stop();
    this.invitation = null;
    this.log('World stopped.', 'phase');
    this.emit('stop');
  }

  // ---------------------------------------------------------------- phases

  _build(defs) {
    const ctx = this.behaviorContext();
    const out = [];
    for (const def of defs) {
      try {
        const inst = createBehavior(def, ctx);
        inst.enabled = def.enabled !== false;
        inst.weight = 0;
        inst.base = inst.target ? Number(this.rig.get(inst.target)) || 0 : 0;
        inst.active = false;
        inst.whenFn = def.when ? compile(def.when) : null;
        out.push(inst);
      } catch (e) {
        this.log(`Couldn't start behavior ${def.id}: ${e.message}`, 'warn');
      }
    }
    return out;
  }

  _enterPhase(index, { immediate = false } = {}) {
    const w = this.world;
    for (const inst of this.instances) inst.stop?.();
    this.phaseIndex = index;
    const base = w.phases[index];
    let phase = base;
    // In forever mode, revisited phases are nudged so they never repeat exactly.
    if (this.cycleCount > 0 && w.forever?.mutate) phase = this._mutatePhase(base, w.forever.mutate);
    this.phase = phase;
    this.phaseStart = this.now;
    this.phaseStartBar = Math.max(0, this.transport.nextBar() - 1);
    if (!immediate) this.rig.applyState(phase.state, { glide: phase.glideSec, source: `phase:${phase.id}` });
    if (phase.tmpPreset != null && !immediate) this.recallTmp(phase.tmpPreset);
    this.instances = this._build(phase.behaviors);
    this.configureTape();
    if (phase.onEnter?.length) this.execute(phase.onEnter);
    this.log(`${phase.title}${phase.text ? ` — ${phase.text}` : ''}`, 'phase');
    this.emit('phase', { index, phase });
    this.seedIndex = -1;
    this.seedState = 'idle';
    if (phase.seeds?.length) this._nextSeed();
  }

  _mutatePhase(phase, amount) {
    const p = deepClone(phase);
    p.lengthSec = phase.lengthSec;
    for (const params of Object.values(p.state ?? {})) {
      for (const [k, v] of Object.entries(params)) {
        if (typeof v === 'number' && v <= 1) params[k] = clamp(v + (this.random() * 2 - 1) * amount);
      }
    }
    for (const b of p.behaviors ?? []) {
      if (b.min != null && b.max != null) {
        const shift = (this.random() * 2 - 1) * amount * 0.5;
        b.min = clamp(Number(b.min) + shift);
        b.max = clamp(Number(b.max) + shift);
      }
    }
    return p;
  }

  nextPhase() {
    const w = this.world;
    let next = this.phaseIndex + 1;
    if (next >= w.phases.length) {
      if (w.forever?.cycle?.length) {
        this.cycleCount++;
        const ids = w.forever.cycle;
        const id = w.forever.shuffle ? ids[Math.floor(this.random() * ids.length)] : ids[(this.cycleCount - 1) % ids.length];
        next = w.phases.findIndex((p) => p.id === id);
        this.log(`The journey continues (cycle ${this.cycleCount + 1}).`, 'phase');
      } else {
        this.log('The world has reached its end. It keeps sounding until you stop it.', 'phase');
        this.emit('end');
        this.phase = { ...this.phase, lengthSec: Infinity };
        return;
      }
    } else if (this.cycleCount > 0 && w.forever?.cycle?.length && !w.forever.cycle.includes(w.phases[next].id)) {
      // Inside a cycle, skip phases that aren't part of it (e.g. gathering).
      this.phaseIndex = next;
      return this.nextPhase();
    }
    this._enterPhase(next);
  }

  gotoPhase(id) {
    const i = this.world.phases.findIndex((p) => p.id === id);
    if (i >= 0) this._enterPhase(i);
  }

  recallTmp(preset) {
    let n = preset;
    if (isLabPresetKey(preset)) {
      const key = preset.slice(4).toUpperCase();
      n = this.labPresets()[key];
      if (!n) {
        this.log(`Tone Master Pro: lab preset ${key} isn't assigned to a preset number yet (Rig → Lab presets).`, 'warn');
        return;
      }
    }
    if (this.rig.tmpPreset(Number(n))) this.log(`Tone Master Pro → preset ${n}${isLabPresetKey(preset) ? ` (${preset})` : ''}`, 'device');
  }

  // ---------------------------------------------------------------- seeds

  get currentSeed() {
    return this.phase?.seeds?.[this.seedIndex] ?? null;
  }

  _nextSeed() {
    this.seedIndex++;
    const seed = this.currentSeed;
    if (!seed) {
      this.seedState = 'done';
      this.emit('seed', null);
      if (this.phase.lengthSec == null) this.pendingPhaseChange = 'next';
      return;
    }
    this.seedState = 'waiting';
    this.emit('seed', { seed, index: this.seedIndex, total: this.phase.seeds.length });
    this.seedShownAt = this.now;
  }

  /** The player is ready to record the current seed. */
  seedReady() {
    const seed = this.currentSeed;
    if (!seed || this.seedState !== 'waiting') return;
    if (seed.record === false || seed.record?.bars === 0) {
      this._nextSeed();
      return;
    }
    const rec = seed.record ?? {};
    const recorder = this.recorderFor(rec);
    const as = rec.as ?? (this.seedIndex === 0 && !this.loops.hasLoop ? 'new' : 'overdub');
    if (recorder === this.loops && this.loops.awaitingManualSave && (as === 'new' || as === 'replace')) {
      // Don't erase a loop the player is still saving by hand.
      this.emit('save-manual', { slot: this.loops.awaitingManualSave, label: 'the last loop' });
      return;
    }
    const plan = recorder.record({ bars: rec.bars ?? 4, as, slot: rec.slot, label: seed.title });
    if (!plan) { this._nextSeed(); return; }
    this.seedState = 'counting';
    this.emit('perform', { music: seed.music, startBar: plan.startBar, bars: rec.bars ?? 4, play: seed.play, label: seed.title });
    const offStart = recorder.on('record-start', () => { this.seedState = 'recording'; offStart(); this.emit('seed-state', this.seedState); });
    const off = recorder.on('record-end', () => {
      off();
      this.seedState = 'done';
      this.log(`Seed captured: ${seed.title}`, 'loop');
      if (this.running) this._nextSeed();
    });
    this.emit('seed-state', this.seedState);
  }

  skipSeed() {
    if (this.seedState === 'waiting') this._nextSeed();
  }

  // ---------------------------------------------------------------- invitations

  invite(id) {
    if (!this.running || this.invitation) return false;
    const w = this.world;
    let inv = id === 'any' ? this._eligibleInvitations(true)[0] : w.invitations.find((i) => i.id === id);
    if (!inv && id === 'any') inv = this._genericInvitation();
    if (!inv) return false;
    this.invitation = { ...inv, shownAt: this.now };
    this.invitationState.set(inv.id, { lastShown: this.now });
    this.log(`Invitation: ${inv.title ?? inv.text}`, 'invite');
    this.emit('invite', this.invitation);
    return true;
  }

  _genericInvitation() {
    const w = this.world;
    const scale = w.scale ? `${w.key ?? ''} ${w.scale}`.trim() : w.key ? `${w.key} major pentatonic` : 'A minor pentatonic';
    return {
      id: 'generic',
      title: 'Add something new',
      text: `Play a slow, simple phrase in ${scale}. Leave space between notes; Sonora will weave it into the loop.`,
      music: { scale },
      record: { bars: 4, as: 'overdub' },
      cooldownSec: 120,
      timeoutSec: 60,
    };
  }

  _eligibleInvitations(ignoreTiming = false) {
    const w = this.world;
    const out = [];
    for (const inv of w.invitations) {
      const st = this.invitationState.get(inv.id);
      if (st && this.now - st.lastShown < inv.cooldownSec) continue;
      if (!ignoreTiming) {
        if (inv.phase && inv.phase !== this.phase?.id) continue;
        let due = false;
        if (inv.when) due = !!compile(inv.when)(this.exprContext());
        if (inv.everySec) due = due || this.now - (st?.lastShown ?? 0) >= inv.everySec;
        if (!due) continue;
      }
      out.push(inv);
    }
    return out;
  }

  acceptInvitation() {
    const inv = this.invitation;
    if (!inv) return;
    this.invitation = null;
    if (inv.record) {
      const plan = this.recorderFor(inv.record).record({ bars: inv.record.bars, as: inv.record.as, slot: inv.record.slot, label: inv.title ?? 'Invitation' });
      if (plan) this.emit('perform', { music: inv.music, startBar: plan.startBar, bars: inv.record.bars, play: inv.play, label: inv.title });
    }
    this.log(`You accepted: ${inv.title ?? 'invitation'}`, 'invite');
    this.emit('invite', null);
  }

  declineInvitation() {
    if (!this.invitation) return;
    this.log('Invitation passed.', 'invite');
    this.invitation = null;
    this.emit('invite', null);
  }

  // ---------------------------------------------------------------- actions

  execute(actions, { when } = {}) {
    for (const a of actions ?? []) {
      try { this._executeOne(a, when); } catch (e) { this.log(`Action failed: ${e.message}`, 'warn'); }
    }
  }

  _executeOne(a, when) {
    const L = this.loops;
    if (a.set) {
      const glide = this.dur(a.glide ?? 0) ?? 0;
      for (const [k, v] of Object.entries(a.set)) this.rig.set(k, v, { glide, source: 'rule' });
    } else if (a.blooper) {
      const bars = a.bars;
      switch (a.blooper) {
        case 'record': L.record({ bars: bars ?? 4, as: a.as ?? 'new', slot: a.slot, label: a.label, countIn: a.countIn !== false }); break;
        case 'overdub': if (bars) L.record({ bars, as: 'overdub', label: a.label, countIn: false }); else this.rig.action('blooper', 'overdub', { when }); break;
        case 'recall': this.transport.onNextBar(({ when: w }) => L.recall(a.slot, w)); break;
        case 'save': L.save(a.slot, a.label, when); break;
        case 'mutate': L.mutate(a); break;
        case 'renew': L.renew(a); break;
        case 'resample': L.resample(a); break;
        default: this.transport.onNextBar(({ when: w }) => this.rig.action('blooper', a.blooper, { when: w }));
      }
    } else if (a.mood) {
      if (a.mood === 'capture') L.moodCapture({ when });
      else if (a.mood === 'preset') this.rig.moodPreset(a.preset ?? 0, { when });
    } else if (a.tmp) {
      if (a.tmp.preset != null) this.recallTmp(a.tmp.preset);
      if (a.tmp.scene != null) this.rig.set('tmp.scene', String(a.tmp.scene), { force: true });
      if (a.tmp.next) this.rig.action('tmp', 'nextSong', { when });
    } else if (a.tape) {
      if (a.tape === 'record') this.tapeRec.record({ bars: a.bars ?? 4, label: a.label ?? 'Tape recording', countIn: a.countIn !== false });
      else if (!this.tape?.ready) this.log(`Living tape isn't running yet (turn sound on); skipped "${a.tape}".`, 'warn');
      else this.tape.action(a.tape);
    } else if (a.phase) {
      if (a.phase === 'next') this.pendingPhaseChange = 'next';
      else this.pendingPhaseChange = a.phase;
    } else if (a.invite) {
      this.invite(a.invite);
    } else if (a.message) {
      this.log(a.message, 'message');
      this.emit('message', a.message);
    } else if (a.tempo) {
      this.transport.setTempo(a.tempo);
      this.log(`Tempo → ${this.transport.bpm} BPM`, 'device');
    } else if (a.enable || a.disable) {
      const id = a.enable ?? a.disable;
      for (const inst of [...this.instances, ...this.globalInstances]) if (inst.id === id) inst.enabled = !!a.enable;
    } else if (a.snapshot) {
      this.emit('snapshot', { name: a.snapshot, state: this.rig.snapshot() });
    }
  }

  // ---------------------------------------------------------------- context

  behaviorContext() {
    return {
      rig: this.rig,
      seed: this.world?.seed ?? 1,
      dur: (v) => this.dur(v),
      metric: (name) => this.metric(name),
      random: () => this.random(),
      novelty: this.novelty,
      loops: this.loops,
      when: (expr) => !!compile(expr)(this.exprContext()),
      log: (t, k) => this.log(t, k),
    };
  }

  metric(name) {
    const m = this.metrics;
    switch (name) {
      case 'seconds': return this.now;
      case 'minutes': return this.now / 60;
      case 'phaseMinutes': return (this.now - this.phaseStart) / 60;
      case 'phaseSeconds': return this.now - this.phaseStart;
      case 'bar': return Math.floor(this.transport.barPosition());
      case 'phaseBar': return Math.floor(this.transport.barPosition()) - this.phaseStartBar;
      case 'phase': return this.phase?.id ?? '';
      case 'phaseIndex': return this.phaseIndex;
      case 'cycle': return this.cycleCount;
      case 'vitality': return this.homeostat?.vitality ?? 0;
      case 'stagnation': return this.novelty?.stagnation() ?? 0;
      case 'bpm': return this.transport.bpm;
      case 'blooper.layers': return this.rig.blooper.layers;
      case 'blooper.generation': return this.loops?.generation ?? 0;
      case 'blooper.state': return this.rig.blooper.state;
      case 'blooper.saved': return this.loops?.saved.size ?? 0;
      case 'invited': return this.invitation ? 1 : 0;
      case 'tape.voices': return this.tape?.ready ? this.tape.eco.stats().voices : 0;
      case 'tape.fragments': return this.tape?.ready ? this.tape.eco.garden.size : 0;
      case 'tape.generation': return this.tape?.ready ? this.tape.eco.stats().generation : 0;
      case 'tape.activity': return m.tapeActivity ?? 0;
      case 'intensity': return m.intensity ?? 0;
      case 'level': return m.level ?? 0;
      case 'silence': return m.listening ? (m.silence ?? 0) : (this.transport.now() - (this.lastPlayerMs ?? this.t0)) / 1000;
      case 'density': return m.density ?? 0;
      case 'brightness': return m.brightness ?? 0;
      case 'pitch': return m.pitch ?? 0;
      case 'playing': return m.playing ? 1 : 0;
      case 'outputLevel': return m.outputLevel ?? 0;
      case 'listening': return m.listening ? 1 : 0;
      default: {
        const v = this.rig.get(name);
        return v === undefined ? 0 : v;
      }
    }
  }

  exprContext() {
    return { get: (n) => this.metric(n), random: () => this.random() };
  }

  // ---------------------------------------------------------------- time

  /** Called ~10 times per second. */
  tick() {
    if (!this.running) return;
    const nowMs = this.transport.now();
    const dt = Math.min(1, (nowMs - this.lastTick) / 1000);
    this.lastTick = nowMs;
    const t = this.now;
    const ctx = this.exprContext();

    // Continuous behaviors.
    for (const inst of [...this.globalInstances, ...this.instances]) {
      const active = inst.enabled && (!inst.whenFn || !!inst.whenFn(ctx));
      if (active && !inst.active) {
        inst.active = true;
        inst.weight = 0;
        if (inst.target) inst.base = Number(this.rig.get(inst.target)) || 0;
      } else if (!active && inst.active) {
        inst.active = false;
      }
      if (!inst.active) continue;
      inst.tick?.(t, dt);
      if (inst.value) {
        inst.weight = Math.min(1, inst.weight + dt / FADE_SEC);
        const v = inst.value(t, dt);
        if (Number.isFinite(v)) this.rig.set(inst.target, lerp(inst.base, v, inst.weight), { source: inst.id });
      }
    }

    // Rules.
    const rules = [...(this.world.rules ?? []), ...(this.phase?.rules ?? [])];
    for (const r of rules) {
      const st = this.ruleState.get(r.id) ?? { since: null, last: -Infinity, fired: 0 };
      const ok = !!compile(r.when)(ctx);
      if (!ok) st.since = null;
      else {
        st.since ??= t;
        const held = t - st.since >= r.holdSec;
        const cooled = t - st.last >= r.cooldownSec;
        if (held && cooled && !(r.once && st.fired)) {
          st.last = t;
          if (r.chance == null || this.random() < r.chance) {
            st.fired++;
            if (r.say) this.log(r.say, 'rule');
            this.execute(r.do);
          }
        }
      }
      this.ruleState.set(r.id, st);
    }

    // Invitations (not while gathering seeds or recording).
    if (!this.invitation && this.seedState !== 'waiting' && this.seedState !== 'counting' && this.seedState !== 'recording' && !this.recording) {
      const due = this._eligibleInvitations();
      if (due.length) this.invite(due[0].id);
    } else if (this.invitation && t - this.invitation.shownAt > (this.invitation.timeoutSec ?? 45)) {
      this.declineInvitation();
    }

    // Simulator autopilot: accept seeds and invitations by itself.
    if (this.autoSeeds) {
      if (this.seedState === 'waiting' && t - (this.seedShownAt ?? 0) > 2) this.seedReady();
      if (this.invitation && t - this.invitation.shownAt > 3) this.acceptInvitation();
    }

    // Homeostat.
    const vitality = estimateVitality(this.rig, this.metrics);
    const gathering = this.seedState === 'waiting' || this.seedState === 'counting' || this.seedState === 'recording';
    this.homeostat.update(t, vitality, { paused: gathering || this.recording || t < 20 });

    // Novelty memory sample every 10 s.
    if (t - this.lastNoveltySample > 10) {
      this.lastNoveltySample = t;
      const snap = {};
      for (const d of ['mood', 'blooper', 'tmp', 'tape']) {
        for (const spec of this.rig.devices[d].profile.params) if (spec.kind === 'knob') snap[`${d}.${spec.id}`] = this.rig.get(`${d}.${spec.id}`);
      }
      this.novelty.remember(snap, t);
    }

    this.rig.update();
    this.emit('tick', t);
  }

  _onBar({ bar, when }) {
    if (!this.running || !this.world) return;
    for (const inst of [...this.globalInstances, ...this.instances]) {
      if (inst.enabled && inst.onBar && (!inst.whenFn || inst.whenFn(this.exprContext()))) inst.onBar(bar, when);
    }
    if (this.pendingPhaseChange) {
      const target = this.pendingPhaseChange;
      this.pendingPhaseChange = null;
      if (target === 'next') this.nextPhase(); else this.gotoPhase(target);
      return;
    }
    const len = this.phase?.lengthSec;
    if (Number.isFinite(len) && this.now - this.phaseStart >= len && !this.recording && this.seedState !== 'recording' && this.seedState !== 'counting') {
      this.nextPhase();
    }
    this.emit('bar', { bar, when });
  }

  status() {
    return {
      running: this.running,
      world: this.world,
      phase: this.phase,
      phaseIndex: this.phaseIndex,
      elapsed: this.running ? this.now : 0,
      phaseElapsed: this.running ? this.now - this.phaseStart : 0,
      seed: this.currentSeed,
      seedIndex: this.seedIndex,
      seedState: this.seedState,
      invitation: this.invitation,
      vitality: this.homeostat?.vitality ?? 0,
      generation: this.loops?.generation ?? 0,
      cycle: this.cycleCount,
      behaviors: [...(this.globalInstances ?? []), ...(this.instances ?? [])].map((i) => ({ id: i.id, type: i.type, target: i.target, active: i.active, label: i.def.label })),
    };
  }
}
