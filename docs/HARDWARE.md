# Hardware: what is verified, what is assumed, and how to test

Sonora drives real gear, so every fact about that gear is labelled.

- **Verified (doc)**: stated in manufacturer documentation or release notes.
- **Verified (source)**: taken from an open-source editor known to work with the pedal.
- **Verified (hardware)**: tested on the owner's own unit (date given).
- **Assumed**: our best reading. Confirm it with **Rig → Hardware Lab** and the result is saved and used.

## Tested on the owner's rig (December 2026)

| Fact | Result |
| --- | --- |
| Tone Master Pro Web MIDI port | Chrome lists **“Tone Master Pro Control”** and a separate DAW port. Sonora uses Control and never auto-picks a port named DAW. Receive channel 1, Receive PC/CC = USB, Omni. |
| TMP preset recall | CC 0 = floor((n−1)/128), then PC (n−1) mod 128 → preset n. Works. |
| TMP expression | CC 1, 2, 3, 4 (0-127) all move their assignments, including continuous automation from the browser. |
| TMP footswitches (eight-effects mode) | FS 1-8 = CC 21, 22, 23, 24, 26, 27, 28, 29; 127 = on, 0 = off. |
| Expression assignments written into a generated `.preset` | A generated preset with an added MIDI Exp 1 → reverb decay assignment imported through Pro Control and worked. Sonora's lab presets now carry their assignments (see [LAB_PRESETS.md](LAB_PRESETS.md)). |
| TMP USB audio in Chrome | Captures fine; recording several layers works. The guitar came in quieter than synthesized backing, so the living tape normalizes every phrase. Playback follows the Mac's output, so check for feedback (Hardware Lab → “Living tape: no feedback loop”). |
| Blooper over USB | Firmware updates through BLIP work, but **performance MIDI over USB (volume, stop) did not**. Sonora only controls the Blooper over TRS MIDI from the MIDIbox. |
| Footswitch assignments in a `.preset` | Decoded from Fender's factory “FX: Pedal Board 2” exported by the owner: `ftsw` list *i* = CC 21 + *i* (list 4 unused). The lab presets now carry FS1-5 assignments in that format. Importing them is **not yet tested**; custom labels are the least certain part. |
| Not yet tested | Chase Bliss TRS MIDI (MIDIbox, C2MIDI Pro and cables still on the way); the TMP's built-in looper by MIDI; importing presets with generated footswitch assignments. |

USB detection is not evidence that performance MIDI works (the Blooper shows up over USB but ignores it), and the last value Sonora sent is not proof of a device's state.

Last researched: December 2026.

## The rig

| Device | Role in Sonora | How Sonora reaches it |
| --- | --- | --- |
| Chase Bliss MOOD MkI (orange) | Granular micro-looper and wet channel; makes fragments and atmosphere | MIDI over TRS from the Chase Bliss MIDIbox (receive only) |
| Chase Bliss Blooper | The long-term memory: loops that are recorded, mutated, rotated and renewed | MIDI over TRS from the MIDIbox (receive only); USB is for BLIP |
| Fender Tone Master Pro | Amp, cab and effects; hosts the MOOD (FX Loop 3) and Blooper (FX Loop 4); audio interface | USB MIDI and USB audio, one USB-C cable |
| Yamaha THR30II | Optional: speaker (AUX input) or a simple amp in the Desk rig. The owner mostly uses headphones. | No MIDI in Sonora (see below) |
| Dunlop Cry Baby GCB95 | Played by you; worlds can cue it | Not controllable |
| CME C2MIDI Pro | USB-C to 5-pin MIDI from the Mac | Class compliant, no driver |
| Chase Bliss MIDIbox | 5-pin MIDI → ring-active TRS for both Chase Bliss pedals | Needs its own power |

The MacBook Air has two USB-C ports: one for the Tone Master Pro, one for the C2MIDI Pro.

## Wiring (Lab rig)

1. Guitar → Cry Baby → Tone Master Pro input 1.
2. Tone Master Pro **FX Loop 3** send → MOOD input; MOOD output → FX Loop 3 return.
3. Tone Master Pro **FX Loop 4** send → Blooper input; Blooper output → FX Loop 4 return.
4. Tone Master Pro outputs L/R → Hosa CMP-153 (two 1/4" plugs to one 3.5 mm stereo plug) → THR30II **AUX**. Turn the THR's guitar volume down; set its AUX level with the AUX knob. Or use headphones on the Tone Master Pro.
5. Mac USB-C 1 → Tone Master Pro USB.
6. Mac USB-C 2 → CME C2MIDI Pro. Its **black plug (“TO MIDI IN”)** goes into the MIDIbox **MIDI IN**. The white plug is unused.
7. MIDIbox (powered) → two **TRS** (stereo) cables → the TAP/MIDI jack on the MOOD and on the Blooper.
8. The USB-C to Micro-USB cable is for BLIP (Blooper firmware, modifier banks, WAV export).

Which order the pedals sit in is chosen per preset in the Tone Master Pro (see [LAB_PRESETS.md](LAB_PRESETS.md)), so you never re-cable to change the chain.

**Desk rig (no Fender):** guitar → Cry Baby → MOOD → Blooper → THR30II guitar input. The Mac still drives both pedals through the C2MIDI Pro and MIDIbox.

## One-time device settings

- **MIDIbox:** internal jumper on **RING** (Chase Bliss support page).
- **MOOD:** stays on MIDI channel 2 (the default).
- **Blooper:** move to **channel 3** so it differs from the MOOD: hold both footswitches while powering on, release, then send a Program Change on channel 3 (Hardware Lab has a button for this).
- **Tone Master Pro:** firmware 1.7.53 or later (MIDI over USB). In Settings → I/O → MIDI: MIDI over USB on, receive channel 1 (or Omni), Receive MIDI preset change on. Optional: MIDI Clock Receive on (then the tap footswitch follows Sonora).
- **Lab presets:** install them once (see [LAB_PRESETS.md](LAB_PRESETS.md)); their expression assignments are already inside.

## Chase Bliss MOOD MkI

| Function | MIDI | Status |
| --- | --- | --- |
| Time, Mix, Length, Modify (wet), Clock, Modify (loop) | CC 14, 15, 16, 17, 18, 19 (0-127 = full knob travel) | Verified (doc: [MOOD MIDI manual](https://www.chasebliss.com/s/MOOD_MIDI-Manual_Pedal_Chase-Bliss.pdf); names and order: [ChaseBlissEditor](https://github.com/ElliotGarbus/ChaseBlissEditor), MIT) |
| Wet mode Reverb / Delay / Slip | CC 21 values 1, 2, 3 | Verified (source) |
| Routing In→Wet / In+Loop→Wet / Loop→Wet | CC 22 values 1, 2, 3 | Verified (source) |
| Loop mode Env / Tape / Stretch | CC 23 values 1, 2, 3 | Verified (source) |
| Which channels are engaged | CC 103: 127 both, 0 none, 85 / 45 one or the other | Values verified (source); **which of 85/45 is wet vs loop is assumed** → Hardware Lab test “MOOD channel switching” |
| Expression | CC 100 (moves whatever the DIPs assign) | Verified (doc) |
| Presets | PC 1-122 recall; PC 0 = live; saving needs both footswitches held | Verified (doc) |
| MIDI clock | **Not supported** | Verified ([Chase Bliss FAQ](https://www.chasebliss.com/mood)) |
| DIP switches, reading any setting back | Not available over MIDI | Verified (doc; MkI has no DIP CCs, pedals are receive-only) |
| Re-engaging the loop channel (CC 103) captures a new micro-loop | — | **Assumed** → Hardware Lab test “A fresh MOOD micro-loop by MIDI”. Worlds using `capture` simply keep the old fragment if this fails. |

Because the MOOD can't follow clock, Sonora sets its Time knob directly and, where a world wants tempo-related delays, uses the Tone Master Pro's delay (Exp 4) instead.

## Chase Bliss Blooper

| Function | MIDI | Status |
| --- | --- | --- |
| Record, Play, Overdub, Stop, Undo, Redo, Erase, Hold | CC 1-8 (any value > 0 = press) | Verified (doc: [Blooper MIDI manual](https://blooper.chasebliss.com/midi/docs/midi-manual.pdf)) |
| Volume, Layers, Repeats, Mod A, Stability, Mod B, Ramp | CC 14-20 | Verified (doc) |
| Mod A select, Mode, Mod B select, Save toggle | CC 21, 22, 23, 24 values 1-3 | CCs verified (doc); **the Mode toggle's value order (Normal / Additive / Sampler) is not documented** → Hardware Lab calibration |
| Mod A / Mod B on | CC 30, 31 | Verified (doc) |
| Follow MIDI clock, ramping, clock division | CC 51, 52, 54 | Verified (doc) |
| Recall loop slot | PC 0-15 = slots 1-16 | Verified (doc) |
| Save loop slot by MIDI | Manual describes holding the right footswitch while a PC arrives | **Assumed to need a physical press.** Hardware Lab tries two MIDI methods (CC 8 Hold + PC; Save toggle + PC). If neither works, Sonora asks you to save by hand and waits. |
| Record closes with Play | Sonora presses Record (CC 1) to start and Play (CC 2) to close the loop | **Assumed** → Hardware Lab “Recording by MIDI” |
| USB | BLIP uses Chrome's Web MIDI for firmware, modifier banks and WAV export | Verified ([BLIP](https://blip.chasebliss.com)); **performance CCs over USB do not work** (hardware, Dec 2026), so Sonora never sends them there |

Modifier slots 1-6 are whatever you load in BLIP. Sonora's worlds assume the common defaults: A = 1 smooth speed, 2 dropper, 3 trimmer; B = 4 stepped speed, 5 scrambler, 6 filter.

## Fender Tone Master Pro

| Function | MIDI | Status |
| --- | --- | --- |
| MIDI over USB (send and receive) | Settings → I/O → MIDI | Verified (doc, firmware 1.7.53, [release notes](https://support.fender.com/hc/en-us/articles/46768129660315-Fender-Tone-Master-Pro-Firmware-and-Pro-Control-App-Updates)) |
| Preset recall | CC 0 bank (0-3) then PC 0-127 → presets 1-504 | Verified (doc and hardware) |
| Expression assignments inside a preset file | `exp.exp1`, `exp.exp2`, `exp.midiExp1`, `exp.midiExp2` lists; stored units (mix and decay 0-1) | Verified (hardware): written by `tools/tmp_preset.py` |
| Built-in looper by MIDI | — | Not tested; Sonora doesn't use it |
| Expression 1-4 | CC 1, 2 (pedals 1, 2), CC 3, 4 (MIDI expression 3, 4) | Verified (hardware) |
| Footswitches 1-8 (eight-effects mode) | CC 21, 22, 23, 24, 26, 27, 28, 29 (127 on, 0 off) | Verified (hardware) |
| Scenes | CC 30 values 0-7 | Verified (doc, 1.7.53) |
| Next / previous song | CC 69 / 70 | Verified (doc) |
| MIDI clock receive | Yes | Verified (doc); sending clock unverified (not needed) |
| Install a new preset from the computer | Only by dragging into Pro Control | Verified (no public protocol). Sonora works around it with lab presets you install once. |
| USB audio | 4 in / 4 out | Verified (doc); capture in Chrome verified (hardware). Which channels carry dry vs processed signal is **assumed** (Sonora listens to channels 1-2, the processed sound, which is what the living tape records). |

## Yamaha THR30II

No official MIDI. Yamaha's own remote uses SysEx that has been reverse-engineered, but a January 2026 note from that project says it only works with older firmware (1.44 and earlier) ([THRII direct USB pedalboard](https://github.com/martinzw/THRII-direct-USB-pedalboard)). Sonora therefore treats the THR as a speaker (AUX) or a manual amp (Desk rig, presets from your THR skill through THR Remote). Its USB audio is class compliant, so the Mac can also play through it.

## What only you can do (manual)

- DIP switches on both pedals (worlds list them under “Before you start”).
- Choosing Blooper modifier banks in BLIP.
- Installing lab presets in Pro Control (drag and drop).
- Possibly saving Blooper loops (until Hardware Lab shows a MIDI method works).
- Playing the wah.

## Test plan (Rig → Hardware Lab)

Run these once with everything connected. Each result is saved and changes Sonora's behaviour; **Copy hardware report** produces JSON you can paste here or into a chat.

1. MIDI reaches the MOOD (sweep Mix).
2. Move the Blooper to channel 3.
3. Calibrate the Blooper mode toggle order.
4. MOOD channel switching (85 vs 45).
5. Recording by MIDI (Record, two bars, Play).
6. Saving loops by MIDI (method A, B or manual).
7. A fresh MOOD micro-loop by MIDI.
8. Tone Master Pro preset recall (lab:A).
9. Tone Master Pro Exp 1-4 (pre-assigned in the lab presets) and footswitches 1-8.
10. Living tape: no feedback loop (needs listening set to the Tone Master Pro).
11. Tone Master Pro follows Sonora's tempo (optional).

Then: Rig → Listen to → the Tone Master Pro's USB input, and confirm the meter moves when you play.

### Hardware results log

_Paste hardware reports here as tests are run._
