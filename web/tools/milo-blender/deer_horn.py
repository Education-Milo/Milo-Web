"""Bois de renne de Milo (`deer_horn`) : deux bois arrondis, façon
dessin animé, plantés sur le dessus de la tête, juste devant les oreilles et
un peu vers l'intérieur (ils ne touchent pas les oreilles, même quand elles
bougent). Chaque bois : un merrain qui monte en s'écartant puis repart un peu
vers l'arrière, un andouiller vers l'avant et un autre vers l'intérieur, en
haut. Accrochés à l'os `head`, comme les chapeaux.

Relancer le script remplace les bois existants. À lancer dans Blender,
MiloV15.blend ouvert ; le rig repasse ensuite dans sa pose d'avant."""
import bpy, bmesh, math
from mathutils import Vector, Matrix

NAME = "deer_horn"
BONE = "head"
BROWN = (0.333, 0.144, 0.045, 1)     # brun caramel (#9C6A3C)


def catmull(points, samples):
    """Courbe de Catmull-Rom (centripète) par les points, à pas constant"""
    pts = [Vector(p) for p in points]
    pts = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    dense = []
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = pts[i - 1], pts[i], pts[i + 1], pts[i + 2]
        t0 = 0.0
        t1 = t0 + max((p1 - p0).length ** 0.5, 1e-4)
        t2 = t1 + max((p2 - p1).length ** 0.5, 1e-4)
        t3 = t2 + max((p3 - p2).length ** 0.5, 1e-4)
        for k in range(30):
            t = t1 + (t2 - t1) * k / 30
            a1 = p0 * ((t1 - t) / (t1 - t0)) + p1 * ((t - t0) / (t1 - t0))
            a2 = p1 * ((t2 - t) / (t2 - t1)) + p2 * ((t - t1) / (t2 - t1))
            a3 = p2 * ((t3 - t) / (t3 - t2)) + p3 * ((t - t2) / (t3 - t2))
            b1 = a1 * ((t2 - t) / (t2 - t0)) + a2 * ((t - t0) / (t2 - t0))
            b2 = a2 * ((t3 - t) / (t3 - t1)) + a3 * ((t - t1) / (t3 - t1))
            dense.append(b1 * ((t2 - t) / (t2 - t1)) + b2 * ((t - t1) / (t2 - t1)))
    dense.append(pts[-2])
    acc = [0.0]
    for a, b in zip(dense, dense[1:]):
        acc.append(acc[-1] + (b - a).length)
    out, j = [], 0
    for i in range(samples):
        s = acc[-1] * i / (samples - 1)
        while j < len(acc) - 2 and acc[j + 1] < s:
            j += 1
        f = (s - acc[j]) / max(acc[j + 1] - acc[j], 1e-9)
        out.append(dense[j].lerp(dense[j + 1], f))
    return out


def tube(bm, path, r0, r1, sides):
    """Tube effilé (rayon r0 → r1) le long du chemin, base enfoncée, bout arrondi"""
    tangents = [(path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized() for i in range(len(path))]
    ref = Vector((0, 0, 1)) if abs(tangents[0].z) < 0.9 else Vector((1, 0, 0))
    n = (ref - tangents[0] * ref.dot(tangents[0])).normalized()
    normals = [n]
    for i in range(len(path) - 1):          # repères de double réflexion
        v1 = path[i + 1] - path[i]
        c1 = v1.dot(v1)
        rl = normals[i] - v1 * (2 / c1 * v1.dot(normals[i]))
        tl = tangents[i] - v1 * (2 / c1 * v1.dot(tangents[i]))
        v2 = tangents[i + 1] - tl
        c2 = v2.dot(v2)
        normals.append((rl - v2 * (2 / c2 * v2.dot(rl))).normalized() if c2 > 1e-12 else rl.normalized())
    rings = []
    for i, (c, t, nn) in enumerate(zip(path, tangents, normals)):
        u = i / (len(path) - 1)
        r = r0 + (r1 - r0) * (u ** 0.85)
        b = t.cross(nn)
        rings.append([bm.verts.new(c + (nn * math.cos(a) + b * math.sin(a)) * r)
                      for a in (2 * math.pi * j / sides for j in range(sides))])
    for i in range(len(rings) - 1):
        for j in range(sides):
            bm.faces.new((rings[i][j], rings[i][(j + 1) % sides], rings[i + 1][(j + 1) % sides], rings[i + 1][j]))
    # bout arrondi : demi-sphère en trois anneaux
    last, c, t, nn = rings[-1], path[-1], tangents[-1], normals[-1]
    b = t.cross(nn)
    for k in (1, 2):
        ang = k * math.pi / 6
        ring = [bm.verts.new(c + t * (r1 * math.sin(ang)) + (nn * math.cos(a) + b * math.sin(a)) * (r1 * math.cos(ang)))
                for a in (2 * math.pi * j / sides for j in range(sides))]
        for j in range(sides):
            bm.faces.new((last[j], last[(j + 1) % sides], ring[(j + 1) % sides], ring[j]))
        last = ring
    tip = bm.verts.new(c + t * r1)
    for j in range(sides):
        bm.faces.new((last[j], last[(j + 1) % sides], tip))
    # base (enfoncée dans la tête) : fermée aussi
    base = bm.verts.new(path[0] - tangents[0] * r0 * 0.3)
    for j in range(sides):
        bm.faces.new((rings[0][(j + 1) % sides], rings[0][j], base))
    return path


# merrain, puis andouillers (partent d'un point du merrain), côté gauche (+x).
# Le merrain monte devant l'oreille puis s'écarte au-dessus de sa pointe.
BEAM = [(0.5, -0.5, 6.62), (0.58, -0.58, 7.15), (0.74, -0.62, 7.6), (1.0, -0.58, 7.98), (1.28, -0.48, 8.24), (1.5, -0.38, 8.34)]
BEAM_R = (0.17, 0.095)
TINES = [
    # (point de départ sur le merrain 0..1, points suivants, rayon de base)
    (0.3, [(0.8, -0.95, 7.56), (0.9, -1.12, 7.84)], 0.12),
    (0.6, [(0.98, -0.66, 8.36), (0.96, -0.7, 8.66)], 0.115),
    (0.83, [(1.38, -0.5, 8.58), (1.41, -0.48, 8.8)], 0.1),
]
TINE_TIP = 0.07

rig = bpy.data.objects["rig"]
prev_pose = rig.data.pose_position
rig.data.pose_position = "REST"
bpy.context.view_layer.update()
try:
    old = bpy.data.objects.get(NAME)
    if old:
        old_mesh = old.data
        bpy.data.objects.remove(old)
        if old_mesh and old_mesh.users == 0:
            bpy.data.meshes.remove(old_mesh)

    bm = bmesh.new()
    for side in (1, -1):
        mirror = lambda p: (side * p[0], p[1], p[2])
        beam = catmull([mirror(p) for p in BEAM], 30)
        tube(bm, beam, BEAM_R[0], BEAM_R[1], 14)
        for at, pts, r0 in TINES:
            start = beam[round(at * (len(beam) - 1))]
            # (départ un peu à l'intérieur du merrain : la jonction est propre)
            first = Vector(mirror(pts[0]))
            begin = start + (first - start).normalized() * 0.04
            path = catmull([tuple(begin)] + [mirror(p) for p in pts], 14)
            tube(bm, path, r0, TINE_TIP, 12)

    for f in bm.faces:
        f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    lo = Vector((min(v.co.x for v in bm.verts), min(v.co.y for v in bm.verts), min(v.co.z for v in bm.verts)))
    hi = Vector((max(v.co.x for v in bm.verts), max(v.co.y for v in bm.verts), max(v.co.z for v in bm.verts)))
    origin = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
    for v in bm.verts:
        v.co -= origin
    mesh = bpy.data.meshes.new(NAME)
    bm.to_mesh(mesh)
    bm.free()

    m = bpy.data.materials.get("Bois_Renne") or bpy.data.materials.new("Bois_Renne")
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = BROWN
    bsdf.inputs["Roughness"].default_value = 0.6
    bsdf.inputs["Metallic"].default_value = 0.0
    m.diffuse_color = BROWN
    mesh.materials.append(m)

    obj = bpy.data.objects.new(NAME, mesh)
    (bpy.data.collections.get("Assets") or bpy.context.scene.collection).objects.link(obj)
    obj.matrix_world = Matrix.Translation(origin)
    bpy.context.view_layer.update()
    world = obj.matrix_world.copy()
    obj.parent = rig
    obj.parent_type = "BONE"
    obj.parent_bone = BONE
    bpy.context.view_layer.update()
    obj.matrix_world = world
    result = {"object": obj.name, "verts": len(mesh.vertices), "faces": len(mesh.polygons),
              "bbox": [[round(c, 2) for c in lo], [round(c, 2) for c in hi]]}
finally:
    rig.data.pose_position = prev_pose
    bpy.context.view_layer.update()
