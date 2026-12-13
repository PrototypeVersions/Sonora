import test from 'node:test';
import assert from 'node:assert/strict';
import { features, phrases, findLoop, chromaOf, estimateKey, stretch, normalize, rmsOf, parseDegree, diatonic, reverse, resample, cutLoop } from '../js/tape/analysis.js';
import { Ecology } from '../js/tape/ecology.js';
import { validateWorld } from '../js/engine/experience.js';
import { rng } from '../js/core/util.js';
import { makeRig } from './helpers.mjs';

const SR = 24000;
const tone = (f, dur) => {
  const n = Math.floor(dur * SR);
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    a[i] = Math.exp(-t * 3) * (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t)) * 0.3;
  }
  return a;
};
const join = (parts) => {
  const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
// An A minor arpeggio repeated four times (2 s period), a gap, then G major three times.
const A_MINOR = [220, 261.63, 329.63, 440];
const G_MAJOR = [196, 246.94, 293.66, 392];
const signal = join([
  ...Array.from({ length: 4 }, () => A_MINOR.map((f) => tone(f, 0.5))).flat(),
  new Float32Array(SR * 1.5),
  ...Array.from({ length: 3 }, () => G_MAJOR.map((f) => tone(f, 0.5))).flat(),
]);

test('analysis: phrases are split at silences', () => {
  const feat = features(signal, SR);
  const ph = phrases(feat);
  assert.equal(ph.length, 2);
  assert.ok(Math.abs(ph[0].end / feat.rate - 8) < 0.6, 'first phrase ends near 8 s');
});

test('analysis: the loop period and key are found', () => {
  const feat = features(signal, SR);
  const [p1, p2] = phrases(feat);
  const loop = findLoop(feat, { start: p1.start, end: p1.end });
  assert.ok(loop, 'found a loop');
  assert.ok(Math.abs(loop.length / feat.rate - 2) < 0.15, `period ${loop.length / feat.rate}`);
  assert.ok(loop.score > 0.8);
  const k1 = estimateKey(chromaOf(feat, p1.start, p1.end));
  assert.deepEqual([k1.root, k1.mode], [9, 'minor']);
  const k2 = estimateKey(chromaOf(feat, p2.start, p2.end));
  assert.deepEqual([k2.root, k2.mode], [7, 'major']);
});

test('analysis: a tempo hint snaps the loop to whole bars', () => {
  const feat = features(signal, SR);
  const [p1] = phrases(feat);
  const loop = findLoop(feat, { start: p1.start, end: p1.end, bpm: 120, beatsPerBar: 4 });
  assert.ok(Math.abs(loop.length / feat.rate - 2) < 0.1);
});

test('analysis: transforms keep their promises', () => {
  const x = signal.slice(0, SR * 2);
  assert.ok(Math.abs(stretch(x, 3, SR).length - x.length * 3) < SR * 0.1);
  assert.equal(resample(x, 0.5).length, x.length * 2);
  assert.equal(reverse(x)[0], x[x.length - 1]);
  const n = normalize(x, 0.1);
  assert.ok(Math.abs(rmsOf(n) - 0.1) < 0.02 || Math.max(...n.map(Math.abs)) <= 0.9);
  const cut = cutLoop(x, 100, 1000, 64);
  assert.ok(Math.abs(cut.length - 1000) < 520, 'length snaps to a nearby zero crossing');
  assert.ok(Math.abs(cut[0]) < 0.01 && Math.abs(cut[cut.length - 1]) < 0.05, 'loop ends are faded');
});

test('analysis: Roman numerals and chord names parse', () => {
  assert.equal(parseDegree('vi', 0, 'major').name, 'Am');
  assert.equal(parseDegree('VII', 9, 'minor').name, 'G');
  assert.equal(parseDegree('F#m7', 0).name, 'F#m7');
  assert.equal(diatonic(2, 'major').length, 7);
});

const chroma = (notes) => Array.from({ length: 12 }, (_, k) => (notes.includes(k) ? 1 : 0.05));

test('ecology: voices live, reproduce and stay within capacity', () => {
  const eco = new Ecology({ random: rng(5), config: { key: { root: 9, mode: 'minor' }, seasonEvery: 20, capacity: 4 } });
  for (let i = 0; i < 5; i++) eco.addFragment({ seconds: 4, chroma: chroma([9, 0, 4]), centroid: 300 + i * 400, score: 0.7 });
  const seen = {};
  let maxVoices = 0;
  for (let s = 0; s < 1200; s++) {
    for (const e of eco.step(1, { density: 1, mutation: 0.8 })) {
      seen[e.type] = (seen[e.type] ?? 0) + 1;
      if (e.type === 'reproduce') eco.addFragment({ seconds: 6, chroma: e.fragment.chroma, centroid: e.fragment.centroid * 0.7, generation: e.fragment.generation + 1 });
    }
    maxVoices = Math.max(maxVoices, eco.stats().voices);
  }
  assert.ok(seen.spawn > 3 && seen.season > 20 && seen.reproduce > 0 && seen.wither > 0, JSON.stringify(seen));
  assert.ok(maxVoices <= 4);
  assert.ok(eco.stats().generation >= 1);
  assert.ok(eco.garden.size <= eco.config.gardenSize);
});

test('ecology: fragments that fit the season are preferred', () => {
  const eco = new Ecology({ random: rng(2), config: { key: { root: 0, mode: 'major' }, progression: ['I'], seasonEvery: 1000, capacity: 1 } });
  const fits = eco.addFragment({ seconds: 3, chroma: chroma([0, 4, 7]), label: 'C' });
  const clash = eco.addFragment({ seconds: 3, chroma: chroma([1, 6, 10]), label: 'clash' });
  assert.ok(eco.fitness(fits) > eco.fitness(clash) + 0.3);
  const picks = { C: 0, clash: 0 };
  for (let i = 0; i < 200; i++) picks[eco._chooseFragment().label]++;
  assert.ok(picks.C > picks.clash * 3, JSON.stringify(picks));
});

test('ecology: a progression walks its chords; auto key follows the playing', () => {
  const eco = new Ecology({ random: rng(1), config: { key: { root: 2, mode: 'major' }, progression: ['I', 'IV', 'V'], seasonEvery: 10 } });
  eco.addFragment({ seconds: 3, chroma: chroma([2, 6, 9]) });
  const names = [];
  for (let s = 0; s < 40; s++) for (const e of eco.step(1)) if (e.type === 'season') names.push(e.chord.name);
  assert.deepEqual(names.slice(0, 4), ['D', 'G', 'A', 'D']);
  const auto = new Ecology({ random: rng(1), config: { key: 'auto' } });
  for (let i = 0; i < 3; i++) auto.addFragment({ seconds: 3, chroma: chroma([9, 0, 4]) });
  assert.equal(auto.key.root, 9);
  assert.equal(auto.key.mode, 'minor');
});

const TAPE_WORLD = {
  sonora: 1,
  title: 'Phrase test',
  tempo: { bpm: 80 },
  key: 'E', scale: 'minor',
  rig: { looper: 'tape' },
  tape: { capacity: 5, seasons: { every: '8 bars', progression: ['i', 'VI', 'III', 'VII'] }, transforms: { reverse: 1, stretch: 2, wobble: 1 }, bed: 'drone', lifespan: '3m' },
  phases: [
    { id: 'plant', title: 'Plant', seeds: [{ title: 'Drone', text: 'Low E', record: { bars: 2 } }] },
    { id: 'grow', title: 'Grow', length: 'endless', tape: { capacity: 8 }, behaviors: [{ type: 'drift', target: 'tape.density', min: 0.3, max: 0.9 }],
      rules: [{ when: 'tape.voices < 2', do: [{ tape: 'bloom' }], cooldown: '30s' }] },
  ],
};

test('validator: tape worlds normalize and catch mistakes', () => {
  const r = validateWorld(TAPE_WORLD);
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some((w) => w.path === 'tape.transforms.wobble'));
  assert.equal(r.world.tape.seasons.every, 24); // 8 bars at 80 BPM
  assert.equal(r.world.tape.lifespan, 180);
  assert.equal(r.world.tape.bed.voicing, 'drone');
  assert.deepEqual(r.world.phases[1].tape, { capacity: 8 });
  const bad = validateWorld({ ...TAPE_WORLD, rig: { looper: 'cassette' }, rules: [{ when: 'true', do: [{ tape: 'explode' }] }] });
  assert.ok(bad.errors.some((e) => e.path === 'rig.looper'));
  assert.ok(bad.errors.some((e) => e.path.endsWith('.tape')));
});

test('conductor: seeds go into the living tape and tape actions run', () => {
  const { conductor, advance, metrics } = makeRig();
  const calls = [];
  const fakeTape = {
    ready: true,
    eco: { stats: () => ({ voices: 1, generation: 0 }), garden: new Map() },
    configure: (cfg) => calls.push(['configure', cfg]),
    recordBars: (a, b, o) => calls.push(['recordBars', Math.round(b - a), o.label]),
    action: (n) => calls.push(['action', n]),
    clear: () => calls.push(['clear']),
  };
  conductor.tape = fakeTape;
  conductor.autoSeeds = true;
  const w = validateWorld(TAPE_WORLD).world;
  conductor.load(w);
  conductor.start();
  advance(20);
  const rec = calls.find((c) => c[0] === 'recordBars');
  assert.ok(rec, 'recorded into the tape');
  assert.equal(rec[1], 6000); // 2 bars at 80 BPM
  assert.equal(rec[2], 'Drone');
  assert.equal(conductor.phase.id, 'grow');
  const cfg = calls.filter((c) => c[0] === 'configure').pop()[1];
  assert.equal(cfg.capacity, 8, 'phase override applied');
  assert.equal(cfg.seasons.progression.length, 4);
  advance(40);
  assert.ok(calls.some((c) => c[0] === 'action' && c[1] === 'bloom'), 'rule bloomed a voice');
  assert.equal(conductor.metric('tape.voices'), 1);
  metrics.tapeActivity = 0.5;
  assert.equal(conductor.metric('tape.activity'), 0.5);
});

test('rig: recalling a lab preset resets what Sonora believes about its footswitches', async () => {
  const { Rig } = await import('../js/core/rig.js');
  const sent = [];
  const rig = new Rig({ send: (port, bytes) => sent.push([port, ...bytes]), now: () => 0 });
  rig.set('tmp.fs2', false); // drop the Blooper out of the sound
  rig.flush();
  assert.deepEqual(sent.pop(), ['tmp', 0xb0, 22, 0]);
  rig.tmpPreset(402, { labSlots: { B: 402 } });
  assert.equal(rig.get('tmp.fs2'), true, 'the preset brought the block back');
  sent.length = 0;
  rig.set('tmp.fs2', true);
  rig.flush();
  assert.equal(sent.length, 0, 'nothing to send: it is already on');
  rig.set('tmp.fs2', false);
  rig.flush();
  assert.deepEqual(sent.pop(), ['tmp', 0xb0, 22, 0]);
});
