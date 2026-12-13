// Device profiles: everything Sonora knows about each piece of gear.
//
// Every parameter is stored inside Sonora as a normalized value (0..1 for knobs)
// or an option id (for switches). Profiles turn those into MIDI messages.
//
// `verified` records where a fact comes from:
//   'doc'    - stated in manufacturer documentation
//   'source' - taken from an open-source editor known to work with the pedal
//   'hardware' - confirmed on the owner's own unit
//   'guess'  - our best reading; confirm it in Rig > Hardware Lab
// See docs/HARDWARE.md for sources and the test plan.

export const ROLE = {
  TIME: 'time',       // delay time, loop length, speed
  SPACE: 'space',     // reverb, mix, wetness
  TEXTURE: 'texture', // grain, modulation, degradation
  COLOUR: 'colour',   // tone, filter, clock
  LEVEL: 'level',
  STRUCTURE: 'structure', // modes, routing, toggles
};

const knob = (id, label, cc, def, role, extra = {}) => ({ id, label, kind: 'knob', cc, def, role, verified: 'doc', ...extra });

// ---------------------------------------------------------------------------
// Chase Bliss MOOD (MkI, orange)
// CC 14-19, 21-23 from the MOOD MIDI manual, with names and option order
// confirmed by ChaseBlissEditor (MIT, Elliot Garbus). CC 103 values from the
// same editor; which value engages which channel is a guess (manual is garbled).
// MkI does NOT support MIDI clock (Chase Bliss FAQ).
// ---------------------------------------------------------------------------
export const MOOD = {
  id: 'mood',
  name: 'MOOD',
  maker: 'Chase Bliss',
  model: 'MOOD MkI',
  defaultChannel: 2,
  port: 'pedals',
  clock: false,
  colour: '#f0866a',
  channels: { left: 'Wet (Blood)', right: 'Micro-looper (Drolo)' },
  params: [
    knob('time', 'Time', 14, 0.5, ROLE.TIME, { hint: 'Wet channel: reverb size, delay time or slip speed' }),
    knob('mix', 'Mix', 15, 0.5, ROLE.SPACE, { hint: 'Balance of dry and MOOD (both channels)' }),
    knob('length', 'Length', 16, 0.6, ROLE.TIME, { hint: 'Micro-loop length' }),
    knob('modifyWet', 'Modify (wet)', 17, 0.4, ROLE.TEXTURE, { hint: 'Wet channel character: decay, feedback, slip amount' }),
    knob('clock', 'Clock', 18, 0.6, ROLE.COLOUR, { hint: 'Sample rate: lower is darker, longer and grainier' }),
    knob('modifyLoop', 'Modify (loop)', 19, 0.5, ROLE.TEXTURE, { hint: 'Micro-looper character: speed, slices, stretch' }),
    {
      id: 'wetMode', label: 'Wet mode', kind: 'select', cc: 21, role: ROLE.STRUCTURE, def: 'reverb', verified: 'source',
      options: [
        { id: 'reverb', label: 'Reverb', midi: 1 },
        { id: 'delay', label: 'Delay', midi: 2 },
        { id: 'slip', label: 'Slip', midi: 3 },
      ],
    },
    {
      id: 'routing', label: 'Routing', kind: 'select', cc: 22, role: ROLE.STRUCTURE, def: 'in', verified: 'source',
      options: [
        { id: 'in', label: 'In → Wet', midi: 1, hint: 'Your playing feeds the wet channel' },
        { id: 'both', label: 'In + Loop → Wet', midi: 2, hint: 'Playing and micro-loop both feed the wet channel' },
        { id: 'loop', label: 'Loop → Wet', midi: 3, hint: 'Only the micro-loop feeds the wet channel' },
      ],
    },
    {
      id: 'loopMode', label: 'Loop mode', kind: 'select', cc: 23, role: ROLE.STRUCTURE, def: 'tape', verified: 'source',
      options: [
        { id: 'env', label: 'Env', midi: 1, hint: 'Slices the loop following your dynamics' },
        { id: 'tape', label: 'Tape', midi: 2, hint: 'Speed and direction, like a tape machine' },
        { id: 'stretch', label: 'Stretch', midi: 3, hint: 'Time-stretches without changing pitch' },
      ],
    },
    {
      id: 'channels', label: 'Channels on', kind: 'select', cc: 103, role: ROLE.STRUCTURE, def: 'both', verified: 'guess',
      options: [
        { id: 'both', label: 'Both', midi: 127 },
        { id: 'wet', label: 'Wet only', midi: 85 },
        { id: 'loop', label: 'Loop only', midi: 45 },
        { id: 'off', label: 'Bypassed', midi: 0 },
      ],
      hint: 'Which channels are engaged. Confirm in Hardware Lab which of 85 / 45 is which.',
    },
    { id: 'expression', label: 'Expression', kind: 'knob', cc: 100, def: 0, role: ROLE.TEXTURE, verified: 'doc', lazy: true, hint: 'Moves whatever the left DIP switches assign. Only sent once a world uses it.' },
  ],
  // Program change: PC 0 = live (follows knobs); PC 1-122 recall presets.
  presets: { count: 122, live: 0, saveNeeds: 'hold both footswitches while the PC arrives (physical)' },
  physical: [
    { id: 'dips', label: 'DIP switches (ramping and expression targets)', note: 'Not reachable by MIDI on the MkI. Sonora shows pictures when a world needs them.' },
    { id: 'micro-record', label: 'Micro-loop recording', note: 'Right footswitch. Sonora cues you when a world wants a fresh micro-loop.' },
  ],
};

// ---------------------------------------------------------------------------
// Chase Bliss Blooper
// All CCs from the Blooper MIDI manual. Toggle option ORDER for Mode is not
// documented; Hardware Lab lets you confirm it and saves the result.
// ---------------------------------------------------------------------------
export const BLOOPER = {
  id: 'blooper',
  name: 'Blooper',
  maker: 'Chase Bliss',
  model: 'Blooper',
  defaultChannel: 3, // ships on 2; move it to 3 so it differs from the MOOD
  port: 'pedals',
  clock: true,
  colour: '#7ad1c1',
  params: [
    knob('volume', 'Volume', 14, 0.8, ROLE.LEVEL, { hint: 'Loop volume (ramp speed when ramping is on)' }),
    knob('layers', 'Layers', 15, 1, ROLE.STRUCTURE, { hint: 'Undo/redo as a knob: turn down to peel layers away' }),
    knob('repeats', 'Repeats', 16, 1, ROLE.TIME, { hint: 'How fast older layers fade while overdubbing. Max = classic looping' }),
    knob('modA', 'Mod A', 17, 0.5, ROLE.TEXTURE, { hint: 'Amount for modifier A (12 o’clock is neutral)' }),
    knob('stability', 'Stability', 18, 0, ROLE.TEXTURE, { hint: 'Tape wear: wow, flutter, noise, filtering' }),
    knob('modB', 'Mod B', 19, 0.5, ROLE.TEXTURE, { hint: 'Amount for modifier B (12 o’clock is neutral)' }),
    knob('ramp', 'Ramp', 20, 0.5, ROLE.TIME, { hint: 'Ramp speed when ramping is active' }),
    {
      id: 'modASlot', label: 'Mod A select', kind: 'select', cc: 21, role: ROLE.STRUCTURE, def: '1', verified: 'doc',
      options: [{ id: '1', label: '1', midi: 1 }, { id: '2', label: '2', midi: 2 }, { id: '3', label: '3', midi: 3 }],
      hint: 'Which of modifiers 1-3 the A channel uses (set by BLIP banks)',
    },
    {
      id: 'mode', label: 'Mode', kind: 'select', cc: 22, role: ROLE.STRUCTURE, def: 'normal', verified: 'guess',
      options: [
        { id: 'normal', label: 'Normal', midi: 1 },
        { id: 'additive', label: 'Additive', midi: 2 },
        { id: 'sampler', label: 'Sampler', midi: 3 },
      ],
      hint: 'The order of these three is unconfirmed. Calibrate it in Hardware Lab.',
    },
    {
      id: 'modBSlot', label: 'Mod B select', kind: 'select', cc: 23, role: ROLE.STRUCTURE, def: '4', verified: 'doc',
      options: [{ id: '4', label: '4', midi: 1 }, { id: '5', label: '5', midi: 2 }, { id: '6', label: '6', midi: 3 }],
    },
    {
      id: 'saveToggle', label: 'Save toggle', kind: 'select', cc: 24, role: ROLE.STRUCTURE, def: 'play', verified: 'doc',
      options: [
        { id: 'preview', label: 'Preview', midi: 1 },
        { id: 'play', label: 'Play (centre)', midi: 2 },
        { id: 'saveload', label: 'Save/Load', midi: 3 },
      ],
    },
    { id: 'modAOn', label: 'Mod A on', kind: 'toggle', cc: 30, def: false, role: ROLE.TEXTURE, verified: 'doc' },
    { id: 'modBOn', label: 'Mod B on', kind: 'toggle', cc: 31, def: false, role: ROLE.TEXTURE, verified: 'doc' },
    { id: 'clockListen', label: 'Follow MIDI clock', kind: 'toggle', cc: 51, def: true, role: ROLE.TIME, verified: 'doc' },
    { id: 'ramping', label: 'Ramping', kind: 'toggle', cc: 52, def: false, role: ROLE.TIME, verified: 'doc' },
    {
      id: 'division', label: 'Clock division', kind: 'select', cc: 54, role: ROLE.TIME, def: 'quarter', verified: 'doc',
      options: [
        { id: 'whole', label: 'Whole', midi: 0 }, { id: 'half', label: 'Half', midi: 1 },
        { id: 'dotted', label: 'Dotted', midi: 2 }, { id: 'quarter', label: 'Quarter', midi: 3 },
        { id: 'eighth', label: 'Eighth', midi: 4 }, { id: 'triplet', label: 'Triplet', midi: 5 },
        { id: 'sixteenth', label: 'Sixteenth', midi: 6 }, { id: 'thirtysecond', label: '32nd', midi: 7 },
      ],
    },
    { id: 'expression', label: 'Expression', kind: 'knob', cc: 100, def: 0, role: ROLE.TEXTURE, verified: 'doc', lazy: true },
  ],
  // Transport buttons: "0 is off, any value above 0 is on". Sonora sends 127 as a press.
  actions: {
    record: { cc: 1 }, play: { cc: 2 }, overdub: { cc: 3 }, stop: { cc: 4 },
    undo: { cc: 5 }, redo: { cc: 6 }, erase: { cc: 7 }, hold: { cc: 8 },
  },
  // 16 loop slots; PC 0-15 recall in play position. Saving by MIDI is unconfirmed:
  // the manual describes holding the right footswitch while a PC arrives.
  slots: 16,
  physical: [
    { id: 'blip', label: 'Modifier banks', note: 'Chosen in BLIP (Chrome, USB). Sonora names modifiers by slot number.' },
    { id: 'dips', label: 'DIP switches', note: 'Ramping and expression targets are physical switches.' },
  ],
};

// ---------------------------------------------------------------------------
// Fender Tone Master Pro
// Verified on the owner's unit (Dec 2026, Chrome Web MIDI): use the output named
// "Tone Master Pro Control" (not "DAW Mode"), channel 1, with Receive MIDI PC/CC
// set to USB and channel OMNI. Preset recall, the eight effect footswitches
// (CC 21-24, 26-29) and all four expression controllers (CC 1-4) work.
// Sonora only knows what it last sent: the Fender doesn't report its state.
// ---------------------------------------------------------------------------
// In Sonora's lab presets (presets/footswitches.json): FS1 = the MOOD's FX
// loop block, FS2 = the Blooper's, FS3 = delay, FS4 = hall, FS5 = gate (lab:D).
// Turning a loop block off takes that pedal out of the sound without stopping
// it: a non-destructive way to drop the loop out and bring it back.
const FS_LAB = { 1: 'MOOD loop block', 2: 'Blooper loop block', 3: 'delay', 4: 'hall reverb', 5: 'gate (lab:D only)' };
const fs = (n, cc) => ({
  id: `fs${n}`, label: `Footswitch ${n}`, kind: 'toggle', cc, def: true, role: ROLE.STRUCTURE, verified: 'hardware', lazy: true,
  hint: `Turns the effect on footswitch ${n} on (127) or off (0), in eight-effects mode.${FS_LAB[n] ? ` In lab presets: ${FS_LAB[n]}.` : ' Unassigned in lab presets.'}`,
});

export const TMP = {
  id: 'tmp',
  name: 'Tone Master Pro',
  maker: 'Fender',
  model: 'Tone Master Pro',
  defaultChannel: 1,
  port: 'tmp',
  clock: true,
  colour: '#c9b27c',
  params: [
    knob('exp1', 'Exp 1', 1, 0.5, ROLE.TEXTURE, { verified: 'hardware', lazy: true, hint: 'Expression 1. In lab presets: amp drive / grit.' }),
    knob('exp2', 'Exp 2', 2, 0.5, ROLE.COLOUR, { verified: 'hardware', lazy: true, hint: 'Expression 2. In lab presets: brightness of the space (reverb damping).' }),
    knob('exp3', 'MIDI Exp 3', 3, 0, ROLE.SPACE, { verified: 'hardware', hint: 'MIDI expression 3. In lab presets: reverb mix and decay together.' }),
    knob('exp4', 'MIDI Exp 4', 4, 0, ROLE.TIME, { verified: 'hardware', hint: 'MIDI expression 4. In lab presets: delay mix and feedback together.' }),
    fs(1, 21), fs(2, 22), fs(3, 23), fs(4, 24), fs(5, 26), fs(6, 27), fs(7, 28), fs(8, 29),
    {
      id: 'scene', label: 'Scene', kind: 'select', cc: 30, role: ROLE.STRUCTURE, def: 'none', verified: 'doc',
      options: [
        { id: 'none', label: '—', midi: null },
        ...Array.from({ length: 8 }, (_, i) => ({ id: String(i + 1), label: `Scene ${i + 1}`, midi: i })),
      ],
      hint: 'CC 30 value 0-7 (owner\'s manual; not yet tried on hardware).',
    },
  ],
  actions: {
    nextSong: { cc: 69, value: 127 },
    prevSong: { cc: 70, value: 127 },
  },
  presets: { count: 504, bankCc: 0, perBank: 128 },
  portNames: { prefer: /control/i, avoid: /daw/i },
  physical: [
    { id: 'install', label: 'Installing presets', note: 'Drag .preset files into Pro Control once. Sonora then recalls them by number.' },
    { id: 'midi-setup', label: 'MIDI setup', note: 'Global Settings → I/O → MIDI: Receive PC and CC = USB, channel OMNI. Use the “Tone Master Pro Control” port.' },
  ],
};

// ---------------------------------------------------------------------------
// Yamaha THR30II: no official MIDI. Used as a speaker (AUX) or as a simple amp.
// ---------------------------------------------------------------------------
export const THR = {
  id: 'thr',
  name: 'THR30II',
  maker: 'Yamaha',
  model: 'THR30II Wireless',
  port: null,
  colour: '#d9cdb4',
  params: [],
  physical: [
    { id: 'aux', label: 'Speaker mode', note: 'Tone Master Pro outputs → Hosa CMP-153 → THR AUX. Set the THR guitar volume to 0.' },
    { id: 'memories', label: 'Amp mode', note: 'Desk rig: pick a user memory (1-5); .thrl6p files load through THR Remote.' },
  ],
};

export const CRYBABY = {
  id: 'crybaby',
  name: 'Cry Baby',
  maker: 'Dunlop',
  model: 'GCB95',
  port: null,
  colour: '#9c8f86',
  params: [],
  physical: [{ id: 'wah', label: 'Wah', note: 'Played by foot. Worlds can cue sweeps and positions.' }],
};

// ---------------------------------------------------------------------------
// The living tape: Sonora's own looper (js/tape). Not hardware, so no MIDI;
// its settings are automated by worlds exactly like a pedal's knobs.
// ---------------------------------------------------------------------------
export const TAPE = {
  id: 'tape',
  name: 'Living tape',
  maker: 'Sonora',
  model: 'Phrase ecology',
  port: null,
  software: true,
  colour: '#c9a46a',
  params: [
    { id: 'level', label: 'Voices', kind: 'knob', def: 0.7, role: ROLE.LEVEL, verified: 'software', hint: 'Loudness of the recorded voices' },
    { id: 'bed', label: 'Bed', kind: 'knob', def: 0.2, role: ROLE.LEVEL, verified: 'software', hint: 'A soft pad that follows the harmony of the current season' },
    { id: 'density', label: 'Density', kind: 'knob', def: 0.5, role: ROLE.TEXTURE, verified: 'software', hint: 'How many voices live at once (1 to the capacity)' },
    { id: 'mutation', label: 'Mutation', kind: 'knob', def: 0.4, role: ROLE.TEXTURE, verified: 'software', hint: 'How often strong voices have transformed offspring' },
    { id: 'space', label: 'Space', kind: 'knob', def: 0.3, role: ROLE.SPACE, verified: 'software', hint: 'Reverb on the tape' },
    { id: 'tilt', label: 'Tilt', kind: 'knob', def: 0.65, role: ROLE.COLOUR, verified: 'software', hint: 'Dark (0) to bright (1)' },
    { id: 'duck', label: 'Make room', kind: 'knob', def: 0.5, role: ROLE.LEVEL, verified: 'software', hint: 'How much the tape steps back while you play' },
    { id: 'harvest', label: 'Harvest phrases', kind: 'toggle', def: true, role: ROLE.STRUCTURE, verified: 'software', hint: 'Plant every loopable phrase you play' },
  ],
  physical: [{ id: 'input', label: 'Input', note: 'Records the Tone Master Pro USB audio (or the simulator). Run Hardware Lab → "no feedback loop" once.' }],
};

export const PROFILES = { mood: MOOD, blooper: BLOOPER, tmp: TMP, tape: TAPE, thr: THR, crybaby: CRYBABY };

/** Look up a parameter spec by device id and parameter id. */
export function paramSpec(deviceId, paramId) {
  return PROFILES[deviceId]?.params.find((p) => p.id === paramId) ?? null;
}

/** All automatable parameter paths, e.g. "mood.time". */
export function allParamPaths() {
  const out = [];
  for (const [d, prof] of Object.entries(PROFILES)) for (const p of prof.params) out.push(`${d}.${p.id}`);
  return out;
}

/**
 * Convert a Sonora value to the MIDI data byte for a parameter.
 * Knobs: 0..1 → 0..127. Toggles: false → 0, true → 127. Selects: option.midi.
 * `calibration` may remap option MIDI values after a hardware check.
 */
export function toMidiValue(spec, value, calibration = null) {
  if (spec.kind === 'knob') {
    const v = typeof value === 'number' ? value : Number(value);
    return Math.round(Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0)) * 127);
  }
  if (spec.kind === 'toggle') return value ? 127 : 0;
  if (spec.kind === 'select') {
    const remap = calibration?.[spec.id];
    if (remap && value in remap) return remap[value];
    const opt = spec.options.find((o) => o.id === String(value));
    return opt ? opt.midi : null;
  }
  return null;
}

/** Normalize a value supplied by an Experience file for this parameter. */
export function coerceValue(spec, value) {
  if (spec.kind === 'knob') {
    if (typeof value === 'string' && value.trim().endsWith('%')) return Math.min(1, Math.max(0, parseFloat(value) / 100));
    const n = Number(value);
    if (!Number.isFinite(n)) return spec.def;
    // Allow 0-127 values from people who think in MIDI.
    return n > 1 ? Math.min(1, Math.max(0, n / 127)) : Math.max(0, n);
  }
  if (spec.kind === 'toggle') return value === true || value === 'on' || value === 1 || value === 'true';
  if (spec.kind === 'select') {
    const s = String(value).toLowerCase();
    const opt = spec.options.find((o) => o.id === s || o.label.toLowerCase() === s);
    return opt ? opt.id : spec.def;
  }
  return value;
}

/** Message bytes for a Control Change on a 1-based channel. */
export const ccBytes = (channel, cc, value) => [0xb0 | ((channel - 1) & 0x0f), cc & 0x7f, value & 0x7f];
/** Message bytes for a Program Change on a 1-based channel (program 0-127). */
export const pcBytes = (channel, program) => [0xc0 | ((channel - 1) & 0x0f), program & 0x7f];

/** Tone Master Pro preset number (1-504) → [bank CC bytes, PC bytes]. */
export function tmpPresetMessages(channel, presetNumber) {
  const n = Math.min(504, Math.max(1, Math.round(presetNumber))) - 1;
  const bank = Math.floor(n / 128);
  const program = n % 128;
  return [ccBytes(channel, 0, bank), pcBytes(channel, program)];
}
