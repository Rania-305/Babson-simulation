"""One short description per building for assemble.py.

Each function gets a House whose front faces -y (x to the right, metres). Numbers were read
off the photos in Building-refs/photos/<map number>/ and, where there is no photo, off the
drawn official map (Building-refs/official-map.png); those say PROVISIONAL and stay plain.
Heights are eaves heights; the ground is flat at 0, so sides that sit lower on the real
hill show the storeys of the front.
"""
import math
from types import SimpleNamespace

from mathutils import Matrix, Vector

import campus_data
import kit
from assemble import BRICK, CLAPBOARD, CREAM, GREY, TAN, House, at, rect, wing
from kit import GRANITE, IRON, PAL, TRIM, shade

GREEN = PAL['babsonGreen']
PLASTER = ('paint', TRIM, (1, 1))
SMOOTH = ('paint', PAL['house'], (1, 1))
SAGE = ('paint', tuple(0.62 * a + 0.38 * b for a, b in zip(PAL['cupola'], PAL['house'])), (1, 1))
BROWN = tuple(0.12 * a + 0.88 * b for a, b in zip(PAL['brick'], PAL['shutter']))
METAL = shade(PAL['aluminum'], 0.62)  # weathered zinc roofs


def rgb(v):
    """0xRRGGBB, as in PALETTE, for colors read off one photo."""
    return tuple(campus_data._srgb_to_linear((v >> s & 255) / 255) for s in (16, 8, 0))


WARM_SHINGLE = rgb(0x8c857b)  # 57/01
GREY_SLATE = rgb(0x767d7c)  # 58/01, 70/01, 76/01
GREEN_DOOR = rgb(0x1f3b30)  # 58/03
PALE = rgb(0xd2cfc6)  # coping, 60/01
MEMBRANE = rgb(0xdcddd9)  # white flat roofs, aerials 18 and 19
STUCCO = ('paint', rgb(0xe2d9c0), (1, 1))  # 76/01
TUDOR = rgb(0x2c2320)  # near-black brown trim, 70/01
HUNTER = ('paint', rgb(0x5e6d5d), (1, 1))  # green end wall, 70/01
DECK = rgb(0x474c52)  # aerial 11
SEA_GREEN = rgb(0x86b09f)  # aerial 19
CREAM_PAINT = rgb(0xe8dfc8)
ANNEX = ('paint', CREAM_PAINT, (1, 1))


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


def glazed_entry(x, y, w, h, leaf=1.1, canopy=0.0):
    """One glass door between two sidelights in a white frame (Malloy Hall, photo 45/01); canopy = depth of a flat concrete slab."""
    r, a = w / 2, leaf / 2

    def make(b, M):
        if canopy:
            b.box(M, -r - 0.3, r + 0.3, -canopy, 0, h, h + 0.24, TAN, 'Y')
        panes = ((-r + 0.1, -a - 0.1), (-a, a), (a + 0.1, r - 0.1))
        y = -0.14 if b.far else -0.09
        for x0, x1 in panes:
            b.quad(M, [(x0, y, 0.1), (x1, y, 0.1), (x1, y, h - 0.1), (x0, y, h - 0.1)], PAL['window'], 'pane')
        if b.far:
            b.quad(M, [(-r, -0.08, 0), (r, -0.08, 0), (r, -0.08, h), (-r, -0.08, h)], TRIM)
            return
        for x0, x1 in ((-r, -r + 0.1), (-a - 0.1, -a), (a, a + 0.1), (r - 0.1, r)):
            b.box(M, x0, x1, -0.16, 0, 0, h - 0.1, TRIM, 'YzZ')
        b.box(M, -r, r, -0.16, 0, h - 0.1, h, TRIM, 'Y')
        for x0, x1 in (panes[0], panes[2]):
            b.box(M, x0, x1, -0.16, 0, 0, 0.12, TRIM, 'YzxX')
        # door leaf: stiles, then bottom, middle and top rail
        for x0, x1 in ((-a, -a + 0.1), (a - 0.1, a)):
            b.box(M, x0, x1, -0.13, -0.05, 0.02, h - 0.1, TRIM, 'YzZ')
        for z0, z1 in ((0.02, 0.26), (0.98, 1.07), (h - 0.22, h - 0.1)):
            b.box(M, -a + 0.1, a - 0.1, -0.13, -0.05, z0, z1, TRIM, 'YxX')
        b.box(M, a - 0.13, a - 0.09, -0.21, -0.13, 0.9, 1.25, shade(PAL['aluminum'], 0.6), 'Y')
    return x, y, make, r + 0.1, h + (0.24 if canopy else 0)


def panel_door(x, y, w, h=2.15, leaves=1, leaf=GREEN, case=0.14, transom=0.0, step=False):
    """Solid door in a flat white surround (Knight's side doors). The parts stand clear of the granite foot of the wall."""
    H, r, W = h + transom, w / 2, w / 2 + case
    z = 0.14 if step else 0.02

    def make(b, M):
        if step:
            b.box(M, -W - 0.3, W + 0.3, -1.2, 0, 0, z, GRANITE, 'zY')
        y = -0.15 if b.far else -0.09
        b.quad(M, [(-r, y, z), (r, y, z), (r, y, h), (-r, y, h)], leaf)
        if transom:
            b.quad(M, [(-r, y, h + 0.05), (r, y, h + 0.05), (r, y, H), (-r, y, H)], PAL['window'], 'pane')
        if b.far:
            b.quad(M, [(-W, -0.09, 0), (W, -0.09, 0), (W, -0.09, H + 0.22), (-W, -0.09, H + 0.22)], TRIM)
            return
        for s in (-1, 1):
            b.box(M, *sorted((s * r, s * W)), -0.18, 0, 0, H, TRIM, 'YzZ')
        b.box(M, -W, W, -0.18, 0, H, H + 0.16, TRIM, 'YZ')
        b.box(M, -W - 0.07, W + 0.07, -0.26, 0, H + 0.16, H + 0.24, TRIM, 'Y')
        if transom:
            b.box(M, -r, r, -0.15, -0.09, h - 0.03, h + 0.06, TRIM, 'YxX')
            for i in range(1, 5):
                q = -r + w * i / 5
                b.box(M, q - 0.02, q + 0.02, -0.12, -0.09, h + 0.06, H, TRIM, 'YzZ')
        lw = w / leaves
        for i in range(leaves):
            x0 = -r + lw * i
            for z0, z1 in ((0.3, 0.95), (1.15, h - 0.18)):  # raised panels
                b.box(M, x0 + 0.16, x0 + lw - 0.16, -0.12, -0.09, z0, z1, shade(leaf, 1.25), 'Y')
            q = x0 + (lw - 0.09 if i == 0 else 0.09)
            b.box(M, q - 0.025, q + 0.025, -0.16, -0.09, 0.95, 1.13, PAL['aluminum'], 'Y')
            if i:
                b.box(M, x0 - 0.02, x0 + 0.02, -0.11, -0.09, z, h, shade(leaf, 0.6), 'YzZ')
    return x, y, make, W + 0.1, H + 0.24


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


def slim_column(b, M, h, r):
    """Porch column of a small house: a tenth of the triangles of kit.column."""
    if b.far:
        return column(b, M, h, r)
    b.box(M, -r * 1.4, r * 1.4, -r * 1.4, r * 1.4, 0, 0.12, TRIM, 'z')
    b.revolve(M, [(r * 1.2, 0.12), (r * 1.2, 0.2), (r, 0.24), (r * 0.84, h - 0.2), (r * 1.15, h - 0.12)], TRIM, 12)
    b.box(M, -r * 1.3, r * 1.3, -r * 1.3, r * 1.3, h - 0.12, h, TRIM, 'Z')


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
    # stoop in front of the College Drive door (centred on it, x = -6.6, and over the footing of the mapped bump)
    h.b.box(at(), -9.5, -3.7, 4.2, 6.2, 0, 0.16, GRANITE, 'zY')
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


CRUICKSHANK_BLOCK = [(-13.0, -2.6), (-9.7, -2.7), (-7.5, -4.4), (-5.2, -1.9), (-6.6, 0.6), (-13.0, 0.6)]


def cruickshank_entrance(h):
    """Flat-topped brick block outside the map footprint at the south corner (59/01, plan from aerial/18). Its front is bent
    inwards: a pillar with a medallion, a recessed glass door and banners on the left part, the name on the right part."""
    b, top, head, depth = h.b, 7.4, 2.85, 1.0  # head = top of the doorway
    A, B, C = CRUICKSHANK_BLOCK[:3]
    M, L, s0, s1 = kit.frame(A, B), math.dist(A, B), 0.7, 2.5  # doorway from s0 to s1 along A-B
    P = lambda s, y: tuple((M @ Vector((s, y, 0)))[:2])
    low = [A, P(s0, 0), P(s0, depth), P(s1, depth), P(s1, 0), *CRUICKSHANK_BLOCK[1:]]
    h.tier(low, head, top=None, base=None)
    h.tier(CRUICKSHANK_BLOCK, top, z0=head, top='coping', trim=METAL, base=None, deck=PAL['shingle'])
    h.solids.append((low, top))
    b.quad(M, [(s0, 0, head), (s0, depth, head), (s1, depth, head), (s1, 0, head)], PALE)  # ceiling of the recess
    b.box(M, s0 - 0.05, L - 0.1, -0.45, 0, head, head + 0.13, PALE, 'Y')
    # double door with a transom, all dark
    D, w = M @ at(s0, depth), s1 - s0
    b.quad(D, [(0, -0.03, 0), (w, -0.03, 0), (w, -0.03, head), (0, -0.03, head)], IRON)
    for x0, x1 in ((0.09, w / 2 - 0.05), (w / 2 + 0.05, w - 0.09)):
        for z0, z1 in ((0.2, 2.15), (2.27, head - 0.1)):
            b.quad(D, [(x0, -0.07, z0), (x1, -0.07, z0), (x1, -0.07, z1), (x0, -0.07, z1)], shade(PAL['window'], 0.55), 'pane')
    # banners: main color, foot color
    blue, sky = rgb(0x1f5fa8), rgb(0x62b7c9)
    for s, z, main, foot in ((0.7, 4.2, sky, PAL['gold']), (1.7, 4.3, PAL['babsonGreen'], PAL['babsonGreen']), (2.7, 4.05, blue, PAL['babsonGreenLt'])):
        b.box(M, s - 0.36, s + 0.36, -0.1, -0.06, z, z + 2.35, main, 'Y')
        b.quad(M, [(s - 0.36, -0.11, z), (s + 0.36, -0.11, z), (s + 0.36, -0.11, z + 0.6), (s - 0.36, -0.11, z + 0.6)], foot)
        if h.far:
            continue
        if main == sky:
            b.quad(M, [(s - 0.36, -0.11, z + 1.85), (s + 0.36, -0.11, z + 1.85), (s + 0.36, -0.11, z + 2.35), (s - 0.36, -0.11, z + 2.35)], foot)
        for e in (z + 0.02, z + 2.3):  # rods
            b.box(M, s - 0.4, s + 0.4, -0.13, 0, e, e + 0.04, IRON, 'Y')
        lettering(h, M @ at(s, -0.07, z + 2.0), 'BABSON', 0.1, TRIM)
        for k, wide in enumerate((0.4, 0.52, 0.34)):  # lines of text too small to read
            b.quad(M, [(s - wide / 2, -0.115, z + 1.45 - k * 0.17), (s + wide / 2, -0.115, z + 1.45 - k * 0.17), (s + wide / 2, -0.115, z + 1.53 - k * 0.17), (s - wide / 2, -0.115, z + 1.53 - k * 0.17)], TRIM)
    h.lights.append((P((s0 + s1) / 2, -0.7) + (2.9,), 0.6, 3.2))
    if h.far:
        return
    for x in (-0.09, 0.09):  # pulls
        b.box(D, w / 2 + x - 0.015, w / 2 + x + 0.015, -0.14, -0.1, 0.85, 1.35, PAL['aluminum'])
    # medallion on the pillar
    for r, y, color in ((0.27, -0.05, rgb(0x34383a)), (0.23, -0.07, rgb(0x6a6e6e)), (0.13, -0.09, rgb(0x4a4e50))):
        b.quad(M, [(0.35 + r * math.cos(i * math.pi / 10), y, 1.75 + r * math.sin(i * math.pi / 10)) for i in range(20)], color)
    # gooseneck lamp over the door
    G = M @ at(1.75, 0, 3.3)
    b.box(G, -0.09, 0.09, -0.05, 0, -0.1, 0.1, IRON, 'Y')
    b.box(G, -0.025, 0.025, -0.42, 0, 0.02, 0.07, IRON)
    b.revolve(G @ at(0, -0.42), [(0.24, -0.2), (0.2, -0.13), (0.08, -0.04), (0.06, 0.09)], IRON, 14)
    b.revolve(G @ at(0, -0.42), [(0.09, -0.24), (0.09, -0.16)], rgb(0xffe2b0), 8)
    N = kit.frame(B, C) @ at(math.dist(B, C) / 2 + 0.05)
    lettering(h, N @ at(0, 0, 2.5), 'WILLIAM CRUICKSHANK', 0.165, TRIM)
    lettering(h, N @ at(0, 0, 2.22), 'ALUMNI HALL', 0.165, TRIM)


def cruickshank(h):
    """Gambrel ranges on three sides of a flat roof (59/01, roofs from aerial/18). The windows out of view in 59/01 are PROVISIONAL."""
    Z, knee, ridge = 3.3, 2.5, 3.6
    w, small = h.win(w=1.2, h=1.5, cols=3, rows=4, key=None), h.win(w=0.95, h=1.25, cols=3, rows=4, key=None)
    n = h.nodes(0, 1, 8, 9, 10, 11, 12, 13)
    h.tier([n[0], n[1], (n[1][0], n[2][1]), *n[3:]], Z, rows=[(1.0, w)], bay=3.0, margin=0.8, base=None,
           edges={0: dict(xs=[1.35, 12.5, 15.3, 18.1, 20.4, 23.1, 25.8])})
    h.tier([(11.0, 6.48), *h.nodes(2, 3, 4, 5, 6, 7, 8), (11.0, 15.6)], 3.0, rows=[(1.0, small)], bay=2.6, margin=0.5, top='coping', base=None, deck=MEMBRANE)
    south = h.roof((-15.35, -7.0, 0.05, 16.35), Z + 0.02, gambrel(1.6, knee, ridge), axis='y', color=GREY_SLATE)
    north = h.roof((3.6, 11.8, 0.05, 15.6), Z + 0.02, gambrel(1.6, knee, ridge), axis='y', color=GREY_SLATE)
    h.gable_window(south, -1, Z + 0.55, small, (-2.8,))
    h.gable_window(south, 1, Z + 0.55, small, (-1.8, 1.8))
    h.gable_window(north, -1, Z + 0.55, small, (-1.9, 0, 1.9))
    h.gable_window(north, 1, Z + 0.55, small, (-1.9, 1.9))
    # north-west range: its back drops to the flat roof just behind the ridge
    west = h.roof((-10.96, 8.97, 12.0, 17.2), Z + 0.02, lambda W: [(-W, knee), (-W + 0.9, ridge), (W - 1.6, knee), (W, 0)], color=GREY_SLATE)
    h.dormers(west, 1, [-8.2 + 3.28 * i for i in range(6)], 'shed', inset=0.4, w=1.4, h=1.5, wall=CLAPBOARD, cap=GREY_SLATE)
    t = Z + knee
    h.b.slope([(-7.6, -0.48, Z + 0.09), (3.3, -0.48, Z + 0.09), (3.3, 1.15, t), (-7.6, 1.15, t)], GREY_SLATE)
    h.b.quad(None, [(-7.6, -0.48, Z - 0.03), (3.3, -0.48, Z - 0.03), (3.3, -0.48, Z + 0.09), (-7.6, -0.48, Z + 0.09)], shade(GREY_SLATE, 0.7))
    h.deck(rect(-9.0, 5.6, 1.15, 12.4), t - 0.02, DECK)
    for i in range(8):  # skylights
        h.b.box(at(-6.0 + 1.25 * i, 7.6), -0.38, 0.38, -0.38, 0.38, t - 0.05, t + 0.22, PALE, 'z')
    h.chimney(-9.6, 13.4, Z + 2, Z + 4.2, 1.1, 1.1, color=PALE)
    cruickshank_entrance(h)


def group_windows(h, p, q, z, items):
    """Windows of different widths on one wall: items = [(metres from p, window key)]."""
    M = kit.frame(p, q)
    for x, key in items:
        h.b.place(key, M @ at(x, 0, z))


def nichols(h):
    """One storey of brown-red brick under a white flat roof (photo 60/01, aerial 18). The two walls of the
    entrance court are read off the photo; the others repeat its window groups and are PROVISIONAL."""
    b, Z = h.b, 3.9
    brick = ('brick', shade(BRICK[1], 0.78), (1, 1))
    kw = dict(h=1.55, cols=3, rows=4, key=None, sill=TRIM)
    three, four = h.win(w=3.2, leaves=(1, 1, 1), **kw), h.win(w=4.3, leaves=(1, 1, 1, 1), **kw)
    body = [(-24.7, 8.95), (0.4, 8.95), (0.4, 0.05), (24.7, 0.05), (24.7, 29.0), (-24.7, 29.0)]
    h.tier(body, Z, wall=brick, top='coping', trim=PALE, deck=MEMBRANE)
    walls = list(zip(body, body[1:] + body[:1]))
    for (p, q), items in zip(walls, ([(3.6, four), (10.1, four), (18.9, three)], [(5.0, three)], [(4.0, four), (12.15, three), (20.3, four)],
                                     [(3.6 + 5.45 * i, three if i % 2 else four) for i in range(5)], [(4.2 + 6.83 * i, three if i % 2 else four) for i in range(7)],
                                     [(3.4 + 6.6 * i, three if i % 2 else four) for i in range(3)])):
        group_windows(h, p, q, 1.2, items)
    # brick entrance block with a deep dark recess; it stands in the court, outside the footprint
    c, y0 = -10.2, 6.4
    porch = [(c - 1.7, y0), (c - 1.15, y0), (c - 1.15, y0 + 1.3), (c + 1.15, y0 + 1.3), (c + 1.15, y0), (c + 1.7, y0), (c + 1.7, 9.2), (c - 1.7, 9.2)]
    h.tier(porch, 2.95, wall=brick, top=None, base=None, doors=[glass_door(c, y0 + 1.3, 1.5, 2.2)])
    h.tier((c - 1.7, c + 1.7, y0, 9.2), 4.1, z0=2.95, wall=brick, top='coping', trim=IRON, deck=PAL['shingle'], light=0)
    b.quad(None, [(c - 1.15, y0, 2.95), (c - 1.15, y0 + 1.3, 2.95), (c + 1.15, y0 + 1.3, 2.95), (c + 1.15, y0, 2.95)], IRON)
    b.quad(kit.frame((c, y0 + 1.3), (c + 1, y0 + 1.3)), [(-1.15, -0.03, 2.4), (1.15, -0.03, 2.4), (1.15, -0.03, 2.95), (-1.15, -0.03, 2.95)], IRON)
    b.quad(kit.frame((c, y0 + 1.3), (c + 1, y0 + 1.3)), [(-1.15, -0.02, 0), (1.15, -0.02, 0), (1.15, -0.02, 2.4), (-1.15, -0.02, 2.4)], IRON)
    h.solids.append((rect(c - 1.7, c + 1.7, y0, 9.2), 4.1))
    h.chimney(6.2, 9.6, Z - 0.3, 10.2, 1.35, 1.35)
    for x, y in ((-9.4, 20.5), (9.0, 21.2), (11.0, 21.2), (17.0, 21.0)):
        unit(h, x, y, Z - 0.4, 1.8, 1.3, 1.0)


def westgate(h):  # PROVISIONAL: map drawing only (small brick house, gabled)
    Z = 5.6
    w = h.win(w=1.1, h=1.6, cols=3, rows=4)
    h.tier((-10.4, 10.4, 0, 7), Z, rows=[(0.9, w), (3.7, w)], bay=3.2, doors=[door(-5, 0, head='flat')])
    r = h.roof((-10.4, 10.4, 0, 7), Z + 0.02, gable(0.72))
    h.tier((-7, 6.8, 6.9, 9.5), 3.2, rows=[(0.9, w)], bay=3.2)
    h.roof((-7, 6.8, 4.4, 9.5), 3.22, lambda W: [(-W, W * 0.9), (W, 0)], wall=None, over=0.45)
    h.chimney(-8.6, 3.5, Z + 1.5, Z + 4.3, 1.4, 0.9)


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
    # east wing: five windows, then a door on a stoop under a blind brick arch (45/03, right edge)
    ey = 13.05
    h.tier((-12.9, -7.5, 6.5, 34.8), 6.6, rows=[(2.4, arched)], bay=5.2, top='coping', edges={3: {'xs': [2.1 + 4 * i for i in range(5)]}},
           doors=[panel_door(-12.9, ey, 1.15, case=0.22, transom=0.45, step=True)])
    if not h.far:
        kit.ring_sector(b, kit.frame((-12.9, ey), (-12.9, 0)) @ at(z=2.9), 0.8, 1.04, 0, math.pi, -0.05, 0, PAL['brickDark'], 12)
    # west wing: the service drive ends at a double door right under the last window
    h.tier((8.5, 13.8, 6.5, 34.8), 6.6, rows=[(2.4, arched)], bay=5.2, top='coping', doors=[panel_door(13.8, 31.97, 1.9, leaves=2)])
    # Malloy Hall behind: brick piers under concrete arches
    M1 = 8.4
    mal = h.nodes(5, 6, 8, 9, 10, 11, 12, 13, 14) + [(h.fp[14][0], h.fp[18][1])] + h.nodes(18)  # without the stair tower
    slot = h.win(w=0.8, h=1.7, cols=1, rows=2, key=None, sill=TAN, trim=IRON, case=0.06)
    low = h.win(w=1.6, h=1.4, cols=3, rows=2, key=None, sill=TAN)
    t = h.tier(mal, M1, rows=[(0.9, low), (4.6, slot)], bay=3.8, top='coping', edges={1: {'bay': 4.5}}, trim=TAN,
               doors=[glazed_entry(16.37, 46.13, 2.5, 2.6, canopy=1.2)])
    for i, (p, q) in enumerate(t.edges):
        L, M = math.dist(p, q), kit.frame(p, q)
        n = 6 if i == 1 else round(L / 3.8)  # west: six bays put the third one, with the door, on the axis of the walk
        if L < 12 or i == 10:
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
    x0, x1, yt = -16.4, -13.6, (34.8, 39.9)
    c, r = (yt[1] - yt[0]) / 2, 1.7  # middle and half width of the bay of glass and concrete
    h.tier((x0, x1, *yt), 9.6, top='coping', trim=TAN, doors=[glazed_entry(x0, sum(yt) / 2, 2 * r, 2.75, 1.2)],
           edges={3: {'xs': [c], 'rows': [(3.75, h.win(w=3.2, h=3.0, cols=3, rows=1, key=None, sill=TAN, case=0.1))]}, 0: None, 1: None, 2: None})
    M = kit.frame((x0, yt[1]), (x0, yt[0]))
    for z0, z1, tone in ((2.75, 3.62, 0.72), (6.85, 8.3, 1)):  # concrete over the door and over the window, fluted along the lower edge; darker behind the letters
        b.box(M, c - r, c + r, -0.1, 0, z0, z1, shade(TAN, tone), 'Y')
        for k in () if h.far else range(3):
            z = z0 + 0.06 + 0.08 * k
            b.quad(M, [(c - r, -0.12, z), (c + r, -0.12, z), (c + r, -0.12, z + 0.035), (c - r, -0.12, z + 0.035)], shade(TAN, tone * 0.6))
    lettering(h, M @ at(c, -0.1, 3.14), 'MALLOY HALL', 0.3, TRIM)
    for a in (-0.12, c + r):  # pilaster caps that wrap the corners and rise above the parapet
        b.box(M, a, a + c - r + 0.12, -0.2, 0.75, 6.85, 10.0, TAN)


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


def steel_door(x, y, w=1.05, h=2.35, rise=0.24):
    """Plain grey steel door under a shallow brick arch (Forest Hall, 2/01)."""
    leaf = rgb(0x514d4d)

    def make(b, M):
        n = 4 if b.far else 8
        head = lambda e: [((w / 2 + e) * (1 - 2 * i / n), h + rise * (1 - (1 - 2 * i / n) ** 2)) for i in range(n + 1)]
        b.quad(M, [(-w / 2, -0.08, 0.1), (w / 2, -0.08, 0.1)] + [(q, -0.08, z) for q, z in head(0)], leaf)  # in front of the granite foot
        if b.far:
            return
        b.box(M, -w / 2 - 0.25, w / 2 + 0.25, -0.55, 0, 0, 0.12, GRANITE, 'zY')
        for s in (-1, 1):
            b.box(M, *sorted((s * w / 2, s * (w / 2 + 0.06))), -0.12, 0, 0.1, h, shade(leaf, 0.8), 'Y')
        ring = head(0.06)
        for (q0, z0), (q1, z1) in zip(ring, ring[1:]):  # brick arch over it
            b.quad(M, [(q1, -0.09, z1), (q0, -0.09, z0), (q0, -0.09, z0 + 0.3), (q1, -0.09, z1 + 0.3)], shade(PAL['brickDark'], 0.5))
        b.box(M, w / 2 - 0.2, w / 2 - 0.08, -0.15, -0.08, 1.0, 1.22, METAL, 'YzZ')
    return x, y, make, w / 2 + 0.15, h + rise + 0.3


def lobby_door(x, y, w=2.1, h=2.2, H=2.85, frame=GREEN_DOOR):
    """Glazed double door with a transom, filling the back of a recess (Forest Hall, 2/02)."""
    def make(b, M):
        b.quad(M, [(-w / 2, -0.07, 0), (w / 2, -0.07, 0), (w / 2, -0.07, H), (-w / 2, -0.07, H)], frame)
        pane = lambda x0, x1, z0, z1: b.quad(M, [(x0, -0.1, z0), (x1, -0.1, z0), (x1, -0.1, z1), (x0, -0.1, z1)], PAL['window'], 'pane')
        pane(-w / 2 + 0.1, w / 2 - 0.1, h + 0.12, H - 0.1)
        for s in (-1, 1):
            pane(*sorted((s * 0.13, s * (w / 2 - 0.2))), 0.32, h - 0.12)
            if not b.far:
                b.box(M, *sorted((s * (w / 2 - 0.08), s * w / 2)), -0.15, 0, 0, H, frame, 'Yz')
                b.box(M, *sorted((s * 0.13, s * (w / 2 - 0.2))), -0.17, -0.1, 1.0, 1.06, METAL, '')  # push bar
        if not b.far:
            b.box(M, -w / 2, w / 2, -0.15, 0, h, h + 0.1, frame, 'YxX')
            b.box(M, -0.012, 0.012, -0.085, 0, 0.05, h, IRON, 'YzZ')  # gap between the leaves
    return x, y, make, w / 2, H


def forest(h):
    """Forest Hall (brick, from photos 2/01-02, roofs from aerial 19) with Public Safety (6) and Sullivan (5), which share
    its map outline. Those two are PROVISIONAL: white gabled buildings on the map drawing.
    The main entrance is a recess in the corner of the court; the west door is INFERRED from the walk that ends there."""
    b = h.b
    sash = h.win(w=1.05, h=1.75, cols=3, rows=4, key=None, sill=TRIM)
    tall = h.win(w=1.05, h=2.0, cols=3, rows=4, key=None, sill=TRIM)
    Z, FLOOR = 6.6, 3.1
    # -- the long north range; the ground floor is a tier of its own because of the recess --
    west, corner = h.nodes(18, 19)
    C = kit.frame(west, corner)  # court wall: x runs from the chimney to the inner corner
    N0, N1, DEEP = 7.4, 9.6, 1.5
    niche = [tuple((C @ Vector((*p, 0)))[:2]) for p in ((N0, 0), (N0, DEEP), (N1, DEEP), (N1, 0))]
    on = lambda s, y=0: tuple((C @ Vector((s, y, 0)))[:2])
    ring = h.nodes(5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 18)
    k = len(ring) - 1  # edge of the court wall
    front = lobby_door(*on((N0 + N1) / 2, DEEP))
    h.tier(ring + niche + [corner], FLOOR, rows=[(0.9, sash)], bay=3.5, top=None, edges={k + i: None for i in range(5)},
           doors=[front, steel_door(*on(2.9)), steel_door(-34.14, 86.2), door(12, 75, head='flat', leaf=GREEN)])
    h.tier(ring + [corner], Z, z0=FLOOR, rows=[(3.9, tall)], bay=3.5, edges={k: None})
    h.deck(ring + [corner], Z - 0.02)  # the shallow bays that stand out beyond the roofs
    b.quad(C, [(N0, 0, FLOOR), (N0, DEEP, FLOOR), (N1, DEEP, FLOOR), (N1, 0, FLOOR)], shade(TRIM, 0.7))
    b.quad(C, [(N0, 0, 0.05), (N1, 0, 0.05), (N1, DEEP, 0.05), (N0, DEEP, 0.05)], shade(PAL['brickDark'], 0.8))
    h.lights.append(((*on((N0 + N1) / 2, 0.6), 2.7), 0.8, 2.2))
    if not h.far:
        b.box(C, (N0 + N1) / 2 - 0.2, (N0 + N1) / 2 + 0.2, 0.55, 0.85, FLOOR - 0.09, FLOOR, PAL['lampGlow'], 'Z')
        b.box(C, N0 - 0.32, N0 - 0.2, -0.05, 0, 1.15, 1.35, IRON, 'Y')  # card reader
        for i in range(9):  # louvred vent beside the steel door
            b.box(C, 5.05, 5.95, -0.09, 0, 0.95 + i * 0.2, 1.08 + i * 0.2, shade(IRON, 1.6), 'YzZ')
    b.quad(C, [(5.0, -0.03, 0.9), (6.0, -0.03, 0.9), (6.0, -0.03, 2.8), (5.0, -0.03, 2.8)], IRON)
    group_windows(h, west, corner, 3.9, [(s, tall) for s in (2.9, 5.5, 7.55, 9.25)])
    # stops the player at the walls, but lets him into the recess
    h.walls = h.fp[:19] + niche + h.fp[19:]

    # -- roofs: each part of the range has its own, stepped where the walls step --
    def part(p, q, *ids):
        p, q = h.nodes(p, q)
        F = Matrix.Rotation(math.atan2(q[1] - p[1], q[0] - p[0]), 4, 'Z')
        v = [F.inverted() @ Vector((*i, 0)) for i in h.nodes(*ids)]
        return F, (min(i.x for i in v), max(i.x for i in v), min(i.y for i in v), max(i.y for i in v))
    mansard = lambda ridge: gambrel(1.7, 2.6, ridge)
    for ids, ridge, us in (((18, 6, 6, 11, 12, 18), 5.2, None), ((16, 17, 16, 17, 13, 14), 4.2, None), ((7, 8, 7, 8, 9, 10), 4.4, None)):
        F, r = part(ids[0], ids[1], *ids[2:])
        a = h.roof(r, Z + 0.02, mansard(ridge), F=F)
        n = max(1, round(2 * a.hl / 3.1))
        us = [-a.hl + 2 * a.hl * (i + 0.5) / n for i in range(n)]
        # no dormers where the south wing's roof runs into this one
        clear = lambda u: not -8.5 < (a.R @ Vector((u, -a.hw, 0))).x < 7.5
        h.dormers(a, -1, [u for u in us if clear(u)], 'flat', inset=0.45, w=1.4, h=1.75)
        h.dormers(a, 1, us, 'flat', inset=0.45, w=1.4, h=1.75)
    h.chimney(*on(0.75, 1.3), Z - 0.1, Z + 6.2, 1.5, 2.4, F=None)
    h.chimney(17.2, 79.4, Z + 1, Z + 6.0, 1.2, 1.8)

    # -- south wing, two storeys down to node 3; a low link leads on to Public Safety and Sullivan --
    a20 = h.nodes(20)[0]
    end = tuple(p + (q - p) * 0.335 for p, q in zip(a20, corner))
    spine = [end, *h.nodes(3, 4, 5), corner]
    h.tier(spine, Z, rows=[(0.9, sash), (3.9, tall)], bay=3.5, edges={4: None})
    h.tier([a20, *h.nodes(1, 2, 3), end], 3.2, rows=[(0.9, sash)], bay=3.5, top='coping')
    W, L = kit.frame(corner, end), math.dist(corner, end)
    BAY = 7.4  # the dormered part beside the court; beyond it the ground floor is fieldstone under a brownstone band
    small = h.win(w=0.9, h=1.65, cols=3, rows=4, key=None, sill=TRIM)
    big = h.win(w=1.75, h=2.3, cols=4, rows=6, key=None, sill=TRIM)
    pane = h.win(w=1.85, h=1.8, cols=1, rows=1, key=None, sill=TRIM)
    side = h.win(w=0.62, h=1.8, cols=2, rows=4, key=None, sill=TRIM)
    group_windows(h, corner, end, 0.95, [(0.95, small), (5.9, small)])
    group_windows(h, corner, end, 0.8, [(1.99, side), (3.35, pane), (4.71, side)])
    group_windows(h, corner, end, 3.9, [(0.95, tall), (5.9, tall)])
    group_windows(h, corner, end, 3.75, [(3.35, big)])
    b.wall(W @ at(y=-0.04), BAY, L, 0, FLOOR, PAL['stone'], 'brick', 14 if h.far else 2.2, (0.3, 0.25))
    b.box(W, BAY, L, -0.08, 0, FLOOR, FLOOR + 0.24, rgb(0x8a6a58), 'YzZxX')
    more = [BAY + 1.9 + 3.3 * i for i in range(int((L - BAY - 1.2) / 3.3) + 1) if BAY + 1.9 + 3.3 * i < L - 0.9]
    group_windows(h, corner, end, 0.95, [(s, small) for s in more])
    group_windows(h, corner, end, 3.9, [(s, tall) for s in more])
    F = Matrix.Rotation(math.atan2(corner[1] - end[1], corner[0] - end[0]) - math.pi / 2, 4, 'Z')  # y runs north
    v = [F.inverted() @ Vector((*p, 0)) for p in spine]
    x0, x1, y0, y1 = min(p.x for p in v), max(p.x for p in v), min(p.y for p in v), (F.inverted() @ Vector((*corner, 0))).y
    h.roof((x0, x1, y0, y1 - BAY), Z + 0.02, gable(0.62), axis='y', F=F)
    s = h.roof((x0, x1, y1 - BAY, y1 + 5.5), Z + 0.02, mansard(4.9), axis='y', F=F, ends=(True, False))
    for sd in (-1, 1):
        h.dormers(s, sd, [-s.hl + BAY - q for q in (1.3, 3.7, 6.1)], 'flat', inset=0.45, w=1.4, h=1.75)
    # Public Safety and Sullivan
    white = h.win(w=1.05, h=1.6, cols=2, rows=4, key=None, sill=TRIM)
    for ids, z, pitch, dr in (((21, 22, 23, 28, 30, 31, 32, 33), 4.9, 0.5, (-25, 29)), ((37, 38, 40, 41, 42, 43, 44, 45, 47, 48), 5.2, 0.42, (10, 14))):
        h.tier(h.nodes(*ids), z, wall=CLAPBOARD, rows=[(0.9, white), (3.1, white)], bay=3.4, doors=[door(*dr, head='flat')])
        F, r = h.sub(*ids)
        h.roof(r, z + 0.02, gable(pitch), wall=CLAPBOARD, F=F, color=PAL['shingle'])
    link = h.nodes(33, 34, 35, 36, 37, 48, 0, 1, 20, 21)
    h.tier(link, 3.2, wall=CLAPBOARD, top='coping')


def metal_roof(h, F, r, z, run, pitch, color, over=0.45, deck=None):
    """Standing-seam roof sloping up on all four sides to a flat deck (or to a ridge, if `run` reaches the middle)."""
    x0, x1, y0, y1 = r[0] - over, r[1] + over, r[2] - over, r[3] + over
    i = min(run + over, (x1 - x0) / 2, (y1 - y0) / 2)
    t = z + i * pitch
    g = lambda x, y, zz: tuple(F @ kit.Vector((x, y, zz)))
    e, c = rect(x0, x1, y0, y1), rect(x0 + i, x1 - i, y0 + i, y1 - i)
    for k in range(4):
        n = (k + 1) % 4
        q = [g(*e[k], z), g(*e[n], z), g(*c[n], t), g(*c[k], t)]
        h.b.slope(q if math.dist(c[k], c[n]) > 0.01 else q[:3], color, seam=True)
        h.b.quad(None, [g(*e[k], z - 0.22), g(*e[n], z - 0.22), g(*e[n], z), g(*e[k], z)], TRIM)
    h.b.quad(F, [(x, y, z - 0.2) for x, y in e[::-1]], TRIM)  # soffit
    if x1 - x0 - 2 * i > 0.1 and y1 - y0 - 2 * i > 0.1:
        h.b.quad(F, [(x, y, t - 0.02) for x, y in c], (*(deck or PAL['roofFlat']), 0.94))
    h.top = max(h.top, t)


def forest_annex(h):
    """Low cream building under a sea-green metal roof with a taller east end (seen in a street panorama, notes/halls.md;
    roof plan from aerial 19). Height of the east end, windows of the flat-roofed link and the door are PROVISIONAL."""
    b = h.b
    p, q, s = h.nodes(18, 19, 20)
    F = kit.frame(p, q)  # along the front wall, which is not quite square to the rest
    r = (0, math.dist(p, q), 0, (F.inverted() @ kit.Vector((*s, 0))).y)
    P = lambda *q: [tuple((F @ kit.Vector((*p, 0)))[:2]) for p in rect(*q)]
    x0, x1, y0, y1 = r[0] + 0.1, r[1] - 0.1, r[2] + 0.05, r[3] - 0.05
    xe = x1 - 5.0  # west side of the taller end
    pair = h.win(w=1.25, h=1.15, cols=1, rows=2, leaves=(1, 1), key=None, sill=TRIM)
    door_at = tuple((F @ kit.Vector((x0 + 9.0, y0, 0)))[:2])
    h.tier(P(x0, xe, y0, y1), 3.3, wall=ANNEX, rows=[(1.25, pair)], bay=2.9, margin=0.8, top=None, doors=[door(*door_at, head='flat')])
    h.tier(P(xe, x1, y0, y1), 4.9, wall=ANNEX, rows=[(1.25, pair), (3.3, pair)], bay=2.4, margin=0.6, top=None)
    metal_roof(h, F, (x0, xe + 0.4, y0, y1), 3.35, 2.4, 0.62, SEA_GREEN, deck=MEMBRANE)
    metal_roof(h, F, (xe, x1, y0, y1), 4.95, 9, 0.55, SEA_GREEN)
    # louvred vent with a metal cap on the ridge of the taller end
    C = F @ at((xe + x1) / 2, (y0 + y1) / 2)
    b.box(C, -0.6, 0.6, -0.6, 0.6, 6.0, 7.35, CREAM_PAINT, 'zZ')
    for k in range(4):
        S = C @ Matrix.Rotation(k * math.pi / 2, 4, 'Z')
        b.quad(S, [(-0.4, -0.63, 6.7), (0.4, -0.63, 6.7), (0.4, -0.63, 7.2), (-0.4, -0.63, 7.2)], shade(SEA_GREEN, 0.45))
        b.slope([tuple(S @ kit.Vector(p)) for p in ((-0.8, -0.8, 7.35), (0.8, -0.8, 7.35), (0, 0, 8.0))], SEA_GREEN)
        b.quad(S, [(-0.8, -0.8, 7.25), (0.8, -0.8, 7.25), (0.8, -0.8, 7.35), (-0.8, -0.8, 7.35)], TRIM)
    h.top = 8.0
    link = h.nodes(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17)
    h.tier(link, 3.2, wall=ANNEX, rows=[(1.2, pair)], bay=3.4, top='coping', deck=MEMBRANE)


# ---- brick cottages under a gambrel ----------------------------------------

def hooded_door(h, x, y, side=0, leaf=TRIM, post=TRIM, face=TRIM, roof=None, w=1.0, hw=1.05, depth=1.35, z=0.3, step=GRANITE, seam=False):
    """Door on a stoop under a small gabled roof on two posts. side = quarter turns from the front wall (1 = right, 3 = left).
    The stoop stands outside the footprint, so it becomes an obstacle of its own."""
    _, _, inner, _, _ = door(0, 0, w, 2.1, head='flat', leaf=leaf, transom=0.05, case=0.12, step=False)
    H, rise, W = z + 2.45, hw * 0.62, hw + 0.2

    def make(b, M):
        inner(b, M @ at(z=z - 0.12))
        b.box(M, -hw, hw, -depth, 0, 0, z, step, 'zY')
        b.box(M, -hw * 0.8, hw * 0.8, -depth - 0.35, -depth, 0, z / 2, step, 'zY')
        for s in (-1, 1):
            b.box(M @ at(s * (hw - 0.1), -depth + 0.1), -0.08, 0.08, -0.08, 0.08, z, H, post, 'zZ')
            b.box(M, *sorted((s * (hw - 0.18), s * (hw - 0.02))), -depth + 0.02, 0, H, H + 0.2, post, 'YZ')
            q = [(s * W, -depth - 0.2, H + 0.12), (s * W, 0, H + 0.12), (0, 0, H + 0.12 + rise), (0, -depth - 0.2, H + 0.12 + rise)]
            b.slope([tuple(M @ kit.Vector(p)) for p in q[::s]], roof, seam=seam)
            q = [(s * W, -depth - 0.2, H - 0.02), (0, -depth - 0.2, H - 0.02 + rise), (0, -depth - 0.2, H + 0.14 + rise), (s * W, -depth - 0.2, H + 0.14)]
            b.quad(M, q[::-s], post)  # rake board
        b.quad(M, [(-hw, -depth + 0.02, H), (hw, -depth + 0.02, H), (hw, -depth + 0.02, H + 0.2), (0, -depth + 0.02, H + 0.12 + rise), (-hw, -depth + 0.02, H + 0.2)], face)
        b.quad(M, [(-hw, 0, H + 0.02), (hw, 0, H + 0.02), (hw, -depth, H + 0.02), (-hw, -depth, H + 0.02)], face)
    R = at(x, y) @ Matrix.Rotation(side * math.pi / 2, 4, 'Z')
    h.solids.append(([tuple((R @ kit.Vector((*p, 0)))[:2]) for p in rect(-hw, hw, -depth, 0)], H + rise))
    return x, y, make, hw + 0.15, H + rise


def eaves(h, x0, x1, y0, y1, z, back=(0,)):
    """White cornice along the front and the back wall that returns a little way round the corners.
    back = x positions where the back cornice stops and starts again (start, end pairs for a wing)."""
    prof = [(0, z - 0.5), (0.08, z - 0.48), (0.34, z - 0.12), (0.36, z + 0.03), (0, z + 0.05)] if h.far else \
        [(0, z - 0.62), (0.05, z - 0.62), (0.05, z - 0.34), (0.1, z - 0.3), (0.3, z - 0.14), (0.36, z - 0.12), (0.36, z + 0.03), (0, z + 0.05)]
    h.b.sweep([(x0, y0 + 0.55), (x0, y0), (x1, y0), (x1, y0 + 0.55)], prof, TRIM, False)
    if len(back) == 2:
        h.b.sweep([(x1, y1 - 0.55), (x1, y1), (back[1], y1)], prof, TRIM, False)
        h.b.sweep([(back[0], y1), (x0, y1), (x0, y1 - 0.55)], prof, TRIM, False)
    else:
        h.b.sweep([(x1, y1 - 0.55), (x1, y1), (x0, y1), (x0, y1 - 0.55)], prof, TRIM, False)


def white_porch(h, x0, x1, y0, y1, top, cols, r, wall=()):
    """Flat-roofed porch: brick floor and steps, round columns, white back wall. wall = [(x, z, part or door)] on that wall."""
    b, f = h.b, 0.34
    tread = shade(PAL['brickDark'], 0.8)
    b.box(at(), x0, x1, y0, y1, 0, f, tread, 'zY')
    b.box(at(), x0 + 0.1, x1 - 0.1, y0 - 0.35, y0, 0, f / 2, tread, 'zY')
    b.box(at(), x0 + 0.05, x1 - 0.05, y1 - 0.06, y1 + 0.02, f, top - 0.5, TRIM, 'zZY')
    M = kit.frame((x0, y1 - 0.06), (x1, y1 - 0.06))
    for x, z, what in wall:
        if isinstance(what, str):
            b.place(what, M @ at(x - x0, 0, f + z))
        else:
            what[2](b, M @ at(x - x0, 0, f))
            h.lights.append(((x, y1 - 1.6, 2.7), 0.6, 2.4))
    for x in cols:
        slim_column(b, at(x, y0 + 0.3, f), top - 0.55 - f, r)
    h.tier((x0 - 0.05, x1 + 0.05, y0 + 0.05, y1 + 0.1), top, z0=top - 0.55, wall=PLASTER, edges={2: None}, light=0)
    b.quad(None, [(x0, y0 + 0.05, top - 0.55), (x0, y1, top - 0.55), (x1, y1, top - 0.55), (x1, y0 + 0.05, top - 0.55)], TRIM)
    h.deck(rect(x0, x1, y0, y1), top + 0.06, PAL['shingle'])


def millea(h):
    """Brick under a warm grey gambrel, white porch on four columns towards Forest Street (photo 57/01, aerial 18).
    The end walls and the rear wing are PROVISIONAL copies of the front."""
    Z, x0, x1, y0, y1 = 3.5, -7.5, 7.5, 2.4, 11.55
    kw = dict(rows=4, key=None, sill=TRIM)
    one, triple = h.win(w=1.05, h=1.85, cols=2, **kw), h.win(w=2.3, h=1.85, cols=1, leaves=(1, 2, 1), **kw)
    small, broad = h.win(w=0.95, h=1.25, cols=2, **kw), h.win(w=2.0, h=1.25, cols=1, leaves=(1, 1.8, 1), **kw)
    wing = (-6.1, 3.35, 11.0, 24.15)
    side = hooded_door(h, x0, 9.6, 3, leaf=GREEN, roof=WARM_SHINGLE, step=shade(PAL['brickDark'], 0.8))
    h.tier((x0, x1, y0, y1), Z, rows=[(0.95, one)], bay=3.0, top=None, doors=[side],
           edges={0: {'xs': (2.2, 12.8), 'rows': [(0.95, triple)]}, 1: {'xs': (2.1, 7.0)}, 3: {'xs': (1.9, 4.6, 7.2)}})
    h.tier(wing, Z, rows=[(0.95, one)], bay=2.9, top=None)
    prof = gambrel(2.1, 3.15, 4.7)
    kr = dict(over=0.36, gable_over=0.14, color=WARM_SHINGLE, foot=Z)
    main = h.roof((x0, x1, y0, y1), Z + 0.03, prof, **kr)
    rear = h.roof((wing[0], wing[1], 7.0, wing[3]), Z + 0.03, prof, axis='y', ends=(False, True), **kr)
    eaves(h, x0, x1, y0, y1, Z, (wing[0], wing[1]))
    for x, s in ((wing[0], -1), (wing[1], 1)):  # eaves of the rear wing
        q = [(x, y1), (x, wing[3]), (x - s * 0.55, wing[3])]
        h.b.sweep(q if s > 0 else q[::-1], [(0, Z - 0.5), (0.08, Z - 0.48), (0.34, Z - 0.12), (0.36, Z + 0.03), (0, Z + 0.05)], TRIM, False)
    for u, w, sash in ((-4.9, 1.45, small), (0.25, 2.5, broad), (4.9, 1.45, small)):
        h.dormers(main, -1, [u], 'shed', inset=0.35, w=w, h=1.65, sash=sash, cap=WARM_SHINGLE)
    for e in (-1, 1):
        h.gable_window(main, e, Z + 0.75, one, (-1.9, 1.9))
    h.gable_window(rear, 1, Z + 0.75, one, (-1.9, 1.9))
    white_porch(h, -3.0, 3.5, 0.4, y0, Z + 0.12, (-2.7, -0.72, 1.24, 3.2), 0.17,
                [(-1.5, 0.75, one), (2.1, 0.75, one), (0.3, 0, door(0, 0, 1.05, 2.1, head='flat', leaf=shade(TRIM, 0.5), transom=0.3, step=False))])
    if not h.far:  # blind fan over the door
        kit.ring_sector(h.b, kit.frame((0.3, y0 - 0.06), (1, y0 - 0.06)) @ at(z=2.92), (0.62, 0.0), (0.75, 0.0 + 0.3), 0, math.pi, -0.06, 0, PAL['coping'], 8)
    h.chimney(4.6, 7.4, Z + 3.6, Z + 5.9, 1.3, 0.9)


def post_office(h):
    """Brick gambrel with white clapboard dormers, bay windows and a columned porch towards Forest Street
    (photos 58/01-03, aerial 18). The back and the north-west end are PROVISIONAL."""
    b, Z, x0, x1, y0, y1 = h.b, 3.5, -7.45, 7.45, 0.85, 9.5
    kw = dict(rows=4, key=None, sill=TRIM)
    big, up = h.win(w=1.25, h=1.95, cols=4, **kw), h.win(w=1.0, h=1.45, cols=3, **kw)
    small, broad = h.win(w=0.8, h=1.25, cols=2, **kw), h.win(w=1.75, h=1.25, cols=1, leaves=(1, 1.7, 1), **kw)
    side = hooded_door(h, x0, 8.3, 3, leaf=GREEN_DOOR, roof=shade(METAL, 1.1), seam=True, step=shade(PAL['brickDark'], 0.8), hw=0.95)
    h.tier((x0, x1, y0, y1), Z, rows=[(0.95, big)], bay=3.0, top=None, doors=[side],
           edges={0: None, 1: {'xs': (2.4, 6.2)}, 3: {'xs': (3.75, 6.15)}})
    main = h.roof((x0, x1, y0, y1), Z + 0.03, gambrel(2.05, 3.2, 4.6), over=0.36, gable_over=0.14, color=GREY_SLATE, foot=Z)
    eaves(h, x0, x1, y0, y1, Z)
    for u, w, sash in ((-4.9, 1.2, small), (0.0, 2.2, broad), (4.9, 1.2, small)):
        h.dormers(main, -1, [u], 'shed', inset=0.35, w=w, h=1.7, sash=sash, wall=CLAPBOARD, cap=GREY_SLATE)
    louvre = h.win(w=0.9, h=0.62, cols=1, rows=1, top=0.42, key=None, sill=TRIM, glass='paint')
    for e in (-1, 1):
        h.gable_window(main, e, Z + 0.75, up, (-1.35, 1.35))
        h.gable_window(main, e, Z + 3.05, louvre)
    green = lambda: door(0, 0, 1.0, 2.1, head='flat', leaf=GREEN_DOOR, transom=0.42, step=False, case=0.14)
    white_porch(h, -3.3, 3.3, -1.35, y0, Z + 0.02, (-3.0, -1.0, 1.0, 3.0), 0.16, [(-2.2, 0, green()), (0.6, 0, green())])
    h.solids.append((rect(-3.3, 3.3, -1.35, y0), Z))
    b.box(at(), -1.2, 1.2, -1.36, -1.29, Z - 0.42, Z - 0.22, GREEN, 'Y')  # sign board on the porch beam
    # white bay windows on brick feet beside the porch
    front, cant = h.win(w=1.5, h=1.75, cols=3, **kw), h.win(w=0.55, h=1.75, cols=2, **kw)
    for c in (-5.05, 5.05):
        bay = [(c - 1.45, y0 + 0.1), (c - 1.45, y0), (c - 0.95, y0 - 0.72), (c + 0.95, y0 - 0.72), (c + 1.45, y0), (c + 1.45, y0 + 0.1)]
        h.tier(bay, 0.45, top=None, base=None, light=0)
        h.tier(bay, 2.92, z0=0.45, wall=PLASTER, top=None, edges={0: None, 4: None, 5: None, 1: {'xs': (0.44,), 'rows': [(1.0, cant)]}, 2: {'xs': (0.95,), 'rows': [(1.0, front)]}, 3: {'xs': (0.44,), 'rows': [(1.0, cant)]}})
        h.deck(bay, 2.95, METAL)


# ---- small buildings -------------------------------------------------------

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


def half_timber(h, a, c, y, z0, z1, posts):
    """Dark boards on the stucco between the gables: corner posts, a beam at the upper floor and posts between the windows."""
    M = kit.frame((a, y), (c, y))
    L = c - a
    for x0, x1, lo, hi in [(0, 0.22, 0, z1), (L - 0.22, L, 0, z1), (0, L, z0, z0 + 0.22), (0, L, z1 - 0.3, z1)] + [(x - 0.09, x + 0.09, z0, z1) for x in posts]:
        h.b.box(M, x0, x1, -0.06, 0, lo, hi, TUDOR, 'YzZ')


def twin_gables(x0, x1, depth, at_x=0.0, bays=(), timber=False, sides=None, roof=None, centre=None, back_dormer=False, chimneys=()):
    """Woodland Hill 1, 2, 6 and 8: cream stucco with near-black trim, two steep front gables and a hooded door between
    them (photos 70/01, 76/01; panorama notes in notes/halls.md). Roof plan from aerial 11: the gables run through to
    the back, the middle rises to a dark flat deck. Back and end windows are PROVISIONAL.
    bays = (x0, x1, y0, y1) of flat-roofed one-storey bays; sides = finish of the end walls; centre = roof color between the gables"""
    def spec(h):
        Z, over, pitch = 5.5, 0.38, 1.08
        w = (x1 - x0) * 0.335
        a, c = x0 + w, x1 - w
        kw = dict(cols=2, key=None, sill=TUDOR, frame=TUDOR)
        four, pair = h.win(w=2.7, h=1.5, rows=4, leaves=(1, 1, 1, 1), **kw), h.win(w=1.35, h=1.35, rows=4, leaves=(1, 1), **kw)
        attic, single = h.win(w=1.3, h=1.1, rows=3, leaves=(1, 1), **kw), h.win(w=0.72, h=1.1, rows=4, **kw)
        broad = h.win(w=2.7, h=1.2, rows=4, leaves=(1, 1, 1, 1), **kw)
        slit = h.win(w=0.5, h=0.95, rows=3, **kw)
        ends = {'wall': sides or STUCCO, 'rows': [(1.0, pair), (3.75, pair)], 'bay': 4.4}
        for l, r, out in ((x0, a, 3), (c, x1, 1)):
            h.tier((l, r, 0, depth), Z, wall=STUCCO, base=TUDOR, top=None, rows=[(1.0, four), (3.65, four)],
                   edges={0: {'xs': (w / 2,)}, 2: {'xs': (w / 2,), 'rows': [(1.0, pair), (3.75, pair)]}, out: ends, 4 - out: {'xs': ()}})
        porch = hooded_door(h, at_x, 0.5, leaf=TUDOR, post=TUDOR, face=TUDOR, roof=PAL['shingle'], depth=1.5)
        mid, L = at_x - a, c - a
        upper = [L / 2 + (i - 1.5) * L * 0.225 for i in range(4)]
        h.tier((a - 0.05, c + 0.05, 0.5, depth - 0.5), Z, wall=STUCCO, base=TUDOR, top=None, doors=[porch],
               rows=[(1.0, pair), (3.75, pair)], bay=2.6, edges={0: None, 1: None, 3: None})
        F = kit.frame((a, 0.5), (c, 0.5))
        for x in upper if timber else (L / 2,):
            h.b.place(single if timber else broad, F @ at(x, 0, 3.8))
        for x in (mid - 1.75, mid + 1.75):
            h.b.place(slit, F @ at(x, 0, 1.35))
        if timber:
            half_timber(h, a, c, 0.5, 2.98, Z, [(p + q) / 2 for p, q in zip(upper, upper[1:])])
        slate, z = roof or GREY_SLATE, Z - over * pitch + 0.1
        kr = dict(over=over, wall=STUCCO, trim=TUDOR, soffit=TUDOR, foot=Z)
        for l, r in ((x0, a), (c, x1)):
            g = h.roof((l, r, 0, depth), z, gable(pitch), axis='y', gable_over=0.32, color=slate, **kr)
            for e in (-1, 1):
                h.gable_window(g, e, Z + 0.55, attic)
        run = 3.0
        top = (w / 2 + over) * pitch - 0.12  # just under the ridges of the gables
        m = h.roof(((x0 + a) / 2, (c + x1) / 2, 0.5, depth - 0.5), z, lambda W: [(-W, 0), (-W + run, top), (W - run, top), (W, 0)],
                   ends=(False, False), color=centre or slate, flat=DECK, **kr)
        h.dormers(m, -1, [at_x - (x0 + x1) / 2], 'flat', inset=0.95, w=1.7, h=1.2, sash=h.win(w=1.2, h=0.9, rows=3, leaves=(1, 1), **kw), wall=('paint', shade(slate, 0.75), (1, 1)), trim=TUDOR, cap=TUDOR, eave=0.32)
        if back_dormer:
            h.dormers(m, 1, [at_x - (x0 + x1) / 2], 'flat', inset=0.95, w=1.7, h=1.2, sash=h.win(w=1.2, h=0.9, rows=3, leaves=(1, 1), **kw), wall=('paint', shade(slate, 0.75), (1, 1)), trim=TUDOR, cap=TUDOR, eave=0.32)
        triple = h.win(w=1.7, h=1.5, rows=4, leaves=(1, 1, 1), cols=1, key=None, sill=TUDOR, frame=TUDOR)
        for bx0, bx1, by0, by1 in bays:
            t = h.tier((bx0, bx1, by0, by1), 2.95, wall=STUCCO, base=TUDOR, top=None, rows=[(1.0, triple)], margin=0.4,
                       edges={i: {'xs': (math.dist(p, q) / 2,)} for i, (p, q) in enumerate(((((bx0, by0), (bx1, by0))), ((bx1, by0), (bx1, by1)), ((bx1, by1), (bx0, by1)), ((bx0, by1), (bx0, by0)))) if i != 2})
            t.opt['edges'][2] = None
            e0, e1 = (bx0 - 0.3, bx1) if bx0 < x0 else (bx0, bx1 + 0.3)
            h.b.box(at(), e0, e1, by0 - 0.3, by1 + 0.3, 2.95, 3.2, TUDOR, 'Z')
            h.deck(rect(e0, e1, by0 - 0.3, by1 + 0.3), 3.2, DECK)
        for cx, cy, color in chimneys:
            h.chimney(cx, cy, Z + 0.8, Z + 4.4, 1.0, 1.4, color=color)
    return spec


def simple_woodland(*blocks, at_x):  # PROVISIONAL: same family as no. 9; drawn on the map as small steep-roofed blocks
    return lambda h: woodland(h, blocks, doors=[house_door(at_x, min(b[2] for b in blocks if b[0] <= at_x <= b[1]))])


def woodland9(h):
    woodland(h, [(0.6, 14.2, 0.0, 14.3), (-17.8, 0.6, 2.55, 16.3), (14.2, 17.8, 0.9, 12.1)], SAGE, [house_door(3.0, 0.0)])


# ---- grey clad buildings ---------------------------------------------------

def band(h, w=2.3, hh=1.2):
    return h.win(w=w, h=hh, cols=2, rows=1, key=None, sill=PAL['modern'], trim=shade(PAL['shutter'], 1.4), case=0.08, lean=True)


# Sliver between two Woodside wings and the conference center (map metres), roofed over
GAP = [(-316.0, 198.2), (-315.0, 195.0), (-308.0, 189.6), (-306.3, 189.3), (-306.3, 192.7)]


BRONZE = rgb(0x71675e)  # dark metal of the glazed front, 33b/04
FRAME = rgb(0x37322f)  # window bars, 33b/03
ZINC = rgb(0x868a92)  # standing-seam roofs, 33a/01
CONCRETE = rgb(0xbdb8ae)  # columns and plinths, 33b/02


def seamed(h, pts, step=0.5):
    """Metal roof plane with raised standing seams. pts: convex, counter-clockwise from above, first edge = the eave."""
    b = h.b
    b.slope(pts, ZINC, seam=True)
    if h.far:
        return
    p = [Vector(q) for q in pts]
    u = (p[1] - p[0]).normalized()
    n = u.cross(p[2] - p[0]).normalized()
    v = n.cross(u)
    q = [((k - p[0]).dot(u), (k - p[0]).dot(v)) for k in p]
    lo, hi = min(k[0] for k in q), max(k[0] for k in q)
    count = max(1, round((hi - lo) / step))
    for i in range(1, count):
        x = lo + (hi - lo) * i / count
        ys = [a[1] + (c[1] - a[1]) * (x - a[0]) / (c[0] - a[0]) for a, c in zip(q, q[1:] + q[:1]) if (a[0] > x) != (c[0] > x)]
        if len(ys) < 2 or max(ys) - min(ys) < 0.15:
            continue
        at_ = lambda s, y, up: tuple(p[0] + u * (x + s) + v * y + n * up)
        y0, y1, w, t = min(ys), max(ys), 0.025, 0.06
        for s0, u0, s1, u1 in ((-w, 0, -w, t), (-w, t, w, t), (w, t, w, 0)):
            b.quad(None, [at_(s1, y0, u1), at_(s1, y1, u1), at_(s0, y1, u0), at_(s0, y0, u0)], ZINC)


def eaves(h, line, z, color, t=0.4):
    """Fascia below a roof edge; line = points walked with the building on the left."""
    for a, c in zip(line, line[1:]):
        h.b.quad(None, [(*a, z - t), (*c, z - t), (*c, z), (*a, z)], color)


def middle_of(p):
    return tuple(sum(q[i] for q in p) / len(p) for i in (0, 1))


def tent(h, e, z, pitch, color, t=0.4):
    """Four-sided seamed roof over the eaves outline e, with a fascia and a closed underside."""
    c = middle_of(e)
    top = (*c, z + min(math.dist(e[0], e[1]), math.dist(e[1], e[2])) / 2 * pitch)
    for a, d in zip(e, e[1:] + e[:1]):
        seamed(h, [(*a, z), (*d, z), top])
        if not h.far:
            kit.ridge_cap(h.b, (*a, z + 0.03), top, 0.09)
    eaves(h, e + e[:1], z, color, t)
    h.b.quad(None, [(*p, z - t) for p in e[::-1]], shade(PAL['modern'], 0.9))
    h.top = max(h.top, top[2])


def glazed(h, poly, z1, walls, bay=1.5, rows=1, z0=0.3):
    """Volume with glass walls; walls = the edges that get window bars."""
    t = h.tier(poly, z1, wall=('pane', PAL['window'], (1, 1)), base=None, top=None, light=0)
    for i in walls:
        a, c = t.edges[i]
        L = math.dist(a, c)
        M = kit.frame(a, c)
        h.b.box(M, 0, L, -0.1, 0, 0, z0, CONCRETE, 'zY')
        mullions(h.b, a, c, z0, z1 - 0.06, max(1, round(L / bay)), rows, FRAME, 0.09, 0.1)
    return t


def lettering(h, M, text, size, color):
    from kit_modern import sign
    sign(SimpleNamespace(near=not h.far, b=h.b), M, text, size, color)


def conference(h):
    """Executive Conference Center and Herring Village (HELV), photos 33a and 33b, aerial/17.

    The entrance side is written in map metres (g), because it follows the compass, not the wings: a two-storey
    hall turned 45 degrees with its north corner cut off, a porch before the cut, an open pavilion on the patio,
    and the tall glazed front of 2024 to the west of it."""
    w = band(h)
    g = lambda *pts: [h.local(p) for p in pts]
    x = next(e for e in campus_data.meta()['extraBuildings'] if e['num'] == '83')
    for k in x['wings']:
        h.ghost([h.local(p) for p in wing(x['hub'], k)], 9.0)
    h.ghost([h.local(p) for p in GAP], 9.2)

    # -- guest wings of three storeys, and the lower middle with a blank wall towards the patio --
    guest = dict(wall=GREY, rows=[(1.0, w), (4.0, w), (7.0, w)], bay=5.2, top='coping', base=None, trim=PAL['modern'], light=0.22)
    h.tier(h.nodes(*range(0, 18), 82), 9.2, **guest)
    h.tier(h.nodes(*range(54, 69)), 9.2, **guest)
    high = 7.7
    middle = h.nodes(*range(17, 55)) + g((-238.1, 154.0), (-238.1, 131), (-291.9, 131), (-299.5, 138.6), (-302, 141.0))
    h.tier(middle, high, **{**guest, 'rows': guest['rows'][:2], 'edges': {i: None for i in range(37, 43)}})
    unit(h, *h.local((-222, 128)), 7.2, 5, 3, 1.6)
    unit(h, *h.local((-280, 118)), 7.2, 6, 3, 1.8)

    # -- the hall: glass below, clapboard and a ribbon of windows between round columns above --
    cx, cy, R, cut = -255.35, 138.1, 7.65, 3.35
    N, W, S, E = (cx, cy + R), (cx - R, cy), (cx, cy - R), (cx + R, cy)
    nw, ne = (cx - cut, N[1] - cut), (cx + cut, N[1] - cut)
    hall = g(ne, nw, W, S, E)
    glazed(h, hall, 3.05, (1, 4))
    ribbon = lambda width, n: h.win(w=width, h=1.2, cols=n, rows=1, key=None, sill=PAL['modern'], trim=FRAME, case=0.08, lean=True)
    long_side, short_side = math.dist(nw, W), math.dist(ne, nw)
    edges = {i: dict(xs=[long_side / 2], rows=[(5.15, ribbon(round(long_side - 1.3, 2), 5))]) for i in (1, 4)}
    edges[0] = dict(xs=[short_side * 0.27, short_side * 0.73], rows=[(5.15, ribbon(2.4, 2))])
    edges[2] = edges[3] = None
    h.tier(hall, 6.7, z0=3.0, wall=GREY, edges=edges, base=None, top=None, light=0.3)
    r = R + 0.85
    tent(h, g((cx, cy - r), (cx + r, cy), (cx, cy + r), (cx - r, cy)), 6.95, 0.5, PAL['modern'], 0.35)
    for px, py in (ne, nw, W, E):
        h.b.revolve(at(*h.local((px, py))), [(0.42, 0), (0.42, 6.62)], CONCRETE if (px, py) in (ne, nw) else PAL['modern'], 14)

    # -- porch with the name over a glass vestibule; its outline is the porch of the map --
    x0, x1, y1 = -258.7, -251.9, 148.1
    v0, v1, vy = -257.6, -253.0, 146.2
    vestibule = g((v0, nw[1]), (v1, nw[1]), (v1, vy), (v0, vy))
    glazed(h, vestibule, 3.0, (1, 3), 1.3)
    M = kit.frame(vestibule[2], vestibule[3])
    L = v1 - v0
    h.b.box(M, 0, L, -0.1, 0, 0, 0.12, CONCRETE, 'zY')
    mullions(h.b, vestibule[2], vestibule[3], 0.12, 2.94, 4, 1, FRAME, 0.12, 0.1)
    if not h.far:  # double door in the middle: heavier frames, bright pulls
        h.b.box(M, L / 4, L * 3 / 4, -0.12, 0, 2.3, 2.42, FRAME, 'Y')
        for s in (-1, 1):
            h.b.box(M, L / 2 + s * 0.14 - 0.02, L / 2 + s * 0.14 + 0.02, -0.18, -0.12, 0.7, 1.7, PAL['aluminum'])
            h.b.box(M, L / 2 + s * L / 8 - L / 8 + 0.06, L / 2 + s * L / 8 + L / 8 - 0.06, -0.12, 0, 0.12, 0.3, FRAME, 'zY')
    e = g((x0, nw[1] - 0.2), (x1, nw[1] - 0.2), (x1, y1), (x0, y1))
    tent(h, e, 3.55, 0.42, BRONZE, 0.5)
    for px in (x0 + 0.65, x1 - 0.65):
        h.b.revolve(at(*h.local((px, y1 - 0.7))), [(0.42, 0), (0.42, 3.1)], CONCRETE, 16)
    lettering(h, kit.frame(e[2], e[3]) @ at((x1 - x0) / 2, 0, 3.2), 'HERRING FAMILY ENTREPRENEURIAL LEADERSHIP VILLAGE', 0.17, TRIM)

    # -- open pavilion on the patio: four dark columns under a small tent roof --
    pav = [h.map[i] for i in (76, 77, 78, 79)]
    c = middle_of(pav)
    grow = lambda k: [h.local(tuple(c[i] + (p[i] - c[i]) * k for i in (0, 1))) for p in pav]
    tent(h, grow(1.12), 3.3, 0.45, BRONZE, 0.35)
    posts = grow(0.72)
    for p in posts:
        h.b.revolve(at(*p), [(0.3, 0), (0.3, 3.0)], FRAME, 14)

    # -- low glazed links with lean-to roofs, east to the guest wing and west to the glazed front --
    glazed(h, h.nodes(68, 69, 70, 71) + g((-253, 137), (-253, 130.6), (-237.7, 130.6), (-237.7, 153.8)), 3.05, (0, 1, 2))
    h.deck(h.nodes(68, 69, 70, 71) + g((-253, 137), (-253, 130.6), (-237.7, 130.6), (-237.7, 153.8)), 3.06, ZINC)
    corner = [h.map[i] for i in (68, 69, 70)]
    corner.append(tuple(corner[0][i] + corner[2][i] - corner[1][i] for i in (0, 1)))
    m = middle_of(corner)
    tent(h, [h.local(tuple(m[i] + (p[i] - m[i]) * 1.12 for i in (0, 1))) for p in corner], 3.3, 0.45, BRONZE, 0.35)

    def lean(line, tops, z=3.2, rise=1.65):
        """Roof planes rising from an eaves line to the wall behind; tops[i] lies above line[i]."""
        q, k = g(*line), g(*tops)
        for i in range(len(q) - 1):
            seamed(h, [(*q[i], z), (*q[i + 1], z), (*k[i + 1], z + rise), (*k[i], z + rise)])
        eaves(h, q, z, BRONZE, 0.3)
        h.b.quad(None, [(*q[-1], z), (*q[-1], z - 0.3), (*k[-1], z - 0.3), (*k[-1], z + rise)], BRONZE)
        h.b.quad(None, [(*q[0], z - 0.3), (*q[0], z), (*k[0], z + rise), (*k[0], z - 0.3)], BRONZE)
    d = 0.7071
    lean([(-239.4, 152.0), (-250.9, 140.5)], [(-239.4 + 3.6 * d, 152.0 - 3.6 * d), (-250.9 + 3.6 * d, 140.5 - 3.6 * d)])
    door_x, x_w = -271.2, -285.2  # east and west end of the tall glass
    front, back = 134.4, 130.6
    link = g((-263.2, 137.9), (-266.6, 134.45), (door_x, front), (door_x, back), (-258, back), (-258, 137.9))
    glazed(h, link, 3.0, (0, 1))
    lean([(-262.9, 138.75), (-266.8, 134.85), (door_x - 0.1, 134.85)], [(-262.9 + 3.85 * d, 138.75 - 3.85 * d), (-265.2, 131), (door_x - 0.1, 131)])
    M = kit.frame(link[1], link[2])
    L = math.dist(link[1], link[2])
    glass_door(0, 0, 1.0, 2.35, FRAME)[2](h.b, M @ at(L - 0.95, -0.07))

    # -- the glazed front: two rows of tall panes under a deep dark canopy, a slanted fin at the far end --
    bay = g((door_x, front), (x_w, front), (x_w, back), (door_x, back))
    glazed(h, bay, 5.1, (), z0=0.3)
    h.b.box(kit.frame(bay[0], bay[1]), 0, door_x - x_w, -0.1, 0, 0, 0.35, CONCRETE, 'zY')
    M = kit.frame(bay[0], bay[1])
    for z0, z1 in ((0.35, 2.95), (2.95, 5.05)):
        mullions(h.b, bay[0], bay[1], z0, z1, 10, 1, FRAME, 0.09, 0.12)
    L = door_x - x_w
    h.b.box(M, -0.1, 0.65, -0.25, 3.7, 0, 5.1, shade(BRONZE, 1.25), 'zZY')
    glass_door(0, 0, 1.0, 2.35, FRAME)[2](h.b, M @ at(L - 0.75, -0.1))
    h.b.box(M, -0.9, L + 1.1, -1.25, 3.5, 5.1, 5.85, BRONZE, 'ZY')
    h.b.quad(M, [(-0.9, -1.25, 5.85), (L + 1.1, -1.25, 5.85), (L + 1.1, 3.5, 5.85), (-0.9, 3.5, 5.85)], (*MEMBRANE, 0.94))
    a, c = L - 0.05, L + 0.25
    foot, head, rear = -0.45, -1.2, 0.3  # the fin leans out towards its top
    v = [(px, y, z) for px in (a, c) for y, z in ((foot, 0), (rear, 0), (rear, 5.1), (head, 5.1))]
    h.b.add(v, [[0, 3, 2, 1], [4, 5, 6, 7], [0, 4, 7, 3], [1, 2, 6, 5]], BRONZE, 'paint', M)
    S = kit.frame(*g((door_x, 131), (x_w, 131)))
    for text, z in (('HERRING FAMILY', 7.08), ('ENTREPRENEURIAL LEADERSHIP VILLAGE', 6.58)):
        lettering(h, S @ at(L * 0.5, -0.02, z), text, 0.36, rgb(0x54585e))

    # -- grey lean-to at the west end, on to the guest wing --
    west = g((x_w, front)) + [h.local(h.map[81]), h.local(h.map[82])] + g((-299.5, 138.6), (-291.9, back), (x_w, back))
    h.tier(west, 3.0, wall=GREY, base=None, top=None, light=0.2)
    lean([(x_w - 0.2, 134.8), (-290.55, 134.8), (-297.0, 141.25)], [(x_w - 0.2, 131), (-292.1, 131), (-297.0 - 3.8 * d, 141.25 - 3.8 * d)])

    h.lights += [((*h.local((cx, 147.2)), 2.6), 0.7, 5), ((*h.local(middle_of(pav)), 2.4), 0.5, 4)]
    h.lights += [((*h.local((x_, 137.5)), 1.0), 0.6, 6) for x_ in (-274, -278, -282)]
    # one can walk under the porch and the pavilion, so the outline that stops the player leaves them out
    h.walls = h.nodes(*range(0, 72)) + g(ne, (v1, ne[1]), (v1, vy), (v0, vy), (v0, nw[1]), nw, (-263.6, 137.5)) + h.nodes(80, 81, 82)
    h.solids += [(rect(px - 0.42, px + 0.42, py - 0.42, py + 0.42), 3.1) for px, py in g((x0 + 0.65, y1 - 0.7), (x1 - 0.65, y1 - 0.7))]
    h.solids += [(rect(px - 0.3, px + 0.3, py - 0.3, py + 0.3), 3.0) for px, py in posts]
    h.top = max(h.top, 9.2)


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
# Trim (7) and the chapel (27) are built by assemble_modern.py.
HALLS = {
    '2': (42650801, 200, forest),
    '3': (42650800, 162, forest_annex),
    '15': (42650787, 316, coleman),
    '33': (42650783, 5, conference),
    '39': (42650804, 135, bryant),
    '40': (42650805, 181, westgate),
    '44': (42650816, 0, knight),
    '50': (42650810, 180, lunder),
    '53': (42650819, 224, park_manor_south),
    '54': (42650817, 316, park_manor_central),
    '55': (42650809, 225, park_manor_north),
    '56': (42650822, 32, publishers),
    '57': (42650808, 32, millea),
    '58': (42650826, 33, post_office),
    '59': (42650825, 134, cruickshank),
    '60': (42650807, 46, nichols),
    '70': (217053234, 229, twin_gables(-8.15, 8.2, 11.05, bays=((-10.55, -8.15, 0, 3.4), (8.2, 10.55, 0, 3.8)), timber=True, sides=HUNTER, chimneys=((-4.3, 6.3, None), (7.0, 6.0, rgb(0x5d6c62))))),
    '71': (217053282, 228, twin_gables(-6.95, 6.95, 12.4, at_x=-0.6, sides=('slate', rgb(0x4d5b50), (1, 1)), centre=rgb(0x7d6a59), chimneys=((-3.4, 7.0, None), (5.6, 7.0, None)))),
    '72': (217053321, 49, simple_woodland((-13.4, -6.8, 0, 14.6), (-6.8, 6.8, 3.7, 14.6), (6.8, 12.8, 0.9, 14.6), (12.8, 17.1, 3.8, 8.9), (-17.1, -13.4, 2.5, 7.3), at_x=0)),
    '73': (217053386, 319, simple_woodland((-10.4, 10.4, 0, 9.8), at_x=0)),
    '74': (217053426, 51, simple_woodland((-10.7, 0.4, 1.2, 11.5), (0.4, 10.7, 0, 13.4), at_x=5.5)),
    '75': (217053459, 49, simple_woodland((-5.5, 5.5, 0, 10.7), at_x=0)),
    '76': (217053357, 49, twin_gables(-6.3, 7.4, 11.65, at_x=0.6, bays=((-9.3, -6.3, 0, 4.2), (7.4, 9.25, 0, 4.2)), timber=True, back_dormer=True, chimneys=((-3.4, 5.0, STUCCO[1]), (5.9, 4.6, STUCCO[1])))),
    '77': (217053379, 46, simple_woodland((-6.8, 6.8, 1.65, 11.9), at_x=3.4)),
    '78': (217053316, 49, twin_gables(-8.25, 8.25, 11.3, sides=HUNTER, back_dormer=True, chimneys=((-4.6, 4.6, None), (6.4, 4.6, None)))),
    '79': (217053198, 49, woodland9),
    '80': (217053263, 50, simple_woodland((-0.7, 18.5, 0, 14.8), (-12.4, -0.7, 1.15, 14.8), (-18.6, -12.4, 6.1, 14.8), at_x=9)),
    '83a': ('extra-83-0', 240, woodside(0)),
    '83b': ('extra-83-1', 125, woodside(1)),
    '83c': ('extra-83-2', 265, woodside(2)),
    'press': (214652052, 180, press_box),
}
