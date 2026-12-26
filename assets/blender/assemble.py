"""Assembles campus buildings from the kit: footprint + a short description -> two GLBs.

    Blender -b --factory-startup -P assemble.py -- 55 53 ...     (campus map numbers)
    Blender -b --factory-startup -P assemble.py -- all

How it works
  1. The footprint is turned so that the front faces -y (see House). Specs in halls.py are
     written in that frame, in metres, read off the reference photos.
  2. A spec stacks `tier`s (walls with windows, doors and an eaves moulding) and roofs
     (gable, gambrel, shed, arc, hip, flat). Tiers may overlap: whatever is inside a
     neighbour is left out, so there are no hidden walls, windows or parapets.
  3. Every spec runs twice, once in full (<name>.glb) and once with `far` set, which swaps
     each part for a few polygons (<name>-far.glb).
  4. assets/models/georgian.json is updated with both files.
"""
import fcntl
import json
import math
import os
import re
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Matrix, Vector
from mathutils.geometry import tessellate_polygon

import campus_data
import kit
from kit import GRANITE, IRON, PAL, TRIM, at, shade

TAN = PAL['coping']  # cast stone: keystones, sills, quoins
# wall finishes: (material, color, texture scale); see kit.Builder.wall
BRICK = ('brick', PAL['brick'], (1, 1))
CLAPBOARD = ('slate', PAL['trim'], (0, 1))
CREAM = ('slate', PAL['house'], (0, 1))
GREY = ('slate', PAL['modern'], (0, 1))
ASHLAR = ('brick', PAL['stone'], (0.3, 0.25))


# ---------------------------------------------------------------------------
# Plane geometry

def dominant_angle(pts):
    sx = sy = 0
    for a, b in zip(pts, pts[1:] + pts[:1]):
        L, t = math.dist(a, b), 4 * math.atan2(b[1] - a[1], b[0] - a[0])
        sx, sy = sx + L * math.cos(t), sy + L * math.sin(t)
    return math.atan2(sy, sx) / 4


def inside(p, poly):
    hit = False
    for a, b in zip(poly, poly[1:] + poly[:1]):
        if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]:
            hit = not hit
    return hit


def seg_distance(p, a, b):
    d = (b[0] - a[0], b[1] - a[1])
    t = max(0, min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2)))
    return math.dist(p, (a[0] + d[0] * t, a[1] + d[1] * t))


def rect(x0, x1, y0, y1):
    """Counter-clockwise outline. Edges: 0 front, 1 right, 2 back, 3 left."""
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


# ---------------------------------------------------------------------------
# Windows (linked parts, origin = middle of the sill on the wall)

def window(far, w, h, cols=2, rows=4, case=0.12, key=TAN, sill=TAN, trim=TRIM, arch=False, top=0.0, glass='pane', lean=False,
           leaves=(1,), frame=None):
    """Multi-pane window. top = rise of a curved head; arch = blind brick arch above.
    lean = flat frame, for buildings with hundreds of plain windows.
    leaves = relative widths of sashes set side by side (cols counts per sash); frame = color of the outer casing
    when it differs from the sashes."""
    b = kit.Builder(f'win_{round(w * 100)}x{round(h * 100)}_{cols}x{rows}{"a" if arch else ""}{"c" if top else ""}{len(leaves) if len(leaves) > 1 else ""}', far)
    M, hw = Matrix(), w / 2
    # curved head: circle through both jambs with the given rise
    R = (hw * hw + top * top) / (2 * top) if top else 0
    head = lambda x, e=0.0: h - top + math.sqrt(max(0, (R + e) ** 2 - x * x)) - (R - top) if top else h + e
    n = (6 if far else 12) if top else 1

    def outline(e, y):  # opening grown by e, as one polygon
        xs = [(hw + e) * (1 - 2 * i / n) for i in range(n + 1)]
        return [(-hw - e, y, -e), (hw + e, y, -e)] + [(x, y, head(x, e)) for x in xs]
    cuts = [-hw + w * sum(leaves[:i]) / sum(leaves) for i in range(len(leaves) + 1)]
    upright = lambda x, r, y: b.quad(M, [(x - r, y, 0), (x + r, y, 0), (x + r, y, h), (x - r, y, h)], trim)
    if far:
        b.quad(M, outline(case, -0.07), frame or trim)
        if frame:
            b.quad(M, outline(0.02, -0.1), trim)
        b.quad(M, outline(-0.04, -0.13), PAL['window'], glass)
        for x in cuts[1:-1]:
            upright(x, 0.08, -0.16)
        return b
    if lean:
        b.quad(M, outline(case, -0.04), trim)
        b.quad(M, outline(0, -0.06), PAL['window'], glass)
        b.box(M, -hw - case - 0.05, hw + case + 0.05, -0.14, 0, -case - 0.08, -case, sill, 'YxX')
        for i in range(1, cols):
            x = -hw + w * i / cols
            b.quad(M, [(x - 0.03, -0.08, 0), (x + 0.03, -0.08, 0), (x + 0.03, -0.08, h), (x - 0.03, -0.08, h)], trim)
        return b
    b.quad(M, outline(0, -0.02), PAL['window'], glass)
    jamb = head(hw) if top else h
    b.box(M, -hw - case, -hw, -0.10, 0, 0, jamb, frame or trim, 'YzZ')
    b.box(M, hw, hw + case, -0.10, 0, 0, jamb, frame or trim, 'YzZ')
    if top:
        a = math.asin(min(1, hw / R))
        kit.ring_sector(b, at(z=h - R), R, R + case, math.pi / 2 - a, math.pi / 2 + a, -0.10, 0, trim, 12)
    else:
        b.box(M, -hw - case, hw + case, -0.10, 0, h, h + case, frame or trim, 'Y')
    b.box(M, -hw - case - 0.06, hw + case + 0.06, -0.16, 0, -0.13, 0, sill, 'Y')
    bar = 0.05
    for x0, x1 in zip(cuts, cuts[1:]):
        for i in range(1, cols):
            x = x0 + (x1 - x0) * i / cols
            b.quad(M, [(x - bar / 2, -0.045, 0), (x + bar / 2, -0.045, 0), (x + bar / 2, -0.045, head(x)), (x - bar / 2, -0.045, head(x))], trim)
    for x in cuts[1:-1]:
        upright(x, 0.07 if frame else 0.11, -0.08)
    if frame:  # sash edges inside the dark casing
        for s in (-1, 1):
            upright(s * (hw - 0.03), 0.03, -0.055)
            z = h / 2 + s * (h / 2 - 0.03)
            b.quad(M, [(-hw, -0.055, z - 0.03), (hw, -0.055, z - 0.03), (hw, -0.055, z + 0.03), (-hw, -0.055, z + 0.03)], trim)
    for j in range(1, rows):
        z, t = h * j / rows, bar * (1.6 if j * 2 == rows else 1) / 2  # thicker meeting rail
        if top and z > jamb:
            continue
        b.quad(M, [(-hw, -0.05, z - t), (hw, -0.05, z - t), (hw, -0.05, z + t), (-hw, -0.05, z + t)], trim)
    if key:
        z = h + case
        b.add([(x, y, zz) for y in (-0.14, 0) for x, zz in ((-0.1, z - case), (0.1, z - case), (0.15, z + 0.2), (-0.15, z + 0.2))],
              [[0, 1, 2, 3], [1, 5, 6, 2], [3, 2, 6, 7], [4, 0, 3, 7]], key)
    if arch:
        r = hw + case
        kit.ring_sector(b, at(z=h + case + 0.05), r, r + 0.24, 0, math.pi, -0.05, 0, PAL['brickDark'], 10)
        b.box(at(z=h + case + 0.05), -0.12, 0.12, -0.1, 0, r - 0.02, r + 0.34, TAN, 'Y')
    return b


# ---------------------------------------------------------------------------

class Tier:
    def __init__(self, poly, z1, z0, opt):
        self.poly, self.z1, self.z0, self.opt = poly, z1, z0, opt
        self.edges = list(zip(poly, poly[1:] + poly[:1]))


class Roof:
    """What dormers and chimneys need to know about a finished roof."""

    def __init__(self, R, hl, hw, z, prof):
        self.R, self.hl, self.hw, self.z, self.prof = R, hl, hw, z, prof

    def height(self, v):
        for (v0, z0), (v1, z1) in zip(self.prof, self.prof[1:]):
            if v0 <= v <= v1:
                return self.z + z0 + (z1 - z0) * (v - v0) / (v1 - v0)
        return self.z


class House:
    """One building. Local frame: x to the right as you face the front, y into the building,
    origin at the middle of the front edge of the footprint's bounding box, z up."""

    def __init__(self, way, front, far=False):
        """front = compass bearing the front facade looks toward."""
        self.way, self.far = way, far
        if str(way).startswith('extra-'):
            _, num, i = way.split('-')
            x = next(e for e in campus_data.meta()['extraBuildings'] if e['num'] == num)
            self.info, self.map = {**x, 'name': f"{x['name']} {int(i) + 1}"}, wing(x['hub'], x['wings'][int(i)])
        else:
            self.info, self.map = campus_data.meta()['buildings'].get(str(way), {}), campus_data.footprint(way)
        a0, want = dominant_angle(self.map), math.radians(180 - front)
        angle = min((a0 + k * math.pi / 2 for k in range(4)), key=lambda a: abs(math.remainder(a - want, 2 * math.pi)))
        turn = Matrix.Rotation(-angle, 4, 'Z')
        q = [turn @ Vector((*p, 0)) for p in self.map]
        cx, y0 = (min(p.x for p in q) + max(p.x for p in q)) / 2, min(p.y for p in q)
        self.world = turn.inverted() @ at(cx, y0)
        self.inv = self.world.inverted()
        self.fp = [self.local(p) for p in self.map]
        self.b = kit.Builder('model', far)
        self.parts, self.tiers, self.ghosts, self.lights, self.solids = {}, [], [], [], []
        self.walls = None  # outline that stops the player, where it differs from the footprint
        self.top = 0

    def local(self, p):
        return tuple((self.inv @ Vector((*p, 0)))[:2])

    def win(self, **k):
        """Registers a window part and returns its key."""
        key = 'win ' + ' '.join(f'{a}={k[a]}' for a in sorted(k))
        if key not in self.parts:
            self.parts[key] = window(self.far, **k)
            self.parts[key].size = (k['w'], k['h'])
        return key

    def nodes(self, *ids):
        return [self.fp[i] for i in ids]

    # ---- walls ----------------------------------------------------------

    def tier(self, poly, z1, z0=0.0, wall=BRICK, rows=(), bay=3.0, edges=None, top='cornice', base=GRANITE, belts=(),
             quoins=(), doors=(), margin=1.1, light=0.3, trim=TRIM, deck=None):
        """Walls from z0 to z1 along an outline.
        rows   [(sill height, window key)] repeated every `bay` metres
        edges  {edge index: dict(xs, rows, bay) or None for a blank wall}
        doors  [(x, y, function(builder, frame), half width, height)], put on the nearest wall
        quoins corners (indices) that get tan corner blocks
        deck   color of the flat roof behind a coping"""
        poly = poly if len(poly) != 4 or not isinstance(poly[0], (int, float)) else rect(*poly)
        t = Tier(poly, z1, z0, dict(wall=wall, rows=rows, bay=bay, edges=edges or {}, top=top, base=base, belts=belts,
                                    quoins=quoins, doors=doors, margin=margin, light=light, trim=trim, deck=deck))
        self.tiers.append(t)
        self.top = max(self.top, z1)
        return t

    def ghost(self, poly, z1):
        """A neighbour that is built elsewhere but hides parts of this building."""
        self.ghosts.append(Tier(poly, z1, 0, {}))

    def sub(self, *ids):
        """Frame and rectangle around footprint corners of a wing that stands at an angle."""
        q = self.nodes(*ids)
        a, c = max(zip(q, q[1:] + q[:1]), key=lambda e: math.dist(*e))
        F = Matrix.Rotation(math.atan2(c[1] - a[1], c[0] - a[0]), 4, 'Z')
        v = [F.inverted() @ Vector((*p, 0)) for p in q]
        return F, (min(p.x for p in v), max(p.x for p in v), min(p.y for p in v), max(p.y for p in v))

    def covered(self, t, p, z0, z1):
        """Is this point buried in another tier over the whole height range?"""
        return any(o is not t and o.z0 <= z0 + 0.1 and o.z1 >= z1 - 0.25 and inside(p, o.poly) for o in self.tiers + self.ghosts)

    def touches(self, t, p, z0, z1):
        return any(o is not t and o.z0 < z1 and o.z1 > z0 and inside(p, o.poly) for o in self.tiers + self.ghosts)

    def exposed(self, t, i, z0=None, z1=None):
        """Parts [(x0, x1)] of a wall that are not buried in another tier."""
        p, q = t.edges[i]
        M, L = kit.frame(p, q), math.dist(p, q)
        z0, z1 = t.z0 if z0 is None else z0, t.z1 if z1 is None else z1
        n = max(2, math.ceil(L / 0.1))
        out, start = [], None
        for k in range(n + 1):
            x = min(max(L * k / n, 0.02), L - 0.02)
            free = not self.covered(t, tuple((M @ Vector((x, -0.12, 0)))[:2]), z0, z1)
            if free and start is None:
                start = L * k / n
            if start is not None and (not free or k == n):
                if L * k / n - start > 0.12:
                    out.append((start, L * k / n))
                start = None
        return out

    def runs(self, t, z0, z1):
        """Exposed outline as [(points, closed)] for mouldings."""
        E = [self.exposed(t, i, z0, z1) for i in range(len(t.edges))]
        L = [math.dist(*e) for e in t.edges]
        if all(len(s) == 1 and s[0][0] < 0.01 and s[0][1] > l - 0.01 for s, l in zip(E, L)):
            return [(t.poly, True)]
        pt = lambda i, x: tuple(a + (b - a) * x / L[i] for a, b in zip(*t.edges[i]))
        out = []
        for i, segs in enumerate(E):
            for x0, x1 in segs:
                if out and x0 < 0.01 and out[-1][1] == i - 1:
                    out[-1][0].append(pt(i, x1))
                else:
                    out.append([[pt(i, x0), pt(i, x1)], -1])
                out[-1][1] = i if x1 > L[i] - 0.01 else -1
        if len(out) > 1 and out[-1][1] == len(E) - 1 and math.dist(out[-1][0][-1], out[0][0][0]) < 0.01:
            out[0][0][:0] = out.pop()[0][:-1]
        return [(pts, False) for pts, _ in out]

    def moulding(self, t, profile, color=TRIM, z0=None):
        for pts, closed in self.runs(t, t.z1 - 0.6 if z0 is None else z0, t.z1):
            self.b.sweep(pts, profile, color, closed)

    def finish_tier(self, t):
        b, o, far = self.b, t.opt, self.far
        mat, color, uv = o['wall']
        near = {}
        for x, y, make, hw, h in o['doors']:
            i = min(range(len(t.edges)), key=lambda i: seg_distance((x, y), *t.edges[i]))
            (px, py), (qx, qy) = t.edges[i]
            near.setdefault(i, []).append((((x - px) * (qx - px) + (y - py) * (qy - py)) / math.dist(*t.edges[i]), make, hw, h))
        for i, (p, q) in enumerate(t.edges):
            M, L = kit.frame(p, q), math.dist(p, q)
            segs = self.exposed(t, i)
            mat, color, uv = (o['edges'].get(i) or {}).get('wall', o['wall'])
            for x0, x1 in segs:
                b.wall(M, x0, x1, t.z0, t.z1, color, mat, 14 if far else 2.2, uv)
                if o['base'] and t.z0 == 0 and (not far or o['base'] != GRANITE):  # a colored foot also shows from afar
                    b.box(M, x0 - 0.05, x1 + 0.05, -0.06, 0, 0, 0.42, o['base'], 'zY')
                k = max(1, round((x1 - x0) / 8))
                if o['light']:
                    self.lights += [(tuple(M @ Vector((x0 + (x1 - x0) * (j + 0.5) / k, -4.5, 2.4 + t.z0))), o['light'], 4.5) for j in range(k)]
            if not segs:
                continue
            for x, make, hw, h in near.get(i, ()):
                make(b, M @ at(x, 0, t.z0))
                self.lights.append((tuple(M @ Vector((x, -1.6, t.z0 + 2.6))), 0.55, 2.2))
            e = o['edges'].get(i, {})
            if e is None:
                continue
            rows, bay = e.get('rows', o['rows']), e.get('bay', o['bay'])
            for z, key in rows:
                w, h = self.parts[key].size
                k = int((L - 2 * o['margin'] + bay * 0.55) / bay) if L > w + 0.7 else 0
                xs = e['xs'] if 'xs' in e else [L * (j + 0.5) / k for j in range(k)]
                for x in xs:
                    if any(abs(x - dx) < hw + w / 2 + 0.1 and z - t.z0 < dh for dx, _, hw, dh in near.get(i, ())):
                        continue
                    if any(self.touches(t, tuple((M @ Vector((x + s * (w / 2 + 0.15), -0.2, 0)))[:2]), z, z + h + 0.2) for s in (-1, 0, 1)):
                        continue
                    b.place(key, M @ at(x, 0, z))
        if not far:
            for i in o['quoins']:
                self.quoin(t.edges[i - 1], t.edges[i], t.z0 + 0.45, t.z1 - 0.65)
        z = t.z1
        for zb in o['belts']:
            self.moulding(t, [(0, zb), (0.06, zb), (0.06, zb + 0.2), (0, zb + 0.22)], TAN if mat == 'brick' else o['trim'], z0=zb)
        if o['top'] == 'cornice':
            self.moulding(t, [(0, z - 0.52), (0.1, z - 0.5), (0.4, z - 0.1), (0.42, z + 0.03), (0, z + 0.05)] if far else
                          [(0, z - 0.6), (0.05, z - 0.6), (0.05, z - 0.3), (0.1, z - 0.26), (0.34, z - 0.12), (0.42, z - 0.1), (0.42, z + 0.03), (0, z + 0.05)], o['trim'])
        elif o['top'] == 'coping':  # parapet: the deck sits a little below it
            self.moulding(t, [(0, z - 0.3), (0.1, z - 0.26), (0.1, z), (-0.28, z), (-0.28, z - 0.45)], o['trim'], z0=z - 0.2)
            self.deck(t.poly, z - 0.4, o['deck'])

    def quoin(self, e0, e1, z0, z1):
        """Alternating tan blocks wrapped round the corner between two walls."""
        M, L = kit.frame(*e1), 0.42
        n = int((z1 - z0) / L)
        for i in range(n):
            x, y = (0.62, 0.36) if i % 2 else (0.36, 0.62)
            z = z0 + i * (z1 - z0) / n
            self.b.box(M, -0.045, x, -0.045, y, z, z + L - 0.06, TAN, 'zZXY')

    def deck(self, poly, z, color=None):
        """Flat roof or floor over any outline."""
        v = [Vector((*p, z)) for p in poly]
        for t in tessellate_polygon([v]):
            c = [tuple(v[k]) for k in t]
            up = (Vector(c[1]) - Vector(c[0])).cross(Vector(c[2]) - Vector(c[0])).z > 0
            self.b.quad(None, c if up else c[::-1], (*(color or PAL['roofFlat']), 0.94))

    # ---- roofs ----------------------------------------------------------

    def roof(self, r, z, prof, axis='x', ends=(True, True), wall=BRICK, over=0.5, gable_over=0.3, color=None, trim=TRIM, seam=False, F=None, high=None,
             flat=None, soffit=None, foot=None):
        """Roof with a constant cross-section over a rectangle.
        axis  ridge direction; along 'x' the slopes face front and back
        prof  function(half span including the overhang) -> [(v, rise)] from eave to eave
        ends  which gable ends are open walls (first = low x, or low y for axis 'y')
        F     sub-frame for rectangles at an angle
        high  finish of the wall under the high side of a shed roof, if not `wall`
        flat  color of level parts of the profile; soffit  color of the underside of both eaves
        foot  height where the walls below stop, if the eaves hang lower; the gables are then split into strips,
        so their baked light joins that of the wall"""
        x0, x1, y0, y1 = r
        b, far = self.b, self.far
        hl, hw = ((x1 - x0) / 2, (y1 - y0) / 2)[::1 if axis == 'x' else -1]
        R = (F or Matrix()) @ at((x0 + x1) / 2, (y0 + y1) / 2) @ Matrix.Rotation(0 if axis == 'x' else math.pi / 2, 4, 'Z')
        P = prof(hw + over)
        roof = Roof(R, hl, hw, z, P)
        self.top = max(self.top, z + max(p[1] for p in P))
        u0, u1 = (s * (hl + (gable_over if e else 0)) for s, e in zip((-1, 1), ends))
        g = lambda u, v, zz: tuple(R @ Vector((u, v, zz)))
        n = 1 if far else max(1, round((u1 - u0) / 3.2))
        for (v0, h0), (v1, h1) in zip(P, P[1:]):
            for i in range(n):
                a, c = u0 + (u1 - u0) * i / n, u0 + (u1 - u0) * (i + 1) / n
                b.slope([g(a, v0, z + h0), g(c, v0, z + h0), g(c, v1, z + h1), g(a, v1, z + h1)], flat if flat and abs(h1 - h0) < 0.01 else color, seam=seam)
        # dark edge under both eaves
        edge = shade(color or PAL['slate'], 0.7)
        for (v, h), s in ((P[0], 1), (P[-1], -1)):
            q = [g(u0, v, z + h - 0.12), g(u1, v, z + h - 0.12), g(u1, v, z + h), g(u0, v, z + h)]
            b.quad(None, q if s > 0 else q[::-1], edge)
            if soffit:
                q = [g(u0, -s * hw, z + h - 0.12), g(u1, -s * hw, z + h - 0.12), g(u1, v, z + h - 0.12), g(u0, v, z + h - 0.12)]
                b.quad(None, q if s > 0 else q[::-1], soffit)
        if not far:
            for (_, a), (v, h), (_, c) in zip(P, P[1:], P[2:]):
                if h > a and h > c:
                    kit.ridge_cap(b, g(u0, v, z + h + 0.01), g(u1, v, z + h + 0.01))
        for s, open_end in zip((-1, 1), ends):
            if not open_end:
                continue
            if wall:
                mat, col, uv = wall
                v = [p for p in P if -hw < p[0] < hw]
                line = [(-hw, roof.height(-hw) - z)] + v + [(hw, roof.height(hw) - z)]
                M = R @ kit.frame((hl, -hw), (hl, hw)) if s > 0 else R @ kit.frame((-hl, hw), (-hl, -hw))
                pts = [(0, 0, z), (2 * hw, 0, z)] + [((hw - p[0]) if s < 0 else (p[0] + hw), 0, z + p[1] - 0.02) for p in (line[::-1] if s > 0 else line)]
                k = kit.TEX_SIZE.get(mat, 1)
                if foot is not None:
                    top = pts[2:][::-1]  # left to right
                    n = 2 if far else 3
                    line = [tuple(p[i] + (q[i] - p[i]) * j / n for i in range(3)) for p, q in zip(top, top[1:]) for j in range(n)] + [top[-1]]
                    for p, q in zip(line, line[1:]):
                        s4 = [(p[0], 0, foot), (q[0], 0, foot), q, p]
                        b.add(s4, [[0, 1, 2, 3]], col, mat, M, [[(v[0] / k * uv[0] + 0.3, v[2] / k * uv[1]) for v in s4]])
                else:
                    b.add(pts, [list(range(len(pts)))], col, mat, M, [[(p[0] / k * uv[0] + 0.3, p[2] / k * uv[1]) for p in pts]])
                for w, e in ((-hw, (-hl, hl)), (hw, (hl, -hl))):  # wall under the high side of a shed roof
                    rise = roof.height(w) - z
                    if s > 0 and rise > 0.6:
                        m, c, scale = high or wall
                        b.wall(R @ kit.frame((e[0], w), (e[1], w)), 0, 2 * hl, z, z + rise - 0.02, c, m, 14 if far else 2.2, scale)
            # rake board and its underside
            u, ui = s * (hl + gable_over), s * hl
            for (v0, h0), (v1, h1) in zip(P, P[1:]):
                d = 0.3
                q = [g(u, v0, z + h0 - d), g(u, v1, z + h1 - d), g(u, v1, z + h1 + 0.02), g(u, v0, z + h0 + 0.02)]
                b.quad(None, q if s > 0 else q[::-1], trim)
                if not far:
                    q = [g(ui, v0, z + h0 - d), g(ui, v1, z + h1 - d), g(u, v1, z + h1 - d), g(u, v0, z + h0 - d)]
                    b.quad(None, q if s > 0 else q[::-1], trim)
        return roof

    def hip(self, r, z, pitch, rise=99, over=0.5):
        x0, x1, y0, y1 = r[0] - over, r[1] + over, r[2] - over, r[3] + over
        if not self.far:
            self.top = max(self.top, kit.hip_roof(self.b, x0, x1, y0, y1, z, pitch, rise))
            return
        w = min(x1 - x0, y1 - y0) / 2
        i = min(w, rise / pitch)
        h = z + i * pitch
        self.top = max(self.top, h)
        e, t = [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], [(x0 + i, y0 + i, h), (x1 - i, y0 + i, h), (x1 - i, y1 - i, h), (x0 + i, y1 - i, h)]
        for k in range(4):
            q = [e[k], e[(k + 1) % 4], t[(k + 1) % 4], t[k]]
            self.b.slope(q[:3] if math.dist(q[2], q[3]) < 1e-3 else q)
        if i < w - 1e-3:
            self.b.slope(t, PAL['shingle'])

    def gable_window(self, roof, end, z, key, us=(0,)):
        """Windows in a gable end; end = -1 / +1, us = positions from the middle."""
        M = roof.R @ (at(roof.hl, 0) @ Matrix.Rotation(math.pi / 2, 4, 'Z') if end > 0 else at(-roof.hl, 0) @ Matrix.Rotation(-math.pi / 2, 4, 'Z'))
        for u in us:
            self.b.place(key, M @ at(u, 0, z))

    def dormers(self, roof, side, us, kind='hip', inset=0.9, w=1.35, h=1.55, wall=None, sash=None, trim=TRIM, cap=None, eave=0.16):
        """Dormers on one slope. side -1 = low v (the front, for axis 'x'); us = ridge-wise positions.
        kind 'shed' falls forward from the slope above. wall = finish of the cheeks, sash = window key,
        trim = color of the face, cap = roof color, eave = how far the roof stands out"""
        b = self.b
        v = side * (roof.hw - inset)
        z = roof.height(v)
        sash = sash or self.win(w=0.85, h=1.2, cols=2, rows=4, key=None, sill=TRIM, case=0.1)
        rise = {'hip': 0.45, 'gable': w * 0.42, 'arc': 0.4, 'flat': 0.12, 'shed': 0.45}[kind]
        depth = 0.3
        while depth < roof.hw and roof.height(v - side * depth) < z + h + rise + 0.1:
            depth += 0.1
        hw, o = w / 2, eave
        for u in us:
            M = roof.R @ at(u, v, z) @ Matrix.Rotation(0 if side < 0 else math.pi, 4, 'Z')
            cheek = wall[1] if wall else TRIM
            if kind == 'shed':
                mat, _, uv = wall or ('paint', TRIM, (1, 1))
                k = kit.TEX_SIZE.get(mat, 1)
                for s in (-1, 1):
                    q = [(s * hw, 0, -0.5), (s * hw, 0, h), (s * hw, depth, h + rise), (s * hw, depth, -0.5)][::-s]
                    b.quad(M, q, cheek, mat, [(kit.SIDING_U if not uv[0] else p[1] / k * uv[0], p[2] / k * uv[1]) for p in q])
            else:
                b.box(M, -hw, hw, 0, depth, -0.5, h, cheek, 'zZYy')
            b.quad(M, [(-hw, 0, -0.5), (hw, 0, -0.5), (hw, 0, h), (-hw, 0, h)], trim)
            b.place(sash, M @ at(0, 0, 0.2))
            W, y0 = hw + o, -0.2
            up = lambda q: [tuple(M @ Vector(p)) for p in q]
            if kind == 'shed':
                fall = rise * y0 / depth
                b.slope(up([(-W, y0, h + fall + 0.08), (W, y0, h + fall + 0.08), (W, depth, h + rise + 0.08), (-W, depth, h + rise + 0.08)]), cap)
                b.quad(M, [(-W, y0, h + fall - 0.1), (W, y0, h + fall - 0.1), (W, y0, h + fall + 0.08), (-W, y0, h + fall + 0.08)], trim)
                for s in () if self.far else (-1, 1):  # white edge down the side of the roof
                    q = [(s * W, y0, h + fall - 0.1), (s * W, depth, h + rise - 0.1), (s * W, depth, h + rise + 0.08), (s * W, y0, h + fall + 0.08)]
                    b.quad(M, q[::s], trim)
            elif self.far:  # two slopes are enough at a distance
                for q in ([(-W, y0, h), (0, y0, h + rise), (0, depth, h + rise), (-W, depth, h)], [(0, y0, h + rise), (W, y0, h), (W, depth, h), (0, depth, h + rise)]):
                    b.slope(up([q[0], q[1], q[2], q[3]]), cap)
                b.quad(M, [(-W, y0, h), (W, y0, h), (0, y0, h + rise)], trim)
            elif kind == 'hip':
                R = [(-W, y0, h), (W, y0, h), (0.25, 0.6, h + rise), (-0.25, 0.6, h + rise)]
                b.slope(up(R))
                b.slope(up([(W, y0, h), (W, depth, h), (0.25, depth, h + rise), (0.25, 0.6, h + rise)]))
                b.slope(up([(-W, depth, h), (-W, y0, h), (-0.25, 0.6, h + rise), (-0.25, depth, h + rise)]))
                b.slope(up([(-0.25, 0.6, h + rise), (0.25, 0.6, h + rise), (0.25, depth, h + rise), (-0.25, depth, h + rise)]))
            else:
                n = {'gable': 2, 'arc': 6, 'flat': 1}[kind]
                arc = lambda x: rise * (1 - abs(x) / W if kind == 'gable' else math.sqrt(max(0, 1 - (x / W) ** 2)) if kind == 'arc' else 1)
                xs = [-W + 2 * W * i / n for i in range(n + 1)]
                for xa, xb in zip(xs, xs[1:]):
                    b.slope(up([(xa, y0, h + arc(xa) + 0.08), (xb, y0, h + arc(xb) + 0.08), (xb, depth, h + arc(xb) + 0.08), (xa, depth, h + arc(xa) + 0.08)]), cap)
                    b.quad(M, [(xa, y0, h + arc(xa) - 0.06), (xb, y0, h + arc(xb) - 0.06), (xb, y0, h + arc(xb) + 0.08), (xa, y0, h + arc(xa) + 0.08)], trim)
                b.quad(M, [(-W, -0.02, h - 0.05), (W, -0.02, h - 0.05)] + [(x, -0.02, h + arc(x)) for x in xs[::-1]], trim)
            if not self.far:
                b.box(M, -W, W, y0, 0, h - 0.12, h, trim, 'YZ')

    def chimney(self, x, y, z0, z1, w=1.7, d=1.0, F=None, color=None):
        M = (F or Matrix()) @ at(x, y)
        self.top = max(self.top, z1)
        if color:  # painted stack
            self.b.box(M, -w / 2, w / 2, -d / 2, d / 2, z0, z1, color, 'zZ')
            self.b.box(M, -w / 2 - 0.1, w / 2 + 0.1, -d / 2 - 0.1, d / 2 + 0.1, z1 - 0.2, z1 + 0.05, GRANITE)
            return
        if not self.far:
            return kit.chimney(self.b, M, z0, z1, w, d)
        c = rect(-w / 2, w / 2, -d / 2, d / 2)
        for i in range(4):
            self.b.wall(M @ kit.frame(c[i], c[(i + 1) % 4]), 0, math.dist(c[i], c[(i + 1) % 4]), z0, z1, cell=9)
        self.b.box(M, -w / 2 - 0.08, w / 2 + 0.08, -d / 2 - 0.08, d / 2 + 0.08, z1 - 0.2, z1 + 0.1, TAN, 'z')

    # ---- output ---------------------------------------------------------

    def build(self, slug):
        """Bakes and writes one GLB; returns its triangle count."""
        for t in self.tiers:
            self.finish_tier(t)
        kit.reset()
        name = slug + ('-far' if self.far else '')
        self.b.name = name
        root = bpy.data.objects.new(name, None)
        root.matrix_world = self.world
        bpy.context.scene.collection.objects.link(root)
        at_map = lambda p: [round(c, 2) for c in (self.world @ Vector((*p, 0)))[:2]]
        if self.walls:
            root['walls'] = json.dumps([at_map(p) for p in self.walls])
        if self.solids:  # obstacles outside the footprint, in map metres
            root['solid'] = json.dumps([{'pts': [at_map(p) for p in poly], 'h': z} for poly, z in self.solids])
        used = {i[0] for i in self.b.instances}
        kit.build_objects(self.b, kit.Baker([self.b], self.lights), {k: v for k, v in self.parts.items() if k in used}, root, 30 if self.far else 3.5)
        return kit.export(name, blend=not self.far and slug == 'park-manor-central')


def wing(hub, w):
    """Same outline as wingFootprint() in js/map/campus.js."""
    a = math.radians(w['angle'])
    dx, dy = math.cos(a), math.sin(a)
    h, back = w['width'] / 2, w['width'] * 0.4
    s, e = ((hub['x'] + dx * k, hub['y'] + dy * k) for k in (-back, w['length']))
    return [(s[0] - dy * h, s[1] + dx * h), (s[0] + dy * h, s[1] - dx * h), (e[0] + dy * h, e[1] - dx * h), (e[0] - dy * h, e[1] + dx * h)]


def manifest(entries):
    """Merges entries into georgian.json; locked, because several Blenders may run at once."""
    with open(os.path.join(campus_data.MODELS, 'georgian.json'), 'a+', encoding='utf-8') as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        f.seek(0)
        data = {**json.loads(f.read() or '{}'), **entries}
        f.seek(0)
        f.truncate()
        f.write('{\n' + ',\n'.join(f'  {json.dumps(k)}: {json.dumps(v)}' for k, v in sorted(data.items())) + '\n}\n')


def assemble(key):
    import halls
    way, front, spec = halls.HALLS[key]
    counts = []
    for far in (False, True):
        h = House(way, front, far)
        spec(h)
        name = h.info.get('name', key)
        slug = re.sub(r'[^a-z0-9]+', '-', name.split('/')[0].split('&')[0].lower()).strip('-')
        counts.append(h.build(slug))
    manifest({str(way): {'file': f'{slug}.glb', 'far': f'{slug}-far.glb', 'top': round(h.top, 1)}})
    kb = [os.path.getsize(os.path.join(campus_data.MODELS, f'{slug}{s}.glb')) // 1024 for s in ('', '-far')]
    print(f'HALL {key} {name}: near {counts[0]} tris {kb[0]} KB, far {counts[1]} tris {kb[1]} KB, top {h.top:.1f} m')


if __name__ == '__main__':
    import halls
    ids = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if not ids:
        raise SystemExit('usage: Blender -b --factory-startup -P assemble.py -- <map number> [...] | all')
    for key in halls.HALLS if ids == ['all'] else ids:
        assemble(key)
