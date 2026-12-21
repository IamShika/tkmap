#!/usr/bin/env python3
"""
One-time data migration: add a Ground floor ("G") below the old Floor 1.

Floor numbering after this change ("levels"):  G = 0, then 1, 2, 3 ... (the same number as the label).
  - pins.json      : "floor" is a level, so every old value goes up by 1  (old 0 = Floor 1  ->  1)
  - places.json    : "all"  ->  [0]  (buildings belong to the Ground floor); numbers are kept
  - navgraph.json  : the old floor 1 (outdoor walkways, doors, entrances) becomes G (nav floor 1);
                     old floors 2..6 move up by one; every stairs / elevator that touched old floor 1
                     gets a new node on the new Floor 1 so G -> 1 -> 2 ... stays connected.
  - data/config.json: adds the G floor and "floorScheme": "G0" (this is also what makes the script safe to re-run).

Usage:  python migrate_to_ground_floor.py [data_folder]      (default: ./data)
A backup copy of each file is saved as <name>.before-ground-floor.json the first time.
"""
import json, os, shutil, sys

folder = sys.argv[1] if len(sys.argv) > 1 else 'data'

def load(name):
    with open(os.path.join(folder, name), encoding='utf-8') as f:
        return json.load(f)

pending = []

def save(name, data):
    pending.append((name, data))

def _write(name, data):
    path = os.path.join(folder, name)
    bak = path.replace('.json', '.before-ground-floor.json')
    if os.path.exists(path) and not os.path.exists(bak):
        shutil.copyfile(path, bak)
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')

cfg_path = os.path.join(folder, 'config.json')
cfg = load('config.json') if os.path.exists(cfg_path) else {}
if cfg.get('floorScheme') == 'G0':
    print('Already migrated (config.json has floorScheme "G0"). Nothing to do.')
    sys.exit(0)

# ---- pins
if os.path.exists(os.path.join(folder, 'pins.json')):
    pins = load('pins.json')
    for p in pins:
        p['floor'] = int(p.get('floor') or 0) + 1
    save('pins.json', pins)
    print('pins   :', len(pins), 'moved up one floor')

# ---- places
if os.path.exists(os.path.join(folder, 'places.json')):
    places = load('places.json')
    n_all = 0
    for p in places:
        f = p.get('floor')
        if f == 'all' or (isinstance(f, list) and 'all' in f) or f is None:
            p['floor'] = [0]; n_all += 1
        elif not isinstance(f, list):
            p['floor'] = [int(f)]
    save('places.json', places)
    print('places :', len(places), '(%d set to the Ground floor)' % n_all)

# ---- navgraph
if os.path.exists(os.path.join(folder, 'navgraph.json')):
    g = load('navgraph.json')
    nodes = g.get('nodes', {})
    old = {i: n['floor'] for i, n in nodes.items()}
    for i, n in nodes.items():
        if n['floor'] >= 2:
            n['floor'] += 1                      # old 2..6 -> 3..7  (levels 2..6)
    added = 0
    for t in g.get('transitions', []):
        ids = list(t.get('nodes', []))
        ground = [i for i in ids if old.get(i) == 1]
        if not ground:
            continue
        up = [i for i in ids if old.get(i) == 2]
        src = nodes[ground[0]]
        nid = ground[0] + '_L1'
        k = 2
        while nid in nodes:
            nid = '%s_L1_%d' % (ground[0], k); k += 1
        nn = {'floor': 2, 'lat': src['lat'], 'lng': src['lng'], 'type': src.get('type', 'stairs')}
        if up:
            nn['lat'], nn['lng'] = nodes[up[0]]['lat'], nodes[up[0]]['lng']
        if 'name' in src: nn['name'] = src['name']
        nodes[nid] = nn
        t['nodes'] = ids[:ids.index(ground[0]) + 1] + [nid] + ids[ids.index(ground[0]) + 1:]
        added += 1
    save('navgraph.json', g)
    print('navgraph:', len(nodes), 'nodes,', added, 'new Floor-1 stairs/elevator nodes added')

# ---- config
floors = cfg.get('floors', [])
if not any(f.get('id') == 'G' for f in floors):
    floors.insert(0, {'id': 'G', 'name': 'Ground floor', 'overlay': None, 'elevation': 0})
    for f in floors[1:]:
        f['elevation'] = f.get('elevation', 0) + 4
cfg['floors'] = floors
cfg['floorScheme'] = 'G0'
save('config.json', cfg)
print('config : Ground floor added')
for name, data in pending:
    _write(name, data)
print('Done.')
