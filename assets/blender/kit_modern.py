"""Kit for the modern, flat-roofed campus buildings. Builds on kit.py (geometry, baking).

A building is a list of volumes. Each volume is a footprint polygon with a height, a facade per
wall and a roof. Volumes may touch or overlap: walls are cut where a neighbour hides them, so
only visible wall is drawn.

Facades are functions f(K, w) that fill one visible stretch of wall `w` (see Wall). Every part
draws a detailed version when K.near, else a flat one for the far model.

Extra material next to those in kit.py:
  glass  curtain-wall glass, lit at night like `pane` but blue-grey by day
"""
import json
import math
import os
import random
import struct

import bpy
from mathutils import Matrix, Vector
from mathutils.geometry import tessellate_polygon

import campus_data
import kit
from kit import GRANITE, IRON, PAL, TRIM, at, shade

ALU, STONE, SLATE = PAL['aluminum'], PAL['coping'], PAL['slate']
BRICK = PAL['brick']
DARK = tuple(0.45 * a + 0.1 * b for a, b in zip(PAL['brickDark'], PAL['granite']))  # brown brick of halls 10-14
WOOD = shade(PAL['fallOrange'], 0.5)  # no wood token in DESIGN.md 8 yet
RECESS = 0.16     # glass sits this far behind the brick
FAR_STEP = 0.11   # far models layer flat quads this far apart (depth precision at a distance)


def inside(p, poly):
    hit = False
    for a, b in zip(poly, poly[1:] + poly[:1]):
        if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]:
            hit = not hit
    return hit


class Volume:
    """pts: CCW outline in map metres. face: facade for all walls, faces: {edge index: facade}."""

    def __init__(self, pts, h, face=None, faces=None, roof=None, z0=0.0, color=BRICK, base=True, doors=None, ghost=False, lining=True):
        self.pts = [tuple(p) for p in pts]
        if campus_data.area(self.pts) < 0:
            raise ValueError(f'volume outline is clockwise: {self.pts[:3]}')
        self.h, self.z0, self.face, self.faces, self.roof = h, z0, face, faces or {}, roof
        self.color, self.base, self.doors = color, base, doors or {}
        self.ghost = ghost  # drawn, but does not hide other walls
        self.lining = lining  # False where recesses are deeper than the lining behind the glass


class Wall:
    """One visible stretch of wall. M: facade frame (see kit.py), x0..x1 along it, z0..z1 up."""

    def __init__(self, M, x0, x1, z0, z1, L, vol, edge):
        self.M, self.x0, self.x1, self.z0, self.z1, self.L, self.vol, self.edge = M, x0, x1, z0, z1, L, vol, edge
        self.color = vol.color
        self.doors = [d for d in vol.doors.get(edge, []) if x0 <= d['x'] <= x1 and z0 < 0.5]


class Building:
    """Collects the geometry of one model (near or far) and exports it."""

    def __init__(self, slug, origin, near=True):
        self.slug, self.near, self.o = slug, near, origin
        self.b = kit.Builder(slug)
        self.rnd = random.Random(slug)
        self.volumes, self.lights, self.frames = [], [], []
        self.solids = []  # (outline in map metres, height): parts outside the map footprint that stop the player
        self.ceilings = []  # (outline in map metres, underside, top): storeys one can walk under, for the camera
        self.outline = None  # outline in map metres that stops the player, where it differs from the footprint

    def local(self, pts):
        return [(x - self.o[0], y - self.o[1]) for x, y in pts]

    # ---- volumes ---------------------------------------------------------

    def add(self, *a, **k):
        v = Volume(*a, **k)
        v.pts = self.local(v.pts)
        self.volumes.append(v)
        return v

    def walls(self, v):
        """Visible stretches of a volume's walls, in outline order."""
        out = []
        n = len(v.pts)
        others = [o for o in self.volumes if o is not v and not o.ghost and o.z0 < 3.4]
        for i in range(n):
            p, q = v.pts[i], v.pts[(i + 1) % n]
            L = math.dist(p, q)
            M = kit.frame(p, q)
            dx, dy = (q[0] - p[0]) / L, (q[1] - p[1]) / L
            cuts = {0.0, L}
            for o in others:
                for a, b in zip(o.pts, o.pts[1:] + o.pts[:1]):
                    # crossings with the neighbour's outline, tested just outside this wall
                    pa, pb = (((c[0] - p[0]) * dx + (c[1] - p[1]) * dy, (c[0] - p[0]) * dy - (c[1] - p[1]) * dx - 0.2) for c in (a, b))
                    if (pa[1] > 0) != (pb[1] > 0):
                        t = pa[0] + (pb[0] - pa[0]) * pa[1] / (pa[1] - pb[1])
                        if 0.25 < t < L - 0.25:
                            cuts.add(t)
            cuts = sorted(cuts)
            runs = []
            for a, b in zip(cuts, cuts[1:]):
                m = (a + b) / 2
                c = (p[0] + dx * m + dy * 0.2, p[1] + dy * m - dx * 0.2)
                base = max([v.z0] + [o.h for o in others if inside(c, o.pts)])
                if runs and abs(runs[-1][2] - base) < 0.05:
                    runs[-1][1] = b
                else:
                    runs.append([a, b, base])
            out += [Wall(M, a, b, z, v.h, L, v, i) for a, b, z in runs if z < v.h - 0.1]
        return out

    def finish(self):
        """Draw every volume: walls, coping chains and roofs."""
        for i, v in enumerate(self.volumes):
            ws = self.walls(v)
            for w in ws:
                f = v.faces.get(w.edge, v.face) or plain()
                f(self, w)
                if self.near and v.lining:  # solid lining behind the glass, so sunlight does not cross the building
                    a, c, y = w.x0 + 0.06, w.x1 - 0.06, 0.3
                    q = [(a, y, w.z0), (c, y, w.z0), (c, y, w.z1 - 0.4), (a, y, w.z1 - 0.4)]
                    self.b.add(q, [[0, 1, 2], [0, 2, 3]], IRON, 'paint', w.M)
                for d in w.doors:
                    door(self, w.M @ at(d['x']), **{k: e for k, e in d.items() if k != 'x'})
                if w.z0 < 0.5:
                    if v.base and self.near:
                        g = 0.42
                        for a, b in gaps(w.x0, w.x1, [(d['x'] - d.get('w', 1.8) / 2 - 0.2, d['x'] + d.get('w', 1.8) / 2 + 0.2) for d in w.doors]):
                            self.b.box(w.M, a - 0.05, b + 0.05, -0.05, 0, 0, g, GRANITE, 'zY')
                    k = max(1, round((w.x1 - w.x0) / 9))
                    self.lights += [(tuple(w.M @ Vector((w.x0 + (w.x1 - w.x0) * (j + 0.5) / k, -4.5, 2.4))), 0.3, 4.5) for j in range(k)]
            if v.roof:
                v.roof(self, v, chains(ws), 0.012 * (i % 5))

    # ---- parts that become instances --------------------------------------

    def pane(self, M, x0, x1, z0, z1, y, kind='pane', lit=None):
        extra = {} if lit is None else {'lit': round(lit, 3)}
        self.b.place('unit_' + kind, M @ at(x0, y, z0) @ Matrix.Diagonal((x1 - x0, 1, z1 - z0, 1)), **extra)

    def frame(self, M, w, h, cols, rows, color, y, case=None):
        """Window frame with its lower left corner at M; repeated sizes become one linked mesh.
        case: (jamb color, lintel color or None, height of a panel above) adds the masonry opening around it."""
        # origin on the wall face at mid width, where build_objects samples the baked light
        self.frames.append(((round(w, 2), round(h, 2), cols, rows, tuple(color), round(y, 2), case), M @ at(w / 2)))

    def export(self, folder=None, blend=False):
        b, parts = self.b, {}
        count = {}
        for k, _ in self.frames:
            count[k] = count.get(k, 0) + 1
        linked = set(sorted((k for k in count if count[k] >= 14), key=lambda k: -count[k])[:3])  # each costs a draw call
        for k, M in self.frames:
            if k in linked:
                key = 'frame_%dx%d_%dx%d_%d' % (len(splits(k[2])) + 1, len(splits(k[3])) + 1, k[0] * 100, k[1] * 100, sorted(linked).index(k))
                if key not in parts:
                    parts[key] = kit.Builder('kit_' + key)
                    frame_bars(parts[key], at(-k[0] / 2, k[5]), *k[:5])
                    window_case(parts[key], at(-k[0] / 2), *k[:2], k[6])
                b.place(key, M)
            else:
                frame_bars(b, M @ at(-k[0] / 2, k[5]), *k[:5])
                window_case(b, M @ at(-k[0] / 2), *k[:2], k[6])
        for kind in ('pane', 'glass'):
            if any(i[0] == 'unit_' + kind for i in b.instances):
                u = parts['unit_' + kind] = kit.Builder('kit_unit_' + kind)
                u.quad(None, [(0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)], PAL['window'], kind)
        kit.reset()
        root = bpy.data.objects.new(self.slug, None)
        root.location = (*self.o, 0)
        if self.outline:
            root["walls"] = json.dumps([[round(c, 2) for c in p] for p in self.outline])
        if self.ceilings:
            root["ceiling"] = json.dumps([{"pts": [[round(c, 2) for c in p] for p in pts], "z": z, "top": top} for pts, z, top in self.ceilings])
        if self.solids:
            root["solid"] = json.dumps([{"pts": [[round(c, 2) for c in p] for p in pts], "h": h} for pts, h in self.solids])
        bpy.context.scene.collection.objects.link(root)
        baker = Baker([b], self.lights, strength=0.72 if self.near else 0.4)
        whole = kit.refine
        kit.refine = (lambda p, *_: whole(p, 3.6)) if self.near else (lambda p, *_: p)
        try:
            kit.build_objects(b, baker, parts, root)
        finally:
            kit.refine = whole
        folder = folder or campus_data.MODELS
        if blend:
            bpy.ops.wm.save_as_mainfile(filepath=os.path.join(campus_data.HERE, f'{self.slug}.blend'), compress=True)
        path = os.path.join(folder, f'{self.slug}.glb')
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=False,
                                  export_image_format='NONE', export_materials='EXPORT', export_extras=True,
                                  export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                                  export_animations=False, export_skins=False, export_morph=False)
        compact(path)
        objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
        tris = sum(len(p.vertices) - 2 for o in objs for p in o.data.polygons)
        print(f'EXPORTED {self.slug} {os.path.getsize(path) / 1024:.0f} KB {tris} triangles {len({o.data.name for o in objs})} draws {len(objs)} nodes', flush=True)


class Baker(kit.Baker):
    """Big roofs have few vertices, all beside parapets, so real AO would smear across them."""

    def sample(self, p, n):
        return (0.92, 0.0) if n.z > 0.99 and p.z > 2.5 else super().sample(p, n)


def compact(path):
    """Shrinks a GLB: normals as signed bytes (KHR_mesh_quantization), short numbers and no node names."""
    with open(path, 'rb') as fh:
        raw = fh.read()
    n = struct.unpack('<I', raw[12:16])[0]
    doc, data = json.loads(raw[20:20 + n]), raw[28 + n:]
    normals = {p['attributes']['NORMAL'] for m in doc['meshes'] for p in m['primitives']}
    out, views = bytearray(), {}
    for i, a in enumerate(doc['accessors']):
        v = doc['bufferViews'][a['bufferView']]
        part = data[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]
        if i in normals:
            f = struct.unpack(f'<{a["count"] * 3}f', part)
            part = b''.join(struct.pack('<4b', *(round(max(-1, min(1, c)) * 127) for c in f[k:k + 3]), 0) for k in range(0, len(f), 3))
            a['componentType'], a['normalized'] = 5120, True
            v['byteStride'] = 4
        views[a['bufferView']] = part
    for i, v in enumerate(doc['bufferViews']):
        out += bytes(-len(out) % 4)
        v['byteOffset'], v['byteLength'] = len(out), len(views[i])
        out += views[i]
    out += bytes(-len(out) % 4)
    doc['buffers'][0]['byteLength'] = len(out)
    doc['extensionsUsed'] = doc['extensionsRequired'] = ['KHR_mesh_quantization']
    for node in doc['nodes']:
        if 'mesh' in node:
            node.pop('name', None)
        for k in ('translation', 'rotation', 'scale'):
            if k in node:
                node[k] = [round(c, 6 if k == 'rotation' else 3) for c in node[k]]
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    with open(path, 'wb') as fh:
        fh.write(struct.pack('<4sIII4s', b'glTF', 2, 28 + len(text) + len(out), len(text), b'JSON') + text + struct.pack('<I4s', len(out), b'BIN\0') + out)


def gaps(a, b, cuts):
    """a..b minus the given intervals."""
    out = []
    for c, d in sorted(cuts):
        if c > a + 0.05:
            out.append((a, min(b, c)))
        a = max(a, d)
    if b > a + 0.05:
        out.append((a, b))
    return out


def chains(ws):
    """Joins consecutive wall stretches into (points, closed) runs along the top of a volume."""
    runs = []
    for w in ws:
        a, b = (tuple((w.M @ Vector((x, 0, 0)))[:2]) for x in (w.x0, w.x1))
        if runs and math.dist(runs[-1][-1], a) < 0.05:
            runs[-1].append(b)
        else:
            runs.append([a, b])
    if len(runs) > 1 and math.dist(runs[-1][-1], runs[0][0]) < 0.05:
        runs[0] = runs.pop()[:-1] + runs[0]
    if len(runs) == 1 and math.dist(runs[0][0], runs[0][-1]) < 0.05:
        return [(runs[0][:-1], True)]
    return [(r, False) for r in runs]


# ---------------------------------------------------------------------------
# Walls and openings

def brick_wall(K, w, openings=(), color=None, z0=None, z1=None, jambs=True):
    """Brick between w.x0..x1 with holes. openings: (x0, x1, z0, z1, arched) with recessed jambs."""
    b, M = K.b, w.M
    color = color or w.color
    z0, z1 = w.z0 if z0 is None else z0, w.z1 if z1 is None else z1
    if not K.near or not openings:
        b.wall(M, w.x0, w.x1, z0, z1, color, cell=3.6 if K.near else 99)
        return
    xs = sorted({w.x0, w.x1, *(round(v, 3) for o in openings for v in o[:2])})
    zs = sorted({z0, z1, *(round(v, 3) for o in openings for v in o[2:4])})
    s = kit.TEX_SIZE['brick']
    off = (M.translation.x * 0.37 + M.translation.y * 0.61) % 1
    uv = lambda x, z: (x / s + off, z / s)
    verts = [(x, 0, z) for z in zs for x in xs]
    faces, uvs, n = [], [], len(xs)
    for j in range(len(zs) - 1):
        for i in range(n - 1):
            cx, cz = (xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2
            if any(o[0] < cx < o[1] and o[2] < cz < o[3] for o in openings):
                continue
            q = [j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i]
            faces.append(q)
            uvs.append([uv(verts[k][0], verts[k][2]) for k in q])
    b.add(verts, faces, color, 'brick', M, uvs)
    jamb = shade(color, 0.85)
    for x0, x1, a, c, arched in openings if jambs else ():
        d, r = RECESS + 0.02, (x1 - x0) / 2
        top = c - r if arched else c
        b.quad(M, [(x0, 0, a), (x0, 0, top), (x0, d, top), (x0, d, a)][::-1], jamb)
        b.quad(M, [(x1, 0, a), (x1, 0, top), (x1, d, top), (x1, d, a)], jamb)
        b.quad(M, [(x0, 0, a), (x1, 0, a), (x1, d, a), (x0, d, a)], STONE)
        if not arched:
            b.quad(M, [(x0, 0, c), (x1, 0, c), (x1, d, c), (x0, d, c)][::-1], jamb)
            continue
        arc = [(x0 + r - r * math.cos(math.pi * i / 12), top + r * math.sin(math.pi * i / 12)) for i in range(13)]
        for i in range(12):
            p, q = arc[i], arc[i + 1]
            corner = (x0, c) if i < 6 else (x1, c)
            t = [corner, p, q]
            b.add([(x, 0, z) for x, z in t], [[0, 1, 2]], color, 'brick', M, [[uv(*v) for v in t]])
            b.quad(M, [(p[0], 0, p[1]), (p[0], d, p[1]), (q[0], d, q[1]), (q[0], 0, q[1])], jamb)
        b.add([(x0, 0, c), (arc[6][0], 0, arc[6][1]), (x1, 0, c)], [[0, 1, 2]], color, 'brick', M, [[uv(x0, c), uv(*arc[6]), uv(x1, c)]])


def splits(n):
    """Positions of the bars across a window, 0-1: n equal lights, or given one by one."""
    return n if isinstance(n, tuple) else [i / n for i in range(1, n)]


def frame_bars(b, M, w, h, cols, rows, color):
    """Bars in front of y = 0. cols, rows: see splits(). Faces nobody can see (backs, sides against the jamb) are left out."""
    t, d = 0.075, 0.07
    b.box(M, 0, w, -d, 0, 0, t, color, 'YxXz')
    b.box(M, 0, w, -d, 0, h - t, h, color, 'YxXZ')
    b.box(M, 0, t, -d, 0, t, h - t, color, 'YxzZ')
    b.box(M, w - t, w, -d, 0, t, h - t, color, 'YXzZ')
    for i in splits(cols):
        x = w * i
        b.box(M, x - 0.03, x + 0.03, -d + 0.015, 0, t, h - t, color, 'YzZ')
    for j in splits(rows):
        z = h * j
        b.box(M, t, w - t, -d + 0.02, 0, z - 0.03, z + 0.03, color, 'YxX')


def window_case(b, M, w, h, case):
    """Jambs, sill and lintel of a window opening; origin = lower left corner on the wall face."""
    if not case:
        return
    jamb, lintel, over = case
    d, H = RECESS + 0.02, h + over
    b.quad(M, [(0, 0, 0), (0, d, 0), (0, d, H), (0, 0, H)], jamb)
    b.quad(M, [(w, 0, 0), (w, 0, H), (w, d, H), (w, d, 0)], jamb)
    b.quad(M, [(0, 0, H), (0, d, H), (w, d, H), (w, 0, H)], jamb)
    if over:
        b.quad(M, [(0, RECESS, h), (w, RECESS, h), (w, RECESS, H), (0, RECESS, H)], TRIM)
    b.box(M, -0.06, w + 0.06, -0.06, d, -0.1, 0, STONE, 'Y')
    if lintel:
        b.box(M, -0.1, w + 0.1, -0.03, 0, H, H + 0.28, lintel, 'Y')


def glazing(K, M, x0, x1, z0, z1, cols=2, rows=2, color=TRIM, kind='pane', lit=None, y=RECESS, case=None):
    """A framed window filling a hole (near), or two stacked quads (far)."""
    if K.near:
        K.pane(M, x0, x1, z0, z1, y, kind, lit)
        K.frame(M @ at(x0, 0, z0), x1 - x0, z1 - z0, cols, rows, color, y, case)
    else:
        if x1 - x0 > 1.6:
            K.b.quad(M, [(x0 - .1, -FAR_STEP, z0 - .1), (x1 + .1, -FAR_STEP, z0 - .1), (x1 + .1, -FAR_STEP, z1 + .1), (x0 - .1, -FAR_STEP, z1 + .1)], color)
        K.pane(M, x0, x1, z0, z1, -2 * FAR_STEP, kind, lit)


def panel(K, M, x0, x1, z0, z1, color=TRIM, y=RECESS):
    y = y if K.near else -2 * FAR_STEP
    K.b.quad(M, [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], color)


def band(K, w, z, h, color=STONE, proud=0.05):
    """Horizontal course around a wall stretch."""
    if w.z0 > z - 0.05 or z + h > w.z1 + 0.01:
        return
    if K.near:
        K.b.box(w.M, w.x0 - proud, w.x1 + proud, -proud, 0, z, z + h, color, 'Y')
    else:
        K.b.quad(w.M, [(w.x0, -FAR_STEP, z), (w.x1, -FAR_STEP, z), (w.x1, -FAR_STEP, z + h), (w.x0, -FAR_STEP, z + h)], color)


def clear_of_doors(w, x0, x1, z0):
    return all(z0 > d.get('h', 2.6) + 0.5 or x1 < d['x'] - d.get('w', 1.8) / 2 - 0.35 or x0 > d['x'] + d.get('w', 1.8) / 2 + 0.35 for d in w.doors)


def spread(w, width, bay, margin):
    """Evenly spaced centres on the whole wall, so windows line up where a neighbour covers part of it."""
    n = int((w.L - 2 * margin - width) / bay + 1.0001) if w.L >= width + 2 * margin else 0
    if n <= 0:
        return []
    gap = (w.L - 2 * margin - width) / (n - 1) if n > 1 else 0
    gap = min(gap, bay * 1.35)
    mid = w.L / 2
    xs = [mid + (i - (n - 1) / 2) * gap for i in range(n)]
    return [x for x in xs if x - width / 2 > w.x0 + 0.3 and x + width / 2 < w.x1 - 0.3]


# ---------------------------------------------------------------------------
# Facades

def plain(bands=(), color=None):
    def f(K, w):
        brick_wall(K, w, color=color)
        for z, h, c in bands:
            band(K, w, z, h, c)
    return f


def punched(sills, w=1.5, h=1.7, bay=3.2, margin=0.7, cols=2, rows=2, color=TRIM, bands=(), lintel=None, transom=None, pair=0.0):
    """Rows of windows cut in brick. sills: height of each row above ground. transom: panel height above the glass."""
    def f(K, s):
        holes, wins = [], []
        for x in spread(s, w * (2 if pair else 1) + pair, bay, margin):
            for z in sills:
                for e in ((-(w + pair) / 2, (w + pair) / 2) if pair else (0,)):
                    a, c = x + e - w / 2, x + e + w / 2
                    if z > s.z0 + 0.1 and z + h < s.z1 - 0.25 and clear_of_doors(s, a, c, z):
                        holes.append((a, c, z, z + h, False))
                        wins.append((a, c, z))
        brick_wall(K, s, holes, jambs=False)
        for a, c, z in wins:
            top = z + h - (transom or 0)
            glazing(K, s.M, a, c, z, top, cols, rows, color, case=(tuple(shade(s.color, 0.85)), lintel and tuple(lintel), round(transom or 0, 2)))
        for z, bh, c in bands:
            band(K, s, z, bh, c)
    return f


def curtain(rows, mod=1.6, color=TRIM, spandrel=None, kind='glass', lit=0.85, sill=0.4, bar=0.065):
    """Glass wall. rows: heights of the horizontal bars. spandrel: {row index: panel color}. lit: share lit at night."""
    spandrel = spandrel or {}

    def f(K, s):
        if s.z0 > 3.4 and s.z1 - s.z0 < 1.5:  # a sliver above a lower roof
            panel(K, s.M, s.x0, s.x1, s.z0, s.z1, color, 0.0)
            return
        L = s.x1 - s.x0
        n = max(1, round(L / (mod if K.near else mod * 2)))
        zs = [z for z in [sill, *rows] if s.z0 + 0.3 < z < s.z1 - 0.15]
        zs = [max(s.z0, 0)] + zs + [s.z1]
        b, M = K.b, s.M
        if not K.near:  # frame-colored sheet with glass laid on it
            b.quad(M, [(s.x0, 0, s.z0), (s.x1, 0, s.z0), (s.x1, 0, s.z1), (s.x0, 0, s.z1)], color)
        for j, (z0, z1) in enumerate(zip(zs, zs[1:])):
            opaque = GRANITE if z1 <= sill + 0.01 and s.z0 < 0.3 else spandrel.get(j)
            if opaque:
                panel(K, M, s.x0, s.x1, z0, z1, opaque, 0.0)
                continue
            for i in range(n):
                x0, x1 = s.x0 + L * i / n, s.x0 + L * (i + 1) / n
                u = K.rnd.random()
                # lit under 0.6 is on in the evening, above it stays dark
                l = 0.05 + 0.5 * u / lit if u < lit else 0.95
                g = 0.0 if K.near else 0.11
                K.pane(M, x0 + g, x1 - g, z0 + g, z1 - g, 0.0 if K.near else -FAR_STEP, kind, l)
        if K.near:
            for i in range(n + 1):
                x = s.x0 + L * i / n
                b.box(M, x - bar, x + bar, -0.12, 0, s.z0, s.z1, color, 'YzZ')
            for z in zs[1:-1]:
                b.box(M, s.x0, s.x1, -0.09, 0, z - bar, z + bar, color, 'YxX')
            b.box(M, s.x0, s.x1, -0.1, 0, s.z1 - 0.16, s.z1, color, 'YxX')
    return f


def ribbed(color, base=0.0, base_color=BRICK, pitch=1.2, stripe=None):
    """Vertical metal siding over an optional brick base. stripe: (z, h, color)."""
    def f(K, s):
        top = max(base, s.z0)
        if base > s.z0:
            brick_wall(K, s, z1=base, color=base_color)
        z = top
        b = K.b
        n = max(1, math.ceil((s.x1 - s.x0) / 4)) if K.near else 1
        for i in range(n):
            a, c = s.x0 + (s.x1 - s.x0) * i / n, s.x0 + (s.x1 - s.x0) * (i + 1) / n
            b.quad(s.M, [(a, 0, z), (c, 0, z), (c, 0, s.z1), (a, 0, s.z1)], color)
        if K.near:
            for i in range(1, int((s.x1 - s.x0) / pitch)):
                x = s.x0 + i * (s.x1 - s.x0) / int((s.x1 - s.x0) / pitch)
                b.box(s.M, x - 0.05, x + 0.05, -0.05, 0, z, s.z1, color, 'YzZ')
        if stripe:
            band(K, s, *stripe)
    return f


def door(K, M, w=1.8, h=2.6, color=TRIM, canopy=None, cd=1.5, leaf=None, text=None, th=0.3, tc=None, cw=None):
    """Glazed double door in a frame, proud of the wall. canopy: color of a slab above it, reaching cw to each side."""
    b, hw = K.b, w / 2
    if not K.near:
        b.quad(M, [(-hw, -3 * FAR_STEP, 0), (hw, -3 * FAR_STEP, 0), (hw, -3 * FAR_STEP, h), (-hw, -3 * FAR_STEP, h)], PAL['window'], 'pane')
    else:
        y = -0.2
        b.box(M, -hw - 0.14, -hw, y, 0.02, 0, h, color, 'zZY')
        b.box(M, hw, hw + 0.14, y, 0.02, 0, h, color, 'zZY')
        b.box(M, -hw - 0.14, hw + 0.14, y, 0.02, h, h + 0.16, color, 'Y')
        b.quad(M, [(-hw, y + 0.07, 0.02), (hw, y + 0.07, 0.02), (hw, y + 0.07, h), (-hw, y + 0.07, h)], PAL['window'], 'pane')
        leaf = leaf or color
        for x in (-hw + 0.05, 0, hw - 0.05):
            b.box(M, x - 0.06, x + 0.06, y + 0.02, y + 0.07, 0, h, leaf, 'YzZ')
        for z, t in ((0.12, 0.12), (2.15, 0.06)):
            b.box(M, -hw, hw, y + 0.03, y + 0.07, z - t, z + t, leaf, 'YxX')
        for x in (-0.14, 0.14):
            b.box(M, x - 0.02, x + 0.02, y - 0.05, y, 0.9, 1.35, IRON, 'Y')
        b.box(M, -hw - 0.1, hw + 0.1, y - 0.8, 0, 0, 0.03, GRANITE, 'zY')
        K.lights.append((tuple(M @ Vector((0, -1.8, 2.6))), 0.55, 2.2))
    if canopy:
        cw = cw or hw + 0.7
        b.box(M, -cw, cw, -cd, 0, h + 0.2, h + 0.55, canopy, 'Y')
        if text and K.near:
            sign(K, M @ at(0, -cd - 0.01, h + 0.2 + (0.35 - th) / 2), text, th, tc or TRIM)


# ---------------------------------------------------------------------------
# Signs: kit.py's lettering with the rest of the alphabet and fewer arc segments

_L = lambda a, c: ('line', a, c)
GLYPHS = {**kit.GLYPHS,
          'H': (0.76, [_L((0.085, 0), (0.085, 1)), _L((0.675, 0), (0.675, 1)), _L((0.1, 0.5), (0.66, 0.5))]),
          'I': (0.17, [_L((0.085, 0), (0.085, 1))]),
          'W': (1.2, [_L((0.08, 1), (0.35, 0)), _L((0.35, 0), (0.6, 0.9)), _L((0.6, 0.9), (0.85, 0)), _L((0.85, 0), (1.12, 1))]),
          'M': (0.92, [_L((0.085, 0), (0.085, 1)), _L((0.835, 0), (0.835, 1)), _L((0.12, 0.95), (0.46, 0.2)), _L((0.46, 0.2), (0.8, 0.95))]),
          'F': (0.52, [_L((0.085, 0), (0.085, 1)), _L((0, 0.915), (0.52, 0.915)), _L((0, 0.5), (0.45, 0.5))]),
          'U': (0.74, [_L((0.085, 0.3), (0.085, 1)), _L((0.655, 0.3), (0.655, 1)), ('arc', 0.37, 0.34, 0.37, 0.35, 180, 360)]),
          'D': (0.76, [_L((0.085, 0), (0.085, 1)), _L((0, 0.915), (0.35, 0.915)), _L((0, 0.085), (0.35, 0.085)), ('arc', 0.32, 0.5, 0.44, 0.5, -90, 90)]),
          'R': (0.64, [_L((0.085, 0), (0.085, 1)), _L((0, 0.915), (0.33, 0.915)), _L((0, 0.46), (0.33, 0.46)), ('arc', 0.32, 0.69, 0.28, 0.31, -90, 90), _L((0.3, 0.42), (0.56, 0))]),
          'Y': (0.8, [_L((0.4, 0), (0.4, 0.48)), _L((0.07, 1), (0.4, 0.45)), _L((0.73, 1), (0.4, 0.45))]),
          'K': (0.7, [_L((0.085, 0), (0.085, 1)), _L((0.1, 0.4), (0.6, 1)), _L((0.28, 0.6), (0.62, 0))]),
          'T': (0.7, [_L((0.35, 0), (0.35, 1)), _L((0, 0.915), (0.7, 0.915))]),
          'P': (0.6, [_L((0.085, 0), (0.085, 1)), _L((0, 0.915), (0.33, 0.915)), _L((0, 0.44), (0.33, 0.44)), ('arc', 0.31, 0.68, 0.28, 0.32, -90, 90)]),
          'V': (0.8, [_L((0.07, 1), (0.4, 0)), _L((0.73, 1), (0.4, 0))]),
          "'": (0.17, [_L((0.085, 0.72), (0.085, 1))]),
          '&': (0.8, [_L((0.2, 0.8), (0.72, 0)), ('arc', 0.33, 0.77, 0.21, 0.23, -20, 220), ('arc', 0.32, 0.27, 0.31, 0.27, 60, 330), _L((0.55, 0.12), (0.76, 0.45))]),
          '.': (0.17, [_L((0.085, 0), (0.085, 0.17))])}


def sign(K, M, text, h, color, gap=0.18):
    """Flat raised capitals centred on x = 0, baseline at z = 0. Near models only."""
    if not K.near:
        return
    x, out, t, y = 0.0, [], 0.17, -0.05
    for ch in text:
        if ch == ' ':
            x += 0.45
            continue
        out.append((x, GLYPHS[ch][1]))
        x += GLYPHS[ch][0] + gap
    G0 = M @ at(-(x - gap) * h / 2)
    for x0, strokes in out:
        G = G0 @ Matrix.Diagonal((h, 1, h, 1)) @ at(x0)
        for s in strokes:
            if s[0] == 'line':
                pts = [s[1], s[2]]
            else:
                _, cx, cz, rx, rz, a0, a1 = s
                n = max(3, round(abs(a1 - a0) / 45))
                pts = [(cx + (rx - t / 2) * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cz + (rz - t / 2) * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
            for (ax, az), (bx, bz) in zip(pts, pts[1:]):
                L = math.hypot(bx - ax, bz - az)
                px, pz = -(bz - az) / L * t / 2, (bx - ax) / L * t / 2
                K.b.add([(ax - px, y, az - pz), (bx - px, y, bz - pz), (bx + px, y, bz + pz), (ax + px, y, az + pz)], [[0, 1, 2, 3]], color, 'decal', G)


# Serif wall letters (residence halls). Every part is a convex polygon of (x, z), counter-clockwise
# as the viewer sees it, for a cap height of 1.
def _tr(z0, a, b, z1, c, d):
    """Trapezoid from a..b at height z0 up to c..d at z1: bars, slanted strokes, beaks."""
    return [(a, z0), (b, z0), (d, z1), (c, z1)]


def _stem(l, r, a=0.1, b=0.1, feet='fh'):
    """Upright l..r with bracketed serifs reaching a to the left and b to the right (f foot, h head)."""
    za, zb = .04 if a else .08, .04 if b else .08  # no serif on that side: the corner merges into the stem
    foot = list(dict.fromkeys([(l - a, 0), (r + b, 0), (r + b, zb), (r, .08), (l, .08), (l - a, za)]))
    return [_tr(.08 * ('f' in feet), l, r, 1 - .08 * ('h' in feet), l, r)] + [foot] * ('f' in feet) + [[(x, 1 - z) for x, z in foot[::-1]]] * ('h' in feet)


def _bowl(n, a0, a1, co, ro, ci, ri):
    """Curved stroke between two ellipses (centre, radii): offset ones swell it from thin to thick. n = segments per full turn."""
    n = max(3, round(n * (a1 - a0) / 360))
    a = [math.radians(a0 + (a1 - a0) * i / n) for i in range(n + 1)]
    o, q = ([(c[0] + r[0] * math.cos(t), c[1] + r[1] * math.sin(t)) for t in a] for c, r in ((co, ro), (ci, ri)))
    return [[q[i], o[i], o[i + 1], q[i + 1]] for i in range(n)]


def _turn(polys, w):
    """Half turn inside a letter of width w."""
    return [[(w - x, 1 - z) for x, z in p] for p in polys]


def _mirror(polys, w):
    return polys + [[(w - x, z) for x, z in p[::-1]] for p in polys]


def _serif(n):
    c = _bowl(n, 40, 320, (.40, .5), (.39, .51), (.44, .5), (.285, .46)) + [[(.68, .66), (.705, .66), (.705, .97), (.685, .97), (.60, .89)]]
    v = [_tr(0, .395, .45, .955, .09, .28), [(.45, 0), (.705, .955), (.635, .955), (.418, .18)], _tr(.955, 0, .37, 1, 0, .37), _tr(.955, .53, .80, 1, .53, .80)]
    x = [[(.08, .045), (.145, .045), (.358, .391), (.328, .448)], _tr(0, 0, .24, .045, 0, .24)]  # thin arm, stopping at the thick one
    s = {
        ' ': (.4, []),
        'Σ': (.73, [_tr(.95, .03, .665, 1, .03, .665), _tr(.78, .635, .67, .95, .53, .665), [(.32, .46), (.43, .53), (.22, .95), (.04, .95)],
                    [(.03, .10), (.11, .10), (.43, .53), (.32, .46)], _tr(0, .03, .69, .10, .03, .705), _tr(.10, .57, .705, .28, .70, .73)]),
        'Φ': (.80, _stem(.325, .475) + _mirror(_bowl(n, -79, 79, (.4, .5), (.40, .30), (.4, .5), (.255, .25)), .80)),
        'Δ': (.80, [_tr(0, 0, .80, .07, .026, .774), _tr(.07, .57, .774, 1, .37, .43), [(.026, .07), (.10, .07), (.397, .873), (.37, 1)]]),
        'Γ': (.57, _stem(.1, .25, feet='f') + [_tr(.95, 0, .1, 1, 0, .1), _tr(.95, .25, .56, 1, .25, .56), _tr(.76, .54, .57, .95, .42, .56)]),
        'Ω': (.80, _bowl(n, -60, 240, (.4, .56), (.39, .45), (.4, .56), (.245, .40))
              + _mirror([[(.255, .09), (.32, .09), (.2775, .214), (.205, .17)], _tr(0, .035, .32, .09, .02, .32), _tr(.09, .02, .14, .25, 0, .03)], .80)),
        'E': (.64, _stem(.1, .25, b=0) + [_tr(.95, .25, .57, 1, .25, .57), _tr(.77, .555, .585, .95, .43, .57), _tr(.49, .25, .40, .54, .25, .40),
                   [(.40, .49), (.445, .39), (.475, .39), (.475, .64), (.445, .64), (.40, .54)], _tr(0, .25, .60, .05, .25, .61), _tr(.05, .46, .61, .26, .61, .64)]),
        'T': (.68, _stem(.265, .415, feet='f') + _mirror([_tr(.95, .005, .265, 1, .005, .265), _tr(.76, 0, .03, .95, .005, .14)], .68)),
        'K': (.88, _stem(.1, .25) + [[(.25, .36), (.67, .955), (.585, .955), (.25, .475)], [(.34, .4875), (.615, .045), (.80, .045), (.44, .629)],
                   _tr(.955, .48, .79, 1, .48, .79), _tr(0, .52, .88, .045, .52, .88)]),
        'X': (.78, [_tr(.045, .54, .72, .955, .06, .24)] + x + _turn(x, .78) + [_tr(0, .46, .78, .045, .46, .78), _tr(.955, 0, .32, 1, 0, .32)]),
        'O': (.78, _bowl(n, 0, 360, (.39, .5), (.39, .51), (.39, .5), (.245, .465))),
        'N': (.83, [[(.12, .08), (.175, .08), (.175, .836), (.12, .93)], _stem(.12, .175, .11, .11, 'f')[1]] + _stem(.665, .72, .11, .11, 'h')
              + [[(.12, .93), (.665, 0), (.665, .20), (.25, 1), (.12, 1)], _tr(.955, 0, .12, 1, 0, .12)]),
        'G': (.80, c + [[(.565, .083), (.70, .174), (.70, .42), (.565, .42)], _tr(.42, .45, .80, .465, .45, .80)]),
        'I': (.35, _stem(.1, .25)),
        'V': (.80, v),
        'A': (.80, _turn(v, .80) + [_tr(.30, .236, .475, .35, .25, .466)]),
        'B': (.65, _stem(.1, .25, b=0) + [_tr(z0, .25, .33, z1, .25, .33) for z0, z1 in ((0, .045), (.489, .549), (.955, 1))]
              + _bowl(n * .7, -90, 90, (.33, .76), (.26, .24), (.33, .752), (.125, .203)) + _bowl(n * .7, -90, 90, (.33, .26), (.32, .26), (.33, .267), (.17, .222))),
        'C': (.72, c),
        'D': (.81, _stem(.1, .25, b=0) + [_tr(0, .25, .33, .05, .25, .33), _tr(.95, .25, .33, 1, .25, .33)]
              + _bowl(n, -90, 90, (.33, .5), (.48, .5), (.33, .5), (.325, .45))),
    }
    s |= {
        'F': (.57, _stem(.1, .25, feet='f') + [_tr(.95, 0, .1, 1, 0, .1), _tr(.95, .25, .55, 1, .25, .55), _tr(.77, .535, .565, .95, .41, .55),
                   _tr(.49, .25, .40, .54, .25, .40), [(.40, .49), (.445, .39), (.475, .39), (.475, .64), (.445, .64), (.40, .54)]]),
        'H': (.84, _stem(.1, .25) + _stem(.59, .74) + [_tr(.47, .25, .59, .53, .25, .59)]),
        'J': (.45, [_tr(.2, .2, .35, .955, .2, .35), _tr(.955, .1, .45, 1, .1, .45), _tr(.2, 0, .1, .28, .02, .08)]
              + _bowl(n, 180, 360, (.175, .2), (.175, .2), (.11, .2), (.09, .155))),
        'U': (.82, [_tr(.3, .1, .25, .955, .1, .25), _tr(.955, 0, .35, 1, 0, .35), _tr(.3, .66, .715, .955, .66, .715), _tr(.955, .55, .82, 1, .55, .82)]
              + _bowl(n, 180, 360, (.4075, .3), (.3075, .31), (.455, .3), (.205, .245))),
        'R': (.80, _stem(.1, .25) + [_tr(z0, .25, .33, z1, .25, .33) for z0, z1 in ((.46, .51), (.955, 1))]
              + _bowl(n, -90, 90, (.33, .73), (.27, .27), (.33, .7325), (.13, .2225)) + [_tr(.045, .585, .745, .46, .30, .46), _tr(0, .55, .80, .045, .55, .80)]),
        'S': (.58, _bowl(n, 45, 215, (.28, .755), (.25, .245), (.30, .76), (.155, .195)) + _bowl(n, -140, 35, (.29, .255), (.27, .255), (.27, .25), (.155, .205))
              + [[(.075, .614), (.145, .51), (.397, .368), (.511, .401), (.445, .515), (.173, .648)],  # the thick spine
                 _tr(.69, .48, .505, .97, .43, .50), _tr(.03, .02, .10, .32, .01, .04)]),
    }
    for greek, latin in zip('ΕΤΚΧΑΒΟΝΙ', 'ETKXABONI'):  # lookalikes: Greek code point, Latin shape
        s[greek] = s[latin]
    return s


SERIF, SERIF_FAR = _serif(20), _serif(14)  # char -> (width, polygons), fine and coarse curves


def serif(K, M, text, h, color, stacked=False, gap=0.16, depth=0.06):
    """Raised serif capitals centred on x = 0, baseline at z = 0. stacked: one letter per row, the last on the baseline."""
    font, y = (SERIF, -depth) if K.near else (SERIF_FAR, -2 * FAR_STEP)
    adv = [font[ch][0] + gap * (ch != ' ') for ch in text]
    x = -(sum(adv) - gap) / 2
    for i, ch in enumerate(text):
        w, polys = font[ch]
        G = M @ (at(-w * h / 2, 0, (len(text) - 1 - i) * (1 + gap) * h) if stacked else at(x * h)) @ Matrix.Diagonal((h, 1, h, 1))
        x += adv[i]
        for p in polys:
            n = len(p)
            faces = [list(range(n))]
            for k in range(n if K.near else 0):
                (ax, az), (bx, bz) = p[k], p[(k + 1) % n]
                L = math.hypot(bx - ax, bz - az)
                # skip sides buried in a neighbouring part: probe just outside the edge at five points
                probes = [(ax + (bx - ax) * t + (bz - az) / L * .0005, az + (bz - az) * t - (bx - ax) / L * .0005) for t in (.03, .25, .5, .75, .97)]
                if not all(any(inside(q, o) for o in polys if o is not p) for q in probes):
                    faces.append([k, n + k, n + (k + 1) % n, (k + 1) % n])
            K.b.add([(px, yy, pz) for yy in ((y, 0) if K.near else (y,)) for px, pz in p], faces, color, 'decal', G)


# ---------------------------------------------------------------------------
# Roofs: functions r(K, volume, chains, dz)

def lid(K, pts, z, color, up=True, mat='paint'):
    """Horizontal polygon."""
    top = [Vector((*p, z)) for p in pts]
    for t in tessellate_polygon([top]):
        c = [tuple(top[k]) for k in t]
        faces_up = (Vector(c[1]) - Vector(c[0])).cross(Vector(c[2]) - Vector(c[0])).z > 0
        K.b.quad(None, c if faces_up == up else c[::-1], color, mat)


def flat(coping=STONE, height=0.3, membrane=PAL['roofFlat'], parapet=0.45, proud=0.06, units=0):
    """Membrane behind a low parapet with a coping band. units: rooftop machines to scatter."""
    def r(K, v, runs, dz):
        z = v.h
        lid(K, v.pts, z - parapet - 0.02 + dz, membrane)
        for pts, closed in runs:
            p = [(0.0, z - height), (proud, z - height), (proud, z), (-0.32, z), (-0.32, z - parapet - 0.05)]
            K.b.sweep(pts, p if K.near else [(proud, z - height), (proud, z), (-0.32, z), (-0.32, z - parapet - 0.05)], coping, closed)
        xs, ys = zip(*v.pts)
        got = 0
        for _ in range(units * 40):
            if got >= units:
                break
            x, y = K.rnd.uniform(min(xs), max(xs)), K.rnd.uniform(min(ys), max(ys))
            a, b = K.rnd.uniform(1.0, 1.8), K.rnd.uniform(0.8, 1.3)
            e = max(a, b) + 2.0
            if all(inside((x + i * e, y + j * e), v.pts) for i in (-1, 0, 1) for j in (-1, 0, 1)) and \
                    not any(o is not v and o.h > v.h and inside((x + i * e, y + j * e), o.pts) for o in K.volumes for i in (-1, 0, 1) for j in (-1, 0, 1)):
                got += 1
                d = max(range(len(v.pts)), key=lambda i: math.dist(v.pts[i], v.pts[i - 1]))
                p, q = v.pts[d - 1], v.pts[d]
                R = at(x, y, z - parapet) @ Matrix.Rotation(math.atan2(q[1] - p[1], q[0] - p[0]), 4, 'Z')
                unit(K, R, a, b, K.rnd.uniform(0.9, 1.5))
    return r


def unit(K, R, a, b, h):
    """Rooftop machine: a box with a darker louvre band."""
    K.b.box(R, -a, a, -b, b, 0, h, PAL['hvac'], 'z')
    if K.near:
        K.b.box(R, -a - 0.03, a + 0.03, -b - 0.03, b + 0.03, h * 0.35, h * 0.7, shade(PAL['hvac'], 0.55), 'zZ')


def slab(over=1.2, thick=0.45, color=TRIM, soffit=None, top=PAL['roofFlat'], lift=0.0):
    """Flat roof plate with deep eaves."""
    def r(K, v, runs, dz):
        z0, z1 = v.h + lift + dz, v.h + lift + thick + dz
        o = kit.offset(v.pts, over)
        lid(K, o, z1, top)
        lid(K, o, z0, soffit or color, up=False)
        K.b.sweep(o, [(0, z0), (0, z1)], color)
        if K.near:
            K.b.sweep(o, [(0.0, z1 - 0.16), (0.07, z1 - 0.16), (0.07, z1 + 0.02), (0.0, z1 + 0.02)], color)
    return r


def _quad4(K, v, corners):
    return [Vector((*p, 0)) for p in (K.local(corners) if corners else v.pts)]


def gable(rise, over=0.4, color=PAL['slate'], corners=None, wall=None, fascia=TRIM, end_wall=True, cap=True):
    """Gable roof over the quad a, b, c, d (ridge parallel to a-b)."""
    def r(K, v, runs, dz):
        a, b, c, d = _quad4(K, v, corners)
        z = v.h + 0.02 + dz
        along = (b - a).normalized()
        side = (d - a).normalized()
        half = (d - a).length / 2
        drop = rise / half * over
        up = Vector((0, 0, 1))
        m0, m1 = (a + d) / 2 - along * over, (b + c) / 2 + along * over
        R0, R1 = m0 + up * (z + rise), m1 + up * (z + rise)
        A, B = a - along * over - side * over + up * (z - drop), b + along * over - side * over + up * (z - drop)
        C, D = c + along * over + side * over + up * (z - drop), d - along * over + side * over + up * (z - drop)
        n = max(1, round((b - a).length / 5)) if K.near else 1
        for lo0, lo1, hi0, hi1 in ((A, B, R0, R1), (C, D, R1, R0)):
            for i in range(n):
                f, g = i / n, (i + 1) / n
                K.b.slope([tuple(lo0.lerp(lo1, f)), tuple(lo0.lerp(lo1, g)), tuple(hi0.lerp(hi1, g)), tuple(hi0.lerp(hi1, f))], color)
        t = up * 0.28
        for p, q in ((A, B), (C, D), (B, R1), (R1, C), (D, R0), (R0, A)):  # eaves and rakes
            K.b.quad(None, [tuple(p - t), tuple(q - t), tuple(q), tuple(p)], fascia)
        if K.near:  # soffits under the overhang
            for p, q in ((A, B), (C, D), (B, R1), (R1, C), (D, R0), (R0, A)):
                e = side * over if (p, q) == (A, B) else -side * over if (p, q) == (C, D) else (-along if q in (R1, C) or p in (R1,) else along) * over
                K.b.quad(None, [tuple(q - t), tuple(p - t), tuple(p - t + e), tuple(q - t + e)], fascia)
            if cap:
                kit.ridge_cap(K.b, R0, R1)
        if end_wall:
            for p, q, R in ((b, c, R1), (d, a, R0)):
                M = kit.frame(tuple(p[:2]), tuple(q[:2]))
                L = (q - p).length
                s = kit.TEX_SIZE['brick']
                tri = [(0, 0, z - 0.05), (L, 0, z - 0.05), (L / 2, 0, z + rise - 0.02)]
                if wall:
                    K.b.add(tri, [[0, 1, 2]], wall, 'paint', M)
                else:
                    K.b.add(tri, [[0, 1, 2]], v.color, 'brick', M, [[(x / s, h / s) for x, _, h in tri]])
    return r


def hip(pitch, over=0.5, color=PAL['slate'], corners=None, max_rise=99, fascia=TRIM, deck=PAL['shingle']):
    """Hip roof over the quad a, b, c, d, cut to a flat deck at max_rise."""
    def r(K, v, runs, dz):
        q = _quad4(K, v, corners)
        z = v.h + 0.02 + dz
        o = [Vector((*p, z)) for p in kit.offset([tuple(p[:2]) for p in q], over)]
        w = min((o[1] - o[0]).length, (o[2] - o[1]).length) / 2
        ins = min(w - 1e-3, max_rise / pitch)
        t = [Vector((*p, z + ins * pitch)) for p in kit.offset([tuple(p[:2]) for p in q], over - ins)]
        for i in range(4):
            j = (i + 1) % 4
            L = (o[j] - o[i]).length
            n = max(1, round(L / 5)) if K.near else 1
            for s in range(n):
                f, g = s / n, (s + 1) / n
                face = [o[i].lerp(o[j], f), o[i].lerp(o[j], g), t[i].lerp(t[j], g), t[i].lerp(t[j], f)]
                if (face[2] - face[3]).length < 0.02:
                    face = face[:3]
                K.b.slope([tuple(p) for p in face], color)
            e = Vector((0, 0, 0.3))
            K.b.quad(None, [tuple(o[i] - e), tuple(o[j] - e), tuple(o[j]), tuple(o[i])], fascia)
            if K.near:
                kit.ridge_cap(K.b, o[i], t[i])
        if over > 0.05:
            lid(K, [tuple(p[:2]) for p in o], z - 0.3, fascia, up=False)
        if max_rise / pitch < w - 0.02:
            lid(K, [tuple(p[:2]) for p in t], t[0].z, deck)
        elif K.near:
            k = 0 if (o[1] - o[0]).length >= (o[2] - o[1]).length else 1
            kit.ridge_cap(K.b, t[k], t[k + 1])
    return r


def both(*roofs):
    def r(K, v, runs, dz):
        for f in roofs:
            f(K, v, runs, dz)
    return r


def ring(cx, cy, r, n, a0=0.0):
    """Regular outline around a map point."""
    return [(cx + r * math.cos(a0 + 2 * math.pi * i / n), cy + r * math.sin(a0 + 2 * math.pi * i / n)) for i in range(n)]
