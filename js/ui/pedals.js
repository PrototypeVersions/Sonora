// Virtual pedal panels. Knobs show exactly what Sonora has set (the pedals
// can't report their own state). Dragging a knob takes it over by hand: the
// parameter is held so automation doesn't fight you, until you release it.

import { esc } from './dom.js';
import { PROFILES } from '../devices/profiles.js';

const LAYOUT = {
  mood: {
    title: 'MOOD',
    knobs: [['time', 'mix', 'length'], ['modifyWet', 'clock', 'modifyLoop']],
    switches: ['wetMode', 'routing', 'loopMode'],
    extra: ['channels'],
  },
  blooper: {
    title: 'blooper',
    knobs: [['volume', 'layers', 'repeats'], ['modA', 'stability', 'modB']],
    switches: ['modASlot', 'mode', 'modBSlot'],
    extra: ['modAOn', 'modBOn'],
  },
  tmp: {
    title: 'Tone Master Pro',
    knobs: [['exp1', 'exp2'], ['exp3', 'exp4']],
    switches: [],
    extra: ['fs1', 'fs2', 'fs3', 'fs4', 'fs5', 'fs6', 'fs7', 'fs8', 'scene'],
  },
  tape: {
    title: 'Tape',
    knobs: [['level', 'bed', 'space', 'tilt'], ['density', 'mutation', 'duck']],
    switches: [],
    extra: ['harvest'],
  },
};

const SHORT = { harvest: 'Harvest', duck: 'Room', modifyWet: 'Modify', modifyLoop: 'Modify', exp1: 'Exp 1', exp2: 'Exp 2', exp3: 'Exp 3', exp4: 'Exp 4', fs1: 'FS 1', fs2: 'FS 2', fs3: 'FS 3', fs4: 'FS 4', fs5: 'FS 5', fs6: 'FS 6', fs7: 'FS 7', fs8: 'FS 8', modASlot: 'Mod A', modBSlot: 'Mod B', wetMode: 'Wet', loopMode: 'Loop' };

function knobSVG(path, label, colour) {
  return `
  <div class="knob" data-path="${path}" tabindex="0" role="slider" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100">
    <svg viewBox="0 0 60 60" aria-hidden="true">
      <circle class="k-track" cx="30" cy="30" r="24"/>
      <path class="k-arc" d="" stroke="${colour}"/>
      <circle class="k-body" cx="30" cy="30" r="17"/>
      <line class="k-ptr" x1="30" y1="30" x2="30" y2="15"/>
    </svg>
    <span class="k-label">${esc(label)}</span>
    <span class="k-val"></span>
    <button class="k-lock" title="Held by hand - click to hand back to the world" aria-label="Release ${esc(label)}">✋</button>
  </div>`;
}

function arcPath(v) {
  const a0 = -135;
  const a1 = -135 + 270 * v;
  const r = 24;
  const p = (a) => [30 + r * Math.sin((a * Math.PI) / 180), 30 - r * Math.cos((a * Math.PI) / 180)];
  const [x0, y0] = p(a0);
  const [x1, y1] = p(a1);
  const large = a1 - a0 > 180 ? 1 : 0;
  return v <= 0.001 ? '' : `M${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 ${large} 1 ${x1.toFixed(2)},${y1.toFixed(2)}`;
}

export function pedalHTML(deviceId, { compact = false } = {}) {
  const prof = PROFILES[deviceId];
  const lay = LAYOUT[deviceId];
  const spec = (id) => prof.params.find((p) => p.id === id);
  const knobs = lay.knobs.map((row) => `<div class="knob-row">${row.map((id) => knobSVG(`${deviceId}.${id}`, SHORT[id] ?? spec(id).label, prof.colour)).join('')}</div>`).join('');
  const sw = lay.switches.map((id) => {
    const s = spec(id);
    return `<div class="switch3" data-path="${deviceId}.${id}" title="${esc(s.hint ?? s.label)}">
      <span class="s-label">${esc(SHORT[id] ?? s.label)}${s.verified === 'guess' ? '<sup title="Unconfirmed on hardware - see Hardware Lab">?</sup>' : ''}</span>
      <div class="s-opts">${s.options.map((o) => `<button data-value="${esc(o.id)}">${esc(o.label)}</button>`).join('')}</div>
    </div>`;
  }).join('');
  const extra = lay.extra.map((id) => {
    const s = spec(id);
    if (s.kind === 'toggle') return `<button class="pill-toggle" data-path="${deviceId}.${id}" title="${esc(s.hint ?? s.label)}">${esc(SHORT[id] ?? s.label)}</button>`;
    return `<label class="mini-select">${esc(s.label)}${s.verified === 'guess' ? '<sup>?</sup>' : ''}<select data-path="${deviceId}.${id}">${s.options.map((o) => `<option value="${esc(o.id)}">${esc(o.label)}</option>`).join('')}</select></label>`;
  }).join('');
  const transport = deviceId === 'blooper' ? `
    <div class="bl-state"><span class="bl-dot"></span><span class="bl-text">empty</span><span class="bl-ring"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15"/><path class="bl-pos" d=""/></svg></span></div>
    <div class="bl-transport">
      ${['record', 'play', 'overdub', 'stop', 'undo', 'redo', 'erase'].map((a) => `<button data-action="${a}" title="${a}">${a === 'record' ? '●' : a === 'play' ? '▶' : a === 'overdub' ? '⊕' : a === 'stop' ? '■' : a === 'undo' ? '↶' : a === 'redo' ? '↷' : '✕'}</button>`).join('')}
    </div>` : '';
  return `
  <section class="pedal pedal-${deviceId}${compact ? ' compact' : ''}" data-device="${deviceId}" style="--accent:${prof.colour}">
    <header><h3>${esc(lay.title)}</h3>${prof.port ? `<span class="ch" title="MIDI channel">ch <b data-ch="${deviceId}"></b></span>` : '<span class="ch">in Sonora</span>'}</header>
    ${knobs}
    ${sw ? `<div class="switches">${sw}</div>` : ''}
    ${extra ? `<div class="extras">${extra}</div>` : ''}
    ${transport}
  </section>`;
}

/** Wire knob dragging, switches and buttons for all pedals inside root. */
export function bindPedals(root, rig, { onAction } = {}) {
  let drag = null;
  root.addEventListener('pointerdown', (e) => {
    const k = e.target.closest('.knob');
    if (!k || e.target.closest('.k-lock')) return;
    const path = k.dataset.path;
    drag = { path, y: e.clientY, start: Number(rig.get(path)) || 0, el: k };
    k.setPointerCapture(e.pointerId);
    rig.lock(path, true);
    e.preventDefault();
  });
  root.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const v = Math.min(1, Math.max(0, drag.start + (drag.y - e.clientY) / 160));
    rig.set(drag.path, v, { force: true, source: 'hand' });
    rig.flush();
  });
  const end = () => { drag = null; };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
  root.addEventListener('keydown', (e) => {
    const k = e.target.closest('.knob');
    if (!k) return;
    const step = e.shiftKey ? 0.1 : 0.02;
    const d = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? step : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -step : 0;
    if (!d) return;
    e.preventDefault();
    rig.lock(k.dataset.path, true);
    rig.set(k.dataset.path, Math.min(1, Math.max(0, (Number(rig.get(k.dataset.path)) || 0) + d)), { force: true, source: 'hand' });
    rig.flush();
  });
  root.addEventListener('dblclick', (e) => {
    const k = e.target.closest('.knob');
    if (k) { rig.lock(k.dataset.path, false); }
  });
  root.addEventListener('click', (e) => {
    const lock = e.target.closest('.k-lock');
    if (lock) { rig.lock(lock.closest('.knob').dataset.path, false); return; }
    const opt = e.target.closest('.switch3 button');
    if (opt) {
      const path = opt.closest('.switch3').dataset.path;
      rig.set(path, opt.dataset.value, { force: true, source: 'hand' });
      rig.flush();
      return;
    }
    const pill = e.target.closest('.pill-toggle');
    if (pill) {
      const path = pill.dataset.path;
      rig.set(path, !rig.get(path), { force: true, source: 'hand' });
      rig.flush();
      return;
    }
    const act = e.target.closest('[data-action]');
    if (act && act.closest('.pedal-blooper')) {
      rig.action('blooper', act.dataset.action);
      onAction?.(act.dataset.action);
    }
  });
  root.addEventListener('change', (e) => {
    const sel = e.target.closest('select[data-path]');
    if (sel) { rig.set(sel.dataset.path, sel.value, { force: true, source: 'hand' }); rig.flush(); }
  });
}

/** Refresh every visible pedal from the rig (call ~15 times a second). */
export function updatePedals(root, rig, extra = {}) {
  for (const k of root.querySelectorAll('.knob')) {
    const path = k.dataset.path;
    const v = Number(rig.get(path)) || 0;
    if (k._v === v && k._locked === isLocked(rig, path)) continue;
    k._v = v;
    k._locked = isLocked(rig, path);
    k.querySelector('.k-ptr').setAttribute('transform', `rotate(${-135 + 270 * v} 30 30)`);
    k.querySelector('.k-arc').setAttribute('d', arcPath(v));
    k.querySelector('.k-val').textContent = Math.round(v * 100);
    k.setAttribute('aria-valuenow', Math.round(v * 100));
    k.classList.toggle('locked', k._locked);
  }
  for (const s of root.querySelectorAll('.switch3')) {
    const v = String(rig.get(s.dataset.path));
    for (const b of s.querySelectorAll('button')) b.classList.toggle('on', b.dataset.value === v);
  }
  for (const p of root.querySelectorAll('.pill-toggle')) p.classList.toggle('on', !!rig.get(p.dataset.path));
  for (const sel of root.querySelectorAll('select[data-path]')) {
    const v = String(rig.get(sel.dataset.path));
    if (sel.value !== v && document.activeElement !== sel) sel.value = v;
  }
  for (const ch of root.querySelectorAll('[data-ch]')) ch.textContent = rig.devices[ch.dataset.ch].channel;
  const bl = root.querySelector('.pedal-blooper .bl-state');
  if (bl) {
    const st = extra.blooperSim ?? null;
    const state = st?.state ?? rig.blooper.state;
    bl.dataset.state = state;
    bl.querySelector('.bl-text').textContent = `${state}${rig.blooper.layers ? ` · ${st?.layers ?? rig.blooper.layers} layer${(st?.layers ?? rig.blooper.layers) === 1 ? '' : 's'}` : ''}${rig.blooper.generation ? ` · gen ${rig.blooper.generation}` : ''}`;
    const pos = st?.pos ?? 0;
    const a = pos * 2 * Math.PI;
    const x = 18 + 15 * Math.sin(a);
    const y = 18 - 15 * Math.cos(a);
    bl.querySelector('.bl-pos').setAttribute('d', pos > 0.001 ? `M18,3 A15,15 0 ${pos > 0.5 ? 1 : 0} 1 ${x.toFixed(2)},${y.toFixed(2)}` : '');
  }
}

function isLocked(rig, path) {
  const [d, p] = path.split('.');
  return rig.devices[d]?.locks.has(p) ?? false;
}
