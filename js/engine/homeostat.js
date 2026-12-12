// The homeostat keeps a world alive: it watches an estimate of how much sound
// the rig is making and steps in, gently and in escalating stages, when the
// music thins toward silence or piles up into mush. This is what lets a world
// run for an hour without fading out or collapsing.

import { clamp } from '../core/util.js';

/**
 * Estimate rig activity (0..1) from the settings Sonora has sent, blended with
 * a measured output level when listening is available.
 */
export function estimateVitality(rig, metrics = {}) {
  const v = (p) => Number(rig.get(p)) || 0;
  const b = rig.blooper;
  const loopAlive = (b.state === 'playing' || b.state === 'overdubbing') && b.layers > 0 ? 1 : 0;
  const blooper = loopAlive * Math.pow(v('blooper.volume'), 1.2) * clamp(0.35 + v('blooper.layers') * 0.65) * (1 - 0.35 * v('blooper.stability'));
  const ch = rig.get('mood.channels');
  const wetOn = ch === 'both' || ch === 'wet' ? 1 : 0;
  const loopOn = ch === 'both' || ch === 'loop' ? 1 : 0;
  // The MOOD needs something to process: the loop, the player, or its own micro-loop.
  const source = clamp(blooper + (metrics.playing ? 0.6 : 0) + loopOn * 0.4);
  const mood = v('mood.mix') * (wetOn * 0.55 + loopOn * 0.45) * source;
  const playing = metrics.playing ? clamp(0.25 + (metrics.intensity ?? 0) * 0.5) : 0;
  const tape = clamp(metrics.tapeActivity ?? 0);
  const model = clamp(blooper * 0.6 + mood * 0.5 + playing * 0.4 + tape * 0.5);
  if (metrics.outputLevel != null && metrics.outputMeasured) return clamp(model * 0.4 + metrics.outputLevel * 0.6);
  return model;
}

export class Homeostat {
  constructor(config, { act, log }) {
    this.config = config;
    this.act = act; // (actions[]) => void
    this.log = log ?? (() => {});
    this.belowSince = null;
    this.aboveSince = null;
    this.stage = 0;
    this.lastIntervention = -Infinity;
    this.vitality = 0.5;
  }

  /**
   * t: seconds since start. vitality: 0..1. Returns the intervention made, if any.
   * Skips while the player is recording or the world is gathering.
   */
  update(t, vitality, { paused = false } = {}) {
    this.vitality = this.vitality * 0.9 + vitality * 0.1;
    const c = this.config;
    if (!c.enabled || paused) { this.belowSince = this.aboveSince = null; return null; }
    const patience = c.patienceSec;
    if (t - this.lastIntervention < patience) return null;
    if (this.vitality < c.floor) {
      this.aboveSince = null;
      this.belowSince ??= t;
      if (t - this.belowSince >= patience) {
        this.lastIntervention = t;
        this.belowSince = null;
        return this._quiet();
      }
    } else if (this.vitality > c.ceiling) {
      this.belowSince = null;
      this.aboveSince ??= t;
      if (t - this.aboveSince >= patience) {
        this.lastIntervention = t;
        this.aboveSince = null;
        return this._loud();
      }
    } else {
      this.belowSince = this.aboveSince = null;
      if (this.stage > 0 && t - this.lastIntervention > patience * 4) this.stage = 0;
    }
    return null;
  }

  _quiet() {
    if (this.config.quiet.length) {
      this.log('Things are getting very quiet; following the world’s own plan.', 'homeostat');
      this.act(this.config.quiet);
      return 'world';
    }
    const stage = this.stage++;
    const plans = [
      { msg: 'Getting quiet: bringing the loop and the MOOD forward.', actions: [
        { blooper: 'play' },
        { set: { 'blooper.volume': 0.8, 'mood.mix': 0.55, 'blooper.layers': 1 }, glide: '6s' },
      ] },
      { msg: 'Still quiet: waking the MOOD micro-looper.', actions: [
        { set: { 'mood.channels': 'both', 'mood.routing': 'both' } },
        { blooper: 'renew' },
      ] },
      { msg: 'The world needs new life: inviting you to play.', actions: [{ invite: 'any' }] },
    ];
    const plan = plans[Math.min(stage, plans.length - 1)];
    this.log(plan.msg, 'homeostat');
    this.act(plan.actions);
    return `quiet-${stage}`;
  }

  _loud() {
    if (this.config.loud.length) {
      this.log('Things are piling up; following the world’s own plan.', 'homeostat');
      this.act(this.config.loud);
      return 'world';
    }
    this.log('Thick and crowded: thinning the layers and the wet signal.', 'homeostat');
    this.act([{ set: { 'mood.mix': 0.35, 'blooper.volume': 0.6, 'blooper.layers': 0.7 }, glide: '10s' }]);
    return 'loud';
  }
}
