"""One short description per building for assemble.py.

Each function gets a House whose front faces -y (x to the right, metres). Numbers were read
off the photos in Building-refs/photos/<map number>/ and, where there is no photo, off the
drawn official map (Building-refs/official-map.png); those say PROVISIONAL and stay plain.
Heights are eaves heights; the ground is flat at 0, so sides that sit lower on the real
hill show the storeys of the front.
"""
import math

from mathutils import Matrix

import campus_data
import kit
from assemble import BRICK, CLAPBOARD, CREAM, GREY, TAN, House, at, rect, wing
from kit import GRANITE, IRON, PAL, TRIM, shade

GREEN = PAL['babsonGreen']
GRANITE_BLOCKS = ('brick', shade(TAN, 1.15), (0.3, 0.25))  # pale granite ashlar
PLASTER = ('paint', TRIM, (1, 1))
SMOOTH = ('paint', PAL['house'], (1, 1))
SAGE = ('paint', tuple(0.62 * a + 0.38 * b for a, b in zip(PAL['cupola'], PAL['house'])), (1, 1))
BROWN = tuple(0.12 * a + 0.88 * b for a, b in zip(PAL['brick'], PAL['shutter']))
METAL = shade(PAL['aluminum'], 0.62)  # weathered zinc roofs


# ---- roof profiles: half span incl. overhang -> [(v, rise)] ----------------

def gable(pitch):
    return lambda W: [(-W, 0), (0, W * pitch), (W, 0)]


def gambrel(inset, knee, ridge):
    return lambda W: [(-W, 0), (-W + inset, knee), (0, ridge), (W - inset, knee), (W, 0)]


def shed(pitch):
    return lambda W: [(-W, 0), (W, 2 * W * pitch)]


def arc(rise, n=8):
    return lambda W: [(-W * math.cos(math.pi * i / n), rise * math.sin(math.pi * i / n)) for i in range(n + 1)]


# ---- entrances -------------------------------------------------------------

def door(x, y, w=1.1, h=2.15, head='tri', leaf=TRIM, case=0.26, transom=0.5, step=True):
    """Panelled door with pilasters, transom light and a head: tri, broken (segmental) or flat."""
    H = h + transom
    W = w / 2 + case + 0.1
    crown = {'tri': 0.62, 'broken': 0.62, 'flat': 0.0}[head]

    def make(b, M):
        if step:
            b.box(M, -W - 0.3, W + 0.3, -1.0, 0, 0, 0.14, GRANITE, 'zY')
        if b.far:
            b.quad(M, [(-W, -0.12, 0), (W, -0.12, 0), (W, -0.12, H + 0.3), (0, -0.12, H + 0.3 + crown), (-W, -0.12, H + 0.3)], TRIM)
            b.quad(M, [(-w / 2, -0.17, 0.1), (w / 2, -0.17, 0.1), (w / 2, -0.17, h), (-w / 2, -0.17, h)], leaf)
            return
        for s in (-1, 1):
            a = sorted((s * w / 2, s * (w / 2 + case)))
            b.box(M, *a, -0.18, 0, 0, H, TRIM, 'YzZ')
            a = sorted((s * (w / 2 - 0.02), s * (w / 2 + case + 0.05)))
            b.box(M, *a, -0.24, 0, H - 0.16, H, TRIM, 'YZ')
            a = sorted((s * w * 0.09, s * w * 0.40))
            b.quad(M, [(a[0], -0.06, h * 0.5), (a[1], -0.06, h * 0.5), (a[1], -0.06, h * 0.9), (a[0], -0.06, h * 0.9)], PAL['window'], 'pane')
        b.quad(M, [(-w / 2, -0.04, 0.14), (w / 2, -0.04, 0.14), (w / 2, -0.04, h), (-w / 2, -0.04, h)], leaf)
        b.quad(M, [(-w / 2, -0.04, h), (w / 2, -0.04, h), (w / 2, -0.04, H), (-w / 2, -0.04, H)], PAL['window'], 'pane')
        for z in (h, H - 0.02):
            b.box(M, -w / 2, w / 2, -0.12, 0, z - 0.05, z + 0.05, TRIM, 'YxX')
        for s in (-1, 1):  # crossed bars in the transom
            b.quad(M, [(-w / 2, -0.07, (h if s > 0 else H) - 0.03), (w / 2, -0.07, (H if s > 0 else h) - 0.03), (w / 2, -0.07, (H if s > 0 else h) + 0.03), (-w / 2, -0.07, (h if s > 0 else H) + 0.03)], TRIM)
        b.box(M, -W, W, -0.26, 0, H, H + 0.3, TRIM, 'Y')
        z = H + 0.3
        if head == 'tri':
            b.add([(-W - 0.08, y, z) for y in (-0.34, 0)] + [(W + 0.08, y, z) for y in (-0.34, 0)] + [(0, y, z + crown) for y in (-0.34, 0)],
                  [[0, 2, 4], [0, 1, 3, 2], [2, 3, 5, 4], [1, 0, 4, 5]], TRIM, 'paint', M)
        elif head == 'broken':
            R = (W * W + crown * crown) / (2 * crown)
            a = math.asin(W / R)
            C = M @ at(z=z + crown - R)
            for a0, a1 in ((math.pi / 2 - a, math.pi / 2 - a * 0.22), (math.pi / 2 + a * 0.22, math.pi / 2 + a)):
                kit.ring_sector(b, C, R - 0.17, R, a0, a1, -0.36, 0, TRIM, 6)
            pts = [(R * 0.98 * math.sin(t), -0.1, R * 0.98 * math.cos(t) + crown - R) for t in [a - 2 * a * i / 10 for i in range(11)]]
            b.quad(M @ at(z=z), pts, TRIM)
            kit.urn(b, M @ at(0, -0.18, z), 0.62)
    return x, y, make, W + 0.1, H + 0.3 + crown


def arch_door(x, y, w=1.9, spring=2.4, leaf=GREEN):
    """Double door under a fanlight in a white arch (Knight, Coleman)."""
    r, case = w / 2, 0.28

    def make(b, M):
        b.box(M, -r - 0.6, r + 0.6, -1.0, 0, 0, 0.14, GRANITE, 'zY')
        n = 6 if b.far else 14
        fan = lambda q, y: [(q * math.cos(math.pi * i / n), y, q * math.sin(math.pi * i / n)) for i in range(n + 1)]
        S = M @ at(z=spring)
        if b.far:
            b.quad(S, fan(r + case, -0.1), TRIM)
            b.quad(M, [(-r - case, -0.1, 0), (r + case, -0.1, 0), (r + case, -0.1, spring), (-r - case, -0.1, spring)], TRIM)
            b.quad(S, fan(r, -0.16), PAL['window'], 'pane')
            b.quad(M, [(-r, -0.16, 0), (r, -0.16, 0), (r, -0.16, spring), (-r, -0.16, spring)], leaf)
            return
        b.quad(S, fan(r, -0.03), PAL['window'], 'pane')
        kit.ring_sector(b, S, r, r + case, 0, math.pi, -0.16, 0, TRIM, 14)
        for s in (-1, 1):
            b.box(M, *sorted((s * r, s * (r + case))), -0.16, 0, 0, spring, TRIM, 'YZz')
            b.quad(M, [(q, -0.04, z) for q, z in zip([*sorted((s * 0.02, s * r)), *sorted((s * 0.02, s * r))[::-1]], (0.14, 0.14, spring, spring))], leaf)
            for z0, z1 in ((0.35, 1.0), (1.2, 2.1)):  # raised panels
                b.box(M, *sorted((s * 0.18, s * (r - 0.14))), -0.07, -0.04, z0, z1, shade(leaf, 1.25), 'Y')
        for i in range(1, 6):
            b.box(S @ Matrix.Rotation(-math.pi * i / 6, 4, 'Y'), 0, r, -0.08, -0.03, -0.025, 0.025, TRIM, 'YxX')
        b.box(M, -r, r, -0.14, 0, spring - 0.08, spring + 0.08, TRIM, 'YxX')
    return x, y, make, r + case + 0.1, spring + r + case


def glass_door(x, y, w=2.2, h=2.6, frame=IRON, canopy=0.0):
    def make(b, M):
        b.quad(M, [(-w / 2 - 0.1, -0.05, 0), (w / 2 + 0.1, -0.05, 0), (w / 2 + 0.1, -0.05, h + 0.1), (-w / 2 - 0.1, -0.05, h + 0.1)], frame)
        for s in (-1, 1):
            a = sorted((s * 0.05, s * w / 2))
            b.quad(M, [(a[0], -0.1, 0.12), (a[1], -0.1, 0.12), (a[1], -0.1, h), (a[0], -0.1, h)], PAL['window'], 'pane')
        if canopy:
            b.box(M, -w / 2 - 0.5, w / 2 + 0.5, -canopy, 0, h + 0.25, h + 0.5, frame, 'Y')
    return x, y, make, w / 2 + 0.2, h + 0.5


def mullions(b, p, q, z0, z1, nx, nz, color=TRIM, w=0.09, d=0.12):
    """Grid of bars over a glass wall between two footprint points."""
    M, L = kit.frame(p, q), math.dist(p, q)
    if b.far:
        nx, nz, w = max(2, nx // 3), max(1, nz // 2), w * 1.6
    for i in range(nx + 1):
        x = L * i / nx
        b.box(M, x - w / 2, x + w / 2, -d, 0, z0, z1, color, 'YzZxX' if b.far else 'YzZ')
    for j in range(nz + 1):
        z = z0 + (z1 - z0) * j / nz
        b.quad(M, [(0, -d + 0.01, z - w / 2), (L, -d + 0.01, z - w / 2), (L, -d + 0.01, z + w / 2), (0, -d + 0.01, z + w / 2)], color)


def column(b, M, h, r):
    if b.far:
        b.revolve(M, [(r, 0), (r * 0.85, h)], TRIM, 6)
    else:
        kit.column(b, M, h, r)


def unit(h, x, y, z, w=2.6, d=1.6, t=1.3):
    """Louvred roof unit."""
    h.b.box(at(x, y), -w / 2, w / 2, -d / 2, d / 2, z, z + t, PAL['hvac'], 'z')


# ---- Park Manor ------------------------------------------------------------

def manor_windows(h, floors=2, arches=False):
    rows = [(1.0 if floors == 2 else 0.95, h.win(w=1.15, h=1.8, cols=3, rows=4)), (4.15, h.win(w=1.15, h=1.65, cols=3, rows=4)), (7.2, h.win(w=1.05, h=1.5, cols=3, rows=4))]
    arched = [(rows[0][0], h.win(w=1.15, h=1.8, cols=3, rows=4, key=None, arch=True)), *rows[1:floors]]
    return rows[:floors], arched


def park_manor_north(h):
    rows, _ = manor_windows(h)
    Z, P = 7.1, 0.74
    front = [(-18.7, 0.6), (-8.7, 0.6), (-8.7, 1.1), (9.7, 1.1), (9.7, 0), (19.6, 0), (19.6, 15.4), (10.1, 15.4), (10.1, 13.7), (-8.7, 13.7), (-8.7, 15.9), (-18.7, 15.9)]
    h.tier(front, Z, rows=rows, bay=3.6, quoins=(0, 1, 4, 5, 6, 7, 10, 11), margin=0.9,
           edges={2: {'bay': 3.55}, 0: {'xs': (2.6, 7.4)}, 4: {'xs': (2.6, 7.3)}, 6: {'xs': (2.4, 7.1)}, 10: {'xs': (2.6, 7.4)}},
           doors=[door(0.5, 1.1, head='broken'), door(0.7, 13.7, head='broken', leaf=GREEN)])
    main = h.roof((-13.7, 14.7, 1.1, 13.7), Z, gable(P), ends=(False, False))
    left = h.roof((-18.7, -8.7, 0.6, 15.9), Z, gable(P), axis='y')
    right = h.roof((9.7, 19.6, 0, 15.4), Z, gable(P), axis='y')
    attic, lunette = h.win(w=0.95, h=1.4, cols=2, rows=4), h.win(w=1.5, h=1.35, cols=3, rows=3, top=0.45)
    h.gable_window(left, -1, Z + 0.55, attic, (-1.3, 1.3))
    h.gable_window(right, -1, Z + 0.6, lunette)
    h.gable_window(left, 1, Z + 0.6, lunette)
    h.gable_window(right, 1, Z + 0.6, lunette)
    for side in (-1, 1):
        h.dormers(main, side, [-7.1, -3.55, 0, 3.55, 7.1])
    h.dormers(left, 1, [-4, 0, 4])  # seen along the ridge: low v is east, high v west
    h.dormers(right, -1, [-4, 0, 4])
    h.chimney(-13.7, 3.6, Z + 2, Z + 6.2, 1.6, 1.0)
    h.chimney(14.7, 12.6, Z + 2, Z + 6.0, 1.6, 1.0)
    for x0, x1 in ((-21.7, -18.7), (19.6, 21.7)):  # white side porches
        h.tier((x0, x1, 3.5, 8.1), 3.1, wall=PLASTER, rows=[(0.7, h.win(w=0.8, h=1.7, cols=2, rows=4, key=None, sill=TRIM))], bay=1.3, margin=0.4)
        h.deck(rect(x0, x1, 3.5, 8.1), 3.14, PAL['shingle'])


def park_manor_south(h):
    rows, arched = manor_windows(h)
    Z, P = 7.1, 0.74
    body = [(-25.8, 3.0), (-15.4, 3.0), (-15.4, 6.2), (2.2, 6.2), (2.2, 4.3), (13.4, 4.3), (13.4, 19.8), (2.8, 19.8), (2.8, 18.3), (-14.9, 18.3), (-14.9, 19.9), (-25.8, 19.9)]
    triple, seven = (1.9, 5.2, 8.5), [1.35 + 2.48 * i for i in range(7)]
    h.tier(body, Z, rows=rows, bay=3.4, quoins=(0, 1, 4, 5, 6, 7, 10, 11), margin=0.9,
           edges={0: {'rows': arched, 'xs': triple}, 2: {'xs': seven}, 4: {'rows': arched, 'xs': (2.2, 5.6, 9.0)}, 6: {'rows': arched, 'xs': (2, 5.3, 8.6)}, 8: {'xs': seven}, 10: {'rows': arched, 'xs': (2.4, 5.45, 8.5)}},
           doors=[door(-6.6, 6.2, head='broken', leaf=GREEN), door(-6.05, 18.3, head='broken')])
    main = h.roof((-20.6, 7.8, 6.2, 18.3), Z, gable(P), ends=(False, False))
    left = h.roof((-25.8, -15.4, 3.0, 19.9), Z, gable(P), axis='y')
    right = h.roof((2.2, 13.4, 4.3, 19.8), Z, gable(P), axis='y')
    lunette = h.win(w=1.5, h=1.35, cols=3, rows=3, top=0.45)
    for r in (left, right):
        h.gable_window(r, -1, Z + 0.7, lunette)
        h.gable_window(r, 1, Z + 0.7, lunette)
    h.dormers(main, -1, [-7.4, -3.7, 3.7, 7.4])
    h.dormers(main, -1, [0], 'arc', w=1.7, h=1.7)
    h.dormers(main, 1, [-7.4, -3.7, 0, 3.7, 7.4])
    for x in (-13, -6.5, 0):
        unit(h, x, 13.6, Z + 3.3, 3.2)
    h.chimney(3.4, 13.2, Z + 3, Z + 6.6, 1.5, 1.0)
    # stoop in front of the College Drive door (inside the mapped footprint)
    h.b.box(at(), -9.4, -5.6, 4.3, 6.2, 0, 0.16, GRANITE, 'zY')
    # low service wing at the south-east end
    h.tier((13.4, 25.8, 0.1, 13.9), 3.9, rows=[(1.0, h.win(w=1.1, h=1.6, cols=3, rows=4))], bay=3.4, doors=[door(15.3, 0.1, head='flat', leaf=GREEN)])
    h.hip((13.4, 25.8, 0.1, 13.9), 3.94, 0.62)


def park_manor_central(h):
    rows, _ = manor_windows(h, 3)
    Z, P = 9.7, 0.7
    body = [(-31.7, 5.8), (24.3 + 7.4, 5.8), (31.7, 20.3), (22.4, 20.3), (22.4, 19.3), (-22.4, 19.3), (-22.4, 21.2), (-31.7, 21.2)]
    h.tier(body, Z, rows=rows, bay=3.1, quoins=(0, 1, 2, 3, 6, 7), belts=(3.75,), doors=[door(11.1, 19.3, head='flat', leaf=GREEN)],
           edges={2: {'xs': (2.4, 7)}, 6: {'xs': (2.3, 7)}})
    main = h.roof((-27, 27, 5.8, 19.3), Z, gable(P), ends=(False, False))
    left = h.roof((-31.7, -22.3, 5.8, 21.2), Z, gable(P), axis='y')
    right = h.roof((22.3, 31.7, 5.8, 20.3), Z, gable(P), axis='y')
    lunette = h.win(w=1.9, h=1.4, cols=3, rows=3, top=0.5)
    for r in (left, right):
        h.gable_window(r, -1, Z + 0.6, lunette)
        h.gable_window(r, 1, Z + 0.6, lunette)
    h.dormers(main, -1, [-19.6, -16.4, -13.2, -10, 12.1, 15.3, 18.5, 21.3 - 0.9])
    h.dormers(main, 1, [-19.6, -15.4, -11.2, -7, -2.8, 1.4, 5.6, 9.8, 14, 18.2])
    h.dormers(left, 1, [-4, 0, 4])
    h.dormers(right, -1, [-4, 0, 4])
    # taller five-bay centre with a segmental pediment
    c, w = 1.0, 7.4
    top = [*rows, (10.35, h.win(w=1.0, h=1.3, cols=2, rows=4))]
    h.tier((c - w, c + w, 5.35, 12), 12.3, rows=top, bay=2.85, quoins=(0, 1), belts=(3.75,), edges={1: {'rows': top[3:]}, 2: None, 3: {'rows': top[3:]}})
    h.roof((c - w, c + w, 5.35, 14.5), 12.32, gable(0.12), wall=None, ends=(False, False), over=0.44)
    h.roof((c - 4.2, c + 4.2, 5.35, 11.5), 12.3, arc(1.9, 6 if h.far else 14), axis='y', ends=(True, False), over=0.15, gable_over=0.25)
    if not h.far:  # oval in the pediment
        kit.ring_sector(h.b, kit.frame((c, 5.35), (c + 1, 5.35)) @ at(z=13.2), (0.32, 0.42), (0.48, 0.58), 0, 2 * math.pi, -0.08, 0, TAN, 14)
        h.b.quad(at(c, 5.33, 13.2), [(0.33 * math.cos(math.pi * k / 7), 0, 0.43 * math.sin(math.pi * k / 7)) for k in range(14)], PAL['window'], 'pane')
    # glazed porch
    lights = h.win(w=1.05, h=2.4, cols=2, rows=4, key=None, sill=TRIM)
    h.tier((-5, 7, 3.05, 5.8), 3.6, wall=PLASTER, rows=[(0.5, lights)], bay=1.45, margin=0.3, doors=[glass_door(1, 3.05, 2.2, 2.7, TRIM)])
    h.deck(rect(-5, 7, 3.05, 5.8), 3.64, PAL['shingle'])
    # curved white sunrooms at both ends
    arched = h.win(w=0.95, h=2.0, cols=2, rows=4, top=0.47, key=None, sill=TRIM)
    for poly in ([(-31.7, 2.6), (-30.2, 1.3), (-28.2, 0.8), (-25.5, 1.1), (-23.3, 2.6), (-23.3, 5.8), (-31.7, 5.8)], [(24.3, 1.9), (26.6, 0.1), (29.6, 0.4), (31.7, 1.7), (31.7, 5.8), (24.3, 5.8)]):
        h.tier(poly, 3.5, wall=PLASTER, rows=[(0.8, arched)], bay=1.35, margin=0.3)
        h.deck(poly, 3.54, PAL['shingle'])
    for x in (-27, 9.6, 27):
        h.chimney(x, 13.4, Z + 3, Z + 7.2, 1.8, 1.0)
    unit(h, 15, 15, Z + 3.4, 3)


# ---- other brick halls -----------------------------------------------------

def bryant(h):
    Z = 6.1
    up, low = h.win(w=1.15, h=1.6, cols=3, rows=4), h.win(w=1.15, h=1.6, cols=3, rows=4, key=None, arch=True)
    xs = [2.2, 6.0, 9.8, 15.4, 19.0, 22.8, 26.4]
    h.tier((-14.2, 14.2, 0, 14), Z, rows=[(0.75, low), (3.9, up)], bay=3.7, margin=1.0, belts=(3.45,),
           edges={0: {'xs': [x for x in xs if x != 15.4]}}, doors=[door(1.1, 0, 1.3, 2.2, head='tri', transom=0.55), door(11.4, 14, head='flat', leaf=GREEN)])
    F = kit.frame((-14.2, 0), (14.2, 0))
    h.b.place(h.win(w=2.7, h=1.55, cols=6, rows=4), F @ at(15.3, 0, 3.9))  # triple window over the door
    for x in (12.7, 17.9):  # stone panels beside the door
        h.b.box(F, x - 0.6, x + 0.6, -0.05, 0, 2.6, 3.2, TAN, 'Y')
    r = h.roof((-14.2, 14.2, 0, 14), Z + 0.02, gable(0.8))
    for side in (-1, 1):
        h.dormers(r, side, [-12, -8.2, -4.4, -0.4, 3.6, 7.6, 11.6], 'gable')
    attic = h.win(w=1.0, h=1.5, cols=2, rows=4)
    for e in (-1, 1):
        h.gable_window(r, e, Z + 1.1, attic, (-2, 2))
    h.chimney(-13.3, 6.2, Z + 1, Z + 7.5, 1.0, 2.2)


def lunder(h):
    Z = 3.7
    w = h.win(w=1.15, h=1.7, cols=3, rows=4, key=None, sill=TRIM)
    body = [(-11.4, 0), (-6.6, 0), (-6.6, 2.0), (2.6, 2.0), (2.6, 0), (11.4, 0), (11.4, 12), (-11.4, 12)]
    h.tier(body, Z, rows=[(1.0, w)], bay=3.2, margin=0.9, edges={1: None, 3: None, 2: {'xs': (4.3, 7.2)}},
           doors=[door(-4.7, 2.0, head='flat', step=False), door(-11.4, 6, head='flat'), door(11.4, 6, head='flat')])
    r = h.roof((-11.4, 11.4, 0, 12), Z + 0.02, gable(0.76), color=PAL['shingle'])
    h.dormers(r, -1, [-8, -4.2, -0.4, 3.4, 7.4], 'gable', inset=1.6, w=1.25, h=1.4)
    h.dormers(r, 1, [-7.5, -2.5, 2.5, 7.5], 'gable', inset=1.6, w=1.25, h=1.4)
    attic = h.win(w=1.0, h=1.4, cols=2, rows=4, key=None, sill=TRIM)
    for e in (-1, 1):
        h.gable_window(r, e, Z + 0.9, attic, (-1.6, 1.6))
    # recessed front porch: slim white posts, beam, iron rail
    b = h.b
    b.box(at(), -6.6, 2.6, 0, 2, 0, 0.14, GRANITE, 'zYxX')
    b.box(at(), -6.6, 2.6, 0.02, 0.3, Z - 0.75, Z - 0.05, TRIM, 'xX')
    b.quad(None, [(-6.6, 0.3, Z - 0.5), (-6.6, 2, Z - 0.5), (2.6, 2, Z - 0.5), (2.6, 0.3, Z - 0.5)], TRIM)
    for x in (-6.4, -3.6, -0.6, 2.4):
        b.box(at(x, 0.16), -0.09, 0.09, -0.09, 0.09, 0.14, Z - 0.75, TRIM, 'zZ')
    if not h.far:
        for x0, x1 in ((-3.5, -0.7), (-0.5, 2.3)):
            for z in (0.35, 0.95):
                b.box(at(), x0, x1, 0.14, 0.18, z, z + 0.05, IRON, 'xX')
            for i in range(9):
                x = x0 + (x1 - x0) * (i + 0.5) / 9
                b.box(at(x, 0.16), -0.015, 0.015, -0.015, 0.015, 0.35, 0.95, IRON, 'zZ')


def publishers(h):
    Z = 4.5
    tall = h.win(w=1.25, h=2.4, cols=3, rows=5)
    h.tier((-12.8, 12.8, 0, 13), Z, rows=[(1.0, tall)], bay=3.4, quoins=(0, 1, 2, 3), margin=1.6,
           edges={0: {'xs': [2.2, 6.2, 9.6, 16.0, 19.4, 23.4]}, 1: None, 3: {'xs': (3, 10)}},
           doors=[door(0, 0, 1.2, 2.3, head='tri', leaf=GREEN, case=0.34, transom=0.6)])
    prof = gambrel(2.3, 3.6, 5.7)
    r = h.roof((-12.8, 12.8, 0, 13), Z + 0.02, prof)
    h.dormers(r, -1, [-6.6, -3.2, 0.2, 3.6], 'gable', inset=0.45, h=1.5)
    h.dormers(r, 1, [-10, -6, -2, 2, 6, 10], 'gable', inset=0.45, h=1.5)
    arched = h.win(w=1.3, h=1.8, cols=3, rows=4, top=0.5)
    for x in (-10.4, 10.4):  # brick wall dormers over the end bays
        h.tier((x - 1.35, x + 1.35, 0.02, 3), Z + 2.5, z0=Z + 0.06, rows=[(Z + 0.45, arched)], top=None, edges={0: {'xs': (1.35,)}, 1: None, 2: None, 3: None}, light=0)
        h.roof((x - 1.35, x + 1.35, 0.02, 4.4), Z + 2.5, gable(0.75), axis='y', ends=(True, False), over=0.2, gable_over=0.15)
    up = h.win(w=1.0, h=1.6, cols=2, rows=4)
    for e in (-1, 1):
        h.gable_window(r, e, Z + 0.6, up, (-2.8, 0, 2.8) if e > 0 else (-2.8, 2.8))
        h.gable_window(r, e, Z + 3.4, h.win(w=0.8, h=1.1, cols=2, rows=2))
        h.chimney(e * 12.0, 6.5, Z + 4.4, Z + 7.4, 1.0, 2.4)
    # white shopfront entrance on the north-west end
    M = kit.frame((12.8, 0), (12.8, 13)) @ at(6.5)
    b = h.b
    b.box(M, -3.4, 3.4, -0.25, 0, 0, 3.6, TRIM, 'zY')
    b.box(M, -3.6, 3.6, -0.42, 0, 3.3, 3.65, TRIM, 'Y')
    x, y, make, _, _ = door(0, 0, 1.1, 2.2, head='flat', leaf=GREEN, case=0.2, transom=0.45)
    make(b, M @ at(0, -0.25))
    show = h.win(w=1.5, h=1.7, cols=4, rows=4, key=None, sill=TRIM)
    for s in (-1, 1):
        b.place(show, M @ at(s * 2.2, -0.25, 1.0))
    h.lights.append((tuple(M @ kit.Vector((0, -2.2, 2.6))), 0.6, 2.6))
    # flat brick entry block on the south-west side
    h.tier((4.0, 8.0, 12.6, 17.4), 4.6, top='coping', edges={0: None, 1: {'xs': [2.4], 'rows': [(2.0, h.win(w=0.9, h=1.3, cols=2, rows=3))]}},
           doors=[door(6, 17.4, head='flat', leaf=GREEN)])


def cruickshank(h):
    Z = 3.4
    w = h.win(w=1.2, h=1.5, cols=3, rows=4, key=None)
    body = [(-8.5, 3.6), (8.5, 3.6), (8.5, 30.7), (-8.5, 30.7)]
    h.tier(body, Z, rows=[(1.0, w)], bay=3.6, quoins=())
    r = h.roof((-8.5, 8.5, 3.6, 30.7), Z + 0.02, gambrel(2.0, 3.2, 5.0), axis='y')
    for e in (-1, 1):
        h.gable_window(r, e, Z + 0.75, w, (-4.6, 4.6) if e < 0 else (-4, 0, 4))
    for side in (-1, 1):
        h.dormers(r, side, [-9.6, -4.8, 0, 4.8, 9.6], 'gable', inset=0.4, h=1.45)
    # angular entrance block with banners
    h.tier([(-2.1, 0.6), (3.3, 0.0), (7.0, 2.8), (7.0, 6.6), (-2.1, 6.6)], 7.6, top='coping', trim=METAL, doors=[glass_door(-0.2, 0.4, 1.9, 2.8)])
    M = kit.frame((-2.1, 0.6), (3.3, 0.0))
    for i, c in enumerate(('gold', 'babsonGreenLt', 'babsonGreen')):
        h.b.box(M, 1.0 + i * 1.3, 1.95 + i * 1.3, -0.12, -0.06, 3.7, 6.5 - i * 0.2, PAL[c], 'Y')


def nichols(h):  # PROVISIONAL: map drawing only (brick, long low-pitched roof, one chimney)
    Z = 5.6
    w = h.win(w=1.3, h=1.9, cols=3, rows=4)
    h.tier([(-24.8, 8.9), (0.4, 8.9), (0.4, 0), (24.8, 0), (24.8, 29.1), (-24.8, 29.1)], Z, rows=[(1.6, w)], bay=4.2, doors=[door(12.6, 0, 1.6, 2.3, head='flat')])
    h.roof((-24.8, 24.8, 8.9, 29.1), Z + 0.02, gable(0.4))
    h.roof((0.4, 24.8, 0, 19), Z + 0.02, gable(0.3), axis='y', ends=(True, False))
    h.chimney(4.5, 14, Z + 1, Z + 5.4, 1.6, 1.0)


def westgate(h):  # PROVISIONAL: map drawing only (small brick house, gabled)
    Z = 5.6
    w = h.win(w=1.1, h=1.6, cols=3, rows=4)
    h.tier((-10.4, 10.4, 0, 7), Z, rows=[(0.9, w), (3.7, w)], bay=3.2, doors=[door(-5, 0, head='flat')])
    r = h.roof((-10.4, 10.4, 0, 7), Z + 0.02, gable(0.72))
    h.tier((-7, 6.8, 6.9, 9.5), 3.2, rows=[(0.9, w)], bay=3.2)
    h.roof((-7, 6.8, 4.4, 9.5), 3.22, lambda W: [(-W, W * 0.9), (W, 0)], wall=None, over=0.45)
    h.chimney(-8.6, 3.5, Z + 1.5, Z + 4.3, 1.4, 0.9)


def trim(h):
    """Pub wing (north) from photos 7/01-13. The main hall is PROVISIONAL: only its flat roof
    and bowed east wall are known from the map."""
    big = h.win(w=2.5, h=3.3, cols=5, rows=6, top=0.55, key=None, sill=TRIM)
    H = 6.6
    main = h.nodes(2, 4, 6, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18)
    h.tier(main, H, rows=[(0.9, big)], bay=5.2, top='coping', edges={3: None, 4: None, 5: None}, doors=[glass_door(-10.3, 44.1, 2.4, 2.7, TRIM, 1.6), glass_door(-22.8, 23.5, 2.4, 2.7, TRIM, 1.2)])
    pub = (2.2, 19.0, 43.8, 64.4)
    h.tier(pub, 5.6, rows=[(0.7, big)], bay=4.0, top='coping', edges={2: {'xs': (5.75, 8.7, 11.65)}}, belts=(5.0,),
           doors=[(4.3, 64.4, pub_door, 1.9, 4.5)])
    # white glazed bay on a brick base at the terrace corner; it stands partly outside the footprint
    c, R = (18.2, 63.6), 3.3
    octo = [(c[0] + R * math.cos(math.pi / 8 + k * math.pi / 4), c[1] + R * math.sin(math.pi / 8 + k * math.pi / 4)) for k in range(8)]
    h.tier(octo, 0.8, top=None)
    h.tier(octo, 4.9, z0=0.8, wall=PLASTER, rows=[(1.5, h.win(w=1.7, h=2.7, cols=4, rows=5, key=None, sill=TRIM))], bay=2.4, margin=0.2)
    h.deck(octo, 4.93, PAL['shingle'])
    h.solids.append((octo, 4.9))


def pub_door(b, M):
    b.box(M, -1.8, 1.8, -0.5, 0, 0, 3.9, TRIM, 'zY')
    b.box(M, -2.1, 2.1, -0.9, 0, 3.9, 4.35, TRIM, 'Y')
    G = M @ at(0, -0.52)
    for x0, x1, z0, z1 in ((-1.4, -1.0, 0.3, 2.4), (-0.85, -0.06, 0.4, 2.4), (0.06, 0.85, 0.4, 2.4), (1.0, 1.4, 0.3, 2.4), (-1.4, 1.4, 2.65, 3.6)):
        b.quad(G, [(x0, 0, z0), (x1, 0, z0), (x1, 0, z1), (x0, 0, z1)], PAL['window'], 'pane')
        if not b.far:
            for k in range(1, 4):
                z = z0 + (z1 - z0) * k / 4
                b.quad(G, [(x0, -0.02, z - 0.02), (x1, -0.02, z - 0.02), (x1, -0.02, z + 0.02), (x0, -0.02, z + 0.02)], TRIM)


def knight(h):
    b = h.b
    H, F = 9.2, 0.3
    sash = h.win(w=1.35, h=1.6, cols=4, rows=4)
    arched = h.win(w=1.7, h=3.0, cols=4, rows=6, top=0.85, sill=TAN)
    doors = [arch_door(x, 3.8, 1.75, 2.5) for x in (-2.7, 0.5, 3.7)]
    h.tier((-7.7, 8.7, 3.8, 34.8), H, rows=[], edges={0: {'rows': [(5.75, sash)], 'xs': (2.0, 5.0, 8.2, 11.4, 14.4)}}, doors=doors, top='cornice')
    # portico
    h.tier((-7.7, 8.7, 0.3, 4.0), H, z0=H - 1.45, wall=PLASTER, edges={i: None for i in range(4)}, light=0)
    b.quad(None, [(-7.7, 0.3, H - 1.45), (-7.7, 3.8, H - 1.45), (8.7, 3.8, H - 1.45), (8.7, 0.3, H - 1.45)], TRIM)
    b.box(at(), -7.9, 8.9, 0, 3.8, 0, F, GRANITE, 'zY')
    b.box(at(), -7.4, 8.4, -0.4, 0, 0, F / 2, GRANITE, 'zY')
    for i in range(6):
        column(b, at(-7.1 + 3.04 * i, 0.85, F), H - 1.45 - F, 0.44)
    h.lights += [((x, -7, 0.8), 0.6, 9) for x in (-5, 0.5, 6)] + [((x, 2.6, 0.8), 0.45, 3.0) for x in (-4.5, -1, 2, 5.5)]
    h.hip((-7.7, 8.7, 0.3, 34.8), H + 0.04, 0.5, 2.7, over=0.46)
    for x in (-6.4, 7.4):
        h.chimney(x, 7, H + 0.4, H + 4.2, 1.7, 1.1)
    # low side wings
    small = h.win(w=0.8, h=1.0, cols=2, rows=2)
    for x0, x1, y0 in ((-12.9, -7.5, 6.5), (8.5, 13.8, 6.5)):
        h.tier((x0, x1, y0, 34.8), 6.6, rows=[(2.4, arched)], bay=5.2, top='coping', quoins=())
    # Malloy Hall behind: brick piers under concrete arches
    M1 = 8.4
    mal = h.nodes(5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 17, 18)
    slot = h.win(w=0.8, h=1.7, cols=1, rows=2, key=None, sill=TAN, trim=IRON, case=0.06)
    low = h.win(w=1.6, h=1.4, cols=3, rows=2, key=None, sill=TAN)
    t = h.tier(mal, M1, rows=[(0.9, low), (4.6, slot)], bay=3.8, top='coping', edges={9: None, 10: None}, doors=[], trim=TAN)
    for i, (p, q) in enumerate(t.edges):
        L, M = math.dist(p, q), kit.frame(p, q)
        n = round(L / 3.8)
        if L < 12 or i == 11:
            continue
        for k in range(n + 1):
            x = min(max(L * k / n, 0.35), L - 0.35)
            if h.covered(t, tuple((M @ kit.Vector((x, -0.3, 0)))[:2]), 0, 6):
                continue
            b.box(M, x - 0.3, x + 0.3, -0.34, 0, 0, 6.6, PAL['brickDark'], 'zZY')
            b.box(M, x - 0.36, x + 0.36, -0.42, 0, 6.6, 7.6, TAN, 'Y')
            if k < n and not h.far:
                kit.ring_sector(b, M @ at(L * (k + 0.5) / n, 0, 5.4), (L / n / 2 - 0.3, 1.2), (L / n / 2 - 0.3, 1.75), 0, math.pi, -0.16, 0, TAN, 8)
    # stair tower entrance on the east side, where the walk arrives
    h.tier((-16.4, -13.6, 34.8, 39.9), 9.6, top='coping', trim=TAN, doors=[glass_door(-16.4, 37.4, 2.2, 2.6, TRIM)],
           edges={3: {'xs': [2.5], 'rows': [(4.0, h.win(w=3.0, h=3.0, cols=3, rows=1, key=None, sill=TAN, case=0.1))]}, 0: None, 1: None, 2: None})


def coleman(h):
    Z, W = 8.0, 8.8
    tall = h.win(w=1.9, h=5.2, cols=3, rows=7, top=0.95, sill=TRIM)
    short = h.win(w=1.9, h=1.9, cols=3, rows=3, top=0.95, sill=TRIM)
    hall = (-14.2, 15.8, 4.0, 24.0)
    xs = [2.6 + 4.13 * i for i in range(7)]
    entry = dict(w=1.7, h=2.3, leaf=GREEN, case=0.4, transom=0.7)
    h.tier(hall, Z, rows=[(1.1, tall)], edges={0: {'xs': xs}, 2: {'xs': xs}}, doors=[door(0.8, 4.0, head='flat', **entry), door(0.8, 24, head='flat', **entry)])
    for p, q in (((-14.2, 4), (15.8, 4)), ((15.8, 24), (-14.2, 24))):
        h.b.place(short, kit.frame(p, q) @ at(15, 0, 4.4))  # short arched window above each door
    h.roof((-21.5, 21.5, 4.0, 24.0), Z + 0.02, gable(0.42), ends=(False, False))  # runs into the wing roofs
    # glazed clerestory along both slopes
    h.tier((-12.5, 14.1, 7.4, 20.6), 11.3, z0=9.2, wall=PLASTER, rows=[(9.95, h.win(w=1.75, h=0.95, cols=2, rows=1, key=None, sill=TRIM, case=0.07))], bay=2.0, margin=0.3, light=0, edges={1: None, 3: None})
    h.roof((-12.5, 14.1, 7.4, 20.6), 11.33, gable(0.16), wall=PLASTER, gable_over=0.2)
    rows = [(0.9, h.win(w=1.05, h=1.6, cols=2, rows=4)), (3.6, h.win(w=1.05, h=1.6, cols=2, rows=4)), (6.2, h.win(w=1.0, h=1.4, cols=2, rows=4))]
    attic = h.win(w=0.9, h=1.4, cols=2, rows=4, top=0.35)
    for x0, x1, out in ((-29.8, -15.3, 1), (15.3, 29.8, -1)):
        side = door(x0 + 7.2, 0.0, head='tri', leaf=GREEN)
        h.tier((x0, x1, 0.0, 20.8), W, rows=rows, bay=3.4, quoins=(0, 1, 2, 3), edges={0: {'xs': (2.4, 7.2, 12.0)}, 2: {'xs': (2.4, 7.2, 12.0)}}, doors=[side])
        r = h.roof((x0, x1, 0.0, 20.8), W + 0.02, gable(0.66), axis='y')
        for e in (-1, 1):
            h.gable_window(r, e, W + 1.2, attic)
        for s in (-1, 1):
            h.dormers(r, s, [-7.4, -3.7, 0, 3.7, 7.4] if s == out else [-7.6, 7.6], 'gable')
        h.chimney((x0 + x1) / 2 + out * -3.2, 15, W + 2, W + 7, 1.3, 1.6)


def forest(h):
    """Forest Hall (brick, from photos 2/01-02) with Public Safety (6) and Sullivan (5), which share
    its map outline. Those two are PROVISIONAL: white gabled buildings on the map drawing."""
    sash = h.win(w=1.15, h=1.8, cols=2, rows=4)
    rows = [(0.9, sash), (4.0, sash)]
    Z = 6.6
    north = h.nodes(5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19)
    h.deck(north, Z - 0.02)  # the shallow bays that stand out beyond the main roof
    h.tier(north, Z, rows=rows, bay=3.5, doors=[door(-24.5, 80.4, head='flat', leaf=GREEN), door(12, 75, head='flat', leaf=GREEN)])
    F, r = h.sub(5, 9, 10, 14, 16, 19)
    a = h.roof((r[0], r[1], r[2] + 0.4, r[3] - 0.4), Z + 0.02, gable(0.86), F=F)
    us = [-31 + 3.7 * i for i in range(17)]
    flat = lambda q: [u for u in us if abs(u) < a.hl - 1.5]
    h.dormers(a, -1, flat(us), 'flat', inset=0.7, w=1.5, h=1.7)
    h.dormers(a, 1, flat(us), 'flat', inset=0.7, w=1.5, h=1.7)
    spine = h.nodes(20, 1, 2, 3, 4, 5, 19)
    h.tier(spine, Z, rows=rows, bay=3.5)
    F, r = h.sub(20, 1, 5, 19)
    s = h.roof((r[0], r[1] + 5.0 if r[1] > 0 else r[1], r[2], r[3]), Z + 0.02, gable(0.86), F=F)
    for side in (-1, 1):
        h.dormers(s, side, [-s.hl + 3 + 4.2 * i for i in range(8)], 'flat', inset=0.7, w=1.5, h=1.7)
    h.chimney(8, 79.6, Z + 1, Z + 7.6, 2.2, 1.6)
    # Public Safety and Sullivan
    white = h.win(w=1.05, h=1.6, cols=2, rows=4, key=None, sill=TRIM)
    for ids, z, pitch, dr in (((21, 22, 23, 28, 30, 31, 32, 33), 4.9, 0.5, (-25, 29)), ((37, 38, 40, 41, 42, 43, 44, 45, 47, 48), 5.2, 0.42, (10, 14))):
        h.tier(h.nodes(*ids), z, wall=CLAPBOARD, rows=[(0.9, white), (3.1, white)], bay=3.4, doors=[door(*dr, head='flat')])
        F, r = h.sub(*ids)
        h.roof(r, z + 0.02, gable(pitch), wall=CLAPBOARD, F=F, color=PAL['shingle'])
    link = h.nodes(33, 34, 35, 36, 37, 48, 0, 1, 20, 21)
    h.tier(link, 3.2, wall=CLAPBOARD, top='coping')


def forest_annex(h):  # PROVISIONAL: map drawing only (white, green metal roof, flat link)
    w = h.win(w=1.05, h=1.6, cols=2, rows=4, key=None, sill=TRIM)
    main = h.nodes(18, 19, 20, 0, 1, 2, 3, 16, 17)
    h.tier(main, 4.4, wall=CLAPBOARD, rows=[(1.2, w)], bay=3.3, doors=[door(5.0, 0.4, head='flat')])
    h.roof((-4.9, 14.6, 0.3, 8.0), 4.42, gable(0.55), wall=CLAPBOARD, color=shade(PAL['cupola'], 1.5), seam=True)
    h.tier(h.nodes(3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16), 3.4, wall=CLAPBOARD, rows=[(1.0, w)], bay=3.6, top='coping')


# ---- white and small buildings ---------------------------------------------

def millea(h):  # PROVISIONAL: map drawing only (white, gabled, two wings)
    w = h.win(w=1.05, h=1.6, cols=2, rows=4, key=None, sill=TRIM)
    rows = [(0.9, w), (3.6, w)]
    h.tier([(-12.1, 1.45), (0.5, 1.45), (0.5, 0), (9.7, 0), (9.7, 15), (0.5, 15), (0.5, 10.9), (-12.1, 10.9)], 5.4, wall=CLAPBOARD, rows=rows, bay=3.0, doors=[door(2.4, 0, head='flat')])
    r = h.roof((-12.1, 5, 1.45, 10.9), 5.42, gable(0.62), wall=CLAPBOARD, ends=(True, False))
    s = h.roof((0.5, 9.7, 0, 15), 5.42, gable(0.62), axis='y', wall=CLAPBOARD)
    for q, e in ((r, -1), (s, -1), (s, 1)):
        h.gable_window(q, e, 5.42 + 0.7, w)
    h.tier((9.6, 12.1, 4.5, 11.1), 3.0, wall=CLAPBOARD, rows=[(0.9, w)], bay=2.6)
    h.deck(rect(9.6, 12.1, 4.5, 11.1), 3.04, PAL['shingle'])


def post_office(h):  # PROVISIONAL: map drawing only (small, white, one storey)
    w = h.win(w=1.1, h=1.6, cols=2, rows=4, key=None, sill=TRIM)
    h.tier((-7.5, 7.5, 0, 9.5), 3.6, wall=CLAPBOARD, rows=[(1.0, w)], bay=2.9, doors=[door(0, 0, head='flat', leaf=GREEN)])
    r = h.roof((-7.5, 7.5, 0, 9.5), 3.62, gable(0.55), wall=CLAPBOARD)


def chapel(h):
    """Glavin Chapel: granite box, south side all glass, steeple sculpture at the south-east corner."""
    b, H = h.b, 11.0
    x0, x1, y1 = -6.7, 6.7, 13.9
    h.tier((x0, x1, 0, y1), H, wall=GRANITE_BLOCKS, base=None, top='coping', trim=TAN, doors=[glass_door(x1, y1 - 2.4, 1.9, 2.6, TRIM, 1.2)], light=0.42)
    # glass wall
    p, q = (x0, y1 - 0.5), (x0, 0.5)
    M, L = kit.frame(p, q), math.dist(p, q)
    b.quad(M, [(0, -0.05, 0.25), (L, -0.05, 0.25), (L, -0.05, H - 1.2), (0, -0.05, H - 1.2)], PAL['glass'], 'glass')
    mullions(b, p, q, 0.25, H - 1.2, 9, 7, w=0.1, d=0.18)
    # pointed slit window
    S = kit.frame((x0, 0), (x1, 0)) @ at(7.6)
    pts = lambda w, z0, z1, t, y: [(-w, y, z0), (w, y, z0), (w, y, z1), (0, y, z1 + t), (-w, y, z1)]
    b.quad(S, pts(0.95, 3.2, 8.8, 1.1, -0.06), TAN)
    b.quad(S, pts(0.6, 3.5, 8.6, 0.8, -0.09), shade(PAL['granite'], 0.8))
    b.quad(S, pts(0.28, 3.6, 8.5, 0.4, -0.12), PAL['glass'], 'glass')
    # steeple: metal cone on the corner carrying a white sail and arc
    n = 6 if h.far else 14
    C = at(x0 + 0.75, 0.1)
    b.revolve(C, [(0.12, 4.6), (0.8, H + 1.3), (0.62, H + 1.3), (0.5, H + 0.6)], METAL, n)
    b.box(C, -0.06, 0.06, -0.06, 0.06, H + 0.6, H + 6.2, TRIM, 'z')
    v = [(0.06, H + 1.6), (0.95, H + 2.6), (0.12, H + 5.9)]
    b.add([(x, y, z) for y in (-0.05, 0.05) for x, z in v], [[0, 1, 2], [5, 4, 3], [0, 3, 4, 1], [1, 4, 5, 2], [2, 5, 3, 0]], TRIM, 'paint', C)
    kit.ring_sector(b, C @ at(-0.1, 0, H + 3.0), (0.95, 1.6), (1.15, 1.8), math.pi * 0.55, math.pi * 1.5, -0.05, 0.05, TRIM, 5 if h.far else 12)
    h.top = H
    h.lights += [((x0 - 3, -3, 1), 0.7, 12)]


def woodland(h, blocks, ends=SMOOTH, doors=()):
    """Two-storey boxes under single-slope roofs, tall dark slot windows, brown edges (photo 79/01)."""
    slot = h.win(w=0.75, h=1.7, cols=1, rows=2, key=None, sill=BROWN, trim=BROWN, case=0.07)
    for i, r in enumerate(blocks):
        z = 5.7 - 0.25 * (i % 2)
        n = max(1, round((r[1] - r[0]) / 4.4))
        xs = [(r[1] - r[0]) * (k + 0.5) / n + s for k in range(n) for s in (-0.75, 0.75)]
        side = {'bay': 5.5} if ends is SMOOTH else {'xs': (), 'wall': ends}  # colored end walls stay blank
        h.tier(r, z, wall=SMOOTH, rows=[(0.8, slot), (3.5, slot)], edges={0: {'xs': xs}, 2: {'xs': xs}, 1: side, 3: side},
               top=None, doors=[d for d in doors if r[0] <= d[0] <= r[1]])
        h.roof(r, z, shed(0.2), wall=ends, high=SMOOTH, over=0.3, gable_over=0.2, color=PAL['shingle'], trim=BROWN)


def house_door(x, y=0.0):
    return door(x, y, 1.0, 2.1, head='flat', leaf=BROWN, transom=0.0 + 0.05, case=0.12)


def simple_woodland(*blocks, at_x):  # PROVISIONAL: same family as no. 9; drawn on the map as small steep-roofed blocks
    return lambda h: woodland(h, blocks, doors=[house_door(at_x, min(b[2] for b in blocks if b[0] <= at_x <= b[1]))])


def woodland9(h):
    woodland(h, [(0.6, 14.2, 0.0, 14.3), (-17.8, 0.6, 2.55, 16.3), (14.2, 17.8, 0.9, 12.1)], SAGE, [house_door(3.0, 0.0)])


# ---- grey clad buildings ---------------------------------------------------

def band(h, w=2.3, hh=1.2):
    return h.win(w=w, h=hh, cols=2, rows=1, key=None, sill=PAL['modern'], trim=shade(PAL['shutter'], 1.4), case=0.08, lean=True)


def pyramid(h, r, z, pitch=0.45, over=1.0):
    x0, x1, y0, y1 = r[0] - over, r[1] + over, r[2] - over, r[3] + over
    c = ((x0 + x1) / 2, (y0 + y1) / 2, z + min(x1 - x0, y1 - y0) / 2 * pitch)
    e = [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)]
    for a, d in zip(e, e[1:] + e[:1]):
        h.b.slope([a, d, c], METAL, seam=True)
        h.b.quad(None, [(*a[:2], z - 0.35), (*d[:2], z - 0.35), d, a], shade(PAL['modern'], 0.9))
    h.b.quad(None, [(*p[:2], z - 0.35) for p in e[::-1]], PAL['modern'])
    h.top = max(h.top, c[2])


# Sliver between two Woodside wings and the conference center (map metres), roofed over
GAP = [(-316.0, 198.2), (-315.0, 195.0), (-308.0, 189.6), (-306.3, 189.3), (-306.3, 192.7)]


def conference(h):
    """Executive Conference Center: grey clapboard, flat roofs, band windows, zinc pyramids over the entrance."""
    w = band(h)
    q = h.nodes
    ring = h.nodes(*range(0, 69)) + [(-32.4, 106.0), (-6.0, 106.0), (-6.0, 98.8)] + h.nodes(81, 82)
    x = next(e for e in campus_data.meta()['extraBuildings'] if e['num'] == '83')
    for k in x['wings']:
        h.ghost([h.local(p) for p in wing(x['hub'], k)], 9.0)
    h.ghost([h.local(p) for p in GAP], 9.2)
    h.tier(ring, 9.2, wall=GREY, rows=[(1.0, w), (4.0, w), (7.0, w)], bay=5.2, top='coping', base=None, trim=PAL['modern'], light=0.22)
    lobby = q(68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80) + [(-6.0, 98.8), (-6.0, 106.0), (-32.4, 106.0)]
    t = h.tier(lobby, 3.9, wall=('pane', PAL['window'], (1, 1)), base=None, top='coping', trim=PAL['modern'])
    for i, (a, c) in enumerate(t.edges[:13]):
        if math.dist(a, c) > 1:
            mullions(h.b, a, c, 0.1, 3.5, max(1, round(math.dist(a, c) / 1.5)), 2, IRON, 0.1, 0.1)
    drum = (-26.5, -13.5, 91.8, 104.8)
    h.tier(drum, 7.0, z0=3.4, wall=GREY, rows=[(5.4, h.win(w=2.6, h=1.0, cols=2, rows=1, key=None, sill=PAL['modern'], trim=IRON, case=0.08))], bay=3.1, margin=0.4, top=None, light=0.3)
    pyramid(h, drum, 7.35)
    porch = (-22.0, -15.7, 84.2, 89.4)
    pyramid(h, porch, 4.35, 0.5, 0.8)
    for x in (-22.3, -15.4):
        h.b.revolve(at(x, 84.0), [(0.42, 0), (0.42, 4.0)], PAL['granite'], 6 if h.far else 12)
    h.lights += [((-19, 82, 1.5), 0.6, 6)]
    unit(h, 30, 130, 8.9, 5, 3, 1.6)
    unit(h, -50, 100, 8.9, 6, 3, 1.8)
    h.top = 9.2


def woodside(i):
    def spec(h):
        x = next(e for e in campus_data.meta()['extraBuildings'] if e['num'] == '83')
        for k, w in enumerate(x['wings']):
            if k != i:
                h.ghost([h.local(p) for p in wing(x['hub'], w)], 9.0)
        h.ghost([h.local(p) for p in campus_data.footprint(42650783)], 9.2)
        h.ghost([h.local(p) for p in GAP], 9.2)
        if i == 0:
            h.deck([h.local(p) for p in GAP], 9.1)
        poly = h.fp
        w = band(h, 2.0, 1.25)
        end = max(range(4), key=lambda k: math.dist(poly[k], h.local((x['hub']['x'], x['hub']['y']))))
        long_edge = max(range(4), key=lambda k: math.dist(poly[k], poly[(k + 1) % 4]))
        a, c = poly[long_edge], poly[(long_edge + 1) % 4]
        d = ((a[0] + c[0]) / 2 + (c[0] - a[0]) * 0.2, (a[1] + c[1]) / 2 + (c[1] - a[1]) * 0.2)
        h.tier(poly, 9.0 + 0.04 * i, wall=GREY, rows=[(1.0, w), (3.9, w), (6.7, w)], bay=4.2, top='coping', base=None, trim=PAL['modern'], doors=[glass_door(*d, canopy=1.0)] if i == 0 else [])
    return spec


def press_box(h):  # PROVISIONAL: no photo; plain
    w = h.win(w=1.6, h=1.0, cols=2, rows=1, key=None, sill=TRIM)
    xs, ys = [p[0] for p in h.fp], [p[1] for p in h.fp]
    r = (min(xs), max(xs), min(ys), max(ys))
    h.tier(h.fp, 3.4, rows=[(1.2, w)], bay=2.4, top='coping')


# map number -> (OSM way id, compass bearing of the front, spec)
HALLS = {
    '2': (42650801, 200, forest),
    '3': (42650800, 162, forest_annex),
    '7': (42650798, 176, trim),
    '15': (42650787, 316, coleman),
    '27': (42650796, 92, chapel),
    '33': (42650783, 5, conference),
    '39': (42650804, 135, bryant),
    '40': (42650805, 181, westgate),
    '44': (42650816, 0, knight),
    '50': (42650810, 180, lunder),
    '53': (42650819, 224, park_manor_south),
    '54': (42650817, 316, park_manor_central),
    '55': (42650809, 225, park_manor_north),
    '56': (42650822, 32, publishers),
    '57': (42650808, 122, millea),
    '58': (42650826, 213, post_office),
    '59': (42650825, 44, cruickshank),
    '60': (42650807, 46, nichols),
    '70': (217053234, 49, simple_woodland((-8.3, 8.1, 0, 11.1), (-10.6, -8.3, 7.3, 11.1), (8.1, 10.6, 7.7, 11.1), at_x=0)),
    '71': (217053282, 48, simple_woodland((-7, 7, 0, 12.4), at_x=0)),
    '72': (217053321, 49, simple_woodland((-13.4, -6.8, 0, 14.6), (-6.8, 6.8, 3.7, 14.6), (6.8, 12.8, 0.9, 14.6), (12.8, 17.1, 3.8, 8.9), (-17.1, -13.4, 2.5, 7.3), at_x=0)),
    '73': (217053386, 319, simple_woodland((-10.4, 10.4, 0, 9.8), at_x=0)),
    '74': (217053426, 51, simple_woodland((-10.7, 0.4, 1.2, 11.5), (0.4, 10.7, 0, 13.4), at_x=5.5)),
    '75': (217053459, 49, simple_woodland((-5.5, 5.5, 0, 10.7), at_x=0)),
    '76': (217053357, 49, simple_woodland((-6.3, 9.3, 0, 11.7), (-9.3, -6.3, 0, 4.2), at_x=1.5)),
    '77': (217053379, 46, simple_woodland((-6.8, 6.8, 1.65, 11.9), at_x=3.4)),
    '78': (217053316, 49, simple_woodland((-8.3, 8.3, 0, 11.3), at_x=0)),
    '79': (217053198, 49, woodland9),
    '80': (217053263, 50, simple_woodland((-0.7, 18.5, 0, 14.8), (-12.4, -0.7, 1.15, 14.8), (-18.6, -12.4, 6.1, 14.8), at_x=9)),
    '83a': ('extra-83-0', 240, woodside(0)),
    '83b': ('extra-83-1', 125, woodside(1)),
    '83c': ('extra-83-2', 265, woodside(2)),
    'press': (214652052, 180, press_box),
}
