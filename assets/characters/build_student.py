# Generates assets/characters/student.glb (and student.blend): one rig, a wardrobe of separate skinned meshes, four clips.
# Run: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P assets/characters/build_student.py
#
# The student stands on z = 0 facing -Y (+Z in three.js), left hand at +X, about 1.75 m tall.
# body, hoodie, trousers and shoes are always worn; js/game/avatar.js picks the rest (hair, eyes, brows, mouth, hats,
# glasses, backpacks, chest graphics) by mesh name. Material names are color slots, and avatar.js supplies the colors. The GLB's vertex color only holds a grey tint x baked ambient occlusion.
# WALK / SPRINT speeds must match PLAYER in js/config.js: planted feet move back at exactly that speed.
import bpy, os, math
from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
FPS = 60
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = FPS
bpy.context.preferences.edit.keyframe_new_interpolation_type = 'LINEAR'
bpy.context.preferences.filepaths.save_version = 0

# ---------- skeleton: name -> (parent, head, tail) ----------
HIP, KNEE, ANKLE, BALL = 0.88, 0.475, 0.09, Vector((0, -0.12, 0.025))
L1, L2 = HIP - KNEE, KNEE - ANKLE
BONES = {
    'hips': (None, (0, 0, 0.90), (0, 0, 0.98)),
    'spine': ('hips', (0, 0, 0.98), (0, 0, 1.15)),
    'chest': ('spine', (0, 0, 1.15), (0, 0, 1.40)),
    'neck': ('chest', (0, 0.008, 1.40), (0, 0.004, 1.48)),
    'head': ('neck', (0, 0.004, 1.48), (0, 0.004, 1.74)),
    'eyes': ('head', (0, -0.10, 1.592), (0, -0.10, 1.65)),  # scaled in height to blink
    'pack': ('chest', (0, 0.11, 1.36), (0, 0.11, 1.10)),
}
for side, sx in (('L', 1), ('R', -1)):
    BONES.update({
        'arm' + side: ('chest', (sx * 0.208, 0.004, 1.355), (sx * 0.215, 0.004, 1.10)),
        'forearm' + side: ('arm' + side, (sx * 0.215, 0.004, 1.10), (sx * 0.218, 0, 0.87)),
        'hand' + side: ('forearm' + side, (sx * 0.218, 0, 0.87), (sx * 0.218, 0, 0.75)),
        'thigh' + side: ('hips', (sx * 0.088, 0, HIP), (sx * 0.088, 0, KNEE)),
        'shin' + side: ('thigh' + side, (sx * 0.088, 0, KNEE), (sx * 0.088, 0, ANKLE)),
        'foot' + side: ('shin' + side, (sx * 0.088, 0, ANKLE), (sx * 0.088, BALL.y, BALL.z)),
        'toe' + side: ('foot' + side, (sx * 0.088, BALL.y, BALL.z), (sx * 0.088, -0.20, 0.025)),
    })

arm_data = bpy.data.armatures.new('student')
rig = bpy.data.objects.new('student', arm_data)
bpy.context.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
for name, (parent, head, tail) in BONES.items():
    b = arm_data.edit_bones.new(name)
    b.head, b.tail = head, tail
    if parent: b.parent = arm_data.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')
REST = {b.name: b.matrix_local.to_3x3() for b in arm_data.bones}
HEAD = {n: Vector(v[1]) for n, v in BONES.items()}


# ---------- geometry helpers ----------
def ss(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def mix(a, b, t): return a + (b - a) * t


class Part:
    """One separate mesh. Faces remember a color slot, verts a tint and bone weights."""
    def __init__(self, name):
        self.name, self.v, self.t, self.w, self.f, self.s = name, [], [], [], [], []

    def vert(self, p, tint, weight):
        self.v.append(Vector(p)); self.t.append(tint)
        self.w.append(weight(p) if callable(weight) else {weight: 1.0})
        return len(self.v) - 1

    def face(self, idx, slot): self.f.append(tuple(idx)); self.s.append(slot)

    def rings(self, rings, slot, weight, tints=None, cap=(True, True)):
        """Skin a list of equally long point rings; ends close with a fan. Points run counterclockwise seen from the last ring."""
        tints = tints or [1.0] * len(rings)
        ids = [[self.vert(p, t, weight) for p in r] for r, t in zip(rings, tints)]
        n = len(rings[0])
        for a, b in zip(ids, ids[1:]):
            for k in range(n): self.face((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]), slot(a, b, self) if callable(slot) else slot)
        for end, on in ((0, cap[0]), (-1, cap[1])):
            if not on: continue
            c = self.vert(sum(rings[end], Vector()) / n, tints[end], weight)
            r = ids[end]
            for k in range(n):
                self.face((r[(k + 1) % n], r[k], c) if end == 0 else (r[k], r[(k + 1) % n], c), slot(r, r, self) if callable(slot) else slot)

    def blob(self, center, half, slot, weight, n=12, m=8, power=2.0, tint=1.0, shape=None):
        """Superellipsoid; power 2 is an ellipsoid, higher is boxier. shape(p) can bend it."""
        c, h, e = Vector(center), Vector(half), 2 / power
        pw = lambda x: math.copysign(abs(x) ** e, x)
        rings = []
        for i in range(1, m):
            a = -math.pi / 2 + math.pi * i / m
            r = []
            for k in range(n):
                b = 2 * math.pi * k / n
                p = c + Vector((h.x * pw(math.cos(a)) * pw(math.cos(b)), h.y * pw(math.cos(a)) * pw(math.sin(b)), h.z * pw(math.sin(a))))
                r.append(p)
            rings.append(r)
        first = len(self.v)
        self.rings(rings, slot, weight, [tint] * len(rings))
        self.v[-2], self.v[-1] = c - Vector((0, 0, h.z)), c + Vector((0, 0, h.z))
        if shape:
            for i in range(first, len(self.v)): self.v[i] = Vector(shape(self.v[i]))


def oval(cx, cy, z, rx, front, back, n=16, power=2.0):
    """Horizontal ring with separate front (-Y) and back depth."""
    e, out = 2 / power, []
    for k in range(n):
        a = 2 * math.pi * k / n
        c, s = math.cos(a), math.sin(a)
        x, y = math.copysign(abs(c) ** e, c), math.copysign(abs(s) ** e, s)
        out.append(Vector((cx + rx * x, cy + (front if y < 0 else back) * y, z)))
    return out


def chain(*stops):
    """Weights by height: chain('hips', (0.98, 0.05), 'spine', ...) blends across z = 0.98 +- 0.05."""
    names, joints = stops[::2], stops[1::2]

    def weight(p):
        left, out = 1.0, {}
        for name, (z, r) in zip(names, joints):
            up = ss(z - r, z + r, p[2])
            out[name] = left * (1 - up); left *= up
        out[names[-1]] = left
        return {k: v for k, v in out.items() if v > 0.001}
    return weight


TORSO = chain('hips', (0.97, 0.07), 'spine', (1.15, 0.08), 'chest')

# ---------- hoodie ----------
hoodie = Part('hoodie')
rib = lambda slot, top: lambda a, b, part: 'cuff' if part.v[b[0]].z < top else slot  # hem and cuffs get their own color
torso = [  # z, half width, front, back, tint
    (0.850, 0.135, 0.088, 0.092, 0.7), (0.853, 0.151, 0.101, 0.104, 0.82), (0.895, 0.153, 0.103, 0.106, 0.82),
    (0.905, 0.164, 0.113, 0.113, 1), (0.95, 0.166, 0.116, 0.113, 1), (1.04, 0.163, 0.112, 0.110, 1), (1.13, 0.168, 0.113, 0.113, 1),
    (1.22, 0.177, 0.115, 0.117, 1), (1.30, 0.184, 0.109, 0.116, 1), (1.355, 0.190, 0.095, 0.106, 1), (1.395, 0.172, 0.079, 0.092, 1),
    (1.425, 0.124, 0.070, 0.082, 1), (1.445, 0.075, 0.058, 0.066, 0.9)]
hoodie.rings([oval(0, 0.004, z, rx, f, b, 20, 2.3) for z, rx, f, b, _ in torso], rib('hoodie', 0.906), TORSO, [r[-1] for r in torso])
torso_bvh = BVHTree.FromPolygons(hoodie.v, hoodie.f)
for side, sx in (('L', 1), ('R', -1)):
    w = chain('hand' + side, (0.872, 0.008), 'forearm' + side, (1.10, 0.05), 'arm' + side)
    sleeve = [  # z, x, half width, half depth, tint
        (0.862, 0.218, 0.028, 0.030, 0.6), (0.862, 0.218, 0.036, 0.038, 0.82), (0.900, 0.218, 0.038, 0.040, 0.82), (0.908, 0.218, 0.046, 0.048, 1),
        (0.98, 0.217, 0.047, 0.050, 1), (1.05, 0.216, 0.048, 0.052, 1), (1.085, 0.215, 0.049, 0.054, 1), (1.115, 0.215, 0.050, 0.055, 1), (1.15, 0.214, 0.052, 0.057, 1),
        (1.24, 0.210, 0.055, 0.061, 1), (1.32, 0.205, 0.058, 0.064, 1), (1.365, 0.194, 0.057, 0.061, 1), (1.396, 0.181, 0.049, 0.050, 1), (1.412, 0.168, 0.028, 0.030, 1)]
    hoodie.rings([oval(sx * x, 0.004, z, rx, d, d, 12) for z, x, rx, d, _ in sleeve], rib('sleeve', 0.909), w, [r[-1] for r in sleeve])
# hood lying around the neck, thick at the back
ring = []
for k in range(20):
    a = 2 * math.pi * k / 20
    back = 0.5 + 0.5 * math.sin(a)
    r = mix(0.020, 0.040, back ** 1.3)
    out = Vector((math.cos(a), math.sin(a), 0))
    c = Vector((0.078 * out.x, 0.010 + mix(0.062, 0.070, back) * out.y, mix(1.418, 1.443, back)))
    ring.append([c + out * r * math.cos(t) + Vector((0, 0, r * 0.95 * math.sin(t))) for t in [2 * math.pi * j / 8 for j in range(8)]])
hoodie.rings(ring + [ring[0]], 'hood', 'chest', cap=(False, False))
hoodie.blob((0, 0.098, 1.412), (0.098, 0.052, 0.050), 'hood', 'chest', 12, 6)


def on_torso(x, y, z, lift):
    hit, normal, _, _ = torso_bvh.find_nearest(Vector((x, y, z)))
    if normal.dot(hit - Vector((0, 0.004, z))) < 0: normal = -normal
    return hit + normal * lift, normal


# front pocket
cols, rows = 8, 4
grid = []
for j in range(rows + 1):
    z = mix(0.915, 1.055, j / rows)
    half = mix(0.112, 0.070, ss(0.2, 1, j / rows))
    edge_row = j in (0, rows)
    row = []
    for i in range(cols + 1):
        edge = edge_row or i in (0, cols)
        p, _ = on_torso(mix(-half, half, i / cols), -0.2, z, 0.001 if edge else 0.009)
        row.append(hoodie.vert(p, 0.72 if edge else 0.9, TORSO))
    grid.append(row)
for a, b in zip(grid, grid[1:]):
    for i in range(cols): hoodie.face((a[i], a[i + 1], b[i + 1], b[i]), 'pocket')

# ---------- trousers ----------
trousers = Part('trousers')
pelvis = [(0.795, 0.045, 0.045, 0.050), (0.815, 0.110, 0.078, 0.085), (0.85, 0.142, 0.093, 0.100), (0.90, 0.146, 0.095, 0.100), (0.94, 0.140, 0.092, 0.096)]
trousers.rings([oval(0, 0.002, z, rx, f, b, 16) for z, rx, f, b in pelvis], 'trousers', 'hips')
for side, sx in (('L', 1), ('R', -1)):
    w = chain('shin' + side, (KNEE, 0.06), 'thigh' + side)
    leg = [(0.068, 0.052, 0.056, 0.6), (0.066, 0.060, 0.066, 0.9), (0.10, 0.060, 0.067, 1), (0.20, 0.059, 0.066, 1), (0.32, 0.061, 0.068, 1), (0.41, 0.064, 0.070, 1), (0.455, 0.065, 0.071, 1),
           (0.495, 0.066, 0.072, 1), (0.54, 0.068, 0.074, 1), (0.66, 0.074, 0.081, 1), (0.78, 0.079, 0.087, 1), (0.86, 0.080, 0.088, 1), (0.915, 0.066, 0.072, 1), (0.945, 0.035, 0.040, 1)]
    trousers.rings([oval(sx * 0.088, 0.002, z, rx, d, d, 14) for z, rx, d, _ in leg], 'trousers', w, [r[-1] for r in leg])

# ---------- shoes ----------
shoes = Part('shoes')
for side, sx in (('L', 1), ('R', -1)):
    profile = [  # y, half width, height, underside
        (0.066, 0.018, 0.062, 0.020), (0.060, 0.034, 0.088, 0.004), (0.035, 0.044, 0.104, 0), (0.0, 0.046, 0.108, 0), (-0.045, 0.047, 0.092, 0), (-0.085, 0.050, 0.075, 0),
        (-0.12, 0.052, 0.064, 0), (-0.155, 0.051, 0.057, 0), (-0.19, 0.044, 0.048, 0.003), (-0.212, 0.028, 0.038, 0.010), (-0.220, 0.012, 0.030, 0.016)]
    rings, tints = [], []
    for y, hw, top, low in profile:
        r = []
        for k in range(12):
            a = 2 * math.pi * k / 12
            c, s = math.cos(a), math.sin(a)
            z = low if s < -0.6 else mix(low, min(top, low + 0.03), 0.5 + 0.8 * s) if s < 0 else mix(min(top, low + 0.03), top, s)
            r.append(Vector((sx * 0.088 + hw * math.copysign(abs(c) ** 0.8, c), y, z)))
        rings.append(r)
    w = lambda p, s=side: {'foot' + s: ss(-0.145, -0.095, p[1]), 'toe' + s: 1 - ss(-0.145, -0.095, p[1])}
    shoes.rings(rings, 'shoes', w)
for i, p in enumerate(shoes.v): shoes.t[i] = 0.72 if p.z < 0.024 else 1.0

# ---------- head and hands ----------
body = Part('body')
HC, HR = Vector((0, 0, 1.600)), Vector((0.098, 0.112, 0.135))


def head_point(d, lift=0.0):
    """Point on the head in direction d: an egg with a narrower jaw and a flatter face."""
    p = Vector((d.x * (HR.x + lift), d.y * (HR.y + lift), d.z * (HR.z + lift)))
    low = max(0.0, -d.z)
    p.x *= 1 - 0.30 * low ** 1.4
    if d.y > 0: p.y *= 1 - 0.32 * low ** 1.2
    else: p.y *= 1 - 0.05 * low
    return HC + p


def sphere_dir(k, n, dz):
    a = 2 * math.pi * k / n
    r = math.sqrt(max(0, 1 - dz * dz))
    return Vector((math.cos(a) * r, math.sin(a) * r, dz))


def face_y(x, z):  # front of the face at (x, z)
    d = Vector((x / HR.x, 0, (z - HC.z) / HR.z))
    low = max(0.0, -d.z)
    d.x /= 1 - 0.30 * low ** 1.4
    d.y = -math.sqrt(max(0, 1 - d.x ** 2 - d.z ** 2))
    return head_point(d).y


N = 20
body.rings([[head_point(sphere_dir(k, N, math.sin(-math.pi / 2 + math.pi * i / 14))) for k in range(N)] for i in range(1, 14)], 'skin', 'head')
body.rings([oval(0, 0.008, z, r, r, r, 12) for z, r in ((1.40, 0.052), (1.44, 0.049), (1.48, 0.050), (1.53, 0.054))], 'skin', chain('neck', (1.485, 0.03), 'head'), [0.9, 0.9, 0.9, 0.9])
body.blob((0, face_y(0, 1.560) - 0.004, 1.562), (0.013, 0.015, 0.015), 'skin', 'head', 8, 6)
for side, sx in (('L', 1), ('R', -1)):
    body.blob((sx * 0.099, 0.010, 1.585), (0.013, 0.021, 0.031), 'skin', 'head', 8, 6, tint=0.92)
    # mitten hand with a thumb, slightly large
    body.blob((sx * 0.217, -0.003, 0.812), (0.025, 0.038, 0.062), 'skin', 'hand' + side, 10, 8, 2.3)
    body.blob((sx * 0.205, -0.034, 0.828), (0.014, 0.015, 0.034), 'skin', 'hand' + side, 8, 6)

# ---------- natural hairline, shared by the hairstyles ----------
LINE = [(0.0, 0.50), (0.2, 0.44), (0.33, 0.30), (0.40, -0.10), (0.47, -0.06), (0.53, 0.02), (0.60, -0.28), (0.75, -0.46), (1.0, -0.50)]  # (front 0 .. back 1, height)


def hairline(a):
    for (a0, h0), (a1, h1) in zip(LINE, LINE[1:]):
        if a <= a1: return mix(h0, h1, ss(a0, a1, a))
    return LINE[-1][1]


# ---------- wardrobe ----------
# Everything below is optional: js/game/avatar.js picks meshes by name. No underscores in names, because the
# loader adds _1, _2 to the pieces of a mesh with several color slots.
EXTRAS = []
FLAT = set()  # parts without baked shading, so eye whites and glints stay clean


def extra(name, flat=False):
    p = Part(name)
    EXTRAS.append(p)
    if flat: FLAT.add(name)
    return p


HAIR_W = chain('chest', (1.40, 0.07), 'head')  # long hair follows the head at the top and the back lower down
hoodie_bvh = BVHTree.FromPolygons(hoodie.v, hoodie.f)
wobble = lambda i, k=1.0: math.sin(i * 12.9898 + k * 78.233)  # repeatable stand-in for random, -1..1


def clear_of_hoodie(p, lift):
    """Moves a point that is inside or too close to the hoodie out to `lift` from it."""
    p = Vector(p)
    for _ in range(4):
        hit, n, _, dist = hoodie_bvh.find_nearest(p)
        if hit is None or p.z > 1.50: break
        side = (p - hit).dot(n)
        if side > 0 and dist >= lift: break
        p = hit + n * (lift + 0.001)
    return p


def curve(points, n):
    """n + 1 points along a Catmull-Rom spline."""
    P = [Vector(p) for p in points]
    P = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]
    out = []
    for i in range(n + 1):
        t = i / n * (len(P) - 3)
        k = min(int(t), len(P) - 4); t -= k
        a, b, c, d = P[k:k + 4]
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out


def lock(part, points, widths, slot='hair', weight='head', flat=0.6, n=10, sides=7, bumps=0, lift=None, tint=(1.0, 1.0)):
    """A strand of hair: an oval tube along a curve, `flat` times as deep as wide, facing away from the head.
    bumps > 0 pinches it that many times, like a braid. lift keeps it that far off the hoodie."""
    pts = curve(points, n)
    if lift is not None: pts = [clear_of_hoodie(p, lift) for p in pts]
    rings, tints = [], []
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, n)] - pts[max(i - 1, 0)]).normalized()
        out = p - Vector((0, 0.01, min(p.z, 1.60)))
        a = out.cross(t)
        a = a.normalized() if a.length > 1e-4 else Vector((1, 0, 0))
        b = t.cross(a)
        u = i / n
        x = u * (len(widths) - 1); k = min(int(x), len(widths) - 2)
        w = max(0.0008, mix(widths[k], widths[k + 1], x - k))
        if bumps: w *= 0.72 + 0.36 * abs(math.sin(math.pi * bumps * u))
        rings.append([p + a * w * math.cos(q) + b * w * flat * math.sin(q) for q in [2 * math.pi * j / sides for j in range(sides)]])
        tints.append(mix(tint[0], tint[1], u) * (0.86 + 0.14 * abs(math.sin(math.pi * bumps * u)) if bumps else 1))
    part.rings(rings, slot, weight, tints)


def cap(part, slot='hair', line=None, lift=0.017, clump=0.0035, freq=6, rim=8, fringe=0.0, noise=None, rows=9, n=28, crown=0.012):
    """Hair (or a hat) lying on the skull, from the crown to the height line(front, u), then tucked under.
    front runs from 0 at the forehead to 1 at the nape, like LINE; u is the horizontal direction."""
    line = line or (lambda front, u: hairline(front))
    rings, tints = [], []
    for i in range(rows + 1):
        s = 1 - i / rows
        r = []
        for k in range(n):
            u = sphere_dir(k, n, 0)
            front = 0.5 + 0.5 * u.y
            polar = mix(0.10, math.acos(max(-0.99, min(0.99, line(front, u)))), s)
            d = Vector((u.x * math.sin(polar), u.y * math.sin(polar), math.cos(polar)))
            thick = lift + crown * max(0, d.z) + fringe * (1 - ss(0.1, 0.5, front)) * ss(0.3, 0.85, s)
            thick += clump * math.sin(freq * math.atan2(u.y, u.x) + 5 * s) * ss(0.15, 0.6, s)
            if noise: thick += noise(d)
            r.append(head_point(d, thick * math.sqrt(max(0, 1 - s ** rim)) + (0.004 if s == 1 else 0)))
        rings.append(r); tints.append(mix(1.0, 0.8, s ** 3))
    under = [HC + (p - HC) * 0.90 for p in rings[0]]
    part.rings([under] + rings, slot, 'head', [0.6] + tints, cap=(False, True))


def curtain(part, bottom, spread=1.75, wave=0.0, slot='hair', top=1.66, thick=0.016, flare=0.0, cols=22, rows=14, jag=0.0):
    """Hair hanging around the back of the head: bottom(q) is the height it reaches, q = 0 at the back .. 1 beside the face."""
    outer, inner = [], []
    for j in range(rows + 1):
        t = j / rows
        ro, ri = [], []
        for i in range(cols + 1):
            q = 2 * i / cols - 1
            a = q * spread
            z = mix(top, bottom(abs(q)) - jag * (i % 2), t)
            low = 1 - ss(1.42, 1.56, z)
            rx, ry = mix(0.119, 0.117, low) + flare * t, mix(0.132, 0.142, low) + flare * t
            s, c = math.sin(a), math.cos(a)
            p = Vector((rx * s, 0.004 + ry * math.copysign(abs(c) ** mix(1.0, 0.6, low), c), z))
            out = Vector((s, c, 0)).normalized()
            p += out * (wave * math.sin(t * 13 + 1.2 * math.cos(3 * a)) * ss(0.1, 0.5, t) + 0.0035 * math.sin(a * 9 + 2 * t))
            if z < 1.50: p = clear_of_hoodie(p, thick + 0.006)
            taper = math.sqrt(max(0.05, 1 - t ** 6)) * math.sqrt(max(0.1, 1 - abs(q) ** 8))
            ro.append(p); ri.append(p - out * thick * taper)
        outer.append(ro); inner.append(ri)
    loop = lambda j: outer[j] + inner[j][::-1]  # one closed ring per height, counterclockwise from below
    part.rings([loop(j) for j in range(rows + 1)], slot, HAIR_W, [mix(1.0, 0.86, j / rows) for j in range(rows + 1)])


def curls(part, spots, slot='hair', weight='head', sides=8):
    for i, (p, r) in enumerate(spots):
        part.blob(p, (r, r * 0.95, r * 0.92), slot, weight, sides, 6, tint=0.93 + 0.07 * wobble(i))


def on_head(az, height, lift=0.0):
    """Point on the skull: az in degrees, 0 = face, 90 = left ear, 180 = back; height -1 .. 1."""
    a = math.radians(az)
    r = math.sqrt(max(0, 1 - height * height))
    return head_point(Vector((math.sin(a) * r, -math.cos(a) * r, height)), lift)


def bangs(part, z=1.640, half=0.082, count=7, drop=0.0, lift=0.013, point=0.3, part_at=None):
    """Fringe: overlapping locks from the crown down over the forehead."""
    for i in range(count):
        q = 2 * i / (count - 1) - 1
        x = q * half
        lean = 0 if part_at is None else 0.02 * math.copysign(1, q - part_at)
        end = z - drop * q * q + 0.004 * wobble(i)
        edge = 1 if abs(x + lean) < 0.09 else 0.09 / abs(x + lean)
        tip = Vector(((x + lean) * edge, 0, end)); tip.y = face_y(tip.x, max(end, 1.50)) - lift
        mid = Vector((x * 0.92, 0, 1.690)); mid.y = face_y(mid.x, 1.690) - lift - 0.008
        w = half / count * 1.75
        lock(part, [on_head(x * 500, 0.93, 0.012), mid, tip], [w * 0.7, w, w * 0.95, w * point], flat=0.45, n=7)


def side_locks(part, points, widths, **kw):
    """The same strand on both sides of the face."""
    for sx in (1, -1): lock(part, [(sx * x, y, z) for x, y, z in points], widths, **kw)


FULL = lambda front, u: hairline(front)
SIDES = lambda front, u: hairline(front) - 0.02
TOP = lambda front, u: mix(0.50, 0.42, ss(0, 0.5, front)) - 0.16 * ss(0.5, 1, front)  # only the top, for fades
PARTED = lambda front, u: hairline(front) + 0.10 * math.exp(-(u.x / 0.22) ** 2) * (1 - ss(0.0, 0.3, front))
SLICK = lambda front, u: hairline(front) + 0.03

# --- short ---
cap(extra('hairBuzz'), 'buzz', lift=0.004, clump=0, crown=0.002)

h = extra('hairClassic')  # swept to one side
cap(h, line=lambda front, u: hairline(front) + 0.05 * u.x * (1 - ss(0, 0.35, front)), fringe=0.010)

h = extra('hairCrop')
cap(h, 'fade', SIDES, lift=0.006, clump=0, crown=0.0)
cap(h, line=TOP, lift=0.018, clump=0.003, freq=9)
for i in range(34):  # short tousled tufts, all pushed forward
    az, hgt = i * 137.5 % 360, 0.56 + 0.42 * ((i * 0.618) % 1)
    p = on_head(az, hgt, 0.018)
    d = Vector((0.35 * wobble(i), -0.75, 0.35 + 0.25 * wobble(i, 2))).normalized()
    lock(h, [p, p + d * 0.022, p + d * 0.042 - Vector((0, 0, 0.006))], [0.014, 0.012, 0.002], n=4, sides=5)

h = extra('hairSidePart')
cap(h, 'fade', SIDES, lift=0.006, clump=0, crown=0.0)
cap(h, line=lambda front, u: TOP(front, u) + 0.05 * u.x * (1 - ss(0, 0.5, front)), lift=0.022, clump=0.002, crown=0.010)
for i in range(7):  # combed over from the parting on the left
    y = mix(-0.085, 0.055, i / 6)
    g = 1 - 0.35 * i / 6
    lock(h, [(0.052, y * 0.8, 1.716 - 0.02 * abs(i - 2) / 4), (0.010, y - 0.012, 1.758 + 0.006 * g), (-0.050, y - 0.010, 1.744), (-0.094, y + 0.006, 1.690)],
         [0.010, 0.021, 0.021, 0.006], flat=0.6, n=8)

h = extra('hairCurtains')  # parted in the middle, falling past the brows on both sides
cap(h, line=lambda front, u: PARTED(front, u) + 0.05 * (1 - ss(0.4, 0.6, front)), lift=0.018)
for i in range(4):
    side_locks(h, [(0.006, -0.070 + 0.016 * i, 1.742 + 0.004 * i), (0.046 + 0.006 * i, -0.112 + 0.016 * i, 1.722), (0.084 + 0.004 * i, -0.088 + 0.018 * i, 1.665), (0.104 + 0.001 * i, -0.052 + 0.018 * i, 1.612 - 0.006 * i)],
               [0.009, 0.019, 0.019, 0.003], flat=0.5, n=9)

# --- long ---
LONG = lambda q: mix(1.17, 1.44, ss(0.45, 0.72, q))
FRONT_LOCK = [(0.070, -0.075, 1.710), (0.103, -0.060, 1.630), (0.106, -0.062, 1.530), (0.094, -0.090, 1.430), (0.080, -0.125, 1.340), (0.076, -0.130, 1.270)]

h = extra('hairLong')
cap(h, line=PARTED, lift=0.017, clump=0.002)
curtain(h, LONG)
side_locks(h, FRONT_LOCK, [0.012, 0.024, 0.024, 0.024, 0.020, 0.005], weight=HAIR_W, flat=0.42, n=14, lift=0.012)
side_locks(h, [(0.004, -0.085, 1.738), (0.050, -0.112, 1.708), (0.090, -0.080, 1.650), (0.104, -0.050, 1.570)], [0.008, 0.018, 0.018, 0.010], flat=0.45)

h = extra('hairBangs')  # long and straight with a blunt fringe
cap(h, lift=0.017, clump=0.002)
curtain(h, LONG)
bangs(h, 1.642, point=0.8)
side_locks(h, [(0.082, -0.070, 1.700), (0.104, -0.062, 1.620), (0.102, -0.066, 1.540), (0.096, -0.072, 1.478)], [0.012, 0.021, 0.021, 0.017], flat=0.42)

h = extra('hairWaves')
cap(h, line=lambda front, u: hairline(front) + 0.07 * u.x * (1 - ss(0, 0.35, front)), lift=0.021, fringe=0.006)
curtain(h, lambda q: mix(1.21, 1.43, ss(0.5, 0.78, q)), wave=0.009, thick=0.022, flare=0.012)
for sx in (1, -1):
    pts = [(sx * (x + 0.010 * math.sin(i * 1.9)), y - 0.004, z) for i, (x, y, z) in enumerate(curve(FRONT_LOCK, 9))]
    lock(h, pts, [0.012, 0.026, 0.028, 0.028, 0.025, 0.006], weight=HAIR_W, flat=0.55, n=20, lift=0.015)
for i in range(3):  # big side-swept fringe
    lock(h, [(0.050, -0.060 + 0.018 * i, 1.735), (0.000, -0.118 + 0.016 * i, 1.722 + 0.006 * i), (-0.060, -0.110 + 0.02 * i, 1.680), (-0.102, -0.062 + 0.02 * i, 1.610)], [0.010, 0.023, 0.023, 0.006], flat=0.5)

h = extra('hairBob')
cap(h, lift=0.019, clump=0.002)
curtain(h, lambda q: mix(1.475, 1.492, q), spread=2.02, thick=0.020, flare=0.010, rows=9)
bangs(h, 1.645, point=0.8)

h = extra('hairWolf')  # shaggy layers, longer at the nape
cap(h, lift=0.022, clump=0.005, freq=9)
for ring, (hgt, count, low, w) in enumerate([(0.62, 13, 1.585, 0.021), (0.35, 15, 1.505, 0.021), (0.10, 13, 1.415, 0.019)]):
    for i in range(count):
        az = 58 + (244 / (count - 1)) * i
        a = math.radians(az)
        out = Vector((math.sin(a), -math.cos(a), 0))
        end = low + 0.014 * wobble(i, ring)
        p0, p1 = on_head(az, hgt, 0.014), on_head(az, hgt - 0.42, 0.028)
        lock(h, [p0, p1, Vector((p1.x * 0.98, p1.y * 0.98 + 0.002, mix(p1.z, end, 0.6))), Vector((0, 0.004, end)) + out * (0.128 - 0.006 * ring)],
             [0.012, w, w * 0.8, 0.002], weight=HAIR_W, flat=0.5, n=8, sides=6, lift=0.008)
bangs(h, 1.638, count=6, drop=0.010, point=0.12)

# --- curly, coily, braided ---
def coils(size, freq):
    return lambda d: size * (math.sin(freq * d.x + 1) * math.sin(freq * d.y) * math.sin(freq * d.z + 2) + 0.5 * math.sin(freq * 1.7 * (d.x + d.z)) * math.sin(freq * 1.9 * d.y))


h = extra('hairAfro')
cap(h, line=lambda front, u: hairline(front) - 0.10 * ss(0.3, 0.5, front) * (1 - ss(0.6, 0.8, front)), lift=0.074, crown=0.006, clump=0, rim=5, noise=coils(0.010, 15), rows=16, n=44)

h = extra('hairCurlyTop')
cap(h, 'fade', SIDES, lift=0.006, clump=0, crown=0.0)
cap(h, line=TOP, lift=0.016, clump=0)
spots = []
for i in range(46):
    hgt = 0.42 + 0.56 * ((i + 0.5) / 46)
    spots.append((on_head(i * 137.5 % 360, hgt, 0.022 + 0.008 * wobble(i)), 0.021 + 0.004 * wobble(i, 3)))
for i in range(6):
    x = mix(-0.058, 0.058, i / 5)
    spots.append((Vector((x, face_y(x, 1.672) - 0.012, 1.672 + 0.007 * wobble(i, 5))), 0.017))
curls(h, spots)

h = extra('hairBraids')  # box braids to the chest
cap(h, line=PARTED, lift=0.010, clump=0.003, freq=14, crown=0.006)
for i in range(17):
    q = i / 16 * 2 - 1
    az = 180 + q * 106
    a = math.radians(az)
    out = Vector((math.sin(a), -math.cos(a), 0))
    end = mix(1.18, 1.36, ss(0.5, 0.75, abs(q)))
    x = min(1, 0.108 / max(0.001, abs(out.x * 0.13))) * out.x * 0.13
    lock(h, [on_head(az, 0.72, 0.008), on_head(az, 0.2, 0.014), Vector((x, 0.004 + out.y * 0.134, 1.50)), Vector((x, 0.004 + out.y * 0.15, 1.40)), Vector((x, 0.004 + out.y * 0.15, end))],
         [0.009, 0.0105, 0.0105, 0.010, 0.005], weight=HAIR_W, flat=0.9, n=30, sides=6, bumps=11, lift=0.011)
for k in range(3):
    side_locks(h, [(0.006 + 0.008 * k, -0.070 + 0.022 * k, 1.740), (0.062 + 0.006 * k, -0.100 + 0.022 * k, 1.705), (0.101 + 0.003 * k, -0.068 + 0.022 * k, 1.620), (0.105, -0.075 + 0.025 * k, 1.50), (0.090, -0.12 + 0.025 * k, 1.38), (0.082 + 0.012 * k, -0.13, 1.25 + 0.02 * k)],
               [0.009, 0.0105, 0.0105, 0.010, 0.005], weight=HAIR_W, flat=0.9, n=34, sides=6, bumps=13, lift=0.011)

h = extra('hairLocs')  # short twists falling every way
cap(h, lift=0.014, clump=0.004, freq=11)
for i in range(52):
    hgt = 0.95 - 0.80 * (i + 0.5) / 52
    az = i * 137.5 % 360
    front = abs((az + 180) % 360 - 180) < 62
    if front and hgt < 0.55: continue
    p = on_head(az, hgt, 0.012)
    out = (p - HC); out.z = 0; out = out.normalized() if out.length > 0.001 else Vector((0, -1, 0))
    fall = 0.060 if front else 0.092
    lock(h, [p, p + out * 0.026 + Vector((0, 0, 0.012)), p + out * 0.038 - Vector((0.004 * wobble(i), 0, fall * 0.5)), p + out * 0.034 - Vector((0.012 * wobble(i), 0, fall))],
         [0.009, 0.0105, 0.010, 0.006], flat=0.95, n=12, sides=6, bumps=5)

h = extra('hairPuffs')
cap(h, line=PARTED, lift=0.009, clump=0.002, freq=16, crown=0.003)
for sx in (1, -1):
    c = Vector((sx * 0.098, 0.018, 1.742))
    h.blob(c, (0.056, 0.056, 0.054), 'hair', 'head', 16, 10)
    curls(h, [(c + Vector((math.cos(i * 2.4) * math.sqrt(1 - z * z), math.sin(i * 2.4) * math.sqrt(1 - z * z), z)) * 0.047, 0.021) for i, z in enumerate([1 - (2 * k + 1) / 26 for k in range(26)])])
    h.blob(c - Vector((sx * 0.030, 0.006, 0.034)), (0.026, 0.026, 0.020), 'tie', 'head', 12, 6)

# --- tied up, covered ---
def scrunchie(part, c, r): part.blob(c, (r, r, r * 0.62), 'tie', 'head', 12, 6)


h = extra('hairPony')
cap(h, line=SLICK, lift=0.013, clump=0.002, freq=14)
scrunchie(h, (0, 0.092, 1.716), 0.027)
lock(h, [(0, 0.086, 1.712), (0, 0.150, 1.752), (0, 0.196, 1.690), (0, 0.204, 1.580), (0.006, 0.206, 1.480), (0.014, 0.220, 1.395)], [0.018, 0.040, 0.047, 0.044, 0.034, 0.004], flat=0.72, n=18, sides=12)
side_locks(h, [(0.060, -0.084, 1.700), (0.092, -0.080, 1.655), (0.100, -0.070, 1.590), (0.095, -0.072, 1.530)], [0.006, 0.010, 0.009, 0.002], flat=0.5)

h = extra('hairBun')  # messy bun with loose strands
cap(h, line=SLICK, lift=0.015, clump=0.004, freq=11)
c = Vector((0, 0.040, 1.782))
h.blob(c, (0.050, 0.048, 0.040), 'hair', 'head', 14, 8)
for i in range(9):
    a = i * 2.4
    r = Vector((math.cos(a), math.sin(a), 0))
    s = Vector((-r.y, r.x, 0))
    k = 0.014 * wobble(i)
    lock(h, [c + r * 0.030 - s * 0.034 + Vector((0, 0, k)), c + r * 0.052 + Vector((0, 0, k + 0.014)), c + r * 0.034 + s * 0.036 + Vector((0, 0, k)), c + r * 0.034 + s * 0.050 + Vector((0, 0, k + 0.016))], [0.010, 0.017, 0.013, 0.002], n=7, sides=6)
scrunchie(h, (0, 0.034, 1.744), 0.036)
side_locks(h, [(0.050, -0.094, 1.702), (0.086, -0.092, 1.655), (0.100, -0.072, 1.580), (0.092, -0.078, 1.505)], [0.007, 0.012, 0.010, 0.002], flat=0.5)

h = extra('hairSpaceBuns')
cap(h, line=PARTED, lift=0.014, clump=0.002)
for sx in (1, -1):
    c = Vector((sx * 0.076, 0.012, 1.756))
    for i, (r, up) in enumerate(((0.042, 0), (0.032, 0.020), (0.019, 0.036))):  # coiled up like a snail
        n = Vector((sx * 0.6, 0, 0.8))
        h.blob(c + n * up, (r, r, r * 0.62), 'hair', 'head', 14, 7, tint=1 - 0.05 * i)
    h.blob(c - Vector((sx * 0.6, 0, 0.8)) * 0.016, (0.034, 0.034, 0.018), 'tie', 'head', 12, 6)
bangs(h, 1.655, half=0.074, count=6, drop=0.018, part_at=0, point=0.15)
side_locks(h, [(0.078, -0.072, 1.690), (0.102, -0.064, 1.620), (0.102, -0.066, 1.540), (0.090, -0.080, 1.480)], [0.008, 0.014, 0.012, 0.002], flat=0.5)

h = extra('hairPigtails')
cap(h, line=PARTED, lift=0.015, clump=0.002)
for sx in (1, -1):
    scrunchie(h, (sx * 0.106, 0.026, 1.690), 0.022)
    lock(h, [(sx * 0.100, 0.024, 1.690), (sx * 0.150, 0.026, 1.712), (sx * 0.180, 0.022, 1.640), (sx * 0.176, 0.010, 1.545), (sx * 0.160, -0.004, 1.455)], [0.015, 0.032, 0.038, 0.034, 0.003], flat=0.8, n=16, sides=11)
bangs(h, 1.650, half=0.078, count=7, drop=0.012, point=0.35)

h = extra('hairHijab')
rings, tints, n = [], [], 32
for i in range(15):  # from the edge around the face, back over the head
    t = i / 14
    r = []
    for k in range(n):
        a = -2 * math.pi * k / n
        dx, dz = 0.80 * math.cos(a), (0.62 if math.sin(a) > 0 else 0.90) * math.sin(a)
        start, ang = math.asin(min(0.985, math.hypot(dx, dz))), math.atan2(dz, dx)
        al = mix(start, math.pi - 0.05, t)
        d = Vector((math.sin(al) * math.cos(ang), -math.cos(al), math.sin(al) * math.sin(ang)))
        fold = 0.0022 * math.sin(26 * t + 2 * math.sin(ang)) * ss(0.05, 0.3, t)
        r.append(head_point(d, 0.004 + 0.017 * math.sqrt(1 - (1 - min(1, t / 0.18)) ** 2) + fold))
    rings.append(r); tints.append(mix(0.82, 1.0, ss(0, 0.2, t)))
h.rings([[HC + (p - HC) * 0.93 for p in rings[0]]] + rings, 'scarf', 'head', [0.7] + tints, cap=(False, True))
drape = []
for j, (z, rx_, f, b) in enumerate([(1.300, 0.172, 0.128, 0.120), (1.335, 0.180, 0.126, 0.124), (1.375, 0.176, 0.116, 0.122), (1.415, 0.150, 0.108, 0.122), (1.445, 0.118, 0.100, 0.120), (1.475, 0.098, 0.094, 0.112), (1.510, 0.092, 0.086, 0.104), (1.540, 0.086, 0.070, 0.095)]):
    r = []
    for k, p in enumerate(oval(0, 0.006, z, rx_, f, b, 36, 2.2)):
        w = 0.0035 * math.sin(k * 1.4 + j * 0.8)
        o = Vector((p.x, p.y, 0)).normalized()
        p = p + o * w
        if j < 2: p.z += 0.035 * abs(p.x) / 0.18  # hem rises toward the shoulders
        r.append(clear_of_hoodie(p, 0.010 + w) if z < 1.47 else p)
    drape.append(r)
h.rings(drape, 'scarf', HAIR_W, [0.85, 0.95, 1, 1, 0.97, 0.94, 0.88, 0.8], cap=(False, False))
for k, (z0, z1) in enumerate(((1.500, 1.430), (1.478, 1.398))):  # folds wrapped across the front
    lock(h, [(0.092, 0.010, z0 + 0.012), (0.066, -0.080, z0 - 0.012), (0.0, -0.112 - 0.006 * k, mix(z0, z1, 0.55)), (-0.080, -0.090, z1 + 0.004), (-0.120, -0.010, z1 + 0.012)], [0.010, 0.017, 0.018, 0.017, 0.008], 'scarf', HAIR_W, flat=0.6, n=14, lift=0.010)


# ---------- faces: thin shapes laid on the skin ----------
def decal(part, cx, cz, outline, slot, weight='head', lift=0.002, tint=None, rows=3):
    """Fills an outline (points around the center, counterclockwise as the viewer sees it, +x = viewer's right) following the face."""
    tint = tint or (lambda x, z, r: 1.0)
    at = lambda x, z: Vector((x, face_y(x, z) - lift, z))
    ids = [part.vert(at(cx, cz), tint(0, 0, 0), weight)]
    for i in range(1, rows + 1):
        r = i / rows
        ids.append([part.vert(at(cx + x * r, cz + z * r), tint(x * r, z * r, r), weight) for x, z in outline])
    m = len(outline)
    for k in range(m):
        part.face((ids[0], ids[1][k], ids[1][(k + 1) % m]), slot)
        for a, b in zip(ids[1:], ids[2:]): part.face((a[k], b[k], b[(k + 1) % m], a[(k + 1) % m]), slot)


def disc(rx_, rz_, n=16, top=9, power=2.0):
    """Ellipse outline; everything above `top` is cut flat, like an eyelid."""
    e = 2 / power
    f = lambda v: math.copysign(abs(v) ** e, v)
    return [(rx_ * f(math.cos(2 * math.pi * k / n)), min(top, rz_ * f(math.sin(2 * math.pi * k / n)))) for k in range(n)]


def stroke(part, points, widths, slot, weight='head', lift=0.003, n=10, tint=1.0):
    """A drawn line on the face through (x, z) points, slightly domed. Runs toward +x or -x."""
    pts = curve([(x, 0, z) for x, z in points], n)
    rows = []
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, n)] - pts[max(i - 1, 0)]).normalized()
        s = Vector((-t.z, 0, t.x))
        x = i / n * (len(widths) - 1); k = min(int(x), len(widths) - 2)
        w = max(0.0004, mix(widths[k], widths[k + 1], x - k))
        row = []
        for q, up in ((-1, 0), (0, 0.0022), (1, 0)):
            v = p + s * w * q
            row.append(part.vert(Vector((v.x, face_y(v.x, v.z) - lift - up, v.z)), tint, weight))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for q in range(2): part.face((a[q], b[q], b[q + 1], a[q + 1]), slot)


EYE_Z = 1.592
star = [(r * math.cos(a), r * math.sin(a)) for k in range(10) for r, a in [((0.0205, 0.0095)[k % 2], math.pi / 2 + k * math.pi / 5)]]
heart = [(0.00125 * 16 * math.sin(a) ** 3, 0.00125 * (13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a) + 2)) for a in [-2 * math.pi * k / 24 for k in range(24)]]
for side, sx in (('L', 1), ('R', -1)):
    # simple dots, the default
    e = extra('eyesDots' + side, True)
    e.blob((sx * 0.039, face_y(0.039, EYE_Z) - 0.001, EYE_Z), (0.0135, 0.008, 0.022), 'eyes', 'eyes', 12, 8)

    # big and shiny
    e, X = extra('eyesShiny' + side, True), sx * 0.043
    decal(e, X, EYE_Z, disc(0.0245, 0.0290), 'white', 'eyes', 0.0015)
    decal(e, X - sx * 0.001, EYE_Z - 0.001, disc(0.0195, 0.0265), 'eyes', 'eyes', 0.0030, lambda x, z, r: (0.62 if z > 0 else 1.0 + 0.5 * -z / 0.0265) * (0.72 if r > 0.95 else 1))
    decal(e, X - sx * 0.001, EYE_Z + 0.001, disc(0.0105, 0.0160), 'dark', 'eyes', 0.0042)
    decal(e, X + 0.0075, EYE_Z + 0.0115, disc(0.0068, 0.0078, 10), 'white', 'eyes', 0.0056, rows=1)
    decal(e, X - 0.0080, EYE_Z - 0.0120, disc(0.0036, 0.0040, 8), 'white', 'eyes', 0.0056, rows=1)
    stroke(e, [(X - sx * 0.0235, EYE_Z + 0.010), (X - sx * 0.013, EYE_Z + 0.0265), (X + sx * 0.006, EYE_Z + 0.0295), (X + sx * 0.0225, EYE_Z + 0.017), (X + sx * 0.0275, EYE_Z + 0.008)], [0.0010, 0.0028, 0.0036, 0.0036, 0.0008], 'dark', 'eyes', 0.0045)

    # cool, half-lidded
    e, X = extra('eyesCool' + side, True), sx * 0.041
    lid = 0.0065
    decal(e, X, EYE_Z - 0.002, disc(0.0225, 0.0175, 20, lid), 'white', 'eyes', 0.0015)
    decal(e, X, EYE_Z - 0.002, disc(0.0120, 0.0160, 20, lid), 'eyes', 'eyes', 0.0030, lambda x, z, r: 0.7 if z > 0 else 1.1)
    decal(e, X, EYE_Z - 0.001, disc(0.0062, 0.0085, 16, lid), 'dark', 'eyes', 0.0042)
    decal(e, X + 0.0045, EYE_Z + 0.0005, disc(0.0028, 0.0028, 8), 'white', 'eyes', 0.0056, rows=1)
    stroke(e, [(X - sx * 0.0225, EYE_Z + 0.0025), (X - sx * 0.010, EYE_Z + 0.0055), (X + sx * 0.010, EYE_Z + 0.0060), (X + sx * 0.0275, EYE_Z + 0.0065)], [0.0014, 0.0030, 0.0036, 0.0010], 'dark', 'eyes', 0.0045)

    # shapes some expressions use instead
    X = sx * 0.041
    stroke(extra('eyesHappy' + side, True), [(X - 0.0190, EYE_Z - 0.007), (X - 0.0105, EYE_Z + 0.006), (X, EYE_Z + 0.010), (X + 0.0105, EYE_Z + 0.006), (X + 0.0190, EYE_Z - 0.007)], [0.0018, 0.0036, 0.0040, 0.0036, 0.0018], 'dark', 'eyes', n=14)
    stroke(extra('eyesSleepy' + side, True), [(X - 0.0190, EYE_Z + 0.002), (X - 0.0105, EYE_Z - 0.007), (X, EYE_Z - 0.010), (X + 0.0105, EYE_Z - 0.007), (X + 0.0190, EYE_Z + 0.002)], [0.0018, 0.0034, 0.0038, 0.0034, 0.0018], 'dark', 'eyes', n=14)
    e = extra('eyesStar' + side, True)
    decal(e, X, EYE_Z, [(x * 1.25, z * 1.25) for x, z in star], 'dark', 'eyes', 0.0015)
    decal(e, X, EYE_Z, star, 'gold', 'eyes', 0.0032)
    e = extra('eyesHeart' + side, True)
    decal(e, X, EYE_Z, [(x * 1.18, z * 1.18) for x, z in heart], 'dark', 'eyes', 0.0015)
    decal(e, X, EYE_Z, heart, 'heart', 'eyes', 0.0032)
    decal(e, X - 0.008, EYE_Z + 0.008, disc(0.0036, 0.0040, 8), 'white', 'eyes', 0.0045, rows=1)

    # lashes: three flicks from the outer corner of each eye shape
    for style, x, z in (('Dots', 0.0480, 0.0120), ('Big', 0.0640, 0.0160), ('Cool', 0.0620, 0.0060), ('Closed', 0.0570, -0.0040)):
        l = extra('lash' + style + side, True)
        for a, size in ((62, 0.0085), (32, 0.0110), (4, 0.0095)):
            c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
            x0, z0 = x - 0.004 * s, EYE_Z + z + 0.005 * (s - 0.4)
            stroke(l, [(sx * x0, z0), (sx * (x0 + c * size * 0.6), z0 + s * size * 0.5), (sx * (x0 + c * size), z0 + s * size)], [0.0022, 0.0017, 0.0004], 'dark', 'eyes', 0.0040, n=4)

BROWS = {  # (x, height) from the nose outward, for the left and the right brow
    'Soft': [[(0.020, 1.634), (0.034, 1.641), (0.050, 1.641), (0.064, 1.633)]] * 2,
    'Raised': [[(0.020, 1.645), (0.034, 1.655), (0.050, 1.656), (0.064, 1.647)]] * 2,
    'Worried': [[(0.020, 1.648), (0.034, 1.646), (0.050, 1.639), (0.063, 1.629)]] * 2,
    'Bold': [[(0.016, 1.625), (0.032, 1.633), (0.050, 1.643), (0.066, 1.642)]] * 2,
    'Cocked': [[(0.020, 1.646), (0.034, 1.657), (0.050, 1.659), (0.064, 1.649)], [(0.018, 1.629), (0.034, 1.635), (0.050, 1.637), (0.065, 1.633)]],
}
for name, sides in BROWS.items():
    b = extra('brows' + name)
    for sx, pts in zip((1, -1), sides): stroke(b, [(sx * x, z) for x, z in pts], [0.0046, 0.0056, 0.0048, 0.0014], 'brow', lift=0.0035)

M = 1.527
stroke(extra('mouthSmile', True), [(-0.026, M + 0.008), (-0.013, M + 0.001), (0, M - 0.001), (0.013, M + 0.001), (0.026, M + 0.008)], [0.0018, 0.0034, 0.0040, 0.0034, 0.0018], 'mouth', n=12)
stroke(extra('mouthFlat', True), [(-0.017, M + 0.002), (0, M + 0.001), (0.017, M + 0.002)], [0.0018, 0.0034, 0.0018], 'mouth')
stroke(extra('mouthSmirk', True), [(-0.016, M), (0, M - 0.001), (0.014, M + 0.003), (0.026, M + 0.012)], [0.0016, 0.0034, 0.0036, 0.0018], 'mouth')
stroke(extra('mouthPout', True), [(-0.017, M - 0.005), (-0.008, M + 0.002), (0, M + 0.004), (0.008, M + 0.002), (0.017, M - 0.005)], [0.0016, 0.0034, 0.0038, 0.0034, 0.0016], 'mouth')
stroke(extra('mouthTiny', True), [(-0.009, M + 0.003), (0, M), (0.009, M + 0.003)], [0.0018, 0.0036, 0.0018], 'mouth')
c = extra('mouthCat', True)
for sx in (1, -1): stroke(c, [(0, M + 0.006), (sx * 0.004, M - 0.001), (sx * 0.011, M - 0.004), (sx * 0.018, M - 0.001), (sx * 0.022, M + 0.006)], [0.0026, 0.0030, 0.0032, 0.0030, 0.0014], 'mouth')
o = extra('mouthOh', True)
decal(o, 0, M - 0.002, disc(0.0115, 0.0145), 'mouth', lift=0.0015)
decal(o, 0, M - 0.002, disc(0.0085, 0.0112), 'mouthIn', lift=0.0030)
grin = lambda k: [(0.028 * k * math.cos(a), (0.0055 if math.sin(a) >= 0 else 0.0240) * k * math.sin(a)) for a in [2 * math.pi * j / 24 for j in range(24)]]
for name in ('mouthGrin', 'mouthTongue'):
    g = extra(name, True)
    decal(g, 0, M + 0.004, grin(1.12), 'mouth', lift=0.0015)
    decal(g, 0, M + 0.004, grin(0.95), 'mouthIn', lift=0.0030)
    decal(g, 0, M + 0.0045, [(x * 0.86, max(-0.0045, z)) for x, z in grin(0.95)], 'white', lift=0.0042)
    if name == 'mouthGrin': decal(g, 0, M - 0.0115, disc(0.0125, 0.0055), 'tongue', lift=0.0042)
    else:
        decal(g, 0.005, M - 0.0170, disc(0.0110, 0.0150, power=2.4), 'tongue', lift=0.0065)
        stroke(g, [(0.005, M - 0.010), (0.005, M - 0.022)], [0.0008, 0.0012], 'mouth', lift=0.0068, n=4)

b = extra('blush', True)  # the tint is how pink each point is
for sx in (1, -1): decal(b, sx * 0.061, 1.553, disc(0.0190, 0.0125), 'blush', lift=0.0012, tint=lambda x, z, r: 1 - r ** 1.5, rows=5)
f = extra('freckles', True)
for i, (x, z) in enumerate([(0.036, 1.560), (0.047, 1.567), (0.058, 1.559), (0.049, 1.551), (0.067, 1.566), (0.030, 1.569), (0.062, 1.549)]):
    for sx in (1, -1): decal(f, sx * (x + 0.002 * wobble(i, sx)), z + 0.002 * wobble(i, 3 * sx), disc(0.0023, 0.0021, 7), 'freckle', lift=0.0022, rows=1)
decal(extra('beautymark', True), 0.034, 1.534, disc(0.0030, 0.0030, 9), 'dark', lift=0.0022, rows=1)

s = extra('earStuds')
for sx in (1, -1): s.blob((sx * 0.1115, 0.004, 1.564), (0.005, 0.006, 0.006), 'gold', 'head', 8, 6)


def hoop(part, c, r, thick, slot, weight='head', n=18, a=Vector((0, 1, 0)), b=Vector((0, 0, 1)), bend=None):
    """Torus around c in the plane of a and b."""
    c, side = Vector(c), a.cross(b)
    rings = []
    for k in range(n):
        q = 2 * math.pi * k / n
        o = a * math.cos(q) + b * math.sin(q)
        rings.append([c + o * r + (o * math.cos(t) - side * math.sin(t)) * thick for t in [-2 * math.pi * j / 6 for j in range(6)]])
    if bend: rings = [[Vector(bend(p)) for p in r] for r in rings]
    part.rings(rings + [rings[0]], slot, weight, cap=(False, False))


s = extra('earHoops')
for sx in (1, -1): hoop(s, (sx * 0.112, 0.006, 1.545), 0.018, 0.0028, 'gold')


# ---------- glasses ----------
def wrap(p): return (p.x, p.y + 1.6 * p.x * p.x, p.z)  # the front curves back toward the temples


FRONT = face_y(0, EYE_Z) - 0.016


def glasses(name, outline, lens=None, thick=0.0028):
    """outline: points around one eye, relative to its center, for the left side."""
    g = extra(name, lens is None)
    for sx in (1, -1):
        c = Vector((sx * 0.043, FRONT, EYE_Z - 0.001))
        ring = [c + Vector((sx * x, 0, z)) for x, z in outline]
        if sx < 0: ring = ring[::-1]
        tubes = []
        for k, p in enumerate(ring):
            t = (ring[(k + 1) % len(ring)] - ring[k - 1]).normalized()
            o, y = t.cross(Vector((0, 1, 0))), Vector((0, 1, 0))
            tubes.append([Vector(wrap(p + (o * math.cos(q) + y * math.sin(q)) * thick)) for q in [-2 * math.pi * j / 6 for j in range(6)]])
        g.rings(tubes + [tubes[0]], 'frame', 'head', cap=(False, False))
        if lens:
            m = g.vert(wrap(c), 1.15, 'head')
            ids = [g.vert(wrap(p), mix(0.85, 1.3, (p.z - c.z + 0.03) / 0.06), 'head') for p in ring]
            for k in range(len(ids)): g.face((m, ids[k], ids[(k + 1) % len(ids)]), lens)
        x = max(p[0] for p in outline) + 0.043
        a = Vector(wrap(Vector((x, FRONT, EYE_Z + 0.006))))
        g.rings([[Vector((sx * q.x, q.y + dy, q.z + dz)) for dy, dz in ((0, -0.003), (0, 0.003), (0.004, 0.003), (0.004, -0.003))][::sx]
                 for q in (a, Vector((0.108, -0.050, EYE_Z + 0.006)), Vector((0.113, 0.012, EYE_Z + 0.004)))], 'frame', 'head')
    inner = 0.043 + min(p[0] for p in outline)
    g.rings([[Vector(wrap(Vector((x, FRONT - 0.001 + dy, EYE_Z + 0.004 + 0.003 * (1 - abs(x) / inner) + dz)))) for dy, dz in ((-0.002, -0.002), (-0.002, 0.002), (0.002, 0.002), (0.002, -0.002))][::-1] for x in (-inner, 0, inner)], 'frame', 'head')


glasses('glassesRound', disc(0.033, 0.033, 22))
glasses('glassesSquare', disc(0.034, 0.027, 24, power=5), thick=0.0036)
glasses('glassesSun', [(x * (1 + 6 * z), z) for x, z in disc(0.034, 0.026, 24, power=3.4)], 'lens', 0.0034)
glasses('glassesHeart', [(x * 1.65, z * 1.62) for x, z in heart[::-1]], 'pinklens', 0.0030)

# ---------- headwear ----------
# Hats sit on this tilted plane. avatar.js presses hair above it flat (same numbers there), so any hair fits.
HAT = lambda y: 1.637 - 0.20 * y


def hat_line(front, u, drop=0.0):
    y = u.y * 0.112
    return (HAT(y) - drop - HC.z) / HR.z


def hat_band(part, slot, lift, size, drop=0.0, n=30, tint=0.92):
    """Soft roll around the head, along the hat line."""
    rings = []
    for k in range(n):
        u = sphere_dir(-k, n, 0)
        h_ = hat_line(0, u, drop)
        r = math.sqrt(1 - h_ * h_)
        c, o = head_point(Vector((u.x * r, u.y * r, h_)), lift), Vector((u.x, u.y, 0))
        rings.append([c + o * size[0] * math.cos(t) + Vector((0, 0, size[1] * math.sin(t))) for t in [2 * math.pi * j / 8 for j in range(8)]])
    part.rings(rings + [rings[0]], slot, 'head', [tint] * (n + 1), cap=(False, False))


h = extra('hatBeanie')
cap(h, 'hat', hat_line, lift=0.024, clump=0.0012, freq=26, crown=0.016, n=52, rim=20)
hat_band(h, 'hat', 0.018, (0.012, 0.022), drop=-0.014)
curls(h, [(Vector((0, 0.004, 1.790)) + Vector((math.cos(i * 2.4) * math.sqrt(1 - z * z), math.sin(i * 2.4) * math.sqrt(1 - z * z), z)) * 0.016, 0.017) for i, z in enumerate((-0.8, -0.4, -0.1, 0.1, 0.4, 0.6, 0.9))], 'accent')


def brim(part, sy, reach, half, slot='hat', droop=0.012):
    """Curved peak of a cap toward the front (sy = 1) or the back (-1)."""
    top, low, cols = [], [], 12
    for j in range(5):
        t = j / 4
        a_, b_ = [], []
        for i in range(cols + 1):
            q = 2 * i / cols - 1
            x = q * half
            base = 0.126 * math.sqrt(max(0, 1 - (x / 0.115) ** 2))
            y = -sy * (base + t * reach * math.sqrt(max(0.0, 1 - q ** 4)))
            z = HAT(-0.112 * sy) + 0.004 - droop * t - 0.030 * q * q
            a_.append(Vector((x, y, z + 0.0035))); b_.append(Vector((x, y, z - 0.0035)))
        top.append(a_); low.append(b_)
    loops = [(a_ + b_[::-1]) for a_, b_ in zip(top, low)]
    part.rings(loops if sy < 0 else [r[::-1] for r in loops], slot, 'head', [0.9, 1, 1, 1, 0.92])


for name, sy in (('hatCap', 1), ('hatBackwards', -1)):
    h = extra(name)
    cap(h, 'hat', hat_line, lift=0.021, clump=0, crown=0.012, rim=26, n=32)
    brim(h, sy, 0.082, 0.092)
    h.blob((0, 0, 1.770), (0.009, 0.009, 0.005), 'accent', 'head', 8, 6)
    if sy > 0:  # small round badge
        y = head_point(Vector((0, -math.sqrt(1 - 0.72 ** 2), 0.72)), 0.024)
        h.blob(y, (0.021, 0.006, 0.019), 'accent', 'head', 14, 6)

h = extra('hatBucket')
cap(h, 'hat', hat_line, lift=0.022, clump=0, crown=0.010, rim=26, n=32)
rings = []
for lift, drop in ((0.016, -0.010), (0.026, -0.006), (0.044, 0.010), (0.066, 0.026), (0.066, 0.031), (0.042, 0.016), (0.016, 0.000)):
    r = []
    for k in range(32):
        u = sphere_dir(k, 32, 0)
        r.append(Vector((u.x * (0.098 + lift), u.y * (0.112 + lift), HAT(u.y * 0.112) - drop)))
    rings.append(r)
h.rings(rings[::-1], 'hat', 'head', [0.8, 0.85, 0.9, 1, 1, 1, 0.9], cap=(False, False))
hat_band(h, 'accent', 0.021, (0.004, 0.009), drop=-0.022, tint=1)

h = extra('hatBeret')
h.blob((0.014, 0.012, 1.722), (0.142, 0.142, 0.046), 'hat', 'head', 28, 10, shape=lambda p: (p.x, p.y, p.z - 0.10 * (p.x - 0.014) - 0.10 * p.y))
hat_band(h, 'hat', 0.013, (0.009, 0.014), drop=-0.016)
h.blob((0.014, 0.012, 1.776), (0.006, 0.006, 0.013), 'hat', 'head', 8, 6)


def headphones(part):
    lock(part, [(sx * x, 0.004, z) for sx, x, z in ((1, 0.128, 1.605), (1, 0.128, 1.690), (1, 0.082, 1.768), (1, 0.0, 1.796), (-1, 0.082, 1.768), (-1, 0.128, 1.690), (-1, 0.128, 1.605))], [0.013] * 3, 'hat', flat=0.55, n=26, sides=8)
    for sx in (1, -1):
        part.blob((sx * 0.128, 0.006, 1.590), (0.022, 0.036, 0.042), 'hat', 'head', 16, 8, 2.8)
        part.blob((sx * 0.149, 0.006, 1.590), (0.006, 0.022, 0.026), 'accent', 'head', 14, 6)


headphones(extra('hatHeadphones'))
h = extra('hatCatphones')
headphones(h)
for sx in (1, -1):
    for size, slot, y in ((1, 'hat', 0.004), (0.60, 'accent', -0.007)):
        c = Vector((sx * 0.070, y, 1.772 + 0.006 * (1 - size)))
        rings = []
        for t in (0, 0.35, 0.7, 0.95):
            w = 0.031 * size * (1 - t) + 0.003
            p = c + Vector((sx * 0.020 * t, 0, 0.058 * size * t))
            rings.append([p + Vector((w * math.cos(q), 0.011 * (1 - 0.6 * t) * math.sin(q), -0.3 * sx * w * math.cos(q))) for q in [2 * math.pi * j / 10 for j in range(10)]])
        h.rings(rings, slot, 'head')

h = extra('hatBow')
c = Vector((0.062, -0.030, 1.752))
for sx in (1, -1):
    h.blob(c + Vector((sx * 0.034, 0, 0.006 - sx * 0.014)), (0.034, 0.015, 0.027), 'hat', 'head', 14, 8, shape=lambda p, sx=sx: (p.x, p.y, mix(c.z, p.z, 0.35 + 0.65 * ss(0.0, 0.045, abs(p.x - c.x)))))
h.blob(c, (0.012, 0.017, 0.013), 'accent', 'head', 10, 6)

h = extra('hatFlowers')  # flower crown
for i in range(15):
    u = sphere_dir(i, 15, 0)
    hh = hat_line(0, u, -0.030)
    r = math.sqrt(1 - hh * hh)
    c, o = head_point(Vector((u.x * r, u.y * r, hh)), 0.030), Vector((u.x, u.y, 0.25)).normalized()
    a = o.cross(Vector((0, 0, 1))).normalized(); b = a.cross(o)
    big = 0.0125 if i % 2 else 0.0095
    for k in range(5):
        q = 2 * math.pi * k / 5
        h.blob(c + (a * math.cos(q) + b * math.sin(q)) * big, (big * 0.85,) * 3, 'hat' if i % 2 else 'white', 'head', 7, 5)
    h.blob(c + o * big * 0.7, (big * 0.62,) * 3, 'gold', 'head', 7, 5)
hat_band(h, 'leaf', 0.020, (0.006, 0.007), drop=-0.026)

# ---------- backpacks ----------
p = extra('packClassic')
p.blob((0, 0.192, 1.165), (0.138, 0.082, 0.205), 'pack', 'pack', 18, 12, 2.5, shape=lambda p: (p.x * mix(1.06, 0.86, ss(1.0, 1.37, p.z)), p.y, p.z))
p.blob((0, 0.262, 1.075), (0.098, 0.040, 0.082), 'pack', 'pack', 14, 8, 2.6, tint=0.93)
p = extra('packMini')
p.blob((0, 0.170, 1.200), (0.102, 0.058, 0.135), 'pack', 'pack', 18, 12, 2.8)
p.blob((0, 0.222, 1.150), (0.074, 0.022, 0.056), 'pack', 'pack', 14, 8, 3.0, tint=0.93)
p.blob((0, 0.243, 1.178), (0.012, 0.006, 0.012), 'gold', 'pack', 10, 6)
for name in ('packCat', 'packBear', 'packBunny'):  # a round animal head
    p = extra(name)
    C = Vector((0, 0.182, 1.190))
    p.blob(C, (0.132, 0.080, 0.128), 'pack', 'pack', 22, 14, 2.3)
    back = lambda x, z: C.y + 0.080 * max(0, 1 - (abs(x) / 0.132) ** 2.3 - (abs(z) / 0.128) ** 2.3) ** (1 / 2.3)
    for sx in (1, -1):
        if name == 'packCat':
            for size, slot, dy in ((1, 'pack', 0), (0.58, 'accent', 0.012)):
                rings = []
                for t in (0, 0.4, 0.75, 0.96):
                    w = 0.047 * size * (1 - t) + 0.004
                    q0 = Vector((sx * (0.074 + 0.022 * t), C.y + dy, 1.282 + 0.078 * size * t + 0.010 * (1 - size)))
                    rings.append([q0 + Vector((w * math.cos(q), 0.020 * (1 - 0.6 * t) * math.sin(q), -0.35 * sx * w * math.cos(q))) for q in [2 * math.pi * j / 10 for j in range(10)]])
                p.rings(rings, slot, 'pack')
        elif name == 'packBear':
            p.blob((sx * 0.092, C.y, 1.300), (0.040, 0.024, 0.040), 'pack', 'pack', 14, 8)
            p.blob((sx * 0.092, C.y + 0.018, 1.300), (0.024, 0.012, 0.024), 'accent', 'pack', 12, 6)
        else:
            tilt = lambda v, sx=sx: (v.x + sx * 0.22 * (v.z - 1.28), v.y + 0.25 * max(0, v.z - 1.33), v.z)
            p.blob((sx * 0.046, C.y, 1.365), (0.027, 0.018, 0.090), 'pack', 'pack', 12, 10, shape=tilt)
            p.blob((sx * 0.046, C.y + 0.012, 1.365), (0.015, 0.010, 0.066), 'accent', 'pack', 10, 8, shape=tilt)
        p.blob((sx * 0.050, back(0.050, 0.012) - 0.001, C.z + 0.012), (0.0115, 0.006, 0.015), 'dark', 'pack', 10, 6)
        p.blob((sx * 0.078, back(0.078, -0.022) - 0.003, C.z - 0.022), (0.016, 0.005, 0.010), 'accent', 'pack', 10, 6)
    p.blob((0, back(0, -0.026), C.z - 0.026), (0.036, 0.014, 0.025), 'white', 'pack', 14, 8)
    p.blob((0, back(0, -0.016) + 0.012, C.z - 0.016), (0.011, 0.007, 0.008), 'dark', 'pack', 10, 6)

pack = extra('straps')


def band(points, width, thick, weight):
    """Flat strap through (position, surface normal) pairs."""
    rings = []
    for i, (p, n) in enumerate(points):
        d = (points[min(i + 1, len(points) - 1)][0] - points[max(i - 1, 0)][0]).normalized()
        s = n.cross(d).normalized() * width / 2
        rings.append([p - s, p + s, p + s + n * thick, p - s + n * thick])
    pack.rings(rings, 'strap', weight)


for sx in (1, -1):
    path = [(0.088, 0.13, 1.33), (0.100, 0.09, 1.40), (0.108, 0.02, 1.43), (0.108, -0.05, 1.41), (0.108, -0.11, 1.35), (0.108, -0.14, 1.27),
            (0.112, -0.14, 1.18), (0.126, -0.13, 1.09), (0.155, -0.09, 1.02), (0.19, 0.0, 0.99), (0.17, 0.08, 0.99), (0.12, 0.13, 1.01)]
    band([on_torso(sx * x, y, z, 0.002) for x, y, z in path], 0.042, 0.013, TORSO)
band([(Vector((x, y, z)), Vector((0, 0.2, 1)).normalized()) for x, y, z in ((-0.03, 0.17, 1.362), (-0.025, 0.165, 1.392), (0.025, 0.165, 1.392), (0.03, 0.17, 1.362))], 0.018, 0.010, 'pack')


# ---------- hoodie graphics: pixel art on the chest, one little square per letter ----------
# # graphic color, w white, d dark, y gold, p pink
ART = {
    'Heart': ['..##...##..', '.####.####.', '###########', '#w#########', '#ww########', '.#########.', '..#######..', '...#####...', '....###....', '.....#.....'],
    'Star': ['......#......', '......#......', '.....###.....', '.....###.....', '#############', '.###########.', '..#########..', '...#######...', '...#######...', '..####.####..', '..##.....##..', '.#.........#.'],
    'Bolt': ['.....####', '....####.', '...####..', '..####...', '.########', '....####.', '...####..', '...###...', '..###....', '..##.....', '..#......'],
    'Smiley': ['....#####....', '..#########..', '.###########.', '.###d###d###.', '####d###d####', '####d###d####', '#############', '###d#####d###', '####d###d####', '.####ddd####.', '.###########.', '..#########..', '....#####....'],
    'Paw': ['...##..##...', '..###..###..', '..###..###..', '##.##..##.##', '###......###', '###.####.###', '.#.######.#.', '..########..', '..########..', '..###..###..'],
    'Flower': ['....###....', '...#####...', '.##.###.##.', '####yyy####', '####yyy####', '####yyy####', '.##.###.##.', '...#####...', '....###....'],
    'Moon': ['....####....', '..####....#.', '.####....###', '.###......#.', '####........', '####....#...', '####........', '.####......#', '.#####...##.', '..########..', '....####....'],
    'Ghost': ['...#####...', '..#######..', '.#########.', '.##d###d##.', '.##d###d##.', '.#########.', '.#pp#d#pp#.', '.#########.', '.#########.', '.#########.', '.##.###.##.', '.#...#...#.'],
    'Mushroom': ['....#####....', '..###ww####..', '.####ww#####.', '.#########w#.', '#ww######www#', '#ww######www#', '##########w##', '..wwwwwwwww..', '...wwdwdww...', '...wwdwdww...', '...wwwwwww...', '....wwwww....'],
    'Crown': ['.....#.....', '#....#....#', '#...###...#', '##..###..##', '###.###.###', '###########', '###########', '#p###w###p#', '###########', '###########'],
}
SLOTS = {'#': 'graphic', 'w': 'white', 'd': 'dark', 'y': 'gold', 'p': 'pink'}
for name, art in ART.items():
    g, cells, px = extra('art' + name), {}, 0.0094
    w = max(len(r) for r in art)

    def corner(i, j):
        if (i, j) not in cells:
            q, _ = on_torso((i - w / 2) * px, -0.2, 1.225 + (len(art) / 2 - j) * px, 0.0022)
            cells[i, j] = g.vert(q, 1.0, TORSO)
        return cells[i, j]
    for j, row in enumerate(art):
        for i, ch in enumerate(row):
            # screen right is the wearer's left (+x), so the picture reads correctly from the front
            if ch in SLOTS: g.face((corner(i, j), corner(i, j + 1), corner(i + 1, j + 1), corner(i + 1, j)), SLOTS[ch])

g = extra('artStripes')  # two bands around the chest
for z0, z1 in ((1.205, 1.243), (1.262, 1.281)):
    rows = []
    for z in (z0, mix(z0, z1, 0.5), z1):
        k = next(i for i in range(len(torso) - 1) if torso[i + 1][0] >= z)
        t = (z - torso[k][0]) / (torso[k + 1][0] - torso[k][0])
        rows.append([v + Vector((v.x, v.y, 0)).normalized() * 0.0024 for v in oval(0, 0.004, z, *(mix(torso[k][c], torso[k + 1][c], t) for c in (1, 2, 3)), 20, 2.3)])
    g.rings(rows, 'graphic', TORSO, cap=(False, False))

WORN = [body, hoodie, trousers, shoes]
PARTS = WORN + EXTRAS

# ---------- ambient occlusion and mesh objects ----------
# Clothes that are always worn shade everything. An extra also shades itself, but never what it covers, because it may be off.
def shading_tree(parts):
    v, f = [], []
    for part in parts:
        o = len(v)
        v += part.v; f += [tuple(i + o for i in face) for face in part.f]
    return BVHTree.FromPolygons(v, f)


worn_bvh = scene_bvh = shading_tree(WORN)
DIRS = []
for i in range(64):  # Fibonacci sphere
    z = 1 - (2 * i + 1) / 64
    a = i * 2.399963
    r = math.sqrt(1 - z * z)
    DIRS.append(Vector((r * math.cos(a), r * math.sin(a), z)))


def occlusion(p, n):
    open_, total = 0.0, 0.0
    for d in DIRS:
        c = d.dot(n)
        if c < 0.05: continue
        total += c
        hit = scene_bvh.ray_cast(p + n * 0.006, d, 0.22)
        open_ += c * (1 if hit[0] is None else (hit[3] / 0.22) ** 0.7)
    return 0.42 + 0.58 * open_ / total


mats = {}
total = 0
for part in PARTS:
    scene_bvh = worn_bvh if part in WORN else shading_tree(WORN + [part])
    me = bpy.data.meshes.new(part.name)
    me.from_pydata(part.v, [], part.f)
    slots = list(dict.fromkeys(part.s))
    for s in slots:
        if s not in mats: mats[s] = bpy.data.materials.new(s)
        me.materials.append(mats[s])
    me.polygons.foreach_set('material_index', [slots.index(s) for s in part.s])
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.update()
    shade = me.color_attributes.new('shade', 'FLOAT_COLOR', 'POINT')
    for v in me.vertices:
        k = part.t[v.index] * (1 if part.name in FLAT else occlusion(v.co, v.normal))
        shade.data[v.index].color = (k, k, k, 1)
    me.color_attributes.active_color = shade
    ob = bpy.data.objects.new(part.name, me)
    bpy.context.collection.objects.link(ob)
    for i, w in enumerate(part.w):
        for bone, x in w.items():
            if x > 0.001: (ob.vertex_groups.get(bone) or ob.vertex_groups.new(name=bone)).add([i], x, 'REPLACE')
    ob.parent = rig
    ob.modifiers.new('rig', 'ARMATURE').object = rig
    tris = sum(len(f) - 2 for f in part.f)
    total += tris
    print(f'{part.name}: {tris} tris')
print('TOTAL', total, 'tris, height', round(max(v.z for v in body.v), 3))

# ---------- animation ----------
# Rotations are written in body axes (X left, -Y forward, Z up) and converted to each bone's own axes on output.
rad = math.radians
rx = lambda d: Matrix.Rotation(rad(d), 3, 'X')  # + leans back / raises the heel; - swings a limb forward
ry = lambda d: Matrix.Rotation(rad(d), 3, 'Y')
rz = lambda d: Matrix.Rotation(rad(d), 3, 'Z')
worst = 0.0


class Pose:
    def __init__(self):
        self.q = {n: Matrix.Identity(3) for n in BONES}
        self.shift = {'hips': Vector(), 'pack': Vector()}

    def world(self, name):
        parent = BONES[name][0]
        if not parent: return self.q[name], HEAD[name] + self.shift[name]
        W, P = self.world(parent)
        return W @ self.q[name], P + W @ (HEAD[name] - HEAD[parent])

    def leg(self, side, ball, heel=0.0, yaw=0.0):
        """Two-bone IK: put the ball of the foot at `ball` with the heel lifted by `heel` degrees; the toes stay level."""
        global worst
        sx = 1 if side == 'L' else -1
        F = rz(yaw) @ rx(heel)
        ankle = ball + F @ (Vector((0, 0, ANKLE)) - BALL)
        W, P = self.world('hips')
        hip = P + W @ (HEAD['thigh' + side] - HEAD['hips'])
        d = ankle - hip
        reach = L1 + L2 - 0.002
        worst = max(worst, d.length - reach)
        D = min(d.length, reach)
        u = d.normalized()
        fwd = rz(yaw) @ Vector((0, -1, 0))
        s = fwd.cross(u).normalized()
        f = u.cross(s)
        c = (L1 * L1 + D * D - L2 * L2) / (2 * L1 * D)
        thigh = u * c + f * math.sqrt(max(0, 1 - c * c))
        shin = (u * D - thigh * L1).normalized()

        def frame(w):  # rotation taking a hanging limb to direction w with the knee axis on s
            g = w.cross(s)
            return Matrix((s, -g, -w)).transposed()
        T, S = frame(thigh), frame(shin)
        self.q['thigh' + side] = W.transposed() @ T
        self.q['shin' + side] = T.transposed() @ S
        self.q['foot' + side] = S.transposed() @ F
        self.q['toe' + side] = rx(-heel)

    def arm(self, side, swing, elbow, out=5, turn=0):
        sx = 1 if side == 'L' else -1
        self.q['arm' + side] = ry(-sx * out) @ rx(-swing) @ rz(-sx * turn)
        self.q['forearm' + side] = rx(-elbow)
        self.q['hand' + side] = rx(-6)


def spline(keys, u, v0, v1):
    """Cubic through (time, value) pairs with given end slopes."""
    n = len(keys)
    m = [v0] + [(keys[i + 1][1] - keys[i - 1][1]) / (keys[i + 1][0] - keys[i - 1][0]) for i in range(1, n - 1)] + [v1]
    for i in range(n - 1):
        (a, p), (b, q) = keys[i], keys[i + 1]
        if u <= b or i == n - 2:
            h, t = b - a, max(0, min(1, (u - a) / (b - a)))
            return (2 * t ** 3 - 3 * t * t + 1) * p + (t ** 3 - 2 * t * t + t) * h * m[i] + (3 * t * t - 2 * t ** 3) * q + (t ** 3 - t * t) * h * m[i + 1]


# speed m/s, cycle seconds, share of the cycle each foot is planted, first contact ahead of the hips
WALK = dict(v=4.6, frames=30, duty=0.34, ahead=0.385, land=0, off=58, hip=0.835, bob=0.018, lean=5, yaw=7,
            swing=[(0.10, -0.40, 0.24, 78), (0.30, -0.12, 0.27, 62), (0.52, 0.22, 0.20, 25), (0.78, 0.45, 0.10, -8)],
            arm=(-4, 30), elbow=(72, 14), chest=9)
SPRINT = dict(v=10.0, frames=26, duty=0.19, ahead=0.36, land=14, off=66, hip=0.825, bob=0.022, lean=11, yaw=9,
              swing=[(0.10, -0.62, 0.30, 95), (0.30, -0.28, 0.46, 95), (0.52, 0.22, 0.42, 50), (0.78, 0.52, 0.20, 5)],
              arm=(2, 52), elbow=(92, 18), chest=13)


def gait(g, phase):
    T, D = g['frames'] / FPS, g['duty']
    sweep = g['v'] * T  # ground covered in one whole cycle
    pose = Pose()
    mid = (D + 0.5) / 2  # middle of the flight phase, where the body is highest
    bounce = math.cos(4 * math.pi * (phase - mid))
    c = math.cos(2 * math.pi * (phase - 0.02))  # +1 when the left leg reaches forward
    pose.shift['hips'] = Vector((0, 0, g['hip'] - HIP + g['bob'] * bounce))
    pose.q['hips'] = rz(-g['yaw'] * c) @ rx(g['lean'] * 0.35)
    pose.q['spine'] = rz((g['yaw'] + g['chest']) * 0.5 * c) @ rx(g['lean'] * 0.35)
    pose.q['chest'] = rz((g['yaw'] + g['chest']) * 0.5 * c) @ rx(g['lean'] * 0.3)
    pose.q['neck'] = rz(-g['chest'] * 0.5 * c) @ rx(-g['lean'] * 0.4)
    pose.q['head'] = rz(-g['chest'] * 0.5 * c) @ rx(-g['lean'] * 0.4 + 1.5 * bounce)
    lag = math.cos(4 * math.pi * (phase - mid) - 1.2)
    pose.q['pack'] = rx(2.5 * lag)
    pose.shift['pack'] = Vector((0, 0, 0.008 * lag))
    for side, sx in (('L', 1), ('R', -1)):
        p = (phase + (0 if sx > 0 else 0.5)) % 1.0
        x = sx * 0.075
        if p < D:
            ball = Vector((x, -(g['ahead'] - sweep * p), BALL.z))
            heel = mix(g['land'], 0, ss(0, 0.35, p / D)) + g['off'] * ss(0.42, 1.05, p / D)
        else:
            u = (p - D) / (1 - D)
            slope = -sweep * (1 - D)  # keeps the foot's speed continuous at lift-off and landing
            end = g['ahead'] - sweep * D
            off = g['off'] * ss(0.42, 1.05, 1)
            k = g['swing']
            fwd = spline([(0, end)] + [(a, b) for a, b, _, _ in k] + [(1, g['ahead'])], u, slope * 0.8, slope * 0.8)
            up = spline([(0, BALL.z)] + [(a, z) for a, _, z, _ in k] + [(1, BALL.z)], u, 1.2, -0.4)
            heel = spline([(0, off)] + [(a, h) for a, _, _, h in k] + [(1, g['land'])], u, 90, 0)
            ball = Vector((x, -fwd, max(BALL.z, up)))
        pose.leg(side, ball, heel)
        a0, a1 = g['arm']
        e0, e1 = g['elbow']
        s = -sx * c
        pose.arm(side, a0 + a1 * s, e0 + e1 * s, out=7, turn=18)
    return pose


def idle(t):
    """8 s loop: breathing, a slow weight shift, a look to each side."""
    pose = Pose()
    breath = math.sin(2 * math.pi * t / 4)
    sway = math.sin(2 * math.pi * t / 8)
    look = 32 * (ss(1.2, 1.9, t) - ss(3.0, 3.7, t)) - 26 * (ss(4.9, 5.6, t) - ss(6.6, 7.3, t))
    pose.shift['hips'] = Vector((0.014 * sway, 0, -0.004 + 0.002 * breath))
    pose.q['hips'] = ry(1.2 * sway)
    pose.q['spine'] = ry(-1.0 * sway) @ rx(0.6 * breath)
    pose.q['chest'] = rx(-1.4 * breath) @ rz(look * 0.12)
    pose.q['neck'] = rz(look * 0.35) @ rx(1.0 + 0.5 * breath)
    pose.q['head'] = rz(look * 0.5) @ rx(0.5 * breath)
    pose.shift['pack'] = Vector((0, 0, 0.002 * breath))
    for side, sx in (('L', 1), ('R', -1)):
        yaw = sx * 9
        pose.leg(side, Vector((sx * 0.100, 0, 0)) + rz(yaw) @ BALL, 0, yaw)
        pose.arm(side, 3 + 1.2 * math.sin(2 * math.pi * t / 4 + 0.6 + sx * 0.3), 14 + 1.5 * breath, out=6.5 + 0.8 * breath, turn=10)
    return pose


AIR = 0.62  # 2 * jumpVelocity / gravity
JUMP = [  # time, hips, chest pitch, (left ball fwd, up, heel), (right ...), arm swing, arm out, elbow
    (0.00, -0.17, 16, (0.02, 0.00, 12), (-0.02, 0.00, 12), -48, 10, 25),
    (0.07, 0.000, 3, (-0.06, 0.00, 48), (-0.08, 0.00, 52), 40, 18, 50),
    (0.17, 0.015, -3, (0.06, 0.14, 45), (-0.24, 0.10, 62), 95, 30, 48),
    (0.31, 0.000, 2, (0.22, 0.27, 22), (-0.20, 0.20, 52), 88, 42, 42),
    (0.47, 0.000, 5, (0.20, 0.13, 8), (0.00, 0.08, 26), 52, 44, 40),
    (0.62, -0.03, 6, (0.12, 0.00, 0), (0.00, 0.00, 6), 26, 34, 42),
    (0.71, -0.17, 17, (0.10, 0.00, 0), (-0.02, 0.00, 10), 6, 22, 55),
    (0.90, -0.03, 4, (0.06, 0.00, 0), (-0.02, 0.00, 2), 4, 9, 20)]


def jump(t):
    pick = lambda get: spline([(k[0], get(k)) for k in JUMP], t, 0, 0)
    pose = Pose()
    pitch = pick(lambda k: k[2])
    pose.shift['hips'] = Vector((0, 0, pick(lambda k: k[1]) - 0.008))
    pose.q['hips'] = rx(pitch * 0.5)
    pose.q['spine'] = rx(pitch * 0.6)
    pose.q['chest'] = rx(pitch * 0.4)
    pose.q['neck'] = rx(-pitch * 0.5)
    pose.q['head'] = rx(-pitch * 0.4)
    pose.shift['pack'] = Vector((0, 0, 0.02 * math.sin(math.pi * min(1, t / AIR))))
    for side, i, sx in (('L', 3, 1), ('R', 4, -1)):
        f, z, heel = (pick(lambda k, j=j: k[i][j]) for j in range(3))
        pose.leg(side, Vector((sx * 0.09, BALL.y * 0.4 - f, BALL.z + max(0, z))), max(0, heel))
        pose.arm(side, pick(lambda k: k[5]) - sx * 6, pick(lambda k: k[7]), out=pick(lambda k: k[6]), turn=12)
    return pose


rig.animation_data_create()
for b in rig.pose.bones: b.rotation_mode = 'QUATERNION'
SHIFTED = ('hips', 'pack')


def clip(name, frames, step, pose_at):
    global worst
    worst = 0.0
    action = bpy.data.actions.new(name)
    rig.animation_data.action = action
    last = {}
    for frame in range(0, frames + 1, step):
        pose = pose_at(frame)
        for bone, Q in pose.q.items():
            if bone == 'eyes': continue  # left to the game
            b, R = rig.pose.bones[bone], REST[bone]
            q = (R.transposed() @ Q @ R).to_quaternion()
            if bone in last and last[bone].dot(q) < 0: q.negate()
            last[bone] = q
            b.rotation_quaternion = q
            b.keyframe_insert('rotation_quaternion', frame=frame)
            if bone in SHIFTED:
                b.location = R.transposed() @ pose.shift[bone]
                b.keyframe_insert('location', frame=frame)
    slot = rig.animation_data.action_slot
    rig.animation_data.action = None
    track = rig.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 0, action)
    strip.action_slot = slot
    track.mute = True
    print(f'clip {name}: {frames / FPS:.3f} s, leg over-reach {worst * 1000:.1f} mm')


clip('idle', 8 * FPS, 8, lambda f: idle(f / FPS))
clip('walk', WALK['frames'], 1, lambda f: gait(WALK, f / WALK['frames'] % 1))
clip('sprint', SPRINT['frames'], 1, lambda f: gait(SPRINT, f / SPRINT['frames'] % 1))
clip('jump', 54, 2, lambda f: jump(f / FPS))
for b in rig.pose.bones:
    b.rotation_quaternion = Quaternion(); b.location = (0, 0, 0)

out = os.path.join(HERE, 'student.glb')
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'student.blend'), compress=True)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_texcoords=False, export_materials='EXPORT',
                          export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_skins=True, export_morph=False,
                          export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=False)
print('wrote', out, os.path.getsize(out))
