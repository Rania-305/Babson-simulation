# Generates assets/nature/lamp.glb: a black lantern post, meshes lamp_0 (near) and lamp_1 (far).
# Run: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P assets/nature/build_lamp.py
# Vertex attribute _GLASS is 1 on the lantern panes and 0 on the ironwork.
import bpy, os, math

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lamp.glb')


def lathe(verts, faces, glass, prof, sides, is_glass=0, turn=0.0):
    """Revolve (radius, height) pairs. Verts are not shared between bands, so profile edges stay crisp."""
    for (r0, z0), (r1, z1) in zip(prof, prof[1:]):
        b = len(verts)
        for r, z in ((r0, z0), (r1, z1)):
            for k in range(sides):
                a = turn + 2 * math.pi * k / sides
                verts.append((r * math.cos(a), r * math.sin(a), z)); glass.append(is_glass)
        for k in range(sides):
            n = (k + 1) % sides
            if r0 < 1e-6: faces.append((b, b + sides + n, b + sides + k))
            elif r1 < 1e-6: faces.append((b + k, b + n, b + sides))
            else: faces.append((b + k, b + n, b + sides + n, b + sides + k))


def bar(verts, faces, glass, p, q, w):
    b = len(verts)
    for x, y, z in (p, q):
        for dx, dy in ((-w, -w), (w, -w), (w, w), (-w, w)):
            verts.append((x + dx, y + dy, z)); glass.append(0)
    for k in range(4):
        n = (k + 1) % 4
        faces.append((b + k, b + n, b + 4 + n, b + 4 + k))


def lamp(name, sides, detail):
    v, f, g = [], [], []
    if detail:
        lathe(v, f, g, [(0.21, 0), (0.21, 0.14), (0.16, 0.2), (0.13, 0.5), (0.15, 0.56), (0.07, 0.7)], sides)
        lathe(v, f, g, [(0.062, 0.7), (0.048, 2.95)], sides)
        lathe(v, f, g, [(0.05, 2.9), (0.095, 2.96), (0.05, 3.03), (0.13, 3.1), (0.15, 3.13)], sides)
    else:
        lathe(v, f, g, [(0.19, 0), (0.13, 0.5), (0.06, 0.6), (0.05, 3.1)], sides)
    # four-sided lantern, wider at the top
    turn = math.pi / 4
    lathe(v, f, g, [(0.17, 3.13), (0.27, 3.62)], 4, 1, turn)
    if detail:
        for k in range(4):
            a = turn + k * math.pi / 2
            c, s = math.cos(a), math.sin(a)
            bar(v, f, g, (0.175 * c, 0.175 * s, 3.12), (0.275 * c, 0.275 * s, 3.63), 0.016)
        lathe(v, f, g, [(0.0, 3.115), (0.19, 3.12), (0.19, 3.15)], 4, 0, turn)
    lathe(v, f, g, [(0.27, 3.6), (0.36, 3.62), (0.33, 3.67), (0.09, 3.88), (0.0, 3.9)], 4, 0, turn)
    if detail: lathe(v, f, g, [(0.03, 3.86), (0.055, 3.94), (0.03, 3.99), (0.0, 4.08)], 6)
    me = bpy.data.meshes.new(name); me.from_pydata(v, [], f)
    me.attributes.new('_GLASS', 'FLOAT', 'POINT').data.foreach_set('value', [float(x) for x in g])
    me.polygons.foreach_set('use_smooth', [len(p.vertices) == 4 and sides > 4 and p.index < sides * 11 for p in me.polygons])
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    print(name, sum(len(p.vertices) - 2 for p in me.polygons), 'tris')


bpy.ops.wm.read_factory_settings(use_empty=True)
lamp('lamp_0', 8, True)
lamp('lamp_1', 4, False)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_attributes=True,
                          export_materials='NONE', export_texcoords=False, export_animations=False)
print('wrote', OUT, os.path.getsize(OUT))
