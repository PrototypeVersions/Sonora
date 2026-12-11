// SVG drawings of the guitar neck: a large horizontal fretboard and small chord boxes.
// Pure string output so it can be tested and used anywhere.

import { midiAt, noteName, parseChord, parseFrets, findVoicing, scalePositions } from './theory.js';

const INLAYS = [3, 5, 7, 9, 15, 17, 19, 21];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * Large horizontal fretboard. High e at the top, as players see tab.
 * @param {object} o
 * @param {number} [o.from=0] first fret shown
 * @param {number} [o.to=15] last fret shown
 * @param {Array} [o.dots] [{ string, fret, label, kind: 'root'|'note'|'ghost'|'target', order }]
 * @param {string} [o.title]
 */
export function fretboardSVG({ from = 0, to = 15, dots = [], title = '', showNames = true } = {}) {
  const frets = to - from;
  const left = 46;
  const top = title ? 34 : 18;
  const fretW = Math.max(44, Math.min(70, 900 / Math.max(frets, 1)));
  const strGap = 26;
  const width = left + fretW * frets + 24;
  const height = top + strGap * 5 + 36;
  const x = (fret) => (fret === 0 && from === 0 ? left - 18 : left + (fret - from - 0.5) * fretW);
  const y = (string) => top + (string - 1) * strGap;
  const parts = [];
  parts.push(`<svg class="fretboard" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title || 'Fretboard')}" xmlns="http://www.w3.org/2000/svg">`);
  if (title) parts.push(`<text class="fb-title" x="${left}" y="18">${esc(title)}</text>`);
  // Wood.
  parts.push(`<rect class="fb-wood" x="${left}" y="${top - 10}" width="${fretW * frets}" height="${strGap * 5 + 20}" rx="4"/>`);
  // Inlays.
  for (let f = from + 1; f <= to; f++) {
    const cx = left + (f - from - 0.5) * fretW;
    if (f % 12 === 0) {
      parts.push(`<circle class="fb-inlay" cx="${cx}" cy="${top + strGap * 1.5}" r="5"/><circle class="fb-inlay" cx="${cx}" cy="${top + strGap * 3.5}" r="5"/>`);
    } else if (INLAYS.includes(f % 24)) {
      parts.push(`<circle class="fb-inlay" cx="${cx}" cy="${top + strGap * 2.5}" r="5"/>`);
    }
  }
  // Frets (nut when from === 0).
  for (let f = 0; f <= frets; f++) {
    const fx = left + f * fretW;
    const cls = f === 0 && from === 0 ? 'fb-nut' : 'fb-fret';
    parts.push(`<line class="${cls}" x1="${fx}" y1="${top - 10}" x2="${fx}" y2="${top + strGap * 5 + 10}"/>`);
  }
  // Strings, thicker toward the bass.
  for (let s = 1; s <= 6; s++) {
    parts.push(`<line class="fb-string" x1="${left - 26}" y1="${y(s)}" x2="${left + fretW * frets}" y2="${y(s)}" stroke-width="${0.8 + (s - 1) * 0.35}"/>`);
    parts.push(`<text class="fb-label" x="10" y="${y(s) + 4}">${['e', 'B', 'G', 'D', 'A', 'E'][s - 1]}</text>`);
  }
  // Fret numbers.
  for (let f = Math.max(1, from); f <= to; f++) {
    parts.push(`<text class="fb-num" x="${left + (f - from - 0.5) * fretW}" y="${top + strGap * 5 + 28}" text-anchor="middle">${f}</text>`);
  }
  // Dots.
  for (const d of dots) {
    if (d.fret < from || d.fret > to || (from > 0 && d.fret === from)) continue;
    const cx = x(d.fret);
    const cy = y(d.string);
    const kind = d.kind ?? 'note';
    const label = d.label ?? (showNames ? noteName(midiAt(d.string, d.fret)) : '');
    parts.push(`<g class="fb-dot fb-${kind}"><circle cx="${cx}" cy="${cy}" r="${kind === 'ghost' ? 8 : 11}"/>`);
    if (label !== '' && kind !== 'ghost') parts.push(`<text x="${cx}" y="${cy + 4}" text-anchor="middle">${esc(label)}</text>`);
    if (d.order != null) parts.push(`<text class="fb-order" x="${cx + 12}" y="${cy - 10}">${d.order}</text>`);
    parts.push('</g>');
  }
  parts.push('</svg>');
  return parts.join('');
}

/** Small vertical chord box. `voicing` is a fret array low E → high e, or a fret string. */
export function chordBoxSVG(symbol, voicing) {
  const frets = typeof voicing === 'string' ? parseFrets(voicing) : voicing ?? findVoicing(symbol);
  const w = 96;
  const h = 128;
  if (!frets) return `<svg class="chordbox" viewBox="0 0 ${w} ${h}"><text x="${w / 2}" y="20" text-anchor="middle" class="cb-name">${esc(symbol)}</text><text x="${w / 2}" y="70" text-anchor="middle" class="cb-none">?</text></svg>`;
  const played = frets.filter((f) => f != null && f > 0);
  const minF = played.length ? Math.min(...played) : 1;
  const maxF = played.length ? Math.max(...played) : 1;
  const base = maxF <= 4 ? 1 : minF;
  const left = 18;
  const top = 34;
  const sg = 13;
  const fg = 17;
  const parts = [`<svg class="chordbox" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(symbol)} chord">`];
  parts.push(`<text x="${w / 2}" y="16" text-anchor="middle" class="cb-name">${esc(symbol)}</text>`);
  if (base > 1) parts.push(`<text x="4" y="${top + fg * 0.7}" class="cb-base">${base}</text>`);
  for (let i = 0; i <= 4; i++) {
    const cls = i === 0 && base === 1 ? 'cb-nut' : 'cb-fret';
    parts.push(`<line class="${cls}" x1="${left}" y1="${top + i * fg}" x2="${left + sg * 5}" y2="${top + i * fg}"/>`);
  }
  for (let s = 0; s < 6; s++) parts.push(`<line class="cb-string" x1="${left + s * sg}" y1="${top}" x2="${left + s * sg}" y2="${top + 4 * fg}"/>`);
  const c = parseChord(symbol);
  frets.forEach((f, i) => {
    const cx = left + i * sg;
    if (f == null) parts.push(`<text x="${cx}" y="${top - 6}" text-anchor="middle" class="cb-mute">×</text>`);
    else if (f === 0) parts.push(`<circle cx="${cx}" cy="${top - 9}" r="3.5" class="cb-open"/>`);
    else {
      const row = f - base + 0.5;
      const isRoot = c && midiAt(6 - i, f) % 12 === c.root;
      parts.push(`<circle cx="${cx}" cy="${top + row * fg}" r="5.5" class="${isRoot ? 'cb-root' : 'cb-dot'}"/>`);
    }
  });
  parts.push('</svg>');
  return parts.join('');
}

/** Dots for a voicing, ready for fretboardSVG. */
export function voicingDots(symbol, voicing) {
  const frets = typeof voicing === 'string' ? parseFrets(voicing) : voicing ?? findVoicing(symbol);
  const c = parseChord(symbol);
  if (!frets) return [];
  return frets
    .map((f, i) => (f == null ? null : { string: 6 - i, fret: f, kind: c && midiAt(6 - i, f) % 12 === c.root ? 'root' : 'note' }))
    .filter(Boolean);
}

/** Dots for a scale in a fret window. */
export function scaleDots(scale, from, to) {
  return scalePositions(scale, { from, to }).map((p) => ({ string: p.string, fret: p.fret, kind: p.isRoot ? 'root' : 'note' }));
}
