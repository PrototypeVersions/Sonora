# Changelog

## 0.2.1 (December 2026)

- **Footswitches inside the lab presets.** Decoded from Fender's factory “FX: Pedal Board 2” (exported from the owner's unit): FS1 = MOOD loop block, FS2 = Blooper loop block, FS3 = delay, FS4 = hall, FS5 = gate (lab:D), labelled on the unit. `tools/tmp_preset.py add-fs` writes them and re-encodes the factory file byte for byte.
- A world can now drop the MOOD or the Blooper out of the sound and bring it back without stopping it (`tmp.fs1`, `tmp.fs2`); Memory River uses this. The simulator honours it.
- Recalling a preset resets what Sonora believes about the footswitches (`Rig.assume`), so the last command sent is never mistaken for the Fender's state.

## 0.2.0 (December 2026)

The living tape, and what the real Tone Master Pro taught us.

- **Living tape:** Sonora's own looper. Continuous capture from the Fender's USB audio (4-minute memory), automatic phrase harvest and loop finding, retrospective “Keep that” (K), bar-exact seed recording, an ecology of voices with lifecycles, harmonic seasons with natural selection, offspring by reverse / octave / stretch / smear / slice, a harmonic bed, level matching, ducking while you play, and an echo check. Garden panel in Play; `tape.*` settings automatable; `rig.looper`, `tape` config, phase overrides, `tape` actions and metrics in the world format.
- **New worlds:** Phrase Garden and Harmonic Seasons (Fender only), Memory River (Blooper + MOOD + tape).
- **Tone Master Pro, verified on the owner's unit:** the “Tone Master Pro Control” port (never the DAW port), footswitches 1-8 (CC 21-29), expression CCs 1-4 and continuous automation. Lab presets now carry their expression assignments (drive, reverb darkness, reverb mix + decay, delay mix + feedback), written by the new `tools/tmp_preset.py`.
- **Blooper:** USB performance MIDI confirmed not to work; Sonora only uses TRS MIDI.
- Takes now record the living tape too. The homeostat counts tape activity.

## 0.1.0 (December 2026)

First version, built before the MIDI hardware arrived.

- Engine: world format and validator, conductor (phases, seeds, invitations, rules), ten behavior types, Blooper loop keeper (mutate, rotate, resample, renew), homeostat, novelty search, endless cycles with mutation.
- Rig: Web MIDI with pedals/TMP roles, channels, calibration, lookahead MIDI clock in a Web Worker, wake lock.
- Simulator: Web Audio Blooper, MOOD micro-looper, amp and effects, virtual guitarist, autopilot.
- Interface: Worlds, Play, Rig (with Hardware Lab), Studio (with AI brief), Journal (moments, takes, notes).
- Content: 12 worlds, 5 Tone Master Pro lab presets, Claude skill.
- Docs: hardware verification, world format, architecture, agent guide.
