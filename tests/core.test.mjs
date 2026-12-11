import test from 'node:test';
import assert from 'node:assert/strict';
import { compile, check } from '../js/engine/expr.js';
import { toMidiValue, paramSpec, ccBytes, tmpPresetMessages, coerceValue } from '../js/devices/profiles.js';
import { parseDuration } from '../js/core/util.js';
import { makeRig, ccs } from './helpers.mjs';

test('expressions evaluate against a context', () => {
  const ctx = { get: (n) => ({ silence: 7, minutes: 12, phase: 'drift', bar: 32, 'blooper.generation': 5 })[n] ?? 0, random: () => 0.1 };
  assert.equal(compile('silence > 6 and minutes > 10')(ctx), true);
  assert.equal(compile("phase == 'drift' && every(16)")(ctx), true);
  assert.equal(compile('blooper.generation >= 6 || not (silence < 3)')(ctx), true);
  assert.equal(compile('chance(0.5)')(ctx), true);
  assert.equal(compile('silence > 2m')(ctx), false);
  assert.equal(compile('unknownThing > 1')(ctx), false);
  assert.throws(() => check('silence > > 3'));
});

test('MIDI values for knobs, toggles and selects', () => {
  assert.equal(toMidiValue(paramSpec('mood', 'time'), 0.5), 64);
  assert.equal(toMidiValue(paramSpec('blooper', 'modAOn'), true), 127);
  assert.equal(toMidiValue(paramSpec('mood', 'wetMode'), 'slip'), 3);
  assert.equal(toMidiValue(paramSpec('blooper', 'mode'), 'additive', { mode: { additive: 1 } }), 1);
  assert.deepEqual(ccBytes(2, 14, 64), [0xb1, 14, 64]);
  assert.deepEqual(tmpPresetMessages(1, 401), [[0xb0, 0, 3], [0xc0, 16]]);
  assert.deepEqual(tmpPresetMessages(1, 1), [[0xb0, 0, 0], [0xc0, 0]]);
  assert.equal(coerceValue(paramSpec('mood', 'mix'), '50%'), 0.5);
  assert.equal(coerceValue(paramSpec('mood', 'mix'), 127), 1);
});

test('durations', () => {
  assert.equal(parseDuration('4s'), 4);
  assert.equal(parseDuration('2m'), 120);
  assert.equal(parseDuration('8 bars', 120, 4), 16);
  assert.equal(parseDuration({ bars: 2 }, 60, 4), 8);
});

test('rig only sends changed values, on the right channel', () => {
  const { rig, sent } = makeRig();
  rig.flush();
  const first = sent.length;
  assert.ok(first > 10, 'initial flush sends every parameter');
  rig.flush();
  assert.equal(sent.length, first, 'second flush sends nothing');
  rig.set('mood.mix', 0.9);
  rig.flush();
  const mix = ccs(sent, 2, 15);
  assert.equal(mix.at(-1).bytes[2], 114);
  rig.set('blooper.modA', 0.25);
  rig.flush();
  assert.equal(ccs(sent, 3, 17).at(-1).bytes[2], 32);
});

test('glides move knobs smoothly over time', () => {
  const { rig, clock } = makeRig();
  rig.set('mood.time', 0, { force: true });
  rig.set('mood.time', 1, { glide: 2 });
  clock.ms += 1000;
  rig.update();
  const mid = rig.get('mood.time');
  assert.ok(mid > 0.2 && mid < 0.8, `midway value ${mid}`);
  clock.ms += 1500;
  rig.update();
  assert.equal(rig.get('mood.time'), 1);
});

test('transport sends 24 clock pulses per beat and fires bar callbacks on time', () => {
  const { transport, sent, clock } = makeRig();
  transport.setTempo(120);
  const bars = [];
  transport.on('bar', (e) => bars.push(e));
  transport.start(clock.ms);
  for (let i = 0; i < 100; i++) { clock.ms += 25; transport._loop(); }
  // 2.5 s at 120 BPM = 5 beats = 120 pulses (+ lookahead)
  const pulses = sent.filter((m) => m.bytes[0] === 0xf8).length;
  assert.ok(pulses >= 120 && pulses <= 130, `pulses ${pulses}`);
  assert.equal(bars.length, 2);
  assert.ok(Math.abs(bars[1].when - (bars[0].when + 2000)) < 1e-6);
});

test('hand locks stop automation from fighting the player', () => {
  const { rig } = makeRig();
  rig.lock('mood.mix');
  assert.equal(rig.set('mood.mix', 0.1), false);
  assert.equal(rig.set('mood.mix', 0.1, { force: true }), true);
});
