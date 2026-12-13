#!/usr/bin/env python3
"""Rebuild the lab presets: build each recipe with the (private) Tone Master Pro
preset builder skill, then add the expression assignments in
presets/expressions.json and the footswitch assignments in
presets/footswitches.json.

The builder and its model database are private and are NOT part of this
repository. Point to your copy:

  python3 tools/build_lab_presets.py /path/to/tone-master-pro-presets
"""
import json
import pathlib
import subprocess
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import tmp_preset  # noqa: E402

REPO = pathlib.Path(__file__).resolve().parent.parent


def main(skill):
    builder = pathlib.Path(skill) / 'scripts' / 'tmp.py'
    if not builder.exists():
        print(f'Builder not found at {builder}')
        return 1
    spec = json.loads((REPO / 'presets' / 'expressions.json').read_text())
    fs_spec = json.loads((REPO / 'presets' / 'footswitches.json').read_text())
    for recipe in sorted((REPO / 'presets' / 'recipes').glob('*.json')):
        out = REPO / 'presets' / f'{recipe.stem}.preset'
        r = subprocess.run([sys.executable, str(builder), 'build', str(recipe), str(out)], capture_output=True, text=True)
        if r.returncode:
            print(f'✗ {recipe.stem}: {r.stdout}{r.stderr}')
            return 1
        p = tmp_preset.load(out)
        added = tmp_preset.add_expressions(p, spec)
        switches = tmp_preset.add_footswitches(p, fs_spec)
        tmp_preset.save(p, out)
        print(f'✓ {recipe.stem}: {len(added)} expression assignments, footswitches ' + ', '.join(f'FS{fs}' for fs, _ in switches))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1]) if len(sys.argv) > 1 else (print(__doc__) or 2))
