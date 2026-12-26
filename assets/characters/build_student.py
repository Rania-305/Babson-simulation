# Generates assets/characters/student.glb (and student.blend): one rig, seven separate skinned meshes, four clips.
# Run: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P assets/characters/build_student.py
#
# The student stands on z = 0 facing -Y (+Z in three.js), left hand at +X, about 1.75 m tall.
# Material names are color slots (skin, hair, hoodie, trousers, shoes, pack, strap, eyes); player.js supplies
# the colors. The GLB's vertex color only holds a grey tint x baked ambient occlusion.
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
            for k in range(n): self.face((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]), slot)
        for end, on in ((0, cap[0]), (-1, cap[1])):
            if not on: continue
            c = self.vert(sum(rings[end], Vector()) / n, tints[end], weight)
            r = ids[end]
            for k in range(n):
                self.face((r[(k + 1) % n], r[k], c) if end == 0 else (r[k], r[(k + 1) % n], c), slot)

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
torso = [  # z, half width, front, back, tint
    (0.850, 0.135, 0.088, 0.092, 0.7), (0.853, 0.151, 0.101, 0.104, 0.82), (0.895, 0.153, 0.103, 0.106, 0.82),
    (0.905, 0.164, 0.113, 0.113, 1), (0.95, 0.166, 0.116, 0.113, 1), (1.04, 0.163, 0.112, 0.110, 1), (1.13, 0.168, 0.113, 0.113, 1),
    (1.22, 0.177, 0.115, 0.117, 1), (1.30, 0.184, 0.109, 0.116, 1), (1.355, 0.190, 0.095, 0.106, 1), (1.395, 0.172, 0.079, 0.092, 1),
    (1.425, 0.124, 0.070, 0.082, 1), (1.445, 0.075, 0.058, 0.066, 0.9)]
hoodie.rings([oval(0, 0.004, z, rx, f, b, 20, 2.3) for z, rx, f, b, _ in torso], 'hoodie', TORSO, [r[-1] for r in torso])
torso_bvh = BVHTree.FromPolygons(hoodie.v, hoodie.f)
for side, sx in (('L', 1), ('R', -1)):
    w = chain('hand' + side, (0.872, 0.008), 'forearm' + side, (1.10, 0.05), 'arm' + side)
    sleeve = [  # z, x, half width, half depth, tint
        (0.862, 0.218, 0.028, 0.030, 0.6), (0.862, 0.218, 0.036, 0.038, 0.82), (0.900, 0.218, 0.038, 0.040, 0.82), (0.908, 0.218, 0.046, 0.048, 1),
        (0.98, 0.217, 0.047, 0.050, 1), (1.05, 0.216, 0.048, 0.052, 1), (1.085, 0.215, 0.049, 0.054, 1), (1.115, 0.215, 0.050, 0.055, 1), (1.15, 0.214, 0.052, 0.057, 1),
        (1.24, 0.210, 0.055, 0.061, 1), (1.32, 0.205, 0.058, 0.064, 1), (1.365, 0.194, 0.057, 0.061, 1), (1.396, 0.181, 0.049, 0.050, 1), (1.412, 0.168, 0.028, 0.030, 1)]
    hoodie.rings([oval(sx * x, 0.004, z, rx, d, d, 12) for z, x, rx, d, _ in sleeve], 'hoodie', w, [r[-1] for r in sleeve])
# hood lying around the neck, thick at the back
ring = []
for k in range(20):
    a = 2 * math.pi * k / 20
    back = 0.5 + 0.5 * math.sin(a)
    r = mix(0.020, 0.040, back ** 1.3)
    out = Vector((math.cos(a), math.sin(a), 0))
    c = Vector((0.078 * out.x, 0.010 + mix(0.062, 0.070, back) * out.y, mix(1.418, 1.443, back)))
    ring.append([c + out * r * math.cos(t) + Vector((0, 0, r * 0.95 * math.sin(t))) for t in [2 * math.pi * j / 8 for j in range(8)]])
hoodie.rings(ring + [ring[0]], 'hoodie', 'chest', cap=(False, False))
hoodie.blob((0, 0.098, 1.412), (0.098, 0.052, 0.050), 'hoodie', 'chest', 12, 6)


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
    for i in range(cols): hoodie.face((a[i], a[i + 1], b[i + 1], b[i]), 'hoodie')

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

# ---------- face ----------
face = Part('face')
for sx in (1, -1):
    face.blob((sx * 0.039, face_y(0.039, 1.592) - 0.001, 1.592), (0.0135, 0.008, 0.022), 'eyes', 'eyes', 10, 6)
    x0, x1 = 0.022, 0.060
    brow = []
    for i in range(5):
        x = mix(x0, x1, i / 4)
        z = 1.632 + 0.006 * math.sin(math.pi * (0.25 + 0.6 * i / 4))
        h = 0.0075 * (1 - 0.35 * abs(i - 1.5) / 2.5)
        y = face_y(x, z)
        brow.append([Vector((sx * x, y + dy, z + dz)) for dy, dz in ((-0.008, -h), (-0.008, h), (0.006, h), (0.006, -h))])
    face.rings(brow if sx < 0 else [r[::-1] for r in brow], 'hair', 'head')
smile = []
for i in range(7):
    t = i / 3 - 1
    x, z = 0.026 * t, 1.527 + 0.008 * t * t
    y, h = face_y(x, z), 0.0055 * (1 - 0.6 * abs(t))
    smile.append([Vector((x, y + dy, z + dz)) for dy, dz in ((-0.004, -h), (-0.004, h), (0.006, h), (0.006, -h))])
face.rings([r[::-1] for r in smile], 'skin', 'head', [0.32] * 7)

# ---------- hair: rows run from the crown down to a hairline, then tuck under ----------
hair = Part('hair')
LINE = [(0.0, 0.50), (0.2, 0.44), (0.33, 0.30), (0.40, -0.10), (0.47, -0.06), (0.53, 0.02), (0.60, -0.28), (0.75, -0.46), (1.0, -0.50)]  # (front 0 .. back 1, height)


def hairline(a):
    for (a0, h0), (a1, h1) in zip(LINE, LINE[1:]):
        if a <= a1: return mix(h0, h1, ss(a0, a1, a))
    return LINE[-1][1]


NH, rows = 28, 9
rings, tints = [], []
for i in range(rows + 1):
    s = 1 - (i / rows)  # 0 crown .. 1 hairline, listed bottom to top
    r = []
    for k in range(NH):
        u = sphere_dir(k, NH, 0)
        front = 0.5 + 0.5 * u.y
        end = hairline(front) + 0.05 * u.x * (1 - ss(0, 0.35, front))  # fringe swept to one side
        polar = mix(0.10, math.acos(end), s)
        d = Vector((u.x * math.sin(polar), u.y * math.sin(polar), math.cos(polar)))
        clump = 0.0035 * math.sin(6 * math.atan2(u.y, u.x) + 5 * s) * ss(0.15, 0.6, s)
        thick = 0.017 + 0.012 * max(0, d.z) + 0.010 * (1 - ss(0.1, 0.5, front)) * ss(0.3, 0.85, s) + clump
        r.append(head_point(d, thick * math.sqrt(max(0, 1 - s ** 8)) + (0.004 if s == 1 else 0)))
    rings.append(r); tints.append(mix(1.0, 0.8, s ** 3))
under = [HC + (p - HC) * 0.90 for p in rings[0]]
hair.rings([under] + rings, 'hair', 'head', [0.6] + tints, cap=(False, True))

# ---------- backpack ----------
pack = Part('backpack')
pack.blob((0, 0.192, 1.165), (0.138, 0.082, 0.205), 'pack', 'pack', 18, 12, 2.5, shape=lambda p: (p.x * mix(1.06, 0.86, ss(1.0, 1.37, p.z)), p.y, p.z))
pack.blob((0, 0.262, 1.075), (0.098, 0.040, 0.082), 'pack', 'pack', 14, 8, 2.6, tint=0.93)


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

PARTS = [body, face, hair, hoodie, trousers, shoes, pack]

# ---------- ambient occlusion and mesh objects ----------
all_v, all_f = [], []
for part in PARTS:
    o = len(all_v)
    all_v += part.v; all_f += [tuple(i + o for i in f) for f in part.f]
scene_bvh = BVHTree.FromPolygons(all_v, all_f)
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
        k = part.t[v.index] * occlusion(v.co, v.normal)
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
print('TOTAL', total, 'tris, height', round(max(v.z for v in all_v), 3))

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
