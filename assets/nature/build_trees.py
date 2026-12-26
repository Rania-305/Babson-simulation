# Generates assets/nature/trees.glb: maple, oak, pine (2 variants each), a 1 m length of hedge, a birch clump, a crabapple, a young
# tree, an arborvitae and a loose shrub, 4 LODs each.
# Run: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P assets/nature/build_trees.py
#
# Mesh names are <species>_<variant>_<lod>. Every vertex carries two custom attributes for js/world/trees.js:
#   _LEAF = (cluster id 0-1, random tint 0-1, 1 for leaf / 0 for bark)
#           On bark, x picks the material: 0 brown bark, 0.5 mulch, 1 white birch bark.
#   _AO   = baked occlusion, darker inside and under the canopy
#   _CARD = (u, v, half size) in meters. Foliage is made of sprays: square cards on which the shader cuts out
#           many small leaves on a grid (LEAF_SIZES in trees.js). Half size < 0 marks the solid leafy cores
#           inside the canopy, 0 marks bark.
# Normals on leaves follow the cluster shape, not the card, so canopies shade as soft volumes.
import bpy, os, math
import numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'trees.glb')
UP = np.array([0.0, 0.0, 1.0])


def unit(v):
    return v / max(1e-9, np.linalg.norm(v))


class Builder:
    def __init__(self):
        self.v, self.n, self.leaf, self.ao, self.card, self.f = [], [], [], [], [], []

    def tube(self, pts, radii, sides):
        """Smooth-shaded tapered tube along pts."""
        base = len(self.v)
        for i, (p, r) in enumerate(zip(pts, radii)):
            d = unit(pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)])
            a = unit(np.cross(d, [0.31, 0.95, 0.05]))
            b = np.cross(d, a)
            for k in range(sides):
                t = 2 * math.pi * k / sides
                o = a * math.cos(t) + b * math.sin(t)
                self.v.append(p + o * r); self.n.append(o)
                self.leaf.append((0, 0.5, 0)); self.card.append((0, 0, 0)); self.ao.append(0.62 + 0.38 * min(1, 1 - p[2] / 9) if p[2] < 9 else 0.6)
        for i in range(len(pts) - 1):
            for k in range(sides):
                a, b = base + i * sides + k, base + i * sides + (k + 1) % sides
                self.f += [(a, b, b + sides), (a, b + sides, a + sides)]

    def spray(self, p, face, along, half, normal, cluster, tint, ao, sag=0.22):
        """One square card of leaves, folded back along its diagonal so it is not dead flat."""
        x = unit(along - face * np.dot(along, face)); y = np.cross(face, x)
        base = len(self.v)
        for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            self.v.append(p + (x * u + y * v) * half - face * half * sag * (u * v < 0)); self.n.append(normal)
            self.leaf.append((cluster, tint, 1)); self.ao.append(ao); self.card.append((u * half, v * half, half))
        self.f += [(base, base + 1, base + 2), (base, base + 2, base + 3)]

    def core(self, verts, faces, normals, cluster, ao):
        """Closed leafy volume that keeps the sky from showing through the middle of a canopy."""
        base = len(self.v)
        for p, n in zip(verts, normals):
            self.v.append(p); self.n.append(n); self.leaf.append((cluster, 0.5, 1)); self.ao.append(ao)
            self.card.append((p[0] + p[1], p[2], -1))
        self.f += [tuple(base + i for i in f) for f in faces]

    def blob(self, c, r, cluster, ao, fine):
        g = (1 + 5 ** 0.5) / 2
        if fine:
            vs = [(-1, g, 0), (1, g, 0), (-1, -g, 0), (1, -g, 0), (0, -1, g), (0, 1, g), (0, -1, -g), (0, 1, -g), (g, 0, -1), (g, 0, 1), (-g, 0, -1), (-g, 0, 1)]
            fs = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
                  (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
        else:
            vs = [(1, 0, 0), (0, 1, 0), (-1, 0, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]
            fs = [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (1, 0, 5), (2, 1, 5), (3, 2, 5), (0, 3, 5)]
        ds = [unit(np.array(v, dtype=float)) for v in vs]
        self.core([c + d * r for d in ds], fs, ds, cluster, ao)

    def skirt(self, z0, z1, r0, r1, sides, cluster, ao, phase):
        """Open cone; stacked ones make the inside of a pine."""
        vs, ns, fs = [], [], []
        for k in range(sides):
            a = phase + 2 * math.pi * k / sides
            d = np.array([math.cos(a), math.sin(a), 0])
            vs += [d * r0 + UP * z0, d * r1 + UP * z1]; ns += [unit(d + UP * 0.35)] * 2
            i, j = 2 * k, 2 * ((k + 1) % sides)
            fs += [(i, j, j + 1), (i, j + 1, i + 1)]
        self.core(vs, fs, ns, cluster, ao)

    def mesh(self, name):
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(v) for v in self.v], [], self.f)
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        me.attributes.new('_LEAF', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', np.array(self.leaf, dtype=np.float32).ravel())
        me.attributes.new('_CARD', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', np.array(self.card, dtype=np.float32).ravel())
        me.attributes.new('_AO', 'FLOAT', 'POINT').data.foreach_set('value', np.array(self.ao, dtype=np.float32))
        me.normals_split_custom_set_from_vertices([tuple(unit(np.asarray(n, dtype=float))) for n in self.n])
        ob = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(ob)
        print(f'{name}: {len(self.f)} tris, {len(self.v)} verts')


# per LOD: spray count multiplier, spray size multiplier, trunk sides, draw branches
LODS = [(1.0, 1.0, 8, True), (0.27, 1.75, 5, True), (0.07, 3.3, 4, False), (0.011, 7.2, 3, False)]


def scatter(b, clusters, count, size, rng, crown_c, crown_r, droop=0.0, flat=0.0, fit=9.0):
    """Leaf sprays over a set of ellipsoid clusters [(centre, radii)]."""
    areas = np.array([c[1][0] * c[1][2] + 0.22 for c in clusters]); areas = areas / areas.sum()
    # stratified allocation keeps every cluster filled even in the sparse LODs
    want = areas * count; n = np.floor(want).astype(int)
    for i in np.argsort(-(want - n))[:max(0, int(round(count)) - n.sum())]: n[i] += 1
    for ci, (c, r) in enumerate(clusters):
        cid = (ci * 0.618034) % 1.0
        phase = rng.uniform(0, 6.283)
        for k in range(n[ci]):
            for _ in range(6):
                # golden-spiral directions, jittered, so cards cover the cluster evenly
                z = 1 - 2 * (k + rng.uniform(0.1, 0.9)) / max(1, n[ci])
                a = phase + k * 2.39996 + rng.uniform(-0.5, 0.5)
                s = math.sqrt(max(0, 1 - z * z))
                d = np.array([s * math.cos(a), s * math.sin(a), z])
                p = c + d * r * rng.uniform(0.78, 1.04)
                buried = any(np.sum(((p - c2) / r2) ** 2) < 0.42 for cj, (c2, r2) in enumerate(clusters) if cj != ci)
                if not buried: break
            q = (p - crown_c) / crown_r
            nrm = unit(d * 0.62 + unit(q) * 0.5 + UP * 0.12)
            face = unit(nrm + rng.normal(0, 0.34, 3) + UP * flat)
            along = rng.normal(0, 1, 3) - UP * (0.2 + droop) + d * 0.4
            depth = min(1.0, np.linalg.norm(q))
            ao = 0.48 + 0.26 * depth ** 1.5 + 0.26 * min(1, max(0, 0.5 + 0.5 * d[2] + 0.25 * q[2]))
            b.spray(p, face, along, min(size, fit * r[0]) * rng.uniform(0.8, 1.2), nrm, cid, rng.uniform(), ao)


def limb(a, c, bend, segs, rng):
    side = unit(np.cross(c - a, UP) + 1e-3)
    ts = np.linspace(0, 1, segs + 1)
    return [a + (c - a) * t + UP * bend * math.sin(math.pi * t) + side * 0.12 * math.sin(math.pi * 2 * t) * rng.uniform(-1, 1) for t in ts]


def broadleaf(name, seed, height, fork, spread, trunk_r, tiers, leaves, leaf_size):
    """tiers: list of (relative height, ring radius factor, clusters, cluster radius)."""
    for lod, (kc, ks, sides, branches) in enumerate(LODS):
        rng = np.random.default_rng(seed); b = Builder()
        clusters = []
        crown_h = height - fork
        for rel, ring, cnt, cr in tiers:
            ph = rng.uniform(0, 6.283)
            for i in range(cnt):
                a = ph + 2 * math.pi * i / cnt + rng.uniform(-0.25, 0.25)
                rr = ring * spread * rng.uniform(0.86, 1.12)
                c = np.array([rr * math.cos(a), rr * math.sin(a), fork + crown_h * rel + rng.uniform(-0.3, 0.3)])
                k = cr * rng.uniform(0.88, 1.14)
                clusters.append((c, np.array([k, k, k * 0.78])))
        lean = np.array([rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), 0])
        head = np.array([0, 0, fork]) + lean
        if branches:
            b.tube([np.array([0, 0, -0.1]), np.array([0, 0, 0.35]), head * 0.55, head, head + UP * crown_h * 0.3],
                   [trunk_r * 1.5, trunk_r * 1.05, trunk_r * 0.88, trunk_r * 0.78, trunk_r * 0.3], sides)
            for c, r in clusters:
                start = head + UP * (max(0, c[2] - fork) * rng.uniform(0.0, 0.25) - 0.25)
                pts = limb(start, c, -0.12 * np.linalg.norm(c[:2]), 3 if lod == 0 else 2, rng)
                rad = np.linspace(trunk_r * 0.42, trunk_r * 0.1, len(pts))
                b.tube(pts, rad, 5 if lod == 0 else 3)
        else:
            b.tube([np.array([0, 0, -0.1]), head + UP * crown_h * 0.35], [trunk_r * 1.1, trunk_r * 0.6], sides)
        crown_c = np.array([0, 0, fork + crown_h * 0.45])
        crown_r = np.array([spread * 1.25, spread * 1.25, crown_h * 0.6])
        if lod < 2:
            for i, (c, r) in enumerate(clusters): b.blob(c, r * 0.72, (i * 0.618034) % 1.0, 0.6, lod == 0)
        else:
            b.blob(crown_c, crown_r * (0.62 if lod == 2 else 0.68), 0.5, 0.56, lod == 2)
        scatter(b, clusters, leaves * kc, leaf_size * ks, rng, crown_c, crown_r)
        b.mesh(f'{name}_{lod}')


def pine(name, seed, height, base, spread, trunk_r, tiers, leaves, leaf_size):
    for lod, (kc, ks, sides, branches) in enumerate(LODS):
        rng = np.random.default_rng(seed); b = Builder()
        b.tube([np.array([0, 0, -0.1]), np.array([0, 0, height * 0.5]), np.array([0, 0, height * 0.9])],
               [trunk_r * 1.2, trunk_r * 0.7, 0.03], sides)
        clusters, rings = [], []
        for i in range(tiers):
            t = i / (tiers - 1)
            z = base + (height - base - 0.5) * t ** 0.92
            R = spread * (1 - t) ** 0.85 + 0.42
            rings.append((z, R))
            cnt = max(1, round(6.5 * (1 - t) + 1.2))
            ph = i * 1.7 + rng.uniform(0, 1)
            for k in range(cnt):
                a = ph + 2 * math.pi * k / cnt + rng.uniform(-0.2, 0.2)
                rr = R * 0.56 * rng.uniform(0.85, 1.15) if cnt > 1 else 0
                c = np.array([rr * math.cos(a), rr * math.sin(a), z - 0.14 * rr + rng.uniform(-0.12, 0.12)])
                k2 = R * 0.52 if cnt > 1 else R
                clusters.append((c, np.array([k2, k2, 0.42 + 0.16 * R])))
                if branches and lod == 0 and cnt > 2:
                    tip = np.array([c[0] * 1.5, c[1] * 1.5, c[2] - 0.1])
                    b.tube([np.array([0, 0, z + 0.25]), tip], [trunk_r * 0.24, 0.03], 4)
        crown_c = np.array([0, 0, base + (height - base) * 0.35])
        crown_r = np.array([spread * 1.05, spread * 1.05, (height - base) * 0.68])
        if lod < 2: # one skirt per tier keeps the boughs in layers
            for i, (z, R) in enumerate(rings): b.skirt(z - 0.1 * R - 0.15, z + 0.75, R * 0.74, R * 0.2, 7 if lod == 0 else 5, (i * 0.618034) % 1.0, 0.52, i * 0.9)
        else:
            b.skirt(base + 0.2, base + (height - base) * 0.8, spread * 0.62, 0.25, 6 if lod == 2 else 4, 0.5, 0.5, 0)
        scatter(b, clusters, leaves * kc, leaf_size * ks * (0.92 if lod > 1 else 1), rng, crown_c, crown_r, droop=0.25, flat=0.5, fit=0.8)
        b.mesh(f'{name}_{lod}')


def hedge(name, seed, depth, height):
    """1 m of trimmed hedge along x. Lengths are butted together, so sprays stay inside the ends."""
    hd = depth / 2
    # cross-section (y, z, normal y, normal z) from back foot over the top to front foot, with softened shoulders
    prof = [(-1, 0, -1, 0), (-1, 0.80, -0.93, 0.36), (-0.70, 1, -0.36, 0.93), (0.70, 1, 0.36, 0.93), (1, 0.80, 0.93, 0.36), (1, 0, 1, 0)]
    seg = [math.dist((a[0] * hd, a[1] * height), (c[0] * hd, c[1] * height)) for a, c in zip(prof, prof[1:])]
    for lod, (cnt, half, inset) in enumerate([(46, 0.17, 0.055), (15, 0.30, 0.05), (5, 0.42, 0.03), (0, 0, 0)]):
        rng = np.random.default_rng(seed); b = Builder()
        vs, ns, fs = [], [], []
        for x in (-0.5, 0.5):
            for y, z, ny, nz in prof:
                vs.append(np.array([x, y * (hd - inset), z * (height - inset)])); ns.append(np.array([0, ny, nz]))
        n = len(prof)
        for i in range(n - 1): fs += [(i, i + 1, i + n + 1), (i, i + n + 1, i + n)]
        base = len(b.v); b.core(vs, fs, ns, 0.3, 0.8)
        for i in range(base, len(b.v)): b.ao[i] = 0.42 + 0.42 * b.v[i][2] / height # dark at the foot
        for x in (-0.5, 0.5): # end caps
            b.core([np.array([x, y * (hd - inset), z * (height - inset)]) for y, z, _, _ in prof], [(0, 1, 4), (0, 4, 5), (1, 2, 3), (1, 3, 4)],
                   [np.array([math.copysign(1, x), 0, 0.2])] * n, 0.3, 0.6)
        for k in range(cnt):
            s_ = (k + rng.uniform(0.1, 0.9)) / cnt * sum(seg); i = 0
            while s_ > seg[i]: s_ -= seg[i]; i += 1
            t = s_ / seg[i]; p, q = np.array(prof[i]), np.array(prof[i + 1]); m = p + (q - p) * t
            x = ((k * 0.618034 + rng.uniform(-0.08, 0.08)) % 1.0 - 0.5) * (1 - 1.1 * half)
            nrm = unit(np.array([0, m[2], m[3]]))
            face = unit(nrm + rng.normal(0, 0.16, 3))
            z = max(half * 0.8, m[1] * height)
            b.spray(np.array([x, m[0] * hd, z]), face, rng.normal(0, 1, 3), half * rng.uniform(0.85, 1.1), unit(nrm + rng.normal(0, 0.18, 3)),
                    rng.uniform(), rng.uniform(), 0.5 + 0.5 * min(1, z / height), 0.12)
        b.mesh(f'{name}_{lod}')


def clump(name, seed, stems, height, clear, spread, trunk_r, per_stem, cr, leaves, leaf_size, bark=0.0, bands=False, core=0.72, crook=0.15, mulch=0):
    """Several stems from one foot, each carrying its own boughs: birch clumps, crabapples, and with one stem a young tree.
    clear: height of the lowest boughs, spread: how far the stems lean out, cr: bough radius at the bottom and the top."""
    for lod, (kc, ks, sides, branches) in enumerate(LODS):
        rng = np.random.default_rng(seed); b = Builder(); clusters = []
        for i in range(stems):
            a = 2 * math.pi * i / stems + rng.uniform(-0.3, 0.3); out = np.array([math.cos(a), math.sin(a), 0]) * (stems > 1)
            top = height * rng.uniform(0.86, 1.0) if stems > 1 else height
            turn = rng.uniform(-1, 1, 2) * crook
            def at(t): # leans out quickly at the foot, then rises
                return out * (0.10 + spread * t ** 0.8) + UP * (top - cr[1]) * t + np.array([turn[0], turn[1], 0]) * math.sin(t * 5)
            n = 9 if lod == 0 else 4
            ts = np.linspace(0, 1, n + 1)
            first = len(b.v)
            b.tube([at(t) - UP * 0.1 * (t == 0) for t in ts], [trunk_r * (1.15 - 0.85 * t) for t in ts], max(4, sides - 2))
            for k in range(first, len(b.v)):
                ring = (k - first) // max(4, sides - 2)
                b.leaf[k] = (bark, 0.5, 0); b.ao[k] = (0.55 if bands and lod == 0 and ring % 3 == 1 else 0.95) if bark else 0.8
            for k in range(per_stem):
                t = (k + 0.5) / per_stem; z = clear + (top - cr[1] - clear) * t
                hub = at(z / (top - cr[1])); r = cr[0] + (cr[1] - cr[0]) * t
                d = a + (k % 2 * 2 - 1) * 1.1 + rng.uniform(-0.5, 0.5) if stems > 1 else k * 2.4
                c = hub + np.array([math.cos(d), math.sin(d), 0]) * r * (0.62 if k < per_stem - 1 else 0.0)
                clusters.append((c, np.array([r, r, r * 0.8])))
                if branches and lod == 0: b.tube(limb(hub - UP * r * 0.7, c, 0.05, 2, rng), [trunk_r * 0.4, trunk_r * 0.25, trunk_r * 0.1], 3)
        lo = min(c[2] - r[2] for c, r in clusters); wide = max(np.linalg.norm(c[:2]) + r[0] for c, r in clusters)
        crown_c = np.array([0, 0, (lo + height) / 2]); crown_r = np.array([wide, wide, (height - lo) / 2])
        if lod < 2:
            for i, (c, r) in enumerate(clusters): b.blob(c, r * core, (i * 0.618034) % 1.0, 0.62, False)
        else:
            b.blob(crown_c, crown_r * core, 0.5, 0.6, lod == 2)
        scatter(b, clusters, max(leaves * kc, 8), leaf_size * ks * (0.8 if lod > 1 else 1), rng, crown_c, crown_r, fit=1.0)
        if mulch: apron(b, mulch, 10 if lod == 0 else 6, rng)
        b.mesh(f'{name}_{lod}')


def apron(b, r, sides, rng):
    """Low mound of bark mulch; its rim lies below the ground. _LEAF.x = 0.5 with z = 0 is the mark for mulch."""
    vs = [UP * 0.10] + [np.array([math.cos(2 * math.pi * k / sides), math.sin(2 * math.pi * k / sides), 0]) * r * rng.uniform(0.9, 1.1) - UP * 0.07 for k in range(sides)]
    base = len(b.v)
    for v in vs: b.v.append(v); b.n.append(UP); b.leaf.append((0.5, 0.5, 0)); b.ao.append(1.0); b.card.append((0, 0, 0))
    b.f += [(base, base + 1 + k, base + 1 + (k + 1) % sides) for k in range(sides)]


def arborvitae(name, seed, height, r):
    """Dense evergreen cone that starts at the ground, for screens."""
    for lod, (cnt, half) in enumerate([(260, 0.19), (80, 0.32), (22, 0.55), (0, 0)]):
        rng = np.random.default_rng(seed); b = Builder()
        prof = [(0.05, 0.70), (0.16, 1.0), (0.45, 0.80), (0.75, 0.46), (1.0, 0.04)] # (height, radius)
        rad = lambda t: np.interp(t, [p[0] for p in prof], [p[1] for p in prof]) * r
        k_ = 0.86 if lod < 3 else 1.0
        sides = [8, 7, 6, 5][lod]
        for i in range(len(prof) - 1): # a flared ring per level, all in one closed look
            (z0, r0), (z1, r1) = prof[i], prof[i + 1]
            b.skirt(z0 * height, z1 * height * (0.97 if i == len(prof) - 2 else 1), r0 * r * k_, r1 * r * k_, sides, 0.3, 0.55 + 0.12 * i, 0.3)
        for k in range(cnt):
            t = 0.04 + 0.94 * ((k + rng.uniform()) / cnt) ** 1.35; a = k * 2.39996
            d = np.array([math.cos(a), math.sin(a), 0]); nrm = unit(d + UP * 0.35)
            b.spray(d * rad(t) * 0.92 + UP * max(t * height, half * 0.7), unit(nrm + rng.normal(0, 0.2, 3)), UP + rng.normal(0, 0.2, 3),
                    half * (1.1 - 0.5 * t), nrm, rng.uniform(), rng.uniform(), 0.6 + 0.4 * t, 0.12)
        b.mesh(f'{name}_{lod}')


def shrub(name, seed, blobs, sprays):
    """Loose mound about 1.3 m wide on a mulch apron. blobs: (x, y, radius, height)."""
    for lod, (kc, half) in enumerate([(1, 0.17), (0.33, 0.29), (0.1, 0.48), (0, 0)]):
        rng = np.random.default_rng(seed); b = Builder()
        for i, (x, y, r, h) in enumerate(blobs):
            if lod < 3: b.blob(np.array([x, y, h * 0.42]), np.array([r * 0.86, r * 0.86, h * 0.52]), i * 0.31 % 1, 0.62, lod == 0)
        if lod == 3: b.blob(np.array([0, 0, 0.36]), np.array([0.66, 0.6, 0.46]), 0.3, 0.75, False)
        area = sum(r * h for _, _, r, h in blobs)
        for i, (x, y, r, h) in enumerate(blobs):
            n = round(sprays * kc * r * h / area)
            for k in range(n):
                z = 0.98 - 1.05 * (k + rng.uniform(0.1, 0.9)) / n; a = k * 2.39996 + i; s = math.sqrt(1 - z * z)
                d = np.array([s * math.cos(a), s * math.sin(a), z])
                p = np.array([x, y, h * 0.42]) + d * np.array([r, r, h * 0.56]) * rng.uniform(0.86, 1.08); p[2] = max(p[2], half * 0.6)
                nrm = unit(d + UP * 0.25)
                b.spray(p, unit(nrm + rng.normal(0, 0.3, 3)), rng.normal(0, 1, 3) + UP, half * rng.uniform(0.8, 1.15), nrm, rng.uniform(), rng.uniform(), 0.55 + 0.45 * min(1, p[2] / 0.8))
        if lod < 3: apron(b, 0.98, 9 if lod == 0 else 6, rng)
        b.mesh(f'{name}_{lod}')


bpy.ops.wm.read_factory_settings(use_empty=True)
MAPLE = [(0.16, 0.70, 7, 1.35), (0.45, 0.72, 7, 1.5), (0.73, 0.44, 5, 1.45), (0.90, 0.0, 1, 1.35)]
OAK = [(0.12, 0.72, 6, 1.45), (0.33, 0.84, 7, 1.65), (0.56, 0.72, 6, 1.7), (0.77, 0.44, 4, 1.6), (0.92, 0.0, 1, 1.4)]
broadleaf('maple_a', 11, 9.6, 2.9, 3.5, 0.30, MAPLE, 1300, 0.33)
broadleaf('maple_b', 23, 8.6, 2.5, 3.9, 0.32, MAPLE, 1300, 0.34)
broadleaf('oak_a', 37, 14.0, 4.2, 4.1, 0.40, OAK, 1500, 0.41)
broadleaf('oak_b', 41, 12.6, 3.6, 4.6, 0.44, OAK, 1500, 0.42)
pine('pine_a', 53, 16.5, 2.4, 3.6, 0.30, 13, 1500, 0.36)
pine('pine_b', 67, 14.0, 1.9, 3.2, 0.27, 11, 1250, 0.36)
hedge('hedge_a', 71, 0.95, 1.0)
clump('birch_a', 83, 4, 11.0, 3.2, 1.5, 0.12, 5, (1.25, 0.8), 900, 0.27, bark=1.0, bands=True, core=0.5)
clump('crab_a', 97, 4, 4.4, 1.7, 1.45, 0.11, 3, (1.15, 0.85), 620, 0.24, crook=0.22)
clump('young_a', 101, 1, 5.6, 2.0, 0, 0.065, 6, (0.95, 0.5), 420, 0.23, core=0.66, crook=0.03, mulch=0.85)
arborvitae('arbor_a', 103, 3.2, 0.62)
shrub('shrub_a', 107, [(-0.24, 0.05, 0.42, 0.82), (0.26, -0.10, 0.44, 0.95), (0.08, 0.27, 0.36, 0.70)], 64)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_attributes=True,
                          export_materials='NONE', export_normals=True, export_texcoords=False, export_animations=False)
print('wrote', OUT, os.path.getsize(OUT))
