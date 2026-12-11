// Small shared helpers. No DOM access here, so everything can be unit-tested in Node.

export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (b === a ? 0 : (v - a) / (b - a));
export const smoothstep = (t) => t * t * (3 - 2 * t);

/** Deterministic PRNG (mulberry32). Returns a function giving floats in [0, 1). */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash a string to a 32-bit seed. */
export function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Smooth 1-D value noise in [0, 1]. Same seed and x always give the same value,
 * so drifting parameters are reproducible and never jump.
 */
export function makeNoise(seed = 1) {
  const r = rng(seed);
  const table = new Float32Array(256);
  for (let i = 0; i < 256; i++) table[i] = r();
  return function noise(x) {
    const i = Math.floor(x);
    const f = x - i;
    const a = table[i & 255];
    const b = table[(i + 1) & 255];
    return lerp(a, b, smoothstep(f));
  };
}

/** Fractal noise: two octaves of value noise, still in [0, 1]. */
export function makeFbm(seed = 1) {
  const n1 = makeNoise(seed);
  const n2 = makeNoise(seed ^ 0x9e3779b9);
  return (x) => (n1(x) * 0.7 + n2(x * 2.13 + 17.1) * 0.3);
}

/**
 * Parse a musical duration into seconds.
 * Accepts numbers (seconds), "4s", "2m", "1.5min", "8bars", "8 bars", "2beats".
 */
export function parseDuration(value, bpm = 90, beatsPerBar = 4) {
  if (value == null) return null;
  if (typeof value === 'number') return value;
  if (typeof value === 'object') {
    if ('seconds' in value) return value.seconds;
    if ('minutes' in value) return value.minutes * 60;
    if ('bars' in value) return value.bars * beatsPerBar * (60 / bpm);
    if ('beats' in value) return value.beats * (60 / bpm);
    return null;
  }
  const m = String(value).trim().toLowerCase().match(/^([\d.]+)\s*(ms|s|sec|secs|seconds?|m|min|mins|minutes?|h|hours?|bars?|beats?)?$/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  const unit = m[2] || 's';
  if (unit === 'ms') return n / 1000;
  if (unit.startsWith('s')) return n;
  if (unit === 'm' || unit.startsWith('min')) return n * 60;
  if (unit.startsWith('h')) return n * 3600;
  if (unit.startsWith('bar')) return n * beatsPerBar * (60 / bpm);
  if (unit.startsWith('beat')) return n * (60 / bpm);
  return null;
}

export function deepClone(x) {
  return x == null ? x : JSON.parse(JSON.stringify(x));
}

export function isPlainObject(x) {
  return x != null && typeof x === 'object' && !Array.isArray(x);
}

export function deepMerge(base, extra) {
  if (!isPlainObject(base) || !isPlainObject(extra)) return deepClone(extra ?? base);
  const out = deepClone(base);
  for (const [k, v] of Object.entries(extra)) {
    out[k] = isPlainObject(v) && isPlainObject(out[k]) ? deepMerge(out[k], v) : deepClone(v);
  }
  return out;
}

let idCounter = 0;
export const uid = (prefix = 'id') => `${prefix}-${Date.now().toString(36)}-${(idCounter++).toString(36)}`;

export const formatTime = (seconds) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

/** Pick from an array with a supplied random function. */
export const pick = (arr, r = Math.random) => arr[Math.floor(r() * arr.length)];

/** Weighted pick: items are [value, weight]. */
export function weightedPick(items, r = Math.random) {
  const total = items.reduce((s, [, w]) => s + Math.max(0, w), 0);
  if (total <= 0) return items[0]?.[0];
  let x = r() * total;
  for (const [v, w] of items) {
    x -= Math.max(0, w);
    if (x <= 0) return v;
  }
  return items[items.length - 1][0];
}
