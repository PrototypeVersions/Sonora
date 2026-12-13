// "Lab presets": a small set of Tone Master Pro presets that Sonora switches
// between. You install them once (drag the .preset files from /presets into
// Pro Control), then tell Sonora which preset number each landed in.
// Each preset decides the order of the two effects loops:
//   FX Loop 3 = MOOD, FX Loop 4 = Blooper (cable them that way).
// Worlds refer to them as "lab:A", "lab:B" ...

export const LAB_PRESETS = {
  A: {
    name: 'Sonora A · Clean · MOOD → Blooper',
    file: 'presets/Sonora_A_Clean_MOOD_to_Blooper.preset',
    chain: 'mood-blooper',
    amp: 'clean',
    use: 'Blooper records whatever the MOOD makes, so loops can be resampled from MOOD fragments.',
  },
  B: {
    name: 'Sonora B · Clean · Blooper → MOOD',
    file: 'presets/Sonora_B_Clean_Blooper_to_MOOD.preset',
    chain: 'blooper-mood',
    amp: 'clean',
    use: 'The MOOD reworks the Blooper’s loops live: fragments, smears and stretches of your recordings.',
  },
  C: {
    name: 'Sonora C · Edge · MOOD → Blooper',
    file: 'presets/Sonora_C_Edge_MOOD_to_Blooper.preset',
    chain: 'mood-blooper',
    amp: 'crunch',
    use: 'Edge-of-breakup amp for blues, rock and textured improvising.',
  },
  D: {
    name: 'Sonora D · Heavy · Blooper → MOOD',
    file: 'presets/Sonora_D_Heavy_Blooper_to_MOOD.preset',
    chain: 'blooper-mood',
    amp: 'heavy',
    use: 'High gain for riffs and doom; the MOOD shreds the riff loops into debris.',
  },
  E: {
    name: 'Sonora E · Texture into amp',
    file: 'presets/Sonora_E_MOOD_into_Amp.preset',
    chain: 'mood-pre',
    amp: 'crunch',
    use: 'MOOD before the amp: micro-loops get distorted like a fuzz, Blooper last.',
  },
};

// Footswitches written into every lab preset (presets/footswitches.json).
// All are on when the preset loads.
export const LAB_FOOTSWITCHES = { fs1: 'MOOD loop', fs2: 'Blooper loop', fs3: 'Delay', fs4: 'Hall' };
LAB_PRESETS.D.footswitches = { ...LAB_FOOTSWITCHES, fs5: 'Gate' };
for (const lp of Object.values(LAB_PRESETS)) lp.footswitches = lp.footswitches ?? { ...LAB_FOOTSWITCHES };

export const SUGGESTED_SLOTS = { A: 401, B: 402, C: 403, D: 404, E: 405 };

export function loadLabSlots() {
  try {
    return { ...SUGGESTED_SLOTS, ...(JSON.parse(globalThis.localStorage?.getItem('sonora.labSlots') ?? '{}')) };
  } catch {
    return { ...SUGGESTED_SLOTS };
  }
}

export function saveLabSlots(slots) {
  try { globalThis.localStorage?.setItem('sonora.labSlots', JSON.stringify(slots)); } catch { /* ignore */ }
}
