import fs from 'node:fs';
import { PROFILES } from '../js/devices/profiles.js';
import { BEHAVIOR_TYPES, LOOP_MODES, BLOOPER_ACTIONS, FEATURES, CATEGORIES, TAPE_ACTIONS, TAPE_TRANSFORMS, LOOPERS } from '../js/engine/experience.js';

const duration = { oneOf: [{ type: 'number' }, { type: 'string', pattern: '^[0-9.]+\\s*(ms|s|sec|secs|seconds?|m|min|mins|minutes?|h|hours?|bars?|beats?)?$' }, { type: 'object' }, { enum: ['endless', 'forever', 'seeds', 'until-seeds'] }] };
const deviceState = (id) => {
  const props = {};
  for (const p of PROFILES[id].params) {
    if (p.kind === 'knob') props[p.id] = { oneOf: [{ type: 'number', minimum: 0, maximum: 127 }, { type: 'string', pattern: '^[0-9.]+%$' }], description: p.hint ?? p.label };
    else if (p.kind === 'toggle') props[p.id] = { type: 'boolean', description: p.label };
    else props[p.id] = { type: 'string', enum: p.options.map((o) => o.id), description: p.hint ?? p.label };
  }
  return { type: 'object', properties: props, additionalProperties: false };
};
const paths = [];
for (const [d, prof] of Object.entries(PROFILES)) for (const p of prof.params) paths.push(`${d}.${p.id}`);
const knobPaths = [];
for (const [d, prof] of Object.entries(PROFILES)) for (const p of prof.params) if (p.kind === 'knob') knobPaths.push(`${d}.${p.id}`);

const music = {
  type: 'object',
  properties: {
    chords: { type: 'array', items: { oneOf: [{ type: 'string' }, { type: 'object', properties: { chord: { type: 'string' }, frets: { type: 'string' }, bars: { type: 'number' }, position: { type: 'number' } }, required: ['chord'] }] } },
    scale: { type: 'string' }, position: { type: 'number', minimum: 0, maximum: 20 },
    riff: { type: 'array', items: { type: 'object', properties: { string: { type: 'integer', minimum: 1, maximum: 6 }, fret: { type: 'integer', minimum: 0, maximum: 24 }, harmonic: { type: 'boolean' }, dur: { type: 'number' }, rest: { type: 'boolean' } } } },
    step: { type: 'number' }, pattern: { enum: ['arp', 'strum', 'pad'] },
    rhythm: { type: 'string' }, feel: { type: 'string' }, wah: { type: 'string' }, tab: { type: 'string' },
  },
};
const record = { oneOf: [{ const: false }, { type: 'object', properties: { bars: { type: 'integer', minimum: 1, maximum: 64 }, as: { enum: ['new', 'overdub', 'replace'] }, slot: { type: 'integer', minimum: 1, maximum: 16 }, into: { enum: LOOPERS } } }] };
const action = {
  type: 'object',
  properties: {
    set: { type: 'object', propertyNames: { enum: paths } }, glide: duration,
    blooper: { enum: BLOOPER_ACTIONS }, slot: { type: 'integer', minimum: 1, maximum: 16 }, bars: { type: 'integer' }, as: { enum: ['new', 'overdub', 'replace'] },
    tape: { enum: TAPE_ACTIONS }, label: { type: 'string' }, countIn: { type: 'boolean' },
    mood: { enum: ['capture', 'preset'] }, preset: { type: 'integer' },
    tmp: { type: 'object', properties: { preset: { oneOf: [{ type: 'integer', minimum: 1, maximum: 504 }, { type: 'string', pattern: '^lab:[A-Za-z0-9-]+$' }] }, scene: { type: ['integer', 'string'] } } },
    phase: { type: 'string' }, invite: { type: 'string' }, message: { type: 'string' }, tempo: { type: 'number' },
    enable: { type: 'string' }, disable: { type: 'string' }, snapshot: { type: 'string' },
  },
};
const behavior = {
  type: 'object',
  required: ['type'],
  properties: {
    type: { enum: BEHAVIOR_TYPES }, id: { type: 'string' }, label: { type: 'string' }, when: { type: 'string' },
    target: { enum: paths }, min: { type: 'number' }, max: { type: 'number' }, from: { type: 'number' }, to: { type: 'number' },
    speed: { type: 'number' }, period: duration, over: duration, every: duration, length: { type: 'number' }, glide: duration, smooth: duration,
    shape: { enum: ['sine', 'triangle', 'breath', 'saw', 'square'] }, curve: { enum: ['linear', 'ease', 'in', 'out', 'exp'] },
    values: { type: 'array' }, order: { enum: ['cycle', 'random', 'pingpong'] }, chance: { type: 'number', minimum: 0, maximum: 1 },
    feature: { enum: FEATURES }, invert: { type: 'boolean' }, scale: { type: 'number' },
    on: {}, off: {},
    targets: { type: 'array', items: { enum: knobPaths } }, region: { type: 'object', propertyNames: { enum: knobPaths } }, step: { type: 'number' },
    mode: { enum: LOOP_MODES }, passBars: { type: 'integer' }, maxGenerations: { type: 'integer' }, use: { enum: ['A', 'B', 'both', 'random'] },
    modA: { type: 'array' }, modB: { type: 'array' }, stability: { type: 'array' }, repeats: { type: 'number' }, renew: { enum: ['slot', 'undo', 'invite'] },
    slots: { type: 'array', items: { type: 'integer', minimum: 1, maximum: 16 } }, bars: { type: 'integer' }, additive: { type: 'boolean' }, keepWet: { type: 'boolean' },
  },
};
const rule = { type: 'object', required: ['when', 'do'], properties: { id: { type: 'string' }, when: { type: 'string' }, do: { type: 'array', items: action }, hold: duration, cooldown: duration, chance: { type: 'number' }, once: { type: 'boolean' }, say: { type: 'string' } } };
const state = { type: 'object', properties: { mood: deviceState('mood'), blooper: deviceState('blooper'), tmp: deviceState('tmp'), tape: deviceState('tape') }, additionalProperties: false };
const transforms = {};
for (const t of TAPE_TRANSFORMS) transforms[t] = { type: 'number', minimum: 0, maximum: 10 };
const tape = {
  type: 'object',
  description: 'The living tape: Sonora\'s own looper, grown from your phrases. See docs/WORLD_FORMAT.md#living-tape.',
  properties: {
    fresh: { type: 'boolean', description: 'Empty the garden when the world starts' },
    key: { type: 'string', description: '"auto" (listen for it) or a note name' }, mode: { type: 'string' },
    capacity: { type: 'integer', minimum: 1, maximum: 10 }, harvest: { enum: ['auto', 'manual'] }, minScore: { type: 'number', minimum: 0, maximum: 1 },
    seasons: { type: 'object', properties: { every: duration, progression: { oneOf: [{ const: 'drift' }, { type: 'array', items: { type: 'string' }, minItems: 1 }] } } },
    transforms: { type: 'object', properties: transforms, additionalProperties: false },
    bed: { oneOf: [{ enum: ['pad', 'drone', 'off'] }, { type: 'object', properties: { voicing: { enum: ['pad', 'drone', 'off'] } } }] },
    lifespan: duration, maturity: duration,
  },
};
const schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://prototypeversions.github.io/Sonora/schema/sonora-world.schema.json',
  title: 'Sonora world',
  description: 'A Sonora world file (version 1). See docs/WORLD_FORMAT.md. Generated by tools; the validator in js/engine/experience.js is authoritative.',
  type: 'object',
  required: ['title'],
  properties: {
    sonora: { const: 1 }, id: { type: 'string' }, title: { type: 'string' }, subtitle: { type: 'string' }, description: { type: 'string' },
    category: { enum: CATEGORIES }, tags: { type: 'array', items: { type: 'string' } }, palette: { type: 'array', items: { type: 'string' }, maxItems: 6 },
    tempo: { type: 'object', properties: { bpm: { type: 'number', minimum: 30, maximum: 240 }, meter: { type: 'integer', minimum: 2, maximum: 12 } } },
    key: { type: 'string' }, scale: { type: 'string' }, seed: { type: 'integer' },
    rig: { type: 'object', properties: { setup: { enum: ['lab', 'desk', 'any', 'headphones'] }, tmpPreset: { oneOf: [{ type: 'integer', minimum: 1, maximum: 504 }, { type: 'string', pattern: '^lab:[A-Za-z0-9-]+$' }] }, destructive: { type: 'boolean' }, looper: { enum: LOOPERS }, physical: { type: 'array', items: { type: 'object', properties: { device: { type: 'string' }, text: { type: 'string' } } } } } },
    start: state,
    tape,
    behaviors: { type: 'array', items: behavior },
    rules: { type: 'array', items: rule },
    phases: { type: 'array', items: { type: 'object', properties: {
      id: { type: 'string' }, title: { type: 'string' }, text: { type: 'string' }, kind: { enum: ['gather', 'evolve', 'play', 'rest', 'lesson'] },
      length: duration, glide: duration, state, tape, tmpPreset: { oneOf: [{ type: 'integer' }, { type: 'string' }] }, music,
      onEnter: { type: 'array', items: action }, behaviors: { type: 'array', items: behavior }, rules: { type: 'array', items: rule },
      seeds: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, text: { type: 'string' }, music, record, play: { type: 'object' } } } },
    } } },
    forever: { oneOf: [{ const: true }, { type: 'object', properties: { cycle: { oneOf: [{ const: true }, { type: 'array', items: { type: 'string' } }] }, shuffle: { type: 'boolean' }, mutate: { type: 'number', minimum: 0, maximum: 1 } } }] },
    invitations: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' }, text: { type: 'string' }, music, record, every: duration, when: { type: 'string' }, phase: { type: 'string' }, cooldown: duration, timeout: duration } } },
    homeostat: { type: 'object', properties: { enabled: { type: 'boolean' }, floor: { type: 'number' }, ceiling: { type: 'number' }, patience: duration, quiet: { type: 'array', items: action }, loud: { type: 'array', items: action } } },
    listen: { type: 'object', properties: { enabled: { type: 'boolean' } } },
  },
};
fs.writeFileSync(new URL('../schema/sonora-world.schema.json', import.meta.url), JSON.stringify(schema, null, 2));
console.log('schema written');
