// Worlds view: the library of experiences, your own worlds, and import.

import { $, $$, esc, el, download, fileName, toast } from './dom.js';
import { allWorlds } from '../worlds.js';
import { store } from '../store.js';
import { LAB_PRESETS } from '../devices/labpresets.js';
import { PROFILES } from '../devices/profiles.js';
import { formatTime, hashSeed, rng } from '../core/util.js';
import { isLabPresetKey } from '../engine/experience.js';

let root;
let app;
let worlds = [];
let filter = 'all';
let query = '';

const CATEGORY_LABEL = { all: 'All', landscape: 'Landscapes', journey: 'Journeys', jam: 'Jams', song: 'Songs', lesson: 'Lessons', lab: 'Lab', mine: 'Mine' };

export function mount(el_, app_) {
  root = el_;
  app = app_;
  root.innerHTML = `
    <div class="lib-hero">
      <div>
        <h1>Worlds</h1>
        <p class="lede">Each world is a piece of music your rig plays with you. You record a few seeds; the pedals keep growing, ageing and renewing them for as long as you let it run.</p>
      </div>
      <div class="lib-actions">
        <label class="btn ghost">Import world…<input type="file" accept=".json,application/json" multiple hidden id="lib-file"></label>
        <a class="btn" href="#studio">Ask an AI for a new world</a>
      </div>
    </div>
    <div class="lib-filters">
      <div class="chips" id="lib-chips"></div>
      <input type="search" id="lib-search" placeholder="Search worlds, moods, styles…" aria-label="Search worlds">
    </div>
    <div class="cards" id="lib-cards"></div>
    <aside class="drawer" id="lib-drawer" hidden></aside>`;
  $('#lib-file', root).addEventListener('change', (e) => { app.importFiles([...e.target.files]); e.target.value = ''; });
  $('#lib-search', root).addEventListener('input', (e) => { query = e.target.value.toLowerCase(); render(); });
  root.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-filter]');
    if (chip) { filter = chip.dataset.filter; render(); return; }
    const card = e.target.closest('.card[data-id]');
    if (card) {
      const w = worlds.find((x) => x.id === card.dataset.id && x.source === card.dataset.source);
      if (w) showDetails(w);
    }
  });
  refresh();
}

export async function refresh() {
  worlds = await allWorlds();
  render();
}

export function show() {
  refresh();
}

function render() {
  const cats = ['all', ...new Set(worlds.map((w) => w.world?.category).filter(Boolean))];
  if (worlds.some((w) => w.source === 'mine')) cats.push('mine');
  $('#lib-chips', root).innerHTML = cats.map((c) => `<button data-filter="${c}" class="chip${c === filter ? ' on' : ''}">${CATEGORY_LABEL[c] ?? c}</button>`).join('');
  const list = worlds.filter((w) => {
    if (filter === 'mine' && w.source !== 'mine') return false;
    if (filter !== 'all' && filter !== 'mine' && w.world?.category !== filter) return false;
    if (!query) return true;
    const hay = `${w.raw.title} ${w.raw.subtitle ?? ''} ${w.raw.description ?? ''} ${(w.raw.tags ?? []).join(' ')} ${w.raw.style ?? ''}`.toLowerCase();
    return hay.includes(query);
  });
  const cards = $('#lib-cards', root);
  cards.innerHTML = list.map(cardHTML).join('') || '<p class="empty">No worlds match. Try another filter, or ask an AI for a new one in Studio.</p>';
  for (const c of $$('canvas.thumb', cards)) drawThumb(c);
}

function cardHTML(w) {
  const raw = w.raw;
  const s = w.summary ?? {};
  const pal = (raw.palette ?? []).join(',');
  const badges = [];
  if (s.endless) badges.push('endless');
  else if (s.minutes) badges.push(`${s.minutes} min`);
  if (s.seeds) badges.push(`${s.seeds} seed${s.seeds === 1 ? '' : 's'}`);
  if (raw.rig?.destructive !== false && JSON.stringify(raw).match(/"(resample|replace|erase)"/)) badges.push('rewrites loops');
  if (!w.ok) badges.push('has errors');
  return `
  <article class="card${w.ok ? '' : ' bad'}" data-id="${esc(w.id)}" data-source="${w.source}" tabindex="0">
    <canvas class="thumb" width="320" height="150" data-seed="${esc(w.id)}" data-palette="${esc(pal)}" data-cat="${esc(raw.category ?? '')}"></canvas>
    <div class="card-body">
      <span class="kicker">${esc(CATEGORY_LABEL[raw.category] ?? raw.category ?? 'World')}${w.source === 'mine' ? ' · yours' : ''}</span>
      <h3>${esc(raw.title)}</h3>
      ${raw.subtitle ? `<p class="sub">${esc(raw.subtitle)}</p>` : ''}
      <div class="badges">${badges.map((b) => `<span class="badge${b === 'has errors' ? ' warn' : b === 'rewrites loops' ? ' note' : ''}">${esc(b)}</span>`).join('')}</div>
    </div>
  </article>`;
}

/** Generative thumbnail: rings and drifting fragments in the world's palette. */
function drawThumb(c) {
  const ctx = c.getContext('2d');
  const pal = (c.dataset.palette || '#13283a,#f0866a,#7ad1c1,#efe1c6').split(',');
  const r = rng(hashSeed(c.dataset.seed));
  const w = c.width;
  const h = c.height;
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, pal[0]);
  g.addColorStop(1, '#07090d');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const cx = w * (0.3 + r() * 0.4);
  const cy = h * (0.4 + r() * 0.3);
  const rings = 2 + Math.floor(r() * 5);
  for (let i = 0; i < rings; i++) {
    ctx.strokeStyle = pal[2 % pal.length] + 'aa';
    ctx.globalAlpha = 0.6 - i * 0.08;
    ctx.lineWidth = 1 + r() * 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 18 + i * 14, (18 + i * 14) * 0.6, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const n = 60 + Math.floor(r() * 120);
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2;
    const d = 20 + r() * 140;
    ctx.fillStyle = (r() < 0.6 ? pal[1] : pal[3] ?? pal[1]) + 'cc';
    const s = 1 + r() * 2.5;
    ctx.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.55, s, s);
  }
}

export function showDetails(w) {
  const d = $('#lib-drawer', root);
  const world = w.world;
  const raw = w.raw;
  const phases = world?.phases ?? [];
  const tmp = world?.rig.tmpPreset;
  const lab = isLabPresetKey(tmp) ? LAB_PRESETS[tmp.slice(4).toUpperCase()] : null;
  const physical = world?.rig.physical ?? [];
  d.innerHTML = `
    <button class="close" aria-label="Close">×</button>
    <span class="kicker">${esc(CATEGORY_LABEL[raw.category] ?? 'World')}</span>
    <h2>${esc(raw.title)}</h2>
    ${raw.subtitle ? `<p class="sub">${esc(raw.subtitle)}</p>` : ''}
    <p>${esc(raw.description ?? '')}</p>
    ${w.ok ? '' : `<div class="problems"><b>This world has problems:</b><ul>${w.errors.slice(0, 6).map((e) => `<li><code>${esc(e.path)}</code> ${esc(e.message)}</li>`).join('')}</ul></div>`}
    <dl class="facts">
      <dt>Tempo</dt><dd>${world?.tempo.bpm ?? '?'} BPM${raw.key ? ` · ${esc(raw.key)} ${esc(raw.scale ?? '')}` : ''}</dd>
      <dt>Length</dt><dd>${w.summary?.endless ? 'Endless (keeps evolving until you stop it)' : `${w.summary?.minutes ?? '?'} minutes`}</dd>
      <dt>Uses</dt><dd>${(w.summary?.devices ?? []).map((x) => PROFILES[x]?.name ?? x).join(', ') || '—'}</dd>
      ${lab ? `<dt>Tone Master Pro</dt><dd>${esc(lab.name)}</dd>` : ''}
    </dl>
    ${physical.length ? `<h4>Before you start</h4><ul class="physical">${physical.map((p) => `<li><b>${esc(PROFILES[p.device]?.name ?? p.device ?? '')}</b> ${esc(p.text ?? p.note ?? '')}</li>`).join('')}</ul>` : ''}
    <h4>The journey</h4>
    <ol class="phase-list">${phases.map((p) => `<li><b>${esc(p.title)}</b> <span class="muted">${p.lengthSec === Infinity ? 'endless' : p.lengthSec == null ? `${p.seeds.length} seeds` : formatTime(p.lengthSec)}</span>${p.text ? `<br><span class="muted">${esc(p.text)}</span>` : ''}</li>`).join('')}</ol>
    ${world?.forever?.cycle?.length ? `<p class="muted">Then cycles through ${world.forever.cycle.length} phases forever, never quite the same twice.</p>` : ''}
    <div class="drawer-actions">
      <button class="btn primary" data-act="open" ${w.ok ? '' : 'disabled'}>Enter this world</button>
      <button class="btn ghost" data-act="edit">Open in Studio</button>
      <button class="btn ghost" data-act="download">Download</button>
      ${w.source === 'mine' ? '<button class="btn ghost danger" data-act="delete">Delete</button>' : ''}
    </div>`;
  d.hidden = false;
  d.onclick = (e) => {
    if (e.target.closest('.close')) { d.hidden = true; return; }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'open') { d.hidden = true; app.open(w); }
    if (act === 'edit') { d.hidden = true; app.views.studio.openText(JSON.stringify(raw, null, 2)); location.hash = '#studio'; }
    if (act === 'download') download(fileName(raw.title, '.sonora.json'), JSON.stringify(raw, null, 2));
    if (act === 'delete') {
      if (confirm(`Delete “${raw.title}” from your worlds? This can't be undone.`)) { store.deleteWorld(w.id); d.hidden = true; refresh(); toast('Deleted.'); }
    }
  };
}
