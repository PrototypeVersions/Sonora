// Test harness: a fake clock and MIDI sink so the engine runs in Node.
import { Transport } from '../js/core/transport.js';
import { Rig } from '../js/core/rig.js';
import { Conductor } from '../js/engine/conductor.js';

export function makeRig() {
  const clock = { ms: 1000 };
  const sent = [];
  const send = (role, bytes, ts) => sent.push({ role, bytes: Array.from(bytes), ts });
  const now = () => clock.ms;
  const transport = new Transport({ send, now, makeTimer: () => ({ start() {}, stop() {} }) });
  const rig = new Rig({ send, now });
  rig.minIntervalMs = 0;
  const metrics = {};
  const conductor = new Conductor({ rig, transport, metrics, labPresets: () => ({ A: 401, B: 402 }) });
  const advance = (seconds, step = 0.1) => {
    const n = Math.round(seconds / step);
    for (let i = 0; i < n; i++) {
      clock.ms += step * 1000;
      transport._loop();
      conductor.tick();
    }
  };
  return { clock, sent, transport, rig, conductor, metrics, advance };
}

export const ccs = (sent, channel, cc) =>
  sent.filter((m) => (m.bytes[0] & 0xf0) === 0xb0 && (m.bytes[0] & 0x0f) === channel - 1 && m.bytes[1] === cc);
