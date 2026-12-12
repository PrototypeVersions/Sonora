# Lab presets (Tone Master Pro)

Sonora can't upload presets to the Tone Master Pro, but it can recall any preset by number. So you install five **lab presets** once, and worlds switch between them.

Every lab preset uses the same cabling: **MOOD in FX Loop 3, Blooper in FX Loop 4**. What changes is the order of the blocks in the chain.

| Key | File | Chain | Use |
| --- | --- | --- | --- |
| `lab:A` | `presets/Sonora_A_Clean_MOOD_to_Blooper.preset` | '65 Twin (clean) → MOOD → Blooper → delay → hall | The Blooper records what the MOOD makes, so loops can be resampled from MOOD fragments |
| `lab:B` | `presets/Sonora_B_Clean_Blooper_to_MOOD.preset` | '65 Twin (clean) → Blooper → MOOD → delay → hall | The MOOD reworks the Blooper's loops live |
| `lab:C` | `presets/Sonora_C_Edge_MOOD_to_Blooper.preset` | '65 Deluxe (edge of breakup) → MOOD → Blooper → delay → hall | Blues, rock, textured improvising |
| `lab:D` | `presets/Sonora_D_Heavy_Blooper_to_MOOD.preset` | Gate → EVH 5150 IIIS Red → Blooper → MOOD → delay → hall | Metal and doom |
| `lab:E` | `presets/Sonora_E_MOOD_into_Amp.preset` | MOOD → '65 Deluxe → Blooper → delay → hall | Micro-loops distorted by the amp like a fuzz |

The files were generated with the Tone Master Pro preset builder (the `tone-master-pro-presets` skill, verified on firmware 1.8.45 and 1.8.58). Their recipes are in `presets/recipes/` so they can be rebuilt or tweaked.

## Install (once)

1. Connect the Tone Master Pro by USB and open **Pro Control**.
2. Click **My** presets, then drag each `.preset` file onto the window.
3. Note which preset number each one lands in (Sonora suggests 401-405, the last bank) and type the numbers into **Rig → Lab presets**.
4. Check the loop levels with the pedals bypassed: there should be no volume jump when a loop block is switched on.
5. Run the Hardware Lab tests “Tone Master Pro preset recall” and “Lab presets: Exp 1-4 come pre-assigned”.

## Expression assignments (already inside the files)

Every lab preset is generated with six expression assignments, so worlds can play the Fender like an instrument with no setup on the unit:

| Sonora | TMP controller (CC) | Moves |
| --- | --- | --- |
| `tmp.exp1` | EXP 1 (CC 1) | Amp volume/drive (Twin 20-65 %, Deluxe 35-85 %, 5150 gain 35-85 %) |
| `tmp.exp2` | EXP 2 (CC 2) | Hall reverb damping: bright (0) to dark (1) |
| `tmp.exp3` | MIDI Exp 1 (CC 3) | Hall reverb mix (5-75 %) and decay together |
| `tmp.exp4` | MIDI Exp 2 (CC 4) | Delay mix (0-50 %) and feedback together |

The ranges live in `presets/expressions.json`. `tools/tmp_preset.py` writes them into the preset's `exp` lists (the file format is JSON XOR-encoded with the key `JLD`; values use the parameter's stored units, so mix and decay are 0-1). Generating a preset with an added expression assignment, then importing it through Pro Control, was verified on the owner's unit in December 2026. Auto-engage on expression movement is left off on purpose.

Which TMP controller number lands on which `exp` list (CC 3 → `midiExp1`) follows Fender's naming; the Hardware Lab sweep confirms it on your unit.

## Rebuilding

The builder (the `tone-master-pro-presets` skill) is private and is **not** in this repository. With it installed:

```
python3 tools/build_lab_presets.py /path/to/tone-master-pro-presets
```

builds each recipe in `presets/recipes/` and adds the assignments from `presets/expressions.json`. `python3 tools/tmp_preset.py show presets/Sonora_A_Clean_MOOD_to_Blooper.preset` prints any preset's chain and assignments.

## Making more

Worlds can also name any preset number directly (`"tmpPreset": 37`). To add a lab preset, add a recipe, build it with the TMP skill, add an entry in `js/devices/labpresets.js` (with its chain so the simulator matches), and document it here.
