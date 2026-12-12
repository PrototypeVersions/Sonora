// Sonora world files (".sonora.json"): validation and normalization.
//
// A world describes intent in musical terms. This module checks it, fills in
// defaults and reports problems in plain language, so a file written by an AI
// can never send nonsense to the hardware. The full format is documented in
// docs/WORLD_FORMAT.md and schema/sonora-world.schema.json.

import { PROFILES, paramSpec } from '../devices/profiles.js';
import { parseDuration, deepClone, isPlainObject, hashSeed } from '../core/util.js';
import { check as checkExpr } from './expr.js';
import { parseChord, parseScale, parseFrets } from '../music/theory.js';

export const FORMAT_VERSION = 1;

export const BEHAVIOR_TYPES = ['drift', 'breathe', 'tide', 'ramp', 'steps', 'follow', 'pulse', 'wander', 'loop', 'capture'];
export const LOOP_MODES = ['mutate', 'rotate', 'resample', 'renew'];
export const ACTION_KEYS = ['set', 'blooper', 'mood', 'tmp', 'tape', 'phase', 'invite', 'message', 'tempo', 'enable', 'disable', 'snapshot', 'wait'];
export const BLOOPER_ACTIONS = ['record', 'play', 'overdub', 'stop', 'undo', 'redo', 'erase', 'recall', 'save', 'mutate', 'renew', 'resample'];
export const TAPE_ACTIONS = ['record', 'keep', 'bloom', 'thin', 'rebirth', 'clear'];
export const TAPE_TRANSFORMS = ['reverse', 'octaveDown', 'octaveUp', 'stretch', 'smear', 'slice'];
export const LOOPERS = ['blooper', 'tape'];
export const FEATURES = ['intensity', 'level', 'silence', 'density', 'brightness', 'pitch', 'playing', 'outputLevel'];
export const CATEGORIES = ['landscape', 'journey', 'jam', 'song', 'lesson', 'lab'];

function slug(s) {
  return String(s ?? 'world').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'world';
}

function isParamPath(path) {
  if (typeof path !== 'string') return false;
  const [d, p] = path.split('.');
  return !!paramSpec(d, p);
}

/**
 * Validate and normalize a world. Never throws for bad content; returns
 * { ok, errors, warnings, world }.
 */
export function validateWorld(input) {
  const errors = [];
  const warnings = [];
  const err = (path, message) => errors.push({ path, message });
  const warn = (path, message) => warnings.push({ path, message });

  let raw = input;
  if (typeof input === 'string') {
    try {
      raw = JSON.parse(input);
    } catch (e) {
      return { ok: false, errors: [{ path: '', message: `This isn't valid JSON: ${e.message}` }], warnings, world: null };
    }
  }
  if (!isPlainObject(raw)) return { ok: false, errors: [{ path: '', message: 'A world must be a JSON object.' }], warnings, world: null };

  const w = deepClone(raw);
  if (w.sonora == null) warn('sonora', 'Missing "sonora": 1 (format version). Assuming version 1.');
  else if (w.sonora > FORMAT_VERSION) warn('sonora', `Made for a newer format (${w.sonora}); some parts may be ignored.`);
  w.sonora = FORMAT_VERSION;

  if (!w.title || typeof w.title !== 'string') err('title', 'Every world needs a "title".');
  w.id = slug(w.id ?? w.title);
  w.tags = Array.isArray(w.tags) ? w.tags.map(String) : [];
  w.category = CATEGORIES.includes(w.category) ? w.category : 'landscape';
  w.description = w.description ?? '';
  w.seed = Number.isFinite(w.seed) ? w.seed : hashSeed(w.id);

  // Tempo.
  w.tempo = isPlainObject(w.tempo) ? w.tempo : typeof w.tempo === 'number' ? { bpm: w.tempo } : {};
  const bpm = Number(w.tempo.bpm ?? w.bpm ?? 80);
  if (!(bpm >= 30 && bpm <= 240)) err('tempo.bpm', `Tempo ${w.tempo.bpm} is outside 30-240 BPM.`);
  w.tempo = { bpm: Math.min(240, Math.max(30, bpm || 80)), meter: Math.min(12, Math.max(2, Number(w.tempo.meter ?? 4) || 4)) };
  const dur = (v) => parseDuration(v, w.tempo.bpm, w.tempo.meter);

  if (w.key && parseScale(`${w.key} ${w.scale ?? 'major'}`) == null && parseScale(w.key) == null) warn('key', `Couldn't read key/scale "${w.key} ${w.scale ?? ''}".`);
  if (w.palette && !Array.isArray(w.palette)) { warn('palette', 'palette should be a list of colours.'); delete w.palette; }

  // Rig.
  w.rig = isPlainObject(w.rig) ? w.rig : {};
  w.rig.setup = ['lab', 'desk', 'any', 'headphones'].includes(w.rig.setup) ? w.rig.setup : 'lab';
  w.rig.physical = Array.isArray(w.rig.physical) ? w.rig.physical : [];
  if (w.rig.tmpPreset != null && !(isLabPresetKey(w.rig.tmpPreset) || (Number(w.rig.tmpPreset) >= 1 && Number(w.rig.tmpPreset) <= 504))) {
    err('rig.tmpPreset', `Tone Master Pro preset "${w.rig.tmpPreset}" must be 1-504 or a lab preset name such as "lab:A".`);
  }

  w.rig.looper = w.rig.looper ?? 'blooper';
  if (!LOOPERS.includes(w.rig.looper)) { err('rig.looper', `rig.looper must be "blooper" or "tape", not "${w.rig.looper}".`); w.rig.looper = 'blooper'; }

  // The living tape (Sonora's own looper).
  w.tape = w.tape != null || w.rig.looper === 'tape' ? checkTape(w.tape ?? {}, 'tape', err, warn, dur, false) : null;

  // Device states.
  w.start = checkState(w.start ?? {}, 'start', err, warn);

  // Behaviors & rules at world level.
  w.behaviors = checkBehaviors(w.behaviors ?? [], 'behaviors', err, warn, dur);
  w.rules = checkRules(w.rules ?? [], 'rules', err, warn);

  // Phases.
  if (!Array.isArray(w.phases) || w.phases.length === 0) {
    warn('phases', 'No phases given; Sonora will run one endless phase.');
    w.phases = [{ id: 'main', title: w.title, length: 'endless' }];
  }
  const ids = new Set();
  w.phases = w.phases.map((ph, i) => {
    const p = `phases[${i}]`;
    if (!isPlainObject(ph)) { err(p, 'Each phase must be an object.'); return { id: `phase-${i}`, title: `Phase ${i + 1}` }; }
    const out = { ...ph };
    out.id = slug(ph.id ?? ph.title ?? `phase-${i + 1}`);
    if (ids.has(out.id)) out.id = `${out.id}-${i}`;
    ids.add(out.id);
    out.title = ph.title ?? `Phase ${i + 1}`;
    out.kind = ['gather', 'evolve', 'play', 'rest', 'lesson'].includes(ph.kind) ? ph.kind : (ph.seeds ? 'gather' : 'evolve');
    if (ph.length === 'seeds' || ph.length === 'until-seeds' || (ph.length == null && ph.seeds?.length)) {
      out.lengthSec = null; // ends when all seeds are recorded
    } else if (ph.length === 'endless' || ph.length === 'forever' || (ph.length == null && i === w.phases.length - 1 && !w.forever)) {
      out.lengthSec = Infinity;
    } else if (ph.length == null) {
      warn(`${p}.length`, 'No length given; using 4 minutes.');
      out.lengthSec = 240;
    } else {
      const s = dur(ph.length);
      if (s == null) { err(`${p}.length`, `Couldn't read length "${JSON.stringify(ph.length)}". Use e.g. "4m", "32 bars", "90s" or "endless".`); out.lengthSec = 240; }
      else out.lengthSec = s;
    }
    out.glideSec = dur(ph.glide ?? '8s') ?? 8;
    out.state = checkState(ph.state ?? {}, `${p}.state`, err, warn);
    out.behaviors = checkBehaviors(ph.behaviors ?? [], `${p}.behaviors`, err, warn, dur);
    out.rules = checkRules(ph.rules ?? [], `${p}.rules`, err, warn);
    out.onEnter = checkActions(ph.onEnter ?? [], `${p}.onEnter`, err, warn);
    out.seeds = (ph.seeds ?? []).map((sd, j) => checkSeed(sd, `${p}.seeds[${j}]`, err, warn, w));
    if (ph.tmpPreset != null && !(isLabPresetKey(ph.tmpPreset) || (Number(ph.tmpPreset) >= 1 && Number(ph.tmpPreset) <= 504))) {
      err(`${p}.tmpPreset`, `Tone Master Pro preset "${ph.tmpPreset}" must be 1-504 or "lab:A"…`);
    }
    out.music = checkMusic(ph.music, `${p}.music`, warn);
    if (ph.tape != null) out.tape = checkTape(ph.tape, `${p}.tape`, err, warn, dur, true);
    return out;
  });

  // Invitations.
  w.invitations = (w.invitations ?? []).map((inv, i) => {
    const p = `invitations[${i}]`;
    const out = { ...inv };
    out.id = slug(inv.id ?? inv.title ?? `invite-${i + 1}`);
    if (!inv.text && !inv.title) warn(p, 'An invitation should say what to play ("text").');
    if (inv.when) tryExpr(inv.when, `${p}.when`, err);
    out.everySec = inv.every != null ? dur(inv.every) : null;
    out.cooldownSec = dur(inv.cooldown ?? '3m') ?? 180;
    out.timeoutSec = dur(inv.timeout ?? '45s') ?? 45;
    out.music = checkMusic(inv.music, `${p}.music`, warn);
    if (inv.record) out.record = checkRecord(inv.record, `${p}.record`, err, warn);
    return out;
  });

  // Homeostat (keeps the world alive without letting it overflow).
  const h = isPlainObject(w.homeostat) ? w.homeostat : {};
  w.homeostat = {
    enabled: h.enabled !== false,
    floor: clampNum(h.floor, 0.18, 0, 1),
    ceiling: clampNum(h.ceiling, 0.85, 0, 1),
    patienceSec: dur(h.patience ?? '25s') ?? 25,
    quiet: checkActions(h.quiet ?? [], 'homeostat.quiet', err, warn),
    loud: checkActions(h.loud ?? [], 'homeostat.loud', err, warn),
  };

  // Forever: what happens after the last phase.
  if (w.forever != null) {
    const f = w.forever === true ? { cycle: true } : w.forever;
    w.forever = {
      cycle: f.cycle === true ? w.phases.filter((ph) => ph.kind !== 'gather').map((ph) => ph.id) : Array.isArray(f.cycle) ? f.cycle.map(slug) : [],
      shuffle: !!f.shuffle,
      mutate: clampNum(f.mutate, 0.15, 0, 1),
    };
    for (const id of w.forever.cycle) if (!ids.has(id)) err('forever.cycle', `Phase "${id}" doesn't exist.`);
  } else {
    w.forever = null;
  }

  // Recordings longer than ~20 s risk the Blooper's (and the simulator's) loop limit.
  // (The living tape keeps up to 30 s per fragment.)
  const recSeconds = (bars) => (bars * w.tempo.meter * 60) / w.tempo.bpm;
  const intoTape = (rec) => (rec?.into ?? w.rig.looper) === 'tape';
  w.phases.forEach((ph, i) => (ph.seeds ?? []).forEach((sd, j) => {
    if (sd?.record && intoTape(sd.record) && recSeconds(sd.record.bars) > 30) warn(`phases[${i}].seeds[${j}].record.bars`, `${sd.record.bars} bars at ${w.tempo.bpm} BPM is ${Math.round(recSeconds(sd.record.bars))} s; the living tape keeps 30 s per fragment.`);
    else if (sd?.record && !intoTape(sd.record) && recSeconds(sd.record.bars) > 20) warn(`phases[${i}].seeds[${j}].record.bars`, `${sd.record.bars} bars at ${w.tempo.bpm} BPM is ${Math.round(recSeconds(sd.record.bars))} s; keep loops under about 20 s.`);
  }));
  w.invitations.forEach((inv, i) => {
    if (inv.record && !intoTape(inv.record) && recSeconds(inv.record.bars) > 20) warn(`invitations[${i}].record.bars`, `${inv.record.bars} bars at ${w.tempo.bpm} BPM is ${Math.round(recSeconds(inv.record.bars))} s; keep loops under about 20 s.`);
  });

  w.listen = { enabled: !!(w.listen?.enabled ?? true) };
  return { ok: errors.length === 0, errors, warnings, world: w };
}

export function isLabPresetKey(v) {
  return typeof v === 'string' && /^lab:[a-z0-9-]+$/i.test(v);
}

function clampNum(v, def, lo, hi) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
}

function tryExpr(src, path, err) {
  try {
    checkExpr(src);
    return true;
  } catch (e) {
    err(path, `Condition problem: ${e.message}`);
    return false;
  }
}

function checkState(state, path, err, warn) {
  const out = {};
  if (!isPlainObject(state)) { err(path, 'Device settings must be an object like { "mood": { "mix": 0.5 } }.'); return out; }
  for (const [d, params] of Object.entries(state)) {
    if (!PROFILES[d]) { warn(`${path}.${d}`, `Unknown device "${d}" (known: mood, blooper, tmp, tape).`); continue; }
    if (!isPlainObject(params)) { err(`${path}.${d}`, 'Device settings must be an object.'); continue; }
    out[d] = {};
    for (const [p, v] of Object.entries(params)) {
      const spec = paramSpec(d, p);
      if (!spec) { warn(`${path}.${d}.${p}`, `"${p}" isn't a ${PROFILES[d].name} setting Sonora can control.`); continue; }
      if (spec.kind === 'select' && !spec.options.some((o) => o.id === String(v).toLowerCase() || o.label.toLowerCase() === String(v).toLowerCase())) {
        err(`${path}.${d}.${p}`, `"${v}" isn't a choice for ${spec.label}. Choices: ${spec.options.map((o) => o.id).join(', ')}.`);
        continue;
      }
      if (spec.kind === 'knob' && typeof v === 'number' && (v < 0 || v > 127)) {
        err(`${path}.${d}.${p}`, `${spec.label} must be between 0 and 1 (or 0-127).`);
        continue;
      }
      out[d][p] = v;
    }
  }
  return out;
}

function checkRange(b, path, err, spec) {
  if (spec && spec.kind !== 'knob') return;
  for (const k of ['min', 'max', 'from', 'to']) {
    if (b[k] != null && !(Number(b[k]) >= 0 && Number(b[k]) <= 1)) err(`${path}.${k}`, `${k} must be between 0 and 1.`);
  }
}

function checkBehaviors(list, path, err, warn, dur) {
  if (!Array.isArray(list)) { err(path, 'behaviors must be a list.'); return []; }
  return list.map((b, i) => {
    const p = `${path}[${i}]`;
    if (!isPlainObject(b)) { err(p, 'A behavior must be an object.'); return null; }
    const out = { ...b, id: b.id ?? `${path.replace(/\W+/g, '-')}-${i}` };
    if (!BEHAVIOR_TYPES.includes(b.type)) { err(`${p}.type`, `Unknown behavior "${b.type}". Use one of: ${BEHAVIOR_TYPES.join(', ')}.`); return null; }
    if (b.when) tryExpr(b.when, `${p}.when`, err);
    const needsTarget = !['wander', 'loop', 'capture'].includes(b.type);
    if (needsTarget) {
      if (!isParamPath(b.target)) { err(`${p}.target`, `"${b.target}" isn't a controllable setting (e.g. "mood.mix", "blooper.modA", "tmp.exp3").`); return null; }
      const spec = paramSpec(...b.target.split('.'));
      if (['drift', 'breathe', 'tide', 'ramp', 'follow'].includes(b.type) && spec.kind !== 'knob') {
        err(`${p}.target`, `${b.type} needs a knob; ${b.target} is a ${spec.kind}. Use "steps" or "pulse" for switches.`);
        return null;
      }
      checkRange(b, p, err, spec);
      if (b.type === 'steps' && (!Array.isArray(b.values) || !b.values.length)) err(`${p}.values`, 'steps needs a list of "values".');
      if (b.type === 'follow' && !FEATURES.includes(b.feature)) err(`${p}.feature`, `follow needs a "feature": ${FEATURES.join(', ')}.`);
    }
    if (b.type === 'wander') {
      const targets = b.targets ?? (b.region ? Object.keys(b.region) : []);
      if (!targets.length) err(`${p}.targets`, 'wander needs "targets" (a list of knobs) or a "region".');
      for (const t of targets) if (!isParamPath(t) || paramSpec(...t.split('.')).kind !== 'knob') err(`${p}.targets`, `"${t}" isn't a knob Sonora can move.`);
      out.targets = targets;
    }
    if (b.type === 'loop' && !LOOP_MODES.includes(b.mode)) err(`${p}.mode`, `loop behavior needs "mode": ${LOOP_MODES.join(', ')}.`);
    if (b.type === 'loop' && b.mode === 'rotate' && !(Array.isArray(b.slots) && b.slots.length)) err(`${p}.slots`, 'rotate needs "slots", e.g. [1, 2, 3].');
    if (b.type === 'loop' && b.mode === 'resample' && b.slots) {
      for (const s of b.slots) if (!(s >= 1 && s <= 16)) err(`${p}.slots`, 'Blooper slots are 1-16.');
    }
    for (const k of ['period', 'over', 'every', 'length', 'smooth', 'glide']) {
      if (b[k] != null && dur(b[k]) == null) err(`${p}.${k}`, `Couldn't read ${k} "${b[k]}".`);
    }
    return out;
  }).filter(Boolean);
}

function checkActions(list, path, err, warn) {
  if (!Array.isArray(list)) list = [list];
  return list.map((a, i) => {
    const p = `${path}[${i}]`;
    if (!isPlainObject(a)) { err(p, 'An action must be an object like { "set": { "mood.mix": 0.7 } }.'); return null; }
    const key = ACTION_KEYS.find((k) => k in a);
    if (!key) { err(p, `Unknown action. Use one of: ${ACTION_KEYS.join(', ')}.`); return null; }
    if (key === 'set') {
      if (!isPlainObject(a.set)) { err(p, '"set" needs an object of setting → value.'); return null; }
      for (const t of Object.keys(a.set)) if (!isParamPath(t)) err(`${p}.set`, `"${t}" isn't a controllable setting.`);
    }
    if (key === 'blooper' && !BLOOPER_ACTIONS.includes(a.blooper)) err(`${p}.blooper`, `Blooper action must be one of: ${BLOOPER_ACTIONS.join(', ')}.`);
    if (key === 'blooper' && ['recall', 'save'].includes(a.blooper) && !(a.slot >= 1 && a.slot <= 16)) err(`${p}.slot`, 'Blooper slots are 1-16.');
    if (key === 'tape' && !TAPE_ACTIONS.includes(a.tape)) err(`${p}.tape`, `Tape action must be one of: ${TAPE_ACTIONS.join(', ')}.`);
    if (key === 'tmp' && !isPlainObject(a.tmp)) err(`${p}.tmp`, '"tmp" needs { "preset": n } or { "scene": n }.');
    return a;
  }).filter(Boolean);
}

function checkRules(list, path, err, warn) {
  if (!Array.isArray(list)) { err(path, 'rules must be a list.'); return []; }
  return list.map((r, i) => {
    const p = `${path}[${i}]`;
    if (!isPlainObject(r)) { err(p, 'A rule must be an object with "when" and "do".'); return null; }
    if (!r.when) { err(`${p}.when`, 'A rule needs a "when" condition.'); return null; }
    if (!tryExpr(r.when, `${p}.when`, err)) return null;
    const out = { ...r, id: r.id ?? `${path.replace(/\W+/g, '-')}-${i}` };
    out.do = checkActions(r.do ?? [], `${p}.do`, err, warn);
    out.holdSec = parseDuration(r.hold ?? 0) ?? 0;
    out.cooldownSec = parseDuration(r.cooldown ?? 20) ?? 20;
    return out;
  }).filter(Boolean);
}

function checkRecord(rec, path, err, warn) {
  const out = { bars: 4, as: 'new', ...rec };
  if (!['new', 'overdub', 'replace'].includes(out.as)) { warn(`${path}.as`, `record "as" should be new, overdub or replace; using new.`); out.as = 'new'; }
  if (out.slot != null && !(out.slot >= 1 && out.slot <= 16)) err(`${path}.slot`, 'Blooper slots are 1-16.');
  if (out.into != null && !LOOPERS.includes(out.into)) { warn(`${path}.into`, 'record "into" should be "blooper" or "tape"; using the world\'s looper.'); delete out.into; }
  out.bars = Math.max(1, Math.min(64, Math.round(Number(out.bars) || 4)));
  return out;
}

/**
 * The living tape's settings. With partial=true (phase overrides) only the
 * fields given are normalized; otherwise defaults are filled in.
 */
function checkTape(t, path, err, warn, dur, partial) {
  if (!isPlainObject(t)) { err(path, '"tape" must be an object.'); return partial ? {} : { fresh: false }; }
  const out = {};
  const has = (k) => t[k] != null;
  if (!partial) out.fresh = !!t.fresh;
  if (has('key')) {
    if (t.key !== 'auto' && parseScale(`${t.key} major`) == null) warn(`${path}.key`, `Couldn't read tape key "${t.key}"; listening for the key instead.`);
    out.key = t.key !== 'auto' && parseScale(`${t.key} major`) != null ? String(t.key) : 'auto';
  }
  if (has('mode')) out.mode = String(t.mode);
  if (has('capacity') || !partial) out.capacity = Math.round(clampNum(t.capacity, 6, 1, 10));
  if (has('harvest') || !partial) {
    out.harvest = ['auto', 'manual'].includes(t.harvest) ? t.harvest : 'auto';
    if (has('harvest') && out.harvest !== t.harvest) warn(`${path}.harvest`, 'harvest should be "auto" or "manual".');
  }
  if (has('minScore')) out.minScore = clampNum(t.minScore, 0.45, 0, 1);
  for (const [k, def] of [['lifespan', '150s'], ['maturity', '40s']]) {
    if (has(k) || !partial) {
      const sec = dur(t[k] ?? def);
      if (sec == null) err(`${path}.${k}`, `Couldn't read ${k} "${t[k]}".`);
      out[k] = sec ?? dur(def);
    }
  }
  if (has('seasons') || !partial) {
    const se = isPlainObject(t.seasons) ? t.seasons : {};
    if (has('seasons') && !isPlainObject(t.seasons)) err(`${path}.seasons`, '"seasons" must be an object like { "every": "16 bars", "progression": ["i", "VI", "III", "VII"] }.');
    const every = dur(se.every ?? '16 bars');
    if (every == null) err(`${path}.seasons.every`, `Couldn't read "${se.every}".`);
    let progression = se.progression ?? 'drift';
    if (progression !== 'drift') {
      if (!Array.isArray(progression) || !progression.length) { err(`${path}.seasons.progression`, 'progression must be "drift" or a list of chords such as ["I", "vi", "IV", "V"] or ["Am", "F"].'); progression = 'drift'; }
      else progression = progression.map(String);
    }
    out.seasons = { every: every ?? 32, progression };
  }
  if (has('transforms')) {
    if (!isPlainObject(t.transforms)) err(`${path}.transforms`, 'transforms must be an object of weights, e.g. { "reverse": 1, "stretch": 2 }.');
    else {
      out.transforms = {};
      for (const [k, v] of Object.entries(t.transforms)) {
        if (!TAPE_TRANSFORMS.includes(k)) { warn(`${path}.transforms.${k}`, `Unknown transform "${k}" (known: ${TAPE_TRANSFORMS.join(', ')}).`); continue; }
        out.transforms[k] = clampNum(v === true ? 1 : v === false ? 0 : v, 1, 0, 10);
      }
    }
  }
  if (has('bed')) {
    const voicing = typeof t.bed === 'string' ? t.bed : t.bed?.voicing;
    out.bed = { voicing: ['pad', 'drone', 'off'].includes(voicing) ? voicing : 'pad' };
    if (voicing && out.bed.voicing !== voicing) warn(`${path}.bed`, 'bed voicing should be "pad", "drone" or "off".');
  }
  return out;
}

function checkMusic(music, path, warn) {
  if (music == null) return null;
  if (!isPlainObject(music)) { warn(path, 'music should be an object (chords, scale, riff, notes).'); return null; }
  const out = { ...music };
  if (music.chords) {
    out.chords = (Array.isArray(music.chords) ? music.chords : String(music.chords).split(/\s+/)).map((c, i) => {
      const item = typeof c === 'string' ? { chord: c } : { ...c };
      if (item.chord && !parseChord(item.chord)) warn(`${path}.chords[${i}]`, `Couldn't read chord "${item.chord}".`);
      if (item.frets && !parseFrets(item.frets)) warn(`${path}.chords[${i}]`, `Couldn't read frets "${item.frets}" (use six characters like "x02210").`);
      return item;
    });
  }
  if (music.scale && !parseScale(music.scale)) warn(`${path}.scale`, `Couldn't read scale "${music.scale}".`);
  if (music.riff && !Array.isArray(music.riff)) warn(`${path}.riff`, 'riff should be a list of { "string": 1-6, "fret": n }.');
  return out;
}

function checkSeed(seed, path, err, warn, w) {
  if (!isPlainObject(seed)) { err(path, 'A seed must be an object.'); return null; }
  const out = { ...seed };
  out.title = seed.title ?? seed.role ?? 'Seed';
  if (!seed.text) warn(path, 'A seed should say what to play ("text").');
  out.music = checkMusic(seed.music, `${path}.music`, warn);
  out.record = checkRecord(seed.record ?? {}, `${path}.record`, err, warn);
  return out;
}

/** A short summary used by the library cards. */
export function summarizeWorld(w) {
  const total = w.phases.reduce((s, p) => s + (Number.isFinite(p.lengthSec) ? p.lengthSec : 0), 0);
  const endless = w.phases.some((p) => p.lengthSec === Infinity) || !!w.forever?.cycle?.length;
  const seeds = w.phases.reduce((s, p) => s + (p.seeds?.length ?? 0), 0);
  const devices = new Set();
  const scan = (obj) => { for (const d of Object.keys(obj ?? {})) devices.add(d); };
  scan(w.start);
  for (const p of w.phases) {
    scan(p.state);
    for (const b of p.behaviors) if (b.target) devices.add(b.target.split('.')[0]);
  }
  for (const b of w.behaviors) if (b.target) devices.add(b.target.split('.')[0]);
  if (w.rig.tmpPreset) devices.add('tmp');
  if (w.tape || w.rig.looper === 'tape') devices.add('tape');
  return { minutes: Math.round(total / 60), endless, seeds, devices: [...devices].filter((d) => PROFILES[d]) };
}
