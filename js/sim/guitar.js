// A virtual guitarist for demo mode: plucked-string synthesis (Karplus-Strong)
// plus a performer that plays a world's seeds and invitations in time, so a
// world can be heard end to end without anyone holding a guitar.

import { midiAt, findVoicing, parseChord, parseFrets, parseScale, scalePositions, rootPosition } from '../music/theory.js';

export class VirtualGuitar {
  constructor(ctx, output) {
    this.ctx = ctx;
    this.output = output;
    this.cache = new Map();
  }

  /** Render (and cache) a plucked note as an AudioBuffer. */
  buffer(midi, { harmonic = false, bright = 0.5 } = {}) {
    const key = `${midi}:${harmonic}:${bright.toFixed(1)}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const sr = this.ctx.sampleRate;
    const seconds = harmonic ? 3.5 : 4.5;
    const len = Math.floor(sr * seconds);
    const buf = this.ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    if (harmonic) {
      // Harmonics: nearly pure tone with a soft attack.
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const env = Math.min(1, t * 200) * Math.exp(-t * 0.9);
        data[i] = env * (Math.sin(2 * Math.PI * freq * t) * 0.8 + Math.sin(4 * Math.PI * freq * t) * 0.08) * 0.35;
      }
    } else {
      const period = Math.max(2, Math.round(sr / freq));
      const ring = new Float32Array(period);
      let seed = midi * 7919;
      for (let i = 0; i < period; i++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        ring[i] = (seed / 0x7fffffff) * 2 - 1;
      }
      // Pre-filter the excitation for a warmer pluck.
      for (let pass = 0; pass < 2 - Math.round(bright); pass++) for (let i = 1; i < period; i++) ring[i] = 0.5 * (ring[i] + ring[i - 1]);
      const damp = 0.996 + Math.min(0.0035, (60 - midi) * 0.00008);
      let idx = 0;
      for (let i = 0; i < len; i++) {
        const next = (idx + 1) % period;
        const v = ring[idx];
        ring[idx] = damp * 0.5 * (v + ring[next]);
        data[i] = v * 0.32;
        idx = next;
      }
    }
    this.cache.set(key, buf);
    return buf;
  }

  play(midi, time, { gain = 0.8, harmonic = false, pan = 0, length = null } = {}) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer(midi, { harmonic });
    const g = this.ctx.createGain();
    g.gain.value = gain;
    let node = g;
    if (this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      node = p;
    }
    src.connect(g);
    node.connect(this.output);
    const t = Math.max(this.ctx.currentTime, time);
    src.start(t);
    if (length) {
      g.gain.setValueAtTime(gain, t + length);
      g.gain.linearRampToValueAtTime(0, t + length + 0.08);
      src.stop(t + length + 0.1);
    }
  }
}

/**
 * Turn a world's music description into timed notes over `bars` bars.
 * Returns [{ beat, midi, harmonic, gain, length }] with beats from 0.
 */
export function arrange(music, bars, beatsPerBar = 4, { style } = {}) {
  const notes = [];
  if (!music) return notes;
  const totalBeats = bars * beatsPerBar;
  const pattern = style ?? music.pattern ?? (music.feel && /strum|drive|rock|heavy/i.test(music.feel) ? 'strum' : 'arp');
  // Chords.
  if (music.chords?.length) {
    const items = music.chords.map((c) => (typeof c === 'string' ? { chord: c } : c));
    const defaultBars = Math.max(1, Math.floor(bars / items.length));
    let beat = 0;
    let i = 0;
    while (beat < totalBeats) {
      const item = items[i % items.length];
      const chordBeats = (item.bars ?? defaultBars) * beatsPerBar;
      const frets = item.frets ? parseFrets(item.frets) : findVoicing(item.chord, { near: item.position ?? 0 });
      if (frets) {
        const pitches = frets.map((f, s) => (f == null ? null : midiAt(6 - s, f))).filter((m) => m != null);
        if (pattern === 'strum' || pattern === 'pad') {
          const hits = pattern === 'pad' ? [0] : [0, 1.5, 2, 3];
          for (let b = 0; b < chordBeats; b += beatsPerBar) {
            for (const h of hits) {
              if (beat + b + h >= totalBeats) break;
              pitches.forEach((m, k) => notes.push({ beat: beat + b + h + k * 0.02, midi: m, gain: 0.45, length: pattern === 'pad' ? null : 1.4 }));
            }
          }
        } else {
          // Arpeggio: up and down in eighths.
          const order = [...pitches, ...pitches.slice(1, -1).reverse()];
          let k = 0;
          for (let b = 0; b < chordBeats && beat + b < totalBeats; b += 0.5) {
            notes.push({ beat: beat + b, midi: order[k % order.length], gain: k % order.length === 0 ? 0.75 : 0.5 });
            k++;
          }
        }
      }
      beat += chordBeats;
      i++;
    }
  }
  // Riff / melody given note by note.
  if (Array.isArray(music.riff) && music.riff.length) {
    let beat = 0;
    const step = Number(music.step ?? 0.5);
    while (beat < totalBeats) {
      for (const n of music.riff) {
        if (beat >= totalBeats) break;
        const harmonic = !!n.harmonic;
        const base = midiAt(n.string, harmonic ? 0 : n.fret);
        const midi = harmonic ? base + ({ 12: 12, 7: 19, 5: 24, 4: 28 }[n.fret] ?? 12) : base;
        if (!n.rest) notes.push({ beat, midi, harmonic, gain: 0.7 });
        beat += Number(n.dur ?? step);
      }
      if (music.repeat === false) break;
    }
  }
  // Scale: a sparse, singing improvisation.
  if (music.scale && !music.chords && !music.riff) {
    const scale = parseScale(music.scale);
    if (scale) {
      const from = music.position ?? rootPosition(scale);
      const pos = scalePositions(scale, { from, to: from + 4 }).map((p) => midiAt(p.string, p.fret)).sort((a, b) => a - b);
      let idx = Math.floor(pos.length / 2);
      let seed = (bars * 31 + pos.length) | 0;
      const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      for (let beat = 0; beat < totalBeats;) {
        idx = Math.max(0, Math.min(pos.length - 1, idx + Math.round((r() - 0.5) * 4)));
        notes.push({ beat, midi: pos[idx], gain: 0.65 });
        beat += [0.5, 1, 1, 1.5, 2][Math.floor(r() * 5)];
      }
    }
  }
  return notes;
}

export { parseChord };
