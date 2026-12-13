// Builds the "AI brief": everything Claude or ChatGPT needs to write a valid
// Sonora world from a plain-language idea. Generated from the live device
// profiles so it never drifts from what the app actually supports.

import { PROFILES } from '../devices/profiles.js';
import { LAB_PRESETS } from '../devices/labpresets.js';
import { BEHAVIOR_DOCS } from './behaviors.js';
import { BEHAVIOR_TYPES, BLOOPER_ACTIONS, FEATURES, TAPE_ACTIONS, TAPE_TRANSFORMS } from './experience.js';

function paramTable(deviceId) {
  const prof = PROFILES[deviceId];
  return prof.params.map((p) => {
    const kind = p.kind === 'knob' ? '0..1' : p.kind === 'toggle' ? 'true/false' : p.options.map((o) => `"${o.id}"`).join(' | ');
    return `  - ${deviceId}.${p.id} (${kind})${p.hint ? `: ${p.hint}` : ''}`;
  }).join('\n');
}

export function buildBrief(idea = '', { example } = {}) {
  const labs = Object.entries(LAB_PRESETS).map(([k, v]) => `  - "lab:${k}": ${v.name}. ${v.use}`).join('\n');
  const behaviors = BEHAVIOR_TYPES.map((t) => `  - ${t}: ${BEHAVIOR_DOCS[t]}`).join('\n');
  return `You are writing a world file for Sonora, an app that turns a guitarist's pedals into a living, evolving instrument. Reply with ONE JSON object in a \`\`\`json code block, then a two-line summary of what to expect. No other prose.

## The guitarist's rig
- Chase Bliss MOOD MkI (granular micro-looper + wet channel: reverb, delay or slip). MIDI receive only. No MIDI clock.
- Chase Bliss Blooper (looper with modifiers, 16 loop slots, follows MIDI clock). Max loop about 20-40 s, so keep recordings under 20 s (bars × beats × 60 / bpm).
- Fender Tone Master Pro: amp + effects; the MOOD sits in FX Loop 3 and the Blooper in FX Loop 4. Sonora recalls "lab presets" that set the chain order:
${labs}
  Every lab preset comes with its expression controllers assigned: tmp.exp1 = amp drive/volume, tmp.exp2 = reverb darkness, tmp.exp3 = reverb mix + decay, tmp.exp4 = delay mix + feedback. Their footswitches are assigned too: tmp.fs1 = the MOOD's FX loop block, tmp.fs2 = the Blooper's, tmp.fs3 = delay, tmp.fs4 = hall (tmp.fs5 = gate in lab:D); all on when the preset loads. Turning a loop block off (false) takes that pedal out of the sound without stopping it, a non-destructive way to drop the loop out for a section and bring it back; a "steps" behavior on tmp.fs2 does this rhythmically.
- The guitarist listens on headphones. Dunlop Cry Baby wah (played by foot; you may cue it in "music.wah").
- Sonora's own "living tape": it records the Tone Master Pro's USB audio (verified working), cuts loops out of the phrases the player plays, and grows them into an ecology of voices that follow a harmonic "season". Needs no pedals, so a world can be Fender-only.

## Settings Sonora can automate
${paramTable('mood')}
${paramTable('blooper')}
${paramTable('tmp')}
${paramTable('tape')}

Knobs are 0..1 (0.5 = 12 o'clock). Blooper Mod A/B: 0.5 is neutral; modifier slots 1-3 (A) and 4-6 (B) are user-assigned in BLIP, by default roughly: 1 smooth speed, 2 dropper, 3 trimmer, 4 stepped speed, 5 scrambler, 6 filter.

## File format (Sonora world, version 1)
{
  "sonora": 1,
  "title": "…", "subtitle": "…", "description": "2-3 sentences",
  "category": "landscape | journey | jam | song | lesson | lab",
  "tags": ["ambient", "…"], "palette": ["#0b1d2a", "#f0866a", "#7ad1c1", "#f3e3c3"],
  "tempo": { "bpm": 72, "meter": 4 }, "key": "D", "scale": "dorian",
  "rig": { "setup": "lab", "tmpPreset": "lab:B", "destructive": true,
           "physical": [{ "device": "mood", "text": "Left DIP 'Time' on for ramping" }] },
  "start": { "mood": { … }, "blooper": { … }, "tmp": { … } },
  "phases": [
    { "id": "plant", "title": "Planting", "text": "what is happening", "kind": "gather",
      "seeds": [
        { "title": "Root drone", "text": "Exactly what to play, in plain words",
          "music": { "chords": [{ "chord": "Dsus2", "frets": "xx0230", "bars": 4 }], "scale": "D major pentatonic",
                     "riff": [{ "string": 4, "fret": 0 }, { "string": 3, "fret": 12, "harmonic": true }],
                     "rhythm": "…", "feel": "…", "wah": "…" },
          "record": { "bars": 4, "as": "new" } } ] },
    { "id": "grow", "title": "Canopy", "length": "6m", "glide": "20s",
      "state": { "mood": { "channels": "both" } },
      "behaviors": [ { "type": "drift", "target": "mood.time", "min": 0.3, "max": 0.8, "speed": 0.5 } ],
      "rules": [ { "when": "silence > 8 and intensity < 0.2", "do": [{ "set": { "mood.mix": 0.7 }, "glide": "4s" }], "cooldown": "1m" } ],
      "onEnter": [{ "blooper": "renew" }],
      "tmpPreset": "lab:A" }
  ],
  "forever": { "cycle": ["grow", "…"], "shuffle": false, "mutate": 0.12 },
  "invitations": [ { "title": "New birds", "text": "…", "music": { "scale": "D major pentatonic", "position": 10 },
                     "record": { "bars": 4, "as": "overdub" }, "every": "7m" } ],
  "homeostat": { "floor": 0.18, "ceiling": 0.85 }
}

Lengths: "90s", "4m", "32 bars", "endless". A gather phase with seeds ends when all seeds are recorded.
Seed record "as": "new" (fresh loop; the first seed), "overdub" (add a layer), "replace". Optional "slot": 1-16 saves to a Blooper slot. Optional "into": "tape" | "blooper" overrides the world's looper for that recording.

## The living tape (optional; use it for Fender-only worlds or alongside the pedals)
"rig": { "looper": "tape" } sends seeds and invitations into the tape instead of the Blooper (nothing is ever erased). Configure it with a top-level "tape" object; phases may override any field with their own "tape":
"tape": { "fresh": true, "key": "auto" | "D", "mode": "minor", "capacity": 1-10 voices, "harvest": "auto" (plant every loopable phrase the player plays) | "manual" (only seeds, invitations and the player's K key),
          "seasons": { "every": "8 bars", "progression": "drift" | ["i", "VI", "III", "VII"] (Roman numerals in the key, or chord names) },
          "transforms": { ${TAPE_TRANSFORMS.map((t) => `"${t}": weight`).join(', ')} }, "bed": "pad" | "drone" | "off", "lifespan": "3m", "maturity": "45s" }
Each fragment is a voice that flourishes while it fits the current season's chord, withers when it doesn't, and (after "maturity") has transformed offspring, so the music keeps changing with no new input. Automate tape.* settings with behaviors like any knob. Keep tape recordings under 30 s.

## Behaviors (each moves one part of the rig on its own timescale)
${behaviors}
Fields: target, min, max (knobs 0..1), period/over/every (durations or bars), speed, shape, values (steps), feature (follow: ${FEATURES.join(', ')}), on/off/length (pulse), targets/region/step (wander), when (condition), label.
Loop behavior: { "type": "loop", "mode": "mutate", "every": 16, "passBars": 8, "maxGenerations": 5, "modA": [0.2, 0.8], "use": "A|B|both|random", "renew": "slot|undo|invite" }; rotate needs "slots"; resample records what is sounding as a new loop (replaces the current loop).

## Rules and actions
"when" conditions use: silence, intensity, level, density, brightness, pitch, playing, minutes, seconds, phase, phaseMinutes, bar, phaseBar, cycle, vitality, stagnation, blooper.layers, blooper.generation, any setting path (mood.mix), and functions every(n bars), chance(p), between(x,a,b). Operators: and or not == != < <= > >= + - * /.
Tape metrics for conditions: tape.voices, tape.fragments, tape.generation, tape.activity.
Actions: {"set":{path:value},"glide":"4s"} | {"blooper":"${BLOOPER_ACTIONS.join('|')}","slot":n,"bars":n} | {"tape":"${TAPE_ACTIONS.join('|')}"} (record takes "bars") | {"mood":"capture"} | {"tmp":{"preset":"lab:C"}} | {"tmp":{"scene":2}} | {"phase":"next"|"id"} | {"invite":"id"|"any"} | {"message":"…"} | {"tempo":n} | {"enable":"behaviorId"} | {"disable":"behaviorId"}.

## What makes a great world
- Fender-only worlds (no pedals) use "rig": { "setup": "any", "looper": "tape" } and no tmpPreset.
- Start with 2-4 seeds the player records (drone or bass, chords, a melody, a texture such as harmonics or scrapes). Say exactly what to play, with frets.
- Then let several behaviors run at different speeds (seconds, minutes, tens of minutes) so it never repeats.
- Use loop mutate/renew so recordings age and are refreshed, and invitations so the player can add material later.
- For long or endless worlds add "forever" with a cycle of the non-gathering phases.
- Keep knob ranges musical (avoid 0 or 1 extremes unless intended). Prefer gradual glides (10-60 s) for big changes.
- Only use the settings and behaviors listed above.
${example ? `\n## Example world\n\`\`\`json\n${example}\n\`\`\`\n` : ''}
## The request
${idea || '(Describe the musical experience you want here.)'}
`;
}
