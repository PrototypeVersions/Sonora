// MIDI layer: Web MIDI ports, role assignment, the simulator port and a monitor log.
//
// Sonora talks to two "roles":
//   pedals - the port feeding the Chase Bliss MIDIbox (via the CME C2MIDI Pro)
//   tmp    - the Tone Master Pro's own USB MIDI port
// The simulator is a virtual port that can stand in for either role, or listen
// alongside real hardware ("mirror" mode) so the screen always shows what was sent.

import { Emitter } from './bus.js';

const ROLE_HINTS = {
  pedals: [/c2midi/i, /cme/i, /midi ?box/i, /um-?one/i, /mio/i],
  tmp: [/tone ?master.*control/i, /tone ?master(?!.*daw)/i, /fender(?!.*daw)/i],
};

export class MidiManager extends Emitter {
  constructor() {
    super();
    this.access = null;
    this.supported = typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
    this.status = this.supported ? 'idle' : 'unsupported';
    this.roles = { pedals: null, tmp: null }; // port ids
    this.virtual = new Map(); // id -> { id, name, send(bytes, ts) }
    this.mirrorToSim = true;
    this.log = [];
    this.logLimit = 400;
    this.sentCount = 0;
    this._load();
  }

  _load() {
    try {
      const saved = JSON.parse(globalThis.localStorage?.getItem('sonora.midi.roles') ?? 'null');
      if (saved) Object.assign(this.roles, saved);
      const mirror = globalThis.localStorage?.getItem('sonora.midi.mirror');
      if (mirror != null) this.mirrorToSim = mirror === 'true';
    } catch { /* storage unavailable */ }
  }

  _save() {
    try {
      globalThis.localStorage?.setItem('sonora.midi.roles', JSON.stringify(this.roles));
      globalThis.localStorage?.setItem('sonora.midi.mirror', String(this.mirrorToSim));
    } catch { /* ignore */ }
  }

  async init() {
    if (!this.supported) {
      this.status = 'unsupported';
      this.emit('status', this.status);
      return false;
    }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.status = 'ready';
      this.access.onstatechange = () => {
        this._autoAssign();
        this.emit('ports', this.outputs());
      };
      this._autoAssign();
      this.emit('status', this.status);
      this.emit('ports', this.outputs());
      return true;
    } catch (err) {
      this.status = 'denied';
      this.emit('status', this.status);
      this.emit('error', err);
      return false;
    }
  }

  addVirtualPort(port) {
    this.virtual.set(port.id, port);
    this.emit('ports', this.outputs());
  }

  outputs() {
    const list = [];
    if (this.access) {
      for (const out of this.access.outputs.values()) {
        list.push({ id: out.id, name: out.name, manufacturer: out.manufacturer, state: out.state, virtual: false });
      }
    }
    for (const v of this.virtual.values()) list.push({ id: v.id, name: v.name, state: 'connected', virtual: true });
    return list;
  }

  _autoAssign() {
    const outs = this.outputs().filter((o) => !o.virtual);
    for (const role of Object.keys(this.roles)) {
      const current = outs.find((o) => o.id === this.roles[role]);
      if (current) continue;
      // Try hints in priority order (e.g. "Tone Master Pro Control" before any other TMP port).
      let hit = null;
      for (const re of ROLE_HINTS[role]) {
        hit = outs.find((o) => re.test(o.name) && !/daw/i.test(o.name) && !Object.values(this.roles).includes(o.id));
        if (hit) break;
      }
      if (hit) this.roles[role] = hit.id;
    }
    this._save();
  }

  setRole(role, portId) {
    this.roles[role] = portId || null;
    this._save();
    this.emit('roles', { ...this.roles });
  }

  setMirror(on) {
    this.mirrorToSim = !!on;
    this._save();
  }

  /** Name of the port assigned to a role, for display. */
  roleName(role) {
    const id = this.roles[role];
    if (!id) return null;
    return this.outputs().find((o) => o.id === id)?.name ?? null;
  }

  hardwareConnected(role) {
    const id = this.roles[role];
    if (!id || !this.access) return false;
    const out = this.access.outputs.get(id);
    return !!out && out.state === 'connected';
  }

  /**
   * Send bytes to a role. `timestamp` is in performance.now() milliseconds
   * (Web MIDI schedules it); omit for "now".
   */
  send(role, bytes, timestamp) {
    const id = this.roles[role];
    let delivered = false;
    if (id && this.access) {
      const out = this.access.outputs.get(id);
      if (out && out.state === 'connected') {
        try {
          out.send(bytes, timestamp);
          delivered = true;
        } catch (err) {
          this.emit('error', err);
        }
      }
    }
    const v = id ? this.virtual.get(id) : null;
    if (v) {
      v.send(bytes, timestamp, role);
      delivered = true;
    } else if (this.mirrorToSim) {
      for (const port of this.virtual.values()) port.send(bytes, timestamp, role);
    }
    this.sentCount++;
    if (bytes[0] !== 0xf8) this._record(role, bytes, timestamp, delivered);
    return delivered;
  }

  _record(role, bytes, timestamp, delivered) {
    const entry = { t: timestamp ?? (globalThis.performance?.now?.() ?? Date.now()), role, bytes: Array.from(bytes), delivered };
    this.log.push(entry);
    if (this.log.length > this.logLimit) this.log.splice(0, this.log.length - this.logLimit);
    this.emit('message', entry);
  }
}

/** Human-readable description of a MIDI message, for the monitor. */
export function describeMessage(bytes) {
  const [status, d1, d2] = bytes;
  const type = status & 0xf0;
  const ch = (status & 0x0f) + 1;
  if (status === 0xf8) return 'Clock';
  if (status === 0xfa) return 'Start';
  if (status === 0xfc) return 'Stop';
  if (type === 0xb0) return `ch${ch} CC ${d1} = ${d2}`;
  if (type === 0xc0) return `ch${ch} PC ${d1}`;
  if (type === 0x90) return `ch${ch} Note ${d1} vel ${d2}`;
  return bytes.map((b) => b.toString(16).padStart(2, '0')).join(' ');
}

export const midi = new MidiManager();
