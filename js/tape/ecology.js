// The phrase ecology: the logic of the living tape, with no audio code.
//
// Every harvested phrase is a *fragment* in the garden. A fragment that is
// playing is a *voice*: it is born quietly, flourishes while it suits the
// harmony of the current *season*, and withers when it no longer fits or has
// lived long enough. Strong voices have *offspring*: transformed copies
// (reversed, an octave down, stretched, smeared into a cloud, sliced) that join
// the garden as a new generation. Seasons move through chords, so different
// fragments come forward at different times and the whole stays harmonically
// coherent without anyone choosing what plays.
//
// step() returns events; the audio engine (tape.js) acts on them.

import { cosine, chordTemplate, keyTemplate, estimateKey, parseDegree, diatonic, unit, NOTE_NAMES } from './analysis.js';

const DEFAULTS = {
  capacity: 6, // most voices alive at once
  maturity: 40, // seconds before a voice can have offspring
  lifespan: 150, // seconds a voice lives before it starts to tire
  gardenSize: 36, // fragments kept
  seasonEvery: 32, // seconds per season (overridden in bars by worlds)
  progression: 'drift', // or a list such as ['I', 'vi', 'IV', 'V']
  key: 'auto', // or { root, mode }
  transforms: { reverse: 1, octaveDown: 1, stretch: 1.2, smear: 0.7, slice: 0.8, octaveUp: 0.25 },
};

export class Ecology {
  constructor({ random = Math.random, config = {} } = {}) {
    this.random = random;
    this.config = { ...DEFAULTS, ...config, transforms: { ...DEFAULTS.transforms, ...(config.transforms ?? {}) } };
    this.garden = new Map();
    this.voices = new Map();
    this.nextId = 1;
    this.t = 0;
    this.nextSpawnAt = 2;
    this.nextSeasonAt = 0; // announce the first season as soon as there is material
    this.seasonIndex = -1;
    this.keyChroma = new Float32Array(12);
    this.key = typeof this.config.key === 'object' ? this.config.key : { root: 9, mode: 'minor', strength: 0 };
    this.chord = this._firstChord();
    this.births = 0;
  }

  configure(config = {}) {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const prev = { key: this.config.key, progression: this.config.progression };
    this.config = { ...this.config, ...config, transforms: { ...this.config.transforms, ...(config.transforms ?? {}) } };
    if (config.key && typeof config.key === 'object') this.key = { ...config.key };
    const changed = (config.progression !== undefined && !same(config.progression, prev.progression)) || (config.key !== undefined && !same(config.key, prev.key));
    if (changed) {
      this.chord = this._firstChord();
      this.seasonIndex = -1;
      this.nextSeasonAt = this.t; // move to the new harmony at the next step
    }
  }

  // ------------------------------------------------------------ garden

  /** Add a fragment: { seconds, chroma[12], centroid, score, generation?, parent?, transform?, label? } */
  addFragment(f) {
    const id = f.id ?? `f${this.nextId++}`;
    const frag = { generation: 0, score: 0.5, plays: 0, lastPlayed: -Infinity, born: this.t, ...f, id, chroma: unit(f.chroma ?? new Array(12).fill(1)) };
    this.garden.set(id, frag);
    if (frag.generation === 0) {
      for (let i = 0; i < 12; i++) this.keyChroma[i] += frag.chroma[i] * (frag.weight ?? 1);
      if (this.config.key === 'auto') {
        const k = estimateKey(this.keyChroma);
        if (k.strength > 0.6 && (k.root !== this.key.root || k.mode !== this.key.mode)) {
          this.key = k;
          this.seasonIndex = -1;
          this.nextSeasonAt = this.t;
        }
      }
    }
    this._prune();
    return frag;
  }

  _prune() {
    const max = this.config.gardenSize;
    if (this.garden.size <= max) return [];
    const playing = new Set([...this.voices.values()].map((v) => v.fragId));
    const ranked = [...this.garden.values()]
      .filter((f) => !playing.has(f.id))
      .map((f) => ({ f, keep: f.score + (f.generation === 0 ? 0.4 : 0) + Math.exp(-(this.t - f.born) / 600) * 0.3 }))
      .sort((a, b) => a.keep - b.keep);
    const removed = [];
    while (this.garden.size > max && ranked.length) {
      const { f } = ranked.shift();
      this.garden.delete(f.id);
      removed.push(f.id);
    }
    this.lastPruned = removed;
    return removed;
  }

  // ------------------------------------------------------------ harmony

  _firstChord() {
    const list = this.config.progression;
    if (Array.isArray(list) && list.length) return parseDegree(list[0], this.key.root, this.key.mode) ?? diatonic(this.key.root, this.key.mode)[0];
    return diatonic(this.key.root, this.key.mode)[0];
  }

  _nextChord() {
    const list = this.config.progression;
    if (Array.isArray(list) && list.length) {
      this.seasonIndex = (this.seasonIndex + 1) % list.length;
      return parseDegree(list[this.seasonIndex], this.key.root, this.key.mode) ?? this.chord;
    }
    // Drift: wander through the key's chords, favouring close neighbours and
    // returning home often enough to feel grounded.
    const chords = diatonic(this.key.root, this.key.mode);
    const cur = this.chord;
    const weights = chords.map((c, i) => {
      if (cur && c.root === cur.root) return 0.05;
      const d = (c.root - (cur?.root ?? 0) + 12) % 12;
      const pos = (d * 7) % 12; // distance around the circle of fifths
      const near = 1 / (1 + Math.min(pos, 12 - pos));
      const home = i === 0 ? 0.9 : i === 4 || i === 3 ? 0.6 : i === 5 ? 0.5 : 0.25;
      return near * 0.5 + home;
    });
    const total = weights.reduce((a, b) => a + b, 0);
    let x = this.random() * total;
    for (let i = 0; i < chords.length; i++) {
      x -= weights[i];
      if (x <= 0) { this.seasonIndex = i; return chords[i]; }
    }
    return chords[0];
  }

  /** How well a fragment suits the current season (0..1). */
  fitness(frag) {
    const chord = chordTemplate(this.chord.root, this.chord.quality);
    const key = keyTemplate(this.key.root, this.key.mode);
    return Math.max(0, cosine(frag.chroma, chord) * 0.6 + cosine(frag.chroma, key) * 0.4);
  }

  get seasonName() {
    return `${this.chord?.name ?? '?'} in ${NOTE_NAMES[this.key.root]} ${this.key.mode}`;
  }

  // ------------------------------------------------------------ life

  /**
   * Advance the ecology. params: { density 0..1, mutation 0..1 }.
   * Returns events: spawn, wither, kill, reproduce, season.
   */
  step(dt, params = {}) {
    this.t += dt;
    const t = this.t;
    const events = [];
    const density = params.density ?? 0.5;
    const mutation = params.mutation ?? 0.4;
    const cfg = this.config;

    if (t >= this.nextSeasonAt && this.garden.size) {
      this.chord = this.seasonIndex < 0 ? this._firstChord() : this._nextChord();
      if (this.seasonIndex < 0) this.seasonIndex = 0;
      this.nextSeasonAt = t + cfg.seasonEvery;
      events.push({ type: 'season', chord: this.chord, key: this.key, name: this.seasonName });
    }

    // Living voices: energy follows fitness, crowding and age.
    const living = [...this.voices.values()];
    for (const v of living) {
      const frag = this.garden.get(v.fragId);
      if (!frag) { this.voices.delete(v.id); events.push({ type: 'kill', voice: v }); continue; }
      v.age += dt;
      const fit = this.fitness(frag);
      let crowd = 0;
      for (const o of living) {
        if (o === v || o.stage === 'withering') continue;
        const of = this.garden.get(o.fragId);
        if (of && Math.abs(Math.log2((of.centroid || 800) / (frag.centroid || 800))) < 0.35) crowd += 0.08;
      }
      const tired = v.age > cfg.lifespan ? (v.age - cfg.lifespan) / cfg.lifespan : 0;
      v.fitness = fit;
      if (v.stage !== 'withering') {
        v.energy += dt * ((fit - 0.42) * 0.09 - crowd * 0.05 - tired * 0.03);
        v.energy = Math.max(0, Math.min(1, v.energy));
        if (v.stage === 'sprouting' && v.age > v.sproutTime) v.stage = 'flourishing';
        if (v.energy < 0.12 && v.age > v.sproutTime) {
          v.stage = 'withering';
          v.witherAt = t;
          events.push({ type: 'wither', voice: v });
        }
      } else if (t - v.witherAt > v.fadeTime) {
        this.voices.delete(v.id);
        events.push({ type: 'kill', voice: v });
        continue;
      }
      // Offspring.
      if (v.stage === 'flourishing' && v.energy > 0.7 && v.age > cfg.maturity && t - (v.lastBirth ?? -Infinity) > cfg.maturity) {
        if (this.random() < mutation * dt / 25) {
          v.lastBirth = t;
          const transform = this._pickTransform(frag);
          if (transform) events.push({ type: 'reproduce', voice: v, fragment: frag, transform });
        }
      }
    }

    // Population: keep the number of voices near the target.
    const active = [...this.voices.values()].filter((v) => v.stage !== 'withering');
    const target = Math.max(1, Math.round(1 + density * (cfg.capacity - 1)));
    if (active.length < target && t >= this.nextSpawnAt && this.garden.size) {
      const frag = this._chooseFragment();
      if (frag) {
        const v = this._spawn(frag);
        events.push({ type: 'spawn', voice: v, fragment: frag });
      }
      this.nextSpawnAt = t + 3 + this.random() * 7 * (1.2 - density);
    } else if (active.length > target) {
      const weakest = active.sort((a, b) => a.energy - b.energy)[0];
      if (weakest && weakest.age > weakest.sproutTime) {
        weakest.stage = 'withering';
        weakest.witherAt = t;
        events.push({ type: 'wither', voice: weakest });
      }
    }
    return events;
  }

  _chooseFragment() {
    const playing = new Set([...this.voices.values()].map((v) => v.fragId));
    const cands = [...this.garden.values()].filter((f) => !playing.has(f.id));
    if (!cands.length) return null;
    const weights = cands.map((f) => {
      const fresh = 1 - Math.exp(-(this.t - f.lastPlayed) / 45);
      return Math.pow(this.fitness(f) + 0.05, 2) * (0.3 + fresh) * (0.4 + f.score);
    });
    const total = weights.reduce((a, b) => a + b, 0);
    let x = this.random() * total;
    for (let i = 0; i < cands.length; i++) {
      x -= weights[i];
      if (x <= 0) return cands[i];
    }
    return cands[cands.length - 1];
  }

  _spawn(frag) {
    frag.plays++;
    frag.lastPlayed = this.t;
    const v = {
      id: `v${this.nextId++}`,
      fragId: frag.id,
      energy: 0.45,
      stage: 'sprouting',
      age: 0,
      sproutTime: 5 + this.random() * 10,
      fadeTime: 8 + this.random() * 14,
      pan: (this.random() * 2 - 1) * 0.7,
      fitness: this.fitness(frag),
    };
    this.voices.set(v.id, v);
    return v;
  }

  _pickTransform(frag) {
    const w = this.config.transforms;
    const opts = Object.entries(w).filter(([type, weight]) => {
      if (weight <= 0) return false;
      if (type === 'octaveUp' && (frag.centroid ?? 0) > 1800) return false;
      if (type === 'octaveDown' && (frag.centroid ?? 2000) < 250) return false;
      if (type === 'slice' && frag.seconds < 3) return false;
      if ((type === 'stretch' || type === 'smear') && frag.seconds > 12) return false;
      return true;
    });
    if (!opts.length) return null;
    const total = opts.reduce((a, [, x]) => a + x, 0);
    let x = this.random() * total;
    let type = opts[0][0];
    for (const [k, wt] of opts) { x -= wt; if (x <= 0) { type = k; break; } }
    switch (type) {
      case 'stretch': return { type, factor: [1.5, 2, 3][Math.floor(this.random() * 3)] };
      case 'smear': return { type, factor: 3 + this.random() * 3 };
      case 'slice': {
        const len = 0.25 + this.random() * 0.25;
        return { type, from: this.random() * (1 - len), length: len };
      }
      default: return { type };
    }
  }

  /** Force a fragment to play now (used by "bloom" and by worlds). */
  bloom(n = 1) {
    const events = [];
    for (let i = 0; i < n; i++) {
      const f = this._chooseFragment();
      if (!f) break;
      events.push({ type: 'spawn', voice: this._spawn(f), fragment: f });
    }
    return events;
  }

  /** Play one particular fragment now (a fresh recording, or a hand pick). */
  bloomFragment(id) {
    const f = this.garden.get(id);
    if (!f) return [];
    return [{ type: 'spawn', voice: this._spawn(f), fragment: f }];
  }

  /** Wither the weakest voices. */
  thin(n = 1) {
    const events = [];
    const active = [...this.voices.values()].filter((v) => v.stage !== 'withering').sort((a, b) => a.energy - b.energy);
    for (const v of active.slice(0, n)) {
      v.stage = 'withering';
      v.witherAt = this.t;
      events.push({ type: 'wither', voice: v });
    }
    return events;
  }

  /** Ask the strongest voice for offspring now. */
  rebirth() {
    const best = [...this.voices.values()].filter((v) => v.stage !== 'withering').sort((a, b) => b.energy - a.energy)[0];
    if (!best) return [];
    const frag = this.garden.get(best.fragId);
    const transform = frag && this._pickTransform(frag);
    best.lastBirth = this.t;
    return transform ? [{ type: 'reproduce', voice: best, fragment: frag, transform }] : [];
  }

  stats() {
    let maxGen = 0;
    for (const f of this.garden.values()) maxGen = Math.max(maxGen, f.generation);
    return {
      fragments: this.garden.size,
      voices: [...this.voices.values()].filter((v) => v.stage !== 'withering').length,
      generation: maxGen,
      season: this.seasonName,
      chord: this.chord?.name,
    };
  }
}
