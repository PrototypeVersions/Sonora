---
name: sonora-world
description: Writes Sonora world files (.sonora.json) for the Sonora guitar app (Chase Bliss MOOD MkI, Blooper, Fender Tone Master Pro). Use whenever someone asks for a Sonora world, experience, soundscape, jam or lesson to drop into Sonora.
---

# Sonora world writer

Sonora is a web app that turns a guitarist's pedals into a living instrument. A **world** is a JSON file the player drops onto the Sonora page. It tells the player what to record and then automates the pedals over time.

## Every request

1. Read `reference/brief.md` in this skill folder. It describes the rig, every setting Sonora can automate, the file format, the behaviors, rules, actions, and what makes a great world, with a complete example. Follow it exactly; it is generated from the app itself.
2. Write one world that matches the request:
   - 2-4 **seeds** with exact instructions (strings, frets, chord shapes like `"xx0222"`, rhythm, feel). Keep each recording under 20 seconds (bars × beats per bar × 60 / bpm).
   - Several **behaviors** running at different timescales (seconds, minutes, tens of minutes).
   - **Loop** behaviors (mutate / rotate / resample / renew) so recordings age and are refreshed.
   - **Invitations** for adding material later, and **forever** for long or endless worlds.
   - The right lab preset: `lab:A` (MOOD → Blooper, for resampling), `lab:B` (Blooper → MOOD, the MOOD reworks loops), `lab:C` (edge of breakup), `lab:D` (high gain), `lab:E` (MOOD into the amp).
   - Musical knob ranges (avoid 0 and 1 unless intended) and gentle glides for big changes.
3. If code execution is available, save the file and run `python3 scripts/check_world.py <file>`. Fix anything it reports.
4. Deliver the file as `<Title>.sonora.json` (letters, digits, underscores). In the reply, say in two or three short lines what the world does and what the player records first. Tell them: “Drop it anywhere on the Sonora page (Worlds or Studio).”

Only use settings, behaviors and actions listed in the brief. Never invent CC numbers or device features. The MOOD MkI can't follow MIDI clock, so tempo-linked delays should use the Tone Master Pro (`tmp.exp4`).

If code execution isn't available, reply with the JSON in a single ```json block instead of a file.
