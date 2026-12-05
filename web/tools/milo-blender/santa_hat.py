"""Bonnet de Père Noël de Milo (`santa_hat`) : un gros bonnet posé de travers
sur la tête, qui avale l'oreille gauche de Milo pendant que la droite dépasse,
la pointe retombant sur le côté avec son pompon (comme un chat coiffé pour
Noël).

  - La bordure de fourrure suit la surface réelle de la tête (rayons lancés
    sur le corps au repos, dans un plan incliné) : au-dessus des sourcils
    devant, à l'intérieur de l'oreille droite, sous l'oreille gauche.
  - Le cône de velours part de cette bordure, monte par-dessus l'oreille
    gauche, se couche vers l'extérieur et retombe.
  - Bonnet souple (modificateur Armature, comme les sweats) : la bordure suit
    la tête, la partie qui enveloppe l'oreille suit en partie l'oreille. Les
    oreilles de Milo tournent jusqu'à ~50° dans certaines animations : un
    bonnet rigide serait transpercé.

Relancer le script remplace le bonnet existant. À lancer dans Blender,
MiloV15.blend ouvert ; le rig repasse ensuite dans sa pose d'avant."""
import bpy, bmesh, math
from mathutils import Vector, Matrix, noise
from mathutils.bvhtree import BVHTree

NAME = "santa_hat"
HEAD, EAR = "DEF-head", "DEF-Ear.L"
RED = (0.45, 0.006, 0.014, 1)       # rouge velours (#B3121F)
FUR = (0.93, 0.92, 0.88, 1)         # fourrure blanc cassé (comme la toque)

# Plan de la bordure : centre, inclinaison (côté gauche plus bas, devant un
# peu plus haut que derrière)
PLANE_C = Vector((0.88, -0.05, 6.42))
TILT_SIDE = math.radians(22.5)
TILT_FRONT = math.radians(10)
# Ligne centrale du cône (monde, au repos) après son départ du centre du
# contour de la tête : il monte au-dessus de l'oreille gauche, se couche en
# une courbe souple vers l'extérieur et retombe sur le côté
SPINE_AFTER = [(1.3, 0.04, 7.1), (1.5, 0.05, 7.85), (1.95, 0.08, 8.34), (2.5, 0.1, 8.28),
               (2.82, 0.1, 7.8), (2.92, 0.08, 7.2)]
TIP_RADIUS = 0.11          # rayon au bout de la pointe ; à la base : celui du contour
TAPER = 0.85               # forme de l'effilement (1 : cône droit ; moins : reste large plus haut)
MORPH_END = 0.3            # au-delà, les anneaux sont des cercles autour de la ligne centrale
EAR_WEIGHT = 0.95         # part de l'oreille dans le haut du bonnet (il suit l'oreille)


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def table(x, keys):
    if x <= keys[0][0]:
        return keys[0][1]
    for (x0, v0), (x1, v1) in zip(keys, keys[1:]):
        if x <= x1:
            return v0 + (v1 - v0) * smooth((x - x0) / (x1 - x0))
    return keys[-1][1]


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
        for k in range(40):
            t = t1 + (t2 - t1) * k / 40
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


def rmf(path, t0, n0):
    """Repères qui tournent le moins possible (double réflexion)"""
    tangents = [t0.normalized()] + [(path[min(i + 1, len(path) - 1)] - path[i - 1]).normalized() for i in range(1, len(path))]
    normals = [(n0 - tangents[0] * n0.dot(tangents[0])).normalized()]
    for i in range(len(path) - 1):
        v1 = path[i + 1] - path[i]
        c1 = v1.dot(v1)
        rl = normals[i] - v1 * (2 / c1 * v1.dot(normals[i]))
        tl = tangents[i] - v1 * (2 / c1 * v1.dot(tangents[i]))
        v2 = tangents[i + 1] - tl
        c2 = v2.dot(v2)
        normals.append((rl - v2 * (2 / c2 * v2.dot(rl))).normalized() if c2 > 1e-12 else rl.normalized())
    return tangents, normals


def material(name, color, rough):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = 0.0
    m.diffuse_color = color
    return m


def fluffy(v, scale, amount, seed):
    q = v * scale + Vector((seed, seed * 1.7, seed * 2.3))
    return amount * (noise.noise(q) * 0.7 + noise.noise(q * 2.3) * 0.3)


rig = bpy.data.objects["rig"]
prev_pose = rig.data.pose_position
rig.data.pose_position = "REST"
bpy.context.view_layer.update()
try:
    # --- corps au repos
    dg = bpy.context.evaluated_depsgraph_get()
    verts, polys = [], []
    for name in ("Milo", "Milo_torse"):
        o = bpy.data.objects[name]
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        base = len(verts)
        verts += [o.matrix_world @ v.co for v in me.vertices]
        polys += [[base + i for i in p.vertices] for p in me.polygons]
        ev.to_mesh_clear()
    body = BVHTree.FromPolygons(verts, polys)

    # --- plan incliné de la bordure et contour de la tête dans ce plan
    n = Vector((math.tan(TILT_SIDE), math.tan(TILT_FRONT), 1)).normalized()
    u = (Vector((1, 0, 0)) - n * n.x).normalized()     # vers la gauche de Milo (+X), dans le plan
    v = n.cross(u)                                      # vers l'arrière, dans le plan
    SEG = 64
    rho = []
    for i in range(SEG):
        a = 2 * math.pi * i / SEG
        d = u * math.cos(a) + v * math.sin(a)
        hit = body.ray_cast(PLANE_C, d, 4.0)
        rho.append(hit[3] if hit[0] else 1.3)
    # (lissé : pas de pointes là où l'oreille rejoint la tête)
    for _ in range(4):
        rho = [sorted(rho[(i + k) % SEG] for k in (-2, -1, 0, 1, 2))[2] for i in range(SEG)]
        rho = [(rho[i - 1] + 2 * rho[i] + rho[(i + 1) % SEG]) / 4 for i in range(SEG)]
    rho = [max(0.6, min(1.7, r)) for r in rho]
    dirs = [u * math.cos(2 * math.pi * i / SEG) + v * math.sin(2 * math.pi * i / SEG) for i in range(SEG)]

    bm = bmesh.new()
    # poids de l'oreille, posé sur chaque sommet (le reste va à la tête)
    ear_layer = bm.verts.layers.float.new("poids_oreille")
    mat_red = material("Bonnet_Rouge", RED, 0.82)
    mat_fur = material("Bonnet_Fourrure", FUR, 0.95)

    # --- cône de velours : part du contour de la tête (sa forme, centrée sur
    #     son vrai centre), devient rond en montant et s'effile régulièrement.
    #     Pas de plis ajoutés : un velours lisse, comme le reste de Milo.
    hug = [PLANE_C + dirs[j] * (rho[j] + 0.03) for j in range(SEG)]
    hug_c = sum(hug, Vector()) / SEG
    hug_c = hug_c - n * (hug_c - PLANE_C).dot(n)      # (dans le plan)
    base_shape = [h - hug_c for h in hug]
    base_r = sum(v_.length for v_ in base_shape) / SEG
    spine = catmull([tuple(hug_c)] + SPINE_AFTER, 64)
    tangents, normals = rmf(spine, n, u)
    ear_bone = rig.data.bones[EAR]
    ear_inv = (rig.matrix_world @ ear_bone.matrix_local).inverted()

    def ear_weight(p, s):
        """Part de l'oreille : tout ce qui l'entoure la suit (elle tourne
        jusqu'à ~50°), le haut et la pointe suivent l'ensemble, la base
        côté tête reste sur la tête"""
        q = ear_inv @ p                      # x dehors, y le long de l'oreille, z devant
        along = q.y
        radial = math.hypot(q.x, q.z)
        near = smooth((along + 0.2) / 0.45) * smooth((1.55 - radial) / 0.6)
        top = smooth((s - 0.22) / 0.25)
        return EAR_WEIGHT * max(near, top)

    def smoother(t):
        t = max(0.0, min(1.0, t))
        return t * t * t * (t * (t * 6 - 15) + 10)

    rings = []
    for i, (c, t, nn) in enumerate(zip(spine, tangents, normals)):
        s = i / (len(spine) - 1)
        b = t.cross(nn)
        r = TIP_RADIUS + (base_r - TIP_RADIUS) * (1 - s) ** TAPER
        w_morph = smoother(s / MORPH_END)
        ring = []
        for j in range(SEG):
            a = 2 * math.pi * j / SEG
            from_head = base_shape[j] * (r / base_r)
            round_ = (nn * math.cos(a) + b * math.sin(a)) * r
            p = c + from_head.lerp(round_, w_morph)
            vert = bm.verts.new(p)
            vert[ear_layer] = ear_weight(p, s)
            ring.append(vert)
        rings.append(ring)
    for i in range(len(rings) - 1):
        for j in range(SEG):
            bm.faces.new((rings[i][j], rings[i][(j + 1) % SEG], rings[i + 1][(j + 1) % SEG], rings[i + 1][j])).material_index = 0
    tip = bm.verts.new(spine[-1] + tangents[-1] * 0.04)
    tip[ear_layer] = EAR_WEIGHT
    for j in range(SEG):
        bm.faces.new((rings[-1][j], rings[-1][(j + 1) % SEG], tip)).material_index = 0
    cone_faces = list(bm.faces)

    # --- bordure de fourrure épaisse, posée sur le contour de la tête
    TS = 14
    brim = []
    for j in range(SEG):
        out = dirs[j]
        center = PLANE_C + out * (rho[j] + 0.1)
        row = []
        for k in range(TS):
            b_ = 2 * math.pi * k / TS
            d = out * (math.cos(b_) * 0.24) + n * (math.sin(b_) * 0.28)
            p = center + d
            p = p + d.normalized() * fluffy(p, 4.5, 0.045, 3)
            vert = bm.verts.new(p)
            vert[ear_layer] = 0.0
            row.append(vert)
        brim.append(row)
    for j in range(SEG):
        for k in range(TS):
            bm.faces.new((brim[j][k], brim[(j + 1) % SEG][k], brim[(j + 1) % SEG][(k + 1) % TS], brim[j][(k + 1) % TS])).material_index = 1

    # --- gros pompon au bout de la pointe (rigide : mêmes poids que la pointe)
    pom_c = spine[-1] + tangents[-1] * 0.22
    pom = bmesh.ops.create_icosphere(bm, subdivisions=3, radius=0.3)
    for vert in pom["verts"]:
        d = vert.co.normalized()
        vert.co = pom_c + d * (0.3 + fluffy(d, 3.0, 0.045, 7))
        vert[ear_layer] = EAR_WEIGHT
    for f in {f for vert in pom["verts"] for f in vert.link_faces}:
        f.material_index = 1

    for f in bm.faces:
        f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # --- contrôle au repos : l'oreille gauche dans le cône, la droite dehors
    bm.verts.ensure_lookup_table()
    cone = BVHTree.FromPolygons([vv.co.copy() for vv in bm.verts], [[vv.index for vv in f.verts] for f in cone_faces])
    milo = bpy.data.objects["Milo"]

    def inside(p):
        loc, nor, _, _ = cone.find_nearest(p)
        return loc is not None and (p - loc).dot(nor) < 0

    stats = {}
    for side_name, group in (("gauche", "DEF-Ear.L"), ("droite", "DEF-Ear.R")):
        gi = milo.vertex_groups[group].index
        total = ins = 0
        for mv in milo.data.vertices:
            w = next((g.weight for g in mv.groups if g.group == gi), 0)
            if w < 0.5:
                continue
            p = milo.matrix_world @ mv.co
            if (p - PLANE_C).dot(n) < 0.15:      # (sous la bordure : caché par elle ou par la tête)
                continue
            total += 1
            ins += inside(p)
        stats[side_name] = f"{ins}/{total} dans le bonnet"

    old = bpy.data.objects.get(NAME)
    if old:
        old_mesh = old.data
        bpy.data.objects.remove(old)
        if old_mesh and old_mesh.users == 0:
            bpy.data.meshes.remove(old_mesh)

    mesh = bpy.data.meshes.new(NAME)
    weights = [vv[ear_layer] for vv in bm.verts]
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat_red)
    mesh.materials.append(mat_fur)

    obj = bpy.data.objects.new(NAME, mesh)
    (bpy.data.collections.get("Assets") or bpy.context.scene.collection).objects.link(obj)
    obj.parent = rig
    obj.matrix_parent_inverse = rig.matrix_world.inverted()
    obj.matrix_world = Matrix.Identity(4)
    g_head = obj.vertex_groups.new(name=HEAD)
    g_ear = obj.vertex_groups.new(name=EAR)
    for idx, w in enumerate(weights):
        if w > 0.001:
            g_ear.add([idx], w, "REPLACE")
        if w < 0.999:
            g_head.add([idx], 1 - w, "REPLACE")
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = rig
    result = {"object": obj.name, "verts": len(mesh.vertices), "faces": len(mesh.polygons),
              "contour_rho": [round(min(rho), 2), round(max(rho), 2)], "oreilles": stats}
finally:
    rig.data.pose_position = prev_pose
    bpy.context.view_layer.update()
