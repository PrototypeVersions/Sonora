// Journal: past sessions, saved moments ("happy accidents") and recorded takes.

import { $, esc, toast, download, fileName } from './dom.js';
import { store, loadTake, deleteTake } from '../store.js';
import { formatTime } from '../core/util.js';
import { entry } from '../worlds.js';

let root;
let app;

export function mount(el, app_) {
  root = el;
  app = app_;
  root.innerHTML = `
    <div class="lib-hero"><div><h1>Journal</h1><p class="lede">Every session, every moment you saved, every take you recorded. Turn a moment into a new world, or send a take and its notes to an AI to make the next version better.</p></div>
    <div class="lib-actions"><button class="btn ghost" id="jr-export">Export journal</button></div></div>
    <div id="jr-list" class="journal"></div>`;
  $('#jr-export', root).addEventListener('click', () => download(`Sonora_journal_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(store.journal(), null, 2)));
  root.addEventListener('click', onClick);
  root.addEventListener('change', (e) => {
    const n = e.target.closest('[data-notes]');
    if (n) store.updateEntry(n.dataset.notes, { notes: n.value });
  });
}

export function show() {
  render();
}

function stars(id, rating) {
  return `<span class="stars">${[1, 2, 3, 4, 5].map((i) => `<button data-rate="${id}" data-v="${i}" class="${i <= rating ? 'on' : ''}" aria-label="${i} stars">★</button>`).join('')}</span>`;
}

function render() {
  const list = store.journal();
  const box = $('#jr-list', root);
  if (!list.length) { box.innerHTML = '<p class="empty">Nothing here yet. Enter a world, then save moments or record takes while it plays.</p>'; return; }
  box.innerHTML = list.map((e) => `
    <article class="jr-entry" data-id="${esc(e.id)}">
      <header><h3>${esc(e.title)}</h3><span class="muted">${new Date(e.startedAt).toLocaleString()} · ${formatTime(e.seconds ?? 0)}</span>${stars(e.id, e.rating ?? 0)}<button class="btn ghost small danger" data-del="${esc(e.id)}">Delete</button></header>
      <textarea data-notes="${esc(e.id)}" placeholder="Notes: what worked, what to change next time…">${esc(e.notes ?? '')}</textarea>
      ${(e.snapshots ?? []).length ? `<h4>Saved moments</h4><ul class="snaps">${e.snapshots.map((s) => `<li><b>${esc(s.name)}</b> <span class="muted">${s.phase ? `${esc(s.phase)} · ` : ''}${formatTime(s.at ?? 0)}</span>
        <button class="btn ghost small" data-load="${esc(e.id)}|${esc(s.id)}">Put the rig back like this</button>
        <button class="btn ghost small" data-world="${esc(e.id)}|${esc(s.id)}">Make a world from it</button></li>`).join('')}</ul>` : ''}
      ${(e.takes ?? []).length ? `<h4>Takes</h4><ul class="takes">${e.takes.map((t) => `<li><span>${formatTime(t.seconds)} · ${esc(t.source ?? '')}</span> <button class="btn ghost small" data-play="${esc(t.id)}">Play</button> <button class="btn ghost small" data-dl="${esc(t.id)}">Download</button> <audio data-audio="${esc(t.id)}" controls hidden></audio></li>`).join('')}</ul>` : ''}
      <button class="btn ghost small" data-brief="${esc(e.id)}">Copy session notes for an AI</button>
    </article>`).join('');
}

async function onClick(e) {
  const t = e.target;
  const rate = t.closest('[data-rate]');
  if (rate) { store.updateEntry(rate.dataset.rate, { rating: Number(rate.dataset.v) }); render(); return; }
  const del = t.closest('[data-del]');
  if (del) {
    if (!confirm('Delete this journal entry and its takes? This can\'t be undone.')) return;
    const en = store.journal().find((x) => x.id === del.dataset.del);
    for (const tk of en?.takes ?? []) await deleteTake(tk.id);
    store.deleteEntry(del.dataset.del);
    render();
    return;
  }
  const findSnap = (key) => {
    const [eid, sid] = key.split('|');
    return store.journal().find((x) => x.id === eid)?.snapshots?.find((s) => s.id === sid);
  };
  const ld = t.closest('[data-load]');
  if (ld) {
    const s = findSnap(ld.dataset.load);
    if (s) { app.rig.restore(s.state, { glide: 3, force: true }); toast('The rig is gliding back to that moment.'); }
    return;
  }
  const mw = t.closest('[data-world]');
  if (mw) {
    const s = findSnap(mw.dataset.world);
    if (!s) return;
    const { exp1, exp2, ...tmp } = s.state.tmp ?? {};
    const raw = {
      sonora: 1,
      title: s.name,
      subtitle: `Grown from a moment in ${s.world ?? 'a session'}`,
      description: 'A world that starts from a saved moment and drifts gently around it.',
      category: 'landscape',
      tempo: { bpm: 80 },
      start: { mood: s.state.mood, blooper: s.state.blooper, tmp },
      phases: [{ id: 'around', title: 'Around the moment', length: 'endless', behaviors: [
        { type: 'drift', target: 'mood.time', min: Math.max(0, s.state.mood.time - 0.15), max: Math.min(1, s.state.mood.time + 0.15), speed: 0.4 },
        { type: 'drift', target: 'mood.mix', min: Math.max(0, s.state.mood.mix - 0.15), max: Math.min(1, s.state.mood.mix + 0.15), speed: 0.3 },
        { type: 'breathe', target: 'blooper.layers', min: 0.6, max: 1, period: '48 bars' },
      ] }],
    };
    app.views.studio.openText(JSON.stringify(raw, null, 2));
    location.hash = '#studio';
    return;
  }
  const pl = t.closest('[data-play]');
  if (pl) {
    const blob = await loadTake(pl.dataset.play);
    if (!blob) { toast('That take is no longer stored in this browser.', 'error'); return; }
    const audio = root.querySelector(`[data-audio="${pl.dataset.play}"]`);
    audio.src = URL.createObjectURL(blob);
    audio.hidden = false;
    audio.play();
    return;
  }
  const dl = t.closest('[data-dl]');
  if (dl) {
    const blob = await loadTake(dl.dataset.dl);
    if (blob) download(fileName(`Sonora take ${dl.dataset.dl}`, '.webm'), blob);
    return;
  }
  const br = t.closest('[data-brief]');
  if (br) {
    const en = store.journal().find((x) => x.id === br.dataset.brief);
    const lines = [
      `Sonora session: ${en.title} (${formatTime(en.seconds ?? 0)}), rated ${en.rating ?? 0}/5.`,
      en.notes ? `My notes: ${en.notes}` : '',
      (en.snapshots ?? []).length ? `Moments I saved: ${en.snapshots.map((s) => `${s.name} → ${JSON.stringify(s.state)}`).join('; ')}` : '',
      en.log?.length ? `What happened:\n${en.log.map((l) => `${formatTime(l.t)} ${l.text}`).join('\n')}` : '',
      'Please write an improved version of this world as a Sonora world file, keeping what I liked and changing what I didn\'t.',
    ].filter(Boolean).join('\n\n');
    await navigator.clipboard.writeText(lines).catch(() => {});
    toast('Session notes copied. Paste them into Claude or ChatGPT together with the world file.');
  }
}
