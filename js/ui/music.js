// Renders a world's "music" block: chord boxes, a big fretboard and plain text.

import { esc } from './dom.js';
import { chordBoxSVG, fretboardSVG, voicingDots, scaleDots } from '../music/fretboard.js';
import { findVoicing, parseFrets, parseScale, rootPosition, midiAt } from '../music/theory.js';

function chordItems(music) {
  return (music.chords ?? []).map((c) => (typeof c === 'string' ? { chord: c } : c));
}

/** Choose the fretboard window and dots for one view of the music. */
export function boardFor(music, focus = 0) {
  const chords = chordItems(music);
  if (chords.length) {
    const item = chords[Math.min(focus, chords.length - 1)];
    const frets = item.frets ? parseFrets(item.frets) : findVoicing(item.chord, { near: item.position ?? 0 });
    const dots = voicingDots(item.chord, frets);
    const played = dots.map((d) => d.fret).filter((f) => f > 0);
    const lo = played.length ? Math.min(...played) : 0;
    const from = lo <= 3 ? 0 : lo - 1;
    if (music.scale && music.showScale !== false) {
      const scaleD = scaleDots(music.scale, from, from + 7).filter((s) => !dots.some((d) => d.string === s.string && d.fret === s.fret)).map((d) => ({ ...d, kind: 'ghost' }));
      dots.push(...scaleD);
    }
    return { from, to: Math.max(from + 7, Math.max(0, ...played) + 2), dots, title: item.chord };
  }
  if (Array.isArray(music.riff) && music.riff.length) {
    const dots = [];
    music.riff.forEach((n, i) => {
      if (n.rest) return;
      const existing = dots.find((d) => d.string === n.string && d.fret === n.fret);
      if (existing) existing.order += `,${i + 1}`;
      else dots.push({ string: n.string, fret: n.fret, kind: n.harmonic ? 'target' : 'note', order: `${i + 1}`, label: n.harmonic ? '◇' : undefined });
    });
    const fr = dots.map((d) => d.fret);
    const lo = Math.min(...fr);
    const from = lo <= 3 ? 0 : lo - 1;
    return { from, to: Math.max(from + 7, Math.max(...fr) + 2), dots, title: music.riffTitle ?? 'Play these notes in order' };
  }
  if (music.scale) {
    const s = parseScale(music.scale);
    const pos = music.position ?? rootPosition(s);
    const from = Math.max(0, pos - 1);
    return { from, to: from + 8, dots: scaleDots(music.scale, from, from + 8), title: music.scale };
  }
  return null;
}

export function musicHTML(music, { focus = 0, big = true } = {}) {
  if (!music) return '';
  const parts = [];
  const chords = chordItems(music);
  if (chords.length) {
    parts.push(`<div class="chord-row">${chords.map((c, i) => `<button class="chord-btn${i === focus ? ' on' : ''}" data-focus="${i}" title="Show ${esc(c.chord)} on the neck">${chordBoxSVG(c.chord, c.frets ? parseFrets(c.frets) : findVoicing(c.chord, { near: c.position ?? 0 }))}${c.bars ? `<span class="bars">${c.bars} bar${c.bars === 1 ? '' : 's'}</span>` : ''}</button>`).join('')}</div>`);
  }
  const board = boardFor(music, focus);
  if (board && big) parts.push(`<div class="board">${fretboardSVG(board)}</div>`);
  const lines = [];
  if (music.rhythm) lines.push(`<b>Rhythm</b> ${esc(music.rhythm)}`);
  if (music.feel) lines.push(`<b>Feel</b> ${esc(music.feel)}`);
  if (music.scale && chords.length) lines.push(`<b>Notes that fit</b> ${esc(music.scale)} (faint dots)`);
  if (music.tab) lines.push(`<pre class="tab">${esc(music.tab)}</pre>`);
  if (music.wah) lines.push(`<b>Wah</b> ${esc(music.wah)}`);
  if (lines.length) parts.push(`<div class="music-notes">${lines.map((l) => `<p>${l}</p>`).join('')}</div>`);
  parts.push('<button class="ghost small hear" data-hear>Hear it</button>');
  return `<div class="music" data-music>${parts.join('')}</div>`;
}

/** MIDI notes to audition for the focused view. */
export function auditionNotes(music, focus = 0) {
  const board = boardFor(music, focus);
  if (!board) return [];
  return board.dots.filter((d) => d.kind !== 'ghost').sort((a, b) => b.string - a.string).map((d) => midiAt(d.string, d.fret));
}
