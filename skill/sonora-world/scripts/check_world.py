#!/usr/bin/env python3
"""Basic checks for a Sonora world file. Uses jsonschema if installed.

Usage: python3 check_world.py world.sonora.json
The app's own validator is stricter and gives friendlier messages; this catches
the common mistakes before the file reaches the player.
"""
import json
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent.parent
DUR = re.compile(r'^[0-9.]+\s*(ms|s|sec|secs|seconds?|m|min|mins|minutes?|h|hours?|bars?|beats?)?$')


def main(path):
    try:
        world = json.loads(pathlib.Path(path).read_text())
    except Exception as e:  # noqa: BLE001
        print(f'Not valid JSON: {e}')
        return 1
    problems = []
    try:
        import jsonschema  # type: ignore
        schema = json.loads((HERE / 'reference' / 'sonora-world.schema.json').read_text())
        for err in jsonschema.Draft202012Validator(schema).iter_errors(world):
            problems.append(f"{'/'.join(map(str, err.path)) or '(top)'}: {err.message[:200]}")
    except ImportError:
        print('(jsonschema not installed: running basic checks only)')
    if not world.get('title'):
        problems.append('title is missing')
    bpm = (world.get('tempo') or {}).get('bpm', 80)
    meter = (world.get('tempo') or {}).get('meter', 4)
    phase_ids = set()
    for i, ph in enumerate(world.get('phases') or []):
        phase_ids.add(ph.get('id'))
        length = ph.get('length')
        if isinstance(length, str) and length not in ('endless', 'forever', 'seeds', 'until-seeds') and not DUR.match(length):
            problems.append(f'phases[{i}].length "{length}" is not a duration')
        for j, seed in enumerate(ph.get('seeds') or []):
            rec = seed.get('record') or {}
            if rec and rec.get('bars') and rec['bars'] * meter * 60 / bpm > 20:
                problems.append(f'phases[{i}].seeds[{j}] records {rec["bars"]} bars = {rec["bars"] * meter * 60 / bpm:.0f} s (keep under 20 s)')
    forever = world.get('forever')
    if isinstance(forever, dict) and isinstance(forever.get('cycle'), list):
        for pid in forever['cycle']:
            if pid not in phase_ids:
                problems.append(f'forever.cycle names unknown phase "{pid}"')
    if problems:
        print('Problems:')
        for p in problems:
            print(' -', p)
        return 1
    print(f'OK: "{world["title"]}" with {len(world.get("phases") or [])} phases')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1]) if len(sys.argv) > 1 else 2)
