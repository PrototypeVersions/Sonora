// Audio analysis for the living tape. Pure functions on Float32Arrays, so they
// run in the browser and in Node tests alike.
//
//   features()      RMS, spectral flux, chroma and brightness per frame
//   phrases()       split a recording into phrases at silences
//   findLoop()      the most loopable stretch inside a phrase
//   estimateKey()   key from a chroma profile (Krumhansl-Schmuckler)
//   stretch(), reverse(), resample(), normalize()   offline transforms

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// ---------------------------------------------------------------- FFT

/** In-place iterative radix-2 FFT. re/im length must be a power of two. */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

const hannCache = new Map();
function hann(n) {
  if (!hannCache.has(n)) {
    const w = new Float32Array(n);
    for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    hannCache.set(n, w);
  }
  return hannCache.get(n);
}

// ---------------------------------------------------------------- features

/**
 * Frame features. Returns { hop, sr, rate (frames/s), rms[], flux[], chroma[][12], centroid[] }.
 * Chroma comes from pitch salience: each guitar note (E2-E6) scores the energy
 * at its first five harmonics, so overtones don't masquerade as the fifth.
 */
export function features(samples, sr, { size = 2048, hop = 1024 } = {}) {
  const frames = Math.max(0, Math.floor((samples.length - size) / hop) + 1);
  const rms = new Float32Array(frames);
  const flux = new Float32Array(frames);
  const centroid = new Float32Array(frames);
  const chroma = [];
  const win = hann(size);
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  const half = size / 2;
  let prev = new Float32Array(half);
  // Precompute, for each note, the bins of its harmonics.
  const NOTES = [];
  for (let n = 40; n <= 88; n++) {
    const f0 = 440 * Math.pow(2, (n - 69) / 12);
    const bins = [];
    for (let h = 1; h <= 5; h++) {
      const k = (h * f0 * size) / sr;
      if (k < half - 1) bins.push([Math.round(k), Math.pow(0.75, h - 1)]);
    }
    NOTES.push({ pc: n % 12, bins });
  }
  for (let fi = 0; fi < frames; fi++) {
    const off = fi * hop;
    let sum = 0;
    for (let i = 0; i < size; i++) {
      const x = samples[off + i];
      sum += x * x;
      re[i] = x * win[i];
      im[i] = 0;
    }
    rms[fi] = Math.sqrt(sum / size);
    fft(re, im);
    const c = new Float32Array(12);
    const mag = new Float32Array(half);
    let fl = 0;
    let num = 0;
    let den = 0;
    for (let k = 1; k < half; k++) {
      const m = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      mag[k] = m;
      const d = m - prev[k];
      if (d > 0) fl += d;
      num += k * m;
      den += m;
    }
    for (const note of NOTES) {
      let sal = 0;
      for (const [k, w] of note.bins) sal += w * Math.max(mag[k], mag[k - 1] * 0.7, mag[k + 1] * 0.7);
      c[note.pc] += sal * sal;
    }
    prev = mag;
    flux[fi] = fl;
    centroid[fi] = den > 0 ? ((num / den) * sr) / size : 0;
    chroma.push(c);
  }
  return { hop, size, sr, rate: sr / hop, rms, flux, chroma, centroid };
}

const db = (x) => 20 * Math.log10(x + 1e-9);

/** Normalize a 12-vector to unit length. */
export function unit(v) {
  let s = 0;
  for (const x of v) s += x * x;
  const n = Math.sqrt(s) || 1;
  return Array.from(v, (x) => x / n);
}

export function cosine(a, b) {
  let s = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < 12; i++) { s += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? s / Math.sqrt(na * nb) : 0;
}

/** Mean chroma over frames [from, to), weighted by loudness. */
export function chromaOf(feat, from = 0, to = feat.chroma.length) {
  const out = new Float32Array(12);
  for (let i = Math.max(0, from); i < Math.min(to, feat.chroma.length); i++) {
    const w = feat.rms[i];
    const c = feat.chroma[i];
    let s = 0;
    for (let k = 0; k < 12; k++) s += c[k];
    if (!s) continue;
    for (let k = 0; k < 12; k++) out[k] += (c[k] / s) * w;
  }
  return unit(out);
}

// ---------------------------------------------------------------- phrases

/**
 * Split into phrases: stretches of sound separated by at least `gap` seconds
 * below `silenceDb` (relative to the loudest frame). Returns [{ start, end }] in frames.
 */
export function phrases(feat, { silenceDb = -32, gap = 0.6, minLength = 1.2 } = {}) {
  const { rms, rate } = feat;
  if (!rms.length) return [];
  let peak = 0;
  for (const r of rms) peak = Math.max(peak, r);
  if (peak < 1e-4) return [];
  const thresh = peak * Math.pow(10, silenceDb / 20);
  const gapFrames = Math.round(gap * rate);
  const out = [];
  let start = -1;
  let quiet = 0;
  for (let i = 0; i < rms.length; i++) {
    if (rms[i] > thresh) {
      if (start < 0) start = i;
      quiet = 0;
    } else if (start >= 0) {
      quiet++;
      if (quiet >= gapFrames) {
        const end = i - quiet + 1;
        if ((end - start) / rate >= minLength) out.push({ start, end });
        start = -1;
        quiet = 0;
      }
    }
  }
  if (start >= 0 && (rms.length - start) / rate >= minLength) out.push({ start, end: rms.length, open: true });
  return out;
}

// ---------------------------------------------------------------- loops

/**
 * Find the most loopable stretch in frames [start, end).
 * Looks for a period whose repetition matches best (onset envelope and chroma
 * autocorrelation), preferring lengths that are whole bars when bpm is given.
 * Returns { start, length (frames), score 0..1, period } or null.
 */
export function findLoop(feat, { start = 0, end = feat.rms.length, bpm = null, beatsPerBar = 4, minSec = 1.5, maxSec = 16 } = {}) {
  const { rate, flux, rms, chroma } = feat;
  const n = end - start;
  if (n < minSec * rate) return null;
  const env = new Float32Array(n);
  let mean = 0;
  for (let i = 0; i < n; i++) { env[i] = flux[start + i] * 0.7 + rms[start + i] * 300 * 0.3; mean += env[i]; }
  mean /= n;
  for (let i = 0; i < n; i++) env[i] -= mean;
  const minLag = Math.round(minSec * rate);
  const maxLag = Math.min(Math.round(maxSec * rate), Math.floor(n / 2) > minLag ? Math.floor(n / 2) : n - 1);
  let best = null;
  const barFrames = bpm ? (60 / bpm) * beatsPerBar * rate : null;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0;
    let na = 0;
    let nb = 0;
    let cs = 0;
    let count = 0;
    for (let i = 0; i + lag < n; i++) {
      s += env[i] * env[i + lag];
      na += env[i] * env[i];
      nb += env[i + lag] * env[i + lag];
      if (i % 2 === 0) { cs += cosine(chroma[start + i], chroma[start + i + lag]); count++; }
    }
    const ac = na && nb ? s / Math.sqrt(na * nb) : 0;
    const chromaSim = count ? cs / count : 0;
    let score = Math.max(0, ac) * 0.55 + chromaSim * 0.45;
    if (barFrames) {
      const bars = lag / barFrames;
      const off = Math.abs(bars - Math.round(bars));
      score *= Math.round(bars) >= 1 ? 1 - Math.min(0.5, off * 1.5) : 0.6;
    }
    if (!best || score > best.score) best = { lag, score };
  }
  if (!best) return null;
  // If the phrase doesn't repeat, the whole phrase is still a usable loop if its
  // ends match (same energy and harmony at both edges).
  const edge = Math.min(8, Math.floor(n / 4));
  const head = chromaOf(feat, start, start + edge);
  const tail = chromaOf(feat, end - edge, end);
  const edgeScore = cosine(head, tail) * 0.6 + (1 - Math.min(1, Math.abs(db(rms[start]) - db(rms[end - 1])) / 30)) * 0.4;
  const length = Math.min(n, Math.round(maxSec * rate));
  const whole = { start, length, score: edgeScore * 0.75, period: null };
  const repeat = { start, length: best.lag, score: best.score, period: best.lag };
  return repeat.score >= whole.score ? repeat : whole;
}

/** Move a sample index to the nearest upward zero crossing within ±win samples. */
export function zeroCross(samples, idx, win = 512) {
  let bestI = idx;
  let bestD = Infinity;
  for (let i = Math.max(1, idx - win); i < Math.min(samples.length, idx + win); i++) {
    if (samples[i - 1] <= 0 && samples[i] > 0) {
      const d = Math.abs(i - idx);
      if (d < bestD) { bestD = d; bestI = i; }
    }
  }
  return bestI;
}

/** Cut a loop and give it short fades so it never clicks. */
export function cutLoop(samples, startSample, lengthSamples, fade = 256) {
  const s = zeroCross(samples, startSample);
  const e = zeroCross(samples, Math.min(samples.length - 1, s + lengthSamples));
  const out = samples.slice(s, Math.max(s + 64, e));
  const f = Math.min(fade, out.length >> 3);
  for (let i = 0; i < f; i++) {
    const g = i / f;
    out[i] *= g;
    out[out.length - 1 - i] *= g;
  }
  return out;
}

// ---------------------------------------------------------------- harmony

// Krumhansl-Kessler key profiles.
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const rotate = (arr, k) => arr.map((_, i) => arr[(i - k + 12) % 12]);

/** Estimate key from a chroma vector: { root, mode: 'major'|'minor', strength }. */
export function estimateKey(chroma) {
  let best = { root: 0, mode: 'major', strength: -Infinity };
  for (let r = 0; r < 12; r++) {
    for (const [mode, prof] of [['major', MAJOR], ['minor', MINOR]]) {
      const s = cosine(chroma, rotate(prof, r));
      if (s > best.strength) best = { root: r, mode, strength: s };
    }
  }
  return best;
}

/** Pitch-class template for a chord: root pc, quality 'maj'|'min'|'dim'|'sus'|'maj7'|'m7'|'7'. */
export function chordTemplate(root, quality = 'maj') {
  const iv = { maj: [0, 4, 7], min: [0, 3, 7], dim: [0, 3, 6], sus: [0, 5, 7], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], 7: [0, 4, 7, 10], '5': [0, 7] }[quality] ?? [0, 4, 7];
  const t = new Array(12).fill(0.05);
  iv.forEach((i, k) => { t[(root + i) % 12] = k === 0 ? 1 : 0.8; });
  return t;
}

export function keyTemplate(root, mode = 'major') {
  return rotate(mode === 'minor' ? MINOR : MAJOR, root);
}

const ROMAN = { I: 0, II: 2, III: 4, IV: 5, V: 7, VI: 9, VII: 11 };
const MINOR_ROMAN = { I: 0, II: 2, III: 3, IV: 5, V: 7, VI: 8, VII: 10 };

/** "vi" in D major → { root: 11, quality: 'min', name: 'Bm' }. Also accepts chord names like "Em7". */
export function parseDegree(token, keyRoot, mode = 'major') {
  const t = String(token).trim();
  const m = t.match(/^(b|#)?([ivIV]+)(°|o|7|maj7|sus)?$/);
  if (m) {
    const upper = m[2].toUpperCase();
    const table = mode === 'minor' ? MINOR_ROMAN : ROMAN;
    if (!(upper in table)) return null;
    let root = (keyRoot + table[upper] + (m[1] === 'b' ? -1 : m[1] === '#' ? 1 : 0) + 12) % 12;
    const lower = m[2] === m[2].toLowerCase();
    let quality = m[3] === '°' || m[3] === 'o' ? 'dim' : lower ? 'min' : 'maj';
    if (m[3] === '7') quality = lower ? 'm7' : '7';
    if (m[3] === 'maj7') quality = 'maj7';
    if (m[3] === 'sus') quality = 'sus';
    return { root, quality, name: NOTE_NAMES[root] + ({ maj: '', min: 'm', dim: 'dim', m7: 'm7', 7: '7', maj7: 'maj7', sus: 'sus4' }[quality] ?? '') };
  }
  const c = t.match(/^([A-Ga-g])([#b]?)(m7|maj7|m|7|dim|sus4|sus2|5)?$/);
  if (!c) return null;
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[c[1].toUpperCase()];
  const root = (base + (c[2] === '#' ? 1 : c[2] === 'b' ? -1 : 0) + 12) % 12;
  const quality = { m: 'min', m7: 'm7', maj7: 'maj7', 7: '7', dim: 'dim', sus4: 'sus', sus2: 'sus', 5: '5' }[c[3]] ?? 'maj';
  return { root, quality, name: t };
}

/** Diatonic chords of a key, for drifting harmony. */
export function diatonic(keyRoot, mode = 'major') {
  const degrees = mode === 'minor' ? ['i', 'ii°', 'III', 'iv', 'v', 'VI', 'VII'] : ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'];
  return degrees.map((d) => parseDegree(d.replace('°', 'o'), keyRoot, mode)).filter(Boolean);
}

// ---------------------------------------------------------------- transforms

export function rmsOf(samples) {
  let s = 0;
  for (let i = 0; i < samples.length; i++) s += samples[i] * samples[i];
  return Math.sqrt(s / Math.max(1, samples.length));
}

/** Scale to a target RMS (default -20 dBFS), with a peak ceiling of -1 dBFS. */
export function normalize(samples, targetRms = 0.1) {
  const r = rmsOf(samples);
  if (r < 1e-6) return samples.slice();
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
  const g = Math.min(targetRms / r, 0.89 / Math.max(peak, 1e-6));
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[i] * g;
  return out;
}

export function reverse(samples) {
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[samples.length - 1 - i];
  return out;
}

/** Change speed and pitch together (0.5 = an octave down, twice as long). */
export function resample(samples, rate) {
  const len = Math.max(1, Math.floor(samples.length / rate));
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const p = i * rate;
    const a = Math.floor(p);
    const f = p - a;
    out[i] = (samples[a] ?? 0) * (1 - f) + (samples[a + 1] ?? samples[a] ?? 0) * f;
  }
  return out;
}

/**
 * Granular time-stretch without changing pitch. factor 2 = twice as long.
 * jitter (0..1) scatters grain positions: high values smear into a cloud.
 */
export function stretch(samples, factor, sr, { grain = 0.09, jitter = 0.15, seed = 1 } = {}) {
  const g = Math.max(64, Math.floor(grain * sr));
  const hopOut = Math.floor(g / 4);
  const outLen = Math.floor(samples.length * factor);
  const out = new Float32Array(outLen + g);
  const norm = new Float32Array(outLen + g);
  const w = hann(g);
  let s = seed >>> 0 || 1;
  const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let o = 0; o < outLen; o += hopOut) {
    let src = Math.floor(o / factor + (rand() - 0.5) * jitter * g * 2);
    src = Math.max(0, Math.min(samples.length - g - 1, src));
    if (src < 0) break;
    for (let i = 0; i < g; i++) {
      out[o + i] += samples[src + i] * w[i];
      norm[o + i] += w[i];
    }
  }
  const res = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) res[i] = norm[i] > 1e-3 ? out[i] / norm[i] : 0;
  return res;
}

/** Equal-power crossfade of a loop's end into its start (smoother long loops). */
export function seamless(samples, fadeSamples) {
  const f = Math.min(fadeSamples, Math.floor(samples.length / 3));
  if (f < 32) return samples.slice();
  const out = samples.slice(0, samples.length - f);
  for (let i = 0; i < f; i++) {
    const t = i / f;
    out[i] = samples[i] * Math.sin((t * Math.PI) / 2) + samples[samples.length - f + i] * Math.cos((t * Math.PI) / 2);
  }
  return out;
}
