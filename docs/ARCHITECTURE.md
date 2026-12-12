# Architecture

Sonora is a static web app: plain ES modules, no build step, no server, no dependencies. It runs from GitHub Pages or any static file server, in Chrome or Edge (Web MIDI). Everything a user creates stays in their browser.

## Layers

```
 world file (.sonora.json)
        │  validateWorld()                      js/engine/experience.js
        ▼
 Conductor ──── behaviors / rules / invitations   js/engine/conductor.js, behaviors.js, expr.js
   │  │  └──── LoopKeeper (Blooper over time)      js/engine/loopkeeper.js
   │  └─────── Homeostat + NoveltyMemory           js/engine/homeostat.js, novelty.js
   ▼
 Rig (single source of truth for every setting)    js/core/rig.js
   │  flush(): only changed values, rate-limited
   ▼
 MidiManager ── roles: "pedals" / "tmp"            js/core/midi.js
   ├── Web MIDI outputs (C2MIDI Pro → MIDIbox; Tone Master Pro USB)
   └── virtual port → SimRig (Web Audio)           js/sim/sim.js, worklet.js, guitar.js

 LivingTape (Sonora's own looper)                  js/tape/tape.js, capture-worklet.js
   ├── ring buffer of the input (4 min) → phrase / loop analysis   js/tape/analysis.js
   ├── Ecology: voices, seasons, fitness, offspring (pure logic)   js/tape/ecology.js
   └── voices → duck → tilt → reverb → limiter → output
 TapeRecorder: bar-exact seeds into the tape       js/engine/taperecorder.js

 Transport: tempo, bars, MIDI clock (lookahead)    js/core/transport.js
 Listener: features from audio input               js/core/listen.js
 Views: worlds, play, rig, studio, journal         js/ui/*.js
```

## Key decisions

1. **The app owns the state.** Chase Bliss pedals only receive MIDI, so the Rig model is the truth. Every change goes through `Rig.set()`; `Rig.flush()` sends a CC only when its 0-127 value changes, at most 25 times a second per parameter. Dragging a knob in the UI **locks** that parameter so automation doesn't fight the player until it's released.
2. **Intent, not bytes.** Worlds use musical names (`mood.time`, `blooper.modA`). Device profiles (`js/devices/profiles.js`) are the only place CC numbers live, each tagged `doc`, `source` or `guess`. Hardware Lab can override option values (`Rig.calibration`, saved in localStorage) without code changes.
3. **Exact timing without a busy page.** The transport schedules MIDI with timestamps ~120 ms ahead (the “two clocks” pattern). Its timer runs in a Web Worker (`js/core/ticker.js`) because Chrome throttles timers in hidden tabs, which would break hour-long sessions; a screen wake lock is also requested. Bar-quantized actions (record, recall, phase change) get the exact bar timestamp.
4. **The simulator uses the real code path.** `SimRig` is registered as a virtual MIDI port and decodes the same bytes the pedals receive, routed by channel. Demo mode therefore tests MIDI encoding, channels, calibration and timing. In “mirror” mode it listens alongside real hardware, so the screen can show loop positions the pedals can't report.
5. **Many processes, many timescales.** A world is a set of small behaviors (seconds to tens of minutes), rules, and a loop keeper. The homeostat keeps total activity between a floor and a ceiling; the novelty memory stops exploration from circling; `forever` cycles with mutation, so worlds can run indefinitely without repeating or dying out.
6. **Safe by construction.** World files are validated with plain-language errors; conditions are parsed by a tiny expression language (no `eval`); unknown names evaluate to 0.
7. **No dependencies.** Easier to host, inspect, and hand to another agent. Tests use Node's built-in runner.

## Data and storage

- `localStorage`: settings, MIDI roles, channels, calibration, Hardware Lab results, lab preset numbers, your worlds, the journal.
- IndexedDB (`sonora` → `takes`): recorded audio takes.
- Nothing leaves the browser except MIDI to the devices.

## Timing model

- `Transport` counts 24 clock pulses per beat from its start time and emits `beat` / `bar` events slightly early with the exact `when`.
- `Conductor.tick()` runs at 10 Hz: continuous behaviors, rules, invitations, homeostat, novelty sampling, then `Rig.update()` (glides + flush).
- `Conductor._onBar()` runs discrete behaviors (`steps`, `pulse`, `loop`, `capture`) and phase changes, which happen only on bar lines and never in the middle of a recording.

## Simulator

- `worklet.js`: a simplified Blooper (layers, overdub with repeats, Additive baking, six stand-in modifiers, stability wow and flutter, 16 slots) and a MOOD micro-looper (8 s ring buffer, tape / stretch / env playback, clock decimation).
- `sim.js`: the chain (amp → MOOD ↔ Blooper in the order of the current lab preset → delay/reverb for Exp 3/4), MIDI decoding, and the virtual guitarist.
- `guitar.js`: Karplus-Strong plucked notes and `arrange()`, which turns a world's `music` block into timed notes (arpeggios, strums, riffs, scale improvisation).

These are approximations for hearing structure and testing logic, not emulations.

## Living tape

The tape exists because the Chase Bliss pedals can't report anything and the Blooper's loops are a single strand: the tape gives Sonora material it can actually hear, cut and rearrange.

- **Capture.** An AudioWorklet (`capture-worklet.js`) streams the listening input in 4096-sample blocks tagged with their audio frame into a 4-minute ring buffer. Bar-exact recordings convert transport timestamps to audio frames (`frameAt`, with an adjustable input latency).
- **Analysis** (`analysis.js`, pure and tested in Node): FFT frames give RMS, spectral flux, centroid and a 12-bin chroma from harmonic pitch salience (each note E2-E6 scores its first five harmonics). Phrases are split at silences; `findLoop` scores candidate periods by chroma/onset self-similarity, snapping to whole bars when a tempo is known; `cutLoop` snaps ends to zero crossings with short fades. Keys come from Krumhansl-Kessler profiles. Transforms (reverse, resample, granular stretch, equal-power seamless loop) are offline, so offspring are new audio, not playback tricks.
- **Ecology** (`ecology.js`, pure, seeded random): every fragment has a chroma; fitness = 0.6 × similarity to the season's chord + 0.4 × similarity to the key. Voice energy rises with fitness and falls with crowding (voices with similar brightness) and age. A population target from `tape.density` spawns or withers voices; mature, strong voices reproduce with a weighted transform. The garden is pruned to 36 fragments, keeping originals and strong, recent ones. `step()` returns events; `tape.js` turns them into Web Audio.
- **Output.** Looping AudioBufferSources with filters, pans and energy-following gains, a 4-voice pad bed that glides to each season's chord, ducking from the listener's intensity, a tilt filter, a convolution reverb and a limiter. Every fragment is normalized to the same loudness, which fixes the quiet-guitar problem found on the real rig.
- **Feedback.** Playback goes to the Mac's output; if the Fender's USB routing sent it back into the recording channels, the tape would record itself. `echoCheck()` plays a chirp and looks for it in the input (Hardware Lab).
