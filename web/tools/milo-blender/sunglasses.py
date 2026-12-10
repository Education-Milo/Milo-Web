"""Lunettes de soleil de Milo (`sunglasses`) : monture noire brillante façon
« wayfarer » (verres trapézoïdaux, haut de monture plus épais), verres miroir
bleu nuit, branches toutes droites.

Comme les lunettes 3D et les lunettes pixel : la monture est plus large que
le visage, et ses branches partent tout droit vers l'arrière, à plat, sans
toucher la tête. La face avant est posée juste devant le museau (rayons lancés
de face sur le corps au repos).

Monture et pont : des profils 2D (courbes) épaissis et arrondis, convertis en
maillage. Accrochées à l'os `head`. Relancer le script remplace les lunettes
existantes. À lancer dans Blender, MiloV15.blend ouvert.
Repère du rig : Milo regarde -Y, sa gauche est +X, Z en haut."""
import bpy, bmesh, math
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

P = globals().get("PARAMS", {})
NAME = "sunglasses"
BONE = "head"
LENS = P.get("lens", {"cx": 0.95, "cz": 5.5, "top": 0.72, "bottom": 0.6, "h": 0.46})
RIM = P.get("rim", {"side": 0.085, "top": 0.15})     # épaisseur de la monture autour du verre
DEPTH = P.get("depth", 0.11)                         # épaisseur de la face avant
GAP = P.get("gap", 0.05)                             # écart minimal avec le visage
HINGE_X = P.get("hinge_x", 1.9)                      # branches : à l'extérieur des joues
TEMPLE_END = P.get("temple_end", 0.75)               # y du bout des branches
TEMPLE = P.get("temple", {"w": 0.085, "h": 0.16})
FRAME_COLOR = P.get("frame", "#141417")
LENS_COLOR = P.get("lens_color", "#26307A")


def srgb(hex_):
    def lin(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(lin(int(hex_[i:i + 2], 16)) for i in (1, 3, 5))


def material(name, hex_, rough, metal=0.0, coat=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    col = srgb(hex_)
    b.inputs["Base Color"].default_value = (*col, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    m.diffuse_color = (*col, 1)
    m.use_backface_culling = True
    return m


def lens_outline(side, n=72):
    """Contour d'un verre (x, z), sens trigonométrique vu de face : haut presque
    droit et plus large, bas arrondi, coin extérieur du haut un peu relevé"""
    pts = []
    for k in range(n):
        t = 2 * math.pi * k / n
        c, s = math.cos(t), math.sin(t)
        # « squircle » : coins arrondis, côtés presque droits
        sx = math.copysign(abs(c) ** 0.55, c)
        sz = math.copysign(abs(s) ** (0.45 if s > 0 else 0.8), s)
        half_w = LENS["bottom"] + (LENS["top"] - LENS["bottom"]) * (sz + 1) / 2
        x = sx * half_w
        z = sz * LENS["h"]
        # coin extérieur du haut relevé (côté de la charnière)
        outer = x * side > 0
        if outer and sz > 0:
            z += 0.06 * (abs(x) / LENS["top"]) ** 2 * sz
        pts.append((side * LENS["cx"] + x, LENS["cz"] + z))
    return pts if side > 0 else pts[::-1]


def offset(pts, dist):
    """Contour décalé vers l'extérieur ; `dist(nx, nz)` selon la direction"""
    n = len(pts)
    out = []
    area = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    sign = 1 if area > 0 else -1
    for i in range(n):
        x0, z0 = pts[i - 1]
        x1, z1 = pts[(i + 1) % n]
        tx, tz = x1 - x0, z1 - z0
        length = math.hypot(tx, tz) or 1
        nx, nz = sign * tz / length, -sign * tx / length
        d = dist(nx, nz)
        out.append((pts[i][0] + nx * d, pts[i][1] + nz * d))
    return out


def solid_from_outlines(outlines, y_front, depth, bevel):
    """Profil 2D (contours dans le plan x, z ; les contours intérieurs font des
    trous) épaissi vers l'arrière depuis y_front, arêtes arrondies"""
    cu = bpy.data.curves.new("__sg_profile", "CURVE")
    cu.dimensions = "2D"
    cu.fill_mode = "BOTH"
    cu.extrude = depth / 2 - bevel
    cu.bevel_depth = bevel
    cu.bevel_resolution = 3
    for outline in outlines:
        sp = cu.splines.new("POLY")
        sp.points.add(len(outline) - 1)
        for p, (x, z) in zip(sp.points, outline):
            p.co = (x, z, 0, 1)
        sp.use_cyclic_u = True
    ob = bpy.data.objects.new("__sg_profile", cu)
    bpy.context.scene.collection.objects.link(ob)
    # plan x, z du contour → monde ; épaisseur le long de -Y (vers l'arrière : +Y)
    ob.rotation_euler = (math.radians(90), 0, 0)
    ob.location = (0, y_front + depth / 2, 0)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    me.transform(ob.matrix_world)
    bpy.data.objects.remove(ob)
    bpy.data.curves.remove(cu)
    return me


def rounded_box(bm, a, b, w, h, mat, sides=12):
    """Barre droite de a à b, section en rectangle arrondi (w × h), bouts arrondis"""
    axis = (b - a).normalized()
    up = Vector((0, 0, 1))
    side = axis.cross(up).normalized()
    up = side.cross(axis).normalized()
    section = []
    for k in range(sides):
        t = 2 * math.pi * k / sides
        c, s = math.cos(t), math.sin(t)
        section.append((math.copysign(abs(c) ** 0.6, c) * w / 2, math.copysign(abs(s) ** 0.6, s) * h / 2))
    rings = []
    length = (b - a).length
    # (les bouts se referment en dôme : quelques anneaux qui rétrécissent)
    stations = [(0.0, 0.55), (0.012, 0.85), (0.03, 1.0), (length - 0.03, 1.0), (length - 0.012, 0.85), (length, 0.55)]
    for d, k_ in stations:
        c = a + axis * d
        rings.append([bm.verts.new(c + side * (x * k_) + up * (z * k_)) for x, z in section])
    for i in range(len(rings) - 1):
        for k in range(sides):
            f = bm.faces.new([rings[i][k], rings[i][(k + 1) % sides], rings[i + 1][(k + 1) % sides], rings[i + 1][k]])
            f.material_index = mat
            f.smooth = True
    for ring, rev in ((rings[0], True), (rings[-1], False)):
        f = bm.faces.new(list(reversed(ring)) if rev else ring)
        f.material_index = mat
        f.smooth = True


rig = bpy.data.objects["rig"]
prev_pose = rig.data.pose_position
rig.data.pose_position = "REST"
bpy.context.view_layer.update()
try:
    dg = bpy.context.evaluated_depsgraph_get()
    body = bpy.data.objects["Milo"]
    ev = body.evaluated_get(dg)
    me_body = ev.to_mesh()
    bvh = BVHTree.FromPolygons([body.matrix_world @ v.co for v in me_body.vertices], [list(p.vertices) for p in me_body.polygons])
    ev.to_mesh_clear()

    def face_y(x, z):
        hit = bvh.ray_cast(Vector((x, -10, z)), Vector((0, 1, 0)))
        return hit[0].y if hit[0] else None

    def side_x(y, z):
        hit = bvh.ray_cast(Vector((10, y, z)), Vector((-1, 0, 0)))
        return hit[0].x if hit[0] else 0.0

    # --- contours : verres, monture autour (plus épaisse en haut), pont, tenons
    lenses = {s: lens_outline(s) for s in (-1, 1)}
    rims = {s: offset(lenses[s], lambda nx, nz: RIM["side"] + (RIM["top"] - RIM["side"]) * max(0.0, nz) ** 1.5) for s in (-1, 1)}
    top_z = max(z for x, z in rims[1])
    inner_x = min(x for x, z in rims[1] if z > LENS["cz"])
    bridge = []
    for k in range(48):
        t = 2 * math.pi * k / 48
        c, s = math.cos(t), math.sin(t)
        x = math.copysign(abs(c) ** 0.4, c) * (inner_x + 0.08)
        z = LENS["cz"] + LENS["h"] * 0.55 + math.copysign(abs(s) ** 0.4, s) * 0.1 + 0.05 * (1 - (x / (inner_x + 0.08)) ** 2)
        bridge.append((x, z))
    hinge_z = LENS["cz"] + LENS["h"] * 0.62
    tabs = {}
    for s in (-1, 1):
        outer_edge = max(abs(x) for x, z in rims[s])
        pts = []
        for k in range(32):
            t = 2 * math.pi * k / 32
            c, sn = math.cos(t), math.sin(t)
            x = (outer_edge - 0.12 + HINGE_X + 0.02) / 2 + math.copysign(abs(c) ** 0.4, c) * (HINGE_X + 0.02 - (outer_edge - 0.12)) / 2
            z = hinge_z + math.copysign(abs(sn) ** 0.4, sn) * (TEMPLE["h"] * 0.75)
            pts.append((s * x, z))
        tabs[s] = pts if s > 0 else pts[::-1]

    # --- plan de la face avant : juste devant le visage partout
    need = []
    for s in (-1, 1):
        for x, z in rims[s] + lenses[s]:
            fy = face_y(x, z)
            if fy is not None:
                need.append(fy - GAP)
        for f in (0.3, 0.6):
            for x, z in lenses[s]:
                fy = face_y(LENS["cx"] * s + (x - LENS["cx"] * s) * f, LENS["cz"] + (z - LENS["cz"]) * f)
                if fy is not None:
                    need.append(fy - GAP)
    for x, z in bridge:
        fy = face_y(x, z)
        if fy is not None:
            need.append(fy - GAP)
    back_y = min(need)
    y_front = back_y - DEPTH

    # --- maillages : monture (deux cercles + pont + tenons), verres, branches
    parts = [solid_from_outlines([rims[s], lenses[s]], y_front, DEPTH, 0.025) for s in (-1, 1)]
    parts.append(solid_from_outlines([bridge], y_front + 0.01, DEPTH - 0.02, 0.02))
    parts += [solid_from_outlines([tabs[s]], y_front, DEPTH + 0.06, 0.025) for s in (-1, 1)]
    bm = bmesh.new()
    MAT_FRAME, MAT_LENS = 0, 1
    for me in parts:
        bm_part = bmesh.new()
        bm_part.from_mesh(me)
        for f in bm_part.faces:
            f.material_index = MAT_FRAME
            f.smooth = True
        tmp = bpy.data.meshes.new("__sg_tmp")
        bm_part.to_mesh(tmp)
        bm_part.free()
        bm.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)
        bpy.data.meshes.remove(me)

    # verres : un peu en retrait dans la monture, légèrement bombés vers l'avant
    for s in (-1, 1):
        ring = lenses[s]
        cx = sum(x for x, z in ring) / len(ring)
        cz = sum(z for x, z in ring) / len(ring)
        lens_y = y_front + DEPTH * 0.4
        outer = [bm.verts.new((x, lens_y, z)) for x, z in ring]
        mid = [bm.verts.new((cx + (x - cx) * 0.55, lens_y - 0.025, cz + (z - cz) * 0.55)) for x, z in ring]
        center = bm.verts.new((cx, lens_y - 0.035, cz))
        n = len(ring)
        for k in range(n):
            k1 = (k + 1) % n
            for f in (bm.faces.new([outer[k], outer[k1], mid[k1], mid[k]]), bm.faces.new([mid[k], mid[k1], center])):
                f.material_index = MAT_LENS
                f.smooth = True

    # branches : tout droit vers l'arrière, à plat, hors de la tête
    temple_x = HINGE_X - TEMPLE["w"] / 2
    clear = min(temple_x - TEMPLE["w"] / 2 - side_x(y, hinge_z) for y in [y_front + 0.2 + 0.05 * i for i in range(40)] if y < TEMPLE_END)
    for s in (-1, 1):
        a = Vector((s * temple_x, y_front + DEPTH + 0.02, hinge_z))
        b = Vector((s * temple_x, TEMPLE_END, hinge_z - 0.02))
        rounded_box(bm, a, b, TEMPLE["w"], TEMPLE["h"], MAT_FRAME)

    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    for f in bm.faces:                        # verres tournés vers l'avant
        if f.material_index == MAT_LENS and f.normal.y > 0:
            f.normal_flip()
    bm.normal_update()

    lo = Vector((min(v.co.x for v in bm.verts), min(v.co.y for v in bm.verts), min(v.co.z for v in bm.verts)))
    hi = Vector((max(v.co.x for v in bm.verts), max(v.co.y for v in bm.verts), max(v.co.z for v in bm.verts)))
    origin = Vector(((lo.x + hi.x) / 2, lo.y, (lo.z + hi.z) / 2))
    for v in bm.verts:
        v.co -= origin

    old = bpy.data.objects.get(NAME)
    if old:
        om = old.data
        bpy.data.objects.remove(old)
        if om.users == 0:
            bpy.data.meshes.remove(om)
    mesh = bpy.data.meshes.new(NAME)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(material("Soleil_Monture", FRAME_COLOR, 0.28, coat=0.3))
    # verres miroir : métalliques (le site leur donne des reflets, cf. applyMetalReflections)
    mesh.materials.append(material("Soleil_Verre", LENS_COLOR, 0.12, metal=0.85))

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
              "y_front": round(y_front, 3), "temple_clearance": round(clear, 3),
              "bbox": [[round(c, 2) for c in lo], [round(c, 2) for c in hi]]}
finally:
    rig.data.pose_position = prev_pose
    bpy.context.view_layer.update()
