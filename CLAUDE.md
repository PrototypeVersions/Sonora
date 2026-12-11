# Sonora: notes for Claude

Read `docs/AGENT_GUIDE.md` before changing anything. Key rules:

- No build step, no dependencies. Plain ES modules served as static files (GitHub Pages).
- All MIDI goes through `js/core/rig.js`; device facts live in `js/devices/profiles.js` with provenance.
- Hardware facts must be labelled verified or assumed in `docs/HARDWARE.md`; unconfirmed behaviour needs a Hardware Lab test.
- World format changes must update `js/engine/experience.js`, `docs/WORLD_FORMAT.md`, `js/engine/brief.js`, `schema/`, and tests, then run `node tools/build-skill.mjs`.
- Run `npm test` and `node tools/validate-worlds.mjs` before committing.
