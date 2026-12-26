# Generates assets/nature/openings.json: map positions [x, y] of ground-level doors and full-height glazing in
# the building models, so js/world/trees.js keeps its hedges clear of them. Rerun after changing any model.
# Run: /Applications/Blender.app/Contents/Resources/5.3/python/bin/python3.13 assets/nature/build_openings.py
import json, os, struct
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.join(HERE, '..', 'models')
SPACING = 1.0  # meters between recorded points


def node_matrix(n):
    if 'matrix' in n: return np.array(n['matrix']).reshape(4, 4).T
    x, y, z, w = n.get('rotation', (0, 0, 0, 1))
    m = np.eye(4)
    m[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                          [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                          [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * np.array(n.get('scale', (1, 1, 1)))
    m[:3, 3] = n.get('translation', (0, 0, 0))
    return m


def glass(path):
    """Yields (vertices in scene axes, is loose) for every glass mesh. Loose = not a linked window, see models.js."""
    with open(path, 'rb') as f: d = f.read()
    n = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + n]); data = d[28 + n:]
    def walk(i, parent):
        node = j['nodes'][i]; m = parent @ node_matrix(node)
        if 'mesh' in node:
            for p in j['meshes'][node['mesh']]['primitives']:
                if j['materials'][p['material']]['name'] not in ('pane', 'glass'): continue
                a = j['accessors'][p['attributes']['POSITION']]; v = j['bufferViews'][a['bufferView']]
                kind = {5126: '<f4', 5123: '<u2', 5122: '<i2'}[a['componentType']]; size = np.dtype(kind).itemsize
                stride = v.get('byteStride', 3 * size); start = v.get('byteOffset', 0) + a.get('byteOffset', 0)
                pts = np.array([np.frombuffer(data, kind, 3, start + k * stride) for k in range(a['count'])], dtype=float)
                if a.get('normalized'): pts /= np.iinfo(kind).max
                yield (m @ np.c_[pts, np.ones(len(pts))].T).T[:, :3], 'up' not in node.get('extras', {})
        for c in node.get('children', ()): yield from walk(c, m)
    for i in j['scenes'][j.get('scene', 0)]['nodes']: yield from walk(i, np.eye(4))


out = []
for manifest in ('georgian', 'modern'):
    with open(os.path.join(MODELS, manifest + '.json'), encoding='utf-8') as f: entries = json.load(f)
    for e in entries.values():
        # Georgian doors carry glass at eye level and nothing else there is loose; modern walls are one merged mesh,
        # where only glass that starts near the ground is a door or a glazed wall.
        limit = 2.3 if manifest == 'georgian' else 0.75
        spots = []
        for v, loose in glass(os.path.join(MODELS, e['file'])):
            if manifest == 'georgian' and not loose: continue
            for x, y, z in v[v[:, 1] < limit]:
                if all(np.hypot(x - a, -z - b) > SPACING for a, b in spots): spots.append((x, -z))
        print(f"{e['file']}: {len(spots)}")
        out += [[round(float(x), 1), round(float(y), 1)] for x, y in spots]
with open(os.path.join(HERE, 'openings.json'), 'w', encoding='utf-8') as f: json.dump(out, f, separators=(',', ':'))
print(len(out), 'openings')
