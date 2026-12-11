import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validateWorld } from '../js/engine/experience.js';
import { buildBrief } from '../js/engine/brief.js';
import { findVoicing, parseScale } from '../js/music/theory.js';
import { fretboardSVG, chordBoxSVG, scaleDots } from '../js/music/fretboard.js';
import { arrange } from '../js/sim/guitar.js';
import { makeRig } from './helpers.mjs';

const index = JSON.parse(fs.readFileSync(new URL('../experiences/index.json', import.meta.url)));
const load = (f) => fs.readFileSync(new URL(`../experiences/${f}`, import.meta.url), 'utf8');

test('every built-in world validates without errors', () => {
  for (const f of index.worlds) {
    const r = validateWorld(load(f));
    assert.deepEqual(r.errors, [], `${f}: ${JSON.stringify(r.errors)}`);
  }
});

for (const f of index.worlds) {
  test(`${f} runs 30 minutes on autopilot`, () => {
    const env = makeRig();
    const { world } = validateWorld(load(f));
    env.conductor.load(world);
    env.conductor.autoSeeds = true;
    const warns = [];
    env.conductor.on('log', (e) => { if (e.kind === 'warn' && /failed|Couldn't start/.test(e.text)) warns.push(e.text); });
    env.conductor.start();
    env.advance(30 * 60, 0.1);
    assert.deepEqual(warns, []);
    assert.ok(env.conductor.seedState !== 'waiting', `${f} stuck waiting for a seed`);
    for (const m of env.sent) for (const d of m.bytes.slice(1)) assert.ok(d >= 0 && d <= 127, `${f}: bad data byte`);
    env.conductor.stop();
  });
}

test('standard voicings', () => {
  assert.deepEqual(findVoicing('Am'), [null, 0, 2, 2, 1, 0]);
  assert.deepEqual(findVoicing('G'), [3, 2, 0, 0, 0, 3]);
  assert.deepEqual(findVoicing('F#m'), [2, 4, 4, 2, 2, 2]);
  assert.deepEqual(findVoicing('Am', { near: 5 }), [5, 7, 7, 5, 5, 5]);
  assert.ok(findVoicing('Bm7b5'));
  assert.ok(findVoicing('Gmaj7/D'));
  assert.equal(parseScale('A minor pentatonic, box 1').name, 'minor pentatonic');
});

test('fretboard drawings render', () => {
  const svg = fretboardSVG({ from: 9, to: 17, dots: scaleDots('D major pentatonic', 9, 17), title: 'D' });
  assert.match(svg, /^<svg/);
  assert.ok(!svg.includes('NaN'));
  assert.match(chordBoxSVG('Dmaj7', 'xx0222'), /Dmaj7/);
});

test('the AI brief lists every automatable setting', () => {
  const b = buildBrief('A rainy-day loop', { example: '{}' });
  for (const p of ['mood.time', 'mood.channels', 'blooper.modAOn', 'tmp.exp3', 'lab:B', 'wander', 'resample']) assert.ok(b.includes(p), p);
  assert.ok(b.includes('A rainy-day loop'));
});

test('the virtual guitarist arranges chords, riffs and scales', () => {
  assert.ok(arrange({ chords: ['Am', 'F'] }, 4).length > 20);
  assert.equal(arrange({ riff: [{ string: 5, fret: 0 }], step: 4 }, 4).length, 4);
  assert.ok(arrange({ scale: 'A minor pentatonic' }, 4).length > 4);
});
