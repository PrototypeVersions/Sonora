# Sonora

**Your pedals, alive.** Sonora turns a Chase Bliss MOOD, a Chase Bliss Blooper and a Fender Tone Master Pro into one instrument that keeps playing with you. You record a few seeds (a drone, some chords, a melody) and Sonora grows them into worlds: the MOOD harvests fragments, the Blooper ages, rearranges and renews your loops, the Tone Master Pro changes the space around them, and the music listens to you. Leave it running for an hour and it keeps evolving without repeating or fading to silence. Pick up the guitar whenever it invites you, or whenever you feel like it.

It also has its own looper, the **living tape**. Sonora listens to the Tone Master Pro's USB audio, cuts the loopable heart out of the phrases you play and grows them into a garden of voices that bloom and fade with a slowly turning harmony, and have strange offspring (reversed, stretched, an octave down). It needs no pedals at all, and you can keep a phrase *after* you've played it (press K).

It also does conventional things well: blues and jazz jams over your own loops, a doom riff that collapses into ruins, a song builder that arranges a verse and chorus, and guided lessons for the MOOD and Blooper.

**Open it:** https://prototypeversions.github.io/Sonora/ (in Chrome or Edge). It runs locally in your browser; nothing to install, no account, no subscription.

## What's inside

- **Living tape:** the garden panel under every world shows your phrases as they take root, the current season's chord, and knobs for the tape. *Phrase Garden*, *Harmonic Seasons* and *Memory River* are built around it; the first two need only the Fender.
- **Worlds:** fifteen starter experiences, from *Glass Forest* (an endless ambient ecosystem) and *Orchestral Odyssey* (peaceful → orchestral → mysterious machines → home) to *Derelict Station Blues*, *Iron Tide*, *After Hours*, *Song Builder* and two lessons.
- **Play:** a living picture of the rig, a journey ribbon, seed and invitation cards with big fretboards and chord diagrams, count-ins, virtual pedals you can grab at any time, and a running log of what the world is doing.
- **Rig:** setup and wiring diagrams, MIDI ports and channels, the Tone Master Pro lab presets, listening, direct control, a MIDI monitor, and **Hardware Lab**, which checks the undocumented details of your pedals and calibrates Sonora to them.
- **Studio:** write or edit worlds with live validation, and **Copy brief for Claude / ChatGPT**, which hands an AI everything it needs to write a world from your description. Drop the file it gives you anywhere on the page.
- **Journal:** sessions, saved moments (put the rig back exactly as it was, or grow a new world from it), recorded takes, ratings and notes, plus “copy session notes for an AI” to improve a world.
- **Simulator:** with no hardware, a Web Audio version of the rig and a virtual guitarist play every world, so you can explore anywhere. Turn on **Autopilot** to watch a world build itself.

## First session

1. Only have the Fender connected? Set **Rig → Listening** to the Tone Master Pro, run Hardware Lab → “Living tape: no feedback loop”, then open **Phrase Garden** and just play.
2. Open Sonora, pick **Glass Forest**, press **Enter this world**, tick **Autopilot**, press **Begin**. Listen to it plant its seeds and grow (simulator).
3. When the gear is connected: wire it as in **Rig → Your setup** (details in [docs/HARDWARE.md](docs/HARDWARE.md)), choose the MIDI ports, install the lab presets ([docs/LAB_PRESETS.md](docs/LAB_PRESETS.md)), and run every **Hardware Lab** test once.
4. Turn Autopilot off and play the seeds yourself.

## Ask an AI for a world

Studio → describe what you want → **Copy brief** → paste into Claude or ChatGPT → drop the returned file on Sonora. Using Claude a lot? Add the skill in [`skill/sonora-world`](skill/sonora-world) and just say “make me a Sonora world for…”.

## Documentation

- [docs/WORLD_FORMAT.md](docs/WORLD_FORMAT.md): the world file format.
- [docs/HARDWARE.md](docs/HARDWARE.md): what each device can do, what's verified, what's assumed, the test plan.
- [docs/LAB_PRESETS.md](docs/LAB_PRESETS.md): installing the Tone Master Pro presets.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how it works.
- [docs/AGENT_GUIDE.md](docs/AGENT_GUIDE.md): for AI agents (or people) continuing the project.

## Run locally

```bash
python3 -m http.server 8000   # open http://localhost:8000 in Chrome
npm test                      # engine tests (Node 20+)
```

## Publishing

GitHub Pages serves the repository as is: Settings → Pages → Deploy from a branch → `main` / root.

*Sonora is an independent project and isn't affiliated with Chase Bliss, Fender, Yamaha or Dunlop.*
