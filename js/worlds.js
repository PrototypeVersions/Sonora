// Loads the built-in world library (experiences/index.json) and your own worlds.

import { validateWorld, summarizeWorld } from './engine/experience.js';
import { store } from './store.js';

let cache = null;

export async function loadLibrary(force = false) {
  if (cache && !force) return cache;
  const out = [];
  try {
    const res = await fetch('experiences/index.json', { cache: 'no-cache' });
    const index = await res.json();
    const files = await Promise.all(index.worlds.map(async (f) => {
      try {
        const r = await fetch(`experiences/${f}`, { cache: 'no-cache' });
        return { file: f, raw: await r.json() };
      } catch (e) {
        console.warn('[sonora] could not load', f, e);
        return null;
      }
    }));
    for (const item of files.filter(Boolean)) out.push(entry(item.raw, 'library', item.file));
  } catch (e) {
    console.warn('[sonora] library index missing', e);
  }
  cache = out;
  return out;
}

export function myWorlds() {
  return store.myWorlds().map((raw) => entry(raw, 'mine'));
}

export function entry(raw, source, file) {
  const result = validateWorld(raw);
  return {
    id: result.world?.id ?? raw.id ?? 'world',
    raw,
    world: result.world,
    ok: result.ok,
    errors: result.errors,
    warnings: result.warnings,
    source,
    file,
    summary: result.world ? summarizeWorld(result.world) : null,
  };
}

export async function allWorlds() {
  const lib = await loadLibrary();
  return [...myWorlds(), ...lib];
}
