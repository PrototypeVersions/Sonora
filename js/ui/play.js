// Play view: perform a world.

import { $, $$, esc, toast, download, fileName } from './dom.js';
import { Visualizer } from './visualizer.js';
import { pedalHTML, bindPedals, updatePedals } from './pedals.js';
import { musicHTML, auditionNotes } from './music.js';
import { formatTime, uid } from '../core/util.js';
import { PROFILES } from '../devices/profiles.js';
import { LAB_PRESETS, loadLabSlots } from '../devices/labpresets.js';
import { isLabPresetKey } from '../engine/experience.js';
import { store, saveTake } from '../store.js';
import { gardenHTML, bindGarden, updateGarden } from './garden.js';

let root;
let app;
let viz;
let timer;
let countIn = null; // { startBar }
let recording = null; // { endBar, startBar, label }
let focus = 0;
let currentCard = null; // { type, data }
let recorder = null;

export function mount(el, app_) {
  root = el;
  app = app_;
  root.innerHTML = `
    <div class="play-empty" id="play-empty">
      <h1>Nothing playing yet</h1>
      <p class="lede">Choose a world to enter. Each one tells you what to record, then keeps the music alive with your pedals.</p>
      <a class="btn primary" href="#worlds">Browse worlds</a>
    </div>
    <div class="play" id="play" hidden>
      <div class="play-head">
        <div class="ph-title">
          <span class="kicker" id="pl-kicker"></span>
          <h1 id="pl-title"></h1>
          <p id="pl-phase" class="phase-line"></p>
        </div>
        <div class="ph-controls">
          <button class="btn primary big" id="pl-start">Begin</button>
          <button class="btn ghost" id="pl-next" title="Move to the next phase on the next bar" disabled>Next phase</button>
          <button class="btn ghost" id="pl-invite" title="Ask the world for something to play" disabled>Invite me</button>
          <button class="btn ghost" id="pl-snap" title="Save the rig exactly as it is now">Save this moment</button>
          <button class="btn ghost" id="pl-rec" title="Record what you hear to the journal">● Record take</button>
        </div>
        <div class="ph-meta">
          <span class="clock" id="pl-clock">0:00</span>
          <span class="bpm" id="pl-bpm"></span>
          <label class="switch" title="Sonora answers seeds and invitations by itself and the virtual guitarist plays them (demo)"><input type="checkbox" id="pl-auto"><span>Autopilot</span></label>
        </div>
      </div>
      <div class="play-main">
        <div class="stage">
          <canvas id="pl-viz" aria-label="Living picture of the rig"></canvas>
          <div class="count" id="pl-count" hidden></div>
          <div class="recbadge" id="pl-recbadge" hidden></div>
          <div class="vital" title="How alive the music is. The homeostat steps in near the edges."><span>alive</span><div class="vital-bar"><i id="pl-vital"></i></div></div>
          <div class="ribbon" id="pl-ribbon"></div>
        </div>
        <aside class="now" id="pl-now"></aside>
      </div>
      <div class="pedals" id="pl-pedals">${pedalHTML('mood')}${pedalHTML('blooper')}${pedalHTML('tmp', { compact: true })}</div>
      <div id="pl-garden">${gardenHTML()}</div>
      <details class="river" open>
        <summary>What's happening <span class="muted" id="pl-alive"></span></summary>
        <ol id="pl-log"></ol>
      </details>
    </div>`;

  viz = new Visualizer($('#pl-viz', root), {
    rig: app.rig,
    metrics: app.metrics,
    getBlooper: () => (app.sim.ready ? app.sim.blooperState : null),
    getStatus: () => app.conductor.status(),
  });
  bindPedals($('#pl-pedals', root), app.rig);
  bindPedals($('#gd-knobs', root), app.rig);
  bindGarden(root, app);

  $('#pl-start', root).addEventListener('click', async () => {
    if (app.conductor.running) app.stopWorld();
    else {
      await app.startWorld();
      $('#pl-start', root).textContent = 'Stop';
      $('#pl-start', root).classList.remove('primary');
      $('#pl-next', root).disabled = false;
      $('#pl-invite', root).disabled = false;
    }
  });
  $('#pl-next', root).addEventListener('click', () => { app.conductor.pendingPhaseChange = 'next'; toast('Moving on at the next bar.'); });
  $('#pl-invite', root).addEventListener('click', () => { if (!app.conductor.invite('any')) toast('An invitation is already waiting, or the world is busy recording.'); });
  $('#pl-snap', root).addEventListener('click', () => {
    const name = prompt('Name this moment:', `${app.conductor.phase?.title ?? 'Moment'} · ${formatTime(app.conductor.now)}`);
    if (name !== null) app.snapshot(name || 'Happy accident');
  });
  $('#pl-rec', root).addEventListener('click', toggleTake);
  $('#pl-auto', root).checked = !!app.settings.autopilot;
  $('#pl-auto', root).addEventListener('change', (e) => {
    app.saveSettings({ autopilot: e.target.checked, demoGuitar: e.target.checked || app.settings.demoGuitar });
    toast(e.target.checked ? 'Autopilot on: the world plays itself, and the virtual guitarist records the seeds.' : 'Autopilot off: you play the seeds.');
  });

  $('#pl-now', root).addEventListener('click', (e) => {
    const b = e.target.closest('[data-do]');
    if (b) {
      const c = app.conductor;
      switch (b.dataset.do) {
        case 'ready': app.ensureAudio().then(() => c.seedReady()); break;
        case 'skip': c.skipSeed(); break;
        case 'accept': c.acceptInvitation(); break;
        case 'decline': c.declineInvitation(); break;
        case 'saved': {
          const slot = Number(b.dataset.slot);
          c.loops.markSaved(slot, b.dataset.label);
          currentCard = c.currentSeed && c.seedState === 'waiting' ? { type: 'seed', data: { seed: c.currentSeed, index: c.seedIndex, total: c.phase.seeds.length } } : null;
          renderNow(true);
          break;
        }
        default: break;
      }
      return;
    }
    const fb = e.target.closest('[data-focus]');
    if (fb) { focus = Number(fb.dataset.focus); renderNow(true); return; }
    if (e.target.closest('[data-hear]')) {
      const music = currentCard?.data?.music ?? currentCard?.data?.seed?.music;
      app.ensureAudio().then(() => app.sim.audition(auditionNotes(music, focus)));
    }
  });

  const c = app.conductor;
  c.on('phase', () => { renderHead(); renderRibbon(); });
  c.on('seed', (s) => { focus = 0; currentCard = s ? { type: 'seed', data: s } : null; renderNow(true); });
  c.on('seed-state', () => renderNow());
  c.on('invite', (inv) => { focus = 0; if (inv) currentCard = { type: 'invite', data: inv }; else if (currentCard?.type === 'invite') currentCard = null; renderNow(true); });
  c.on('count-in', (e) => { countIn = { startBar: e.startBar, label: e.label }; });
  c.on('record-start', (e) => { countIn = null; recording = { endBar: e.endBar, startBar: e.endBar - e.bars, label: e.label, as: e.as }; });
  c.on('record-end', () => { recording = null; });
  c.on('save-manual', (e) => { currentCard = { type: 'save', data: e }; renderNow(true); });
  c.on('message', (m) => toast(m));
  c.on('log', addLog);
  c.on('end', () => toast('The world has reached its end; it keeps sounding until you stop.'));
}

export function show() {
  viz.resize();
  viz.start();
  clearInterval(timer);
  timer = setInterval(update, 66);
}

export function loaded(w) {
  $('#play-empty', root).hidden = true;
  $('#play', root).hidden = false;
  const world = w.world;
  viz.setPalette(world.palette);
  root.style.setProperty('--world-accent', world.palette?.[1] ?? '#f0866a');
  app.rig.applyState(world.start);
  app.rig.applyState(world.phases[0]?.state ?? {});
  $('#pl-log', root).innerHTML = '';
  focus = 0;
  currentCard = { type: 'intro', data: world };
  renderHead();
  renderRibbon();
  renderNow(true);
  stopped();
}

export function stopped() {
  const b = $('#pl-start', root);
  if (!b) return;
  b.textContent = 'Begin';
  b.classList.add('primary');
  $('#pl-next', root).disabled = true;
  $('#pl-invite', root).disabled = true;
  countIn = null;
  recording = null;
  if (recorder) toggleTake();
}

export function tempoChanged() {
  $('#pl-bpm', root).textContent = `${Math.round(app.transport.bpm)} BPM`;
}

function renderHead() {
  const w = app.current?.world;
  if (!w) return;
  $('#pl-kicker', root).textContent = `${w.category}${w.key ? ` · ${w.key} ${w.scale ?? ''}` : ''}`;
  $('#pl-title', root).textContent = w.title;
  const p = app.conductor.phase;
  $('#pl-phase', root).innerHTML = p ? `<b>${esc(p.title)}</b>${p.text ? ` — ${esc(p.text)}` : ''}` : esc(w.subtitle ?? '');
  $('#pl-bpm', root).textContent = `${w.tempo.bpm} BPM`;
}

function renderRibbon() {
  const w = app.current?.world;
  if (!w) return;
  const cur = app.conductor.phaseIndex;
  $('#pl-ribbon', root).innerHTML = w.phases.map((p, i) => {
    const flex = p.lengthSec === Infinity ? 3 : p.lengthSec == null ? 1.2 : Math.max(0.6, Math.min(4, p.lengthSec / 120));
    return `<div class="seg${i === cur ? ' on' : i < cur ? ' done' : ''}" style="flex:${flex}" title="${esc(p.title)}"><i></i><span>${esc(p.title)}</span></div>`;
  }).join('') + (w.forever?.cycle?.length ? `<div class="seg loop" title="Then cycles forever">∞${app.conductor.cycleCount ? ` ${app.conductor.cycleCount}` : ''}</div>` : '');
}

function setupCard(world) {
  const tmp = world.rig.tmpPreset;
  const key = isLabPresetKey(tmp) ? tmp.slice(4).toUpperCase() : null;
  const slots = loadLabSlots();
  const steps = [];
  if (app.settings.setup !== 'desk' && key) steps.push(`Tone Master Pro: Sonora will call up <b>${esc(LAB_PRESETS[key].name)}</b> (preset ${slots[key] ?? '?'}).`);
  for (const p of world.rig.physical) steps.push(`<b>${esc(PROFILES[p.device]?.name ?? p.device ?? '')}</b> ${esc(p.text ?? p.note ?? '')}`);
  if (world.rig.looper === 'tape') steps.push('This world records into Sonora’s <b>living tape</b>, not the Blooper. Nothing on your pedals is erased; your phrases grow into a garden you can hear in the panel below.');
  else if (world.rig.destructive !== false) steps.push('This world may <b>erase and re-record Blooper loops</b>. Save anything you want to keep first.');
  steps.push('Guitar volume up, tone where you like it. Wah parked unless the world cues it.');
  return `
    <div class="card-now intro">
      <span class="kicker">Before you begin</span>
      <h3>${esc(world.title)}</h3>
      <p>${esc(world.description ?? '')}</p>
      <ul class="checklist">${steps.map((s) => `<li>${s}</li>`).join('')}</ul>
      <p class="muted">Press <b>Begin</b>. Sonora sets the pedals, starts the clock and tells you what to play first.${app.settings.autopilot ? ' Autopilot is on, so the virtual guitarist will play the seeds.' : ''}</p>
    </div>`;
}

function renderNow(full = false) {
  const box = $('#pl-now', root);
  const c = app.conductor;
  const card = currentCard;
  if (!card) {
    const st = c.status();
    const alive = st.behaviors.filter((b) => b.active);
    box.innerHTML = `
      <div class="card-now quiet">
        <span class="kicker">${c.running ? 'Listening and growing' : 'Ready'}</span>
        <h3>${c.running ? 'Play along, or just listen' : 'Press Begin'}</h3>
        <p class="muted">${c.running ? 'The world is evolving on its own. Pick up the guitar whenever you like; it will invite you when it wants something new.' : ''}</p>
        ${alive.length ? `<h4>Alive right now</h4><ul class="alive">${alive.slice(0, 10).map((b) => `<li><span class="tag">${esc(b.type)}</span> ${esc(b.label ?? b.target ?? '')}</li>`).join('')}</ul>` : ''}
        ${app.current?.world?.scale || app.current?.world?.key ? `<h4>Notes that fit</h4>${musicHTML({ scale: `${app.current.world.key ?? 'A'} ${app.current.world.scale ?? 'major pentatonic'}` }, { focus: 0 })}` : ''}
      </div>`;
    return;
  }
  if (card.type === 'intro') { box.innerHTML = setupCard(card.data); return; }
  if (card.type === 'save') {
    box.innerHTML = `
      <div class="card-now save">
        <span class="kicker">Keep this loop</span>
        <h3>Save to Blooper slot ${card.data.slot}</h3>
        <p>Sonora can't save Blooper loops by MIDI on your setup yet. To keep <b>${esc(card.data.label ?? 'this loop')}</b> for later: flip the Blooper's save toggle right, step to slot ${card.data.slot}, hold the <b>left</b> footswitch until the lights go red, then flip back to the middle.</p>
        <button class="btn primary" data-do="saved" data-slot="${card.data.slot}" data-label="${esc(card.data.label ?? '')}">Done, it's saved</button>
        <button class="btn ghost" data-do="saved" data-slot="0">Skip</button>
      </div>`;
    return;
  }
  const isSeed = card.type === 'seed';
  const seed = isSeed ? card.data.seed : card.data;
  const state = isSeed ? c.seedState : 'waiting';
  if (!full && box.dataset.state === state && box.dataset.key === (seed.title ?? '')) return;
  box.dataset.state = state;
  box.dataset.key = seed.title ?? '';
  const rec = seed.record;
  const recText = rec ? `${rec.bars} bars · ${rec.as === 'overdub' ? 'added as a new layer' : rec.as === 'replace' ? 'replaces the current loop' : 'starts a fresh loop'}` : 'just play along';
  const buttons = isSeed
    ? (state === 'waiting' ? `<button class="btn primary big" data-do="ready">I'm ready, count me in</button><button class="btn ghost" data-do="skip">Skip</button>`
      : state === 'counting' ? '<p class="status">Get ready… recording starts on the next bar.</p>'
        : state === 'recording' ? '<p class="status rec">Recording, keep playing</p>' : '')
    : `<button class="btn primary big" data-do="accept">${rec ? 'Count me in' : 'OK'}</button><button class="btn ghost" data-do="decline">Not now</button>`;
  box.innerHTML = `
    <div class="card-now ${isSeed ? 'seed' : 'invite'}">
      <span class="kicker">${isSeed ? `Seed ${card.data.index + 1} of ${card.data.total}` : 'Invitation'}</span>
      <h3>${esc(seed.title ?? 'Play something')}</h3>
      <p class="instr">${esc(seed.text ?? '')}</p>
      ${musicHTML(seed.music, { focus })}
      <p class="muted rec-note">${esc(recText)}</p>
      <div class="now-actions">${buttons}</div>
    </div>`;
}

function addLog(entry) {
  const ol = $('#pl-log', root);
  if (!ol) return;
  const li = document.createElement('li');
  li.className = `k-${entry.kind}`;
  li.innerHTML = `<time>${formatTime(entry.t)}</time> ${esc(entry.text)}`;
  ol.prepend(li);
  while (ol.children.length > 120) ol.lastElementChild.remove();
}

function update() {
  if (app.view !== 'play') { viz.stop(); clearInterval(timer); return; }
  const c = app.conductor;
  const tr = app.transport;
  updatePedals($('#pl-pedals', root), app.rig, { blooperSim: app.sim.ready ? app.sim.blooperState : null });
  updatePedals($('#gd-knobs', root), app.rig, {});
  updateGarden(root, app);
  $('#pl-clock', root).textContent = formatTime(c.running ? c.now : 0);
  $('#pl-vital', root).style.width = `${Math.round((c.homeostat?.vitality ?? 0) * 100)}%`;
  // Count-in and recording overlays.
  const beat = tr.beatPosition();
  const cnt = $('#pl-count', root);
  if (countIn && tr.running) {
    const remaining = countIn.startBar * tr.beatsPerBar - beat;
    if (remaining > 0 && remaining <= tr.beatsPerBar) { cnt.hidden = false; cnt.textContent = Math.ceil(remaining); }
    else cnt.hidden = true;
  } else cnt.hidden = true;
  const rb = $('#pl-recbadge', root);
  if (recording && tr.running) {
    const done = Math.max(0, Math.floor(beat / tr.beatsPerBar) - recording.startBar + 1);
    rb.hidden = false;
    rb.textContent = `● ${recording.as === 'overdub' ? 'OVERDUB' : 'REC'} ${Math.min(done, recording.endBar - recording.startBar)}/${recording.endBar - recording.startBar}`;
  } else rb.hidden = true;
  // Ribbon progress.
  const seg = $('#pl-ribbon .seg.on i', root);
  const p = c.phase;
  if (seg && p) {
    const prog = Number.isFinite(p.lengthSec) ? Math.min(1, (c.now - c.phaseStart) / p.lengthSec) : p.lengthSec == null ? (c.seedIndex / Math.max(1, p.seeds.length)) : ((c.now - c.phaseStart) % 120) / 120;
    seg.style.width = `${Math.round(prog * 100)}%`;
  }
  const st = c.status();
  $('#pl-alive', root).textContent = c.running ? `· ${st.behaviors.filter((b) => b.active).length} processes alive · loop generation ${st.generation}` : '';
  if (!currentCard && c.running && Math.random() < 0.02) renderNow();
}

async function toggleTake() {
  const btn = $('#pl-rec', root);
  if (recorder) {
    recorder.stop();
    return;
  }
  // A take is everything you hear: your rig (or the simulator) plus the living tape.
  await app.ensureAudio();
  const dest = app.sim.ctx.createMediaStreamDestination();
  if (app.listener.mode === 'device' && app.listener.node) app.listener.node.connect(dest);
  else app.sim.master.connect(dest);
  if (app.tape.ready) app.tape.limiter.connect(dest);
  const stream = dest.stream;
  const chunks = [];
  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
  recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : {});
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const started = Date.now();
  recorder.onstop = async () => {
    const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
    recorder = null;
    btn.textContent = '● Record take';
    btn.classList.remove('rec');
    const id = uid('take');
    try {
      await saveTake(id, blob);
      const take = { id, seconds: Math.round((Date.now() - started) / 1000), at: new Date().toISOString(), world: app.current?.world?.title ?? '', source: app.listener.mode === 'device' ? app.listener.deviceLabel : 'Simulator' };
      if (app.session) {
        const e = store.journal().find((x) => x.id === app.session.id);
        store.updateEntry(app.session.id, { takes: [...(e?.takes ?? []), take] });
      } else {
        store.addEntry({ id: uid('s'), title: `Take · ${take.world || 'free play'}`, startedAt: take.at, seconds: take.seconds, rating: 0, notes: '', snapshots: [], takes: [take] });
      }
      toast(`Take saved to the journal (${take.seconds}s).`);
    } catch (err) {
      download(fileName(`Sonora take ${new Date().toISOString().slice(0, 16)}`, '.webm'), blob);
      toast('Saved the take as a download (browser storage was unavailable).', 'error');
    }
  };
  recorder.start(1000);
  btn.textContent = '■ Stop take';
  btn.classList.add('rec');
}
