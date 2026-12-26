"""Builds the modern campus buildings: photo-based descriptions -> near and far GLBs + modern.json.

    Blender -b --factory-startup -P assemble_modern.py -- [OSM way id ...] [--blend]

Without ids every building is built. Each function below describes one building as volumes
(kit_modern.Volume) cut from its map footprint: f[i] is footprint corner i in map metres.
Facts come from Building-refs/photos and the official map drawing; `provisional` marks
buildings nobody has photographed yet. Where a style differs from data/campus-meta.json the
photo wins; the difference is noted next to the entry in BUILDINGS.
"""
import json
import math
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Matrix, Vector

import campus_data
import kit
from kit import GRANITE, IRON, PAL, TRIM, at, shade
from kit_modern import (ALU, BRICK, DARK, FAR_STEP, SLATE, STONE, WOOD, Building, both, brick_wall, curtain, band, flat, gable,
                        glazing, hip, inside, lid, panel, plain, punched, ribbed, ring, sign, slab, spread, unit)

GREEN = PAL['babsonGreen']
MANIFEST = os.path.join(campus_data.MODELS, 'modern.json')
TAN_ROOF = PAL['shingle']   # aged slate and shingle
GREY_ROOF = PAL['granite']  # old gravel membranes


def pick(f, *ids):
    """Outline from footprint indices and/or (x, y) points."""
    return [f[i] if isinstance(i, int) else i for i in ids]


def turned(cx, cy, deg):
    """Local (x, y) of a rotated building frame -> map metres; box(x0, x1, y0, y1) -> outline."""
    a = math.radians(deg)
    p = lambda x, y: (cx + x * math.cos(a) - y * math.sin(a), cy + x * math.sin(a) + y * math.cos(a))
    return p, lambda x0, x1, y0, y1: [p(x0, y0), p(x1, y0), p(x1, y1), p(x0, y1)]


def dormers(K, p, q, z, n, w=1.3, h=1.5, back=0.5, depth=1.6, color=TRIM, margin=1.5):
    """Row of n flat-topped dormers above the wall p -> q (map metres)."""
    p, q = K.local([p, q])
    M, L = kit.frame(p, q), math.dist(p, q)
    for i in range(n):
        D = M @ at(margin + (L - 2 * margin) * (i + 0.5) / n, back, z)
        K.b.box(D, -w / 2 - 0.14, w / 2 + 0.14, 0, depth, -0.3, h + 0.12, color, 'zYZ')
        K.b.box(D, -w / 2 - 0.26, w / 2 + 0.26, -0.18, depth, h + 0.12, h + 0.26, SLATE, 'Y')
        if K.near:
            K.pane(D, -w / 2, w / 2, 0, h, -0.02)
            K.frame(D @ at(-w / 2, 0, 0), w, h, 2, 2, color, -0.02)
        else:
            K.pane(D, -w / 2, w / 2, 0, h, -FAR_STEP)


# ---------------------------------------------------------------------------
# 28 Horn Library complex: 2019 Commons in front, 1980s library, Babson, Gerber, Kriebel, Horn Computer Center

def arcade(bay=3.6, w=2.75, sill=0.5, spring=6.35, mid=3.3):
    """Two-storey brick arches with a white band at the upper floor."""
    def f(K, s):
        xs = spread(s, w, bay, 0.35)
        r = w / 2
        brick_wall(K, s, [(x - r, x + r, sill, spring + r, True) for x in xs])
        b, M = K.b, s.M
        for x in xs:
            lit = 0.05 + 0.3 * K.rnd.random()
            y = 0.16 if K.near else -2 * FAR_STEP
            glazing(K, M, x - r, x + r, sill, mid, 3, 2, lit=lit)
            panel(K, M, x - r, x + r, mid, mid + 0.45)
            glazing(K, M, x - r, x + r, mid + 0.45, spring, 3, 2, lit=lit)
            arc = [(x + r * math.cos(math.pi * i / 12), y, spring + r * math.sin(math.pi * i / 12)) for i in range(13)]
            b.quad(M, arc, PAL['window'], 'pane')
            if K.near:
                for e in (-r / 3, r / 3):
                    b.box(M, x + e - 0.03, x + e + 0.03, 0.1, 0.16, spring, spring + math.sqrt(r * r - e * e), TRIM, 'YzZ')
                kit.ring_sector(b, M @ at(x, 0, spring), r - 0.08, r, 0, math.pi, 0.08, 0.16, TRIM, 12)
                kit.ring_sector(b, M @ at(x, 0, spring), r, r + 0.42, 0, math.pi, -0.05, 0, shade(PAL['brickDark'], 0.9), 12)
                for e in (-1, 1):
                    b.box(M, x + e * (r + 0.21) - 0.22, x + e * (r + 0.21) + 0.22, -0.09, 0, spring - 0.42, spring + 0.02, STONE, 'Y')
    return f


def horn(K, f):
    # the older halls: brick with concrete floor bands, strip windows tucked under them
    def old(h, w=2.6):
        rows = [0.95 + 3.5 * i for i in range(int((h - 0.6) / 3.2))]
        return punched(rows, w, 1.55, 4.3, 0.7, 3, 1, ALU, bands=[(3.05 + 3.5 * i, 0.4, STONE) for i in range(len(rows) - 1)])
    roof = lambda n=0: flat(STONE, 0.85, GREY_ROOF, units=n)
    K.add(pick(f, 0, 1, 129, 130), 10.4, arcade(), {0: arcade(), 1: old(10.4), 2: arcade()}, roof=both(flat(STONE, 0.75, PAL['roofFlat'], units=2), commons_skylight))
    K.add(pick(f, 131, 132, 133, 134), 3.75, curtain([2.6], 1.3, lit=1), roof=slab(0.12, 0.3, TRIM), ghost=True,
          doors={1: [dict(x=2.75, w=2.0, h=2.5)]})
    K.add(pick(f, 56, 74, 75, 76, 127, 128, 129, 1, 2, 3, 4, 5, 6, 39, 40, 41, 42, 55), 11.2, old(11.2), roof=roof(3))
    K.add([(22, 262), (38, 262), (38, 276), (22, 276)], 13, curtain([], 1.6, ALU, lit=0.6), roof=flat(STONE, 0.8, GREY_ROOF, units=1))
    K.add(pick(f, *range(56, 75)), 9.6, old(9.6), roof=roof(2))
    K.add(pick(f, 55, *range(42, 55)), 8.2, old(8.2), roof=roof(2), color=shade(BRICK, 0.92))
    K.add(pick(f, *range(6, 40)), 9.6, old(9.6), roof=roof(3))
    K.add(pick(f, 76, 77, 78, 79, 125, 126, 127), 6.4, curtain([3.0, 3.6], 1.5, ALU, {2: STONE}), roof=flat(STONE, 0.5, GREY_ROOF))
    K.add(pick(f, *range(79, 90), *range(111, 126)), 9.2, old(9.2), roof=flat(STONE, 0.85, PAL['roofFlat'], units=3))
    K.add(pick(f, *range(89, 99), 109, 110, 111), 7.8, old(7.8), roof=roof(1))
    K.add(pick(f, *range(98, 110)), 6.2, old(6.2, 2.0), roof=roof(1), color=shade(BRICK, 0.95))


def commons_skylight(K, v, runs, dz):
    """Glass pyramid over the Commons atrium."""
    c = [sum(p[i] for p in v.pts) / 4 for i in (0, 1)]
    q = [tuple(c[i] + (p[i] - c[i]) * 0.3 for i in (0, 1)) for p in v.pts]
    z, top = v.h - 0.4, (*c, v.h + 1.9)
    for a, b in zip(q, q[1:] + q[:1]):
        M = kit.frame(a, b)
        K.b.box(M, 0, math.dist(a, b), 0, 0.1, 0, z + 0.75, TRIM, 'zY')
        K.b.add([(*a, z + 0.7), (*b, z + 0.7), top], [[0, 1, 2]], PAL['window'], 'glass')
        if K.near:
            kit.ridge_cap(K.b, (*a, z + 0.7), top, 0.07)


# ---------------------------------------------------------------------------
# 48 Blank Center with 47 Luksic Hall

def blank(K, f):
    sash = punched([0.9, 4.55, 7.85], 1.15, 1.7, 3.1, 0.9, 2, 2, bands=[(3.55, 0.45, STONE)], lintel=STONE)
    K.add(pick(f, 0, 1, 9, 29, 30), 10.3, sash, roof=gable(3.0, 0.55, TAN_ROOF, pick(f, 1, 9, 30, 0)))
    c, r = (69.7, 443.3), 6.9
    tower = ring(*c, r, 16, math.radians(146 - 11.25))
    tall = punched([4.75], 2.0, 4.7, 9, 0.3, 3, 5, bands=[(3.55, 0.45, STONE)])
    blind = plain([(3.55, 0.45, STONE)])
    K.add(tower, 10.9, blind, {i: tall for i in range(0, 16, 2)}, doors={0: [dict(x=1.33, w=1.9, h=2.6, canopy=SLATE, cd=1.6, text='ARTHUR M. BLANK CENTER', cw=2.2, th=0.2, tc=ALU)]})
    K.add(ring(*c, 4.7, 16, math.radians(146 - 11.25)), 13.3, drum_wall)
    K.extra = lambda: lantern(K, c)
    # lecture rooms: curved glass front under a white fascia
    K.add(pick(f, *range(30, 49)), 6.2, curtain([1.1, 3.3, 4.7], 1.5, TRIM, {4: TRIM}), roof=flat(TRIM, 0.5, units=2))
    K.add(pick(f, 9, 10, 11, 12, 13, 26, 27, 28, 29), 9.4, curtain([3.2, 3.8, 6.4, 7.0], 1.4, TRIM), roof=flat(TRIM, 0.4))
    # Luksic Hall: Georgian, slate roof with dormers, end chimneys
    lux = punched([0.95, 4.4], 1.15, 1.9, 3.1, 0.9, 3, 4, bands=[(3.45, 0.35, STONE)])
    a, b, c4, d = f[16], f[17], f[23], f[24]
    K.add(pick(f, 16, 17, 18, 22, 23, 24, 25, 15), 7.4, lux, roof=gable(5.0, 0.35, SLATE, [b, c4, d, a]))
    K.add(pick(f, 18, 19, 21, 22), 3.6, lambda K, s: panel(K, s.M, s.x0, s.x1, s.z0, s.z1, TRIM, 0.0), roof=flat(TRIM, 0.4), base=False,
          doors={1: [dict(x=0.98, w=1.3, h=2.5)]})
    K.add(pick(f, 13, 14, 15, 25, 26), 9.0, lux, roof=flat(STONE, 0.4, units=2))
    K.dorm = lambda: (dormers(K, b, c4, 8.0, 6), dormers(K, d, a, 8.0, 4), chimneys(K, a, b, c4, d))


def chimneys(K, a, b, c, d):
    """Two brick stacks on each gable end of Luksic Hall."""
    for p, q in ((a, b), (c, d)):
        (px, py), (qx, qy) = K.local([p, q])
        M, L = kit.frame((px, py), (qx, qy)), math.dist(p, q)
        for x in (L / 2 - 3.0, L / 2 + 3.0):
            S = M @ at(x, 0.75)
            if K.near:
                kit.chimney(K.b, S, 9.0, 13.3, 1.5, 0.95)
            else:
                K.b.box(S, -0.75, 0.75, -0.5, 0.5, 9.0, 13.4, PAL['brick'], 'z')


def drum_wall(K, s):
    """White metal drum: square windows on every other facet."""
    K.b.quad(s.M, [(s.x0, 0, s.z0), (s.x1, 0, s.z0), (s.x1, 0, s.z1), (s.x0, 0, s.z1)], TRIM)
    if s.edge % 2 == 0:
        m = (s.x0 + s.x1) / 2
        K.pane(s.M, m - 0.5, m + 0.5, s.z1 - 1.75, s.z1 - 0.6, -0.03 if K.near else -FAR_STEP)
        if K.near:
            K.frame(s.M @ at(m - 0.5, 0, s.z1 - 1.75), 1.0, 1.15, 1, 1, SLATE, -0.03)


def lantern(K, c):
    x, y = K.local([c])[0]
    M, n = at(x, y, 0), 24 if K.near else 12
    b = K.b
    b.revolve(M, [(6.9, 10.35), (7.25, 10.4), (7.25, 10.62), (7.6, 10.8), (7.6, 10.95), (4.6, 11.35)], TRIM, n)
    b.revolve(M, [(4.65, 13.05), (4.95, 13.1), (4.95, 13.32), (1.7, 14.1)], TAN_ROOF, n)
    for i in range(8):
        p, q = ((1.6 * math.cos(math.pi * k / 4) + x, 1.6 * math.sin(math.pi * k / 4) + y) for k in (i, i + 1))
        W = kit.frame(p, q)
        K.pane(W, 0, math.dist(p, q), 14.0, 16.4, 0, 'glass', 0.1)
        if K.near:
            b.box(W, -0.05, 0.05, -0.06, 0.05, 14.0, 16.4, TRIM, 'zZ')
            # posts leaning out to the disc
            A = Matrix.Rotation(math.pi * i / 4, 4, 'Z')
            v = [tuple((M @ A @ Vector(k))) for k in ((1.7, -.07, 14.05), (1.7, .07, 14.05), (2.6, .07, 16.45), (2.6, -.07, 16.45))]
            if i % 2 == 0:
                b.add(v, [[0, 1, 2, 3], [3, 2, 1, 0]], TRIM)
    b.revolve(M, [(0.01, 16.4), (2.9, 16.4), (3.0, 16.55), (3.0, 16.8), (0.0, 16.95)], TRIM, n)


# ---------------------------------------------------------------------------
# 30 Recreation and athletics: 2019 brick front on College Drive, pool, two gyms, oval Webster Center

def blind_arches(bay=5.2, w=2.7, arches=True, rows=((1.0, 3.5), (4.4, 6.9))):
    """Two stacked white windows with a white panel between, under a flush brick arch."""
    def f(K, s):
        xs = [x for x in spread(s, w, bay, 1.4)]
        lo, hi = rows[0][0], rows[-1][1]
        brick_wall(K, s, [(x - w / 2, x + w / 2, lo, hi, False) for x in xs if s.z0 < lo], z1=s.z1)
        if s.z0 >= lo:
            return
        for x in xs:
            for z0, z1 in rows:
                glazing(K, s.M, x - w / 2, x + w / 2, z0, z1, 4, 3, lit=0.1 + 0.6 * K.rnd.random())
            for (_, a), (b, _) in zip(rows, rows[1:]):
                panel(K, s.M, x - w / 2, x + w / 2, a, b)
            if K.near:
                K.b.box(s.M, x - w / 2 - 0.1, x + w / 2 + 0.1, -0.08, 0.02, lo - 0.2, lo, STONE, 'Y')
                if arches:
                    kit.ring_sector(K.b, s.M @ at(x, 0, hi - 0.1), w / 2 + 0.25, w / 2 + 0.55, 0, math.pi, -0.05, 0, shade(BRICK, 0.75), 12)
                    K.b.box(s.M, x - 0.2, x + 0.2, -0.1, 0, hi, hi + 0.6, STONE, 'Y')
        band(K, s, s.z1 - 1.0, 0.12, shade(BRICK, 0.7), 0.04)
    return f


def lgrac(K, f):
    red = shade(BRICK, 0.82)
    wide = blind_arches(5.4, 3.0, False, ((1.6, 7.4),))
    top = flat(STONE, 0.7, PAL['hvac'], units=4)
    # field house west of the entrance
    K.add([f[10], f[11], f[12], (-180.4, 352.5)], 10.0, wide, {1: plain([(9.0, .12, shade(BRICK, .7))])}, roof=top, color=red)
    # fitness wing east of it, arches in front
    K.add([(-171.0, 390.4), (-171.0, 352.3), f[17], (-151.0, 376), (-109.5, 376), f[4], f[5]], 10.0, wide, {6: blind_arches()}, roof=top, color=red)
    # white entrance tower and the glazed spine behind it
    K.add([(-180.2, 388.8), (-180.4, 352.5), (-171.0, 352.3), (-171.0, 388.8)], 10.9, plain(color=red), roof=flat(TRIM, 0.6, PAL['hvac']), color=red)
    K.add([f[7], f[8], f[9], f[10]], 13.2, tower_glass, base=False, color=TRIM,
          roof=both(flat(TRIM, 0.55), tower_cornice), doors={1: [dict(x=3.0, w=1.8, h=2.6), dict(x=6.1, w=1.8, h=2.6)]})
    K.add([f[14], f[15], f[16], f[13]], 9.6, tower_glass, base=False, color=TRIM, roof=flat(TRIM, 0.5))
    # Pepsico pavilion, pool with its gable roof, offices, link to the oval
    K.add([(-151.3, 376), f[18], (-119.4, 336.3), (-119.4, 376)], 12.0, plain([(11.0, .12, shade(BRICK, .7))]), roof=flat(STONE, 0.7, PAL['hvac'], units=3), color=red)
    K.add([(-119.4, 383.0), (-119.4, 336.0), f[53], (-92.0, 367.7), (-92.0, 382.6)], 7.0, punched([4.4], 2.4, 1.6, 4.4, 1, 3, 1), color=red,
          roof=gable(3.6, 0.4, TAN_ROOF, [(-119.4, 382.9), (-119.4, 336.0), (-92.3, 336.0), (-92.0, 382.7)]))
    K.add([f[55], f[0], f[1], f[2], f[3], (-92.0, 382.6)], 7.4, punched([1.0, 4.2], 1.8, 1.7, 4.2, 1.0, 3, 2), roof=flat(STONE, 0.6, PAL['hvac'], units=2), color=red)
    K.add([(-119.4, 336.3), *pick(f, 24, 25, 26, 27), (-117.2, 313), (-86.5, 313), *pick(f, 48, 49, 50, 51, 52), (-92.3, 336.1)], 6.2, curtain([2.9, 3.6], 1.7, ALU, {2: STONE}),
          roof=flat(STONE, 0.6, PAL['hvac'], units=2))
    K.add([f[20], f[21], f[22], f[23], f[24], (-119.4, 336.3)], 4.2, curtain([2.8], 1.6, ALU), roof=flat(STONE, 0.4, PAL['hvac']))
    # the oval: brick drum with a high strip of windows, raised metal roof over the court
    K.add(f[27:48], 8.6, punched([1.0, 5.2], 2.4, 1.6, 3.9, 0.8, 3, 1, ALU, bands=[(3.9, 0.35, STONE)]), roof=flat(STONE, 0.9, PAL['hvac'], units=3), color=red)
    K.add([(-117.0, 271.5), (-86.0, 271.3), (-85.8, 311.5), (-117.0, 311.7)], 12.6, ribbed(ALU), roof=flat(ALU, 0.5, PAL['roofFlat']), base=False)


def tower_glass(K, s):
    """White pilastered tower: glass door storey, projecting shelf, tall gridded window."""
    M, b = s.M, K.b
    m, L = (s.x0 + s.x1) / 2, s.x1 - s.x0
    b.wall(M, s.x0, s.x1, s.z0, s.z1, TRIM, mat='paint', cell=3)
    hw = min(L / 2 - 0.9, 3.3)
    if hw < 0.5:
        return
    y0 = -0.02 if K.near else -FAR_STEP
    n = max(1, round(hw * 2 / 1.1))
    top = s.z1 - 1.9
    spans = [(max(s.z0, 0) + 0.12, 3.3), (4.5, top)] if s.z0 < 3 else [(max(4.5, s.z0 + 0.4), top)]
    for z0, z1 in spans:
        rows = max(1, round((z1 - z0) / 1.5))
        for j in range(rows):
            for i in range(n):
                g = 0 if K.near else 0.07
                K.pane(M, m - hw + 2 * hw * i / n + g, m - hw + 2 * hw * (i + 1) / n - g, z0 + (z1 - z0) * j / rows + g, z0 + (z1 - z0) * (j + 1) / rows - g, y0, 'pane', 0.05 + 0.35 * K.rnd.random())
        if K.near:
            kit_frame(K, M @ at(m - hw, y0, z0), 2 * hw, z1 - z0, n, rows)
    if K.near:
        for x in (s.x0 + 0.3, s.x1 - 0.3):  # corner pilasters
            b.box(M, x - 0.3, x + 0.3, -0.1, 0, s.z0, s.z1 - 1.2, TRIM, 'YzZ')
        b.box(M, s.x0, s.x1, -0.08, 0, s.z1 - 1.45, s.z1 - 1.15, TRIM, 'Y')
    if s.z0 < 3:
        b.box(M, s.x0 - 0.7, s.x1 + 0.7, -0.75, 0, 3.55, 4.1, TRIM, 'Y')


def kit_frame(K, M, w, h, cols, rows, color=TRIM):
    K.frame(M, w, h, cols, rows, color, 0)


def tower_cornice(K, v, runs, dz):
    for pts, closed in runs:
        K.b.sweep(pts, [(0.06, v.h - 0.6), (0.2, v.h - 0.5), (0.45, v.h - 0.2), (0.5, v.h + 0.06), (-0.3, v.h + 0.08)], TRIM, closed)


# ---------------------------------------------------------------------------
# 46 Olin Hall

def piers(bay=3.9, pier=1.0, low=(0.7, 2.9), high=(4.4, 6.9), solid=False, cap=5.6):
    """Brick piers with stone caps and white brackets, broad windows between them."""
    def f(K, s):
        w = bay - pier
        xs = spread(s, w, bay, pier * 0.6)
        lo = high[0] if solid else low[0]
        ok = [x for x in xs if s.z0 < lo - 0.2]
        up = [x for x in xs if x not in ok and s.z0 < high[0] - 0.1]
        brick_wall(K, s, [(x - w / 2, x + w / 2, lo, high[1], False) for x in ok] + [(x - w / 2, x + w / 2, high[0], high[1], False) for x in up])
        for x in ok + up:
            a, c = x - w / 2, x + w / 2
            if not solid and x in ok:
                glazing(K, s.M, a, c, low[0], low[1], 3, 2)
                panel(K, s.M, a, c, low[1], high[0], ALU)
            glazing(K, s.M, a, c, high[0], high[1], 3, 2)
            if K.near:
                K.b.box(s.M, a - 0.05, c + 0.05, -0.07, 0.02, lo - 0.18, lo, STONE, 'Y')
        if solid:
            band(K, s, 2.9, 0.3, STONE, 0.04)
        if not (ok or up):
            return
        edges = sorted({round(x + e * bay / 2, 2) for x in ok + up for e in (-1, 1)})
        merged = [edges[0]]
        for e in edges[1:]:
            if e - merged[-1] > pier:
                merged.append(e)
        for x in merged:
            x = min(max(x, s.x0 + 0.35), s.x1 - 0.35)
            K.b.box(s.M, x - 0.36, x + 0.36, -0.09 if K.near else -FAR_STEP, 0, cap, high[1] + 0.1, STONE, 'Y')
            if K.near:  # bracket carrying the eaves
                z1, t = s.z1, 0.11
                v = [(x - t, -0.02, cap + 0.3), (x - t, -1.45, z1), (x - t, -0.02, z1), (x + t, -0.02, cap + 0.3), (x + t, -1.45, z1), (x + t, -0.02, z1)]
                K.b.add(v, [[0, 1, 2][::-1], [3, 4, 5], [0, 3, 4, 1][::-1]], TRIM, 'paint', s.M)
    return f


def olin(K, f):
    eaves = slab(1.55, 0.6, TRIM, TRIM, PAL['roofFlat'])
    pav = piers(solid=True)
    main = piers(low=(0.8, 3.3), high=(5.1, 7.9), cap=6.3)
    K.add([f[14], f[15], f[16], f[17]], 7.5, pav, roof=eaves)                         # entrance pavilion
    K.add([(-27.9, 446.8), f[19], f[21], f[22]], 8.9, main, roof=eaves)                # classroom wing
    K.add([f[7], f[8], (-50.2, 460.9), (-50.2, 477.0)], 7.5, piers(), roof=eaves)
    K.add([f[11], f[12], f[13], (-50.2, 435.0)], 7.5, piers(), roof=eaves)
    K.add([*pick(f, 28, 0, 1, 2, 3, 4, 5, 6), (-38, 472), (-6.7, 472)], 7.5, piers(), roof=slab(1.3, 0.5, TRIM))
    K.add([(-11.9, 472.4), (-11.9, 451.9), f[25], f[26]], 7.5, piers(), roof=eaves)
    # tall core: glazed entrance slot below, clerestory under the big flat roof
    core = curtain([3.1, 4.0, 6.6, 9.9, 11.7], 1.5, TRIM, {2: ALU, 4: TRIM}, kind='pane')
    K.add([(-50.2, 435.3), (-11.9, 435.3), (-11.9, 475.0), (-50.2, 475.0)], 12.6, core, roof=both(slab(1.7, 0.65, TRIM), olin_vault),
          doors={0: [dict(x=19.0, w=2.1, h=2.6, canopy=STONE, cd=2.0)]})
    K.extra = lambda: sign(K, kit.frame(*K.local([(-50.2, 435.3), (-11.9, 435.3)])) @ at(19.0, -0.1, 3.4), 'OLIN HALL', 0.38, IRON)


def olin_vault(K, v, runs, dz):
    """Barrel skylight along the middle of the roof."""
    x, y = K.local([(-31.0, 456.0)])[0]
    r, L, z, n = 4.2, 9.5, v.h + 0.6, 8
    arc = [(r * math.cos(math.pi * i / n), 0.62 * r * math.sin(math.pi * i / n)) for i in range(n + 1)]
    for (x0, z0), (x1, z1) in zip(arc, arc[1:]):
        K.b.quad(at(x, y, z), [(x0, -L, z0), (x0, L, z0), (x1, L, z1), (x1, -L, z1)], PAL['window'], 'glass')
    for s in (-1, 1):
        e = [(px, s * L, pz) for px, pz in arc]
        K.b.quad(at(x, y, z), e if s < 0 else e[::-1], TRIM)
    if K.near:
        for i in range(9):
            yy = -L + 2 * L * i / 8
            for (x0, z0), (x1, z1) in zip(arc, arc[1:]):
                K.b.quad(at(x, y, z), [(x0 * 1.02, yy - .08, z0 * 1.02), (x0 * 1.02, yy + .08, z0 * 1.02), (x1 * 1.02, yy + .08, z1 * 1.02), (x1 * 1.02, yy - .08, z1 * 1.02)], TRIM)


# ---------------------------------------------------------------------------
# 25 Reynolds and 26 Sorenson: twin glass pavilions joined by a copper bridge

PAVILION = curtain([2.9, 3.6, 5.9, 8.2], 1.55, TRIM, {2: TRIM}, lit=0.9)
CURVE = curtain([2.8, 5.0, 7.2], 1.45, TRIM, lit=0.92)


def pavilion_roof(K, v, runs, dz):
    """Low slate hip with a small louvred lantern."""
    hip(0.32, 0.55, TAN_ROOF)(K, v, runs, dz)
    c = [sum(p[i] for p in v.pts) / 4 for i in (0, 1)]
    w = min(math.dist(v.pts[0], v.pts[1]), math.dist(v.pts[1], v.pts[2])) / 2
    p, q = v.pts[0], v.pts[1]
    R = at(*c, v.h + 0.32 * w - 0.5) @ Matrix.Rotation(math.atan2(q[1] - p[1], q[0] - p[0]), 4, 'Z')
    K.b.box(R, -1.3, 1.3, -1.3, 1.3, 0, 1.5, TRIM, 'z')
    K.b.box(R, -1.55, 1.55, -1.55, 1.55, 1.5, 1.68, TRIM)
    if K.near:
        K.b.box(R, -1.33, 1.33, -1.33, 1.33, 0.75, 1.3, shade(SLATE, 0.7), 'zZ')


def reynolds(K, f):
    sash = punched([0.9, 4.6], 1.5, 1.9, 4.2, 1.0, 2, 3, bands=[(3.75, 0.3, STONE)])
    u = ((f[19][0] - f[20][0]) / 33.0, (f[19][1] - f[20][1]) / 33.0)
    go = lambda p, d: (p[0] + u[0] * d, p[1] + u[1] * d)
    pav = [f[2], go(f[2], 11.5), go(f[20], 11.5), f[20]]
    K.add(pav, 10.4, PAVILION, roof=pavilion_roof, doors={2: [dict(x=5.7, w=2.0, h=2.5, canopy=TRIM, cd=1.8, text='REYNOLDS CAMPUS CENTER', cw=2.4, th=0.22, tc=IRON)]})
    K.add([go(f[2], 11.5), f[17], f[18], f[19], go(f[20], 11.5)], 8.2, sash, roof=hip(0.3, 0.5, TAN_ROOF, [go(f[2], 11.5), go(f[2], 32.6), f[19], go(f[20], 11.5)]))
    K.add(pick(f, 3, 4, (190.6, 160.0), (195.0, 173.0), go(f[2], 11.5)), 7.6, CURVE, roof=flat(TRIM, 0.35, GREY_ROOF))
    K.add([(190.6, 160.0), *f[4:14], (183.2, 143.3)], 9.6, CURVE, roof=flat(TRIM, 0.35, GREY_ROOF))
    K.add([(190.6, 160.0), (183.2, 143.3), f[14], f[15], f[16], f[17], go(f[2], 11.5), (195.0, 173.0)], 9.0, sash, roof=flat(STONE, 0.4, GREY_ROOF, units=4))
    K.add([(192.0, 146.0), (204.5, 141.8), (208.5, 153.0), (196.0, 157.2)], 11.4, ribbed(PAL['hvac']), roof=flat(ALU, 0.3, GREY_ROOF), base=False)
    # copper-roofed bridge to Sorenson, high enough to walk under
    br = [(181.0, 193.3), (190.5, 190.0), (192.0, 194.1), (182.4, 197.5)]
    K.add(br, 8.4, bridge_wall, z0=3.6, roof=bridge_roof, base=False)


def bridge_wall(K, s):
    b, M = K.b, s.M
    y = 0.0
    n = 6 if K.near else 3
    for z0, z1, c in ((s.z0, 4.5, SLATE), (6.6, s.z1, SLATE)):
        b.quad(M, [(s.x0, y, z0), (s.x1, y, z0), (s.x1, y, z1), (s.x0, y, z1)], c)
    for i in range(n):
        K.pane(M, s.x0 + (s.x1 - s.x0) * i / n, s.x0 + (s.x1 - s.x0) * (i + 1) / n, 4.5, 6.6, y, 'glass', 0.3)
    if K.near:
        kit_frame(K, M @ at(s.x0, 0, 4.5), s.x1 - s.x0, 2.1, n, 2)
        for i in range(1, 14):
            x = s.x0 + (s.x1 - s.x0) * i / 14
            b.box(M, x - 0.03, x + 0.03, -0.05, 0, 6.6, s.z1, SLATE, 'YzZ')


def bridge_roof(K, v, runs, dz):
    lid(K, v.pts, v.h, SLATE)
    lid(K, v.pts, v.z0, TRIM, up=False)


def sorenson(K, f):
    v = f[9][0] - f[8][0], f[9][1] - f[8][1]
    L = math.hypot(*v)
    go = lambda p, d: (p[0] + v[0] / L * d, p[1] + v[1] / L * d)
    pav = [f[5], f[8], f[9], go(f[5], L)]
    K.add(pav, 10.4, PAVILION, roof=pavilion_roof, doors={1: [dict(x=4.6, w=2.0, h=2.5, canopy=TRIM, cd=1.8, text='SORENSON CENTER', cw=2.4, th=0.22, tc=IRON)]})
    sash = punched([0.9, 4.4], 1.4, 1.8, 4.6, 1.2, 2, 3, bands=[(3.6, 0.3, STONE)])
    t, box = turned(164.7, 193.8, -26.3)
    # theatre block, low glass link to the square pavilion, curved gallery
    K.add([f[23], f[24], f[25], t(2.7, 1.5), f[21], f[22]], 9.8, plain([(3.6, .3, STONE), (8.8, .12, shade(BRICK, .7))]), roof=flat(STONE, 0.5, GREY_ROOF, units=3))
    K.add([f[25], *f[26:30], *f[0:5], f[5], go(f[5], L), t(2.7, 1.5)], 8.0, CURVE, roof=flat(TRIM, 0.35, GREY_ROOF))
    K.add([f[21], t(2.7, 1.5), go(f[5], L), *f[10:15], f[18], f[19], f[20]], 7.0, curtain([2.9, 3.5], 1.5, TRIM, {2: TRIM}), roof=flat(TRIM, 0.35, GREY_ROOF))
    K.add([f[14], f[15], f[16], f[17]], 7.6, sash, roof=hip(0.42, 0.5, TAN_ROOF))


# ---------------------------------------------------------------------------
# 9 Hollister

def hollister(K, f):
    sash = punched([0.9, 4.3, 7.7], 2.6, 1.7, 4.4, 1.0, 4, 2, bands=[(3.55, 0.25, STONE), (10.0, 0.2, STONE)])
    K.add([(233.3, 173.9 - 4.0), f[11], f[12], f[13], f[14], f[15], f[16], (241.0, 178.2)], 11.0, sash, roof=flat(SLATE, 0.35, GREY_ROOF, units=5))
    ent = curtain([1.0, 2.9, 3.6, 4.6, 6.5], 1.35, TRIM, {0: BRICK, 3: SLATE, 4: TRIM, 6: TRIM}, kind='pane')
    t, box = turned(241.4, 171.9, 23.3)
    K.add([(248.5, 176.5), f[16], f[17], f[18]], 7.2, ent, roof=flat(SLATE, 0.5, GREY_ROOF),
          doors={2: [dict(x=5.6, w=2.0, h=2.4, canopy=SLATE, cd=1.4, text='HOLLISTER HALL', th=0.24, tc=ALU)]})
    K.add([t(5.6, 4.0), t(9.2, 4.0), f[18], f[19], f[20]], 13.0, slate_tower, roof=flat(SLATE, 0.8, GREY_ROOF), color=SLATE, base=False)  # slate chimney-like tower
    K.add([t(0.2, 5.0), t(5.6, 4.0), f[20], f[0], f[1], f[2]], 11.6, curtain([0.9, 3.4, 5.6, 6.2, 8.6], 1.25, TRIM, {0: BRICK, 4: TRIM}, lit=1), roof=flat(SLATE, 0.6, GREY_ROOF))
    K.add([f[9], (233.3, 169.9), (241.0, 178.2), *f[3:9]], 7.4, curtain([3.2, 4.0], 1.6, TRIM, {2: TRIM}, lit=0.95), roof=flat(SLATE, 0.45, GREY_ROOF))


def slate_tower(K, s):
    K.b.wall(s.M, s.x0, s.x1, s.z0, s.z1, shade(SLATE, 0.9), mat='slate', cell=3)
    if K.near and s.x1 - s.x0 > 1:
        for i in range(4):
            K.b.box(s.M, s.x0, s.x1, -0.08, 0, s.z1 - 1.9 + i * 0.28, s.z1 - 1.78 + i * 0.28, ALU, 'Y')


# ---------------------------------------------------------------------------
# 81 Mandell

def mandell(K, f):
    rows = [0.9 + 2.95 * i for i in range(5)]
    w = punched(rows, 1.2, 1.75, 3.0, 0.7, 1, 2, bands=[(3.3, 0.14, shade(BRICK, .75)), (12.4, 0.14, shade(BRICK, .75))], pair=0.25)
    stair = curtain([2.9, 3.8, 5.8, 6.7, 8.7, 9.6, 11.6, 12.5], 1.5, TRIM, {2: TRIM, 4: TRIM, 6: TRIM, 8: TRIM}, kind='pane', lit=0.9)
    K.add([*f[0:10], f[10], f[13], *f[14:19]], 15.0, w, {9: stair, 0: plain()}, roof=flat(TRIM, 0.35, units=5))
    K.add([f[10], f[11], f[12], f[13]], 15.6, w, roof=flat(TRIM, 0.35), doors={0: [dict(x=5.5, w=2.2, h=2.6, canopy=TRIM, cd=2.6)]})
    # white canopy on round columns over the terrace door
    K.add(pick(f, 18, 19, 20, 21, 22, 23, 24), 3.6, curtain([2.7], 1.6, TRIM, lit=1), roof=slab(0.7, 0.5, TRIM))


# ---------------------------------------------------------------------------
# 82 Park Manor West

def park_manor_west(K, f):
    sash = punched([0.95, 4.2, 7.4], 1.35, 1.85, 3.3, 1.2, 2, 2, bands=[(3.35, 0.3, STONE)], lintel=STONE)
    tall = punched([0.95, 4.2, 7.4, 10.7], 1.35, 1.85, 3.3, 1.2, 2, 2, bands=[(3.35, 0.3, STONE), (12.9, 0.25, STONE)], lintel=STONE)
    bay = curtain([3.1, 3.8, 6.4, 7.1, 9.8], 1.3, STONE, {2: STONE, 4: STONE}, kind='pane', lit=0.95)
    mans = lambda c: hip(2.6, 0.12, shade(SLATE, 0.9), c, 3.3, STONE, PAL['roofFlat'])
    t, box = turned(104.4, 372.5, 44.2)
    ends = 6.5
    A = box(-3, 47.4 - ends, -4.9, 7.6)       # quad north side
    B = box(-12.4, -0.8, -52.5 + ends, -4.9)  # quad west side
    K.add(box(-12.4, -3, -4.9, 7.6), 14.2, tall, roof=flat(STONE, 0.4, units=1))
    K.add(A, 10.2, sash, roof=mans(A))
    K.add(B, 10.2, sash, roof=mans([B[1], B[2], B[3], B[0]]))
    K.add(box(47.4 - ends, 47.4, -5.0, 7.6), 14.2, tall, roof=flat(STONE, 0.4, units=1))
    K.add(box(-12.5, -0.8, -52.5, -52.5 + ends), 14.2, tall, roof=flat(STONE, 0.4, units=1))
    # stone and glass stair bays on the quad
    K.add(box(8, 12, -5.5, -4.8), 12.6, bay, roof=flat(STONE, 0.4), doors={0: [dict(x=2.0, w=1.8, h=2.5, canopy=STONE)]})
    K.add(box(-0.9, -0.2, -27, -23), 12.6, bay, roof=flat(STONE, 0.4), doors={1: [dict(x=2.0, w=1.8, h=2.5, canopy=STONE)]})
    K.dorm = lambda: [dormers(K, p, q, 10.75, n, 1.5, 1.75, 0.2) for p, q, n in ((A[0], A[1], 9), (A[2], A[3], 10), (B[1], B[2], 9), (B[3], B[0], 10))]
    # innovation center: glass room under a folded metal roof
    pav = pick(f, 0, 1, 2, 3, 4, 5, 6)
    K.add(pav, 4.7, curtain([1.5, 3.1], 1.5, IRON, lit=1), roof=folded_roof(t))


def folded_roof(t):
    def r(K, v, runs, dz):
        o = kit.offset(v.pts, 0.9)
        c = K.local([t(-9, 10), t(-13, 24)])
        lid(K, o, v.h + 0.02, TRIM, up=False)
        K.b.sweep(o, [(0, v.h), (0, v.h + 0.5)], IRON)
        # planes from the eaves up to a two-point ridge
        near = [0 if math.dist(p, c[0]) < math.dist(p, c[1]) else 1 for p in o]
        top = [(*p, v.h + 2.2 - 0.9 * i) for i, p in enumerate(c)]
        for i in range(len(o)):
            j = (i + 1) % len(o)
            face = [(*o[i], v.h + 0.5), (*o[j], v.h + 0.5), top[near[j]]] + ([top[near[i]]] if near[i] != near[j] else [])
            K.b.slope(face, shade(SLATE, 0.95)) if len(face) == 3 else [K.b.slope(face[:3], shade(SLATE, 0.95)), K.b.slope([face[0], face[2], face[3]], shade(SLATE, 0.95))]
    return r


# ---------------------------------------------------------------------------
# 84 Weissman Foundry

def weissman(K, f):
    t, box = turned(275.3, 13.3, 3.5)
    glass = curtain([0.75, 2.9], 1.25, ALU, lit=0.95)
    tall = curtain([0.75, 2.9, 5.0, 6.7], 1.25, ALU, lit=0.95)
    stone = lambda K, s: stone_wall(K, s)
    roof = lambda o, th=0.4: slab(o, th, ALU, WOOD, PAL['roofFlat'])
    # low glass entrance end, tall workshop, stone middle, second glass room (north to south)
    K.add([t(-9.9, 11.0), t(10.1, 11.0), f[3], f[4], f[5], f[6], f[7], f[8]], 4.4, glass, roof=roof(1.3),
          doors={4: [dict(x=4.0, w=1.9, h=2.5, color=ALU)]})
    K.add(box(-7.0, 10.0, 0.0, 11.0), 8.4, tall, roof=roof(0.9, 0.5))
    K.add([t(-9.85, 0.0), t(-7.0, 0.0), t(-7.0, 11.0), t(-9.88, 11.0)], 4.4, stone, roof=flat(ALU, 0.3))
    K.add([t(-9.8, -15.0), t(10.1, -15.0), t(10.05, 0.0), t(-9.85, 0.0)], 4.4, stone, roof=both(flat(ALU, 0.45, units=3)))
    K.add([f[9], f[0], f[1], f[2], t(10.1, -15.0), t(-9.8, -15.0)], 5.8, curtain([0.75, 2.9, 4.4], 1.25, ALU, lit=0.95), roof=roof(0.9))
    K.extra = lambda: sign(K, kit.frame(*K.local([f[4], f[5]])) @ at(3.9, -1.38, 4.44), 'WEISSMAN FOUNDRY', 0.3, IRON)


def stone_wall(K, s):
    """Fieldstone below a strip of high windows."""
    K.b.wall(s.M, s.x0, s.x1, s.z0, s.z1, PAL['stone'], mat='slate', cell=3)
    n = int((s.x1 - s.x0 - 0.4) / 1.4)
    if s.z0 < 3 and n:
        a = (s.x0 + s.x1) / 2 - n * 0.7
        for i in range(n):
            K.pane(s.M, a + i * 1.4, a + (i + 1) * 1.4, 2.9, 3.9, -0.03 if K.near else -FAR_STEP, 'glass')
        if K.near:
            kit_frame(K, s.M @ at(a, -0.03, 2.9), n * 1.4, 1.0, n, 1, ALU)


# ---------------------------------------------------------------------------
# Dark brick residence halls 10-14

SLOT = punched([0.75, 3.4, 6.05, 8.7], 1.1, 1.5, 2.7, 0.5, 1, 2, ALU, transom=0.0)
DORM_ROOF = lambda n=0: flat(PAL['granite'], 0.22, GREY_ROOF, units=n)


def stepped(K, f, deg):
    """Canfield and Keith: one stepped bar, a tall slot of windows in each notch, white dome skylights."""
    cx, cy = (sum(p[i] for p in f) / len(f) for i in (0, 1))
    K.add(f, 11.0, SLOT, roof=DORM_ROOF(2), color=DARK)
    t, box = turned(cx, cy, deg)

    def domes():
        for y in (-12.5, 0.0, 12.5):
            x, yy = K.local([t(2.4, y)])[0]
            prof = [(0.95, 0), (0.95, 0.35), (0.85, 0.7), (0.55, 1.0), (0.0, 1.15)]
            K.b.revolve(at(x, yy, 10.55), prof, TRIM, 12 if K.near else 6)
    K.extra = domes


def putney(K, f):
    t, box = turned(228.2, -17.8, 21.9)
    K.add(f, 11.0, SLOT, roof=DORM_ROOF(4), color=DARK)
    glass = curtain([2.6, 3.2, 5.3, 5.9, 8.0, 8.6], 1.1, SLATE, {2: DARK, 4: DARK, 6: DARK}, kind='pane', lit=0.95)
    # glazed stair towers in the court, with lean-to entrances between them
    for x0, x1, y0, y1 in ((-6.0, -2.5, 28.4, 33.3), (-5.9, -2.5, 9.5, 14.6), (0.1, 3.5, -22.5, -17.7)):
        K.add(box(x0, x1, y0, y1), 11.8, glass, roof=flat(SLATE, 0.5, GREY_ROOF), color=DARK, base=False)


def mccullough(K, f):
    t, box = turned(175.5, -14.3, 22.3)
    K.add(f, 11.0, SLOT, roof=DORM_ROOF(3), color=DARK)
    for x, y in ((0.3, -26.8), (2.7, -4.6), (5.2, 18.2)):  # stair heads above the roof
        K.add(box(x, x + 3.8, y, y + 3.8), 13.2, plain(), roof=DORM_ROOF(), color=DARK)


def pietz(K, f):
    t, box = turned(131.8, 69.4, 21.9)
    wide = punched([0.75, 3.4, 6.05, 8.7], 1.7, 1.55, 3.0, 0.5, 2, 2, ALU)
    K.add(f, 11.0, wide, roof=DORM_ROOF(3), color=DARK)
    K.add(box(-4.0, 1.2, -4.0, 4.0), 12.6, plain(), roof=DORM_ROOF(), color=DARK)


# ---------------------------------------------------------------------------
# 18 Van Winkle

def van_winkle(K, f):
    t, box = turned(19.6, -55.2, -44.8)
    tan = PAL['stone']
    red = shade(BRICK, 0.95)
    lines = [(1.0, 0.14, tan), (3.2, 0.22, tan), (6.0, 0.16, tan)]
    sash = punched([1.2, 3.9, 6.6], 1.35, 1.55, 3.4, 0.9, 2, 2, bands=lines, lintel=tan)
    H = 8.7

    def wing(x0, x1, y0, y1, along='x'):
        a, b, c, d = box(x0, x1, y0, y1)
        q = [a, b, c, d] if along == 'x' else [b, c, d, a]
        half = min(x1 - x0, y1 - y0) / 2 if (along == 'x') == (x1 - x0 >= y1 - y0) else (y1 - y0 if along == 'x' else x1 - x0) / 2
        K.add([a, b, c, d], H, sash, color=red, roof=gable(0.52 * half, 0.35, TAN_ROOF, q))
    wing(-39.7, -24.3, -5.2, 17.8, 'y')
    wing(-43.8, -24.3, 9.2, 17.8)
    wing(-39.7, -30.7, -8.7, 6, 'y')
    wing(-24.4, -11.4, -5.1, 5.9)
    wing(-14.9, 11.4, -12.4, 2.6)
    wing(-3.8, 11.3, -24.0, -5, 'y')
    wing(4, 16.0, -24.0, -15.4)
    wing(10.5, 29.5, -5.1, 5.4)
    wing(24.2, 39.4, -9.3, 17.3, 'y')
    wing(30, 43.4, 8.7, 17.3)
    # white panelled window bays and the arched porch
    bay = curtain([1.0, 2.9, 3.9, 5.8, 6.6], 1.1, TRIM, {0: TRIM, 2: TRIM, 4: TRIM}, kind='pane', lit=0.6)
    for ids in ((24, 25, 26, 27, t(24.2, 5.4)), (7, 8, 9, 10, t(-3.8, -12.4)), (39, 40, 41, 42, t(-24.3, 5.9))):
        K.add(pick(f, *ids), 8.0, bay, roof=flat(TRIM, 0.4, GREY_ROOF), base=False)
    K.add(box(-3.6, 2.6, 2.6, 7.3), 3.7, porch_wall, base=False,
          roof=gable(1.3, 0.35, TAN_ROOF, box(-3.6, 2.6, 2.6, 7.3)[1:] + box(-3.6, 2.6, 2.6, 7.3)[:1], wall=TRIM), doors={2: [dict(x=3.1, w=2.2, h=2.5)]})


def porch_wall(K, s):
    panel(K, s.M, s.x0, s.x1, s.z0, s.z1, TRIM, 0.0) if not K.near else K.b.wall(s.M, s.x0, s.x1, s.z0, s.z1, TRIM, mat='paint', cell=2)
    if K.near and s.x1 - s.x0 > 4:
        for x in (s.x0 + 0.35, s.x0 + 1.3, s.x1 - 1.3, s.x1 - 0.35):
            K.b.revolve(s.M @ at(x, -0.18, 0), [(0.27, 0), (0.27, 0.15), (0.2, 0.25), (0.17, 3.05), (0.26, 3.15), (0.26, 3.3)], TRIM, 10)


# ---------------------------------------------------------------------------
# Service and athletic buildings

def central_services(K, f):
    """No photo: shape and roof line from the official map drawing, plain metal walls."""
    skin = ribbed(PAL['stone'], 1.2, shade(PAL['stone'], 0.8), 1.8)

    def bays(K, s):
        skin(K, s)
        for i in range(8):
            x = s.x0 + 14 + i * 4.9
            y = -0.08 if K.near else -FAR_STEP
            K.b.quad(s.M, [(x - 1.7, y, 0), (x + 1.7, y, 0), (x + 1.7, y, 3.6), (x - 1.7, y, 3.6)], shade(PAL['hvac'], 0.7))
            if K.near:
                for z in (0.9, 1.8, 2.7):
                    K.b.box(s.M, x - 1.7, x + 1.7, -0.1, -0.08, z - 0.03, z + 0.03, IRON, 'YxX')
    K.add(f, 5.6, skin, {0: bays}, base=False, roof=gable(1.5, 0.3, PAL['roofFlat'], wall=PAL['stone'], fascia=ALU))


def longfellow(K, f):
    """No photo: three pale gabled halls around a low link and a brick stair drum, from the official map."""
    t, box = turned(-140.0, -147.0, -38.1)
    pale = PAL['white']
    hall = ribbed(pale, 1.4, shade(PAL['stone'], 0.85), 2.4)
    for b in ((-70.9, -21.95, -14.8, 23.7), (-74.3, -11.8, -57.0, -19.55), (20.35, 64.9, -11.5, 25.9)):
        K.add(box(*b), 7.4, hall, base=False, roof=gable(2.6, 0.3, PAL['roofFlat'], wall=pale, fascia=ALU))
    K.add([*pick(f, 40, 0, 1, 6, 7, 8, 9, 10, 11, 12), t(-11.8, -19.55), *pick(f, 16, 17, 18, 19), t(20.35, 25.9), t(42.7, 25.9), *f[31:40]], 5.4,
          punched([1.0], 2.0, 1.7, 4.6, 1.0, 3, 1, ALU), roof=flat(STONE, 0.5, units=5))
    K.add(ring(*t(25.5, -11.4), 5.2, 14), 9.2, plain([(8.2, .3, STONE)]), roof=flat(STONE, 0.5))


def skating(K, f):
    t, box = turned(-44.4, -243.5, 43.5)
    skin = ribbed(TRIM, 2.7, shade(BRICK, 0.85), 0.9, (4.75, 0.45, GREEN))
    high = ribbed(TRIM, 2.7, shade(BRICK, 0.85), 0.9)
    low = flat(GREEN, 0.3, PAL['hvac'], units=2)
    K.add(box(-27.4, 37.25, -26.85, 13.7), 7.6, high, base=False, roof=gable(3.2, 0.3, PAL['roofFlat'], wall=TRIM, fascia=GREEN))
    K.add(box(37.25, 46.0, -28.0, 12.2), 5.2, skin, base=False, roof=low, doors={1: [dict(x=20.1, w=4.2, h=2.5, color=IRON)]})
    K.add([f[6], f[7], f[8], f[9], t(-27.4, -26.85), t(-27.4, 13.8), f[4], f[5]], 5.2, skin, base=False, roof=low)

    def front():
        M = kit.frame(*K.local([t(46.0, -28.0), t(46.0, 12.2)]))
        K.b.box(M, 16.6, 23.6, -1.3, 0, 2.9, 5.0, GREEN, 'Y')  # green metal canopy
        G = kit.frame(*K.local([t(37.25, -26.85), t(37.25, 13.7)]))
        sign(K, G @ at(20.3, 0, 7.9), 'BABSON SKATING CENTER', 0.95, IRON, 0.22)
    K.extra = front


def rink_annex(K, f):
    K.add(f, 4.2, ribbed(TRIM, 1.2, shade(BRICK, 0.85), 1.2), base=False, roof=flat(ALU, 0.25, PAL['hvac']))


def small_flat(K, f):
    K.add(f, 3.6, punched([1.0], 1.2, 1.2, 4.0, 0.8, 2, 1, ALU), roof=flat(STONE, 0.3))


def parking_deck(K, f):
    """Two-level deck: open lower storey behind concrete walls, striped roof level."""
    t, box = turned(-257.4, 270.2, 44.8)

    def side(K, s):
        c = PAL['coping']
        L = s.x1 - s.x0
        b, M = K.b, s.M
        dark = shade(IRON, 0.7)
        b.wall(M, s.x0, s.x1, 0, 1.1, c, mat='paint', cell=4)
        b.wall(M, s.x0, s.x1, 2.9, s.z1, c, mat='paint', cell=4)
        b.quad(M, [(s.x0, 0.5 if K.near else 0, 1.1), (s.x1, 0.5 if K.near else 0, 1.1), (s.x1, 0.5 if K.near else 0, 2.9), (s.x0, 0.5 if K.near else 0, 2.9)], dark)
        n = max(1, round(L / 7.5))
        for i in range(n + 1):
            x = min(max(s.x0 + L * i / n, s.x0 + 0.3), s.x1 - 0.3)
            b.box(M, x - 0.3, x + 0.3, -0.12, 0.4, 0, s.z1 if K.near else 3.0, c, 'zZY')
    def deck(K, v, runs, dz):
        lid(K, v.pts, 3.5, PAL['asphalt'])
        for pts, closed in runs:
            K.b.sweep(pts, [(0.05, v.h - 0.2), (0.05, v.h), (-0.3, v.h), (-0.3, 3.4)], PAL['coping'], closed)
        if not K.near:
            return
        for x in (-20.2, -3.0, 12.4, 29.6):
            for i in range(33):
                q = K.local(box(x - 2.4, x + 2.4, -37 + i * 2.75, -36.88 + i * 2.75))
                K.b.quad(None, [(*p, 3.53) for p in q], TRIM)
    K.add(box(-23.45, 32.8, -40.4, 55.2), 4.5, side, base=False, roof=deck)


def stand(back):
    """Aluminium bleachers filling the footprint, rising towards footprint edge `back`."""
    def build(K, f):
        p, q = K.local([f[back], f[(back + 1) % len(f)]])
        inner = K.local(f)
        L, M = math.dist(p, q), kit.frame(p, q)
        depth = max((M.inverted() @ Vector((*v, 0))).y for v in inner)
        rows, cols = 10, 24
        d = depth / rows
        M2 = lambda v: tuple((M @ Vector((*v, 0)))[:2])
        for j in range(rows):  # j = 0 is the top row, at the back
            z = 0.36 * (rows - j)
            run = None
            for i in range(cols + 1):
                ok = i < cols and inside(M2((L * (i + 0.5) / cols, (j + 0.5) * d)), inner)
                if ok and run is None:
                    run = i
                if not ok and run is not None:
                    a, c = L * run / cols, L * i / cols
                    K.b.box(M, a, c, j * d, (j + 1) * d, 0, z, PAL['hvac'], 'z')
                    if K.near:
                        K.b.box(M, a + 0.2, c - 0.2, j * d + 0.35, j * d + 0.65, z + 0.38, z + 0.43, ALU)
                        for x in range(int(a) + 1, int(c), 3):
                            K.b.box(M, x - 0.04, x + 0.04, j * d + 0.45, j * d + 0.55, z, z + 0.38, IRON, 'zZ')
                    run = None
        for z in ((1.05, 0.55) if K.near else ()):  # guard rail behind the top row
            K.b.box(M, 0, L, 0, 0.05, 3.6 + z - 0.04, 3.6 + z + 0.04, ALU)
        for i in range(0, 14 if K.near else 0):
            x = L * i / 13
            K.b.box(M, x - 0.04, x + 0.04, 0, 0.06, 3.6, 4.65, ALU, 'z')
        K.tall = 4.6
    return build


# ---------------------------------------------------------------------------
# id: (file name, builder, label height, basis, difference from campus-meta.json)

BUILDINGS = {
    42650814: ('horn-library', horn, 13.0, 'photos', ''),
    42650824: ('blank-center', blank, 17.0, 'photos', 'pitched slate roofs and sash windows, not flat brickModern; Luksic Hall is Georgian'),
    42650811: ('lgrac-webster', lgrac, 13.5, 'photos (front), map drawing (rest)', 'brick, not stone'),
    42650815: ('olin-hall', olin, 13.5, 'photos', ''),
    116756245: ('reynolds', reynolds, 12.5, 'photos', 'partly red brick'),
    42650797: ('sorenson', sorenson, 12.5, 'photos', 'half glass'),
    116756805: ('hollister', hollister, 13.0, 'photos', ''),
    42650785: ('mandell', mandell, 15.6, 'photos', ''),
    449733637: ('park-manor-west', park_manor_west, 14.2, 'photos', 'slate mansard with dormers, not a plain flat roof'),
    1097340491: ('weissman-foundry', weissman, 9.0, 'photos', ''),
    42650795: ('canfield', lambda K, f: stepped(K, f, -25.7), 11.7, 'photos', 'dark brown brick, flat roof'),
    42650788: ('keith', lambda K, f: stepped(K, f, 22.6), 11.7, 'photos', 'dark brown brick, flat roof'),
    42650791: ('putney', putney, 11.8, 'photos', 'dark brown brick, flat roof'),
    42650794: ('mccullough', mccullough, 13.2, 'photos', 'dark brown brick, flat roof'),
    42650789: ('pietz', pietz, 12.6, 'photos', 'dark brown brick, flat roof'),
    42650790: ('van-winkle', van_winkle, 12.5, 'photos', 'gabled roofs, white bays, tan bands'),
    42650799: ('central-services', central_services, 7.1, 'provisional', 'low pitched roof on the map drawing'),
    217052446: ('longfellow', longfellow, 10.0, 'provisional', 'pale pitched halls on the map drawing'),
    217052388: ('skating-center', skating, 10.8, 'photos (front), map drawing (rest)', 'white metal over brick, green trim, gable roof'),
    42650806: ('upper-deck', parking_deck, 4.5, 'provisional', ''),
    1044516965: ('rink-annex', rink_annex, 4.2, 'provisional', ''),
    217052320: ('rink-shed', small_flat, 3.6, 'provisional', ''),
    217052367: ('stand-south', stand(5), 4.6, 'provisional', ''),
    217052474: ('stand-north', stand(10), 4.6, 'provisional', ''),
}


def auto_doors(K, ends):
    """A door wherever a footway ends at a wall that has none yet."""
    for e in K.local(ends):
        best = None
        for v in K.volumes:
            if v.z0 > 0.5 or v.h < 3.3:
                continue
            for i, (p, q) in enumerate(zip(v.pts, v.pts[1:] + v.pts[:1])):
                L = math.dist(p, q)
                if L < 3.4:
                    continue
                M = kit.frame(p, q)
                x, y, _ = M.inverted() @ Vector((*e, 0))
                if -1 < x < L + 1 and abs(y) < 3 and (best is None or abs(y) < best[0]):
                    out = tuple((M @ Vector((min(max(x, 1.5), L - 1.5), -0.3, 0)))[:2])
                    if not any(o is not v and o.z0 < 3 and inside(out, o.pts) for o in K.volumes):
                        best = (abs(y), v, i, min(max(x, 1.5), L - 1.5), out)
        if not best:
            continue
        _, v, i, x, out = best
        taken = [tuple((kit.frame(o.pts[k], o.pts[(k + 1) % len(o.pts)]) @ Vector((d['x'], 0, 0)))[:2]) for o in K.volumes for k, ds in o.doors.items() for d in ds]
        if all(math.dist(out, p) > 7 for p in taken):
            v.doors.setdefault(i, []).append(dict(x=x, w=1.8, h=2.4, canopy=PAL['coping'], cd=1.1))


def footway_ends():
    out = []
    for e in campus_data.osm()['elements']:
        if (e.get('tags') or {}).get('highway') in ('footway', 'path', 'steps') and e.get('geometry'):
            out += [campus_data.project(g['lat'], g['lon']) for g in (e['geometry'][0], e['geometry'][-1])]
    return out


def build(way, blend=False):
    slug, make, *_ = BUILDINGS[way]
    f = campus_data.footprint(way)
    origin = tuple(round(sum(p[i] for p in f) / len(f), 2) for i in (0, 1))
    for near in (True, False):
        K = Building(slug if near else f'{slug}-far', origin, near)
        make(K, f)
        if way not in (217052367, 217052474, 42650806):
            auto_doors(K, footway_ends())
        K.finish()
        for name in ('extra', 'dorm'):
            if hasattr(K, name):
                getattr(K, name)()
        K.export(blend=blend and near)


def write_manifest():
    """Lists every building whose two files exist."""
    out = {}
    for way, (slug, _, top, *_rest) in BUILDINGS.items():
        if all(os.path.exists(os.path.join(campus_data.MODELS, f'{slug}{s}.glb')) for s in ('', '-far')):
            out[str(way)] = {'file': f'{slug}.glb', 'far': f'{slug}-far.glb', 'top': top}
    with open(MANIFEST, 'w', encoding='utf-8') as fh:
        fh.write('{\n' + ',\n'.join(f'  {json.dumps(k)}: {json.dumps(v)}' for k, v in out.items()) + '\n}\n')


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for way in [int(a) for a in args if a.isdigit()] or BUILDINGS:
        build(way, '--blend' in args)
    write_manifest()
