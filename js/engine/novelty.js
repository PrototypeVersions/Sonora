// Novelty memory: remembers where the rig has been so exploration keeps
// finding new territory instead of circling back to the same few sounds.
//
// States are points in a space of normalized knob values. A candidate's novelty
// is its distance to the nearest remembered point. `choose` samples candidates
// inside a region and picks the most novel one that is still a musical step away
// from the current sound (not a jump across the whole space).

import { rng } from '../core/util.js';

export class NoveltyMemory {
  constructor({ capacity = 240, seed = 7 } = {}) {
    this.capacity = capacity;
    this.points = []; // { keys, vec, t }
    this.random = rng(seed);
  }

  remember(state, t = 0) {
    const keys = Object.keys(state).sort();
    const vec = keys.map((k) => Number(state[k]) || 0);
    this.points.push({ keys, vec, t });
    if (this.points.length > this.capacity) this.points.shift();
  }

  /** Distance (0..1) to the nearest remembered point over the given keys. */
  novelty(state) {
    const keys = Object.keys(state);
    if (!keys.length) return 1;
    let best = Infinity;
    for (const p of this.points) {
      let sum = 0;
      let n = 0;
      for (const k of keys) {
        const i = p.keys.indexOf(k);
        if (i < 0) continue;
        const d = (Number(state[k]) || 0) - p.vec[i];
        sum += d * d;
        n++;
      }
      if (!n) continue;
      best = Math.min(best, Math.sqrt(sum / n));
    }
    return best === Infinity ? 1 : Math.min(1, best * 2);
  }

  /**
   * Pick a new point. region: { path: [min, max] }. current: { path: value }.
   * maxStep limits how far one move may go (0..1, per-dimension RMS).
   */
  choose(region, current, { candidates = 24, maxStep = 0.35, bias = 0.7 } = {}) {
    const keys = Object.keys(region);
    let best = null;
    for (let i = 0; i < candidates; i++) {
      const cand = {};
      for (const k of keys) {
        const [lo, hi] = region[k];
        cand[k] = lo + (hi - lo) * this.random();
      }
      let step = 0;
      for (const k of keys) step += ((cand[k] - (current[k] ?? cand[k])) ** 2);
      step = Math.sqrt(step / keys.length);
      if (step > maxStep) {
        // Pull the candidate toward the current point so the move stays musical.
        const f = maxStep / step;
        for (const k of keys) cand[k] = (current[k] ?? cand[k]) + (cand[k] - (current[k] ?? cand[k])) * f;
        step = maxStep;
      }
      const score = this.novelty(cand) * bias + (step / maxStep) * (1 - bias) * 0.3 + this.random() * 0.05;
      if (!best || score > best.score) best = { cand, score };
    }
    return best?.cand ?? {};
  }

  /** Repetitiveness of the recent past: 0 = always new, 1 = stuck in one place. */
  stagnation(windowSize = 12) {
    const recent = this.points.slice(-windowSize);
    if (recent.length < 3) return 0;
    let total = 0;
    let count = 0;
    for (let i = 1; i < recent.length; i++) {
      const a = recent[i - 1];
      const b = recent[i];
      let sum = 0;
      let n = 0;
      for (let j = 0; j < a.keys.length; j++) {
        const k = b.keys.indexOf(a.keys[j]);
        if (k < 0) continue;
        sum += (a.vec[j] - b.vec[k]) ** 2;
        n++;
      }
      if (n) { total += Math.sqrt(sum / n); count++; }
    }
    const movement = count ? total / count : 0;
    return Math.max(0, Math.min(1, 1 - movement * 8));
  }
}
