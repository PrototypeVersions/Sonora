// Music theory for guitar: notes, scales, chords and playable voicings.
// Strings are numbered the guitarist's way: 1 = high E ... 6 = low E.

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Open-string MIDI notes indexed by string number (1-6). */
export const STANDARD_TUNING = { 1: 64, 2: 59, 3: 55, 4: 50, 5: 45, 6: 40 };

export function parseNote(name) {
  const m = String(name).trim().match(/^([A-Ga-g])([#b♯♭]*)/);
  if (!m) return null;
  let pc = LETTER[m[1].toUpperCase()];
  for (const ch of m[2]) pc += ch === '#' || ch === '♯' ? 1 : -1;
  return ((pc % 12) + 12) % 12;
}

export const noteName = (pc, preferFlats = false) => (preferFlats ? FLAT_NAMES : NOTE_NAMES)[((pc % 12) + 12) % 12];

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  ionian: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10],
  'harmonic minor': [0, 2, 3, 5, 7, 8, 11],
  'melodic minor': [0, 2, 3, 5, 7, 9, 11],
  'phrygian dominant': [0, 1, 4, 5, 7, 8, 10],
  'major pentatonic': [0, 2, 4, 7, 9],
  'minor pentatonic': [0, 3, 5, 7, 10],
  blues: [0, 3, 5, 6, 7, 10],
  'major blues': [0, 2, 3, 4, 7, 9],
  'whole tone': [0, 2, 4, 6, 8, 10],
  diminished: [0, 2, 3, 5, 6, 8, 9, 11],
  hirajoshi: [0, 2, 3, 7, 8],
  'in sen': [0, 1, 5, 7, 10],
  'lydian dominant': [0, 2, 4, 6, 7, 9, 10],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

const SCALE_ALIASES = {
  pentatonic: 'minor pentatonic', 'pentatonic minor': 'minor pentatonic', 'pentatonic major': 'major pentatonic',
  'natural minor': 'minor', 'minor blues': 'blues', 'blues scale': 'blues', wholetone: 'whole tone',
  'harmonic-minor': 'harmonic minor', 'melodic-minor': 'melodic minor',
};

/** "D dorian" → { root: 2, name: 'dorian', intervals, pcs } */
export function parseScale(text) {
  if (!text) return null;
  const m = String(text).trim().match(/^([A-Ga-g][#b♯♭]?)\s*(.*)$/);
  if (!m) return null;
  const root = parseNote(m[1]);
  let name = (m[2] || 'major').toLowerCase().replace(/\s+/g, ' ').trim();
  name = name.replace(/\(.*?\)/g, '').replace(/,.*$/, '').replace(/\bbox \d+\b/g, '').replace(/\bposition \d+\b/g, '').trim() || 'major';
  name = SCALE_ALIASES[name] ?? name;
  const intervals = SCALES[name];
  if (!intervals) return null;
  return { root, name, intervals, pcs: intervals.map((i) => (root + i) % 12) };
}

const CHORD_QUALITIES = {
  '': [0, 4, 7], maj: [0, 4, 7], M: [0, 4, 7],
  m: [0, 3, 7], min: [0, 3, 7], '-': [0, 3, 7],
  5: [0, 7],
  6: [0, 4, 7, 9], m6: [0, 3, 7, 9],
  7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], M7: [0, 4, 7, 11], 'Δ': [0, 4, 7, 11], 'Δ7': [0, 4, 7, 11],
  m7: [0, 3, 7, 10], min7: [0, 3, 7, 10], '-7': [0, 3, 7, 10],
  mmaj7: [0, 3, 7, 11], 'm(maj7)': [0, 3, 7, 11],
  m7b5: [0, 3, 6, 10], 'ø': [0, 3, 6, 10], 'ø7': [0, 3, 6, 10],
  dim: [0, 3, 6], 'o': [0, 3, 6], dim7: [0, 3, 6, 9], o7: [0, 3, 6, 9],
  aug: [0, 4, 8], '+': [0, 4, 8],
  sus2: [0, 2, 7], sus4: [0, 5, 7], sus: [0, 5, 7], '7sus4': [0, 5, 7, 10],
  add9: [0, 4, 7, 14], madd9: [0, 3, 7, 14], '6/9': [0, 4, 7, 9, 14],
  9: [0, 4, 7, 10, 14], maj9: [0, 4, 7, 11, 14], m9: [0, 3, 7, 10, 14],
  11: [0, 7, 10, 14, 17], m11: [0, 3, 7, 10, 17], 13: [0, 4, 10, 14, 21],
  'maj7#11': [0, 4, 7, 11, 18], '7#9': [0, 4, 7, 10, 15], '7b9': [0, 4, 7, 10, 13],
};

/** "F#m7b5/C" → { root, quality, intervals, pcs, bass } */
export function parseChord(symbol) {
  const m = String(symbol).trim().match(/^([A-Ga-g][#b♯♭]?)([^/]*)(?:\/([A-Ga-g][#b♯♭]?))?$/);
  if (!m) return null;
  const root = parseNote(m[1]);
  const quality = m[2].trim();
  const intervals = CHORD_QUALITIES[quality];
  if (!intervals) return null;
  const bass = m[3] ? parseNote(m[3]) : null;
  const pcs = [...new Set(intervals.map((i) => (root + i) % 12))];
  return { symbol: String(symbol).trim(), root, quality, intervals, pcs, bass };
}

/** Parse a fret string such as "x02210" or "x-5-7-7-6-5" into an array low E → high e. */
export function parseFrets(text) {
  const s = String(text).trim();
  const parts = s.includes('-') || s.includes(' ') || s.includes(',') ? s.split(/[-\s,]+/) : s.split('');
  if (parts.length !== 6) return null;
  return parts.map((p) => (p.toLowerCase() === 'x' ? null : Number(p)));
}

/** MIDI note at a string (1-6) and fret. */
export const midiAt = (string, fret, tuning = STANDARD_TUNING) => tuning[string] + fret;

// Standard open-position shapes (low E → high e). Keys are exact chord symbols.
const OPEN_SHAPES = {
  C: 'x32010', A: 'x02220', G: '320003', E: '022100', D: 'xx0232', F: '133211',
  Am: 'x02210', Em: '022000', Dm: 'xx0231', Bm: 'x24432',
  C7: 'x32310', A7: 'x02020', G7: '320001', E7: '020100', D7: 'xx0212', B7: 'x21202',
  Am7: 'x02010', Em7: '020000', Dm7: 'xx0211',
  Cmaj7: 'x32000', Amaj7: 'x02120', Gmaj7: '320002', Emaj7: '021100', Dmaj7: 'xx0222', Fmaj7: 'xx3210',
  Asus2: 'x02200', Asus4: 'x02230', Dsus2: 'xx0230', Dsus4: 'xx0233', Esus4: '022200',
  Cadd9: 'x32030', Gadd9: '300203', Em9: '022002', Am9: 'x02413', E5: '022xxx', A5: 'x022xx', D5: 'xx023x',
  Dm9: 'xx0210', A6: 'x02222', E6: '022120', Amaj9: 'x02100',
};

// Movable shapes as fret offsets from the root fret r (null = muted).
const MOVABLE = {
  6: { // root on the low E string
    '': [0, 2, 2, 1, 0, 0], m: [0, 2, 2, 0, 0, 0], 7: [0, 2, 0, 1, 0, 0], m7: [0, 2, 0, 0, 0, 0],
    maj7: [0, null, 1, 1, 0, null], sus4: [0, 2, 2, 2, 0, 0], 5: [0, 2, 2, null, null, null],
    m7b5: [0, null, 0, 0, -1, null], dim7: [0, null, -1, 0, -1, null], 6: [0, null, -1, 1, 0, null],
    '7sus4': [0, 2, 0, 2, 0, 0], m6: [0, null, -1, 0, 0, null], 9: [0, null, 0, 1, 0, 2],
  },
  5: { // root on the A string
    '': [null, 0, 2, 2, 2, 0], m: [null, 0, 2, 2, 1, 0], 7: [null, 0, 2, 0, 2, 0], m7: [null, 0, 2, 0, 1, 0],
    maj7: [null, 0, 2, 1, 2, 0], sus2: [null, 0, 2, 2, 0, 0], sus4: [null, 0, 2, 2, 3, 0], 5: [null, 0, 2, 2, null, null],
    m7b5: [null, 0, 1, 0, 1, null], dim7: [null, 0, 1, -1, 1, null], 9: [null, 0, -1, 0, 0, 0], m9: [null, 0, -2, 0, 0, 0],
    6: [null, 0, 2, 2, 2, 2], add9: [null, 0, 2, 4, 2, 0], maj9: [null, 0, -1, 1, 0, null], '7sus4': [null, 0, 2, 0, 3, 0],
    m6: [null, 0, null, -1, 1, 0], dim: [null, 0, 1, 2, 1, null], aug: [null, 0, 3, 2, 2, null], m11: [null, 0, 0, 0, 1, 0],
  },
  4: { // root on the D string (higher voicings)
    '': [null, null, 0, 2, 3, 2], m: [null, null, 0, 2, 3, 1], 7: [null, null, 0, 2, 1, 2], m7: [null, null, 0, 2, 1, 1],
    maj7: [null, null, 0, 2, 2, 2], sus2: [null, null, 0, 2, 3, 0], sus4: [null, null, 0, 2, 3, 3],
    m7b5: [null, null, 0, 1, 1, 1], dim7: [null, null, 0, 1, 0, 1], 6: [null, null, 0, 2, 0, 2], add9: [null, null, 0, 2, 3, 0],
  },
};

const QUALITY_ALIAS = { maj: '', M: '', min: 'm', '-': 'm', M7: 'maj7', 'Δ': 'maj7', 'Δ7': 'maj7', min7: 'm7', '-7': 'm7', 'ø': 'm7b5', 'ø7': 'm7b5', o: 'dim', o7: 'dim7', '+': 'aug', sus: 'sus4' };
const voicingCache = new Map();

/**
 * Find a playable voicing. Returns frets ordered low E → high e (null = muted).
 * Uses standard open shapes and movable barre shapes first (what guitarists
 * actually play), then a constrained search as a fallback.
 * `near` asks for a voicing close to a fret position (0 = prefer open).
 */
export function findVoicing(chord, { near = 0, maxFret = 15 } = {}) {
  const c = typeof chord === 'string' ? parseChord(chord) : chord;
  if (!c) return null;
  const key = `${c.symbol}@${near}`;
  if (voicingCache.has(key)) return voicingCache.get(key)?.slice() ?? null;
  const q = QUALITY_ALIAS[c.quality] ?? c.quality;
  const name = noteName(c.root) + q;
  const nameFlat = noteName(c.root, true) + q;
  const candidates = [];
  const open = OPEN_SHAPES[name] ?? OPEN_SHAPES[nameFlat];
  if (open && c.bass == null) candidates.push({ frets: parseFrets(open), open: true });
  for (const [stringNo, shapes] of Object.entries(MOVABLE)) {
    const shape = shapes[q];
    if (!shape) continue;
    const s = Number(stringNo);
    for (let r = 0; r <= maxFret; r++) {
      if (midiAt(s, r) % 12 !== c.root) continue;
      const frets = shape.map((o) => (o == null ? null : r + o));
      if (frets.some((f) => f != null && (f < 0 || f > maxFret))) continue;
      candidates.push({ frets, open: false });
    }
  }
  let result = null;
  if (c.bass != null) {
    result = slashVoicing(c, candidates, near);
  } else if (candidates.length) {
    const score = (cand) => {
      const fr = cand.frets.filter((f) => f != null && f > 0);
      const minF = fr.length ? Math.min(...fr) : 0;
      if (near) return -Math.abs(minF - near) - (cand.open ? 0.5 : 0);
      return (cand.open ? 10 : 0) - minF;
    };
    candidates.sort((a, b) => score(b) - score(a));
    result = candidates[0].frets;
  }
  if (!result) result = searchVoicing(c, { near, maxFret });
  voicingCache.set(key, result);
  return result?.slice() ?? null;
}

/** Slash chords: take a voicing of the upper chord and put the named bass underneath. */
function slashVoicing(c, candidates, near) {
  for (const cand of candidates) {
    const frets = cand.frets.slice();
    // Try the bass on the low E or A string within reach of the shape.
    const fretted = frets.filter((f) => f != null && f > 0);
    const lo = fretted.length ? Math.min(...fretted) : 0;
    for (const s of [6, 5]) {
      const idx = 6 - s;
      for (let f = Math.max(0, lo - 2); f <= lo + 3; f++) {
        if (midiAt(s, f) % 12 !== c.bass) continue;
        const trial = frets.slice();
        trial[idx] = f;
        if (s === 5) trial[0] = null;
        // Bass must be the lowest note and sit below the rest.
        const notes = trial.map((fr, i) => (fr == null ? null : midiAt(6 - i, fr)));
        const lowest = notes.find((n) => n != null);
        if (lowest % 12 !== c.bass) continue;
        const span = trial.filter((x) => x != null && x > 0);
        if (span.length && Math.max(...span) - Math.min(...span) > 4) continue;
        if (!near || Math.abs(lo - near) < 5) return trial;
      }
    }
  }
  return searchVoicing(c, { near });
}

/** Constrained search used only when no standard shape exists. */
function searchVoicing(c, { near = 0, maxFret = 15 } = {}) {
  const bassPc = c.bass ?? c.root;
  const essential = new Set(c.pcs.filter((pc) => !(c.pcs.length >= 4 && pc === (c.root + 7) % 12)));
  const strings = [6, 5, 4, 3, 2, 1];
  let best = null;
  for (let pos = 0; pos <= Math.min(maxFret, 12); pos++) {
    const lo = pos;
    const hi = pos + 3;
    const opts = strings.map((s) => {
      const list = [null];
      for (let f = lo; f <= hi; f++) if (c.pcs.includes(midiAt(s, f) % 12) || (c.bass != null && s >= 5 && midiAt(s, f) % 12 === c.bass)) list.push(f);
      if (pos > 0 && pos <= 2 && c.pcs.includes(midiAt(s, 0) % 12)) list.push(0);
      return list;
    });
    const walk = (i, acc) => {
      if (i === 6) {
        const score = scoreVoicing(acc, c, bassPc, essential, near);
        if (score != null && (!best || score > best.score)) best = { frets: acc.slice(), score };
        return;
      }
      for (const f of opts[i]) { acc.push(f); walk(i + 1, acc); acc.pop(); }
    };
    walk(0, []);
  }
  return best?.frets ?? null;
}

function scoreVoicing(frets, c, bassPc, essential, near) {
  const sounding = frets.map((f, i) => (f == null ? null : midiAt(6 - i, f)));
  const idx = sounding.findIndex((n) => n != null);
  if (idx < 0) return null;
  const count = sounding.filter((n) => n != null).length;
  if (count < Math.min(3, c.pcs.length)) return null;
  if (sounding[idx] % 12 !== bassPc) return null;
  // No muted strings in the middle of the voicing (hard to play).
  const lastIdx = 5 - [...sounding].reverse().findIndex((n) => n != null);
  for (let i = idx; i <= lastIdx; i++) if (sounding[i] == null) return null;
  const pcsPresent = new Set(sounding.filter((n) => n != null).map((n) => n % 12));
  for (const pc of essential) if (!pcsPresent.has(pc)) return null;
  const fretted = frets.filter((f) => f != null && f > 0);
  if (fretted.length) {
    const span = Math.max(...fretted) - Math.min(...fretted);
    if (span > 3) return null;
    // Rough finger count: distinct frets, with a barre counting as one finger.
    const distinct = new Set(fretted).size;
    if (fretted.length > 4 && distinct > 3 && !hasBarre(frets)) return null;
  }
  const minF = fretted.length ? Math.min(...fretted) : 0;
  let score = count * 1.5;
  if (frets.some((f) => f === 0) && minF > 4) score -= 4;
  score -= Math.abs(minF - near) * (near ? 2.5 : 1.2);
  score += frets.filter((f) => f === 0).length * (near ? 0 : 1.5);
  score -= fretted.length * 0.4;
  if (frets[0] == null && frets[1] == null) score -= 1.5;
  return score;
}

function hasBarre(frets) {
  const fretted = frets.filter((f) => f != null && f > 0);
  if (!fretted.length) return false;
  const lowest = Math.min(...fretted);
  return fretted.filter((f) => f === lowest).length >= 2;
}

/** Positions of every scale note within a fret range: [{ string, fret, pc, isRoot }]. */
export function scalePositions(scale, { from = 0, to = 15 } = {}) {
  const s = typeof scale === 'string' ? parseScale(scale) : scale;
  if (!s) return [];
  const out = [];
  for (let string = 1; string <= 6; string++) {
    for (let fret = from; fret <= to; fret++) {
      const pc = midiAt(string, fret) % 12;
      if (s.pcs.includes(pc)) out.push({ string, fret, pc, isRoot: pc === s.root, degree: s.pcs.indexOf(pc) });
    }
  }
  return out;
}

/** Suggest a fret window (5 frets) that holds the scale root on the low E string. */
export function rootPosition(scale) {
  const s = typeof scale === 'string' ? parseScale(scale) : scale;
  if (!s) return 0;
  let f = (s.root - (STANDARD_TUNING[6] % 12) + 12) % 12;
  if (f > 9) f -= 12;
  return Math.max(0, f);
}

/** Frequency (Hz) of a MIDI note. */
export const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
