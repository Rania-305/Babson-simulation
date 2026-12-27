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
from kit_modern import (ALU, GLYPHS, BRICK, DARK, FAR_STEP, RECESS, SLATE, STONE, WOOD, Building, Wall, both, brick_wall, curtain, band, door as glass_door, flat, gable,
                        glazing, hip, inside, lid, panel, plain, punched, ribbed, ring, serif, sign, slab, spread, unit)

GREEN = PAL['babsonGreen']
MANIFEST = os.path.join(campus_data.MODELS, 'modern.json')
TAN_ROOF = PAL['shingle']   # aged slate and shingle
GREY_ROOF = PAL['granite']  # old gravel membranes


def tint(hexv):
    """Color read off a photo, as linear RGB."""
    return tuple(campus_data._srgb_to_linear(int(hexv[i:i + 2], 16) / 255) for i in (0, 2, 4))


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
    # doors in short walls beside a corner, where a walk arrives; auto_doors() skips those walls
    walk_door = lambda x: dict(x=x, w=1.8, h=2.4, canopy=PAL['coping'], cd=1.1)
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
    K.add(pick(f, *range(89, 99), 109, 110, 111), 7.8, old(7.8), roof=roof(1), doors={0: [walk_door(1.3)]})
    K.add(pick(f, *range(98, 110)), 6.2, old(6.2, 2.0), roof=roof(1), color=shade(BRICK, 0.95), doors={0: [walk_door(1.53)]})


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

    def over_door(K, s):
        """Garden wall of the fitness wing: the last window starts above the canopy of the side door below it."""
        cut = 13.4  # between the second and third window
        for x0, x1, face in ((s.x0, cut, wide), (cut, s.x1, blind_arches(5.4, 3.0, False, ((3.3, 7.4),)))):
            face(K, Wall(s.M, x0, x1, s.z0, s.z1, s.L, s.vol, s.edge))

    # field house west of the entrance
    K.add([f[10], f[11], f[12], (-180.4, 352.5)], 10.0, wide, {1: plain([(9.0, .12, shade(BRICK, .7))])}, roof=top, color=red,
          doors={1: [dict(x=6.7, w=1.8, h=2.4, canopy=PAL['coping'], cd=1.1)]})  # at the end of the service drive, photos/30/04
    # fitness wing east of it, arches in front
    K.add([(-171.0, 390.4), (-171.0, 352.3), f[17], (-151.0, 376), (-109.5, 376), f[4], f[5]], 10.0, wide, {1: over_door, 6: blind_arches()}, roof=top, color=red)
    # white entrance tower and the glazed spine behind it
    K.add([(-180.2, 388.8), (-180.4, 352.5), (-171.0, 352.3), (-171.0, 388.8)], 10.9, plain(color=red), roof=flat(TRIM, 0.6, PAL['hvac']), color=red)
    K.add([f[7], f[8], f[9], f[10]], 13.2, tower_glass, base=False, color=TRIM,
          roof=both(flat(TRIM, 0.55), tower_cornice), doors={1: [dict(x=3.0, w=1.8, h=2.6), dict(x=6.1, w=1.8, h=2.6)]})
    K.add([f[14], f[15], f[16], f[13]], 9.6, tower_glass, base=False, color=TRIM, roof=flat(TRIM, 0.5),
          doors={0: [dict(x=2.37, w=1.8, h=2.6), dict(x=5.47, w=1.8, h=2.6)]})  # a pair either side of the middle, photos/30/09
    # Pepsico pavilion, pool with its gable roof, offices, link to the oval
    K.add([(-151.3, 376), f[18], (-119.4, 336.3), (-119.4, 376)], 12.0, plain([(11.0, .12, shade(BRICK, .7))]), roof=flat(STONE, 0.7, PAL['hvac'], units=3), color=red)
    K.add([(-119.4, 383.0), (-119.4, 336.0), f[53], (-92.0, 367.7), (-92.0, 382.6)], 7.0, punched([4.4], 2.4, 1.6, 4.4, 1, 3, 1), color=red,
          roof=gable(3.6, 0.4, TAN_ROOF, [(-119.4, 382.9), (-119.4, 336.0), (-92.3, 336.0), (-92.0, 382.7)]))
    K.add([f[55], f[0], f[1], f[2], f[3], (-92.0, 382.6)], 7.4, punched([1.0, 4.2], 1.8, 1.7, 4.2, 1.0, 3, 2), roof=flat(STONE, 0.6, PAL['hvac'], units=2), color=red)
    upper = math.dist(f[26], f[27]) / 2  # upper lobby entrance from the parking deck, either side of the middle mullion
    K.add([(-119.4, 336.3), *pick(f, 24, 25, 26, 27), (-117.2, 313), (-86.5, 313), *pick(f, 48, 49, 50, 51, 52), (-92.3, 336.1)], 6.2, curtain([2.9, 3.6], 1.7, ALU, {2: STONE}),
          roof=flat(STONE, 0.6, PAL['hvac'], units=2),
          doors={3: [dict(x=upper - 1.04, w=1.8, h=2.4), dict(x=upper + 1.04, w=1.8, h=2.4)]})
    # one canopy over both pairs; as a facade of its own it would keep auto_doors from straightening the east wall
    K.extra = lambda: K.b.box(kit.frame(*K.local(f[26:28])) @ at(upper), -2.6, 2.6, -1.8, 0, 2.6, 2.95, TRIM, 'Y')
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

def blue_band(rows, mod, lit=0.85):
    """Curtain wall with a band of pale blue glass panels between the first two rows (25/07, 26/01)."""
    def f(K, s):
        blue = tint('c8eef8')
        curtain(rows, mod, TRIM, {2: blue}, lit=lit)(K, s)
        if not K.near or s.z0 > rows[0]:
            return
        L = s.x1 - s.x0
        n = max(1, round(L / mod))  # the bays of curtain()
        for i in range(n):  # nearly flush with the bars, which would darken panels behind them in the bake
            x0, x1 = s.x0 + L * i / n + 0.075, s.x0 + L * (i + 1) / n - 0.075
            K.b.quad(s.M, [(x0, -0.12, rows[0] + 0.075), (x1, -0.12, rows[0] + 0.075), (x1, -0.12, rows[1] - 0.075), (x0, -0.12, rows[1] - 0.075)], blue)
    return f


PAVILION = blue_band([2.9, 3.6, 5.9, 8.2], 1.55, lit=0.9)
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


def opal_front(cells, head=2.4, posts=0.0):
    """White metal vestibule wall: clear glass up to `head`, pale opal panels above it (25/05, 25/06).
    cells: (x0, x1, 'door' or 'pane') along the wall. posts: width of the thick white corner posts."""
    def f(K, s):
        b, M = K.b, s.M
        b.quad(M, [(s.x0, 0, 0), (s.x1, 0, 0), (s.x1, 0, s.z1), (s.x0, 0, s.z1)], TRIM)
        y = -0.04 if K.near else -FAR_STEP
        for x0, x1, kind in cells:
            x0, x1 = max(x0, s.x0 + 0.05), min(x1, s.x1 - 0.05)
            if x1 - x0 < 0.15:
                continue
            K.pane(M, x0, x1, 0.12, head, y, 'pane', 0.2)
            b.quad(M, [(x0, y, head + 0.14), (x1, y, head + 0.14), (x1, y, s.z1 - 0.22), (x0, y, s.z1 - 0.22)], tint('c0c9c8'))
            if not K.near:
                continue
            for x in (x0, x1):
                b.box(M, x - 0.05, x + 0.05, -0.1, 0, 0, s.z1 - 0.14, TRIM, 'YzZ')
            for z in (0.12, 0.5, head):
                b.box(M, x0, x1, -0.09, 0, z - 0.05, z + 0.05, TRIM, 'YxX')
            if kind == 'door':
                b.box(M, x0, x1, -0.12, -0.05, 1.0, 1.1, TRIM, 'YxX')
                b.box(M, x1 - 0.16, x1 - 0.12, -0.19, -0.12, 0.9, 1.35, IRON, 'Y')
                b.box(M, x0 - 0.1, x1 + 0.1, -1.3, 0, 0.05, 0.065, shade(IRON, 1.3), 'zY')  # mat
                K.lights.append((tuple(M @ Vector(((x0 + x1) / 2, -1.6, 2.6))), 0.5, 2.2))
        for x0, x1 in ((s.x0, s.x0 + posts), (s.x1 - posts, s.x1)) if posts and K.near else ():
            b.box(M, x0, x1, -0.12, 0, 0, s.z1, TRIM, 'YzZ')
    return f


def rod(K, M, p, q, r=0.03):
    p, q = Vector(p), Vector(q)
    K.b.box(M @ Matrix.Translation(p) @ (q - p).to_track_quat('X', 'Z').to_matrix().to_4x4(), 0, (q - p).length, -r, r, -r, r, TRIM)


def bowed_canopy(K, M, hw, z0, z1, side, mid, words, h):
    """White canopy whose front bows out from `side` to `mid`; words: (x, text) along the fascia (25/07)."""
    b, n = K.b, 12 if K.near else 4
    y = lambda x: -(side + (mid - side) * (1 - (x / hw) ** 2))
    xs = [-hw + 2 * hw * i / n for i in range(n + 1)]
    for a, c in zip(xs, xs[1:]):
        b.quad(M, [(a, y(a), z0), (c, y(c), z0), (c, y(c), z1), (a, y(a), z1)], TRIM)
        b.quad(M, [(a, y(a), z1), (c, y(c), z1), (c, 0, z1), (a, 0, z1)], TRIM)
        b.quad(M, [(a, 0, z0), (c, 0, z0), (c, y(c), z0), (a, y(a), z0)], TRIM)
    b.quad(M, [(-hw, 0, z0), (-hw, -side, z0), (-hw, -side, z1), (-hw, 0, z1)], TRIM)
    b.quad(M, [(hw, -side, z0), (hw, 0, z0), (hw, 0, z1), (hw, -side, z1)], TRIM)
    if K.near:
        for x, text in words:  # each word lies along the curve
            turn = math.atan2(2 * (mid - side) * x / hw ** 2, 1)
            sign(K, M @ at(x, y(x) - 0.02, (z0 + z1 - h) / 2) @ Matrix.Rotation(turn, 4, 'Z'), text, h, IRON)
        for x in (-1.0, 1.0):
            rod(K, M, (x, 0, z1 + 0.95), (0, -0.95, z1 + 0.05))
        b.box(M, -0.16, 0.16, -1.1, -0.8, z1, z1 + 0.12, TRIM, 'z')


def pavilion_door(K, D, words, h):
    """What the two College Drive doors share: sidelights and the canopy. D: frame at the middle of the door."""
    b = K.b
    for s in (-1, 1):
        x0, x1 = sorted((s * 1.09, s * 1.64))
        if K.near:
            b.box(D, x0, x1, -0.14, 0, 0, 2.56, TRIM, 'zY')
        K.pane(D, x0 + 0.05, x1 - 0.05, 0.14, 2.4, -0.16 if K.near else -3 * FAR_STEP, 'pane', 0.2)
        if K.near:
            b.box(D, x0, x1, -0.2, -0.14, 0.95, 1.05, TRIM, 'YxX')
    bowed_canopy(K, D, 2.2, 2.65, 3.15, 1.1, 1.5, words, h)


def reynolds_front(K, M, x, L):
    """College Drive door and the store's banner. M: frame of the pavilion's front (25/07)."""
    b = K.b
    pavilion_door(K, M @ at(x), ((-1.52, 'DONALD W'), (-0.42, 'REYNOLDS'), (0.62, 'CAMPUS'), (1.47, 'CENTER')), 0.13)
    y = -0.15 if K.near else -FAR_STEP * 2
    b.quad(M, [(L - 1.0, y, 0.35), (L - 0.45, y, 0.35), (L - 0.45, y, 3.5), (L - 1.0, y, 3.5)], GREEN)
    sign(K, M @ at(L - 0.6, y + 0.02, 1.92) @ Matrix.Rotation(-math.pi / 2, 4, 'Y'), 'BABSON CAMPUS STORE', 0.19, TRIM)


def reynolds(K, f):
    sash = punched([0.9, 4.6], 1.5, 1.9, 4.2, 1.0, 2, 3, bands=[(3.75, 0.3, STONE)])
    u = ((f[19][0] - f[20][0]) / 33.0, (f[19][1] - f[20][1]) / 33.0)
    go = lambda p, d: (p[0] + u[0] * d, p[1] + u[1] * d)
    pav = [f[2], go(f[2], 11.5), go(f[20], 11.5), f[20]]
    K.add(pav, 10.4, PAVILION, roof=pavilion_roof, doors={
        2: [dict(x=5.7, w=1.9, h=2.4)],
        3: [dict(x=6.7, w=1.9, h=2.4)]})  # in the passage under the bridge, 25/05 and 25/07
    front = kit.frame(*K.local([go(f[20], 11.5), f[20]]))
    K.extra = lambda: reynolds_front(K, front, 5.7, 11.5)
    K.add([go(f[2], 11.5), f[17], f[18], f[19], go(f[20], 11.5)], 8.2, sash, roof=hip(0.3, 0.5, TAN_ROOF, [go(f[2], 11.5), go(f[2], 32.6), f[19], go(f[20], 11.5)]))
    K.add(pick(f, 3, 4, (190.6, 160.0), (195.0, 173.0), go(f[2], 11.5)), 7.6, CURVE, roof=flat(TRIM, 0.35, GREY_ROOF))
    K.add([(190.6, 160.0), *f[4:14], (183.2, 143.3)], 9.6, CURVE, roof=flat(TRIM, 0.35, GREY_ROOF))
    K.add([(190.6, 160.0), (183.2, 143.3), f[14], f[15], f[16], f[17], go(f[2], 11.5), (195.0, 173.0)], 9.0, sash, roof=flat(STONE, 0.4, GREY_ROOF, units=4))
    K.add([(192.0, 146.0), (204.5, 141.8), (208.5, 153.0), (196.0, 157.2)], 11.4, ribbed(PAL['hvac']), roof=flat(ALU, 0.3, GREY_ROOF), base=False)
    # vestibule on the patio, 25/05 and 25/06: one door leaf and a sidelight to the patio, glass to the south.
    # The wall to the north is in no photo.
    L = math.dist(f[6], f[7])
    t = ((f[7][0] - f[6][0]) / L, (f[7][1] - f[6][1]) / L)
    v = lambda s, out: (f[6][0] + t[0] * s + t[1] * out, f[6][1] + t[1] * s - t[0] * out)  # s along the glass, out from it
    K.add([v(1.95, 1.8), v(4.15, 1.8), v(4.15, -0.4), v(1.95, -0.4)], 3.2, faces={
        0: opal_front([(0.36, 1.31, 'door'), (1.41, 1.84, 'pane')], posts=0.28), 1: opal_front([(0.36, 0.98, 'pane'), (1.08, 1.7, 'pane')], posts=0.28), 3: opal_front([(0.5, 1.12, 'pane'), (1.22, 1.84, 'pane')])},
        roof=flat(TRIM, 0.14, TRIM, 0.2), base=False)
    # south entrance in the corner between the glass and the brick, 25/02
    south = [(178.3, 143.1), (178.3, 140.0), (181.6, 137.95), (183.6, 143.6)]
    K.add(south, 3.5, faces={0: opal_front([(0.6, 1.5, 'pane'), (1.6, 2.9, 'pane')]), 1: opal_front([(0.3, 1.2, 'door'), (1.3, 2.2, 'door'), (2.35, 3.1, 'pane')])},
          roof=flat(TRIM, 0.14, TRIM, 0.2), base=False)
    # the map footprint with both vestibules, and without the corner the south one leaves free
    K.outline = f[:7] + [v(1.95, 0), v(1.95, 1.8), v(4.15, 1.8), v(4.15, 0)] + f[7:14] + [(178.3, 142.72), (178.3, 140.0), (181.38, 138.09)] + f[15:]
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
    K.add(pav, 10.4, PAVILION, roof=pavilion_roof, doors={
        0: [dict(x=7.2, w=1.9, h=2.4)],  # under the bridge, facing the one of Reynolds, 26/03
        1: [dict(x=4.6, w=1.9, h=2.4)]})
    front = kit.frame(*K.local([f[8], f[9]]))
    h, x, words = 0.1, 0.0, []  # 25/07: the donors' names, a gap at the middle, then the rest
    for word in ('RICHARD', '&', 'SANDRA', 'SORENSON', '', 'CENTER', 'FOR', 'THE', 'ARTS'):
        w = sum(GLYPHS[c][0] + 0.18 for c in word) * h
        words.append((x + w / 2, word))
        x += w + 0.07
    words = [(c - (x - 0.07) / 2, word) for c, word in words if word]
    K.extra = lambda: pavilion_door(K, front @ at(4.6), words, h)
    sash = punched([0.9, 4.4], 1.4, 1.8, 4.6, 1.2, 2, 3, bands=[(3.6, 0.3, STONE)])
    t, box = turned(164.7, 193.8, -26.3)
    # theatre block, low glass link to the square pavilion, curved gallery
    K.add([f[23], f[24], f[25], t(2.7, 1.5), f[21], f[22]], 9.8, plain([(3.6, .3, STONE), (8.8, .12, shade(BRICK, .7))]), roof=flat(STONE, 0.5, GREY_ROOF, units=3))
    K.add([f[25], *f[26:30], *f[0:5], f[5], go(f[5], L), t(2.7, 1.5)], 8.0, CURVE, roof=flat(TRIM, 0.35, GREY_ROOF))
    K.add([f[21], t(2.7, 1.5), go(f[5], L), *f[10:15], f[18], f[19], f[20]], 7.0, blue_band([2.9, 3.5], 1.5), roof=flat(TRIM, 0.35, GREY_ROOF))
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

MANDELL_DECK = 0.3   # floor of the front podium; buildMandell() in js/world/sites.js paves it and the back terrace


def part(s, x0, x1, z0, z1):
    """A piece of a wall stretch, so that one wall can mix facades."""
    x0, x1, z0, z1 = max(x0, s.x0), min(x1, s.x1), max(z0, s.z0), min(z1, s.z1)
    return Wall(s.M, x0, x1, z0, z1, s.L, s.vol, s.edge) if x1 - x0 > 0.05 and z1 - z0 > 0.05 else None


def white_canopy(K, pts, z0, z1):
    """Flat white roof plate. pts: outline in map metres."""
    pts = K.local(pts)
    lid(K, pts, z1, TRIM)
    lid(K, pts, z0, TRIM, up=False)
    K.b.sweep(pts, [(0, z0), (0, z1)], TRIM)
    if K.near:  # metal edge
        K.b.sweep(pts, [(0, z1 - 0.1), (0.05, z1 - 0.1), (0.05, z1 + 0.02), (0, z1 + 0.02)], TRIM)


def round_column(K, p, h, r=0.33):
    """Plain white drum with a slim foot (81/02). It stops the player."""
    x, y = K.local([p])[0]
    K.b.revolve(at(x, y), [(r * 0.94, 0), (r * 0.94, 0.42), (r, 0.44), (r, h)] if K.near else [(r, 0), (r, h)], TRIM, 20 if K.near else 7)
    K.solids.append(([(p[0] + r * math.cos(i * math.pi / 4), p[1] + r * math.sin(i * math.pi / 4)) for i in range(8)], h))


def mandell(K, f):
    # The map footprint includes the open terrace behind the building. The real walls follow aerial/12: the concave
    # side runs on in a curve to A, then the west end steps back (A, B, C) like the front does at f[10].
    m, A, B, C = (243.2, -89.6), (238.0, -90.8), (238.0, -95.6), (232.87, -95.6)
    sills, tall = [0.6 + 2.95 * i for i in range(5)], 1.95
    LIGHT, PAIR, GRID = 1.1, 2.6, 1.8  # widths: one light, two lights with a brick pier, white grid
    width = {'S': LIGHT, 'P': PAIR, 'G': GRID, 'R': 4 * GRID}

    def windows(row=''):
        """Brick with one row of windows on every floor, evenly spread, left to right as seen from outside (81/01, 81/02):
        S single light, P pair, G white grid that stands proud of the brick, R four grids side by side."""
        def face(K, s):
            gap = (s.L - sum(width[c] for c in row)) / max(1, len(row))
            holes, grids, x = [], [], gap / 2
            for c in row:
                n, lw, step = {'S': (1, LIGHT, 0), 'P': (2, LIGHT, PAIR - LIGHT), 'G': (1, GRID, 0), 'R': (4, GRID, GRID)}[c]
                for i in range(n):
                    a = x + i * step
                    if a > s.x0 + 0.1 and a + lw < s.x1 - 0.1:
                        (grids if c in 'GR' else holes).extend((a, a + lw, z, z + tall, False) for z in sills if z > s.z0 + 0.1 and z + tall < s.z1 - 0.3)
                x += width[c] + gap
            brick_wall(K, s, holes, jambs=False)
            for a, c, z, top, _ in holes:  # a low vent, a tall pane and a top light
                glazing(K, s.M, a, c, z, top, 1, (0.2, 0.83), case=(tuple(shade(s.color, 0.85)), None, 0))
            for a, c, z, top, _ in grids:
                glazing(K, s.M, a, c, z, top, (0.17, 0.83), (0.17, 0.83), y=-0.03)
            if K.near:  # soldier courses above and below every row
                for z in sills:
                    for low in (z - 0.32, z + tall + 0.04):
                        band(K, s, low, 0.2, shade(s.color, 0.72), 0.015)
        return face

    brick = windows()
    # ribbons of glass between white floor panels (81/01)
    bars = [2.95, 3.75, 5.9, 6.7, 8.85, 9.65, 11.8, 12.6, 14.4]
    window_wall = curtain(bars, 1.55, TRIM, {i: TRIM for i in range(2, 11, 2)}, kind='pane', lit=0.9)

    def ribbons(K, s):
        window_wall(K, s)
        if K.near:  # panels in front of the mullions: between them the baked shade would turn the white grey
            for z0, z1 in zip(bars[::2], [*bars[1::2], s.z1]):
                K.b.box(s.M, s.x0, s.x1, -0.15, 0, z0, z1, TRIM, 'Y')

    lobby = curtain([0.95, 2.45], 1.35, TRIM, kind='pane', lit=1, sill=0.12)
    glass = 6.2  # width of the glass beside the front doors; brick from there to the corner

    def front(K, s):
        for piece, face in ((part(s, 0, glass, 0, 99), ribbons), (part(s, glass, 99, 0, 99), brick)):
            if piece:
                face(K, piece)

    def terrace_side(K, s):
        for piece, face in ((part(s, 0, 99, 0, 3.25), lobby), (part(s, 0, 99, 3.25, 99), windows('SP'))):
            if piece:
                face(K, piece)

    def north(K, s):  # two strips of glass from the ground to the roof, the far one behind a white fin (81/01)
        at_x = (0, 1.0, 2.2, s.L - 2.0, s.L - 0.7, s.L)
        for i, (a, c) in enumerate(zip(at_x, at_x[1:])):
            piece = part(s, a, c, 0, 99)
            if piece:
                (ribbons if i in (1, 3) else brick)(K, piece)
        if K.near:
            K.b.box(s.M, at_x[3] - 0.12, at_x[3], -0.5, 0, 0.42, s.z1 - 0.8, TRIM, 'Y')

    main = [*f[1:11], *f[13:19], m, A, B, C]
    edge = lambda p: main.index(p)
    # the curved front from the drive's end round to the doors, then the hollow side from the north block to the terrace
    rows = {1: 'SP', 2: 'PG', 3: 'R', 4: 'PP', 5: 'PP', 6: 'R', 7: 'GP', 8: 'PS', 13: 'PS', 14: 'GG', 15: 'PSP', 16: 'PS', 17: 'GG', 18: 'P'}
    faces = {edge(f[i]): windows(row) for i, row in rows.items()}
    K.add(main, 15.0, brick, {**faces, edge(m): terrace_side, edge(A): windows('P'), edge(B): ribbons, edge(C): windows('PSP')}, roof=flat(TRIM, 0.35, units=5))
    K.add([f[10], f[11], f[12], f[13]], 15.6, brick, {0: front, 1: north, 2: windows('PSP')}, roof=flat(TRIM, 0.35))
    K.outline = [*f[1:19], m, A, B, C]

    # front canopy: from the end wall across the doors and round the corner of the north block
    fc = [f[10], (284.0, -58.35), (283.1, -44.7), (275.5, -44.9), (275.8, -47.72), f[11]]
    for p in ((282.4, -50.2), (282.0, -45.7)):
        round_column(K, p, 3.2)
    # back canopy: widens along the glass towards the west end
    bc = [f[18], (243.0, -86.7), (238.0, -86.1), (233.0, -85.8), (229.2, -86.0), (228.95, -88.3), (237.0, -89.0), A, m]
    for p in ((242.6, -87.6), (238.2, -87.1), (233.8, -86.8), (229.9, -86.9)):
        round_column(K, p, 3.25, 0.36)
    # open white frame over the walk along the west end (aerial/12)
    nw, sw, se, ne = (228.95, -88.2), (227.0, -101.3), (232.5, -101.6), (232.5, -88.5)
    on = lambda p, q, t: (p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t)
    for t in (0.4, 1.0):
        q = on(nw, sw, t)
        round_column(K, (q[0] + 0.3, q[1] + (0.3 if t == 1 else 0)), 3.25, 0.22)

    def extra():
        white_canopy(K, fc, 3.2, 3.6)
        white_canopy(K, bc, 3.25, 3.62)
        beams = [(nw, sw), (ne, se)] + [(on(nw, sw, i / 5), on(ne, se, i / 5)) for i in range(1, 6)]
        for i, (p, q) in enumerate(beams):
            p, q = K.local([p, q])
            e = 0.012 * (i > 1)  # cross beams sit a hair lower, so no two faces coincide
            K.b.box(kit.frame(p, q), 0, math.dist(p, q), -0.17, 0.17, 3.25 + e, 3.6 - e, TRIM)
        F = kit.frame(*K.local([f[10], f[11]]))
        glass_door(K, F @ at(1.75, 0, MANDELL_DECK), 2.1, 2.45)
        G = kit.frame(*K.local([m, A]))
        glass_door(K, G @ at(2.65), 2.0, 2.45)
        sign(K, kit.frame(*K.local([fc[1], fc[2]])) @ at(6.2, -0.06, 3.29), 'MANDELL FAMILY HALL', 0.2, IRON)
    K.extra = extra


# ---------------------------------------------------------------------------
# 82 Park Manor West and the Schlesinger Innovation Center. Local frame t(x, y): x runs along the north wing (true
# north-east), y towards the Tomasso lawn, so College Drive lies at low x and the quad at low y.
# Walls, heights, dormers and roof planes are measured in USGS lidar of March 2021; details come from photos 82/01-05
# and aerials 51/02 and 51/06. The real walls stand 1-4 m outside the OSM outline on most sides, so the model brings
# its own obstacles (K.solids). Two things differ from reality: the glass front of the innovation center stays about
# 2 m back, clear of the mapped walk, and the lower storey at the north-east end is left out, because the game's
# ground is level round the building.

PMW_BRICK, PMW_STONE, PMW_SLATE = campus_data.palette()['brick'], STONE, SLATE  # replaced below, once tint() exists
EAVE, MANSARD, LEAN = 7.4, 12.35, 1.9  # slate starts, slate and gables end, inward lean of the slate
DECK, SHOULDER = 10.9, 11.35           # the flat roof lies in a tray behind the slate; gables turn upright at the shoulder
COURSES = (0.2, 0.42, 3.6, 6.6)        # dark brick courses
SILLS, SASH = (0.7, 4.3), 1.95                        # window sills of the two brick storeys, window height


def casement(K, M, x0, x1, z0, z1, y, flip=False, plain_light=False):
    """White window: a narrow fixed light beside a wide one with a vent at its foot."""
    if not K.near:
        K.pane(M, x0, x1, z0, z1, y)
        return
    K.pane(M, x0, x1, z0, z1, y)
    b, t, d = K.b, 0.075, 0.035
    b.box(M, x0, x1, y - d, y, z0, z0 + t, TRIM, 'YxXz')
    b.box(M, x0, x1, y - d, y, z1 - t, z1, TRIM, 'YxXZ')
    b.box(M, x0, x0 + t, y - d, y, z0 + t, z1 - t, TRIM, 'YxzZ')
    b.box(M, x1 - t, x1, y - d, y, z0 + t, z1 - t, TRIM, 'YXzZ')
    vent = z0 + (z1 - z0) * 0.3
    a, c = x0 + t, x1 - t
    if not plain_light:
        m = x0 + (x1 - x0) * (0.64 if flip else 0.36)
        b.box(M, m - 0.04, m + 0.04, y - d, y, z0 + t, z1 - t, TRIM, 'YzZ')
        a, c = (a, m - 0.04) if flip else (m + 0.04, c)
    b.box(M, a, c, y - d, y, vent - 0.035, vent + 0.035, TRIM, 'YxX')


def stone_case(K, M, x0, x1, z0, z1, n=1, y=0.0, deep=RECESS, flip=False):
    """n lights in one flat limestone surround; the opening is x0..x1, z0..z1."""
    b, w, post = K.b, 0.17, 0.2
    if K.near:
        o = y - 0.05
        b.box(M, x0 - w, x1 + w, o, y, z0 - w, z0, PMW_STONE, 'Y')
        b.box(M, x0 - w, x1 + w, o, y, z1, z1 + w, PMW_STONE, 'Y')
        b.box(M, x0 - w, x0, o, y + deep, z0, z1, PMW_STONE, 'YzZ')
        b.box(M, x1, x1 + w, o, y + deep, z0, z1, PMW_STONE, 'YzZ')
    else:
        y = y - FAR_STEP
        b.quad(M, [(x0 - w, y, z0 - w), (x1 + w, y, z0 - w), (x1 + w, y, z1 + w), (x0 - w, y, z1 + w)], PMW_STONE)
        y, deep = y - FAR_STEP, 0
    lw = (x1 - x0 - (n - 1) * post) / n
    for i in range(n):
        a = x0 + i * (lw + post)
        casement(K, M, a, a + lw, z0, z1, y + deep, flip, n > 1 or lw < 0.95)
        if i and K.near:
            b.box(M, a - post, a, y - 0.03, y + deep, z0, z1, PMW_STONE, 'YzZ')


def manor_wall(wins, bands=True):
    """Brick with limestone-cased windows. wins: (centre, sill, width, height, lights) along the whole wall."""
    def f(K, s):
        here = [w for w in wins if w[0] - w[2] / 2 > s.x0 + 0.2 and w[0] + w[2] / 2 < s.x1 - 0.2 and w[1] > s.z0 and w[1] + w[3] < s.z1]
        brick_wall(K, s, [(x - w / 2, x + w / 2, z, z + h, False) for x, z, w, h, _ in here], jambs=False)
        for x, z, w, h, n in here:
            stone_case(K, s.M, x - w / 2, x + w / 2, z, z + h, n)
        if bands and K.near:  # projecting dark courses at the foot of the wall and under the cornice
            for z in COURSES:
                band(K, s, z, 0.06, shade(PMW_BRICK, 0.3), 0.02)
    return f


def two_floors(xs, w=1.3, n=1):
    return [(x, z, w, SASH, n) for x in xs for z in SILLS]


def slate_box(K, M, x0, x1, y0, y1, z0, z1):
    """Slate-clad front and cheeks."""
    for p, q in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x0, y1), (x0, y0))):
        F = M @ kit.frame(p, q)
        K.b.wall(F, 0, math.dist(p, q), z0, z1, shade(PMW_SLATE, 0.92), mat='slate', cell=3 if K.near else 99)


def cap(K, M, x0, x1, y0, y1, z, color, h=0.14, out=0.12):
    K.b.box(M, x0 - out, x1 + out, y0 - out, y1, z, z + h, color, 'Y')


def slate_dormer(K, M, x):
    """Small flat-topped dormer with slate cheeks."""
    y, z, w, h = 0.06, EAVE + 0.75, 1.2, 1.55
    slate_box(K, M, x - w / 2 - 0.4, x + w / 2 + 0.4, y, 1.4, z - 0.25, z + h + 0.18)
    cap(K, M, x - w / 2 - 0.4, x + w / 2 + 0.4, y, 1.45, z + h + 0.18, PMW_LEAD, 0.1)
    if K.near:
        K.b.box(M, x - w / 2 - 0.08, x + w / 2 + 0.08, y - 0.1, y, z - 0.1, z, PMW_STONE, 'Y')
    casement(K, M, x - w / 2, x + w / 2, z, z + h, y - (0.015 if K.near else FAR_STEP))


def stone_dormer(K, M, x, w, n, out=0.34, z1=10.6):
    """Limestone dormer that breaks through the cornice, with n tall lights."""
    b, z0 = K.b, EAVE - 0.65
    b.box(M, x - w / 2, x + w / 2, -out, LEAN, z0, z1, PMW_STONE, 'Y')
    b.box(M, x - w / 2 - 0.1, x + w / 2 + 0.1, -out - 0.1, LEAN, z1, z1 + 0.14, PMW_STONE, 'Y')
    b.box(M, x - w / 2 - 0.2, x + w / 2 + 0.2, -out - 0.2, LEAN, z1 + 0.14, z1 + 0.28, PMW_STONE, 'Y')
    g, post = w - 0.7, 0.18
    lw = (g - (n - 1) * post) / n
    for i in range(n):
        a = x - g / 2 + i * (lw + post)
        casement(K, M, a, a + lw, EAVE + 0.55, z1 - 0.4, -out - (0.015 if K.near else FAR_STEP), plain_light=n > 1)


def slate_bay(flip):
    """Quad bay: a tall two-light window through two storeys beside a stack of single ones (aerial 51/02)."""
    def f(K, M, x, w, out):
        e = -1 if flip else 1
        slate_box(K, M, x - w / 2, x + w / 2, -out - 0.06, LEAN, EAVE - 0.4, 10.7)
        cap(K, M, x - w / 2, x + w / 2, -out - 0.06, LEAN, 10.7, PMW_STONE, 0.24, 0.2)
        y = -out - 0.06
        for a, b_, z0, z1, n in ((-2.35, -0.8, EAVE + 0.35, 10.1, 1), (0.25, 2.35, SILLS[1], 10.1, 2)):
            p, q = sorted((x + e * a, x + e * b_))
            stone_case(K, M, p, q, z0, z1, n, y, 0.0 if K.near else RECESS)
        if K.near:  # floor lines across the tall lights
            for z in (6.35, 8.2):
                K.b.box(M, x + e * 1.3 - 1.05, x + e * 1.3 + 1.05, y - 0.07, y, z - 0.05, z + 0.05, TRIM, 'YxX')
    return f


def mansard(K, p, q, small=(), z=EAVE):
    """Leaning slate face over the wall p -> q (map metres), with small dormers at the given distances."""
    p, q = K.local([p, q])
    M, L = kit.frame(p, q), math.dist(p, q)
    n = max(1, round(L / 5)) if K.near else 1
    for i in range(n):
        a, c = L * i / n, L * (i + 1) / n
        K.b.slope([tuple(M @ Vector(v)) for v in ((a, 0, z), (c, 0, z), (c, LEAN, MANSARD), (a, LEAN, MANSARD))], PMW_SLATE)
    for x in small:
        slate_dormer(K, M, x)
    return M, L


CORNICE = [(0, 6.75), (0.07, 6.77), (0.07, 6.93), (0.18, 7.0), (0.22, 7.1), (0.42, 7.2), (0.42, 7.36), (0.0, 7.43)]


def cornice_run(K, pts):
    """Stepped limestone cornice along open wall runs."""
    prof = CORNICE if K.near else [(0, 6.75), (0.12, 6.75), (0.42, 7.3), (0.0, 7.43)]
    K.b.sweep(K.local(pts), prof, PMW_STONE, closed=False)


def gable_end(K, p, q, parapet=True, singles=None):
    """Brick end that follows the slate up. parapet: upright shoulders and a notched top that reads as twin chimneys.
    singles: centre of the two slim attic windows."""
    p, q = K.local([p, q])
    M, L, b = kit.frame(p, q), math.dist(p, q), K.b
    s = kit.TEX_SIZE['brick']
    off = (M.translation.x * 0.37 + M.translation.y * 0.61) % 1
    top = SHOULDER if parapet else MANSARD
    e = LEAN * (top - EAVE) / (MANSARD - EAVE)
    poly = [(0, EAVE - 0.01), (L, EAVE - 0.01), (L - e, top), (e, top)]
    b.add([(x, 0, z) for x, z in poly], [[0, 1, 2, 3]], PMW_BRICK, 'brick', M, [[(x / s + off, z / s) for x, z in poly]])
    if K.near:  # thin metal edge where slate meets brick
        for u, v, w in ((poly[3], poly[0], 0.12), (poly[2], poly[1], -0.12)):
            pts = [(u[0], -0.03, u[1]), (v[0], -0.03, v[1]), (v[0] + w, -0.03, v[1]), (u[0] + w, -0.03, u[1])]
            b.add(pts if w > 0 else pts[::-1], [[0, 1, 2, 3]], PMW_LEAD, 'paint', M)
    if parapet:
        t, m = 0.95, 0.6
        for a, c, z in ((e, L / 2 - m, MANSARD + 0.05), (L / 2 - m, L / 2 + m, SHOULDER + 0.05), (L / 2 + m, L - e, MANSARD + 0.05)):
            if z > SHOULDER + 0.1:
                b.wall(M, a, c, SHOULDER, z, PMW_BRICK, cell=3 if K.near else 99)
                b.wall(M @ at(c + a, t) @ Matrix.Rotation(math.pi, 4, 'Z'), a, c, DECK, z, PMW_BRICK, cell=99)
                for x, turn in ((a, -1), (c, 1)):
                    F = M @ at(x, t if turn < 0 else 0) @ Matrix.Rotation(turn * math.pi / 2, 4, 'Z')
                    b.wall(F, 0, t, SHOULDER - 0.4, z, PMW_BRICK, cell=99)
            b.box(M, a - 0.06, c + 0.06, -0.06, t + 0.06, z, z + 0.15, PMW_STONE)
    if singles is not None:
        for d in (-0.85, 0.85):
            x = singles + d
            stone_case(K, M, x - 0.36, x + 0.36, EAVE + 0.75, EAVE + 2.35, 1, -0.02 if K.near else 0.0, 0.0 if K.near else RECESS)


def quoins(K, p, q, left=True, right=True):
    """Limestone blocks up the corners of the wall p -> q, wrapping round them."""
    if not K.near:
        return
    p, q = K.local([p, q])
    M, L = kit.frame(p, q), math.dist(p, q)
    for i in range(14):
        z = 0.75 + i * 0.45
        if left:
            K.b.box(M, -0.035, 0.42, -0.035, 0.42, z, z + 0.2, PMW_STONE)
        if right:
            K.b.box(M, L - 0.42, L + 0.035, -0.035, 0.42, z, z + 0.2, PMW_STONE)


def park_manor_west(K, f):
    global PMW_BRICK, PMW_STONE, PMW_SLATE, PMW_LEAD, PMW_METAL
    PMW_BRICK, PMW_STONE, PMW_SLATE = tint('b08674'), tint('d8cbb2'), tint('858f98')
    PMW_LEAD, PMW_METAL = tint('8d9499'), tint('b9c1c8')
    white = tint('e4e5e2')
    t, box = turned(104.4, 372.5, 44.2)
    X0, XC, X1, X2, X3 = -13.8, 1.3, 39.1, 42.0, 49.9      # north wing: street gable, inner corner, link, end block
    Y0, YR, Y1 = -6.9, -0.7, 8.3                           # quad wall, side of the entrance recess, lawn wall
    B0, B1 = -13.3, 1.5                                    # east wing: street and quad walls
    S0, S1, S2, S3 = -6.3, -47.0, -49.6, -56.4             # recess, link, end block
    kw = dict(color=PMW_BRICK, base=False, z0=-0.8)        # walls reach down where the ground falls away
    blank = manor_wall([])
    street, quad = (t(B0, S0), t(B0, S1)), (t(B1, S1), t(B1, S0))
    court, lawn, end = (t(XC, Y0), t(X1, Y0)), (t(X1, Y1), t(X0, Y1)), (t(B0, S3), t(B1, S3))
    triple = lambda x: manor_wall([(x, z, 2.7, SASH, 3) for z in SILLS])

    # distances along each wall, left to right as seen from outside
    on_court = [x - XC for x in (3.8, 7.1, 14.6, 18.2, 22.2, 33.1, 36.7)]
    on_lawn = [X1 - x for x in (36.5, 32.7, 21.6, 18.1, 14.4, 10.8, 7.1, 3.4, -0.1)]
    on_street = [S0 - y for y in (-8.8, -12.5, -19.8, -23.4, -30.7, -34.3, -41.7, -45.2)]
    on_quad = [y - S1 for y in (-44.8, -42.0, -32.6, -29.3, -19.9, -15.9)]
    ne, se = (2.4, 6.1, 9.9, 13.2), (2.3, 9.8, 12.9)

    # -- brick storeys --
    K.add(box(XC, X1, Y0, Y1), EAVE, None, {0: manor_wall(two_floors(on_court)), 1: blank, 2: ribbon_front(on_lawn), 3: blank}, **kw)
    K.add(box(X0, XC, YR, Y1), EAVE, None, {0: blank, 1: blank, 2: blank, 3: triple(5.9)}, **kw)
    K.add(box(B0, B1, S1, S0), EAVE, None, {0: blank, 1: manor_wall(two_floors(on_quad)), 2: blank, 3: manor_wall(two_floors(on_street))}, **kw)
    K.add(box(X2, X3, Y0, Y1), EAVE, None, {0: triple((X3 - X2) / 2), 1: manor_wall(two_floors(ne, 1.8, 2)), 2: triple((X3 - X2) / 2), 3: blank}, **kw)
    K.add(box(B0, B1, S3, S2), EAVE, None, {0: manor_wall(two_floors((1.4, 3.2, 9.2, 10.9, 12.9), 1.0)), 1: triple((S2 - S3) / 2), 2: blank, 3: triple((S2 - S3) / 2)}, **kw)

    # -- recessed, stone-framed glass links --
    glass = curtain([2.7, 3.6, 6.3, 7.2], 1.2, PMW_STONE, {2: PMW_STONE, 4: PMW_STONE}, kind='pane', lit=0.9, bar=0.09)
    top = flat(PMW_STONE, 0.45, white)
    K.add(box(X1 - LEAN, X2 + LEAN, Y0 + 2.7, Y1 - 1.5), 10.85, glass, roof=top, base=False,
          doors={0: [dict(x=LEAN + 1.45, w=1.7, h=2.4)]})
    K.add(box(B0 + 0.8, B1 - 0.8, S2 - LEAN, S1 + LEAN), 10.85, glass, roof=top, base=False)
    hall = curtain([2.7, 3.8, 5.2, 6.4, 7.5], 1.4, PMW_STONE, {3: PMW_STONE}, kind='pane', lit=0.95, bar=0.1)
    K.add(box(-8.1, XC + 0.1, S0 - LEAN, YR + LEAN), 10.85, hall, roof=top, base=False,
          doors={3: [dict(x=LEAN + (YR - S0) / 2, w=2.0, h=2.5)]})

    # -- shallow bays --
    def bay(wall, x, w, out, face, top=EAVE - 0.4, **k):
        p, q = wall
        a = math.atan2(q[1] - p[1], q[0] - p[0])
        g = lambda u, v: (p[0] + u * math.cos(a) - v * math.sin(a), p[1] + u * math.sin(a) + v * math.cos(a))
        K.add([g(x - w / 2, -out), g(x + w / 2, -out), g(x + w / 2, 0.2), g(x - w / 2, 0.2)], top, None, {0: face, 1: blank, 3: blank}, **{**kw, **k})

    small_bays, wide = [16.0 + S0, 27.0 + S0], 37.9 + S0
    for x in small_bays:
        bay(street, x, 2.5, 0.3, manor_wall(two_floors((1.25,), 1.3)))
    bay(street, wide, 4.8, 0.3, wide_bay)
    slate = [(quad, -37.2 - S1, False), (quad, -24.7 - S1, False), (court, 27.4 - XC, True), (lawn, X1 - 27.0, False)]
    for wall, x, flip in slate:  # beside a tall window that belongs to the slate above
        e = -1 if flip else 1
        bay(wall, x, 6.2, 0.5, manor_wall([(3.1 - e * 1.6, SILLS[0], 1.0, SASH, 1), (3.1 - e * 1.6, SILLS[1], 1.0, SASH, 1), (3.1 + e * 1.3, SILLS[0], 2.1, SASH, 2)]))
    bay(court, 10.95 - XC, 4.9, 0.55, court_door, top=10.9, color=PMW_STONE, roof=flat(PMW_STONE, 0.4, white), doors={0: [dict(x=2.45, w=1.9, h=2.5)]})
    bay(end, 6.2, 3.4, 0.35, tall_strip, doors={0: [dict(x=1.7, w=1.2, h=2.35)]})

    # -- innovation center --
    K.add([t(*c) for c in GLASSHOUSE], 5.2, pavilion_wall, base=False, color=PMW_BRICK)

    for o in (box(XC, X3, Y0, Y1), box(B0, B1, S3, S0), box(X0, XC, YR, Y1)):
        K.solids.append((o, 12.0))
    # the map footprint, notched back to the glass doors so that one can walk in under the portico
    K.outline = f[:7] + [t(-12.3, YR), t(-8.1, YR), t(-8.1, S0), t(-12.4, S0)] + f[7:]

    def extra():
        fr = lambda wall: kit.frame(*K.local(wall))
        for wall, small in ((court, on_court), (lawn, on_lawn), (street, on_street), (quad, on_quad), (end, se), ((t(X3, Y0), t(X3, Y1)), ne),
                            ((t(X0, YR), t(XC, YR)), ()), ((t(X2, Y1), t(X2, Y0)), ()), ((t(B1, S2), t(B0, S2)), ())):
            mansard(K, *wall, small)
        gable_end(K, t(X0, Y1), t(X0, YR), True, 4.5)
        for wall in ((t(X2, Y0), t(X3, Y0)), (t(X3, Y1), t(X2, Y1)), (t(B1, S3), t(B1, S2)), (t(B0, S2), t(B0, S3))):
            gable_end(K, *wall, True, math.dist(*wall) / 2)
            quoins(K, *wall)
        quoins(K, t(X0, Y1), t(X0, YR), left=False)
        for wall in ((t(X1, Y0), t(X1, Y1)), (t(XC, Y1), t(XC, Y0)), (t(B1, S0), t(B0, S0)), (t(B0, S1), t(B1, S1))):
            gable_end(K, *wall, False)
        r = 0.6  # cornices turn the corner on to the gables and stop
        for run in ([t(X0, YR + r), t(X0, YR), t(-8.1, YR)], [t(XC, Y0), t(X1, Y0)], [t(X1, Y1), t(X0, Y1), t(X0, Y1 - r)], [*street], [*quad],
                    [t(X3 - r, Y0), t(X3, Y0), t(X3, Y1), t(X3 - r, Y1)], [t(X2 + r, Y1), t(X2, Y1), t(X2, Y0), t(X2 + r, Y0)],
                    [t(B0, S3 + r), t(B0, S3), t(B1, S3), t(B1, S3 + r)], [t(B1, S2 - r), t(B1, S2), t(B0, S2), t(B0, S2 - r)]):
            cornice_run(K, run)
        # white roofs in the tray behind the slate
        g, i = 0.95, LEAN
        for o in ([t(X0 + g, YR + i), t(XC, YR + i), t(XC, Y0 + i), t(X1, Y0 + i), t(X1, Y1 - i), t(X0 + g, Y1 - i)], box(B0 + i, B1 - i, S1, S0),
                  box(X2 + i, X3 - i, Y0 + g, Y1 - g), box(B0 + g, B1 - g, S3 + i, S2 - i)):
            o = K.local(o)
            lid(K, o, DECK, white)
            K.b.sweep(o, [(0.05, MANSARD - 0.08), (0.05, MANSARD + 0.05), (-0.22, MANSARD + 0.05), (-0.22, DECK)], tint('c9ccca'))
        for x in small_bays:
            stone_dormer(K, fr(street), x, 2.5, 1, z1=10.05)
        stone_dormer(K, fr(street), wide, 4.8, 3)
        stone_dormer(K, fr(end), 6.2, 3.4, 3, 0.39)
        for wall, x, flip in slate:
            slate_bay(flip)(K, fr(wall), x, 6.2, 0.5)
        portico(K, kit.frame(*K.local([t(X0, YR), t(X0, S0)])), YR - S0)
        roof_plant(K, t)
        pavilion_top(K, t)
    K.extra = extra


def ribbon_front(xs):
    """Lawn side of the north wing: single windows upstairs, long white-framed glazing below (51/06)."""
    def f(K, s):
        if s.z0 > 1:
            brick_wall(K, s)
            return
        runs = [r for r in ((1.4, 7.6), (16.2, 26.2), (27.4, 37.4)) if s.x0 < r[0] and r[1] < s.x1]
        here = [(x, SILLS[1], 1.3, SASH, 1) for x in xs if s.x0 + 0.9 < x < s.x1 - 0.9]
        brick_wall(K, s, [(x - w / 2, x + w / 2, z, z + h, False) for x, z, w, h, _ in here] + [(a, c, 0.75, 2.75, False) for a, c in runs], jambs=False)
        for x, z, w, h, n in here:
            stone_case(K, s.M, x - w / 2, x + w / 2, z, z + h, n)
        for a, c in runs:
            glazing(K, s.M, a, c, 0.75, 2.75, round((c - a) / 0.95), 2, lit=0.4)
            if K.near:
                K.b.box(s.M, a - 0.1, c + 0.1, -0.08, RECESS, 0.6, 0.75, PMW_STONE, 'Y')
        if K.near:
            for z in COURSES:
                band(K, s, z, 0.06, shade(PMW_BRICK, 0.3), 0.02)
    return f


def wide_bay(K, s):
    """College Drive's wide bay: glass and limestone panels between two slim windows (82/02)."""
    slim = [(x, z, 0.6, SASH, 1) for x in (0.7, 4.1) for z in SILLS]
    brick_wall(K, s, [(x - w / 2, x + w / 2, z, z + h, False) for x, z, w, h, _ in slim], jambs=False)
    for x, z, w, h, n in slim:
        stone_case(K, s.M, x - w / 2, x + w / 2, z, z + h, n)
    y = -0.08 if K.near else -FAR_STEP
    K.b.box(s.M, 1.3, 3.5, y, 0, 0.3, s.z1, PMW_STONE, 'Y')
    for z0, z1 in ((0.7, 2.95), (4.1, 6.5)):
        for a in (1.48, 2.12, 2.76):
            casement(K, s.M, a, a + 0.56, z0, z1, y - (0.015 if K.near else FAR_STEP), plain_light=True)


def tall_strip(K, s):
    """South-east end bay: a door under one tall narrow window."""
    brick_wall(K, s)
    stone_case(K, s.M, 1.35, 2.05, 3.2, 6.5, 1, -0.02 if K.near else 0.0, 0.0 if K.near else RECESS)


def court_door(K, s):
    """Limestone bay over the quad entrance: doors, then two storeys of four slim lights (aerial 51/02)."""
    b, M, y = K.b, s.M, -0.015 if K.near else -FAR_STEP
    b.wall(M, s.x0, s.x1, s.z0, s.z1, PMW_STONE, mat='paint', cell=3 if K.near else 99)
    for a, c, z0, z1 in ((0.65, 1.3, 0.1, 2.5), (3.6, 4.25, 0.1, 2.5), (0.65, 4.25, 2.75, 3.3)):
        casement(K, M, a, c, z0, z1, y, plain_light=True)
    for z0, z1 in ((4.35, 6.4), (7.7, 9.9)):
        for a, w in ((0.5, 0.55), (1.4, 0.95), (2.55, 0.95), (3.85, 0.55)):
            casement(K, M, a, a + w, z0, z1, y, plain_light=True)
    if K.near:
        for z, h, d in ((3.55, 0.25, 0.14), (3.8, 0.14, 0.24), (6.9, 0.2, 0.1)):
            b.box(M, s.x0 - d, s.x1 + d, -d, 0, z, z + h, PMW_STONE, 'Y')
        for x in (0.04, 4.54):
            b.box(M, x, x + 0.32, -0.12, 0, 0, 3.55, PMW_STONE, 'Yz')


def portico(K, M, w):
    """PARK MANOR WEST over paired Tuscan columns, in the recess between the two wings (82/02)."""
    b = K.b
    for z, h, d in ((3.95, 0.85, 0.0), (4.8, 0.13, 0.1), (4.93, 0.16, 0.22)):
        b.box(M, 0.02 - d, w - 0.02 + d, -0.6 - d, 5.5, z, z + h, PMW_STONE, 'Y')
    sign(K, M @ at(w / 2, -0.61, 4.22), 'PARK MANOR WEST', 0.33, shade(PMW_STONE, 0.45), 0.24)
    r = 0.17
    for x in (0.3, 0.85, w - 0.85, w - 0.3):
        C, h = M @ at(x, -0.3), 3.95
        if K.near:
            b.box(C, -r * 1.4, r * 1.4, -r * 1.4, r * 1.4, 0, 0.12, PMW_STONE, 'z')
            b.revolve(C, [(r * 1.3, 0.12), (r * 1.3, 0.22), (r, 0.28), (r, h * 0.4), (r * 0.86, h - 0.3), (r * 0.98, h - 0.27), (r * 0.86, h - 0.22), (r * 1.2, h - 0.1)], PMW_STONE, 12)
            b.box(C, -r * 1.3, r * 1.3, -r * 1.3, r * 1.3, h - 0.1, h, PMW_STONE, 'Z')
        else:
            b.box(C, -r, r, -r, r, 0, h, PMW_STONE, 'zZ')
    K.lights.append((tuple(M @ Vector((w / 2, 1.5, 3.4))), 0.8, 3.0))


def roof_plant(K, t):
    """Solar rows on the north wing, condensers and a white penthouse on the east wing (51/02, aerial/04)."""
    b, z = K.b, DECK
    navy, dark = tint('2f3a5c'), tint('2c2e30')
    for x, y, w in ((3.6, 1.2, 5.2), (8.6, 1.2, 5.2), (16.8, 1.6, 6.4), (22.6, 1.6, 6.4), (27.4, 1.6, 7.2), (35.2, 0.6, 3.2)):
        R = at(*K.local([t(x, y)])[0], z)  # the rows face true south
        b.quad(R, [(-w / 2, -0.8, 0.25), (w / 2, -0.8, 0.25), (w / 2, 0.7, 0.95), (-w / 2, 0.7, 0.95)], navy)
        b.quad(R, [(-w / 2, 0.71, 0.93), (w / 2, 0.71, 0.93), (w / 2, -0.79, 0.23), (-w / 2, -0.79, 0.23)], PMW_LEAD)
        if K.near:
            for i in range(1, round(w / 1.05)):
                a = -w / 2 + i * w / round(w / 1.05)
                b.quad(R, [(a - 0.03, -0.8, 0.265), (a + 0.03, -0.8, 0.265), (a + 0.03, 0.7, 0.965), (a - 0.03, 0.7, 0.965)], PMW_METAL)
            for a in (-w / 2 + 0.3, w / 2 - 0.3):
                b.box(R, a - 0.04, a + 0.04, 0.55, 0.63, 0, 0.88, PMW_LEAD, 'zZ')
    turn = Matrix.Rotation(math.radians(44.2), 4, 'Z')
    for y in (-22.7, -29.1, -35.8, -42.4):
        R = at(*K.local([t(-5.8, y)])[0], z) @ turn
        b.box(R, -1.2, 1.2, -2.7, 2.7, 0.25, 1.2, PAL['hvac'], '')
        if K.near:
            for i in range(4):
                for e in (-0.6, 0.6):
                    b.quad(R @ at(e, -1.95 + 1.3 * i, 1.21), [(0.48 * math.cos(k * math.pi / 4), 0.48 * math.sin(k * math.pi / 4), 0) for k in range(8)], dark)
    for x, y, w, d in ((-3.2, -13.7, 1.9, 3.6), (31.6, 4.2, 1.05, 1.65)):
        b.box(at(*K.local([t(x, y)])[0], z) @ turn, -w, w, -d, d, 0, 1.4, tint('e4e5e2'), 'z')


# -- innovation center: glass room under a folded metal roof ------------------
# Corners in the local frame: lawn, west and street corners, court corner, along the gable, then back along the lawn side
GLASSHOUSE = [(-7.5, 28.0), (-18.4, 27.4), (-19.4, 17.7), (-18.4, 5.6), (-13.8, 5.6), (-13.8, 8.2), (-3.6, 8.2), (-3.5, 15.6)]
EAVES = [(-7.6, 28.2), (-19.8, 28.4), (-21.0, 17.7), (-19.9, 4.2), (-13.8, 4.2), (-13.8, 8.25), (-3.5, 8.25), (-3.35, 15.6)]
RIDGE = (-12.7, 15.0)
ROOF_THICK = 0.42
# The three roof planes: height above the plaza, fitted to the lidar
WEST = lambda x, y: 10.0 + 0.0092 * x - 0.0971 * y
LAWN = lambda x, y: 9.26 - 0.0015 * x - 0.0522 * y
COURT = lambda x, y: 6.69 + 0.0881 * x + 0.1918 * y
PLANES = (WEST, WEST, COURT, COURT, COURT, LAWN, LAWN, LAWN)  # over each wall


def pavilion_wall(K, s):
    if s.edge in (4, 5) or s.z0 > 1:
        return
    p, q = GLASSHOUSE[s.edge], GLASSHOUSE[(s.edge + 1) % 8]
    L, b, M, plane = s.L, K.b, s.M, PLANES[s.edge]
    top = lambda x: plane(p[0] + (q[0] - p[0]) * x / L, p[1] + (q[1] - p[1]) * x / L) - ROOF_THICK + 0.03
    ts = kit.TEX_SIZE['brick']
    off = (M.translation.x * 0.37 + M.translation.y * 0.61) % 1

    def brick(a, c, z0=-0.6, z1=None):
        pts = [(a, z0), (c, z0), (c, z1 or top(c)), (a, z1 or top(a))]
        b.add([(x, 0, z) for x, z in pts], [[0, 1, 2, 3]], PMW_BRICK, 'brick', M, [[(x / ts + off, z / ts) for x, z in pts]])

    def glass(a, c, n, sill=0.7, rows=(2.8, 4.65), bar=0.05):
        brick(a, c, -0.6, sill)
        y = 0.0 if K.near else -FAR_STEP
        if not K.near:
            b.quad(M, [(a, 0, sill), (c, 0, sill), (c, 0, top(c)), (a, 0, top(a))], TRIM)
        zs = [sill, *rows]
        for i in range(n):
            u, v = a + (c - a) * i / n, a + (c - a) * (i + 1) / n
            g = 0.0 if K.near else 0.06
            for z0, z1 in zip(zs, zs[1:]):
                K.pane(M, u + g, v - g, z0 + g, z1 - g, y, 'glass', 0.1 + 0.35 * K.rnd.random())
            b.quad(M, [(u + g, y, zs[-1] + g), (v - g, y, zs[-1] + g), (v - g, y, top(v) - g), (u + g, y, top(u) - g)], PAL['window'], 'glass')
        if K.near:
            for i in range(n + 1):
                x = a + (c - a) * i / n
                b.box(M, x - bar, x + bar, -0.1, 0, sill, top(x), TRIM, 'YzZ')
            for z in zs:
                b.box(M, a, c, -0.08, 0, z - bar, z + bar, TRIM, 'YxX')

    e = s.edge
    if e == 0:  # west end, 82/03
        brick(0, 0.8); glass(0.8, 8.2, 5); brick(8.2, L)
    elif e == 1:  # street front up to the bend
        brick(0, 1.6); glass(1.6, L, 5)
    elif e == 2:
        glass(0, 9.8, 7); brick(9.8, L)
        plate(K, M @ at(L - 1.45))
    elif e == 3:  # entrance court: two columns of glass and a tall folding door
        brick(0, 0.5); glass(0.5, 2.3, 2, 0.7, (2.8,)); brick(2.3, 2.45); glass(2.45, 4.0, 2, 0.06, (0.7, 4.2), 0.07); brick(4.0, L)
    elif e == 6:
        brick(0, L)
    else:  # lawn side: blank brick, then five columns of glass with a door in the first (82/04)
        brick(0, 6.3); glass(6.3, 12.3, 5); brick(12.3, L)
        glass_door(K, M @ at(6.95), w=1.0, h=2.3)


def plate(K, M):
    """Steel name plate at the corner of the court (82/05)."""
    K.b.box(M, -1.3, 1.45, -0.12, 0, 2.35, 3.35, PMW_LEAD, 'Y')
    for z, h, text in ((2.98, 0.17, 'LEONARD A.'), (2.7, 0.2, 'SCHLESINGER'), (2.47, 0.12, 'INNOVATION CENTER')):
        sign(K, M @ at(0.05, -0.13, z), text, h, TRIM)


def pavilion_top(K, t):
    """Folded standing-seam roof: three planes round a kinked ridge, with an upstand where two of them part."""
    b, edge = K.b, tint('5f666b')
    at3 = lambda c, plane, dz=0.0: (*K.local([t(*c)])[0], plane(*c) + dz)
    a, h, g, f, e, d, c, k = EAVES
    for plane, corners in ((WEST, (RIDGE, k, a, h, g)), (LAWN, (RIDGE, d, c, k)), (COURT, (RIDGE, g, f, e, d))):
        up, lo = [at3(p, plane) for p in corners], [at3(p, plane, -ROOF_THICK) for p in corners]
        for i in range(1, len(up) - 1):
            b.slope([up[0], up[i], up[i + 1]], PMW_METAL, seam=True)
            b.quad(None, [lo[0], lo[i + 1], lo[i]], tint('ece8dc'))
    step = [at3(RIDGE, COURT), at3(d, COURT), at3(d, LAWN)]
    b.quad(None, step, edge)
    b.quad(None, step[::-1], edge)
    for i, plane in enumerate(PLANES):
        if i in (4, 5):
            continue
        p, q = EAVES[i], EAVES[(i + 1) % 8]
        P, Q = at3(p, plane), at3(q, plane)
        b.quad(None, [at3(p, plane, -ROOF_THICK), at3(q, plane, -ROOF_THICK), Q, P], edge)
        if K.near:  # seams of the metal edge
            M, L = kit.frame(P[:2], Q[:2]), math.dist(P[:2], Q[:2])
            for j in range(1, int(L / 0.6)):
                x = j * 0.6
                z = P[2] + (Q[2] - P[2]) * x / L
                b.box(M, x - 0.015, x + 0.015, -0.03, 0, z - ROOF_THICK, z, tint('4b5257'), 'YzZ')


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
LILAC = (0.36, 0.34, 0.62)  # the door in 10/01, linear RGB
DORM_ROOF = lambda n=0: flat(PAL['granite'], 0.22, GREY_ROOF, units=n)


def tower_front(word='', stacked=False, broad=None):
    """Lettered 7 m block of a tower: slim windows near both edges leave the brick between them free (10/02, 11/01).
    broad: (row, x0, x1) of the one wide window that replaces a pair of slim ones. A word may have two lines."""
    def f(K, s):
        rows = [0.75, 3.4, 6.05, 8.7]
        wins = [(x - 0.55, x + 0.55, z) for i, z in enumerate(rows) for x in (0.95, s.L - 0.95) if not (broad and i == broad[0])]
        if broad:
            wins.append((broad[1], broad[2], rows[broad[0]]))
        wins = [w for w in wins if w[2] > s.z0]  # Keith's towers stand on an open ground floor
        brick_wall(K, s, [(a, c, z, z + 1.5, False) for a, c, z in wins], jambs=False)
        for a, c, z in wins:
            glazing(K, s.M, a, c, z, z + 1.5, 2 if c - a > 1.6 else 1, 2, ALU, case=(tuple(shade(s.color, 0.85)), None, 0.0))
        if not word:
            return
        if broad[0] == 0:  # Canfield: across the middle of the block
            x, z, h = s.L / 2, 4.9, 1.25
        else:  # Keith: left of the wide window; a stacked word climbs on between the slim ones
            x, z, h = (3.2, 3.75, 4.5 / len(word)) if stacked else (2.25, 3.75, 0.85 if '\n' in word else 1.2)
        for i, line in enumerate(word.split('\n')[::-1]):
            serif(K, s.M @ at(x, 0, z + 1.28 * h * i), line, h, TRIM, stacked)
        K.lights.append((tuple(s.M @ Vector((x, -2.2, z - 0.8))), 0.5, 3.0))
    return f


def johnson_house(K, M, x):
    """Emblem and sign of The Johnson House: an impossible triangle in red, green and black with pale edges, over its
    name on a white board (logo from the owner; place and size after 10/02). x: middle, along the wall."""
    red, green, black = tint('b01f2e'), tint('15844a'), tint('0c0c0c')
    p = lambda *q: [((a - 572) / 910 * 1.75, (990 - c) / 910 * 1.75) for a, c in q]  # logo pixels -> metres, 1.75 m high
    top, apex, foot, heel = (498, 80), (498, 345), (848, 680), (365, 835)
    left, right = (130, 990), (1090, 835)
    bars = [(red, p((55, 840), left, apex, top)), (red, p(top, apex, (700, 680), foot)),
            (green, p(top, foot, right, (655, 80))), (green, p((455, 680), heel, right, foot)),
            (black, p(left, (1020, 990), right, heel)), (black, p(left, heel, (570, 470), apex))]
    E = M @ at(x, 0, 4.72)
    y0, y1 = (-0.05, -0.065) if K.near else (-2 * FAR_STEP, -3 * FAR_STEP)
    # each half of a bar lies on a slightly larger pale one, which shows as the line between the colours
    for color, pts in bars:
        for c, grow, y in ((TRIM, 0.022, y0), (color, -0.011, y1)):
            K.b.add([(a, y, z) for a, z in kit.offset(pts, grow)], [[0, 1, 2, 3]], c, 'decal', E)
    for pts in (bars[0], bars[2], bars[4]) if K.near else ():  # the pale edge is as thick as the emblem stands out
        o = kit.offset(pts[1], 0.022)
        K.b.add([(a, y, z) for y in (y0, 0) for a, z in o], [[k, k + 4, (k + 1) % 4 + 4, (k + 1) % 4] for k in range(4)], TRIM, 'decal', E)
    if K.near:
        K.b.box(M, x - 1.35, x + 1.35, -0.06, 0, 4.0, 4.44, TRIM, 'Y')
        serif(K, M @ at(x, -0.06, 4.12), 'JOHNSON HOUSE', 0.2, black, depth=0.012)
    else:
        K.b.quad(M, [(x - 1.35, y0, 4.0), (x + 1.35, y0, 4.0), (x + 1.35, y0, 4.44), (x - 1.35, y0, 4.44)], TRIM)
    K.lights.append((tuple(M @ Vector((x, -2.2, 4.1))), 0.5, 3.0))


def tower_entrance(letter=''):
    """Recess between two towers with a door: a dark fascia from wall to wall, its letter at the right end, a white lamp above (general/16)."""
    def f(K, s):
        SLOT(K, s)
        b, y = K.b, -1.05  # near the front of the recess, or the towers hide the letter from the side
        b.box(s.M, 0.01, s.L - 0.01, y, 0, 2.5, 3.05, IRON, 'Y')
        if K.near:
            if letter:
                serif(K, s.M @ at(s.L - 0.4, y, 2.6), letter, 0.36, TRIM, depth=0.03)
            b.box(s.M, 0.27, 0.33, -0.4, 0, 3.62, 3.68, TRIM, 'Y')  # beside the window
            b.revolve(s.M @ at(0.3, -0.4, 3.4), [(0.17, 0), (0.08, 0.13), (0.07, 0.28), (0.0, 0.32)], TRIM, 10)
    return f


def stepped(K, f, deg, faces, doors=None):
    """Canfield and Keith: a row of towers with narrow recesses between them, white dome skylights. faces, doors: by footprint edge."""
    cx, cy = (sum(p[i] for p in f) / len(f) for i in (0, 1))
    K.add(f, 11.0, SLOT, faces, roof=DORM_ROOF(2), color=DARK, doors=doors)
    t, box = turned(cx, cy, deg)

    def domes():
        for y in (-12.5, 0.0, 12.5):
            x, yy = K.local([t(2.4, y)])[0]
            prof = [(0.95, 0), (0.95, 0.35), (0.85, 0.7), (0.55, 1.0), (0.0, 1.15)]
            K.b.revolve(at(x, yy, 10.55), prof, TRIM, 12 if K.near else 6)
    K.extra = domes


def canfield(K, f):
    """Letters face the plaza to the west. Entrances A to C from north to south, and a lavender door at the road end (10/01, 10/02)."""
    front = lambda word='': tower_front(word, broad=(0, 0.45, 2.75))

    def johnson(K, s):
        front()(K, s)
        johnson_house(K, s.M, s.L / 2)
    door = lambda i, leaf=IRON: [dict(x=math.dist(f[i], f[i + 1]) / 2, w=1.4, h=2.3, color=IRON, leaf=leaf)]
    stepped(K, f, -25.7, {16: johnson, 20: front('ΣΦΕ'), 24: front('ΔΤΔ'), 28: front('ΣΚ'),
                          18: tower_entrance('A'), 22: tower_entrance('B'), 26: tower_entrance('C'), 30: tower_entrance()},
            {18: door(18), 22: door(22), 26: door(26), 30: door(30, LILAC)})


NAVY, COPPER, BRONZE = tint('1f3350'), tint('8fa9a4'), tint('4a4038')  # 11/01; 12/02: standing seams and their dark fascias
CLEAR, BEAM = 2.6, 3.3   # Keith's covered walk: headroom, top of its concrete beams
WALK_BACK = -2.2         # its back wall, in the frame of turned(); the towers' west face is at -6.2


def stair_lobby(K, s):
    """Back wall of the covered walk. Behind the ONE, FIRST GEN and chi omega bays: navy door and glazed stair, 11/01."""
    spots = [15.14 - y for y in (4.9, -4.5, -13.8)]  # left side of each lobby, seen from outside
    brick_wall(K, s, [(x, x + 3.9, 0, 2.45, False) for x in spots], z1=CLEAR + 0.05)
    b = K.b
    for x in spots:
        M = s.M @ at(x)
        y = RECESS if K.near else -FAR_STEP
        b.quad(M, [(0, y, 0), (1.1, y, 0), (1.1, y, 2.45), (0, y, 2.45)], NAVY)
        for i in range(2):
            K.pane(M, 1.1 + 1.4 * i, 2.5 + 1.4 * i, 0.14, 2.45, y, 'pane', 0.2)
        K.lights.append((tuple(M @ Vector((1.8, -1.2, 2.3))), 0.8, 3.2))
        if not K.near:
            continue
        for x0, x1, z0, z1, c in ((1.06, 1.14, 0, 2.45, NAVY), (2.47, 2.53, 0.14, 2.45, ALU), (3.84, 3.9, 0.14, 2.45, ALU), (1.14, 3.9, 0, 0.14, STONE), (1.14, 3.9, 2.38, 2.45, ALU)):
            b.box(M, x0, x1, y - 0.07, y, z0, z1, c, 'Y')
        b.box(M, 0.9, 0.95, y - 0.08, y, 0.9, 1.15, ALU, 'Y')
        b.box(M, 0.38, 0.72, y - 0.012, y, 1.35, 1.75, STONE, 'Y')  # the crest on the door


def keith(K, f):
    """Letters face the sunken court to the west (11/01, 11/02; the third tower was GIVE there
    and is First Gen now). Below them one walks behind brick piers, past the doors of three towers. The walk opens to the south as well: daylight shows there behind the last bay."""
    front = lambda word, stacked=False: tower_front(word, stacked, (1, 4.4, 6.5))
    stepped(K, f, 22.6, {2: front('ΚΚΓ'), 6: front('ONE', True), 10: front('FIRST\nGEN'), 14: front('ΧΩ')})
    c = [sum(p[i] for p in f) / len(f) for i in (0, 1)]
    t, box = turned(*c, 22.6)
    upper = K.volumes[-1]
    upper.z0, upper.base, upper.ghost = BEAM - 0.01, False, True  # a ghost, or it would hide the walls under it

    def south(K, s):  # in line with the windows above
        xs = [x for x in (3.87, 7.27)]
        brick_wall(K, s, [(x - 0.55, x + 0.55, 0.75, 2.25, False) for x in xs], jambs=False)
        for x in xs:
            glazing(K, s.M, x - 0.55, x + 0.55, 0.75, 2.25, 1, 2, ALU, case=(tuple(shade(s.color, 0.85)), None, 0.0))
    low = [f[0], f[1], t(WALK_BACK, 15.14), t(WALK_BACK, -19.83), *f[16:]]
    # the door to the east stays where the map's walk ends: footprint edge 24 is edge 12 here
    K.add(low, BEAM, SLOT, {2: stair_lobby, 3: south}, color=DARK, doors={12: [dict(x=5.52, w=1.8, h=2.4, canopy=PAL['coping'], cd=1.1)]})
    K.outline = low
    B = at(*K.local([c])[0]) @ Matrix.Rotation(math.radians(22.6), 4, 'Z')  # frame of turned()
    under = [*f[1:16], t(WALK_BACK, -19.83), t(WALK_BACK, 15.14)]
    K.ceilings.append((under, CLEAR, 11.0))
    lid(K, K.local(under), CLEAR, shade(STONE, 0.6), up=False)
    beam = lambda x0, x1, y0, y1: K.b.box(B, x0, x1, y0, y1, CLEAR, BEAM, STONE)
    tops = [15.15, 5.89, -3.49, -12.77]
    for i, y in enumerate(tops):
        end = y - 7.03
        for y0, y1 in ((y - 0.5, y), (end, end + 1.0)):
            pier = box(-6.2, -4.86, y0, y1)
            K.add(pier, BEAM, plain(), color=DARK, base=False)
            K.solids.append((pier, BEAM))
        beam(-6.24, -5.8, end + 1.0, y - 0.5)
        if i < 3:
            beam(-4.86, -4.5, tops[i + 1], end)
    beam(-4.86, WALK_BACK, -19.85, -19.45)
    if K.near:  # lamps in the ceiling
        for y in (11.6, 2.4, -7.0, -16.3):
            K.b.box(B, -3.9, -3.3, y - 0.15, y + 0.15, CLEAR - 0.06, CLEAR, TRIM, 'Z')
    K.lights += [(tuple(B @ Vector((-3.8, y, 2.2))), 0.7, 3.5) for y in (11.6, 2.4, -7.0, -16.3)]


def lobby_door(K, s):
    """Putney's court door: one charcoal leaf between full-height sidelights with a thick rail (Babson's film of the hall)."""
    x0, x1, z1 = 1.0, 4.0, 2.45
    brick_wall(K, s, [(x0, x1, 0, z1, False)])
    b, M, y = K.b, s.M @ at(x0), 0.12 if K.near else -FAR_STEP
    leaf = (0.98, 2.02)
    b.quad(M, [(leaf[0], y, 0), (leaf[1], y, 0), (leaf[1], y, z1), (leaf[0], y, z1)], IRON)
    for a, c in ((0, leaf[0]), (leaf[1], x1 - x0)):
        K.pane(M, a, c, 0.12, z1, y, 'pane', 0.15)
    K.lights.append((tuple(M @ Vector((1.5, -1.5, 2.5))), 0.8, 3.5))
    if not K.near:
        return
    K.pane(M, 1.32, 1.68, 1.25, 2.0, y - 0.02, 'pane', 0.15)  # small window in the leaf
    for a, c, lo, hi in ((0, 0.1, 0, z1), (0.92, 1.02, 0, z1), (1.98, 2.08, 0, z1), (2.9, 3.0, 0, z1), (0, 3, z1 - 0.1, z1), (0, 1, 0, 0.14), (2, 3, 0, 0.14), (0, 1, 0.9, 1.08), (2, 3, 0.9, 1.08), (1, 2, 2.12, 2.17)):
        b.box(M, a, c, y - 0.08, y, lo, hi, IRON, 'Y')
    b.box(M, 1.84, 1.88, y - 0.09, y, 0.95, 1.2, ALU, 'Y')
    b.box(M, -0.6, 3.6, -0.5, y, 0, 0.05, STONE, 'zY')
    b.box(M, -0.55, -0.25, -0.1, 0, 1.3, 1.65, PAL['gold'], 'Y')   # call box
    b.revolve(M @ at(3.4, 0, 2.1) @ Matrix.Rotation(math.pi / 2, 4, 'X'), [(0.11, 0), (0.11, 0.05), (0.0, 0.06)], PAL['fallRed'], 10)  # alarm


def louvre(K, s):
    brick_wall(K, s)
    y = -0.02 if K.near else -FAR_STEP
    K.b.quad(s.M, [(0.4, y, 0.5), (1.65, y, 0.5), (1.65, y, 2.5), (0.4, y, 2.5)], BRONZE)
    if K.near:
        for i in range(10):
            K.b.box(s.M, 0.4, 1.65, -0.08, -0.02, 0.55 + 0.2 * i, 0.63 + 0.2 * i, shade(ALU, 0.45), 'Y')


def putney(K, f):
    t, box = turned(228.2, -17.8, 21.9)
    B = at(*K.local([(228.2, -17.8)])[0]) @ Matrix.Rotation(math.radians(21.9), 4, 'Z')  # x east, y north along the court
    b = K.b
    # above the court lobby the brick is blank, 12/02
    K.add([*f[:35], t(-4.0, -7.46), *f[39:]], 11.0, lambda K, s: (plain() if s.z0 > 2 else SLOT)(K, s), roof=DORM_ROOF(4), color=DARK)
    glass = curtain([2.6, 3.2, 5.3, 5.9, 8.0, 8.6], 1.1, SLATE, {2: DARK, 4: DARK, 6: DARK}, kind='pane', lit=0.95)
    # glazed stair towers in the court
    for x0, x1, y0, y1 in ((-6.0, -2.5, 28.4, 33.3), (-5.9, -2.5, 9.5, 14.6), (0.1, 3.5, -22.5, -17.7)):
        K.add(box(x0, x1, y0, y1), 11.8, glass, roof=flat(SLATE, 0.5, GREY_ROOF), color=DARK, base=False)

    def shed(x0, x1, y0, y1, z0, z1, drop):
        """Standing-seam roof that falls to the west, with metal cheeks."""
        p = lambda x, y, z: tuple(B @ Vector((x, y, z)))
        b.slope([p(x0, y0, z0), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z0)], COPPER)
        b.quad(B, [(x0, y0, z0 - drop), (x1, y0, z0 - drop), (x1, y0, z1), (x0, y0, z0)], BRONZE)
        b.quad(B, [(x1, y1, z0 - drop), (x0, y1, z0 - drop), (x0, y1, z0), (x1, y1, z1)], BRONZE)
        b.box(B, x0 - 0.08, x0, y0 - 0.05, y1 + 0.05, z0 - drop, z0 + 0.03, BRONZE, 'X')
        if K.near:
            n = round((y1 - y0) / 0.45)
            for i in range(n + 1):
                R = B @ at(x0, y0 + (y1 - y0) * i / n, z0) @ Matrix.Rotation(-math.atan2(z1 - z0, x1 - x0), 4, 'Y')
                b.box(R, 0, math.hypot(x1 - x0, z1 - z0), -0.02, 0.02, 0, 0.05, shade(COPPER, 0.85), 'z')

    # The lobby, 12/01 and 12/02: a door to the north under a flat canopy, louvres, then a greenhouse with a lean-to
    # behind it, and a brick corner with a slot of glass. All of it stands on the map's footprint.
    X, EAVE, KNEE, HEAD, Y0, Y1 = -8.87, -7.6, 0.8, 2.35, -3.54, 1.2

    def greenhouse(K, s):
        west = s.edge == 3
        end = s.L if west else EAVE - X
        brick_wall(K, s, z1=KNEE)
        n = (6 if west else 1) if K.near else (3 if west else 1)
        for i in range(n):
            K.pane(s.M, end * i / n, end * (i + 1) / n, KNEE, HEAD, 0, 'pane', 0.35)
        if K.near:
            for i in range(n + 1):
                b.box(s.M, end * i / n - 0.04, end * i / n + 0.04, -0.08, 0.02, KNEE, HEAD, ALU, 'z')
            b.box(s.M, 0, end, -0.1, 0.02, KNEE, KNEE + 0.08, ALU)
            b.box(s.M, 0, end, -0.1, 0.02, HEAD - 0.06, HEAD + 0.04, ALU)
        if not west:  # its gable, and metal back to the brick corner
            b.quad(B, [(X, Y0, HEAD), (EAVE, Y0, HEAD), (EAVE, Y0, BEAM)], PAL['window'], 'pane')
            b.quad(B, [(EAVE, Y0, KNEE), (-5.26, Y0, KNEE), (-5.26, Y0, BEAM), (EAVE, Y0, BEAM)], BRONZE)

    def lean_to(K, v, runs, dz):
        b.quad(B, [(X, Y0, HEAD), (EAVE, Y0, BEAM), (EAVE, Y1, BEAM), (X, Y1, HEAD)], PAL['window'], 'pane')
        if K.near:
            for i in range(7):
                y = Y0 + (Y1 - Y0) * i / 6
                R = B @ at(X, y, HEAD) @ Matrix.Rotation(-math.atan2(BEAM - HEAD, EAVE - X), 4, 'Y')
                b.box(R, 0, math.hypot(EAVE - X, BEAM - HEAD), -0.04, 0.04, 0, 0.06, ALU, 'z')
        b.quad(B, [(EAVE, Y1, HEAD), (X, Y1, HEAD), (EAVE, Y1, BEAM)][::-1], BRONZE)  # cheek of the flat part beside it
        shed(EAVE, -4.0, Y0, Y1, BEAM + 0.3, 6.3, 0.3)

    K.add(box(X, -4.0, Y1, 3.12), BEAM, plain(), {2: lobby_door, 3: louvre}, roof=flat(BRONZE, 0.55, GREY_ROOF, 0.12), color=DARK, base=False)
    K.add(box(X, -4.0, Y0, Y1), BEAM, greenhouse, roof=lean_to, color=DARK, base=False, lining=False)
    for x0, y0, y1 in ((-9.2, 3.12, 4.7), (-6.5, 4.7, 8.6)):  # canopy, stepping back along the wall; white underneath
        b.box(B, x0, -4.0, y0, y1, BEAM - 0.55, BEAM, BRONZE, 'zX')
        b.quad(B, [(x0, y0, BEAM - 0.55), (x0, y1, BEAM - 0.55), (-4.0, y1, BEAM - 0.55), (-4.0, y0, BEAM - 0.55)], TRIM)

    def corner(K, s):
        tall = curtain([1.0, 2.6, 3.2, 5.3, 5.9, 8.0, 8.6], 0.6, SLATE, {3: BRONZE, 5: BRONZE, 7: BRONZE}, kind='pane', lit=0.6)
        from copy import copy
        a, g = copy(s), copy(s)
        a.x1 = g.x0 = min(2.6, s.L) if s.edge == 3 else 0.0
        if a.x1 > a.x0:
            brick_wall(K, a)
        tall(K, g)
    K.add(box(-5.26, -4.0, -7.45, -3.55), 9.9, corner, roof=lambda K, v, runs, dz: shed(-5.26, -2.2, -7.45, -3.55, 10.4, 12.1, 0.5), color=DARK, base=False)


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
    """PROVISIONAL, no ground photo: joined pale ribbed-metal sheds with low roofs and a round blue entrance drum
    (Building-refs/notes/halls.md 19). Outlines and roof colors from aerial/01; heights are estimates."""
    t, box = turned(-140.0, -147.0, -38.1)
    pale, blue = PAL['white'], tint('3f6596')
    metal = ribbed(pale, 0.0, pale, 1.8)
    shed_ = lambda rise, color, q=None: gable(rise, 0.25, color, q, wall=pale, fascia=ALU, cap=False)  # a dark cap would read as a dashed line on the pale roofs
    white, grey = PAL['roofFlat'], shade(PAL['hvac'], 0.85)
    K.add(box(-70.9, -21.95, -14.8, 23.7), 6.8, metal, base=False, color=pale, roof=shed_(2.0, grey))
    K.add(box(-74.3, -11.8, -57.0, -19.55), 6.8, metal, base=False, color=pale, roof=shed_(2.2, white))
    K.add(box(2.4, 64.9, -11.5, 25.9), 6.8, metal, base=False, color=pale, roof=shed_(2.2, white))
    # low link between them: flat with machines, its north end under a brown-grey roof
    q = box(-13.0, 2.4, -7.5, 29.0)
    K.add(q, 5.0, metal, base=False, color=pale, roof=shed_(0.8, shade(PAL['shingle'], 1.25), [q[1], q[2], q[3], q[0]]))
    K.add([*pick(f, 40, 0, 1, 6, 7, 8, 9, 10, 11, 12), t(-11.8, -19.55), *pick(f, 16, 17, 18, 19), t(20.35, 25.9), t(42.7, 25.9), *f[31:40]], 4.3, metal, base=False, color=pale,
          roof=flat(ALU, 0.35, PAL['hvac'], units=6))
    # entrance drum with a dark flat roof; the doors face the parking lot
    c = t(25.5, -11.4)
    K.add(ring(*c, 5.2, 20, math.radians(-38.1 - 90 - 9)), 8.4, drum, base=False, color=blue, roof=flat(shade(blue, 0.7), 0.35, shade(IRON, 1.6)))


def drum(K, s):
    b, M = K.b, s.M
    b.quad(M, [(s.x0, 0, s.z0), (s.x1, 0, s.z0), (s.x1, 0, s.z1), (s.x0, 0, s.z1)], s.color)
    if s.edge in (18, 19, 0, 1, 2) and s.z0 < 1:  # glazed entrance
        for lo, hi in ((0.05, 2.4), (2.5, 3.1)):
            K.pane(M, s.x0 + 0.06, s.x1 - 0.06, lo, hi, -0.03 if K.near else -FAR_STEP, 'pane', 0.08)
        if K.near:
            for x in (s.x0, (s.x0 + s.x1) / 2, s.x1):
                b.box(M, x - 0.04, x + 0.04, -0.08, 0, 0, 3.15, TRIM, 'YzZ')
            for z in (2.45, 3.15):
                b.box(M, s.x0, s.x1, -0.07, 0, z - 0.05, z + 0.05, TRIM, 'YxX')
        b.box(M, s.x0 - 0.1, s.x1 + 0.1, -1.0, 0, 3.3, 3.6, TRIM, 'Y')
        K.lights.append((tuple(M @ Vector(((s.x0 + s.x1) / 2, -2.0, 2.4))), 0.3, 2.6))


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
# 27 Glavin Family Chapel. Numbers like 27/06 are photos in Building-refs/photos.

ROCK, SMOOTH, LEAD, SILVER, AQUA = shade(tint('c9c1b8'), 1.4), tint('c2bab1'), tint('7b7774'), tint('dfe2e4'), tint('b4dbe2')
UPPER = 2.52   # chapel floor and patio above the lower door, as built in js/world/sites.js (3.5 m in reality)
CHAPEL_H = UPPER + 9.1  # a 30-foot cube stands on the upper floor


def blocks(K, M, x0, x1, z0, z1, holes=(), color=ROCK, tris=()):
    """Rock-faced granite in courses, with rectangular holes (x0, x1, z0, z1) and extra triangles of (x, z)."""
    s = kit.TEX_SIZE['brick']
    off = (M.translation.x * 0.37 + M.translation.y * 0.61) % 1
    uv = lambda x, z: (x / s * 0.27 + off, z / s * 0.25)
    cut = lambda a, b, k: {a, b, *(round(v, 3) for o in holes for v in o[k:k + 2] if a < v < b),
                           *(a + (b - a) * i / math.ceil((b - a) / 2.4) for i in range(math.ceil((b - a) / 2.4)) if K.near)}
    xs, zs = sorted(cut(x0, x1, 0)), sorted(cut(z0, z1, 2))
    for zi, zj in zip(zs, zs[1:]):
        for xi, xj in zip(xs, xs[1:]):
            if not any(o[0] < (xi + xj) / 2 < o[1] and o[2] < (zi + zj) / 2 < o[3] for o in holes):
                q = [(xi, zi), (xj, zi), (xj, zj), (xi, zj)]
                K.b.quad(M, [(x, 0, z) for x, z in q], color, 'brick', [uv(*p) for p in q])
    for t in tris:
        K.b.quad(M, [(x, 0, z) for x, z in t], color, 'brick', [uv(*p) for p in t])


def mullions(K, M, x0, x1, bays, rows, doors=(), z0=UPPER):
    """The chapel's window wall (27/02, 27/03): in each bay two slim panes beside a broad one, which is halved above
    the fourth row. rows: heights of the bars above z0. doors: bays with a double door in the broad pane."""
    b, w = K.b, (x1 - x0) / bays
    if not K.near:
        b.quad(M, [(x0, -FAR_STEP, z0), (x1, -FAR_STEP, z0), (x1, -FAR_STEP, z0 + rows[-1]), (x0, -FAR_STEP, z0 + rows[-1])], TRIM)
    for i in range(bays):
        a = x0 + w * i
        for j, (lo, hi) in enumerate(zip([0, *rows], rows)):
            cuts = ([0, 0.17, 0.26, 0.5, 0.74, 0.83, 1] if j >= 3 else [0, 0.17, 0.26, 0.74, 0.83, 1]) if K.near else [0, 0.5, 1]
            for c, d in zip(cuts, cuts[1:]):
                g = 0.0 if K.near else 0.07
                lit = 0.04 + 0.32 * K.rnd.random() + 0.03 * j
                K.pane(M, a + c * w + g, a + d * w - g, z0 + lo + g, z0 + hi - g, 0.0 if K.near else -2 * FAR_STEP, 'pane' if j < 4 else 'glass', lit)
                if K.near and c:
                    b.box(M, a + c * w - 0.03, a + c * w + 0.03, -0.09, 0, z0 + lo, z0 + hi, TRIM, 'YzZ')
        if i in doors:
            D = M @ at(a + w * 0.5, 0, z0)
            for x in (-0.26 * w, 0, 0.26 * w) if K.near else ():
                b.box(D, x - 0.07, x + 0.07, -0.14, 0, 0, rows[0], TRIM, 'YzZ')
            for z, t in ((0.12, 0.12), (1.05, 0.05), (rows[0] - 0.08, 0.08)) if K.near else ():
                b.box(D, -0.26 * w, 0.26 * w, -0.12, 0, z - t, z + t, TRIM, 'YxX')
            for x in (-0.13, 0.13) if K.near else ():  # long pull bars
                b.box(D, x - 0.02, x + 0.02, -0.2, -0.16, 0.65, 1.75, ALU)
    if K.near:
        for i in range(bays + 1):
            x = min(max(x0 + w * i, x0 + 0.06), x1 - 0.06)
            b.box(M, x - 0.06, x + 0.06, -0.15, 0, z0, z0 + rows[-1], TRIM, 'YzZ')
        for j, z in enumerate([0.06, *rows]):
            b.box(M, x0, x1, -0.11, 0, z0 + z - 0.04, z0 + z + 0.04, TRIM, 'Y')
            if j in (1, 3, 5):  # double bars
                b.box(M, x0, x1, -0.11, 0, z0 + z + 0.1, z0 + z + 0.17, TRIM, 'Y')


ROWS = [2.35, 3.0, 4.4, 5.05, 5.75, 7.1, 7.8]
NOTCH = 1.3  # the north-east corner is cut this far back for the slot window
NOTCH_Z = (3.6, 9.6)


def chapel(K, f):
    top = UPPER + ROWS[-1]

    def west(K, s):  # full-height glass on the patio, a granite pier at the north end
        blocks(K, s.M, 0, s.L, 0, UPPER)
        blocks(K, s.M, 0, 1.55, UPPER, CHAPEL_H)
        blocks(K, s.M, 1.55, s.L, top, CHAPEL_H)
        mullions(K, s.M, 1.55, s.L, 4, ROWS, doors=(0, 3))

    def south(K, s):  # the same grid above the granite base, a plain door near the south-east corner (27/04)
        blocks(K, s.M, 0, s.L, 0, UPPER)
        blocks(K, s.M, s.L - 1.35, s.L, UPPER, CHAPEL_H)
        blocks(K, s.M, 0, s.L - 1.35, top, CHAPEL_H)
        mullions(K, s.M, 0, s.L - 1.35, 4, ROWS)
        D, y = s.M @ at(s.L - 3.0), -0.04 if K.near else -FAR_STEP
        K.b.box(D, -0.62, 0.62, y, 0, 0, 2.25, SMOOTH, 'Yz')
        K.b.box(D, -0.5, 0.5, 2 * y, y, 0.02, 2.12, tint('a39b8c'), 'Yz')
        if K.near:
            K.b.box(D, 0.36, 0.42, -0.14, -0.08, 0.95, 1.1, ALU, 'Y')
            K.b.box(D, 0.85, 1.05, -0.16, 0, 2.3, 2.5, IRON, 'Y')  # wall light

    def east(K, s):
        """Granite with the steeple's slot near the south end, two splayed base windows and the cut corner."""
        M, b, L = s.M, K.b, s.L
        c, hw, z0 = 2.75, 0.72, 6.1   # slot
        base = [(2.2, 3.25), (3.65, 4.7)]
        holes = [(c - hw, c + hw, z0, CHAPEL_H + 1), (L - NOTCH, L, *notch_box())]
        if K.near:
            holes += [(p, q, 0.45, 1.95) for p, q in base]
        blocks(K, M, 0, L, 0, CHAPEL_H, holes, tris=[[(L - NOTCH, NOTCH_Z[1]), (L, NOTCH_Z[1] + NOTCH), (L - NOTCH, NOTCH_Z[1] + NOTCH)]])
        y = 0.5
        panel(K, M, c - hw, c + hw, z0, CHAPEL_H - 0.1, IRON, y) if K.near else b.quad(M, [(c - hw, 0.02, z0), (c + hw, 0.02, z0), (c + hw, 0.02, CHAPEL_H), (c - hw, 0.02, CHAPEL_H)], IRON)
        for x0, x1 in ((c - hw, c - 0.32), (c + 0.32, c + hw)):  # glass on both sides of the blade
            for j in range(3):
                h = (CHAPEL_H - 0.7 - z0) / 3
                K.pane(M, x0 + 0.05, x1, z0 + h * j + 0.05, z0 + h * (j + 1) - 0.05, y - 0.03 if K.near else -FAR_STEP, 'pane', 0.12)
        if K.near:
            for x0, x1, sgn in ((c - hw, c - hw, 1), (c + hw, c + hw, -1)):
                q = [(x0, 0, z0), (x0, 0, CHAPEL_H), (x0, y, CHAPEL_H), (x0, y, z0)]
                b.quad(M, q if sgn < 0 else q[::-1], SMOOTH)
            b.quad(M, [(c - hw, 0, z0), (c + hw, 0, z0), (c + hw, y, z0), (c - hw, y, z0)], SMOOTH)
            for x in (c - hw - 0.17, c + hw + 0.17):  # smooth stone jambs
                b.box(M, x - 0.17, x + 0.17, -0.03, 0, z0 - 0.35, CHAPEL_H, SMOOTH, 'YzZ')
            b.box(M, c - hw, c + hw, -0.03, 0, z0 - 0.35, z0, SMOOTH, 'YxX')
            for p, q in base:
                splay(K, M, p, q)
            for x0, x1, a, d in ((1.95, 4.95, 1.95, 2.25), (1.95, 4.95, 0.15, 0.45), (1.95, 2.2, 0.45, 1.95), (3.25, 3.65, 0.45, 1.95), (4.7, 4.95, 0.45, 1.95)):
                b.box(M, x0, x1, -0.03, 0, a, d, SMOOTH, 'Y')
        else:
            b.quad(M, [(1.95, -FAR_STEP, 0.15), (4.95, -FAR_STEP, 0.15), (4.95, -FAR_STEP, 2.25), (1.95, -FAR_STEP, 2.25)], SMOOTH)
            for p, q in base:
                K.pane(M, p + 0.2, q - 0.2, 1.15, 1.85, -2 * FAR_STEP, 'pane', 0.3)
        K.extra = lambda: steeple(K, M @ at(c, 0.18))
        corner_slot(K, M, L)

    def north(K, s):
        end = s.x0 < 0.1
        blocks(K, s.M, s.x0, s.x1, s.z0, CHAPEL_H, [(0, NOTCH, *notch_box())] if end else [],
               tris=[[(0, NOTCH_Z[1] + NOTCH), (NOTCH, NOTCH_Z[1]), (NOTCH, NOTCH_Z[1] + NOTCH)]] if end else [])
        if end and K.near:  # fire alarm box, 27/01
            K.b.box(s.M, 1.2, 1.5, -0.14, 0, 1.45, 1.9, tint('b5241f'), 'Y')

    K.add(f, CHAPEL_H, faces={0: south, 1: east, 2: north, 3: west}, base=False, lining=False, roof=flat(SMOOTH, 0.16, tint('8a6f5d'), 0.35, 0.03))
    # the lobby follows the stair; outline from the survey's building mask and aerial/03
    lob = [(96.2, 190.6), (103.7, 190.6), (103.7, 193.0), (105.3, 194.45), (105.05, 195.72), (103.0, 196.3), (101.0, 196.78), (99.2, 196.84), (97.6, 196.72), (96.2, 196.5)]
    K.add(lob, UPPER + 4.1, lobby_wall, base=False, lining=False, roof=lobby_roof)
    K.solids.append((lob, UPPER + 4.1))


def notch_box():
    return NOTCH_Z[0], NOTCH_Z[1] + NOTCH


def splay(K, M, p, q):
    """Small square window at the back of a funnel that opens downwards (27/06)."""
    b, d, m = K.b, 0.42, (p + q) / 2
    x0, x1, z0, z1 = m - 0.27, m + 0.27, 1.2, 1.8
    K.pane(M, x0, x1, z0, z1, d, 'pane', 0.3)
    K.frame(M @ at(x0, 0, z0), x1 - x0, z1 - z0, 1, 1, TRIM, d)
    out = [(p, 0, 0.45), (q, 0, 0.45), (q, 0, 1.95), (p, 0, 1.95)]
    back = [(x0, d, z0), (x1, d, z0), (x1, d, z1), (x0, d, z1)]
    for i in range(4):
        j = (i + 1) % 4
        b.quad(M, [out[i], out[j], back[j], back[i]], SMOOTH)


def corner_slot(K, M, L):
    """Tall window across the cut north-east corner, under a pointed hood (27/01). M: the east wall's frame."""
    b, (z0, z1), n = K.b, NOTCH_Z, NOTCH
    p, q, c = (L - n, 0), (L, n), (L, 0)   # on the east face, on the north face, the corner itself
    F = M @ kit.frame(p, q)
    w = math.dist(p, q)
    sill = [(*p, z0), (*c, z0), (*q, z0)]
    b.quad(M, sill, SMOOTH)
    hood = [(*q, z1), (*c, z1 + n), (*p, z1)]
    b.quad(M, hood, shade(SMOOTH, 0.8))
    m, hw = w / 2, 0.24
    if K.near:
        d = 0.0
        for x0, x1 in ((0, m - hw), (m + hw, w)):
            b.wall(F, x0, x1, z0, z1, SMOOTH, mat='paint', cell=2.0)
        rows = [z0 + (z1 - z0) * k for k in (0, 0.06, 0.32, 0.6, 0.9, 1)]
        for lo, hi in zip(rows, rows[1:]):
            K.pane(F, m - hw, m + hw, lo, hi, 0.02, 'glass', 0.1)
            b.box(F, m - hw, m + hw, -0.05, 0.02, hi - 0.03, hi + 0.03, TRIM, 'Y')
        for x in (m - hw, m + hw):
            b.box(F, x - 0.035, x + 0.035, -0.05, 0.02, z0, z1, TRIM, 'YzZ')
        # smooth stone border on both faces
        for A, x in ((M, L - n - 0.2), (M @ kit.frame(c, q), n + 0.2)):
            b.box(A, x - 0.2, x + 0.2, -0.03, 0, z0 - 0.3, z1 + 0.1, SMOOTH, 'Y')
        for A, a, d in ((M, L - n, L), (M @ kit.frame(c, q), 0, n)):
            b.box(A, a, d, -0.03, 0, z0 - 0.3, z0, SMOOTH, 'Y')
            e = 1 if A is M else -1
            u, v = (a, d) if e > 0 else (d, a)   # foot of the hood, corner
            band = [(u, -0.03, z1), (v, -0.03, z1 + n), (v, -0.03, z1 + n + 0.45), (u - e * 0.3, -0.03, z1 + 0.18)]
            b.quad(A, band if e > 0 else band[::-1], SMOOTH)
    else:
        b.quad(F, [(0, 0, z0), (w, 0, z0), (w, 0, z1), (0, 0, z1)], SMOOTH)
        K.pane(F, m - hw, m + hw, z0, z1, -FAR_STEP, 'glass', 0.1)


def steeple(K, C):
    """Lead blade: an upside-down half cone in the slot, carrying a sail and two silver ribbons (27/04, 27/06)."""
    b, H, n = K.b, CHAPEL_H, 16 if K.near else 8
    b.revolve(C, [(0.06, 5.55), (0.2, 6.4), (0.62, 9.6), (0.98, H + 1.15), (0.9, H + 1.15), (0.6, H + 0.3)], shade(LEAD, 1.5), n)
    if K.near:
        for z in (7.0, 8.4, 9.8, 11.2):
            r = 0.2 + (z - 6.4) / (H + 1.15 - 6.4) * 0.78
            b.revolve(C @ at(z=z), [(r + 0.0, 0), (r + 0.03, 0.02), (r + 0.02, 0.05)], shade(LEAD, 0.75), n)
    z = H + 0.4
    ribbon(b, C, [(0.0, z, 0.1), (0.02, z + 2.2, 0.22), (0.06, z + 4.4, 0.6), (0.2, z + 5.0, 0.66)], 0.07, cap=0.7)
    k = 14 if K.near else 7
    arc = [math.radians(255 - 170 * i / k) for i in range(k + 1)]
    ribbon(b, C @ at(y=-0.12), [(-0.05 + 1.25 * math.cos(a) * 0.95, z + 2.55 + 1.75 * math.sin(a), 0.1 + 0.32 * math.sin(math.pi * i / k)) for i, a in enumerate(arc)], 0.16)
    ribbon(b, C @ at(y=0.12), [(0.1, z, 0.1), (0.42, z + 0.9, 0.24), (1.2, z + 2.0, 0.26), (1.28, z + 2.2, 0.26), (0.75, z + 3.1, 0.2), (0.35, z + 4.3, 0.08)], 0.14)


def ribbon(b, M, path, d, cap=0.0):
    """Metal strip in the wall plane through (x, z, width), d thick. cap: how much higher its last corner reaches."""
    left, right = [], []
    for i, (x, z, w) in enumerate(path):
        (ax, az, _), (bx, bz, _) = path[max(0, i - 1)], path[min(len(path) - 1, i + 1)]
        L = math.hypot(bx - ax, bz - az) or 1
        nx, nz = -(bz - az) / L * w / 2, (bx - ax) / L * w / 2
        e = cap if i == len(path) - 1 else 0
        left.append((x + nx, z + nz + e))
        right.append((x - nx, z - nz))
    for i in range(len(path) - 1):
        p, q, r, s = right[i], right[i + 1], left[i + 1], left[i]
        v = [(x, y, zz) for y in (-d / 2, d / 2) for x, zz in (p, q, r, s)]
        b.add(v, [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [2, 6, 7, 3]], SILVER, 'paint', M)


GLASS_Z = (UPPER + 0.98, UPPER + 3.2)  # the lobby's window band


def lobby_wall(K, s):
    """Granite base, a band of pale glass in white bars; at the east end a glazed strip down to the lower door."""
    b, M, (g0, g1) = K.b, s.M, GLASS_Z
    L, e = s.x1 - s.x0, s.edge
    if e == 1:
        rows, cols, x0 = [0, 2.3, 2.75, 3.4, 4.3, 5.0, g1], [0, 0.42, 1.58, 2.06], s.x1 - 2.06
        if not K.near:
            b.quad(M, [(s.x0, -FAR_STEP, 0), (s.x1, -FAR_STEP, 0), (s.x1, -FAR_STEP, g1), (s.x0, -FAR_STEP, g1)], TRIM)
        for j, (lo, hi) in enumerate(zip(rows, rows[1:])):
            for i, (a, c) in enumerate(zip(cols, cols[1:])):
                g = 0 if K.near else 0.06
                if j in (1, 2) and K.near:
                    b.quad(M, [(x0 + a, 0, lo), (x0 + c, 0, lo), (x0 + c, 0, hi), (x0 + a, 0, hi)], AQUA)
                else:
                    K.pane(M, x0 + a + g, x0 + c - g, lo + g, hi - g, 0 if K.near else -2 * FAR_STEP, 'glass', 0.08 + 0.02 * j)
        if K.near:
            for a in cols:
                b.box(M, x0 + a - 0.04, x0 + a + 0.04, -0.08, 0, 0, g1, TRIM, 'YzZ')
            for z in rows[1:]:
                b.box(M, x0, x0 + 2.06, -0.07, 0, z - 0.035, z + 0.035, TRIM, 'YxX')
            for a, c, lo, hi in ((0.42, 0.62, 0, 2.3), (1.38, 1.58, 0, 2.3), (0.62, 1.38, 0, 0.3), (0.62, 1.38, 2.1, 2.3)):  # white leaf
                b.box(M, x0 + a, x0 + c, -0.1, 0, lo, hi, TRIM, 'Y')
            b.box(M, x0 + 1.42, x0 + 1.46, -0.2, -0.14, 0.75, 1.6, ALU)
        K.lights.append((tuple(M @ Vector((1.1, -1.8, 2.4))), 0.5, 2.6))
        return
    west = e == 9
    span = s.x1 - 2.35 if west else s.x1
    blocks(K, M, s.x0, s.x1, s.z0, g0 if not west else UPPER)
    if west:
        blocks(K, M, s.x0, span, UPPER, g0)
    n = max(1, round((span - s.x0) / 1.5))
    if not K.near:
        b.quad(M, [(s.x0, -FAR_STEP, g0), (span, -FAR_STEP, g0), (span, -FAR_STEP, g1), (s.x0, -FAR_STEP, g1)], TRIM)
    for i in range(n):
        a, c = s.x0 + (span - s.x0) * i / n, s.x0 + (span - s.x0) * (i + 1) / n
        for j in range(3):
            lo, hi, g = g0 + (g1 - g0) * j / 3, g0 + (g1 - g0) * (j + 1) / 3, 0 if K.near else 0.06
            if e in (2, 3) and K.near:  # the two frosted panels at the corner, 27/01
                b.quad(M, [(a, 0, lo), (c, 0, lo), (c, 0, hi), (a, 0, hi)], AQUA)
            else:
                K.pane(M, a + g, c - g, lo + g, hi - g, 0 if K.near else -2 * FAR_STEP, 'glass', 0.05 + 0.2 * K.rnd.random())
        if K.near:
            b.box(M, a - 0.04, a + 0.04, -0.07, 0, g0, g1, TRIM, 'YzZ')
    if K.near:
        b.box(M, span - 0.04, span + 0.04, -0.07, 0, g0, g1, TRIM, 'YzZ')
        for j in range(4):
            z = g0 + (g1 - g0) * j / 3
            b.box(M, s.x0, span, -0.06, 0, z - 0.035, z + 0.035, TRIM, 'YxX')
    K.lights.append((tuple(M @ Vector(((s.x0 + span) / 2, -1.2, g0 + 1.1))), 0.55, 1.6))
    if e == 2 and K.near:  # name cut into the base, 27/06
        for text, z in (('GLAVIN FAMILY', 1.8), ('CHAPEL', 1.45)):
            sign(K, M @ at((s.x0 + s.x1) / 2, -0.02, z), text, 0.2, shade(IRON, 0.8), 0.24)
    if west:  # double doors at patio level under a thin dark canopy, 27/05
        D = M @ at(span + 1.05, 0, UPPER)
        h = 2.3
        K.b.quad(M, [(span - 0.1, 0.02, UPPER), (s.x1, 0.02, UPPER), (s.x1, 0.02, g1), (span - 0.1, 0.02, g1)], TRIM)
        if K.near:
            for x0, x1 in ((-0.95, 0), (0, 0.95)):
                K.pane(D, x0, x1, 0, h, 0, 'glass', 0.05)
                for a, c in ((x0, x0 + 0.12), (x1 - 0.12, x1)):
                    b.box(D, a, c, -0.08, 0, 0, h, TRIM, 'YzZ')
                for z, t in ((0.12, 0.12), (1.0, 0.04), (h - 0.07, 0.07)):
                    b.box(D, x0, x1, -0.08, 0, z - t, z + t, TRIM, 'YxX')
            for x in (-0.17, 0.17):
                b.box(D, x - 0.02, x + 0.02, -0.16, -0.12, 0.6, 1.7, IRON)
            K.pane(D, -0.95, 1.2, h + 0.35, g1 - UPPER, 0, 'glass', 0.08)
        else:
            K.pane(D, -0.95, 0.95, 0, g1 - UPPER, -FAR_STEP, 'glass', 0.06)
        b.box(D, -2.3, 1.25, -1.15, 0.0, h + 0.1, h + 0.32, LEAD, 'Y')
        blocks(K, M, span + 2.0, s.x1, UPPER, g1)


def lobby_roof(K, v, runs, dz):
    z0, z1 = GLASS_Z[1], v.h
    lid(K, v.pts, z1 - 0.12, shade(LEAD, 0.85))
    for pts, closed in runs:
        K.b.sweep(pts, [(0, z0), (0.1, z0), (0.1, z1), (-0.25, z1), (-0.25, z1 - 0.15)], LEAD, closed)
        if K.near:  # standing seams
            for p, q in zip(pts, pts[1:]):
                M, L = kit.frame(p, q), math.dist(p, q)
                for i in range(round(L / 0.5)):
                    x = (i + 0.5) * L / round(L / 0.5)
                    K.b.box(M, x - 0.018, x + 0.018, -0.14, -0.1, z0, z1, shade(LEAD, 0.8), 'YzZ')


# ---------------------------------------------------------------------------
# 7 Trim Dining Hall with Roger's Pub. The pub wing follows photos 7/01-13. The main hall is PROVISIONAL: its blocks
# and roof machines come from aerial/02, the bow's glass from the inside (7/15, 7/16) and the edge of 7/07, the arts
# entrance from 7/14; its main doors from photos by the owner; nobody has photographed its other walls, so they stay plain.

BLUE_STEEL = tint('2f5485')
CONCRETE = tint('b9b4a8')


def segment(K, s, x, w, sill, spring, rise, color, lit=None):
    """White window of three lights under a shallow brick arch, over a panelled white base (7/03, 7/05).
    Its brick opening has to be cut to the top of the arch; the corners are filled here."""
    b, M, hw, y = K.b, s.M, w / 2, RECESS_W if K.near else -2 * FAR_STEP
    R = (hw * hw + rise * rise) / (2 * rise)
    arc = lambda u, r=0.0: spring + rise - R + math.sqrt(max(0, (R + r) ** 2 - u * u))
    us = [-hw + w * i / 10 for i in range(11)]
    if K.near:
        t = kit.TEX_SIZE['brick']
        for u, v in zip(us, us[1:]):
            q = [(x + u, 0, arc(u)), (x + v, 0, arc(v)), (x + v, 0, spring + rise), (x + u, 0, spring + rise)]
            b.quad(M, q, color, 'brick', [(p[0] / t, p[2] / t) for p in q])
            b.quad(M, [(x + u, 0, arc(u)), (x + u, y, arc(u)), (x + v, y, arc(v)), (x + v, 0, arc(v))], TRIM)
            b.quad(M, [(x + u, -0.02, arc(u)), (x + v, -0.02, arc(v)), (x + v * 1.1, -0.02, arc(v) + 0.42), (x + u * 1.1, -0.02, arc(u) + 0.42)], shade(color, 0.82))  # soldier course
        for u in (-hw, hw):
            q = [(x + u, 0, sill), (x + u, 0, spring), (x + u, y, spring), (x + u, y, sill)]
            b.quad(M, q if u > 0 else q[::-1], TRIM)
    base = sill + 0.6
    b.quad(M, [(x - hw, y, sill), (x + hw, y, sill)] + [(x + u, y, arc(u)) for u in us[::-1]], TRIM)
    d = y - 0.01 if K.near else y - FAR_STEP
    e = 0.27 * w
    for a, c in ((-hw + 0.1, -e - 0.05), (-e + 0.05, e - 0.05), (e + 0.05, hw - 0.1)):
        K.pane(M, x + a, x + c, base, spring - 0.75, d, 'pane', lit)
        top = [(x + u, d, min(arc(u), spring + rise) - 0.1) for u in [a + (c - a) * i / 4 for i in range(5)]]
        b.quad(M, [(x + a, d, spring - 0.6), (x + c, d, spring - 0.6)] + top[::-1], PAL['window'], 'pane')
        if K.near:
            n = 4 if c - a > 1.1 else 2
            for i in range(1, n):
                u = a + (c - a) * i / n
                for lo, hi in ((base, spring - 0.75), (spring - 0.6, arc(u) - 0.1)):
                    b.quad(M, [(x + u - 0.02, d - 0.01, lo), (x + u + 0.02, d - 0.01, lo), (x + u + 0.02, d - 0.01, hi), (x + u - 0.02, d - 0.01, hi)], TRIM)
            for z in [base + (spring - 0.75 - base) * i / 4 for i in (1, 2, 3)] + [spring - 0.15]:
                b.quad(M, [(x + a, d - 0.01, z - 0.02), (x + c, d - 0.01, z - 0.02), (x + c, d - 0.01, z + 0.02), (x + a, d - 0.01, z + 0.02)], TRIM)


RECESS_W = 0.14
CROWN = [(0.0, -0.62), (0.06, -0.58), (0.08, -0.3), (0.3, -0.12), (0.42, -0.1), (0.42, 0.04), (-0.3, 0.06)]  # white cornice of bay and entrance


def crown(color=TRIM, deck=PAL['roofFlat']):
    def r(K, v, runs, dz):
        lid(K, v.pts, v.h + 0.03, deck)
        for pts, closed in runs:
            K.b.sweep(pts, [(o, v.h + z) for o, z in (CROWN if K.near else CROWN[1::2])], color, closed)
    return r


def grid(K, M, x0, x1, z0, z1, cols, rows, y=0.0, lit=0.15, bar=0.025):
    """One pane with thin white glazing bars."""
    y = y if K.near else y - 2 * FAR_STEP
    K.pane(M, x0, x1, z0, z1, y, 'pane', lit)
    if K.near:
        for i in range(1, cols):
            x = x0 + (x1 - x0) * i / cols
            K.b.quad(M, [(x - bar, y - 0.02, z0), (x + bar, y - 0.02, z0), (x + bar, y - 0.02, z1), (x - bar, y - 0.02, z1)], TRIM)
        for j in range(1, rows):
            z = z0 + (z1 - z0) * j / rows
            K.b.quad(M, [(x0, y - 0.02, z - bar), (x1, y - 0.02, z - bar), (x1, y - 0.02, z + bar), (x0, y - 0.02, z + bar)], TRIM)


def pub_porch(K, s):
    """White glazed vestibule: doors to the west, tall windows to the north (7/02, 7/13)."""
    M, b = s.M, K.b
    b.wall(M, s.x0, s.x1, s.z0, s.z1, TRIM, mat='paint', cell=2)
    if s.x1 - s.x0 < 2.2:
        return
    m = (s.x0 + s.x1) / 2
    y = -0.03
    if s.edge == 3:
        for a, c in ((-0.86, -0.03), (0.03, 0.86)):
            grid(K, M, m + a + 0.12, m + c - 0.12, 0.95, 2.2, 3, 3, y, 0.05)
            grid(K, M, m + a + 0.12, m + c - 0.12, 0.25, 0.75, 3, 1, y, 0.05)
        for a, c in ((-1.4, -1.0), (1.0, 1.4)):
            grid(K, M, m + a, m + c, 0.25, 2.3, 2, 6, y, 0.05)
        grid(K, M, m - 1.4, m + 1.4, 2.5, 3.2, 9, 2, y, 0.05)
        if K.near:
            for x in (-0.07, 0.07):
                b.box(M, m + x - 0.02, m + x + 0.02, -0.13, -0.05, 0.9, 1.3, ALU)
            for x in (-0.93, 0.93, 0.0):
                b.box(M, m + x - 0.03, m + x + 0.03, -0.06, 0, 0, 2.4, TRIM, 'YzZ')
            b.box(M, m - 1.6, m + 1.6, -0.9, 0, 0, 0.03, GRANITE, 'zY')
        K.lights.append((tuple(M @ Vector((m, -1.8, 2.6))), 0.55, 2.4))
    elif s.edge == 2:
        for a, c in ((s.x0 + 0.35, m - 0.1), (m + 0.1, s.x1 - 0.35)):
            grid(K, M, a, c, 0.4, 2.3, 3, 6, y, 0.08)
            grid(K, M, a, c, 2.5, 3.2, 3, 2, y, 0.08)
    if K.near:
        for x in (s.x0 + 0.13, s.x1 - 0.13):
            b.box(M, x - 0.13, x + 0.13, -0.08, 0, 0, s.z1 - 0.5, TRIM, 'YzZ')


def pub_bay(K, s):
    """Octagon: brick foot, white panels, three gridded lights with transoms (7/03, 7/07)."""
    M, b, L = s.M, K.b, s.x1 - s.x0
    b.wall(M, s.x0, s.x1, max(s.z0, 1.0), s.z1, TRIM, mat='paint', cell=2)
    if s.z0 < 1:
        brick_wall(K, s, z0=s.z0, z1=1.0, color=BRICK)
    band(K, s, 1.0, 0.08, STONE, 0.05)
    if L < 1.9:
        return
    m, w = (s.x0 + s.x1) / 2, 0.58
    lit = 0.05 + 0.3 * K.rnd.random()
    for x in (-w - 0.07, 0, w + 0.07) if K.near else (0,):
        k = w if K.near else 3 * w + 0.1
        a, c = m + x - k / 2, m + x + k / 2
        grid(K, M, a, c, 1.75, 3.05, 3, 3, -0.03, lit)
        grid(K, M, a, c, 3.2, 3.8, 3, 2, -0.03, lit)
        if K.near:
            b.box(M, a, c, -0.04, 0, 1.2, 1.62, shade(TRIM, 0.94), 'Y')
    if K.near:
        b.box(M, m - 1.0, m + 1.0, -0.09, 0, 1.64, 1.73, TRIM, 'Y')
        b.box(M, s.x0, s.x1, -0.07, 0, 4.0, 4.12, TRIM, 'Y')


def bow(K, s):
    """East window wall: tall glass between broad white fins, white fascia (inside view 7/16, edge of 7/07)."""
    M, b = s.M, K.b
    L, top = s.x1 - s.x0, s.z1 - 0.85
    b.quad(M, [(s.x0, 0, s.z0), (s.x1, 0, s.z0), (s.x1, 0, s.z1), (s.x0, 0, s.z1)], TRIM)
    if L < 1.5 or s.edge in (0, 12):
        return
    n = 2
    for i in range(n):
        for lo, hi in ((0.3, 2.0), (2.1, 3.7), (3.8, top)):
            a, c = s.x0 + 0.2 + (L - 0.4) * i / n + 0.03, s.x0 + 0.2 + (L - 0.4) * (i + 1) / n - 0.03
            K.pane(M, a, c, lo, hi, -0.03 if K.near else -FAR_STEP, 'pane', 0.05 + 0.25 * K.rnd.random())
    b.box(M, s.x0 - 0.16, s.x0 + 0.16, -0.5, 0, 0, top + 0.1, TRIM, 'YZz')
    if K.near:
        b.box(M, s.x0, s.x1, -0.12, 0, top, top + 0.1, TRIM, 'YxX')


ARTS_RECESS = (4.0, 6.6, 3.3, 1.0)  # x0, x1, height and depth of the porch with the arts doors


def arts_wall(K, s):
    """West wall of the arts block: brick, cut out for the recessed doors and the window to their right (7/14)."""
    x0, x1, h, _ = ARTS_RECESS
    brick_wall(K, s, [(x0, x1, 0, h, False), (8.4, 11.4, 1.2, 3.0, False)], jambs=False)
    glazing(K, s.M, 8.4, 11.4, 1.2, 3.0, 3, 2, case=(shade(s.color, 0.85), None, 0))
    if K.near:
        K.b.quad(s.M, [(1.0, -0.01, h), (6.8, -0.01, h), (6.8, -0.01, h + 0.24), (1.0, -0.01, h + 0.24)], shade(s.color, 1.25))  # soldier course


def lined(face):
    """Dark lining behind one wall, for volumes that leave it out because another wall has a deep recess."""
    def f(K, s):
        face(K, s)
        if K.near:
            K.b.quad(s.M, [(s.x0 + 0.06, 0.3, s.z0), (s.x1 - 0.06, 0.3, s.z0), (s.x1 - 0.06, 0.3, s.z1 - 0.4), (s.x0 + 0.06, 0.3, s.z1 - 0.4)], IRON)
    return f


def arts_entrance(K, M, brick):
    """Blue steel frame with the name, frosted window block, recessed double doors, concrete walls with rails (7/14)."""
    b, y = K.b, -0.03 if K.near else -FAR_STEP
    x0, x1, h, d = ARTS_RECESS
    # frosted block, flush with the brick
    b.quad(M, [(1.2, y / 2, 0), (3.6, y / 2, 0), (3.6, y / 2, h), (1.2, y / 2, h)], TRIM)
    for a, c, lo, hi in ((1.3, 1.75, 0.15, 1.2), (1.3, 1.75, 1.3, 2.5), (3.05, 3.5, 0.15, 1.2), (3.05, 3.5, 1.3, 2.5), (1.85, 2.95, 0.7, 2.5), (1.85, 2.95, 0.15, 0.6), (1.3, 2.35, 2.65, 3.2), (2.45, 3.5, 2.65, 3.2)):
        K.pane(M, a, c, lo, hi, y if K.near else 2 * y, 'glass', 0.06)
    b.box(M, 3.6, 3.95, -0.12, 0, 0, 3.4, BLUE_STEEL, 'Yz')
    # doors at the back of the porch; from afar they sit on the wall
    if K.near:
        t = kit.TEX_SIZE['brick']
        for x, turn in ((x0, 1), (x1, -1)):
            q = [(x, 0, 0), (x, d, 0), (x, d, h), (x, 0, h)][::turn]
            b.quad(M, q, shade(brick, 0.9), 'brick', [(p[1] / t, p[2] / t) for p in q])
        b.quad(M, [(x0, 0, h), (x0, d, h), (x1, d, h), (x1, 0, h)], TRIM)
        b.quad(M, [(x0, 0, 0.03), (x1, 0, 0.03), (x1, d, 0.03), (x0, d, 0.03)], STONE)
    back = d if K.near else -FAR_STEP
    b.quad(M, [(x0, back, 0), (x1, back, 0), (x1, back, h), (x0, back, h)], TRIM)
    glass = back - (0.02 if K.near else FAR_STEP)
    for a, c, lo, hi in ((4.1, 4.42, 0.2, 2.35), (4.72, 5.38, 0.3, 2.2), (5.72, 6.38, 0.3, 2.2), (4.1, 6.5, 2.6, 3.2)):
        K.pane(M, a, c, lo, hi, glass, 'pane', 0.06)
    if K.near:
        for x in (4.55, 5.55, 6.55):  # door posts
            b.box(M, x - 0.04, x + 0.04, d - 0.07, d, 0, 2.45, TRIM, 'YzZ')
        b.box(M, x0, x1, d - 0.09, d, 2.4, 2.52, TRIM, 'YxX')
        for x in (5.44, 5.66):
            b.box(M, x - 0.02, x + 0.02, d - 0.12, d - 0.04, 0.9, 1.3, ALU)
    # low concrete walls either side of the path, their ends returned to the building
    for a, c, end in ((-2.4, -0.15, -2.4), (3.7, 7.1, 6.85)):
        b.box(M, a, c, -1.75, -1.5, -0.4, 0.85, CONCRETE, 'z')
        b.box(M, end, end + 0.25, -1.5, 0, -0.4, 0.85, CONCRETE, 'zyY')
        if K.near:
            b.box(M, a - 0.03, c + 0.03, -1.78, -1.47, 0.85, 0.91, shade(CONCRETE, 1.12), 'z')
    if K.near:
        for z in (1.0, 1.3):  # blue rails: a panelled one on the left, a single bar on the right
            b.box(M, -2.35, -0.2, -1.66, -1.59, z - 0.03, z + 0.03, BLUE_STEEL)
        for x in (-2.32, -1.3, -0.28):
            b.box(M, x - 0.035, x + 0.035, -1.66, -1.59, 0.9, 1.3, BLUE_STEEL, 'zZ')
        b.box(M, 3.75, 7.05, -1.66, -1.59, 1.05, 1.12, BLUE_STEEL)
        for x in (3.8, 5.2, 7.0):
            b.box(M, x - 0.035, x + 0.035, -1.66, -1.59, 0.9, 1.05, BLUE_STEEL, 'zZ')
    # the beam with the name
    b.box(M, -0.35, 11.7, -1.71, -1.54, 2.72, 3.08, BLUE_STEEL)
    for x, foot in ((-0.25, 0.85), (6.75, 0.85), (11.6, -0.3)):
        b.box(M, x - 0.08, x + 0.08, -1.7, -1.55, foot, 2.72, BLUE_STEEL, 'zZ')
        b.box(M, x - 0.06, x + 0.06, -1.54, 0, 2.8, 3.0, BLUE_STEEL, 'yY')
    if K.near:
        sign(K, M @ at(3.9, -1.68, 2.81), 'SORENSON VISUAL ARTS CENTER', 0.19, TRIM, 0.22)
    K.lights.append((tuple(M @ Vector((4.6, -1.2, 2.4))), 0.5, 2.6))


HALL_FLOOR = 2.35  # the main doors open on the raised terrace of js/world/sites.js (same number there), above the pub's level
HALL_FRONT = (3.9, 15.2, 0.35)  # x0, x1 and depth of the white front, measured from the inner corner
HALL_DOOR = 12.5  # where the mapped footway meets the wall


def hall_entrance(K, M):
    """White front with the main doors, from the owner's photos (December 2026): double doors between sidelights under
    a transom, a stepped frieze with green letters, a cornice with downlights, pilasters, gridded windows to the left."""
    b, (x0, x1, d) = K.b, HALL_FRONT
    m, M = HALL_DOOR, M @ at(0, 0, HALL_FLOOR)
    y = -d - (0.01 if K.near else FAR_STEP)
    white, top = shade(TRIM, 0.97), 4.15
    b.box(M, x0, x1, -d, 0, -0.1, top, white, 'zY')
    windows = ((4.35, 6.85), (7.35, 9.8))
    if not K.near:
        for a, c in windows:
            K.pane(M, a, c, 0.75, 2.85, y, 'pane', 0.05)
        K.pane(M, m - 1.95, m + 1.95, 0.3, 2.85, y, 'pane', 0.05)
        b.box(M, x0 - 0.1, x1 + 0.1, -d - 0.6, -d, 3.75, top, TRIM, 'Y')
        return
    for a, c in windows:
        grid(K, M, a, c, 0.75, 2.1, 4, 2, y, 0.05)
        grid(K, M, a, c, 2.2, 2.85, 4, 1, y, 0.05)
        b.box(M, a - 0.08, c + 0.08, -d - 0.08, -d, 0.65, 0.73, TRIM, 'Y')
    # the door bay: panes first, then the white bars between them
    for e in (-1, 1):
        a, c = sorted((m + e * 1.08, m + e * 1.95))
        K.pane(M, a, c, 0.85, 2.15, y, 'pane', 0.05)  # sidelight over a white panel
        K.pane(M, a, c, 2.25, 2.88, y, 'pane', 0.05)
        b.box(M, a + 0.03, c - 0.03, -d - 0.02, -d, 0.1, 0.78, TRIM, 'Y')
        a, c = sorted((m + e * 0.17, m + e * 0.83))
        K.pane(M, a, c, 0.3, 1.98, y, 'pane', 0.05)  # door leaf with a wide white frame
        for u, v, lo, hi in ((m + e * 0.02, m + e * 0.17, 0.03, 2.13), (m + e * 0.83, m + e * 0.98, 0.03, 2.13)):
            b.box(M, min(u, v), max(u, v), -d - 0.05, -d, lo, hi, TRIM, 'Yz')
        for lo, hi in ((0.03, 0.3), (1.02, 1.09), (1.98, 2.13)):
            b.box(M, a, c, -d - 0.05, -d, lo, hi, TRIM, 'YxX')
        h = m + e * 0.12  # steel pull, bent back to the door at both ends
        b.box(M, h - 0.016, h + 0.016, -d - 0.14, -d - 0.11, 0.9, 1.22, ALU)
        for z in (0.9, 1.19):
            b.box(M, h - 0.016, h + 0.016, -d - 0.11, -d - 0.05, z, z + 0.03, ALU, 'yY')
        for z in (0.35, 1.05, 1.75):  # hinges
            b.box(M, m + e * 1.0 - 0.015, m + e * 1.0 + 0.015, -d - 0.07, -d - 0.05, z, z + 0.11, IRON, 'Y')
        b.box(M, m + e * 1.03 - 0.05, m + e * 1.03 + 0.05, -d - 0.05, -d, 0, 2.93, TRIM, 'YzZ')
    K.pane(M, m - 0.98, m + 0.98, 2.25, 2.88, y, 'pane', 0.05)
    b.box(M, m - 2.0, m + 2.0, -d - 0.06, -d, 2.14, 2.24, TRIM, 'Y')
    b.box(M, m - 0.012, m + 0.012, -d - 0.03, -d, 0.03, 2.13, IRON, 'YzZ')
    # pilasters, stepped frieze, cornice
    for x in (x0 + 0.22, 7.1, m - 2.3, m + 2.3):
        b.box(M, x - 0.2, x + 0.2, -d - 0.14, -d, 0, 2.95, TRIM, 'YzZ')
        b.box(M, x - 0.25, x + 0.25, -d - 0.18, -d, 0, 0.24, TRIM, 'Yz')
    for lo, hi, out in ((2.95, 3.25, 0.16), (3.25, 3.32, 0.21), (3.32, 3.7, 0.18), (3.7, 3.78, 0.28), (3.9, 4.03, 0.62), (4.03, top, 0.7)):
        b.box(M, x0 - out * 0.4, x1 + out * 0.4, -d - out, 0, lo, hi, TRIM, 'Y')
    b.box(M, x0, x1, -d - 0.24, 0, 3.78, 3.9, white, 'YzZ')
    for x in (m - 1.5, m, m + 1.5, 8.6, 5.6):  # downlights under the cornice
        b.box(M, x - 0.17, x + 0.17, -d - 0.54, -d - 0.32, 3.86, 3.9, tint('ffc46b'), 'Z')
        K.lights.append((tuple(M @ Vector((x, -d - 0.45, 3.55))), 0.16, 1.6))  # weak, or the glow swallows the letters
    sign(K, M @ at(m, -d - 0.15, 3.4), 'GORDON M. TRIM DINING HALL', 0.21, GREEN, 0.22)
    K.lights.append((tuple(M @ Vector((m, -d - 1.6, 2.4))), 0.6, 2.8))


def trim_hall(K, f):
    t, box = turned(324.0, 108.2, 4.26)   # x along the south wall, y north; the map outline is square in this frame
    dark, hall = shade(BRICK, 0.72), shade(BRICK, 0.78)
    strips = lambda sill=1.3, h=1.7, w=4.0, bay=6.6: punched([sill], w, h, bay, 1.2, 4, 2, lintel=shade(hall, 0.75))
    roof = lambda o=0.3: flat(PAL['coping'], o, PAL['roofFlat'], 0.35, 0.05)
    plain_hall = plain(color=hall)

    # main hall: low blocks to the west, the dining hall behind them, kitchen and loading dock to the south
    K.add(box(0, 9.5, 14, 33.6), 4.7, strips(), {0: plain_hall, 1: plain_hall, 2: plain_hall}, roof=flat(TRIM, 0.5, PAL['roofFlat'], 0.35, 0.05), color=hall, base=False)
    K.add(box(0, 22.9, 0, 14), 5.4, lined(strips()), {3: arts_wall}, roof=roof(), color=hall, base=False, lining=False, doors={0: [dict(x=15.5, w=1.8, h=2.4, color=ALU)]})
    K.add([t(9.5, 14), t(22.9, 14), t(22.9, 9.6), t(41.65, 9.6), t(41.65, 35.4), t(25, 35.4), t(25, 33.6), t(9.5, 33.6)], 7.0, plain_hall, roof=roof(), color=hall, base=False)
    K.add(box(22.9, 41.6, -4.2, 9.6), 5.8, strips(), {1: punched([1.0], 2.2, 3.4, 4.2, 0.9, 3, 5)}, roof=roof(), color=hall, base=False)
    K.add(box(22.85, 28.3, -10.5, -4.2), 3.7, ribbed(shade(IRON, 1.8), 1.1, hall), roof=flat(IRON, 0.35, shade(IRON, 1.5), 0.1), base=False)
    # the bow
    arc = [(43.7 + 2.2 * (1 - (2 * i / 11 - 1) ** 2), 9.7 + 25.7 * i / 11) for i in range(12)]
    K.add([t(41.6, 9.7), *(t(*p) for p in arc), t(41.6, 35.4)], 5.9, bow, roof=flat(TRIM, 0.3, PAL['roofFlat'], 0.25, 0.12), color=TRIM, base=False)
    # pub wing: middle part and the lower pub itself
    arched = lambda xs, w, sill, spring, rise, square=(): lambda K, s: arches(K, s, [x for x in xs if s.x0 < x < s.x1], w, sill, spring, rise, square)
    K.add(box(25, 41.7, 35.4, 45), 6.1, plain(), {1: arched((2.6, 6.8), 2.5, 0.2, 3.3, 0.6)}, roof=roof())
    n = 16.7   # north wall: x runs from the bay (east) to the entrance
    K.add(box(25, 41.7, 45, 53.87), 5.5, plain(), {1: arched((2.4, 6.0), 2.5, 0.2, 3.3, 0.6), 2: arched((n - 9.9, n - 6.2), 2.9, 0.35, 3.4, 0.75, (n - 2.6,))}, roof=roof())
    low = box(19.6, 25, 39.2, 49.5)
    K.add(low, 3.35, plain(), {2: roger_sign}, roof=both(roof(0.22), picket))
    porch = box(21.9, 25, 49.5, 53.6)
    K.add(porch, 3.95, pub_porch, roof=crown(), color=TRIM)
    c, R = (360.9, 164.2), 3.3   # partly outside the map outline
    octo = ring(*c, R, 8, math.pi / 8 + math.radians(4.1))
    K.add(octo, 4.75, pub_bay, roof=crown())
    K.solids += [(low, 4.3), (porch, 3.9), (octo, 4.7)]
    x0, x1, d = HALL_FRONT
    K.solids.append((box(25 - x1, 25 - x0, 33.6, 33.6 + d), HALL_FLOOR + 4.1))
    # the concrete walls of the arts entrance; its frame runs south from the block's north-west corner
    K.solids += [(box(-o1, -o0, 14 - b, 14 - a), 0.95) for a, b, o0, o1 in ((-2.4, -0.15, 1.5, 1.75), (-2.4, -2.15, 0, 1.5), (3.7, 7.1, 1.5, 1.75), (6.85, 7.1, 0, 1.5))]

    def extra():
        W = kit.frame(*K.local([t(0, 14), t(0, 0)]))
        arts_entrance(K, W, hall)
        hall_entrance(K, kit.frame(*K.local([t(25, 33.6), t(9.5, 33.6)])))
        machines = [(35.4, 31.3, 1.1, 2.6, 7.0, 1.9), (35.6, 15.6, 1.1, 2.6, 7.0, 1.9), (25.0, 18.6, 1.0, 1.2, 7.0, 1.3), (12.9, 21.6, 0.5, 0.5, 7.0, 0.9), (12.6, 31.9, 0.6, 0.5, 7.0, 0.8),
                    (4.2, 28.4, 0.6, 0.9, 4.7, 1.0), (4.9, 24.0, 0.6, 0.8, 4.7, 1.2), (12.8, 9.4, 0.8, 0.6, 5.4, 1.0), (15, 7.5, 0.7, 0.7, 5.4, 1.3), (11.2, 4.0, 0.5, 0.8, 5.4, 1.1), (18.5, 3.6, 0.8, 0.9, 5.4, 1.3), (4.4, 3.8, 0.5, 0.8, 5.4, 1.1), (18.6, 9.2, 0.6, 0.6, 5.4, 0.9),
                    (36.2, 2.6, 0.7, 0.9, 5.8, 1.0), (29.5, 43.2, 1.7, 0.6, 6.1, 1.3), (34.0, 39.6, 0.8, 1.4, 6.1, 1.5), (28.8, 37.0, 0.4, 0.5, 6.1, 0.9), (30.0, 49.4, 0.4, 0.4, 5.5, 0.5)]
        for x, y, a, d, z, h in machines:
            p = K.local([t(x, y)])[0]
            R = at(*p, z - 0.37) @ Matrix.Rotation(math.radians(4.26), 4, 'Z')
            unit(K, R, a, d, h)
            if d > 2 and K.near:  # fans on the two large ones
                for i in (-1, 1):
                    for j in (-1.0, 0.4):
                        K.b.revolve(R @ at(i * 0.5, j + 0.9, h), [(0.42, 0), (0.42, 0.12), (0.36, 0.12), (0.0, 0.05)], IRON, 10)
    K.extra = extra


def arches(K, s, xs, w, sill, spring, rise, square):
    sq = [x for x in square if s.x0 < x < s.x1]
    brick_wall(K, s, [(x - w / 2, x + w / 2, sill, spring + rise, False) for x in xs] + [(x - 1.05, x + 1.05, sill, spring + 0.2, False) for x in sq], jambs=False)
    for x in xs:
        segment(K, s, x, w, sill, spring, rise, s.color, 0.05 + 0.3 * K.rnd.random())
    for x in sq:  # square-headed one by the entrance
        y = RECESS_W if K.near else -FAR_STEP
        panel(K, s.M, x - 1.05, x + 1.05, sill, spring + 0.2, TRIM, RECESS_W) if K.near else K.b.quad(s.M, [(x - 1.05, y, sill), (x + 1.05, y, sill), (x + 1.05, y, spring + 0.2), (x - 1.05, y, spring + 0.2)], TRIM)
        for a in (-0.98, 0.06):
            grid(K, s.M, x + a, x + a + 0.92, sill + 0.6, 2.5, 3, 4, y - 0.01 if K.near else 0, 0.1)
            grid(K, s.M, x + a, x + a + 0.92, 2.65, spring + 0.1, 3, 2, y - 0.01 if K.near else 0, 0.1)
    for z in (s.z1 - 0.75, s.z1 - 0.55) if K.near else ():  # projecting courses, 7/05
        band(K, s, z, 0.07, shade(s.color, 0.8), 0.03)


def roger_sign(K, s):
    """Low wing beside the entrance: brick with the grey board of 7/02."""
    brick_wall(K, s)
    if s.x1 - s.x0 < 2.0:
        return
    m = s.x1 - 1.35   # clear of the vestibule
    y = 0.0 if K.near else -FAR_STEP
    grey = tint('5b5e63')
    K.b.box(s.M, m - 1.05, m + 1.05, y - 0.07, y, 1.25, 3.0, grey, 'Y')
    if K.near:
        M = s.M @ at(m, -0.03)
        for e in (-1, 1):  # moustache
            K.b.quad(M, [(0, -0.05, 2.62), (e * 0.36, -0.05, 2.5), (e * 0.62, -0.05, 2.62), (e * 0.3, -0.05, 2.84)][::e], TRIM)
        sign(K, M @ at(0, 0, 2.08), "ROGER'S", 0.3, TRIM)
        sign(K, M @ at(0, 0, 1.78), 'PUB &', 0.17, TRIM)
        sign(K, M @ at(0, 0, 1.48), 'GRILLE', 0.17, TRIM)


def picket(K, v, runs, dz):
    """Black rail round the deck on the low wing."""
    if not K.near:
        return
    for pts, _ in runs:
        for p, q in zip(pts, pts[1:]):
            M, L = kit.frame(p, q), math.dist(p, q)
            for z in (0.12, 0.85):
                K.b.box(M, 0, L, 0.08, 0.12, v.h + z - 0.02, v.h + z + 0.02, IRON, 'xX')
            for i in range(round(L / 0.2) + 1):
                x = i * L / round(L / 0.2)
                K.b.quad(M, [(x - 0.012, 0.1, v.h), (x + 0.012, 0.1, v.h), (x + 0.012, 0.1, v.h + 0.85), (x - 0.012, 0.1, v.h + 0.85)], IRON)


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
    449733637: ('park-manor-west', park_manor_west, 12.4, 'photos', 'two brick storeys under a slate mansard, not a plain flat roof'),
    1097340491: ('weissman-foundry', weissman, 9.0, 'photos', ''),
    42650795: ('canfield', canfield, 11.7, 'photos', 'dark brown brick, flat roof'),
    42650788: ('keith', keith, 11.7, 'photos', 'dark brown brick, flat roof'),
    42650791: ('putney', putney, 12.1, 'photos', 'dark brown brick, flat roof'),
    42650794: ('mccullough', mccullough, 13.2, 'photos', 'dark brown brick, flat roof'),
    42650789: ('pietz', pietz, 12.6, 'photos', 'dark brown brick, flat roof'),
    42650790: ('van-winkle', van_winkle, 12.5, 'photos', 'gabled roofs, white bays, tan bands'),
    42650799: ('central-services', central_services, 7.1, 'provisional', 'low pitched roof on the map drawing'),
    42650796: ('glavin-family-chapel', chapel, round(CHAPEL_H, 2), 'photos', 'glass on two sides, curved lobby'),
    42650798: ('trim-dining-hall', trim_hall, 7.0, 'photos (pub), aerial (main hall, provisional)', 'main hall is low and flat, not a tall arched hall'),
    217052446: ('longfellow', longfellow, 9.0, 'provisional', 'pale ribbed-metal sheds, not stone; low gable roofs'),
    217052388: ('skating-center', skating, 10.8, 'photos (front), map drawing (rest)', 'white metal over brick, green trim, gable roof'),
    42650806: ('upper-deck', parking_deck, 4.5, 'provisional', ''),
    1044516965: ('rink-annex', rink_annex, 4.2, 'provisional', ''),
    217052320: ('rink-shed', small_flat, 3.6, 'provisional', ''),
    217052367: ('stand-south', stand(5), 4.6, 'provisional', ''),
    217052474: ('stand-north', stand(10), 4.6, 'provisional', ''),
}


def straighten(v, e, near=1.6, bend=3.0):
    """Takes corners that hardly bend out of a plain outline next to point e. The map splits a straight
    wall where a walk meets it, which would push the door to one side of the walk."""
    if v.faces or v.z0 > 0.5 or v.h < 3.3:
        return
    k = 0
    while k < len(v.pts):
        n = len(v.pts)
        a, p, q = v.pts[k - 1], v.pts[k], v.pts[(k + 1) % n]
        turn = math.degrees(math.atan2(q[1] - p[1], q[0] - p[0]) - math.atan2(p[1] - a[1], p[0] - a[0]))
        if math.dist(p, e) > near or abs((turn + 180) % 360 - 180) > bend:
            k += 1
            continue
        # edge k joins the one before it: its doors move along, and later edges count one less
        doors, L = {}, math.dist(a, p)
        for i, ds in v.doors.items():
            j = (k - 1) % n if i == k else i
            doors.setdefault(j - (j > k), []).extend({**d, 'x': d['x'] + L} if i == k else d for d in ds)
        v.pts, v.doors = v.pts[:k] + v.pts[k + 1:], doors


def auto_doors(K, ends, split=False):
    """A door wherever a footway ends at a wall that has none yet. split: leave the corners of the map in."""
    for e in K.local(ends):
        for v in () if split else K.volumes:
            straighten(v, e)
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
        if way not in (217052367, 217052474, 42650806, 42650796, 42650798, 449733637):
            auto_doors(K, footway_ends(), split=way == 42650824)  # the Blank Center's doors are right as they are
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
