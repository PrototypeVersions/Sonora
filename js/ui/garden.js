// The garden: the living tape's panel. Each tile is one fragment of your
// playing (or one of its offspring); tiles glow while they sound, and their
// rings show energy. Click a tile to bring it forward or let it go.

import { $, esc, toast } from './dom.js';
import { pedalHTML } from './pedals.js';
import { NOTE_NAMES } from '../tape/analysis.js';

const TRANSFORM_MARK = { reverse: '⟲', octaveDown: '↓8', octaveUp: '↑8', stretch: '⇔', smear: '≈', slice: '✂' };

export function gardenHTML() {
  return `
  <section class="garden" id="garden">
    <header class="garden-head">
      <div>
        <h3>Living tape</h3>
        <p class="muted" id="gd-line">Asleep. It keeps the last four minutes of your playing, so you can still keep a phrase after you've played it.</p>
      </div>
      <div class="garden-actions">
        <button class="btn ghost" id="gd-wake" title="Let the tape play from your phrases even when the world doesn't use it">Wake the tape</button>
        <button class="btn primary" id="gd-keep" title="Keep the phrase you just played (K)">Keep that <kbd>K</kbd></button>
        <button class="btn ghost" id="gd-bloom" title="Bring another voice forward">Bloom</button>
        <button class="btn ghost" id="gd-thin" title="Let the weakest voice fade">Thin</button>
        <button class="btn ghost" id="gd-birth" title="Ask the strongest voice for offspring">Offspring</button>
        <button class="btn ghost danger" id="gd-clear" title="Empty the garden">Clear</button>
      </div>
    </header>
    <div class="garden-body">
      <div class="season" id="gd-season"><span class="season-chord">—</span><span class="season-key"></span></div>
      <div class="tiles" id="gd-tiles"><p class="muted empty">Nothing planted yet. Play a phrase, leave a little silence after it, and it will take root.</p></div>
      <div class="garden-knobs" id="gd-knobs">${pedalHTML('tape', { compact: true })}</div>
    </div>
  </section>`;
}

let lastSig = '';

export function bindGarden(root, app) {
  const tape = app.tape;
  const act = async (fn) => {
    if (!tape.ready) {
      const ok = await app.ensureAudio();
      if (!ok) return;
    }
    fn();
  };
  $('#gd-wake', root).addEventListener('click', () => act(() => {
    app.saveSettings({ tapeAwake: !app.settings.tapeAwake });
    app.updateTapeAwake();
  }));
  $('#gd-keep', root).addEventListener('click', () => act(() => keep(app)));
  $('#gd-bloom', root).addEventListener('click', () => act(() => tape.action('bloom')));
  $('#gd-thin', root).addEventListener('click', () => act(() => tape.action('thin')));
  $('#gd-birth', root).addEventListener('click', () => act(() => tape.action('rebirth')));
  $('#gd-clear', root).addEventListener('click', () => act(() => {
    if (tape.eco.garden.size && !confirmClear()) return;
    tape.clear();
  }));
  $('#gd-tiles', root).addEventListener('click', (e) => {
    const t = e.target.closest('.tile');
    if (t && tape.ready) tape.toggleFragment(t.dataset.id);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'k' && e.key !== 'K') return;
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (app.view !== 'play') return;
    e.preventDefault();
    act(() => keep(app));
  });
  tape.on('offspring', ({ child, transform }) => app.conductor.log(`New growth: ${child.label} (${transform}, generation ${child.generation}).`, 'loop'));
  tape.on('season', (e) => app.conductor.log(`Season: ${e.name}`, 'device'));
  tape.on('rejected', ({ auto }) => { if (!auto) toast("Couldn't find a loop in that; try a phrase with a little repetition."); });
}

function confirmClear() {
  // A plain confirm is fine here: it's the player's own click.
  return globalThis.confirm?.('Empty the living tape? Every kept phrase and its offspring will be gone.') ?? true;
}

async function keep(app) {
  const frag = await app.tape.keep();
  if (frag) {
    toast(`Kept: ${frag.label} (${frag.seconds.toFixed(1)} s)`);
    if (!app.tape.awake) toast('The tape is asleep; wake it to hear your garden.', 'info');
  } else {
    toast('Nothing loud enough in the last few seconds to keep.');
  }
}

export function updateGarden(root, app) {
  const tape = app.tape;
  const wake = $('#gd-wake', root);
  if (!wake) return;
  wake.textContent = tape.awake ? (app.settings.tapeAwake ? 'Let it sleep' : 'Awake (world)') : 'Wake the tape';
  wake.disabled = tape.awake && !app.settings.tapeAwake;
  root.querySelector('#garden').classList.toggle('awake', !!tape.awake);
  if (!tape.ready) return;
  const snap = tape.snapshot();
  const st = snap.stats;
  $('#gd-line', root).textContent = tape.awake
    ? `${st.voices} voice${st.voices === 1 ? '' : 's'} sounding · ${st.fragments} in the garden · generation ${st.generation} · listening to ${tape.inputLabel || 'nothing yet'}`
    : `Asleep · ${st.fragments} in the garden. It keeps the last four minutes of your playing, so "Keep that" still works.`;
  const season = $('#gd-season', root);
  season.querySelector('.season-chord').textContent = snap.chord?.name ?? '—';
  season.querySelector('.season-key').textContent = `${NOTE_NAMES[snap.key.root]} ${snap.key.mode}`;
  // Re-render tiles only when the set changes; update glow every frame.
  const sig = snap.fragments.map((f) => f.id).join(',');
  const tiles = $('#gd-tiles', root);
  if (sig !== lastSig) {
    lastSig = sig;
    tiles.innerHTML = snap.fragments.length
      ? snap.fragments.slice().reverse().map(tileHTML).join('')
      : '<p class="muted empty">Nothing planted yet. Play a phrase, leave a little silence after it, and it will take root.</p>';
  }
  for (const f of snap.fragments) {
    const el = tiles.querySelector(`.tile[data-id="${f.id}"]`);
    if (!el) continue;
    const v = f.voice;
    el.classList.toggle('sounding', !!v && v.stage !== 'withering');
    el.classList.toggle('withering', v?.stage === 'withering');
    el.style.setProperty('--energy', v ? v.energy.toFixed(2) : 0);
    el.style.setProperty('--fit', f.fit.toFixed(2));
  }
}

function tileHTML(f) {
  const max = Math.max(0.001, ...f.peaks);
  const bars = f.peaks.map((p, i) => {
    const h = Math.max(1, (p / max) * 26);
    return `<rect x="${i * 2}" y="${15 - h / 2}" width="1.4" height="${h.toFixed(1)}"/>`;
  }).join('');
  const mark = f.transform ? TRANSFORM_MARK[f.transform] ?? '' : '';
  return `<button class="tile gen-${Math.min(f.generation, 4)}" data-id="${esc(f.id)}" title="${esc(f.label)} · ${f.seconds.toFixed(1)} s · generation ${f.generation}${f.transform ? ` (${f.transform})` : ''}">
    <svg viewBox="0 0 128 30" preserveAspectRatio="none" aria-hidden="true">${bars}</svg>
    <span class="tile-label">${mark ? `<b>${mark}</b> ` : ''}${esc(f.label.replace(/ · .*$/, ''))}</span>
    <span class="tile-gen">${f.generation ? `g${f.generation}` : f.source === 'keep' ? 'kept' : f.source === 'bars' ? 'seed' : ''}</span>
  </button>`;
}
