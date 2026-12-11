import test from 'node:test';
import assert from 'node:assert/strict';
import { validateWorld } from '../js/engine/experience.js';
import { makeRig, ccs } from './helpers.mjs';

const WORLD = {
  sonora: 1,
  title: 'Test Garden',
  tempo: { bpm: 90 },
  key: 'D', scale: 'major',
  rig: { tmpPreset: 'lab:B' },
  start: { mood: { mix: 0.4, channels: 'wet' }, blooper: { volume: 0.8 } },
  phases: [
    { id: 'plant', title: 'Planting', seeds: [
      { title: 'Drone', text: 'Open D', record: { bars: 4 }, music: { chords: ['D5'] } },
      { title: 'Chords', text: 'Arpeggios', record: { bars: 4 }, music: { chords: ['Dmaj7', 'Gmaj7/D'] } },
    ] },
    { id: 'grow', title: 'Growing', length: '2m', state: { mood: { channels: 'both' } }, behaviors: [
      { type: 'drift', target: 'mood.time', min: 0.2, max: 0.8, speed: 2 },
      { type: 'breathe', target: 'blooper.layers', min: 0.5, max: 1, period: '8 bars' },
      { type: 'capture', every: 8 },
      { type: 'steps', target: 'mood.loopMode', values: ['tape', 'stretch', 'env'], every: 8 },
    ] },
    { id: 'age', title: 'Ageing', length: '3m', behaviors: [
      { type: 'loop', mode: 'mutate', every: 8, passBars: 4, maxGenerations: 3 },
      { type: 'wander', targets: ['tmp.exp3', 'tmp.exp4'], every: '16 bars' },
      { type: 'pulse', target: 'blooper.modBOn', every: 8, length: 2 },
    ] },
  ],
  forever: { cycle: ['grow', 'age'], mutate: 0.1 },
  invitations: [{ id: 'birds', title: 'Birds', text: 'High notes', every: '6m', record: { bars: 4, as: 'overdub' }, music: { scale: 'D major pentatonic' } }],
  rules: [{ when: 'minutes > 1 and phase == "grow"', do: [{ message: 'growing' }], cooldown: '10m' }],
};

test('test world validates', () => {
  const r = validateWorld(WORLD);
  assert.deepEqual(r.errors, []);
  assert.equal(r.world.phases[0].lengthSec, null);
  assert.equal(r.world.phases[1].lengthSec, 120);
});

test('a world runs for 40 minutes: seeds, phases, mutation, renewal, valid MIDI', () => {
  const env = makeRig();
  const { conductor, sent, advance } = env;
  const { world } = validateWorld(WORLD);
  conductor.load(world);
  conductor.autoSeeds = true;
  const phases = [];
  const logs = [];
  conductor.on('phase', (e) => phases.push(e.phase.id));
  conductor.on('log', (e) => logs.push(e));
  conductor.start();
  advance(40 * 60, 0.1);

  // Seeds recorded and the gathering phase ended by itself.
  assert.ok(logs.some((l) => l.text.startsWith('Seed captured: Drone')));
  assert.ok(logs.some((l) => l.text.startsWith('Seed captured: Chords')));
  assert.ok(phases.includes('grow') && phases.includes('age'));
  // Forever cycle revisited phases several times.
  assert.ok(phases.filter((p) => p === 'grow').length >= 3, `phases: ${phases.join(',')}`);
  // Mutation passes happened and the loop was renewed after maxGenerations.
  assert.ok(logs.some((l) => l.text.startsWith('Mutation pass')), 'mutation passes');
  assert.ok(logs.some((l) => /aged/.test(l.text)), 'renewal');
  // TMP lab preset resolved to 402: bank 3, PC 17.
  assert.ok(sent.some((m) => m.role === 'tmp' && m.bytes[0] === 0xc0 && m.bytes[1] === 17));
  // Blooper transport went out on channel 3.
  assert.ok(ccs(sent, 3, 1).length >= 1, 'record pressed');
  assert.ok(ccs(sent, 3, 3).length >= 2, 'overdubs pressed');
  // MOOD time drifted: many distinct values.
  const times = new Set(ccs(sent, 2, 14).map((m) => m.bytes[2]));
  assert.ok(times.size > 20, `mood time values: ${times.size}`);
  // Every byte valid.
  for (const m of sent) {
    assert.ok(m.bytes[0] >= 0x80);
    for (const d of m.bytes.slice(1)) assert.ok(d >= 0 && d <= 127);
  }
  // Invitations came up and were accepted by the autopilot.
  assert.ok(logs.some((l) => l.kind === 'invite'));
  conductor.stop();
});

test('validator explains mistakes in plain language', () => {
  const r = validateWorld({
    title: 'Broken', tempo: { bpm: 400 },
    start: { mood: { wetMode: 'shimmer', size: 3 } },
    phases: [{ length: 'soon', behaviors: [{ type: 'drift', target: 'mood.wetMode' }, { type: 'zoom', target: 'mood.mix' }], rules: [{ when: 'silence >> 2', do: [] }] }],
  });
  assert.equal(r.ok, false);
  const text = r.errors.map((e) => e.message).join('\n');
  assert.match(text, /outside 30-240/);
  assert.match(text, /isn't a choice for Wet mode/);
  assert.match(text, /Couldn't read length/);
  assert.match(text, /needs a knob/);
  assert.match(text, /Unknown behavior "zoom"/);
  assert.match(text, /Condition problem/);
  assert.ok(r.warnings.some((w) => /size/.test(w.message)));
});
