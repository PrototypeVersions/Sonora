# Sonora world format (version 1)

A **world** is one JSON file (`*.sonora.json`). It describes music and intent (“drift the MOOD's time between 30 % and 80 %”), never raw MIDI. Sonora validates it, fills in defaults and compiles it into MIDI, pictures and instructions.

The validator (`js/engine/experience.js`) is the reference implementation; `schema/sonora-world.schema.json` is a JSON Schema for editors and AI tools. Studio shows validation results live, and the AI brief (Studio → Copy brief) contains a compact version of this document.

## Top level

| Field | Type | Notes |
| --- | --- | --- |
| `sonora` | `1` | Format version. |
| `title` | string | Required. |
| `subtitle`, `description` | string | Shown in the library. |
| `category` | `landscape` \| `journey` \| `jam` \| `song` \| `lesson` \| `lab` | Library grouping. |
| `tags` | string[] | Search terms. |
| `palette` | colour strings | 2-4 colours for the visuals: background, MOOD, Blooper, highlight. |
| `tempo` | `{ "bpm": 30-240, "meter": 4 }` | Sonora's clock; the Blooper follows it. |
| `key`, `scale` | string | e.g. `"D"`, `"dorian"`. Used for “notes that fit”. |
| `rig` | object | See below. |
| `start` | device state | Settings applied when the world begins. |
| `phases` | phase[] | The journey. |
| `forever` | object | What happens after the last phase. |
| `behaviors`, `rules` | arrays | World-wide (run in every phase). |
| `invitations` | invitation[] | Moments when the world asks for new material. |
| `homeostat` | object | Keeps the music alive. |
| `seed` | number | Optional random seed (default: from the id). |

### `rig`

```json
{ "setup": "lab", "tmpPreset": "lab:B", "destructive": true,
  "physical": [{ "device": "mood", "text": "All DIP switches off." }] }
```

- `setup`: `lab` (Tone Master Pro hub), `desk` (no Fender), `headphones`, `any`.
- `tmpPreset`: `"lab:A"`…`"lab:E"` or a preset number 1-504. Phases can override it.
- `destructive`: `false` stops the world from erasing or replacing Blooper loops. Default `true`; the library marks such worlds “rewrites loops”.
- `looper`: `"blooper"` (default) or `"tape"`. Where seeds and invitations are recorded. With `"tape"` they go into Sonora's [living tape](#living-tape) and nothing on the pedals is erased, so a world can run on the Tone Master Pro alone.
- `physical`: things only the player can set; shown under “Before you start”.

## Device state

```json
{ "mood": { "time": 0.6, "wetMode": "reverb", "channels": "both" },
  "blooper": { "volume": 0.8, "mode": "additive", "modAOn": true },
  "tmp": { "exp3": 0.4, "scene": "2" } }
```

Knobs are 0-1 (0.5 is 12 o'clock). Values above 1 are read as MIDI 0-127, and `"50%"` works too. Switches take option ids.

| Path | Values |
| --- | --- |
| `mood.time` `mix` `length` `modifyWet` `clock` `modifyLoop` `expression` | 0-1 |
| `mood.wetMode` | `reverb` `delay` `slip` |
| `mood.routing` | `in` (playing → wet) `both` (playing + loop → wet) `loop` (loop → wet) |
| `mood.loopMode` | `env` `tape` `stretch` |
| `mood.channels` | `both` `wet` `loop` `off` |
| `blooper.volume` `layers` `repeats` `modA` `stability` `modB` `ramp` `expression` | 0-1 |
| `blooper.modASlot` | `1` `2` `3` |
| `blooper.modBSlot` | `4` `5` `6` |
| `blooper.mode` | `normal` `additive` `sampler` |
| `blooper.saveToggle` | `preview` `play` `saveload` |
| `blooper.modAOn` `modBOn` `clockListen` `ramping` | true / false |
| `blooper.division` | `whole` `half` `dotted` `quarter` `eighth` `triplet` `sixteenth` `thirtysecond` |
| `tmp.exp3` `exp4` `exp1` `exp2` | 0-1 (Exp 3 = reverb, Exp 4 = delay in lab presets) |
| `tmp.scene` | `1`-`8` |

## Phases

```json
{ "id": "canopy", "title": "Canopy", "text": "Light through leaves.",
  "kind": "evolve", "length": "6m", "glide": "20s",
  "state": { "mood": { "channels": "both" } },
  "tmpPreset": "lab:A",
  "onEnter": [{ "blooper": "renew" }],
  "music": { "scale": "D major pentatonic" },
  "behaviors": [], "rules": [] }
```

- `length`: `"90s"`, `"4m"`, `"32 bars"`, `"endless"`, or `"seeds"` (default for a phase with seeds: it ends when every seed is recorded). The last phase without a length is endless unless `forever` is set. Phases change on bar lines.
- `glide`: how long the phase's `state` takes to arrive (default 8 s).
- `kind`: `gather`, `evolve`, `play`, `rest`, `lesson` (informational; seeds make a gather phase).

### Seeds

```json
{ "title": "Glass chords",
  "text": "One chord per bar, picked slowly like a music box.",
  "music": { "chords": [{ "chord": "Dmaj7", "frets": "xx0222", "bars": 1 }], "pattern": "arp" },
  "record": { "bars": 4, "as": "overdub", "slot": 2 } }
```

`record.as`: `new` (fresh loop), `overdub` (new layer), `replace`. Default: the first seed is `new`, the rest overdub. `slot` saves the loop to a Blooper slot afterwards. `"record": false` means play along without recording. Keep recordings under about 20 s (bars × meter × 60 / bpm).

### Music

| Field | Example | Shown as |
| --- | --- | --- |
| `chords` | `["Am7", { "chord": "E7#9", "frets": "076780", "bars": 1, "position": 5 }]` | Chord boxes plus a big fretboard; voicings are found automatically if `frets` is missing |
| `scale`, `position` | `"A minor pentatonic"`, `5` | Fretboard window starting at that fret |
| `riff` | `[{ "string": 4, "fret": 0 }, { "string": 3, "fret": 12, "harmonic": true, "dur": 2 }, { "rest": true }]` | Numbered notes on the fretboard (strings 1 = high e … 6 = low E) |
| `step` | `0.5` | Beats per riff note (default 0.5) |
| `pattern` | `arp` `strum` `pad` | How the virtual guitarist plays chords in the simulator |
| `rhythm`, `feel`, `wah`, `tab` | text | Notes under the fretboard |

## Behaviors

Each behavior moves one part of the rig on its own timescale; several at different speeds make a world feel alive. Continuous behaviors fade in over 6 s so nothing jumps. Any behavior can have `"when"` (a condition) and `"label"`.

| Type | Fields | What it does |
| --- | --- | --- |
| `drift` | `target`, `min`, `max`, `speed` (cycles/min, default 0.6) | Smooth unpredictable wandering (fractal noise) |
| `breathe` | `target`, `min`, `max`, `period`, `shape` (`sine` `triangle` `breath` `saw` `square`), `phase` | Regular rise and fall |
| `tide` | `target`, `min`, `max`, `period` (default 8m) | Very slow breathing |
| `ramp` | `target`, `from` (default: current), `to`, `over`, `curve` (`linear` `ease` `in` `out` `exp`) | Move once, then hold |
| `follow` | `target`, `feature`, `min`, `max`, `smooth`, `invert`, `scale` | Follow your playing (needs listening) |
| `steps` | `target`, `values`, `every` (bars), `order` (`cycle` `random` `pingpong`), `glide`, `chance` | Switch through values on the bar |
| `pulse` | `target`, `on`, `off`, `every`, `length` (bars), `chance` | Briefly switch something on |
| `wander` | `targets` or `region` `{ path: [min, max] }`, `every`, `glide`, `step` | Glide several knobs to a new, unexplored combination (novelty search) |
| `loop` | `mode`, `every` (bars), `chance`, … | Look after the Blooper (below) |
| `capture` | `every` (bars), `chance`, `keepWet` | Ask the MOOD micro-looper for a fresh fragment |

Listening features for `follow` and conditions: `intensity` (0-1), `level` (0-1), `silence` (seconds), `density` (notes per second), `brightness` (0-1), `pitch` (MIDI note), `playing` (0/1).

### Loop behavior modes

- `mutate`: re-records the loop onto itself through modifiers in Additive mode, a little more changed each time. Fields: `passBars`, `maxGenerations`, `use` (`A` `B` `both` `random`), `modA` / `modB` / `stability` ranges like `[0.2, 0.8]`, `repeats`, `renew` (`slot` `undo` `invite`), `additive: false` to stay in Normal mode.
- `rotate`: recall saved slots in turn. Fields: `slots`, `order` (`cycle` `random`).
- `resample`: record whatever is sounding now (for example the MOOD's micro-loop) as a brand-new loop. Fields: `bars`, `slots` (scratch slots to save into). Replaces the current loop.
- `renew`: bring an aged loop back (recall a saved seed, undo mutations, or invite new material).

## Rules

```json
{ "when": "silence > 8 and intensity < 0.2", "hold": "2s", "cooldown": "1m", "chance": 0.7, "once": false,
  "say": "The garden blooms.", "do": [{ "set": { "mood.mix": 0.7 }, "glide": "4s" }] }
```

### Conditions

Names: the listening features above, `seconds`, `minutes`, `phase`, `phaseIndex`, `phaseMinutes`, `phaseSeconds`, `bar`, `phaseBar`, `cycle`, `bpm`, `vitality` (0-1), `stagnation` (0-1, how stuck the sound is), `listening`, `invited`, `blooper.layers`, `blooper.generation`, `blooper.state`, `blooper.saved`, and any setting path (`mood.mix`).
Operators: `and` `or` `not` `==` `!=` `<` `<=` `>` `>=` `+` `-` `*` `/` `%`, parentheses. Durations: `4s`, `2m`.
Functions: `every(16)` (true on every 16th bar), `chance(0.3)`, `between(x, a, b)`, `min`, `max`, `abs`.
Unknown names evaluate to 0, so a typo can't crash a world (the validator still checks syntax).

### Actions

| Action | Example |
| --- | --- |
| set | `{ "set": { "mood.mix": 0.7, "blooper.modAOn": true }, "glide": "4s" }` |
| blooper | `{ "blooper": "record", "bars": 4, "as": "new", "slot": 3 }`; also `play` `overdub` `stop` `undo` `redo` `erase` `recall` (`slot`) `save` `mutate` `renew` `resample` |
| mood | `{ "mood": "capture" }`, `{ "mood": "preset", "preset": 5 }` |
| tmp | `{ "tmp": { "preset": "lab:C" } }`, `{ "tmp": { "scene": 2 } }` |
| tape | `{ "tape": "record", "bars": 4 }`; also `keep` (the phrase just played), `bloom` (bring a voice forward), `thin` (let the weakest fade), `rebirth` (offspring from the strongest), `clear` |
| phase | `{ "phase": "next" }`, `{ "phase": "night" }` (on the next bar) |
| invite | `{ "invite": "new-birds" }`, `{ "invite": "any" }` |
| message | `{ "message": "Pick up the guitar." }` |
| tempo | `{ "tempo": 72 }` |
| enable / disable | `{ "disable": "behavior-id" }` |
| snapshot | `{ "snapshot": "Peak of the storm" }` (saved to the journal) |

## Invitations

```json
{ "id": "new-birds", "title": "New birds", "text": "Add a few high notes.",
  "music": { "scale": "D major pentatonic", "position": 10 },
  "record": { "bars": 4, "as": "overdub" },
  "every": "9m", "when": "phase == 'night'", "phase": "night",
  "cooldown": "3m", "timeout": "45s" }
```

Shown as a card with a fretboard; the player accepts (count-in, recorded on the bar) or passes. `every` counts from the world's start or the last time it was shown.

## Living tape

Sonora's own looper, built from the player's phrases. It listens all the time to what Sonora listens to (the Tone Master Pro's USB audio, or the simulator) and keeps the last four minutes, so the player can press **K** to keep something after playing it. With `harvest: "auto"` it also cuts the most loopable part out of every phrase that ends in a breath of silence and plants it in the *garden*.

Each fragment can become a *voice*. Voices sprout quietly, flourish while they suit the current **season** (a chord in the key), wither when they don't or when they have lived long enough, and, once mature, have **offspring**: transformed copies baked into new fragments (reversed, an octave down or up, stretched, smeared into a cloud, sliced), each a generation further from the original. Seasons move through a progression, so different fragments come forward at different times and the whole stays in harmony with no one choosing what plays. A soft **bed** can follow the season's chord.

```json
"tape": {
  "fresh": true,
  "key": "auto",
  "capacity": 6,
  "harvest": "auto",
  "seasons": { "every": "16 bars", "progression": ["i", "VI", "III", "VII"] },
  "transforms": { "reverse": 1, "octaveDown": 1, "stretch": 1.5, "smear": 1, "slice": 0.8, "octaveUp": 0.3 },
  "bed": "pad",
  "lifespan": "3m",
  "maturity": "45s"
}
```

| Field | Meaning (default) |
| --- | --- |
| `fresh` | Empty the garden when the world starts (`false`: the garden carries over between worlds in a session) |
| `key`, `mode` | `"auto"` listens for the key; or a note name with `mode` `major`/`minor`. Without a tape `key`, the world's `key`/`scale` is used |
| `capacity` | Most voices alive at once, 1-10 (6). `tape.density` chooses how many of those are alive |
| `harvest` | `"auto"` plants every loopable phrase; `"manual"` only seeds, invitations, `tape` actions and the K key |
| `minScore` | How loopable a phrase must be to be planted, 0-1 (0.45) |
| `seasons.every` | How long each chord lasts (16 bars) |
| `seasons.progression` | `"drift"` (wander through the key's chords, returning home often) or a list of Roman numerals in the key (`"i"`, `"IV"`, `"VII"`) or chord names (`"Am"`, `"Fmaj7"`) |
| `transforms` | Relative weights for offspring types; 0 disables one |
| `bed` | `"pad"`, `"drone"` (root and fifth) or `"off"` |
| `lifespan`, `maturity` | When voices begin to tire (150 s) and when they can have offspring (40 s) |

Phases may override any field with their own `"tape"` object (for example a sparse winter with `"capacity": 2`). The tape's settings (`tape.level`, `tape.bed`, `tape.density`, `tape.mutation`, `tape.space`, `tape.tilt`, `tape.duck`, `tape.harvest`) are automated like any knob, and conditions can read `tape.voices`, `tape.fragments`, `tape.generation` and `tape.activity`. A seed or invitation can choose its looper with `"record": { "bars": 4, "into": "tape" }`. Tape fragments are kept up to 30 s.

The tape is silent unless the running world uses it (has a `tape` object or `rig.looper: "tape"`) or the player wakes it in the garden panel. It is still listening, so K always works.

## Forever

```json
{ "cycle": ["canopy", "underbrush", "night", "dawn"], "shuffle": false, "mutate": 0.12 }
```

After the last phase, Sonora cycles through these phases indefinitely. `mutate` nudges each revisited phase's settings and behavior ranges by up to that amount, so no cycle repeats exactly. `"forever": true` cycles every non-gathering phase.

## Homeostat

```json
{ "floor": 0.18, "ceiling": 0.85, "patience": "25s",
  "quiet": [{ "blooper": "renew" }], "loud": [{ "set": { "mood.mix": 0.3 }, "glide": "10s" }] }
```

Sonora estimates how much sound the rig is making (from what it has sent, blended with the measured level when listening). If that stays below `floor` or above `ceiling` for `patience`, it intervenes: by default in stages (bring the loop and MOOD forward → wake the micro-looper and renew the loop → invite the player). `quiet` / `loud` replace the defaults. `"enabled": false` turns it off.
