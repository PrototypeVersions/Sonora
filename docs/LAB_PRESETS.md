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
4. In each lab preset on the unit, open **EXP Assign** and assign:
   - **MIDI Exp 3** → the hall reverb's **Mix** (0 % to about 60 %).
   - **MIDI Exp 4** → the delay's **Mix** (0 % to about 50 %).
   Save the preset. (The builder can't write expression assignments yet.)
5. Check the loop levels with the pedals bypassed: there should be no volume jump when a loop block is switched on.
6. Run the Hardware Lab tests “Tone Master Pro preset recall” and “Exp 3 and Exp 4”.

## Making more

Worlds can also name any preset number directly (`"tmpPreset": 37`). To add a lab preset, add a recipe, build it with the TMP skill, add an entry in `js/devices/labpresets.js` (with its chain so the simulator matches), and document it here.
