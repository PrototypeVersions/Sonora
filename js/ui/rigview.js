// Rig view: setup, connections, lab presets, Hardware Lab (tests + calibration),
// direct control and the MIDI monitor.

import { $, $$, esc, toast, copyText } from './dom.js';
import { pedalHTML, bindPedals, updatePedals } from './pedals.js';
import { describeMessage } from '../core/midi.js';
import { LAB_PRESETS, loadLabSlots, saveLabSlots } from '../devices/labpresets.js';
import { Listener } from '../core/listen.js';

let root;
let app;
let timer;
const HW_KEY = 'sonora.hwlab';

const SETUPS = {
  lab: { label: 'Lab · THR as speaker', text: 'Tone Master Pro in the middle, MOOD and Blooper in its effects loops, THR30II as the speaker through its AUX input.' },
  headphones: { label: 'Lab · headphones', text: 'The same as Lab, listening on headphones from the Tone Master Pro.' },
  desk: { label: 'Desk · no Fender', text: 'Guitar → wah → MOOD → Blooper → THR30II guitar input. The Mac still drives both pedals by MIDI.' },
  sim: { label: 'Simulator only', text: 'No hardware. Everything plays in the browser so you can explore worlds anywhere.' },
};

function loadHw() {
  try { return JSON.parse(localStorage.getItem(HW_KEY) ?? '{}'); } catch { return {}; }
}
function saveHw(r) { try { localStorage.setItem(HW_KEY, JSON.stringify(r)); } catch { /* ignore */ } }

export function mount(el, app_) {
  root = el;
  app = app_;
  root.innerHTML = `
    <div class="rig-grid">
      <section class="panel" id="rig-setup">
        <h2>Your setup</h2>
        <div class="setup-options">${Object.entries(SETUPS).map(([k, s]) => `<label class="setup-opt"><input type="radio" name="setup" value="${k}"><span><b>${esc(s.label)}</b><br><small>${esc(s.text)}</small></span></label>`).join('')}</div>
        <div class="wiring" id="rig-wiring"></div>
      </section>

      <section class="panel" id="rig-conn">
        <h2>Connections</h2>
        <p class="muted" id="rig-midi-status"></p>
        <label class="field">Pedals MIDI port <small>(CME C2MIDI Pro → MIDIbox → MOOD and Blooper)</small><select id="rig-port-pedals"></select></label>
        <label class="field">Tone Master Pro MIDI port <small>(USB cable from the Mac)</small><select id="rig-port-tmp"></select></label>
        <div class="channels">
          <label>MOOD channel <input type="number" min="1" max="16" id="rig-ch-mood"></label>
          <label>Blooper channel <input type="number" min="1" max="16" id="rig-ch-blooper"></label>
          <label>TMP channel <input type="number" min="1" max="16" id="rig-ch-tmp"></label>
        </div>
        <label class="switch"><input type="checkbox" id="rig-mirror"><span>Show and hear the simulator alongside real hardware</span></label>
        <h3>Sound and listening</h3>
        <label class="switch"><input type="checkbox" id="rig-simaudio"><span>Simulator sound</span></label>
        <label class="field">Simulator volume <input type="range" min="0" max="1" step="0.01" id="rig-simvol"></label>
        <label class="switch"><input type="checkbox" id="rig-demo"><span>Virtual guitarist plays seeds in the simulator</span></label>
        <label class="field">Listen to <select id="rig-listen-dev"><option value="sim">Simulator guitar</option></select></label>
        <div class="meter-row"><button class="btn ghost" id="rig-listen">Start listening</button><div class="meter"><i id="rig-meter"></i></div></div>
        <p class="muted small">On the real rig choose the Tone Master Pro's USB audio input. Sonora uses it to hear intensity, silence and pitch, and to record takes.</p>
      </section>

      <section class="panel wide" id="rig-lab">
        <h2>Lab presets on the Tone Master Pro</h2>
        <p>Sonora switches between a few prepared presets. Each places the <b>MOOD in FX Loop 3</b> and the <b>Blooper in FX Loop 4</b> in a different order. Install them once: download each file, drag it into Pro Control's <b>My</b> presets, then type the preset number it landed in. Their expression controls come already assigned: Exp 1 = amp drive, Exp 2 = reverb darkness, Exp 3 = reverb mix and decay, Exp 4 = delay mix and feedback. Sonora's suggested numbers are 401-405.</p>
        <table class="lab-table">
          <thead><tr><th>Key</th><th>Preset</th><th>What it's for</th><th>File</th><th>Preset number</th><th></th></tr></thead>
          <tbody>${Object.entries(LAB_PRESETS).map(([k, p]) => `<tr><td><b>lab:${k}</b></td><td>${esc(p.name)}</td><td class="muted">${esc(p.use)}</td><td><a href="${p.file}" download>Download</a></td><td><input type="number" min="1" max="504" data-lab="${k}"></td><td><button class="btn ghost small" data-labtest="${k}">Recall</button></td></tr>`).join('')}</tbody>
        </table>
      </section>

      <section class="panel wide" id="rig-hw">
        <div class="hw-head"><h2>Hardware Lab</h2><div><button class="btn ghost small" id="hw-report">Copy hardware report</button></div></div>
        <p>Some details of your pedals aren't documented, so Sonora checks them on the real thing. Run each test once when the gear is connected; the results are saved and change how Sonora drives the pedals.</p>
        <div class="hw-tests" id="hw-tests"></div>
      </section>

      <section class="panel wide" id="rig-direct">
        <div class="hw-head"><h2>Direct control</h2><div><button class="btn ghost small" id="rig-resend">Resend everything</button> <button class="btn ghost small danger" id="rig-panic">Bypass pedals</button></div></div>
        <p class="muted">Every control Sonora can reach. Dragging a knob holds it by hand (✋); double-click or press ✋ to hand it back.</p>
        <div class="pedals" id="rig-pedals">${pedalHTML('mood')}${pedalHTML('blooper')}${pedalHTML('tmp')}</div>
        <div class="slots">
          <h3>Blooper loop slots</h3>
          <div class="slot-grid">${Array.from({ length: 16 }, (_, i) => `<button class="slot" data-slot="${i + 1}" title="Recall slot ${i + 1}">${i + 1}</button>`).join('')}</div>
          <div class="row"><label>MOOD preset <input type="number" min="0" max="122" id="rig-moodpc" value="0"></label><button class="btn ghost small" id="rig-moodgo">Recall</button>
          <label>TMP preset <input type="number" min="1" max="504" id="rig-tmppc" value="401"></label><button class="btn ghost small" id="rig-tmpgo">Recall</button></div>
        </div>
      </section>

      <section class="panel wide" id="rig-monitor">
        <div class="hw-head"><h2>MIDI monitor</h2><label class="switch"><input type="checkbox" id="mon-pause"><span>Pause</span></label></div>
        <ol class="monitor" id="mon-list"></ol>
      </section>
    </div>`;

  // Setup.
  const s = app.settings;
  $$('input[name=setup]', root).forEach((r) => { r.checked = r.value === s.setup; });
  root.addEventListener('change', (e) => {
    if (e.target.name === 'setup') { app.saveSettings({ setup: e.target.value }); drawWiring(); }
  });
  drawWiring();

  // Ports.
  const fillPorts = () => {
    const outs = app.midi.outputs();
    for (const role of ['pedals', 'tmp']) {
      const sel = $(`#rig-port-${role}`, root);
      sel.innerHTML = `<option value="">— none (simulator) —</option>${outs.map((o) => `<option value="${esc(o.id)}">${esc(o.name)}${o.virtual ? ' (virtual)' : ''}</option>`).join('')}`;
      sel.value = app.midi.roles[role] ?? '';
    }
    const st = app.midi.status;
    $('#rig-midi-status', root).innerHTML = st === 'unsupported' ? '<b>This browser has no Web MIDI.</b> Open Sonora in Chrome or Edge to reach the hardware. The simulator still works.'
      : st === 'denied' ? '<b>MIDI permission was refused.</b> Allow MIDI for this site in Chrome\'s address bar, then reload.'
        : `${outs.filter((o) => !o.virtual).length} MIDI output(s) found.`;
  };
  app.midi.on('ports', fillPorts);
  app.midi.on('status', fillPorts);
  fillPorts();
  for (const role of ['pedals', 'tmp']) $(`#rig-port-${role}`, root).addEventListener('change', (e) => { app.midi.setRole(role, e.target.value); app.rig.resendAll(); toast(`${role === 'tmp' ? 'Tone Master Pro' : 'Pedals'} → ${e.target.selectedOptions[0].textContent}`); });
  for (const d of ['mood', 'blooper', 'tmp']) {
    const inp = $(`#rig-ch-${d}`, root);
    inp.value = app.rig.devices[d].channel;
    inp.addEventListener('change', () => { app.rig.setChannel(d, Number(inp.value)); app.rig.resendAll(); });
  }
  const mirror = $('#rig-mirror', root);
  mirror.checked = app.midi.mirrorToSim;
  mirror.addEventListener('change', () => app.midi.setMirror(mirror.checked));
  const simAudio = $('#rig-simaudio', root);
  simAudio.checked = !!s.simAudio;
  simAudio.addEventListener('change', async () => { await app.ensureAudio(); app.saveSettings({ simAudio: simAudio.checked, simAudioChosen: true }); });
  const vol = $('#rig-simvol', root);
  vol.value = s.simVolume ?? 0.8;
  vol.addEventListener('input', () => app.saveSettings({ simVolume: Number(vol.value) }));
  const demo = $('#rig-demo', root);
  demo.checked = s.demoGuitar !== false;
  demo.addEventListener('change', () => app.saveSettings({ demoGuitar: demo.checked }));

  // Listening.
  const devSel = $('#rig-listen-dev', root);
  const fillInputs = async () => {
    const inputs = await Listener.inputs();
    devSel.innerHTML = '<option value="sim">Simulator guitar</option>' + inputs.map((d) => `<option value="${esc(d.deviceId)}">${esc(d.label || 'Audio input')}</option>`).join('');
    devSel.value = app.settings.listenDevice ?? 'sim';
  };
  fillInputs();
  devSel.addEventListener('change', () => app.saveSettings({ listenDevice: devSel.value }));
  $('#rig-listen', root).addEventListener('click', async (e) => {
    if (app.listener.mode !== 'off') { app.listener.stop(); app.connectTapeInput(); app.saveSettings({ listen: false }); e.target.textContent = 'Start listening'; return; }
    if (await app.startListening(devSel.value)) { app.saveSettings({ listen: true }); e.target.textContent = 'Stop listening'; fillInputs(); }
  });

  // Lab preset slots.
  const slots = loadLabSlots();
  for (const inp of $$('[data-lab]', root)) {
    inp.value = slots[inp.dataset.lab] ?? '';
    inp.addEventListener('change', () => { const next = loadLabSlots(); next[inp.dataset.lab] = Number(inp.value) || null; saveLabSlots(next); toast(`lab:${inp.dataset.lab} → preset ${inp.value}`); });
  }
  root.addEventListener('click', (e) => {
    const lt = e.target.closest('[data-labtest]');
    if (lt) { const n = loadLabSlots()[lt.dataset.labtest]; if (n) { app.rig.tmpPreset(n); app.sim.useLabPreset(lt.dataset.labtest); toast(`Recalled preset ${n}`); } }
    const sl = e.target.closest('.slot[data-slot]');
    if (sl) { app.rig.blooperRecall(Number(sl.dataset.slot)); toast(`Blooper slot ${sl.dataset.slot}`); }
  });
  $('#rig-moodgo', root).addEventListener('click', () => app.rig.moodPreset(Number($('#rig-moodpc', root).value)));
  $('#rig-tmpgo', root).addEventListener('click', () => app.rig.tmpPreset(Number($('#rig-tmppc', root).value)));
  $('#rig-resend', root).addEventListener('click', () => { app.rig.resendAll(); toast('Sent every setting again.'); });
  $('#rig-panic', root).addEventListener('click', () => {
    app.rig.set('mood.channels', 'off', { force: true });
    app.rig.action('blooper', 'stop');
    app.rig.flush();
    toast('MOOD bypassed, Blooper stopped.');
  });
  bindPedals($('#rig-pedals', root), app.rig);

  renderTests();
  $('#hw-report', root).addEventListener('click', async () => {
    const report = { when: new Date().toISOString(), userAgent: navigator.userAgent, ports: app.midi.outputs().map((o) => o.name), roles: { pedals: app.midi.roleName('pedals'), tmp: app.midi.roleName('tmp') }, channels: Object.fromEntries(['mood', 'blooper', 'tmp'].map((d) => [d, app.rig.devices[d].channel])), calibration: app.rig.calibration, tests: loadHw(), labSlots: loadLabSlots() };
    await copyText(JSON.stringify(report, null, 2));
    toast('Hardware report copied. Paste it into a chat or docs/HARDWARE.md.');
  });

  // Monitor.
  app.midi.on('message', (m) => {
    if ($('#mon-pause', root)?.checked || app.view !== 'rig') return;
    const ol = $('#mon-list', root);
    const li = document.createElement('li');
    li.className = m.delivered ? '' : 'sim';
    li.textContent = `${m.role.padEnd(6)} ${describeMessage(m.bytes)}${m.delivered ? '' : '  (simulator only)'}`;
    ol.prepend(li);
    while (ol.children.length > 80) ol.lastElementChild.remove();
  });
}

export function show() {
  clearInterval(timer);
  timer = setInterval(() => {
    if (app.view !== 'rig') { clearInterval(timer); return; }
    updatePedals($('#rig-pedals', root), app.rig, { blooperSim: app.sim.ready ? app.sim.blooperState : null });
    $('#rig-meter', root).style.width = `${Math.round((app.metrics.level ?? 0) * 100)}%`;
    for (const s of $$('.slot', root)) s.classList.toggle('full', !!app.sim.blooperState?.slots?.[Number(s.dataset.slot) - 1]);
  }, 80);
}

// --------------------------------------------------------------- wiring

function drawWiring() {
  const setup = app.settings.setup;
  const box = $('#rig-wiring', root);
  if (setup === 'sim') { box.innerHTML = '<p class="muted">Nothing to plug in. Turn on Simulator sound and enter a world.</p>'; return; }
  const desk = setup === 'desk';
  const out = setup === 'headphones' ? 'Headphones' : 'THR30II AUX';
  const node = (x, y, w, label, sub, cls = '') => `<g class="wn ${cls}"><rect x="${x}" y="${y}" width="${w}" height="44" rx="8"/><text x="${x + w / 2}" y="${y + 19}" text-anchor="middle" class="wl">${esc(label)}</text>${sub ? `<text x="${x + w / 2}" y="${y + 34}" text-anchor="middle" class="ws">${esc(sub)}</text>` : ''}</g>`;
  const line = (d, cls = 'audio') => `<path class="w-${cls}" d="${d}" marker-end="url(#wa-${cls})"/>`;
  let svg;
  if (desk) {
    svg = `
      ${node(10, 20, 90, 'Guitar')}${node(120, 20, 90, 'Cry Baby')}${node(230, 20, 100, 'MOOD', 'in → out')}${node(350, 20, 100, 'Blooper', 'mono')}${node(470, 20, 120, 'THR30II', 'guitar input')}
      ${line('M100 42 H118')}${line('M210 42 H228')}${line('M330 42 H348')}${line('M450 42 H468')}
      ${node(10, 120, 110, 'Mac USB-C', '')}${node(150, 120, 130, 'CME C2MIDI Pro', 'black plug → MIDIbox IN')}${node(310, 120, 110, 'MIDIbox', 'needs power')}
      ${line('M120 142 H148', 'midi')}${line('M280 142 H308', 'midi')}${line('M365 120 V96 H280 V66', 'midi')}${line('M380 120 V90 H400 V66', 'midi')}
      <text x="430" y="150" class="ws">TRS cables → TAP/MIDI jacks</text>`;
  } else {
    svg = `
      ${node(10, 20, 80, 'Guitar')}${node(110, 20, 90, 'Cry Baby')}${node(220, 20, 160, 'Tone Master Pro', 'input 1')}${node(420, 20, 140, out, setup === 'headphones' ? 'phones out' : 'Hosa CMP-153')}
      ${line('M90 42 H108')}${line('M200 42 H218')}${line('M380 42 H418')}
      ${node(200, 100, 90, 'MOOD', 'FX Loop 3')}${node(310, 100, 90, 'Blooper', 'FX Loop 4')}
      ${line('M245 64 V98')}${line('M355 64 V98')}
      ${node(10, 190, 100, 'Mac USB-C 1', '→ TMP USB')}${node(130, 190, 120, 'Mac USB-C 2', 'CME C2MIDI Pro')}${node(280, 190, 100, 'MIDIbox', 'needs power')}
      ${line('M60 190 V86 H300 V66', 'midi')}${line('M250 212 H278', 'midi')}${line('M300 190 V170 H245 V146', 'midi')}${line('M355 190 V146', 'midi')}
      <text x="395" y="216" class="ws">TRS cables → TAP/MIDI jacks</text>`;
  }
  box.innerHTML = `<svg viewBox="0 0 600 ${desk ? 180 : 250}" class="wiring-svg" role="img" aria-label="Wiring diagram">
    <defs><marker id="wa-audio" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z"/></marker>
    <marker id="wa-midi" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z"/></marker></defs>
    ${svg}</svg>
    <p class="legend"><span class="la">— audio</span> <span class="lm">- - MIDI</span>${desk ? '' : ' · Loops: send → pedal input, pedal output → return. The USB-C to Micro-USB cable is for BLIP (Blooper updates and modifier banks).'}</p>`;
}

// --------------------------------------------------------------- Hardware Lab

function tests() {
  const rig = app.rig;
  const sweep = (path, back = 0.5) => {
    rig.set(path, 0, { force: true });
    rig.flush();
    rig.set(path, 1, { glide: 1.5, force: true });
    setTimeout(() => rig.set(path, back, { glide: 1, force: true }), 1700);
  };
  const raw = (dev, cc, v) => {
    const d = rig.devices[dev];
    app.midi.send(d.profile.port, [0xb0 | (d.channel - 1), cc, v]);
  };
  return [
    {
      id: 'mood-path', title: 'MIDI reaches the MOOD',
      text: 'Check the MIDIbox is powered and its TRS cable goes to the MOOD’s TAP/MIDI jack. Turn the MOOD’s Mix knob to noon and play a note while you press Send.',
      actions: [{ label: 'Sweep MOOD Mix', run: () => sweep('mood.mix') }],
      outcomes: [{ label: 'The mix moved', value: 'ok' }, { label: 'Nothing happened', value: 'fail', hint: 'Check the MOOD is on MIDI channel 2 (hold both footswitches while powering on, then send a PC on channel 2 using the button below), the MIDIbox jumper is RING, and the C2MIDI Pro’s black plug is in the MIDIbox MIDI IN.' }],
      extra: [{ label: 'Set MOOD to ch 2 (send PC 0)', run: () => app.midi.send('pedals', [0xc0 | (rig.devices.mood.channel - 1), 0]) }],
    },
    {
      id: 'blooper-channel', title: 'Move the Blooper to channel 3',
      text: 'Both Chase Bliss pedals start on channel 2. Hold both Blooper footswitches while you power it on, let go, then press the button. After that it listens on channel 3 only.',
      actions: [{ label: 'Send PC on channel 3', run: () => app.midi.send('pedals', [0xc0 | (rig.devices.blooper.channel - 1), 0]) }, { label: 'Test: sweep Blooper volume', run: () => sweep('blooper.volume', 0.8) }],
      outcomes: [{ label: 'Blooper responds; MOOD ignores it', value: 'ok' }, { label: 'Both respond', value: 'fail', hint: 'Repeat the power-up step on the Blooper.' }],
    },
    {
      id: 'blooper-mode', title: 'Which way round is the Blooper mode toggle?',
      text: 'The Blooper manual doesn’t say which MIDI value selects Normal, Additive or Sampler. Press each button and note which mode the pedal shows.',
      actions: [1, 2, 3].map((v) => ({ label: `Send position ${v}`, run: () => raw('blooper', 22, v) })),
      calibrate: {
        param: 'mode',
        device: 'blooper',
        options: ['normal', 'additive', 'sampler'],
      },
    },
    {
      id: 'mood-channels', title: 'MOOD channel switching',
      text: 'CC 103 turns the MOOD’s channels on and off. Sonora assumes 85 = wet only and 45 = micro-loop only. Send each and watch which LED is lit.',
      actions: [{ label: 'Send 127 (both)', run: () => raw('mood', 103, 127) }, { label: 'Send 85', run: () => raw('mood', 103, 85) }, { label: 'Send 45', run: () => raw('mood', 103, 45) }, { label: 'Send 0 (off)', run: () => raw('mood', 103, 0) }],
      outcomes: [
        { label: '85 = wet only (as assumed)', value: 'ok', apply: () => rig.setCalibration('mood', 'channels', { both: 127, wet: 85, loop: 45, off: 0 }) },
        { label: '85 = loop only (swap)', value: 'swapped', apply: () => rig.setCalibration('mood', 'channels', { both: 127, wet: 45, loop: 85, off: 0 }) },
        { label: 'CC 103 does nothing', value: 'fail' },
      ],
    },
    {
      id: 'blooper-transport', title: 'Recording by MIDI',
      text: 'Sonora presses Record, waits two bars at 90 BPM, then presses Play to close the loop. Play something while it records.',
      actions: [{ label: 'Record two bars', run: () => { rig.action('blooper', 'record'); setTimeout(() => rig.action('blooper', 'play'), (60000 / 90) * 8); } }, { label: 'Erase', run: () => rig.action('blooper', 'erase') }],
      outcomes: [{ label: 'It recorded and looped', value: 'ok' }, { label: 'It recorded but didn’t close', value: 'partial', hint: 'Tell Claude: Sonora can switch to closing loops with Record instead of Play.' }, { label: 'Nothing happened', value: 'fail' }],
    },
    {
      id: 'blooper-save', title: 'Saving loops by MIDI',
      text: 'With a loop playing, try method A, then recall slot 16. If the loop comes back, A works. Otherwise erase, record again and try B.',
      actions: [
        { label: 'A: Hold + PC to slot 16', run: () => { rig.setCalibrationFlag('blooperSave', 'hold'); rig.blooperSave(16); } },
        { label: 'B: Save toggle + PC to slot 16', run: () => { rig.setCalibrationFlag('blooperSave', 'toggle'); rig.blooperSave(16); } },
        { label: 'Recall slot 16', run: () => rig.blooperRecall(16) },
      ],
      outcomes: [
        { label: 'A worked', value: 'hold', apply: () => rig.setCalibrationFlag('blooperSave', 'hold') },
        { label: 'B worked', value: 'toggle', apply: () => rig.setCalibrationFlag('blooperSave', 'toggle') },
        { label: 'Neither (save by hand)', value: 'manual', apply: () => rig.setCalibrationFlag('blooperSave', 'manual') },
      ],
    },
    {
      id: 'mood-capture', title: 'A fresh MOOD micro-loop by MIDI',
      text: 'Play a phrase, then press Capture while it rings. If the MOOD starts looping the last moment, worlds can harvest fragments automatically.',
      actions: [{ label: 'Capture', run: () => { rig.set('mood.channels', 'wet', { force: true }); rig.flush(); setTimeout(() => { rig.set('mood.channels', 'both', { force: true }); rig.flush(); }, 600); } }],
      outcomes: [{ label: 'It caught a new loop', value: 'ok', apply: () => rig.setCalibrationFlag('moodCapture', true) }, { label: 'No new loop', value: 'fail', apply: () => rig.setCalibrationFlag('moodCapture', false) }],
    },
    {
      id: 'tmp-preset', title: 'Tone Master Pro preset recall',
      text: 'Already confirmed on your unit with the “Tone Master Pro Control” port, channel 1 (Receive PC/CC = USB, channel OMNI). Install lab preset A, enter its number above, and press Recall to check the lab preset itself.',
      actions: [{ label: 'Recall lab:A', run: () => { const n = loadLabSlots().A; if (n) rig.tmpPreset(n); else toast('Enter lab:A’s preset number above first.', 'error'); } }],
      outcomes: [{ label: 'The preset changed', value: 'ok' }, { label: 'Nothing happened', value: 'fail', hint: 'Choose the “Tone Master Pro Control” port above (not DAW Mode).' }],
    },
    {
      id: 'tmp-exp', title: 'Lab presets: Exp 1-4 come pre-assigned',
      text: 'The lab presets are generated with expression assignments already inside them: Exp 1 = amp drive, Exp 2 = brightness of the reverb, Exp 3 = reverb mix + decay, Exp 4 = delay mix + feedback. Load a lab preset and sweep each.',
      actions: [{ label: 'Sweep Exp 1', run: () => sweep('tmp.exp1', 0.5) }, { label: 'Sweep Exp 2', run: () => sweep('tmp.exp2', 0.5) }, { label: 'Sweep Exp 3', run: () => sweep('tmp.exp3', 0.3) }, { label: 'Sweep Exp 4', run: () => sweep('tmp.exp4', 0.2) }],
      outcomes: [{ label: 'All four moved', value: 'ok' }, { label: 'Some didn’t', value: 'fail', hint: 'Tell Claude which ones: the generated assignment for that parameter needs adjusting.' }],
    },
    {
      id: 'tmp-fs', title: 'Lab presets: footswitches come pre-assigned',
      text: 'Footswitches 1-8 answer CC 21-24 and 26-29 (confirmed on your unit). Lab presets are generated with FS1 = MOOD loop block, FS2 = Blooper loop block, FS3 = delay, FS4 = hall (and FS5 = gate in lab:D), labelled on the unit. Recall a lab preset, then toggle each: the pedal or effect should drop out and come back. A loop block that is off takes the pedal out of the sound without stopping it.',
      actions: [1, 2, 3, 4, 5].map((n) => ({ label: `FS ${n}`, run: () => { rig.set(`tmp.fs${n}`, !rig.get(`tmp.fs${n}`), { force: true }); rig.flush(); } })),
      outcomes: [{ label: 'Each one toggles its effect', value: 'ok' }, { label: 'Some don’t', value: 'fail', hint: 'The preset must be in eight-effects footswitch mode. Tell Claude which switch did what, and whether the labels showed.' }],
    },
    {
      id: 'tape-echo', title: 'Living tape: no feedback loop',
      text: 'Sonora records your guitar from the Tone Master Pro’s USB input and plays layers back through the Mac’s output. This plays a short chirp and checks it doesn’t come back into the input (which would make layers record themselves).',
      actions: [{ label: 'Run echo check', run: async () => { if (!(await app.ensureAudio())) return; const r = await app.tape.echoCheck(); toast(r.message, r.ok ? 'info' : 'error'); } }],
      outcomes: [{ label: 'Passed', value: 'ok' }, { label: 'Echo found', value: 'fail', hint: 'In the Fender, keep USB playback going to the outputs only (not into the USB recording channels), or pick a different Mac output.' }],
    },
    {
      id: 'tmp-clock', title: 'Tone Master Pro follows Sonora’s tempo',
      text: 'Optional. Turn on MIDI Clock Receive on the TMP, then press Start: the tap LED should blink at 100 BPM. Sonora will then keep TMP delays in time.',
      actions: [{ label: 'Clock at 100 BPM for 8 s', run: () => { const t = app.transport; if (t.running) return; const roles = t.clockRoles; t.clockRoles = ['tmp']; t.setTempo(100); t.start(); setTimeout(() => { t.stop(); t.clockRoles = roles; }, 8000); } }],
      outcomes: [
        { label: 'It followed', value: 'ok', apply: () => { app.transport.clockRoles = ['pedals', 'tmp']; rig.setCalibrationFlag('tmpClock', true); } },
        { label: 'Leave TMP tempo alone', value: 'off', apply: () => { app.transport.clockRoles = ['pedals']; rig.setCalibrationFlag('tmpClock', false); } },
      ],
    },
  ];
}

function renderTests() {
  const results = loadHw();
  const box = $('#hw-tests', root);
  const list = tests();
  box.innerHTML = list.map((t) => {
    const r = results[t.id];
    let calib = '';
    if (t.calibrate) {
      const cur = app.rig.calibration[t.calibrate.device]?.[t.calibrate.param] ?? {};
      calib = `<div class="calib">${[1, 2, 3].map((pos) => `<label>Position ${pos} is <select data-calib="${t.id}" data-pos="${pos}">${t.calibrate.options.map((o) => `<option value="${o}" ${(cur[o] ?? (t.calibrate.options.indexOf(o) + 1)) === pos ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`).join('')}<button class="btn small" data-calsave="${t.id}">Save</button></div>`;
    }
    return `
    <article class="hw-test${r ? ` done-${r.value === 'fail' ? 'fail' : 'ok'}` : ''}" data-test="${t.id}">
      <h3>${esc(t.title)} ${r ? `<span class="badge${r.value === 'fail' ? ' warn' : ''}">${esc(r.label)}</span>` : ''}</h3>
      <p>${esc(t.text)}</p>
      <div class="row">${t.actions.map((a, i) => `<button class="btn ghost small" data-run="${i}">${esc(a.label)}</button>`).join('')}${(t.extra ?? []).map((a, i) => `<button class="btn ghost small" data-extra="${i}">${esc(a.label)}</button>`).join('')}</div>
      ${calib}
      ${t.outcomes ? `<div class="row outcomes">${t.outcomes.map((o, i) => `<button class="btn small${r?.value === o.value ? ' on' : ''}" data-out="${i}">${esc(o.label)}</button>`).join('')}</div>` : ''}
      ${r?.hint ? `<p class="hint">${esc(r.hint)}</p>` : ''}
    </article>`;
  }).join('');
  box.onclick = (e) => {
    const art = e.target.closest('[data-test]');
    if (!art) return;
    const t = list.find((x) => x.id === art.dataset.test);
    const run = e.target.closest('[data-run]');
    if (run) { app.ensureAudio(); t.actions[Number(run.dataset.run)].run(); return; }
    const ex = e.target.closest('[data-extra]');
    if (ex) { t.extra[Number(ex.dataset.extra)].run(); return; }
    const out = e.target.closest('[data-out]');
    if (out) {
      const o = t.outcomes[Number(out.dataset.out)];
      o.apply?.();
      const rs = loadHw();
      rs[t.id] = { value: o.value, label: o.label, hint: o.hint ?? null, at: new Date().toISOString() };
      saveHw(rs);
      renderTests();
      return;
    }
    const cs = e.target.closest('[data-calsave]');
    if (cs) {
      const map = {};
      for (const sel of $$(`[data-calib="${t.id}"]`, art)) map[sel.value] = Number(sel.dataset.pos);
      if (Object.keys(map).length !== 3) { toast('Each position needs a different mode.', 'error'); return; }
      app.rig.setCalibration(t.calibrate.device, t.calibrate.param, map);
      const rs = loadHw();
      rs[t.id] = { value: 'ok', label: 'Calibrated', at: new Date().toISOString(), map };
      saveHw(rs);
      renderTests();
      toast('Saved. Sonora will use this mapping from now on.');
    }
  };
}
