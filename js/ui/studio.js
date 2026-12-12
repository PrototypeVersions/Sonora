// Studio: write or edit worlds, validate them live, and ask an AI for new ones.

import { $, esc, toast, download, fileName, copyText } from './dom.js';
import { validateWorld } from '../engine/experience.js';
import { buildBrief } from '../engine/brief.js';
import { BEHAVIOR_DOCS } from '../engine/behaviors.js';
import { PROFILES } from '../devices/profiles.js';
import { store } from '../store.js';
import { entry } from '../worlds.js';

let root;
let app;
let pendingText = null;
let exampleText = '';

const TEMPLATE = {
  sonora: 1,
  title: 'Untitled world',
  subtitle: 'A short line about the feeling',
  description: 'What happens, in two or three sentences.',
  category: 'landscape',
  tags: ['ambient'],
  palette: ['#10202e', '#f0866a', '#7ad1c1', '#f2e4c8'],
  tempo: { bpm: 72 },
  key: 'A',
  scale: 'minor pentatonic',
  rig: { setup: 'lab', tmpPreset: 'lab:B' },
  start: { mood: { mix: 0.45, channels: 'wet' }, blooper: { volume: 0.8 } },
  phases: [
    { id: 'seed', title: 'Seeds', kind: 'gather', seeds: [
      { title: 'A drone', text: 'Let the open A string ring. Strike it softly on beat 1 of every bar.', music: { riff: [{ string: 5, fret: 0 }] }, record: { bars: 4, as: 'new' } },
    ] },
    { id: 'drift', title: 'Drift', length: 'endless', behaviors: [
      { type: 'drift', target: 'mood.time', min: 0.3, max: 0.8, speed: 0.5 },
      { type: 'breathe', target: 'mood.mix', min: 0.3, max: 0.7, period: '32 bars' },
    ] },
  ],
};

export function mount(el, app_) {
  root = el;
  app = app_;
  root.innerHTML = `
    <div class="studio">
      <section class="panel editor">
        <div class="hw-head"><h2>World editor</h2>
          <div class="row">
            <button class="btn ghost small" id="st-new">New</button>
            <button class="btn ghost small" id="st-format">Tidy</button>
            <button class="btn ghost small" id="st-save">Save to my worlds</button>
            <button class="btn ghost small" id="st-dl">Download</button>
            <button class="btn primary small" id="st-play">Play it</button>
          </div>
        </div>
        <textarea id="st-text" spellcheck="false" aria-label="World JSON"></textarea>
        <div class="validation" id="st-valid"></div>
      </section>
      <section class="panel ai">
        <h2>Ask an AI for a world</h2>
        <p>Describe the experience you want. Sonora writes a complete brief: your rig, the file format, what makes a good world, and an example. Paste it into Claude or ChatGPT, then drop the file it gives you anywhere on this page.</p>
        <textarea id="st-idea" placeholder="e.g. An extraordinarily beautiful, endlessly evolving soundscape that starts with peaceful melodies, becomes orchestral, passes through mysterious electronic textures and returns home. Tell me exactly what to play first."></textarea>
        <div class="row">
          <button class="btn primary" id="st-brief">Copy brief for Claude / ChatGPT</button>
          <label class="switch"><input type="checkbox" id="st-example" checked><span>Include an example world</span></label>
        </div>
        <p class="muted small">Using Claude often? The repository includes a Claude skill (<code>skill/sonora-world</code>) so you can simply say “make me a Sonora world for…” in any chat.</p>
        <details class="ref"><summary>Quick reference</summary>
          <h4>Behaviors</h4><ul>${Object.entries(BEHAVIOR_DOCS).map(([k, v]) => `<li><code>${k}</code> ${esc(v)}</li>`).join('')}</ul>
          <h4>Settings</h4>${['mood', 'blooper', 'tmp', 'tape'].map((d) => `<p><b>${esc(PROFILES[d].name)}</b><br>${PROFILES[d].params.map((p) => `<code>${d}.${p.id}</code>`).join(' ')}</p>`).join('')}
          <h4>Conditions</h4><p><code>silence</code> <code>intensity</code> <code>density</code> <code>brightness</code> <code>pitch</code> <code>playing</code> <code>minutes</code> <code>phase</code> <code>phaseMinutes</code> <code>bar</code> <code>vitality</code> <code>stagnation</code> <code>blooper.generation</code> <code>every(16)</code> <code>chance(0.3)</code></p>
          <p>Full format: <a href="docs/WORLD_FORMAT.md" target="_blank" rel="noopener">docs/WORLD_FORMAT.md</a></p>
        </details>
      </section>
    </div>`;
  const ta = $('#st-text', root);
  ta.value = pendingText ?? JSON.stringify(TEMPLATE, null, 2);
  let t;
  ta.addEventListener('input', () => { clearTimeout(t); t = setTimeout(validate, 250); });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const s = ta.selectionStart;
      ta.setRangeText('  ', s, ta.selectionEnd, 'end');
    }
  });
  $('#st-new', root).addEventListener('click', () => { if (confirm('Start a new world from the template? Unsaved changes will be lost.')) { ta.value = JSON.stringify(TEMPLATE, null, 2); validate(); } });
  $('#st-format', root).addEventListener('click', () => { try { ta.value = JSON.stringify(JSON.parse(ta.value), null, 2); validate(); } catch (e) { toast(`Not valid JSON yet: ${e.message}`, 'error'); } });
  $('#st-save', root).addEventListener('click', () => {
    const r = validate();
    if (!r.world) return;
    store.saveWorld({ ...JSON.parse(ta.value), id: r.world.id });
    toast(r.ok ? `Saved “${r.world.title}” to your worlds.` : 'Saved, but it still has problems to fix.');
    app.views.worlds.refresh();
  });
  $('#st-dl', root).addEventListener('click', () => { const r = validate(); download(fileName(r.world?.title ?? 'world', '.sonora.json'), ta.value); });
  $('#st-play', root).addEventListener('click', () => {
    const r = validate();
    if (!r.ok) { toast('Fix the problems listed under the editor first.', 'error'); return; }
    const raw = JSON.parse(ta.value);
    app.open(entry(raw, 'mine'));
  });
  $('#st-brief', root).addEventListener('click', async () => {
    const idea = $('#st-idea', root).value.trim();
    if (!idea) { toast('Describe the experience you want first.', 'error'); return; }
    if (!exampleText) {
      try { exampleText = JSON.stringify(await (await fetch('experiences/glass-forest.sonora.json')).json(), null, 2); } catch { exampleText = JSON.stringify(TEMPLATE, null, 2); }
    }
    const brief = buildBrief(idea, { example: $('#st-example', root).checked ? exampleText : null });
    await copyText(brief);
    toast('Brief copied. Paste it into Claude or ChatGPT, then drop the file it gives you on this page.');
  });
  validate();
}

export function show() {
  if (pendingText != null) {
    $('#st-text', root).value = pendingText;
    pendingText = null;
    validate();
  }
}

export function openText(text) {
  pendingText = text;
  if (root && $('#st-text', root)) { $('#st-text', root).value = text; pendingText = null; validate(); }
}

function validate() {
  const ta = $('#st-text', root);
  const r = validateWorld(ta.value);
  const box = $('#st-valid', root);
  if (r.ok && !r.warnings.length) box.innerHTML = `<p class="ok">✓ Valid world: <b>${esc(r.world.title)}</b> · ${r.world.phases.length} phases</p>`;
  else {
    box.innerHTML = `${r.ok ? `<p class="ok">✓ Valid, with notes</p>` : `<p class="bad">${r.errors.length} problem${r.errors.length === 1 ? '' : 's'} to fix</p>`}
      <ul>${r.errors.map((e) => `<li class="err"><code>${esc(e.path || '(file)')}</code> ${esc(e.message)}</li>`).join('')}${r.warnings.map((w) => `<li class="warn"><code>${esc(w.path)}</code> ${esc(w.message)}</li>`).join('')}</ul>`;
  }
  return r;
}
