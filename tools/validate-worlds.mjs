// Validate every world listed in experiences/index.json. Exit code 1 on errors.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateWorld, summarizeWorld } from '../js/engine/experience.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'experiences');
const index = JSON.parse(fs.readFileSync(path.join(root, 'index.json'), 'utf8'));
let failed = 0;
for (const file of index.worlds) {
  const r = validateWorld(fs.readFileSync(path.join(root, file), 'utf8'));
  const s = r.world ? summarizeWorld(r.world) : null;
  console.log(`${r.ok ? '✓' : '✗'} ${file}${s ? `  (${s.endless ? 'endless' : `${s.minutes} min`}, ${s.seeds} seeds)` : ''}`);
  for (const e of r.errors) console.log(`    error   ${e.path}: ${e.message}`);
  for (const w of r.warnings) console.log(`    warning ${w.path}: ${w.message}`);
  if (!r.ok) failed++;
}
const listed = new Set(index.worlds);
for (const f of fs.readdirSync(root)) if (f.endsWith('.sonora.json') && !listed.has(f)) console.log(`! ${f} is not listed in index.json`);
process.exit(failed ? 1 : 0);
