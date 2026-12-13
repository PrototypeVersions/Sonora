#!/usr/bin/env python3
"""Tone Master Pro .preset helpers that need no private data.

.preset files are compact JSON XOR-encoded with the repeating key b"JLD"
(no checksum). This module reads/writes them and adds expression
assignments in the format verified on the owner's unit (Dec 2026):

  exp.exp1 / exp.exp2 / exp.midiExp1 / exp.midiExp2 = [assignment, ...]

and footswitch assignments in the format of Fender's own factory preset
"FX: Pedal Board 2" (exported from the owner's unit, Dec 2026):

  ftsw = 20 lists; list i holds the switch answering MIDI CC 21 + i.
  In eight-effects mode FS1-FS4 are lists 0-3 and FS5-FS8 are lists 5-8
  (list 4 = CC 25 is unused); lists 9-19 are empty in factory presets.
  Each switch: {colorA, colorB: 0, customLabel, func: "on-off",
  isActive (= the block is on when the preset loads), linkGroup: 0,
  nodes: [{groupId, nodeId}], switchType: 0}

Usage:
  python3 tools/tmp_preset.py show FILE.preset
  python3 tools/tmp_preset.py add-exp FILE.preset presets/expressions.json [OUT.preset]
  python3 tools/tmp_preset.py add-fs FILE.preset presets/footswitches.json [OUT.preset]
"""
import json
import sys
import uuid

KEY = b'JLD'
SLOTS = ('exp1', 'exp2', 'midiExp1', 'midiExp2')


def xor(data: bytes) -> bytes:
    return bytes(b ^ KEY[i % 3] for i, b in enumerate(data))


def load(path):
    with open(path, 'rb') as f:
        return json.loads(xor(f.read()))


def save(obj, path):
    with open(path, 'wb') as f:
        f.write(xor(json.dumps(obj, separators=(',', ':')).encode()))


def nodes(preset):
    for group, items in preset['audioGraph']['guitarNodes'].items():
        for node in items:
            yield group, node


def assignment(group, node_id, param, heel, toe):
    # Field set copied from an assignment tested on hardware. expAutoOff is
    # left False: its exact behaviour is unverified and it could bypass a
    # block when the controller sits at the heel.
    return {
        'expAutoOff': False,
        'expAutoOn': 0,
        'func': 'param',
        'groupId': group,
        'heel': float(heel),
        'liveMode': False,
        'nodeId': node_id,
        'paramId': param,
        'taper': 't50',
        'toe': float(toe),
        'valueType': 'float',
    }


def add_expressions(preset, spec):
    """Add assignments from spec; returns a list of (slot, nodeId, param) added."""
    added = []
    preset.setdefault('exp', {})
    for slot in SLOTS:
        for rule in spec.get(slot, []):
            for group, node in nodes(preset):
                if not node['nodeId'].startswith(rule['node']):
                    continue
                params = node.get('dspUnitParameters', {})
                if rule['param'] not in params:
                    raise ValueError(f"{node['nodeId']} has no parameter {rule['param']!r}")
                stored = params[rule['param']]
                if isinstance(stored, bool) or not isinstance(stored, (int, float)):
                    raise ValueError(f"{node['nodeId']}.{rule['param']} is not numeric")
                if not (0.0 <= stored <= 1.0) and not rule.get('raw'):
                    raise ValueError(f"{node['nodeId']}.{rule['param']} is stored as {stored}, not 0-1; set heel/toe in its own units and add \"raw\": true")
                lst = preset['exp'].get(slot) or []
                lst = [a for a in lst if not (a.get('nodeId') == node['nodeId'] and a.get('paramId') == rule['param'])]
                lst.append(assignment(group, node['nodeId'], rule['param'], rule['heel'], rule['toe']))
                preset['exp'][slot] = lst
                added.append((slot, node['nodeId'], rule['param']))
    return added


FS_INDEX = {1: 0, 2: 1, 3: 2, 4: 3, 5: 5, 6: 6, 7: 7, 8: 8}
# Colour numbers Fender's factory preset uses per block type.
FS_COLOURS = {'loop': 1, 'dynamics': 3, 'modulation': 5, 'reverb': 7, 'delay': 9, 'chorus': 11, 'drive': 13, 'amp': 13, 'other': 15}


def footswitch(nodes_, active, label='', colour=15):
    return {
        'colorA': int(colour),
        'colorB': 0,
        'customLabel': label,
        'func': 'on-off',
        'isActive': bool(active),
        'linkGroup': 0,
        'nodes': nodes_,
        'switchType': 0,
    }


def add_footswitches(preset, spec):
    """spec: {"switches": [{"fs": 1-8, "nodes": [prefix, ...], "label": "", "colour": "loop"}]}.

    A switch whose blocks aren't in this preset is skipped (so one spec can
    serve presets with different chains). Returns [(fs, [nodeIds])].
    """
    ftsw = preset.get('ftsw') or []
    ftsw = (ftsw + [[] for _ in range(20)])[:20]
    added = []
    for sw in spec.get('switches', []):
        fs = int(sw['fs'])
        if fs not in FS_INDEX:
            raise ValueError(f'footswitch {fs}: use 1-8')
        found = []
        states = []
        for prefix in sw['nodes']:
            for group, node in nodes(preset):
                if node['nodeId'].startswith(prefix):
                    found.append({'groupId': group, 'nodeId': node['nodeId']})
                    states.append(not node.get('dspUnitParameters', {}).get('bypass', False))
                    break
        if not found or (sw.get('all', True) and len(found) < len(sw['nodes'])):
            continue
        if len(set(states)) > 1:
            raise ValueError(f'footswitch {fs}: its blocks start in different on/off states')
        colour = sw.get('colour', 'other')
        colour = FS_COLOURS.get(colour, colour) if isinstance(colour, str) else colour
        ftsw[FS_INDEX[fs]] = [footswitch(found, states[0], sw.get('label', ''), colour)]
        added.append((fs, [n['nodeId'] for n in found]))
    preset['ftsw'] = ftsw
    return added


def main(argv):
    if len(argv) >= 2 and argv[0] == 'show':
        p = load(argv[1])
        print(p['info']['displayName'])
        for group, node in nodes(p):
            print(f"  {group} {node['nodeId']}")
        for slot in SLOTS:
            for a in (p.get('exp', {}).get(slot) or []):
                print(f"  {slot}: {a['nodeId']}.{a['paramId']} {a['heel']}→{a['toe']}")
        inv = {i: fs for fs, i in FS_INDEX.items()}
        for i, lst in enumerate(p.get('ftsw') or []):
            for sw in lst:
                name = f"FS{inv[i]}" if i in inv else f"list {i}"
                blocks = ' + '.join(n['nodeId'] for n in sw.get('nodes', []))
                label = f' "{sw["customLabel"]}"' if sw.get('customLabel') else ''
                print(f"  {name} (CC {21 + i}){label}: {sw.get('func')} {blocks} {'on' if sw.get('isActive') else 'off'} at load")
        return 0
    if len(argv) >= 3 and argv[0] == 'add-exp':
        p = load(argv[1])
        with open(argv[2]) as f:
            spec = json.load(f)
        added = add_expressions(p, spec)
        p['info']['preset_id'] = str(uuid.uuid4())
        save(p, argv[3] if len(argv) > 3 else argv[1])
        for a in added:
            print('  +', *a)
        return 0
    if len(argv) >= 3 and argv[0] == 'add-fs':
        p = load(argv[1])
        with open(argv[2]) as f:
            spec = json.load(f)
        added = add_footswitches(p, spec)
        p['info']['preset_id'] = str(uuid.uuid4())
        save(p, argv[3] if len(argv) > 3 else argv[1])
        for fs, ids in added:
            print(f'  + FS{fs}', ' + '.join(ids))
        return 0
    print(__doc__)
    return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
