"""Tomasso Hall (campus map no. 51, OSM way 42650823), hand modeled from the kit.

Local frame: origin at the middle of the portico front on the footprint, x to the
right as you face the building, y into the building, z up. The portico is the 11 m
bump on the north-east side of the footprint, where the paved walk arrives.
Run: Blender -b --factory-startup -P tomasso.py          (add `-- far` for the distance model)
"""
import json
import math
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Matrix, Vector

import campus_data
import kit
from assemble import window
from kit import GRANITE, IRON, PAL, TRIM, at

WAY = 42650823
FP = campus_data.footprint(WAY)
TOP = campus_data.meta()['buildings'][str(WAY)]['height']  # 11 m: taken as the roof deck, see EAVES

# --- place the local frame on the footprint --------------------------------
# portico front = the footprint corners nearest the walk that ends at the door
ia = min(range(len(FP)), key=lambda i: math.dist(FP[i], (158.3, 461.6)))
ib = min(range(len(FP)), key=lambda i: math.dist(FP[i], (150.5, 469.7)))
A, B = FP[ia], FP[ib]
WORLD = kit.frame(A, B)
WORLD.translation = Vector(((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, 0))
INV = WORLD.inverted()
local = [tuple((INV @ Vector((*p, 0)))[:2]) for p in FP]
HALF = math.dist(A, B) / 2  # 5.6 m
# main walls = footprint without the portico bump
body = [p for p in local if not (abs(p[0]) < HALF + 0.3 and p[1] < 5)]
# rear wing: its last 2.6 m is an open porch, so the wall steps back
REAR = max(p[1] for p in body)
rear = sorted(p for p in body if p[1] > REAR - 1)
RX0, RX1 = rear[0][0], rear[-1][0]
PORCH = 2.6
body = [(p[0], p[1] - PORCH) if p[1] > REAR - 1 else p for p in body if p[1] < REAR - 1 or p in (rear[0], rear[-1])]

# --- heights ----------------------------------------------------------------
FLOOR = 1.05  # raised plinth, 6 risers
EAVES = 8.1
COL = 5.8
BEAM = FLOOR + COL
CROWN = 8.45  # top of the portico's horizontal cornice
APEX = 10.92
WALL_Y = 4.08

FAR = 'far' in sys.argv
b = kit.Builder('tomasso', FAR)

# ---------------------------------------------------------------------------
# Walls, base course, cornice, windows
n = len(body)
LOW, UP = FLOOR + 0.62, FLOOR + 3.72
for i in range(n):
    p, q = body[i], body[(i + 1) % n]
    M, L = kit.frame(p, q), math.dist(p, q)
    if L < 0.5:
        continue
    b.wall(M, 0, L, 0, EAVES - 0.6)
    b.box(M, -0.06, L + 0.06, -0.07, 0, 0, 0.55, GRANITE, 'zY')
    front = p[1] < 6 and q[1] < 6
    if front:
        xs = [s * x for s in (-1, 1) for x in (2.75, 7.35, 10.4, 13.45, 16.5)]
        xs = [x - p[0] for x in xs]
    elif min(p[1], q[1]) > 33:
        xs = [1.95, L - 1.95]  # either side of the glazed entrance
    else:
        k = max(1, round((L - 1.2) / 3.2))
        xs = [L * (j + 0.5) / k for j in range(k)]
    for x in xs:
        b.place('low', M @ at(x, 0, LOW))
        b.place('up', M @ at(x, 0, UP))
# the eaves cornice stops at the glass wall of the rear porch
ir = next(i for i in range(n) if min(body[i][1], body[(i + 1) % n][1]) > 33)
p, q, mid = body[ir], body[(ir + 1) % n], (RX0 + RX1) / 2
kit.cornice(b, [(mid - 2.5, q[1])] + body[ir + 1:] + body[:ir + 1] + [(mid + 2.5, p[1])], EAVES, closed=False)

# ---------------------------------------------------------------------------
# Main roof: low hip with a flat deck at the recorded height, plus the rear wing
xs, ys = [p[0] for p in body], [p[1] for p in body]
back = min(p[1] for p in body if p[1] > 20)
O, PITCH = 0.64, 0.42
kit.hip_roof(b, min(xs) - O, max(xs) + O, WALL_Y - O, back + O, EAVES + 0.06, PITCH, TOP - EAVES - 0.06)
for x in (-9.2, 9.2):
    kit.chimney(b, at(x, 12.2), 9.4, TOP + 1.45, 1.6, 0.95)

# ---------------------------------------------------------------------------
# Portico
CX, CY = (-4.6, -1.62, 1.62, 4.6), 1.08
F = 0.62  # front face of the entablature
SIDE = 5.02
b.box(at(), -SIDE - 0.25, SIDE + 0.25, 0.45, WALL_Y, 0, FLOOR, GRANITE, 'zY')
for x in CX:
    kit.column(b, at(x, CY, FLOOR), COL, 0.4)
WALL = kit.frame((-10, WALL_Y), (10, WALL_Y)) @ at(10)  # x = 0 on the door axis
for s in (-1, 1):
    kit.pilaster(b, WALL @ at(s * 4.64, 0, FLOOR), COL)
# beams, then the ceiling between them
b.box(at(), -SIDE, SIDE, F, F + 0.92, BEAM, CROWN - 0.05, TRIM, 'Z')
for s in (-1, 1):
    x = sorted((s * SIDE, s * (SIDE - 0.84)))
    b.box(at(), *x, F + 0.92, WALL_Y, BEAM, CROWN - 0.05, TRIM, 'ZyY')
c = [(-SIDE + 0.84, F + 0.92), (SIDE - 0.84, F + 0.92), (SIDE - 0.84, WALL_Y), (-SIDE + 0.84, WALL_Y)]
for i in range(6):  # split so the uplight pools show
    x0, x1 = (c[0][0] + (c[1][0] - c[0][0]) * k / 6 for k in (i, i + 1))
    ym = (F + 0.92 + WALL_Y) / 2
    for y0, y1 in ((F + 0.92, ym), (ym, WALL_Y)):
        b.quad(at(), [(x0, y1, BEAM + 0.5), (x1, y1, BEAM + 0.5), (x1, y0, BEAM + 0.5), (x0, y0, BEAM + 0.5)], TRIM)
edge = [(-SIDE, WALL_Y + 1), (-SIDE, F), (SIDE, F), (SIDE, WALL_Y + 1)]
crown = [(o, CROWN + h) for o, h in kit.CORNICE if h > -0.5 and (o, h) != (0.0, -0.95)]
b.sweep(edge, [(0, CROWN - 0.42)] + crown, TRIM, closed=False)
for i in range(3):
    kit.dentil_row(b, kit.frame(edge[i], edge[i + 1]), math.dist(edge[i], edge[i + 1]), CROWN - 0.34)
kit.letters(b, at(0, F, BEAM + 0.36), 'BABSON COLLEGE', 0.54, 0.05)

# pediment: vertical slices of the raking cornice, mirrored about x = 0
EDGE = SIDE + 0.62
SL = (APEX - CROWN) / EDGE


def rake(x0, x1, y0, y1, d0, d1, color):
    """Bar under the roof line between |x| = x0..x1, d0..d1 below the slope."""
    for s in (-1, 1):
        z = lambda x, d: APEX - SL * x - d
        v = [(s * x, y, z(x, d)) for d in (d1, d0) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
        f = [[0, 1, 5, 4], [1, 2, 6, 5], [3, 0, 4, 7], [3, 2, 1, 0], [4, 5, 6, 7]]
        b.add(v, f if s > 0 else [q[::-1] for q in f], color)


for i in range(-6, 6):  # tympanum, in strips so the floodlight can fall off across it
    x0, x1 = SIDE * i / 6, SIDE * (i + 1) / 6
    z0, z1 = (CROWN + SL * (SIDE - abs(x)) for x in (x0, x1))
    row = lambda z, k: CROWN + (z - CROWN) * k / 3
    for k in range(3):
        q = [(x0, F + 0.1, row(z0, k)), (x1, F + 0.1, row(z1, k)), (x1, F + 0.1, row(z1, k + 1)), (x0, F + 0.1, row(z0, k + 1))]
        b.quad(at(), q[:3] if i == -6 else [q[0], q[1], q[3]] if i == 5 else q, TRIM)
rake(0, EDGE, 0.0, 0.3, 0.0, 0.17, TRIM)
rake(0, EDGE - 0.3, 0.27, F + 0.1, 0.17, 0.24, TRIM)
rake(0, EDGE - 0.55, F - 0.1, F + 0.1, 0.24, 0.52, TRIM)
k = 13
for i in range(k):
    x = 0.12 + (EDGE - 1.0) * i / (k - 1)
    rake(x, x + 0.22, 0.32, F - 0.1, 0.24, 0.42, TRIM)
rake(0, EDGE + 0.06, -0.06, 0.4, -0.09, 0.0, kit.shade(PAL['slate'], 0.75))
R0, R1 = -0.06, 11.4
for s in (-1, 1):
    for i in range(4):
        y0, y1 = R0 + (R1 - R0) * i / 4, R0 + (R1 - R0) * (i + 1) / 4
        q = [(0, y0, APEX + 0.09), (s * (EDGE + 0.06), y0, APEX + 0.09 - SL * (EDGE + 0.06)), (s * (EDGE + 0.06), y1, APEX + 0.09 - SL * (EDGE + 0.06)), (0, y1, APEX + 0.09)]
        b.slope(q if s > 0 else q[::-1])

kit.arched_door(b, WALL @ at(0, 0, FLOOR))

# ---------------------------------------------------------------------------
# Steps: 6 risers, kept inside 1.1 m of the footprint so the walk along the front stays open
RISERS, TREAD = 6, 0.3
W = 4.95
for i in range(RISERS - 1):
    y = 0.45 - TREAD * (i + 1)
    z = FLOOR - FLOOR / RISERS * (i + 1)
    k = 1.0 if i % 2 else 0.93
    b.box(at(), -W, W, y, y + TREAD, 0, z, kit.shade(GRANITE, k), 'zYxX')
FOOT = 0.45 - TREAD * (RISERS - 1)
for s in (-1, 1):  # sloping cheek walls
    x0, x1 = sorted((s * W, s * (W + 0.32)))
    v = [(x, y, z) for x in (x0, x1) for y, z in ((0.45, 0), (FOOT - 0.02, 0), (FOOT - 0.02, 0.22), (0.45, FLOOR + 0.06))]
    b.add(v, [[0, 3, 2, 1], [4, 5, 6, 7], [1, 2, 6, 5], [2, 3, 7, 6]], GRANITE)
for x in (-W + 0.16, -1.62, 1.62, W - 0.16):
    kit.railing(b, at(x), [(0.5, FLOOR), (FOOT + 0.12, 0.12)], posts=3)

# ---------------------------------------------------------------------------
# South-west entrance: gabled porch with a broken entablature, barrel arch and glass wall
RM = kit.frame((RX1, REAR), (RX0, REAR)) @ at((RX1 - RX0) / 2)  # x = 0 on its axis, seen from outside
RH, RF, AR = (RX1 - RX0) / 2, 0.75, 2.05
RB, RS = 6.75, (TOP - 0.05 - EAVES) / (RH + 0.62)
b.box(RM, -RH, RH, 0.1, PORCH, 0, RF, PAL['coping'], 'zY')
for i in range(4):
    z = RF - RF / 5 * (i + 1)
    b.box(RM, -4.4, 4.4, 0.1 - 0.32 * (i + 1), 0.1 - 0.32 * i, 0, z, kit.shade(PAL['coping'], 0.95 if i % 2 else 1), 'zY')
for x in (-4.24, -1.4, 1.4, 4.24):
    kit.railing(b, RM @ at(x), [(0.2, RF), (-1.1, 0.12)], posts=2)
for s in (-1, 1):
    x = sorted((s * RH, s * (RH - 0.8)))
    b.box(RM, *x, 0.15, 0.95, RF, RB, TRIM, 'zZ')
    kit.column(b, RM @ at(s * (AR + 0.5), 0.55, RF), RB - RF, 0.4)
    # entablature: front beam up to the arch, then along the side
    x = sorted((s * (RH + 0.03), s * AR))
    b.box(RM, *x, 0.1, PORCH, RB, EAVES, TRIM, 'YZ')
    e = [(-RH - 0.03, PORCH + 0.2), (-RH - 0.03, 0.1), (-AR, 0.1), (-AR, 0.5)] if s < 0 else [(AR, 0.5), (AR, 0.1), (RH + 0.03, 0.1), (RH + 0.03, PORCH + 0.2)]
    b.sweep(e, [(o, EAVES + h) for o, h in kit.CORNICE[3:]], TRIM, closed=False, M=RM)
AXIS = RM @ at(z=EAVES)
kit.ring_sector(b, AXIS, AR, AR + 0.32, 0, math.pi, 0.0, 0.3, TRIM, 16)
N = 16
top = lambda x: (RH - abs(x)) * RS + 0.1  # underside of the gable above the cornice
for i in range(N):  # tympanum in strips around the arch
    x0, x1 = -RH + 2 * RH * i / N, -RH + 2 * RH * (i + 1) / N
    lo = [math.sqrt(max(0, (AR + 0.15) ** 2 - x * x)) for x in (x0, x1)]
    b.quad(AXIS, [(x0, 0.15, lo[0]), (x1, 0.15, lo[1]), (x1, 0.15, max(top(x1), lo[1])), (x0, 0.15, max(top(x0), lo[0]))], TRIM)
for i in range(14):  # barrel vault
    a0, a1 = math.pi * i / 14, math.pi * (i + 1) / 14
    v = [(AR * math.cos(a), y, AR * math.sin(a)) for a, y in ((a0, 0.15), (a0, PORCH), (a1, PORCH), (a1, 0.15))]
    b.quad(AXIS, v[::-1], PAL['stone'])
G = PORCH - 0.06  # glass wall with dark mullions and the white door block
arc = [(AR * math.cos(math.pi * i / 16), G, EAVES + AR * math.sin(math.pi * i / 16)) for i in range(17)]
b.quad(RM, [(-AR, G, RF), (AR, G, RF)] + arc, PAL['window'], 'pane')
for x in (-AR, -0.7, 0.7, AR):
    b.box(RM, x - 0.05, x + 0.05, G - 0.1, G, RF, EAVES + math.sqrt(max(0, AR * AR - x * x)), IRON, 'Y')
for z in (3.6, 5.6, EAVES):
    b.box(RM, -AR, AR, G - 0.1, G, z - 0.06, z + 0.06, IRON, 'YxX')
b.box(RM, -1.5, 0.3, G - 0.35, G, RF, 3.3, TRIM, 'Yz')
for x in (-1.0, -0.2):
    disc = [(x + 0.16 * math.cos(math.pi * k / 6), G - 0.37, RF + 1.55 + 0.26 * math.sin(math.pi * k / 6)) for k in range(12)]
    b.quad(RM, disc, PAL['window'], 'pane')
ZT = TOP - 0.05
for s in (-1, 1):  # roof planes and raking cornice
    X = RH + 0.66
    f = lambda q: q if s > 0 else q[::-1]
    for i in range(4):
        y0, y1 = -0.5 + i * 3.6, -0.5 + (i + 1) * 3.6
        q = [tuple(RM @ Vector(p)) for p in ((0, y0, ZT), (s * X, y0, ZT - RS * X), (s * X, y1, ZT - RS * X), (0, y1, ZT))]
        b.slope(f(q))
    for y0, y1, d0, d1, x1, c in ((-0.5, 0.0, 0.0, 0.08, X, kit.shade(PAL['slate'], 0.75)), (-0.44, 0.2, 0.08, 0.26, X - 0.06, TRIM), (-0.12, 0.2, 0.26, 0.5, X - 0.6, TRIM)):
        v = [(s * x, y, ZT - RS * x - d) for d in (d1, d0) for x, y in ((0, y0), (x1, y0), (x1, y1), (0, y1))]
        b.add(v, [f(q) for q in ([0, 1, 5, 4], [1, 2, 6, 5], [3, 2, 1, 0])], c, 'paint', RM)
kit.ridge_cap(b, RM @ Vector((0, -0.5, ZT + 0.02)), RM @ Vector((0, 13.5, ZT + 0.02)))

# ---------------------------------------------------------------------------
# Cupola: square base with balustrade, louvred octagon, drum, dome, weathervane
CUP = 9.6
Q = Matrix.Translation((0, CUP, 0))
BASE, DECK, S = 1.95, 11.75, math.pi / 4
sq = lambda r: [tuple((Q @ Vector(p))[:2]) for p in ((-r, -r, 0), (r, -r, 0), (r, r, 0), (-r, r, 0))]
b.revolve(Q, [(BASE, 8.6), (BASE, DECK)], TRIM, 4, S, square=True)
kit.cornice(b, sq(BASE), DECK, scale=0.8, spacing=0.42)
P = BASE + 0.12
for i in range(4):
    a, c = sq(P)[i], sq(P)[(i + 1) % 4]
    M = kit.frame(a, c, DECK)
    kit.balustrade(b, M, 2 * P, 0.78, 9)
    b.box(M, -0.2, 0.2, -0.2, 0.2, 0, 0.92, TRIM, 'z')
    b.box(M, -0.25, 0.25, -0.25, 0.25, 0.92, 1.0, TRIM)
    kit.urn(b, M @ at(z=1.0), 0.95)
OCT, H0, H1 = 1.27, DECK, 14.75
e8 = math.pi / 8
b.revolve(Q, [(OCT + 0.08, H0), (OCT + 0.08, H0 + 0.55), (OCT, H0 + 0.6), (OCT, H1)], TRIM, 8, e8, square=True)
GREEN = PAL['pine']
COPPER = tuple(0.65 * c + 0.35 * w for c, w in zip(kit.shade(PAL['cupola'], 2.0), kit.shade(TRIM, 0.8)))  # weathered copper, a lighter step of the cupola token
for i in range(8):
    M = Q @ Matrix.Rotation(i * S, 4, 'Z') @ at(0, -OCT, 0)
    b.box(M, -0.3, 0.3, -0.035, 0, H0 + 0.75, H1 - 0.45, GREEN, 'Y')
    for j in range(5):  # louvre slats
        z = H0 + 0.95 + j * 0.3
        b.box(M, -0.3, 0.3, -0.06, -0.03, z, z + 0.07, kit.shade(GREEN, 0.6), 'YxX')
    for x in (-0.36, 0.36):
        b.box(M, x - 0.06, x + 0.06, -0.09, 0, H0 + 0.65, H1 - 0.35, TRIM, 'Y')
    b.box(M, -0.42, 0.42, -0.09, 0, H1 - 0.45, H1 - 0.33, TRIM, 'Y')
    V = Q @ Matrix.Rotation((i + 0.5) * S, 4, 'Z')
    kit.urn(b, V @ at(0, -1.42, H1 + 0.34), 0.5)
b.revolve(Q, [(OCT + 0.05, H1 - 0.28), (OCT + 0.05, H1 - 0.05), (1.42, H1 + 0.05), (1.6, H1 + 0.2), (1.62, H1 + 0.34), (0.9, H1 + 0.4)], TRIM, 8, e8, square=True)
D0, D1 = H1 + 0.36, H1 + 1.6
b.revolve(Q, [(0.94, D0), (0.94, D1 - 0.2), (1.0, D1 - 0.16), (1.16, D1), (1.16, D1 + 0.12), (0.9, D1 + 0.16)], TRIM, 8, e8, square=True)
for i in range(8):
    M = Q @ Matrix.Rotation(i * S, 4, 'Z') @ at(0, -0.94, D0 + 0.62)
    kit.ring_sector(b, M, 0.17, 0.25, 0, 2 * math.pi, -0.05, 0, TRIM, 10)
    disc = [(0.18 * math.cos(2 * math.pi * k / 10), -0.02, 0.18 * math.sin(2 * math.pi * k / 10)) for k in range(10)]
    b.quad(M, disc, GREEN)
DOME = [(0.98 * math.cos(a), D1 + 0.14 + 1.12 * math.sin(a)) for a in [math.pi / 2 * i / 9 for i in range(9)]]
Z = D1 + 1.24
b.revolve(Q, DOME + [(0.14, Z), (0.10, Z + 0.14), (0.16, Z + 0.2), (0.09, Z + 0.26), (0.09, Z + 0.42)], COPPER, 24)
b.revolve(Q, [(0.24 * math.sin(a), Z + 0.62 - 0.24 * math.cos(a)) for a in [math.pi * i / 8 for i in range(9)]], COPPER, 14)
# weathervane, turned a little off the facade like the renders
V = Q @ at(z=Z + 0.8) @ Matrix.Rotation(math.radians(-14), 4, 'Z')
b.box(V, -0.03, 0.03, -0.03, 0.03, 0, 1.55, IRON, 'z')
b.box(V, -0.28, 0.28, -0.025, 0.025, 0.42, 0.47, IRON)
b.box(V, -0.025, 0.025, -0.28, 0.28, 0.42, 0.47, IRON)
b.box(V, -0.95, 0.8, -0.03, 0.03, 1.0, 1.07, IRON)
b.box(V, -1.0, -0.62, -0.03, 0.03, 0.88, 1.2, IRON)
b.box(V, -0.28, 0.3, -0.03, 0.03, 1.0, 1.32, IRON)
b.add([(0.72, y, z) for y in (-0.03, 0.03) for z in (0.84, 1.23)] + [(1.08, 0, 1.035)], [[0, 4, 1], [3, 4, 2], [0, 1, 3, 2], [1, 4, 3], [0, 2, 4]], IRON, 'paint', V)

# ---------------------------------------------------------------------------
if __name__ == '__main__':
    kit.reset()
    lights = [((x, -11, 0.8), 0.68, 11) for x in (-7, 7)]  # lawn floods on the portico and pediment
    lights += [((x, -0.9, FLOOR + 0.1), 0.25, 4.0) for x in (-3.4, 0, 3.4)]
    lights += [((x, 2.6, FLOOR + 0.2), 0.4, 3.2) for x in (-3.1, 0, 3.1)]
    lights += [((x, -4.5, 0.4), p, 6.5) for x, p in ((-15, 0.5), (-9, 0.7), (9, 0.7), (15, 0.5))]  # wings
    lights += [((s * 3.4, CUP + t * 3.4, z), p, 3.0) for s in (-1, 1) for t in (-1, 1) for z, p in ((11.3, 1.1), (15.2, 1.0))]
    lights += [((s * 1.75, CUP + t * 1.75, DECK + 0.25), 0.7, 2.4) for s in (-1, 1) for t in (-1, 1)]
    lights += [((x, REAR + 7, 0.6), 0.8, 8) for x in (-5, 3.5)] + [(((RX0 + RX1) / 2, REAR - 1.2, 1.2), 0.6, 3.5)]
    parts = {'low': window(FAR, 1.1, 2.05, 3, 4, 0.16, TRIM, TRIM), 'up': window(FAR, 1.1, 1.62, 3, 4, 0.16, TRIM, TRIM)}
    root = bpy.data.objects.new('tomasso', None)
    root.matrix_world = WORLD
    bpy.context.scene.collection.objects.link(root)
    kit.build_objects(b, kit.Baker([b], lights), parts, root, 30 if FAR else 2.6)
    # footprints of extras that need collision, in map metres
    rect = lambda x0, x1, y0, y1: [[round(c, 2) for c in (WORLD @ Vector((x, y, 0)))[:2]] for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
    solid = [{'pts': rect(-W - 0.32, W + 0.32, FOOT, 0.45), 'h': FLOOR}]
    foot = [RM @ Vector((x, y, 0)) for x, y in ((-4.4, -1.18), (4.4, -1.18), (4.4, 0.1), (-4.4, 0.1))]
    solid.append({'pts': [[round(c, 2) for c in (WORLD @ p)[:2]] for p in foot], 'h': RF})
    root['solid'] = json.dumps(solid)
    root['top'] = TOP
    kit.export('tomasso-far' if FAR else 'tomasso', blend=not FAR)
