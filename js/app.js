// Sonora application bootstrap: creates the engine objects, wires them to each
// other and to the views, and handles routing, drag-and-drop and the status bar.

import { midi } from './core/midi.js';
import { Transport } from './core/transport.js';
import { Rig } from './core/rig.js';
import { createTicker, keepAwake } from './core/ticker.js';
import { Listener } from './core/listen.js';
import { Conductor } from './engine/conductor.js';
import { SimRig } from './sim/sim.js';
import { LivingTape } from './tape/tape.js';
import { store } from './store.js';
import { loadLabSlots } from './devices/labpresets.js';
import { isLabPresetKey } from './engine/experience.js';
import { entry } from './worlds.js';
import { $, $$, toast } from './ui/dom.js';
import { uid } from './core/util.js';

import * as library from './ui/library.js';
import * as play from './ui/play.js';
import * as rigView from './ui/rigview.js';
import * as studio from './ui/studio.js';
import * as journal from './ui/journal.js';

const send = (role, bytes, ts) => midi.send(role, bytes, ts);
const metrics = { listening: false };
const transport = new Transport({ send, makeTimer: createTicker });
const rig = new Rig({ send });
const conductor = new Conductor({ rig, transport, metrics, labPresets: loadLabSlots });
const sim = new SimRig({ rig, transport });
const listener = new Listener(metrics);
const tape = new LivingTape({ rig, transport, metrics });
conductor.tape = tape;

export const app = {
  midi, transport, rig, conductor, sim, listener, metrics, tape,
  settings: store.settings(),
  current: null, // world entry being played
  session: null, // journal entry for the running world
  views: { worlds: library, play, rig: rigView, studio, journal },
  view: null,

  saveSettings(patch) {
    this.settings = store.saveSettings(patch);
    this.applySettings();
  },

  applySettings() {
    const s = this.settings;
    conductor.autoSeeds = !!s.autopilot;
    sim.setVolume(s.simAudio ? (s.simVolume ?? 0.8) : 0);
    for (const d of ['mood', 'blooper', 'tmp']) rig.setEnabled(d, true);
    if (s.setup === 'desk') rig.setEnabled('tmp', false);
    document.body.dataset.setup = s.setup;
  },

  /** Make sure Web Audio is running (needs a click first). */
  async ensureAudio() {
    try {
      await sim.init();
      await this.initTape();
      this.applySettings();
      if (this.settings.listen && listener.mode === 'off') await this.startListening();
      return true;
    } catch (e) {
      console.error(e);
      toast(`Audio couldn't start: ${e.message}`, 'error');
      return false;
    }
  },

  /** Start the living tape on the shared audio context (once). */
  async initTape() {
    if (tape.ready) return;
    await tape.init(sim.ctx);
    if (this.settings.tapeLatencyMs != null) tape.inputLatency = this.settings.tapeLatencyMs / 1000;
    this.connectTapeInput();
    conductor.configureTape();
    this.updateTapeAwake();
    let last = performance.now();
    createTicker(100, () => {
      const now = performance.now();
      tape.tick(Math.min(1, (now - last) / 1000));
      last = now;
    }).start();
  },

  /** The tape records whatever Sonora is listening to (the Fender's USB audio, or the simulator). */
  connectTapeInput() {
    if (!tape.ready) return;
    if (listener.node) tape.connectInput(listener.node, listener.deviceLabel);
    else tape.connectInput(sim.inputTap, 'Simulator guitar');
  },

  /** Awake when the running world uses the tape, or when the player woke it. */
  updateTapeAwake() {
    const w = conductor.running ? this.current?.world : null;
    tape.awake = !!(this.settings.tapeAwake || (w && (w.tape || w.rig.looper === 'tape')));
  },

  async startListening(deviceId = this.settings.listenDevice) {
    try {
      if (!deviceId || deviceId === 'sim') {
        await sim.init();
        listener.startNode(sim.inputTap, sim.ctx, 'Simulator guitar');
      } else {
        await sim.init();
        await listener.startDevice(deviceId, sim.ctx);
      }
      metrics.outputMeasured = false;
      this.connectTapeInput();
      return true;
    } catch (e) {
      toast(`Listening failed: ${e.message}`, 'error');
      return false;
    }
  },

  /** Load a world entry into the player and switch to it. */
  open(worldEntry) {
    if (!worldEntry?.world) { toast('That world has errors; open it in Studio to fix them.', 'error'); return; }
    if (conductor.running) this.stopWorld();
    this.current = worldEntry;
    conductor.load(worldEntry.world);
    play.loaded(worldEntry);
    location.hash = '#play';
  },

  async startWorld(opts = {}) {
    if (!this.current) return;
    await this.ensureAudio();
    const w = this.current.world;
    const key = isLabPresetKey(w.rig.tmpPreset) ? w.rig.tmpPreset.slice(4).toUpperCase() : null;
    if (key) sim.useLabPreset(key);
    conductor.start(opts);
    this.updateTapeAwake();
    worldTicker.start();
    keepAwake(true);
    this.session = store.addEntry({
      id: uid('s'),
      worldId: w.id,
      title: w.title,
      startedAt: new Date().toISOString(),
      seconds: 0,
      rating: 0,
      notes: '',
      snapshots: [],
      takes: [],
    });
  },

  stopWorld() {
    if (!conductor.running) return;
    const secs = conductor.now;
    conductor.stop();
    this.updateTapeAwake();
    worldTicker.stop();
    keepAwake(false);
    if (this.session) {
      store.updateEntry(this.session.id, { seconds: Math.round(secs), endedAt: new Date().toISOString(), log: conductor.events.slice(-80) });
    }
    play.stopped();
  },

  snapshot(name = 'Happy accident') {
    const snap = { id: uid('snap'), name, at: conductor.running ? Math.round(conductor.now) : 0, state: rig.snapshot(), world: this.current?.world?.title ?? null, phase: conductor.phase?.title ?? null };
    if (this.session) {
      const e = store.journal().find((x) => x.id === this.session.id);
      store.updateEntry(this.session.id, { snapshots: [...(e?.snapshots ?? []), snap] });
    } else {
      store.addEntry({ id: uid('s'), title: 'Loose snapshots', startedAt: new Date().toISOString(), seconds: 0, rating: 0, notes: '', snapshots: [snap], takes: [] });
    }
    toast(`Saved “${name}” to the journal.`);
    return snap;
  },

  /** Import worlds from dropped or chosen files. */
  async importFiles(files) {
    let last = null;
    for (const f of files) {
      if (!/\.json$/i.test(f.name) && f.type !== 'application/json') { toast(`${f.name} isn't a JSON world file.`, 'error'); continue; }
      try {
        const raw = JSON.parse(await f.text());
        const e = entry(raw, 'mine');
        if (!e.ok) {
          toast(`${f.name}: ${e.errors.length} problem(s). Opening it in Studio.`, 'error');
          studio.openText(JSON.stringify(raw, null, 2));
          location.hash = '#studio';
          continue;
        }
        store.saveWorld({ ...raw, id: e.world.id });
        last = entry({ ...raw, id: e.world.id }, 'mine');
        toast(`Added “${e.world.title}” to your worlds.`);
      } catch (err) {
        toast(`${f.name}: ${err.message}`, 'error');
      }
    }
    library.refresh();
    if (last) library.showDetails(last);
  },
};

// Conductor and rig housekeeping run from a background-safe ticker.
const worldTicker = createTicker(100, () => conductor.tick());
const idleTicker = createTicker(60, () => { if (!conductor.running) rig.update(); });

conductor.on('perform', (e) => {
  if (app.settings.demoGuitar !== false && sim.ready) sim.perform(e);
});
conductor.on('phase', ({ phase }) => {
  const key = isLabPresetKey(phase.tmpPreset) ? phase.tmpPreset.slice(4).toUpperCase() : null;
  if (key) sim.useLabPreset(key);
});
transport.on('tempo', () => play.tempoChanged?.());

midi.addVirtualPort({ id: 'sonora-sim', name: 'Sonora simulator', send: (bytes, ts, role) => sim.receive(bytes, ts, role) });

function route() {
  const name = (location.hash.replace('#', '') || 'worlds').split('/')[0];
  const view = app.views[name] ? name : 'worlds';
  app.view = view;
  for (const sec of $$('main > section.view')) sec.hidden = sec.id !== `view-${view}`;
  for (const a of $$('nav.tabs a')) a.classList.toggle('on', a.getAttribute('href') === `#${view}`);
  app.views[view].show?.();
  document.title = `Sonora · ${view[0].toUpperCase()}${view.slice(1)}`;
}

function updateStatus() {
  const chip = (id, ok, text, title) => {
    const c = $(`#${id}`);
    if (!c) return;
    c.dataset.ok = ok;
    c.textContent = text;
    c.title = title;
  };
  const pedalsHw = midi.hardwareConnected('pedals');
  rig.simOnly = !pedalsHw;
  if (pedalsHw && !app._hwSeen) {
    app._hwSeen = true;
    if (app.settings.simAudio && !app.settings.simAudioChosen) {
      app.saveSettings({ simAudio: false });
      toast('Pedals found: simulator sound muted (turn it back on in Rig).');
    }
  }
  const tmpHw = midi.hardwareConnected('tmp');
  chip('st-midi', midi.status === 'ready' ? (pedalsHw ? 'yes' : 'part') : 'no',
    midi.status === 'unsupported' ? 'No Web MIDI' : pedalsHw ? 'Pedals ✓' : 'Pedals: sim',
    midi.status === 'unsupported' ? 'This browser has no Web MIDI. Use Chrome or Edge.' : pedalsHw ? `Pedals via ${midi.roleName('pedals')}` : 'No pedal MIDI port: the simulator stands in');
  chip('st-tmp', tmpHw ? 'yes' : 'part', tmpHw ? 'TMP ✓' : 'TMP: sim', tmpHw ? `Tone Master Pro via ${midi.roleName('tmp')}` : 'No Tone Master Pro port: the simulator stands in');
  chip('st-audio', sim.ready ? (app.settings.simAudio ? 'yes' : 'part') : 'no', sim.ready ? (app.settings.simAudio ? 'Sim sound on' : 'Sim muted') : 'Sound off', 'Simulator audio');
  chip('st-listen', listener.mode !== 'off' ? 'yes' : 'no', listener.mode !== 'off' ? `Listening` : 'Not listening', listener.deviceLabel || 'Sonora is not listening to your playing');
}

async function boot() {
  app.applySettings();
  if (rig.calibrationFlag('tmpClock')) transport.clockRoles = ['pedals', 'tmp'];
  for (const [name, mod] of Object.entries(app.views)) mod.mount($(`#view-${name}`), app);
  window.addEventListener('hashchange', route);
  route();
  idleTicker.start();
  midi.on('status', updateStatus);
  midi.on('ports', updateStatus);
  midi.on('roles', updateStatus);
  await midi.init();
  updateStatus();
  setInterval(updateStatus, 1500);
  $('#st-audio')?.addEventListener('click', async () => {
    if (!sim.ready) { await app.ensureAudio(); toast('Sound is on.'); }
    else app.saveSettings({ simAudio: !app.settings.simAudio, simAudioChosen: true });
    updateStatus();
  });

  // Drag and drop worlds anywhere.
  let depth = 0;
  window.addEventListener('dragenter', (e) => { if ([...(e.dataTransfer?.types ?? [])].includes('Files')) { depth++; document.body.classList.add('dropping'); } });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dropping'); });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    depth = 0;
    document.body.classList.remove('dropping');
    if (e.dataTransfer?.files?.length) app.importFiles([...e.dataTransfer.files]);
  });
  window.addEventListener('beforeunload', (e) => {
    if (conductor.running) { e.preventDefault(); e.returnValue = ''; }
  });
  window.sonora = app; // handy for debugging from the console
}

boot();
