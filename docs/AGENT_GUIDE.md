# Guide for AI agents (and humans) continuing Sonora

Read this first, then `docs/ARCHITECTURE.md`. The owner is a guitarist who wants to play and discover sounds, not configure pedals. Keep everything friendly, musical and honest about what is verified.

## Run and test

```bash
python3 -m http.server 8000     # then open http://localhost:8000 in Chrome
npm test                        # node --test tests/*.test.mjs (Node 20+, no install needed)
node tools/validate-worlds.mjs  # validates every world in experiences/
```

There is no build step. Edit files and reload. Web MIDI needs Chrome or Edge and a secure context (localhost or https).

## Map of the code

| Where | What |
| --- | --- |
| `js/devices/profiles.js` | Everything known about each device: CCs, ranges, options, provenance (`doc` / `source` / `guess`) |
| `js/devices/labpresets.js` | Tone Master Pro lab presets and the chain each sets (the simulator mirrors it) |
| `js/core/` | `rig.js` state + MIDI encoding, `midi.js` ports and roles, `transport.js` clock, `ticker.js` worker timer, `listen.js` audio features |
| `js/engine/` | `experience.js` validation, `conductor.js` runs worlds, `behaviors.js`, `loopkeeper.js`, `homeostat.js`, `novelty.js`, `expr.js`, `brief.js` (AI brief) |
| `js/tape/` | The living tape: `analysis.js` (pure DSP), `ecology.js` (pure voice/season logic), `tape.js` (Web Audio, capture, garden), `capture-worklet.js` |
| `js/sim/` | Web Audio simulator and virtual guitarist |
| `js/music/` | Theory (scales, chords, voicings) and SVG fretboards |
| `js/ui/` | Views; `app.js` wires everything |
| `experiences/` | Built-in worlds + `index.json` (list order = library order) |
| `presets/` | Lab `.preset` files, their recipes and `expressions.json`; `tools/tmp_preset.py` edits presets, `tools/build_lab_presets.py` rebuilds them (needs the private TMP skill, which must never be committed: this repo is public) |
| `schema/` | JSON Schema for worlds |
| `skill/sonora-world/` | Claude skill that writes worlds |
| `tests/` | Node tests with a fake clock (`tests/helpers.mjs`) |

## Invariants (please keep)

1. **Never send MIDI except through `Rig`** (or `Rig.action`, `blooperRecall`, `tmpPreset`). The Rig must always know the pedals' state.
2. **Every hardware fact has provenance.** If you add or change a CC, set `verified` and add a source to `docs/HARDWARE.md`. Unconfirmed behaviour gets a Hardware Lab test (`js/ui/rigview.js` → `tests()`), and its result should change behaviour through `Rig.calibration` or a calibration flag.
3. **Worlds stay declarative.** New capabilities become behavior types, actions or condition names, validated in `experience.js`, documented in `docs/WORLD_FORMAT.md` and the brief (`brief.js`), and covered by a test.
4. **Destructive Blooper actions are flagged.** Anything that erases or replaces loops respects `world.rig.destructive`.
5. **Time-critical work goes through `Transport`** (`atBar`, `inBars`, `inBeats`), not `setTimeout`.
6. **No dependencies or build step** unless there's a strong reason; the owner maintains this through AI agents and GitHub Pages.
7. **Keep `js/tape/analysis.js` and `ecology.js` free of Web Audio** so they stay testable in Node; all audio lives in `tape.js`.
8. **Private material stays out.** The owner's Tone Master Pro and THR skill ZIPs and their block catalogs are private; `.gitignore` blocks them. Reference the skill by path at build time only.
9. **The simulator decodes real MIDI.** Don't add side channels that bypass the virtual port, except for things the hardware genuinely can't report (loop position).

## Adding things

- **A behavior:** add a factory in `behaviors.js` (`value(t, dt)` for continuous, `onBar(bar, when)` or `tick(t)` for discrete), add its name to `BEHAVIOR_TYPES` and validation in `experience.js`, document it (`BEHAVIOR_DOCS`, `WORLD_FORMAT.md`), and test it in `tests/conductor.test.mjs`.
- **A device:** add a profile in `profiles.js`, a layout in `ui/pedals.js`, decoding in `sim/sim.js`, and documentation.
- **A world:** write `experiences/<name>.sonora.json`, add it to `experiences/index.json`, run `node tools/validate-worlds.mjs`. Try it with Autopilot on in the simulator.
- **A lab preset:** see `docs/LAB_PRESETS.md`.

## Status (December 2026)

0.2 added the living tape (Sonora's own looper, Fender-only worlds), verified Tone Master Pro facts (Control port, footswitches, expression CCs, expression assignments generated into presets) and three tape worlds. See `CHANGELOG.md`.

Built and tested in the simulator and in headless Chrome:
- Engine: phases, seeds, invitations, rules, ten behavior types, loop keeper (mutate / rotate / resample / renew), homeostat, novelty search, forever cycles.
- 12 starter worlds, 5 lab presets, the AI brief, the Claude skill.
- Hardware Lab with ten tests and calibration.

**Not yet tested on hardware** (the owner's MIDIbox and C2MIDI Pro were on order): see the test plan in `docs/HARDWARE.md`. The first hardware session should run every Hardware Lab test and paste the report into `docs/HARDWARE.md`.

## Ideas for next steps

- Footswitch assignments (`ftsw`) in generated presets: the owner can export “FX Pedal Board 2.preset” and “LT Celestial Drift.preset” to decode the fields (func, nodes, colours, linkGroup, switchType). Indices 0-3 and 5-8 are used; 4 is skipped.
- Living tape: tape voices in the visualizer; record takes of individual voices; let the tape feed the Blooper (play a garden voice into FX Loop 4 through the TMP's USB return) once the routing is understood; chord detection over time inside a fragment, so long fragments can be sliced by harmony.
- Close Blooper loops with Record instead of Play if Hardware Lab test 5 says so (add a calibration flag in `loopkeeper.js`).
- Pitch-aware invitations: suggest notes that fit what the loop is playing (pitch-class histogram from the listener).
- A “world from a take” flow: analyse a recorded take's loudness and brightness over time and draft a world that follows the same arc.
- Optional MIDI foot controller support so the player can accept invitations without touching the laptop.
- Optional THR30II SysEx control if the owner's firmware is 1.44 or older.
