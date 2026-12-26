"""The Babson World Globe: sphere, stepped stand, granite ring, brick plaza and benches.

Proportions follow the reference photos (28 ft sphere, slanted post, two-step round
stand set in a pale granite ring). The plaza outline is OSM way 1266745693.
Origin = the globe position in campus-meta.json; x east, y north.
Run: Blender -b --factory-startup -P globe.py
"""
import json
import math
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.geometry import delaunay_2d_cdt

import campus_data
import kit
from kit import PAL, at

R, CENTER, TILT = 4.27, 5.35, math.radians(23.4)
pos = campus_data.meta()['globe']
PLAZA = [(x - pos['x'], y - pos['y']) for x, y in campus_data.footprint(1266745693)]


def to_srgb(c):
    c = np.asarray(c)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.maximum(c, 1e-9), 1 / 2.4) - 0.055)


def paint_map(w=1024, h=512):
    """Equirectangular map: palette ocean, pale land, tan deserts and white ice."""
    with open(os.path.join(campus_data.HERE, 'land_110m.json'), encoding='utf-8') as f:
        rings = json.load(f)['rings']
    land = np.zeros((h, w), bool)
    for j in range(h):  # scanline fill, row 0 = south
        lat = (j + 0.5) / h * 180 - 90
        row = np.zeros(w, bool)
        for ring in rings:
            xs = sorted(a[0] + (lat - a[1]) / (b[1] - a[1]) * (b[0] - a[0])
                        for a, b in zip(ring, ring[1:]) if (a[1] > lat) != (b[1] > lat))
            for x0, x1 in zip(xs[::2], xs[1::2]):
                row[int(round((x0 + 180) / 360 * w)):int(round((x1 + 180) / 360 * w))] ^= True
        land[j] = row
    lon, lat = np.meshgrid((np.arange(w) + 0.5) / w * 360 - 180, (np.arange(h) + 0.5) / h * 180 - 90)

    def blur(a, n):
        for _ in range(n):
            a = (a + np.roll(a, 1, 1) + np.roll(a, -1, 1) + np.vstack([a[1:], a[-1:]]) + np.vstack([a[:1], a[:-1]])) / 5
        return a

    def blob(cx, cy, rx, ry):
        return np.clip(1.4 - np.hypot((lon - cx) / rx, (lat - cy) / ry), 0, 1)

    def mix(a, b, t):
        return a + (np.asarray(b) - a) * np.clip(t, 0, 1)[..., None]

    def solid(name):
        return np.ones((h, w, 3)) * np.asarray(PAL[name])

    ocean = mix(solid('water'), PAL['trim'], blur(land.astype(float), 10) * 0.55)  # pale shelf along coasts
    ground = mix(solid('grassCampus'), PAL['trim'], np.full((h, w), 0.18))
    dry = np.zeros((h, w))
    for d in ((10, 23, 34, 11), (45, 24, 14, 10), (62, 40, 24, 8), (95, 42, 20, 7), (133, -25, 15, 8),
              (20, -24, 8, 8), (-109, 34, 9, 9), (-69, -30, 5, 18), (85, 33, 14, 6)):
        dry = np.maximum(dry, blob(*d))
    ground = mix(ground, PAL['stone'], dry * 0.9)
    ground = mix(ground, PAL['trim'], np.clip((np.abs(lat) - 66) / 8, 0, 1) + blob(-42, 73, 22, 14) * 1.5)
    # darker coastline keeps the shapes readable at low resolution
    edge = np.clip(1.2 - np.abs(blur(land.astype(float), 1) - 0.5) * 4, 0, 1) * land
    ground = ground * (1 - 0.3 * edge[..., None])
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = to_srgb(np.where(land[..., None], ground, ocean))
    img = bpy.data.images.new('globe', w, h)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = os.path.join(campus_data.MODELS, 'globe.png')
    img.file_format = 'PNG'
    img.save()
    img.filepath = '//../models/globe.png'
    return img


def sphere(img):
    segs, rings = 64, 40
    v, f, uv = [], [], []
    for j in range(rings + 1):
        for i in range(segs + 1):
            lo, la = 2 * math.pi * i / segs - math.pi, math.pi * j / rings - math.pi / 2
            v.append((R * math.cos(la) * math.cos(lo), R * math.cos(la) * math.sin(lo), R * math.sin(la)))
    for j in range(rings):
        for i in range(segs):
            a, b, c, d = j * (segs + 1) + i, j * (segs + 1) + i + 1, (j + 1) * (segs + 1) + i + 1, (j + 1) * (segs + 1) + i
            q = [a, c, d] if j == 0 else [a, b, c] if j == rings - 1 else [a, b, c, d]
            f.append(q)
            uv += [((k % (segs + 1)) / segs, (k // (segs + 1)) / rings) for k in q]
    me = bpy.data.meshes.new('globe_sphere')
    me.from_pydata(v, [], f)
    me.uv_layers.new(name='UVMap').data.foreach_set('uv', [c for p in uv for c in p])
    me.normals_split_custom_set_from_vertices([Vector(p).normalized() for p in v])
    m = bpy.data.materials.new('globe')
    m.use_nodes = True
    tex = m.node_tree.nodes.new('ShaderNodeTexImage')
    tex.image = img
    m.node_tree.links.new(tex.outputs['Color'], m.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
    me.materials.append(m)
    return me


def ring(b, r0, r1, z0, z1, color, segs=64, bevel=0.0):
    b.revolve(at(), [(r1, z0), (r1, z1 - bevel), (r1 - bevel, z1), (r0, z1)], color, segs)


def hit(d, p, q):
    """Distance from the origin along d to segment pq, or None."""
    ex, ey = q[0] - p[0], q[1] - p[1]
    den = d.x * ey - d.y * ex
    if abs(den) < 1e-9:
        return None
    t, u = (p[0] * ey - p[1] * ex) / den, (p[0] * d.y - p[1] * d.x) / den
    return t if t > 0 and 0 <= u <= 1 else None


def inside(p):
    """Is p inside the plaza outline?"""
    hits = [hit(Vector((1, 0)), (a[0] - p.x, a[1] - p.y), (c[0] - p.x, c[1] - p.y)) for a, c in zip(PLAZA, PLAZA[1:] + PLAZA[:1])]
    return sum(h is not None for h in hits) % 2 == 1


def bench(b, a0, a1, w=0.55, h=0.48, n=14):
    """Granite bench hugging the plaza edge between two angles (degrees, 0 = east)."""
    line = []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        d = Vector((math.cos(a), math.sin(a)))
        r = min(t for p, q in zip(PLAZA, PLAZA[1:] + PLAZA[:1]) if (t := hit(d, p, q)) is not None)
        line.append(d * (r - 0.15))
    out = [p + p.normalized() * w for p in line]
    v = [(p.x, p.y, z) for z in (0.05, h) for row in (line, out) for p in row]
    m = n + 1
    f = [[0, m, 3 * m, 2 * m], [m + n, n, 2 * m + n, 3 * m + n]]
    for i in range(n):
        f += [[i + 1, i, 2 * m + i, 2 * m + i + 1], [m + i, m + i + 1, 3 * m + i + 1, 3 * m + i],
              [2 * m + i, 3 * m + i, 3 * m + i + 1, 2 * m + i + 1]]
    b.add(v, f, PAL['coping'])
    return [[round(p.x, 2), round(p.y, 2)] for p in out + line[::-1]]  # counter-clockwise


kit.reset()
b = kit.Builder('globe')
# plaza: pavers with a slightly raised pale edge
# (triangulated with interior points, so the evening light has vertices to land on)
grid = [Vector((x * 1.4, y * 1.4)) for x in range(-16, 17) for y in range(-16, 20)]
ring_pts = [Vector(p) for p in PLAZA]
pts, _, tris, *_ = delaunay_2d_cdt(ring_pts + [p for p in grid if inside(p)], [], [list(range(len(PLAZA)))], 1, 1e-4)
s = kit.TEX_SIZE['brick']
b.add([(p.x, p.y, 0.13) for p in pts], [list(f) for f in tris], PAL['paver'], 'brick', None, [[(pts[k].x / s, pts[k].y / s) for k in f] for f in tris])
b.sweep(PLAZA, [(0.18, 0.0), (0.18, 0.15), (0.0, 0.15), (0.0, 0.12)], PAL['coping'])
# granite apron and the two-step stand
ring(b, 0.5, 4.9, 0.1, 0.17, PAL['plaza'])
ring(b, 0.5, 3.35, 0.15, 0.5, PAL['coping'], bevel=0.05)
ring(b, 0.0, 3.0, 0.5, 0.74, PAL['coping'], bevel=0.05)
TIP = Matrix.Translation((0, 0, CENTER)) @ Matrix.Rotation(TILT, 4, 'Y')
b.revolve(TIP @ at(z=-R - 0.45), [(0.34, 0), (0.34, 0.25), (0.26, 0.3), (0.26, 0.7)], PAL['aluminum'], 16)
b.revolve(at(-math.sin(TILT) * (R + 0.45), 0, 0.74), [(0.7, 0), (0.7, 0.06), (0.4, 0.14)], PAL['aluminum'], 20)
for i in range(8):  # uplights in the stand
    a = math.pi * (i + 0.5) / 4
    b.revolve(at(2.62 * math.cos(a), 2.62 * math.sin(a), 0.74), [(0.11, 0), (0.11, 0.05)], PAL['shutter'], 10)
solid = [{'pts': bench(b, *span), 'h': 0.5} for span in ((74, 118), (172, 214), (282, 331))]

root = bpy.data.objects.new('globe_root', None)
bpy.context.scene.collection.objects.link(root)
lights = [((2.3 * math.cos(a), 2.3 * math.sin(a), 1.1), 0.5, 2.6) for a in (0.4, 1.65, 2.9, 4.2, 5.4)]
lights += [((8.6 * math.cos(a), 8.6 * math.sin(a), 3.4), 0.42, 3.6) for a in (0.2, 1.3, 2.5, 3.6, 4.6, 5.5)]  # park lights round the edge
kit.build_objects(b, kit.Baker([b], lights), {}, root)
axis = bpy.data.objects.new('globe_axis', None)  # tilted; its child spins about the local pole
axis.matrix_world = TIP
axis.parent = root
bpy.context.scene.collection.objects.link(axis)
ball = bpy.data.objects.new('globe_ball', sphere(paint_map()))
ball.parent = axis
bpy.context.scene.collection.objects.link(ball)
root['solid'] = json.dumps(solid)
kit.export('globe')
