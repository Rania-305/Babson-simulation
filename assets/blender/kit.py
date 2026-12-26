"""Reusable Blender kit for campus buildings: geometry builder, parts, baking, export.

Facade frame used by every wall part: x runs left to right as seen from outside,
y points into the building, z is up. So "proud of the wall" means negative y.

Materials (matched by name in js/world/models.js):
  brick / slate  vertex color x shared grey texture, UVs in metres / TEX_SIZE
  paint          vertex color only (trim, granite, doors, iron)
  pane           window glass, lit at night by the loader
Vertex color: rgb = base color x baked AO x slight variation, alpha = baked warm uplight.
"""
import math
import os
import random

import bpy
from mathutils import Matrix, Vector, noise as mnoise
from mathutils.bvhtree import BVHTree

import campus_data

PAL = campus_data.palette()
TEX_SIZE = {'brick': 3.2, 'slate': 3.2}  # metres covered by one texture tile
SIDING_U = 0.27  # the slate column with the most even courses, used for clapboard
TRIM, GRANITE, IRON = PAL['trim'], PAL['granite'], PAL['shutter']


def shade(c, k):
    return tuple(min(1.0, v * k) for v in c)


def frame(a, b, z=0.0):
    """Facade frame for the CCW wall segment a->b (see module docstring)."""
    d = Vector((b[0] - a[0], b[1] - a[1], 0)).normalized()
    m = Matrix((d, Vector((-d.y, d.x, 0)), Vector((0, 0, 1)))).transposed().to_4x4()
    m.translation = Vector((a[0], a[1], z))
    return m


def at(x=0, y=0, z=0):
    return Matrix.Translation((x, y, z))


class Builder:
    """Collects polygons per material, then turns them into baked Blender meshes."""

    def __init__(self, name, far=False):
        self.name = name
        self.far = far  # True while building the simplified distance model
        self.parts = {}  # material -> dict of lists
        self.instances = []  # (mesh key, matrix, extras)

    def _part(self, mat):
        return self.parts.setdefault(mat, {'v': [], 'f': [], 'col': [], 'uv': []})

    def add(self, verts, faces, color, mat='paint', M=None, uvs=None):
        p = self._part(mat)
        base = len(p['v'])
        flip = M is not None and M.determinant() < 0
        p['v'] += [tuple(M @ Vector(v)) if M is not None else tuple(v) for v in verts]
        for i, f in enumerate(faces):
            uv = uvs[i] if uvs else [(0, 0)] * len(f)
            if flip:
                f, uv = f[::-1], uv[::-1]
            p['f'].append([base + k for k in f])
            p['col'].append(color)
            p['uv'].append(list(uv))

    # ---- primitives -----------------------------------------------------

    def box(self, M, x0, x1, y0, y1, z0, z1, color, skip=''):
        """Axis box. skip: any of 'x X y Y z Z' (lower = min side) for hidden faces."""
        v = [(x, y, z) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
        f = {'z': [0, 2, 3, 1], 'Z': [4, 5, 7, 6], 'y': [0, 1, 5, 4], 'Y': [2, 6, 7, 3], 'x': [0, 4, 6, 2], 'X': [1, 3, 7, 5]}
        self.add(v, [f[k] for k in f if k not in skip], color, 'paint', M)

    def quad(self, M, pts, color, mat='paint', uvs=None):
        self.add(pts, [list(range(len(pts)))], color, mat, M, [uvs] if uvs else None)

    def revolve(self, M, profile, color, segs=16, a0=0.0, square=False):
        """Lathe around z. profile = [(radius, z)...] from bottom to top."""
        segs = min(segs, 8) if self.far else segs
        verts, faces = [], []
        for r, z in profile:
            for i in range(segs):
                a = a0 + 2 * math.pi * i / segs
                k = 1 / math.cos(math.pi / segs) if square else 1  # flats, not corners, at radius r
                verts.append((r * k * math.cos(a), r * k * math.sin(a), z))
        for j in range(len(profile) - 1):
            if profile[j] == profile[j + 1]:
                continue
            for i in range(segs):
                k = (i + 1) % segs
                q = [j * segs + i, j * segs + k, (j + 1) * segs + k, (j + 1) * segs + i]
                if profile[j + 1][0] < 1e-6:
                    q = q[:3]
                elif profile[j][0] < 1e-6:
                    q = [q[0], q[2], q[3]]
                faces.append(q)
        if profile[-1][0] > 1e-6:
            faces.append([(len(profile) - 1) * segs + i for i in range(segs)])
        self.add(verts, faces, color, 'paint', M)

    def sweep(self, pts, profile, color, closed=True, M=None):
        """Sweep a moulding along a CCW outline. profile = [(outward offset, z)...] bottom to top."""
        rings = [offset(pts, o, closed) for o, _ in profile]
        n = len(pts)
        verts = [(x, y, z) for ring, (_, z) in zip(rings, profile) for x, y in ring]
        faces = []
        for j in range(len(profile) - 1):
            for i in range(n if closed else n - 1):
                k = (i + 1) % n
                faces.append([j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i])
        if not closed:
            faces.append([j * n for j in range(len(profile))])
            faces.append([j * n + n - 1 for j in range(len(profile) - 1, -1, -1)])
        self.add(verts, faces, color, 'paint', M)

    def wall(self, M, x0, x1, z0, z1, color=None, mat='brick', cell=1.1, uv=(1, 1)):
        """Wall panel at y = 0, gridded so vertex AO and uplight have somewhere to live.

        uv scales the texture: (0, 1) on slate leaves only its course lines, which reads as
        clapboard; (0.3, 0.25) on brick turns the bricks into ashlar blocks."""
        def ticks(a, b, edge):
            n = max(1, math.ceil((b - a) / cell))
            t = [a + (b - a) * i / n for i in range(n + 1)]
            if b - a > 4 * edge:
                t[1:1], t[-1:-1] = [a + edge], [b - edge]
            return t
        xs, zs = ticks(x0, x1, 0.35), ticks(z0, z1, 0.35)
        s = TEX_SIZE.get(mat, 1)
        # offset the texture per wall so neighbouring facades do not line up
        o = (M.translation.x * 0.37 + M.translation.y * 0.61) % 1 if uv[0] else SIDING_U
        verts = [(x, 0, z) for z in zs for x in xs]
        faces, uvs = [], []
        for j in range(len(zs) - 1):
            for i in range(len(xs) - 1):
                q = [j * len(xs) + i, j * len(xs) + i + 1, (j + 1) * len(xs) + i + 1, (j + 1) * len(xs) + i]
                faces.append(q)
                uvs.append([(verts[k][0] / s * uv[0] + o, verts[k][2] / s * uv[1]) for k in q])
        self.add(verts, faces, color or PAL['brick'], mat, M, uvs)

    def slope(self, pts, color=None, thick=0.0, seam=False):
        """Roof plane from a planar polygon (CCW seen from above). UV v runs up the slope.
        seam=True turns the texture sideways and stretches it into standing metal seams."""
        p = [Vector(q) for q in pts]
        n = sum(((p[i] - p[0]).cross(p[i + 1] - p[0]) for i in range(1, len(p) - 1)), Vector())
        if n.length < 1e-6:
            return
        n.normalize()
        u = Vector((0, 0, 1)).cross(n)
        u = u.normalized() if u.length > 1e-4 else Vector((1, 0, 0))
        v = n.cross(u)
        s = TEX_SIZE['slate']
        uv = [(0.1, q.dot(u) / s / 2.5) if seam else (q.dot(u) / s, q.dot(v) / s) for q in p]
        self.add(pts, [list(range(len(pts)))], color or PAL['slate'], 'slate', None, [uv])

    # ---- linked parts ---------------------------------------------------

    def place(self, key, M, **extras):
        self.instances.append((key, M, extras))


def offset(pts, d, closed=True):
    """Outward mitred offset of a CCW outline."""
    n, out = len(pts), []
    for i in range(n):
        ns = []
        for a, b in ((i - 1, i), (i, i + 1)):
            if not closed and (a < 0 or b >= n):
                continue
            p, q = pts[a % n], pts[b % n]
            L = math.dist(p, q) or 1
            ns.append(((q[1] - p[1]) / L, -(q[0] - p[0]) / L))
        n0, n1 = ns[0], ns[-1]
        k = max(0.35, 1 + n0[0] * n1[0] + n0[1] * n1[1])
        out.append((pts[i][0] + d * (n0[0] + n1[0]) / k, pts[i][1] + d * (n0[1] + n1[1]) / k))
    return out


# ---------------------------------------------------------------------------
# Kit parts

def sash_window(w=1.15, h=2.1, cols=3, rows=4, case=0.16, key=True, shutters=False):
    """Multi-pane sash window as (paint builder data, pane data); origin = sill centre on the wall."""
    name = f'kit_sash_{cols}x{rows}_{round(w * 100)}x{round(h * 100)}' + ('_s' if shutters else '')
    b = Builder(name)
    M, hw, bar = Matrix(), w / 2, 0.055
    b.box(M, -hw - case, -hw, -0.10, 0, 0, h, TRIM, 'YzZ')
    b.box(M, hw, hw + case, -0.10, 0, 0, h, TRIM, 'YzZ')
    b.box(M, -hw - case, hw + case, -0.10, 0, h, h + case, TRIM, 'Y')
    b.box(M, -hw - case - 0.08, hw + case + 0.08, -0.17, 0, -0.13, 0, TRIM, 'Y')
    if key:
        b.box(M, -0.13, 0.13, -0.15, 0, h, h + case + 0.26, TRIM, 'Yz')
    for i in range(1, cols):
        x = -hw + w * i / cols
        b.box(M, x - bar / 2, x + bar / 2, -0.06, -0.02, 0, h, TRIM, 'YzZ')
    for j in range(1, rows):
        z, t = h * j / rows, bar * (1.5 if j * 2 == rows else 1)  # thicker meeting rail
        b.box(M, -hw, hw, -0.065, -0.02, z - t / 2, z + t / 2, TRIM, 'YxX')
    if shutters:
        for s in (-1, 1):
            x = s * (hw + case + 0.27)
            b.box(M, x - 0.24, x + 0.24, -0.07, 0, 0, h, IRON, 'Y')
    b.quad(M, [(-hw, -0.02, 0), (hw, -0.02, 0), (hw, -0.02, h), (-hw, -0.02, h)], PAL['window'], 'pane')
    return b


def ring_sector(b, M, r0, r1, a0, a1, y0, y1, color, segs=12, mat='paint'):
    """Upright ring segment in the facade plane (arches, letter bowls). Radii may be (rx, rz)."""
    r0 = r0 if isinstance(r0, tuple) else (r0, r0)
    r1 = r1 if isinstance(r1, tuple) else (r1, r1)
    v = []
    for i in range(segs + 1):
        a = a0 + (a1 - a0) * i / segs
        c, s = math.cos(a), math.sin(a)
        for rx, rz in (r0, r1):
            v += [(rx * c, y0, rz * s), (rx * c, y1, rz * s)]
    f = []
    for i in range(segs):
        k, n = i * 4, i * 4 + 4
        f += [[k, k + 2, n + 2, n], [k + 2, k + 3, n + 3, n + 2], [k + 1, k, n, n + 1]]
    f += [[0, 1, 3, 2], [segs * 4 + 2, segs * 4 + 3, segs * 4 + 1, segs * 4]]
    b.add(v, f, color, mat, M)


def arched_door(b, M, w=2.3, spring=2.55, case=0.34):
    """Door with sidelights under a semicircular fanlight and a wide moulded arch."""
    r = w / 2
    # stepped white surround
    for s in (-1, 1):
        x = sorted((s * r, s * (r + case)))
        b.box(M, *x, -0.16, 0, 0, spring, TRIM, 'YZ')
        x = sorted((s * (r - 0.02), s * (r + case + 0.06)))
        b.box(M, *x, -0.22, 0, spring - 0.08, spring + 0.08, TRIM, 'Y')  # impost block
    ring_sector(b, M @ at(z=spring), r, r + case, 0, math.pi, -0.16, 0, TRIM, 20)
    b.box(M, -0.17, 0.17, -0.24, 0, spring + r - 0.02, spring + r + case + 0.3, TRIM, 'Y')
    # fanlight: glass half disc, hub and radiating bars
    fan = [(r * math.cos(a), -0.03, r * math.sin(a)) for a in [math.pi * i / 20 for i in range(21)]]
    b.quad(M @ at(z=spring), fan, PAL['window'], 'pane')
    ring_sector(b, M @ at(z=spring), 0.14, 0.30, 0, math.pi, -0.09, -0.03, TRIM, 8)
    for i in range(1, 6):
        R = M @ at(z=spring) @ Matrix.Rotation(-math.pi * i / 6, 4, 'Y')
        b.box(R, 0.28, r, -0.08, -0.03, -0.028, 0.028, TRIM, 'YxX')
    b.box(M, -r, r, -0.13, 0, spring - 0.09, spring + 0.09, TRIM, 'YxX')  # transom
    # leaf, sidelights and mullions
    b.quad(M, [(-r, -0.03, 0), (r, -0.03, 0), (r, -0.03, spring), (-r, -0.03, spring)], shade(TRIM, 0.86))
    for s in (-1, 1):
        x = sorted((s * 0.56, s * 0.68))
        b.box(M, *x, -0.12, -0.03, 0, spring - 0.09, TRIM, 'YzZ')
        x = sorted((s * 0.74, s * (r - 0.06)))
        b.quad(M, [(x[0], -0.05, 0.75), (x[1], -0.05, 0.75), (x[1], -0.05, spring - 0.2), (x[0], -0.05, spring - 0.2)], PAL['window'], 'pane')
        for z in (1.2, 1.7):
            b.box(M, *x, -0.09, -0.05, z - 0.025, z + 0.025, TRIM, 'YxX')
    b.quad(M, [(-0.3, -0.05, 1.05), (0.3, -0.05, 1.05), (0.3, -0.05, 2.1), (-0.3, -0.05, 2.1)], PAL['window'], 'pane')
    b.box(M, -0.5, 0.5, -0.06, -0.03, 0.15, 0.7, TRIM, 'Y')
    b.box(M, 0.36, 0.43, -0.12, -0.03, 1.0, 1.25, IRON, 'Y')


CORNICE = [(0.0, -0.74), (0.05, -0.74), (0.05, -0.42), (0.10, -0.38), (0.10, -0.34), (0.34, -0.17), (0.52, -0.15), (0.52, -0.06), (0.60, 0.0), (0.0, 0.02)]


def cornice(b, pts, z, closed=True, scale=1.0, skip=(), dentils=True, spacing=0.46):
    """Classical eaves: frieze band, dentil row and projecting crown; z = top of the crown."""
    b.sweep(pts, [(o * scale, z + h * scale) for o, h in (CORNICE[1::2] if b.far else CORNICE)], TRIM, closed)
    if not dentils or b.far:
        return
    n = len(pts)
    for i in range(n if closed else n - 1):
        if i in skip:
            continue
        p, q = pts[i], pts[(i + 1) % n]
        dentil_row(b, frame(p, q), math.dist(p, q), z - 0.34 * scale, scale, spacing)


def dentil_row(b, M, L, z, scale=1.0, spacing=0.46):
    """Blocks hanging under the crown; z = their mid height."""
    if b.far:
        return
    k = max(1, round(L / (spacing * scale)))
    w = 0.115 * scale
    for i in range(k):
        x = L * (i + 0.5) / k
        b.box(M, x - w, x + w, -0.30 * scale, -0.05 * scale, z - 0.06 * scale, z + 0.15 * scale, TRIM, 'Y')


def hip_roof(b, x0, x1, y0, y1, z, pitch, max_rise=99, R=None):
    """Hip roof over a rectangle, clipped to a flat deck at max_rise. Returns the ridge height."""
    w = min(x1 - x0, y1 - y0) / 2
    ins = min(w, max_rise / pitch)
    h = z + ins * pitch
    e = [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)]
    t = [(x0 + ins, y0 + ins, h), (x1 - ins, y0 + ins, h), (x1 - ins, y1 - ins, h), (x0 + ins, y1 - ins, h)]
    if R is not None:
        e, t = ([tuple(R @ Vector(p)) for p in q] for q in (e, t))
    for i in range(4):
        k = (i + 1) % 4
        q = [e[i], e[k], t[k], t[i]]
        if math.dist(t[k], t[i]) < 1e-3:
            q = q[:3]
        # split tall slopes so AO from dormers and chimneys has vertices to land on
        if len(q) == 4 and math.dist(e[i], e[k]) > 6:
            m = max(2, round(math.dist(e[i], e[k]) / 3))
            lerp = lambda a, c, f: tuple(a[j] + (c[j] - a[j]) * f for j in range(3))
            for s in range(m):
                b.slope([lerp(e[i], e[k], s / m), lerp(e[i], e[k], (s + 1) / m), lerp(t[i], t[k], (s + 1) / m), lerp(t[i], t[k], s / m)])
        else:
            b.slope(q)
    if ins < w - 1e-3:
        b.slope(t, PAL['shingle'])
    # slate edge closing the gap under the eaves
    for i in range(4):
        a, c = e[i], e[(i + 1) % 4]
        b.quad(None, [(*a[:2], a[2] - 0.12), (*c[:2], c[2] - 0.12), c, a], shade(PAL['slate'], 0.7))
    # ridge and hip caps
    for a, c in [(e[i], t[i]) for i in range(4)] + ([(t[0], t[1])] if x1 - x0 >= y1 - y0 else [(t[1], t[2])]):
        ridge_cap(b, a, c)
    return h


def ridge_cap(b, a, c, w=0.11, lift=0.05):
    a, c = Vector(a), Vector(c)
    if (c - a).length < 0.05:
        return
    d = (c - a).normalized()
    s = d.cross(Vector((0, 0, 1))).normalized() * w
    up = Vector((0, 0, lift))
    drop = Vector((0, 0, -0.09))
    v = [a - s + drop, a + up, a + s + drop, c - s + drop, c + up, c + s + drop]
    b.add([tuple(p) for p in v], [[0, 1, 4, 3], [1, 2, 5, 4]], shade(PAL['slate'], 0.8))


def chimney(b, M, z0, z1, w=1.5, d=0.9):
    """Brick stack with a corbelled coping."""
    c = [(-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)]
    for i in range(4):
        b.wall(M @ frame(c[i], c[(i + 1) % 4]), 0, math.dist(c[i], c[(i + 1) % 4]), z0, z1, PAL['brick'], cell=2.5)
    b.box(M, -w / 2 - 0.08, w / 2 + 0.08, -d / 2 - 0.08, d / 2 + 0.08, z1 - 0.45, z1 - 0.28, PAL['brickDark'])
    b.box(M, -w / 2 - 0.1, w / 2 + 0.1, -d / 2 - 0.1, d / 2 + 0.1, z1 - 0.02, z1 + 0.16, PAL['coping'])
    for x in (-w / 4, w / 4):
        b.revolve(M @ at(x, 0, z1 + 0.16), [(0.16, 0), (0.13, 0.35)], PAL['brickDark'], 8)


def dormer(b, M, w=1.5, h=1.75, depth=3.0, pitch=0.75):
    """Gabled dormer; origin = foot of its face on the roof slope, y runs back into the roof."""
    hw = w / 2
    b.box(M, -hw, hw, 0, depth, -0.4, h, TRIM, 'zZY')
    rise = hw * pitch
    b.quad(M, [(-hw, -0.005, h), (hw, -0.005, h), (0, -0.005, h + rise)], TRIM)
    o, y0 = 0.16, -0.2
    for s in (-1, 1):
        pts = [(0, y0, h + rise + 0.1), (s * (hw + o), y0, h - o * pitch + 0.1), (s * (hw + o), depth, h - o * pitch + 0.1), (0, depth, h + rise + 0.1)]
        b.slope([tuple(M @ Vector(p)) for p in (pts if s > 0 else pts[::-1])])
        # rake board closes the gap under the roof edge
        e = [(0, y0, h + rise + 0.1), (0, y0, h + rise - 0.1), (s * (hw + o), y0, h - o * pitch - 0.1), (s * (hw + o), y0, h - o * pitch + 0.1)]
        b.quad(M, e if s > 0 else e[::-1], TRIM)
        u = [(0, y0, h + rise - 0.1), (0, 0, h + rise - 0.1), (s * (hw + o), 0, h - o * pitch - 0.1), (s * (hw + o), y0, h - o * pitch - 0.1)]
        b.quad(M, u if s > 0 else u[::-1], TRIM)
    b.place('dormer_sash', M @ at(0, 0, 0.3))


def column(b, M, h, r=0.42):
    """Tuscan column with plinth, torus base, tapered shaft, necking and abacus."""
    b.box(M, -r * 1.42, r * 1.42, -r * 1.42, r * 1.42, 0, 0.16, TRIM, 'z')
    s = h - 0.62
    b.revolve(M @ at(z=0.16), [(r * 1.34, 0), (r * 1.4, 0.07), (r * 1.34, 0.14), (r * 1.1, 0.17), (r, 0.26),
                               (r * 0.995, s * 0.2), (r * 0.98, s * 0.4), (r * 0.94, s * 0.6), (r * 0.885, s * 0.8), (r * 0.83, s),
                               (r * 0.92, s + 0.02), (r * 0.92, s + 0.08), (r * 0.84, s + 0.10), (r * 0.84, s + 0.16),
                               (r * 1.14, s + 0.28)][::3 if b.far else 1], TRIM, 7 if b.far else 20)
    b.box(M, -r * 1.3, r * 1.3, -r * 1.3, r * 1.3, h - 0.18, h, TRIM, 'Z')


def pilaster(b, M, h, w=0.76, d=0.16):
    b.box(M, -w / 2, w / 2, -d, 0, 0, h, TRIM, 'YZz')
    b.box(M, -w / 2 - 0.08, w / 2 + 0.08, -d - 0.08, 0, 0, 0.3, TRIM, 'Yz')
    b.box(M, -w / 2 - 0.08, w / 2 + 0.08, -d - 0.08, 0, h - 0.2, h, TRIM, 'YZ')


def urn(b, M, s=1.0):
    if b.far:
        return b.revolve(M, [(0.1 * s, 0), (0.2 * s, 0.45 * s), (0.0, 1.0 * s)], TRIM, 4)
    p = [(0.12, 0), (0.12, 0.08), (0.05, 0.14), (0.07, 0.2), (0.19, 0.38), (0.21, 0.5), (0.17, 0.58), (0.07, 0.64), (0.05, 0.72), (0.0, 1.0)]
    b.revolve(M, [(r * s, z * s) for r, z in p], TRIM, 8)


def balustrade(b, M, L, h=0.8, n=None):
    """Rail with turned balusters between posts, along local x."""
    if b.far:
        return b.box(M, 0, L, -0.06, 0.06, 0, h, TRIM, 'xXz')
    b.box(M, 0, L, -0.09, 0.09, h - 0.12, h, TRIM, 'xX')
    b.box(M, 0, L, -0.08, 0.08, 0, 0.12, TRIM, 'xXz')
    n = n or max(2, round(L / 0.34))
    for i in range(n):
        b.revolve(M @ at(L * (i + 0.5) / n, 0, 0.12), [(0.055, 0), (0.095, (h - 0.24) * 0.3), (0.045, (h - 0.24) * 0.75), (0.07, h - 0.24)], TRIM, 5)


def railing(b, M, pts, h=0.92, posts=4):
    """Iron handrail with a mid rail following a 2D run of (y, z) points (local x = 0)."""
    if b.far:
        return
    t = 0.035
    for (y0, z0), (y1, z1) in zip(pts, pts[1:]):
        for k, r in ((h, t), (h * 0.52, t * 0.7)):
            v = [(x, y, z + k + e) for y, z in ((y0, z0), (y1, z1)) for x, e in ((-r, -r), (r, -r), (r, r), (-r, r))]
            b.add(v, [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [3, 2, 1, 0], [4, 5, 6, 7]], IRON, 'paint', M)
        for i in range(posts):
            f = i / (posts - 1)
            y, z = y0 + (y1 - y0) * f, z0 + (z1 - z0) * f
            b.box(M, -t, t, y - t, y + t, z - 0.1, z + h, IRON, 'zZ')


# ---- lettering: our own geometric sans, drawn from bars and arcs ----------

def letters(b, M, text, h=0.5, depth=0.05, color=None, gap=0.17):
    """Raised capitals centred on local x. Supports the glyphs in GLYPHS."""
    t = 0.17  # stroke weight for a cap height of 1
    x = 0.0
    out = []
    for ch in text:
        if ch == ' ':
            x += 0.42
            continue
        w, strokes = GLYPHS[ch]
        out.append((x, strokes))
        x += w + gap
    total = (x - gap) * h
    color = color or PAL['babsonGreen']
    for x0, strokes in out:
        G = M @ at(-total / 2) @ Matrix.Diagonal((h, 1, h, 1)) @ at(x0)
        for s in strokes:
            if s[0] == 'line':
                (ax, az), (bx, bz) = s[1], s[2]
                L = math.hypot(bx - ax, bz - az)
                px, pz = -(bz - az) / L * t / 2, (bx - ax) / L * t / 2
                v = [(ax - px, az - pz), (bx - px, bz - pz), (bx + px, bz + pz), (ax + px, az + pz)]
                v = [(u, y, w_) for y in (-depth, 0) for u, w_ in v]
                b.add(v, [[0, 1, 2, 3], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]], color, 'decal', G)
            else:
                _, cx, cz, rx, rz, a0, a1 = s
                ring_sector(b, G @ at(cx, 0, cz), (rx - t, rz - t), (rx, rz), math.radians(a0), math.radians(a1), -depth, 0, color, 12, 'decal')


_L = lambda *p: ('line', p[0], p[1])
GLYPHS = {
    'B': (0.60, [_L((0.085, 0), (0.085, 1)), _L((0, 0.915), (0.33, 0.915)), _L((0, 0.52), (0.33, 0.52)), _L((0, 0.085), (0.33, 0.085)),
                 ('arc', 0.31, 0.72, 0.24, 0.28, -90, 90), ('arc', 0.31, 0.30, 0.29, 0.305, -90, 90)]),
    'A': (0.86, [_L((0.08, 0), (0.43, 1)), _L((0.78, 0), (0.43, 1)), _L((0.2, 0.3), (0.66, 0.3))]),
    'S': (0.58, [('arc', 0.29, 0.73, 0.27, 0.27, 25, 270), ('arc', 0.29, 0.285, 0.29, 0.285, -155, 90)]),
    'O': (1.0, [('arc', 0.5, 0.5, 0.5, 0.51, 0, 360)]),
    'N': (0.78, [_L((0.085, 0), (0.085, 1)), _L((0.695, 0), (0.695, 1)), _L((0.11, 0.92), (0.67, 0.08))]),
    'C': (0.86, [('arc', 0.5, 0.5, 0.5, 0.51, 48, 312)]),
    'L': (0.5, [_L((0.085, 0), (0.085, 1)), _L((0, 0.085), (0.5, 0.085))]),
    'E': (0.54, [_L((0.085, 0), (0.085, 1)), _L((0, 0.915), (0.54, 0.915)), _L((0, 0.51), (0.48, 0.51)), _L((0, 0.085), (0.54, 0.085))]),
    'G': (0.96, [('arc', 0.5, 0.5, 0.5, 0.51, 48, 350), _L((0.52, 0.45), (0.98, 0.45))]),
}


# ---------------------------------------------------------------------------
# Baking and export

def hemisphere(n):
    """Deterministic cosine-weighted directions around +z."""
    out = []
    for i in range(n):
        r, a = math.sqrt((i + 0.5) / n), i * 2.399963
        out.append(Vector((r * math.cos(a), r * math.sin(a), math.sqrt(1 - r * r))))
    return out


RAYS = hemisphere(40)


def noise(p, s):
    """Smooth value noise in 0..1, for the subtle wall variation."""
    return mnoise.noise(Vector(p) * s) * 0.5 + 0.5


class Baker:
    """Bakes AO and the warm evening uplight by ray casting against the finished building."""

    def __init__(self, builders, lights=(), ground=True, reach=3.0, strength=0.72):
        verts, polys = [], []
        for b in builders:
            for mat, p in b.parts.items():
                if mat == 'decal':  # thin raised lettering should not shade the wall behind it
                    continue
                base = len(verts)
                verts += p['v']
                polys += [[base + i for i in f] for f in p['f']]
        if ground:
            base = len(verts)
            verts += [(-500, -500, 0), (500, -500, 0), (500, 500, 0), (-500, 500, 0)]
            polys.append([base, base + 1, base + 2, base + 3])
        self.tree = BVHTree.FromPolygons([Vector(v) for v in verts], polys)
        self.lights, self.reach, self.strength = lights, reach, strength
        self.cache = {}

    def sample(self, p, n):
        key = tuple(round(c, 2) for c in (*p, *n))
        if key not in self.cache:
            self.cache[key] = (self._ao(p, n), self._uplight(p, n))
        return self.cache[key]

    def _ao(self, p, n):
        q = n.to_track_quat('Z', 'Y')
        o, occ = p + n * 0.03, 0.0
        for r in RAYS:
            hit = self.tree.ray_cast(o, q @ r, self.reach)
            if hit[0] is not None:
                occ += 1 - (hit[3] / self.reach) ** 0.7
        return 1 - self.strength * occ / len(RAYS)

    def _uplight(self, p, n):
        """lights: (position, strength, reach in metres)."""
        total, o = 0.0, p + n * 0.03
        for pos, power, reach in self.lights:
            d = Vector(pos) - o
            L = d.length
            if L > reach * 4 or L < 1e-3:
                continue
            d /= L
            facing = max(0.0, n.dot(d) * 0.8 + 0.2)  # soft wrap keeps grazing trim from going black
            if facing <= 0:
                continue
            # soft shadow: four points spread around the lamp
            side = d.orthogonal() * min(0.9, L * 0.12)
            up = d.cross(side)
            vis = 0.12
            for e in (side + up, side - up, up - side, -side - up):
                t = Vector(pos) + e - o
                if self.tree.ray_cast(o, t.normalized(), t.length - 0.05)[0] is None:
                    vis += 0.22
            total += power * facing * vis / (1 + (L / reach) ** 2)
        return min(1.0, total)


MATERIAL_CACHE = {}


def material(name):
    if name in MATERIAL_CACHE:
        return MATERIAL_CACHE[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = 1
    if name == 'pane':
        bsdf.inputs['Base Color'].default_value = (*PAL['window'], 1)
    else:
        col = nt.nodes.new('ShaderNodeVertexColor')
        col.layer_name = 'Color'
        out = col.outputs['Color']
        tex_path = os.path.join(campus_data.MODELS, f'{name}.png')
        if name in TEX_SIZE and os.path.exists(tex_path):
            tex = nt.nodes.new('ShaderNodeTexImage')
            tex.image = bpy.data.images.load(tex_path)
            tex.image.filepath = '//../models/' + f'{name}.png'
            mix = nt.nodes.new('ShaderNodeMixRGB')
            mix.blend_type = 'MULTIPLY'
            mix.inputs[0].default_value = 1
            nt.links.new(out, mix.inputs[1])
            nt.links.new(tex.outputs['Color'], mix.inputs[2])
            out = mix.outputs['Color']
        nt.links.new(out, bsdf.inputs['Base Color'])
    MATERIAL_CACHE[name] = m
    return m


def refine(p, limit=1.5):
    """Split long quads into a grid so baked light has vertices to land on."""
    out = {'v': list(p['v']), 'f': [], 'col': [], 'uv': []}
    for f, c, uv in zip(p['f'], p['col'], p['uv']):
        q = [Vector(p['v'][i]) for i in f]
        nu = nv = 1
        if len(f) == 4:
            nu = math.ceil(max((q[1] - q[0]).length, (q[2] - q[3]).length) / limit)
            nv = math.ceil(max((q[3] - q[0]).length, (q[2] - q[1]).length) / limit)
        if nu * nv <= 1:
            out['f'].append(f), out['col'].append(c), out['uv'].append(uv)
            continue
        t = [Vector(k) for k in uv]
        lerp = lambda k, u, v: tuple((k[0] * (1 - u) + k[1] * u) * (1 - v) + (k[3] * (1 - u) + k[2] * u) * v)
        base = len(out['v'])
        out['v'] += [lerp(q, i / nu, j / nv) for j in range(nv + 1) for i in range(nu + 1)]
        for j in range(nv):
            for i in range(nu):
                k = base + j * (nu + 1) + i
                out['f'].append([k, k + 1, k + nu + 2, k + nu + 1])
                out['col'].append(c)
                out['uv'].append([lerp(t, a / nu, b / nv) for a, b in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))])
    return out


def to_mesh(name, mat, p, baker=None, smooth_angle=38, vary=0.03, limit=1.5):
    """One Blender mesh from a builder part, with normals, UVs and baked vertex colors."""
    if baker:
        p = refine(p, limit)
    me = bpy.data.meshes.new(name)
    me.from_pydata(p['v'], [], p['f'])
    me.polygons.foreach_set('use_smooth', [True] * len(p['f']))
    me.set_sharp_from_angle(angle=math.radians(smooth_angle))
    me.materials.append(material(mat))
    if mat in TEX_SIZE:
        uv = me.uv_layers.new(name='UVMap')
        uv.data.foreach_set('uv', [c for f in p['uv'] for q in f for c in q])
    if mat != 'pane':
        attr = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
        cols, normals = [], me.corner_normals
        for poly, base in zip(me.polygons, p['col']):
            mid = Vector(poly.center)
            for li in poly.loop_indices:
                co = me.vertices[me.loops[li].vertex_index].co
                # sample a little inside the face: its corners are often buried in the next part
                d = mid - co
                q = co + d * min(0.3, 0.12 / max(d.length, 1e-6))
                if len(base) > 3:  # large flat decks: a fixed shade, their few vertices cannot carry AO
                    ao, up = base[3], 0.0
                else:
                    ao, up = baker.sample(q, Vector(normals[li].vector)) if baker else (1.0, 0.0)
                k = ao * (1 + (noise(co, 0.45) - 0.5) * 4 * vary * (1 if mat in TEX_SIZE else 0.3))
                cols += [min(1.0, base[0] * k), min(1.0, base[1] * k), min(1.0, base[2] * k), up]
        attr.data.foreach_set('color', cols)
        me.color_attributes.active_color = attr
    me.validate()
    return me


def build_objects(b, baker=None, parts=None, root=None, limit=1.5):
    """Turn a builder (and the linked parts it places) into scene objects.
    limit = longest quad edge before it is split for the baked light."""
    sc = bpy.context.scene.collection
    if 'decal' in b.parts:  # decals only differ while baking; draw them with the paint
        d, p = b.parts.pop('decal'), b._part('paint')
        p['f'] += [[i + len(p['v']) for i in f] for f in d['f']]
        for k in ('v', 'col', 'uv'):
            p[k] += d[k]
    objs = []
    for mat, p in b.parts.items():
        o = bpy.data.objects.new(f'{b.name}_{mat}', to_mesh(f'{b.name}_{mat}', mat, p, baker, limit=limit))
        sc.objects.link(o)
        objs.append(o)
    meshes = {}
    for key, M, extras in b.instances:
        part = parts[key]
        if key not in meshes:
            meshes[key] = [to_mesh(f'{part.name}_{mat}', mat, p, Baker([part], ground=False, reach=0.5, strength=0.5)) for mat, p in part.parts.items()]
        ao, up = 1.0, 0.0
        if baker:
            n = (M.to_3x3() @ Vector((0, -1, 0))).normalized()
            s = [baker.sample(M @ Vector((x, -0.12, z)), n) for x in (-0.6, 0.6) for z in (0.3, 1.6)]
            ao, up = sum(q[0] for q in s) / 4, sum(q[1] for q in s) / 4
        for me in meshes[key]:
            o = bpy.data.objects.new(me.name, me)
            o.matrix_world = M
            o['ao'], o['up'] = round(ao, 3), round(up, 3)
            for k, v in extras.items():
                o[k] = v
            sc.objects.link(o)
            objs.append(o)
    if root:
        for o in objs:
            o.parent = root
    return objs


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATERIAL_CACHE.clear()


def export(name, extras=None, blend=True):
    """Save the GLB the game loads and (blend=True) an editable .blend beside the scripts."""
    if extras:
        for k, v in extras.items():
            bpy.context.scene[k] = v
    bpy.context.preferences.filepaths.save_version = 0  # no .blend1 backups
    if blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(campus_data.HERE, f'{name}.blend'), compress=True)
    path = os.path.join(campus_data.MODELS, f'{name}.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=False,
                              export_image_format='NONE', export_materials='EXPORT', export_extras=True,
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                              export_animations=False, export_skins=False, export_morph=False)
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.context.scene.objects if o.type == 'MESH')
    print(f'EXPORTED {path} {os.path.getsize(path) / 1024:.0f} KB, {tris} triangles drawn, {len(bpy.context.scene.objects)} nodes')
    return tris
