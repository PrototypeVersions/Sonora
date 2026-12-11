// Behaviors: small processes that each move one part of the rig on their own
// timescale. Many behaviors running at once, at different speeds, is what makes
// a world feel alive rather than scripted.
//
// Every behavior gets a context (see Conductor.behaviorContext):
//   ctx.rig, ctx.now (s since world start), ctx.dur(v), ctx.metric(name),
//   ctx.random(), ctx.noise(seed), ctx.novelty, ctx.loops, ctx.log(text)
//
// Continuous behaviors (drift, breathe, tide, ramp, follow) return a value each
// tick; the conductor fades them in so nothing jumps when they start.

import { clamp, lerp, hashSeed, makeFbm } from '../core/util.js';

const SHAPES = {
  sine: (p) => 0.5 - 0.5 * Math.cos(2 * Math.PI * p),
  triangle: (p) => 1 - Math.abs(2 * (p % 1) - 1),
  saw: (p) => p % 1,
  square: (p) => ((p % 1) < 0.5 ? 0 : 1),
  // Breath: slow rise, quicker fall, short hold at the top.
  breath: (p) => {
    const x = p % 1;
    if (x < 0.55) return 0.5 - 0.5 * Math.cos(Math.PI * (x / 0.55));
    if (x < 0.65) return 1;
    return 0.5 + 0.5 * Math.cos(Math.PI * ((x - 0.65) / 0.35));
  },
};

const CURVES = {
  linear: (t) => t,
  ease: (t) => t * t * (3 - 2 * t),
  in: (t) => t * t,
  out: (t) => 1 - (1 - t) ** 2,
  exp: (t) => (Math.exp(3 * t) - 1) / (Math.exp(3) - 1),
};

const range = (b, fallbackLo = 0, fallbackHi = 1) => [
  Number(b.min ?? fallbackLo),
  Number(b.max ?? fallbackHi),
];

/** Create a behavior instance from its definition. */
export function createBehavior(def, ctx) {
  const factory = FACTORIES[def.type];
  if (!factory) throw new Error(`Unknown behavior type ${def.type}`);
  const b = factory(def, ctx);
  b.def = def;
  b.id = def.id;
  b.type = def.type;
  b.target = def.target ?? null;
  b.continuous = !!b.value;
  return b;
}

const FACTORIES = {
  drift(def, ctx) {
    const [lo, hi] = range(def);
    const speed = Number(def.speed ?? 0.6); // wander cycles per minute
    const fbm = makeFbm(hashSeed(def.id + (def.seed ?? '')) ^ (ctx.seed ?? 0));
    const offset = (hashSeed(def.id) % 1000) / 7;
    return { value: (t) => lerp(lo, hi, clamp((fbm(offset + (t * speed) / 60) - 0.15) / 0.7)) };
  },

  breathe(def, ctx) {
    const [lo, hi] = range(def);
    const period = Math.max(1, ctx.dur(def.period ?? '16 bars') ?? 30);
    const shape = SHAPES[def.shape] ?? SHAPES.sine;
    const phase = Number(def.phase ?? 0);
    return { value: (t) => lerp(lo, hi, shape(t / period + phase)) };
  },

  tide(def, ctx) {
    const [lo, hi] = range(def);
    const period = Math.max(10, ctx.dur(def.period ?? '8m') ?? 480);
    const phase = Number(def.phase ?? 0);
    return { value: (t) => lerp(lo, hi, SHAPES.sine(t / period + phase)) };
  },

  ramp(def, ctx) {
    const over = Math.max(0.1, ctx.dur(def.over ?? '1m') ?? 60);
    const curve = CURVES[def.curve] ?? CURVES.ease;
    let from = null;
    return {
      start(t) { from = def.from != null ? Number(def.from) : Number(ctx.rig.get(def.target)) || 0; this.t0 = t; },
      value: function (t) {
        if (from == null) this.start(t);
        const p = clamp((t - this.t0) / over);
        return lerp(from, Number(def.to ?? 1), curve(p));
      },
    };
  },

  follow(def, ctx) {
    const [lo, hi] = range(def);
    const smooth = Math.max(0.05, ctx.dur(def.smooth ?? '1.5s') ?? 1.5);
    let state = null;
    return {
      value(t, dt) {
        let x = Number(ctx.metric(def.feature)) || 0;
        if (def.feature === 'silence') x = clamp(x / Number(def.scale ?? 10));
        else if (def.feature === 'density') x = clamp(x / Number(def.scale ?? 6));
        else if (def.feature === 'pitch') x = clamp((x - 40) / 50);
        else x = clamp(x);
        if (def.invert) x = 1 - x;
        if (def.curve === 'exp') x = x * x;
        const target = lerp(lo, hi, x);
        const a = 1 - Math.exp(-(dt || 0.1) / smooth);
        state = state == null ? target : state + (target - state) * a;
        return state;
      },
    };
  },

  steps(def, ctx) {
    const every = Math.max(1, Math.round(Number(def.every ?? 8)));
    const values = def.values ?? [];
    let index = -1;
    let dir = 1;
    return {
      onBar(bar, when) {
        if (this.startBar == null) this.startBar = bar;
        if ((bar - this.startBar) % every !== 0) return;
        if (def.chance != null && ctx.random() > Number(def.chance)) return;
        if (def.order === 'random') {
          let next = Math.floor(ctx.random() * values.length);
          if (values.length > 1 && next === index) next = (next + 1) % values.length;
          index = next;
        } else if (def.order === 'pingpong') {
          if (index + dir >= values.length || index + dir < 0) dir = -dir;
          index = Math.max(0, index + dir);
        } else {
          index = (index + 1) % values.length;
        }
        const v = values[index];
        ctx.rig.set(def.target, v, { glide: ctx.dur(def.glide ?? 0) ?? 0, source: def.id, when });
        ctx.log(`${def.label ?? def.target} → ${v}`, 'behavior');
      },
    };
  },

  pulse(def, ctx) {
    const every = Math.max(1, Math.round(Number(def.every ?? 16)));
    const length = Math.max(1, Math.round(Number(def.length ?? 2)));
    let offAt = null;
    return {
      onBar(bar, when) {
        if (this.startBar == null) this.startBar = bar;
        if (offAt != null && bar >= offAt) {
          ctx.rig.set(def.target, def.off ?? false, { glide: ctx.dur(def.glide ?? 0) ?? 0, source: def.id, when });
          offAt = null;
          return;
        }
        if (offAt == null && (bar - this.startBar) % every === 0 && bar !== this.startBar) {
          if (def.chance != null && ctx.random() > Number(def.chance)) return;
          ctx.rig.set(def.target, def.on ?? true, { glide: ctx.dur(def.glide ?? 0) ?? 0, source: def.id, when });
          offAt = bar + length;
          ctx.log(`${def.label ?? def.target} pulse for ${length} bars`, 'behavior');
        }
      },
      stop(when) {
        if (offAt != null) ctx.rig.set(def.target, def.off ?? false, { source: def.id, when });
      },
    };
  },

  wander(def, ctx) {
    const everySec = Math.max(4, ctx.dur(def.every ?? '32 bars') ?? 60);
    const glide = ctx.dur(def.glide ?? everySec * 0.8) ?? everySec * 0.8;
    const region = {};
    for (const t of def.targets) {
      const r = def.region?.[t] ?? [def.min ?? 0, def.max ?? 1];
      region[t] = [Number(r[0]), Number(r[1])];
    }
    let next = 0;
    return {
      tick(t) {
        if (t < next) return;
        if (def.when && !ctx.when(def.when)) { next = t + 2; return; }
        next = t + everySec * (0.8 + ctx.random() * 0.4);
        const current = {};
        for (const k of Object.keys(region)) current[k] = Number(ctx.rig.get(k)) || 0;
        const step = Number(def.step ?? 0.35);
        const target = ctx.novelty.choose(region, current, { maxStep: step });
        for (const [k, v] of Object.entries(target)) ctx.rig.set(k, v, { glide, source: def.id, curve: 'ease' });
        ctx.log(`${def.label ?? 'Wander'}: heading somewhere new (${Object.keys(target).length} settings)`, 'behavior');
      },
    };
  },

  loop(def, ctx) {
    const every = Math.max(1, Math.round(Number(def.every ?? 16)));
    return {
      onBar(bar, when) {
        if (this.startBar == null) { this.startBar = bar; return; }
        if ((bar - this.startBar) % every !== 0) return;
        if (def.chance != null && ctx.random() > Number(def.chance)) return;
        if (ctx.loops.busy) return;
        ctx.loops.runBehavior(def, { bar, when });
      },
    };
  },

  capture(def, ctx) {
    // Ask the MOOD's micro-looper for a fresh fragment by re-engaging its loop
    // channel (CC 103). Whether this re-captures is confirmed in Hardware Lab.
    const every = Math.max(1, Math.round(Number(def.every ?? 24)));
    return {
      onBar(bar, when) {
        if (this.startBar == null) { this.startBar = bar; return; }
        if ((bar - this.startBar) % every !== 0) return;
        if (def.chance != null && ctx.random() > Number(def.chance)) return;
        ctx.loops.moodCapture({ when, keepWet: def.keepWet !== false });
      },
    };
  },
};

export const BEHAVIOR_DOCS = {
  drift: 'Wanders smoothly and unpredictably between min and max. speed = cycles per minute.',
  breathe: 'Rises and falls regularly between min and max over a period (shape: sine, triangle, breath, saw, square).',
  tide: 'A very slow breathe (default period 8 minutes) for long, geological change.',
  ramp: 'Moves from its current value (or from) to a target over a duration, then holds.',
  follow: 'Follows your playing: intensity, level, silence, density, brightness or pitch.',
  steps: 'Switches through a list of values every N bars (cycle, random or pingpong).',
  pulse: 'Briefly turns something on (e.g. a Blooper modifier) every N bars, then off again.',
  wander: 'Every so often, glides several knobs together to a new, unexplored combination.',
  loop: 'Looks after the Blooper: mutate, rotate between saved loops, resample, or renew.',
  capture: 'Asks the MOOD micro-looper to grab a fresh fragment every N bars.',
};
