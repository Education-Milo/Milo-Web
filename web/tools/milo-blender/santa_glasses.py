"""Lunettes du Père Noël de Milo (`santa_glasses`) : fines lunettes rondes en
fil doré, verres clairs, petit pont en arc, branches droites qui finissent
par des embouts noirs recourbés vers le bas (cf. la photo de référence :
lunettes rondes cerclées d'or).

Monture calée sur l'asset `glasses` (lunettes rondes noires), un peu plus
petite (10 %), et tout dans un seul plan, bien à plat face à Milo
(verres non inclinés). Ce plan est avancé juste ce qu'il faut pour que la
monture ne touche jamais le museau (rayons lancés de face sur le corps au
repos). Chaque branche part droit de sa charnière, s'écarte juste assez pour
passer le point le plus large de la tête (elle s'y appuie), continue droit un
peu plus loin, puis son embout noir descend.

Accrochées à l'os `head`, comme les autres lunettes. Relancer le script
remplace les lunettes existantes. À lancer dans Blender, MiloV15.blend
ouvert ; le rig repasse ensuite dans sa pose d'avant.
Repère du rig : Milo regarde -Y, sa gauche est +X, Z en haut."""
import bpy, bmesh, math
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

P = globals().get("PARAMS", {})
NAME = "santa_glasses"
BONE = "head"
# (10 % plus petites que `glasses` : même milieu, cercles et écart réduits)
EYE = Vector(P.get("eye", (0.65, 0.0, 5.435)))   # centre du cercle gauche (y ignoré)
R = P.get("radius", 0.45)            # rayon du cercle (axe du fil)
FRAME_Y = P.get("frame_y", -1.766)   # plan de `glasses` (avancé si le museau l'exige)
WIRE = P.get("wire", 0.03)           # rayon du fil doré
GAP = P.get("gap", 0.03)             # écart minimal monture / visage
LENS_GAP = P.get("lens_gap", 0.03)   # écart minimal verre / visage
HINGE_AT = math.radians(P.get("hinge_at", 20))     # charnière : en haut, côté extérieur
BRIDGE_AT = math.radians(P.get("bridge_at", 165))  # pont : en haut, côté intérieur (comme `glasses`)
BRIDGE_RISE = P.get("bridge_rise", 0.045)          # l'arc du pont monte au-dessus de ses attaches
TEMPLE_GAP = P.get("temple_gap", 0.04)             # écart branche / tête, là où elle s'appuie
TEMPLE_PAST = P.get("temple_past", 0.18)           # la branche continue droit après son appui
TIP_LEN = P.get("tip_len", 0.42)                   # embout noir : longueur sur la partie droite
HOOK = P.get("hook", {"ahead": 0.17, "drop": 0.17, "inward": 0.03})   # puis il descend
GOLD = P.get("gold", "#E9B54E")
GLASS_ALPHA = P.get("glass_alpha", 0.13)


def srgb(hex_):
    def lin(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(lin(int(hex_[i:i + 2], 16)) for i in (1, 3, 5))


def material(name, hex_, rough, metal=0.0, alpha=1.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    col = srgb(hex_)
    b.inputs["Base Color"].default_value = (*col, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Alpha"].default_value = alpha
    m.diffuse_color = (*col, alpha)
    # monture et embouts : volumes fermés (une seule face suffit) ; le verre,
    # une simple plaque, se voit des deux côtés
    m.use_backface_culling = alpha >= 1
    if alpha < 1:
        m.surface_render_method = "BLENDED"   # glTF : alphaMode BLEND
    return m


def catmull(points, n):
    """Courbe lisse passant par les points (Catmull-Rom), n points"""
    pts = [Vector(p) for p in points]
    pts = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    out = []
    segs = len(pts) - 3
    for k in range(n):
        t = k / (n - 1) * segs
        i = min(int(t), segs - 1)
        f = t - i
        p0, p1, p2, p3 = pts[i:i + 4]
        out.append(0.5 * ((2 * p1) + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f
                          + (-p0 + 3 * p1 - 3 * p2 + p3) * f ** 3))
    return out


def tube(bm, path, radius, mat, sides=10, closed=False, cap=True):
    """Tube le long de `path` (repères à rotation minimale), rayon fixe ou
    fonction de t ∈ [0, 1]"""
    n = len(path)
    tans = []
    for i in range(n):
        if closed:
            t = path[(i + 1) % n] - path[i - 1]
        else:
            t = path[min(i + 1, n - 1)] - path[max(i - 1, 0)]
        tans.append(t.normalized())
    ref = Vector((0, 0, 1)) if abs(tans[0].z) < 0.9 else Vector((1, 0, 0))
    nrm = (ref - tans[0] * ref.dot(tans[0])).normalized()
    rings = []
    for i in range(n):
        if i:
            nrm = (nrm - tans[i] * nrm.dot(tans[i])).normalized()
        bin_ = tans[i].cross(nrm)
        r = radius(i / max(n - 1, 1)) if callable(radius) else radius
        rings.append([bm.verts.new(path[i] + (nrm * math.cos(a) + bin_ * math.sin(a)) * r)
                      for a in (2 * math.pi * j / sides for j in range(sides))])
    for i in range(n if closed else n - 1):
        a, b = rings[i], rings[(i + 1) % n]
        for j in range(sides):
            f = bm.faces.new([a[j], a[(j + 1) % sides], b[(j + 1) % sides], b[j]])
            f.material_index = mat
    if cap and not closed:
        for ring, rev in ((rings[0], True), (rings[-1], False)):
            c = bm.verts.new(sum((v.co for v in ring), Vector()) / sides)
            for j in range(sides):
                q = [ring[j], ring[(j + 1) % sides], c]
                f = bm.faces.new(list(reversed(q)) if rev else q)
                f.material_index = mat


rig = bpy.data.objects["rig"]
prev_pose = rig.data.pose_position
rig.data.pose_position = "REST"
bpy.context.view_layer.update()
try:
    # --- la tête au repos, pour poser les lunettes dessus
    dg = bpy.context.evaluated_depsgraph_get()
    body = bpy.data.objects["Milo"]
    ev = body.evaluated_get(dg)
    me = ev.to_mesh()
    bvh = BVHTree.FromPolygons([body.matrix_world @ v.co for v in me.vertices], [list(p.vertices) for p in me.polygons])
    ev.to_mesh_clear()

    def face_y(x, z):
        """y du visage vu de face, ou None"""
        hit = bvh.ray_cast(Vector((x, -10, z)), Vector((0, 1, 0)))
        return hit[0].y if hit[0] else None

    def side_x(y, z):
        """x du côté gauche de la tête, vu de côté, ou None"""
        hit = bvh.ray_cast(Vector((10, y, z)), Vector((-1, 0, 0)))
        return hit[0].x if hit[0] else None

    # --- monture à plat, face à Milo : un seul plan pour les deux verres
    U, V = Vector((1, 0, 0)), Vector((0, 0, 1))
    N = U.cross(V)                                            # normale vers l'avant (-Y)
    need = [FRAME_Y]
    for k in range(72):
        th = 2 * math.pi * k / 72
        fy = face_y(EYE.x + R * math.cos(th), EYE.z + R * math.sin(th))
        if fy is not None:
            need.append(fy - (WIRE + GAP))
    for f in (0.0, 0.35, 0.7, 0.92):
        for k in range(36):
            th = 2 * math.pi * k / 36
            fy = face_y(EYE.x + f * R * math.cos(th), EYE.z + f * R * math.sin(th))
            if fy is not None:
                need.append(fy - LENS_GAP)
    YC = min(need)
    C = Vector((EYE.x, YC, EYE.z))

    def rim_point(th, r=R):
        return C + U * (r * math.cos(th)) + V * (r * math.sin(th))

    bm = bmesh.new()
    MAT_GOLD, MAT_GLASS, MAT_TIP = 0, 1, 2

    # --- cercle et verre (côté gauche ; le droit est son miroir)
    tube(bm, [rim_point(2 * math.pi * k / 64) for k in range(64)], WIRE, MAT_GOLD, sides=10, closed=True)
    RINGS, SEG = 4, 64
    lens_r = R - WIRE * 0.4
    center = bm.verts.new(C)
    prev = None
    for ri in range(1, RINGS + 1):
        ring = [bm.verts.new(rim_point(2 * math.pi * k / SEG, lens_r * ri / RINGS)) for k in range(SEG)]
        for k in range(SEG):
            if prev is None:
                f = bm.faces.new([center, ring[k], ring[(k + 1) % SEG]])
            else:
                f = bm.faces.new([prev[k], ring[k], ring[(k + 1) % SEG], prev[(k + 1) % SEG]])
            f.material_index = MAT_GLASS
        prev = ring

    # --- charnière et branche droite
    hinge = rim_point(HINGE_AT)
    tz = hinge.z
    start = hinge + U * (WIRE * 1.6) - N * 0.02          # tenon : sort du cercle, vers l'arrière

    def clear_x(y):
        """x minimal de la branche à cette profondeur (la tête, plus l'écart)"""
        xs_ = [side_x(y, tz + dz) for dz in (-WIRE * 1.5, 0.0, WIRE * 1.5)]
        return max((x for x in xs_ if x is not None), default=0.0) + TEMPLE_GAP + WIRE

    # direction la moins écartée qui passe la tête partout : la branche s'appuie
    # sur le point le plus large (vue de dessus, une droite tangente au contour)
    probes = [start.y + (0.9 - start.y) * k / 90 for k in range(1, 91)]
    slope, y_touch = max(((clear_x(y) - start.x) / (y - start.y), y) for y in probes)
    d = Vector((slope, 1.0, 0.0)).normalized()
    length = (y_touch + TEMPLE_PAST - start.y) / d.y
    end = start + d * length
    tip_start = start + d * (length - TIP_LEN)
    tenon = [hinge - U * WIRE * 0.5, start]
    tube(bm, catmull(tenon, 4), WIRE * 1.25, MAT_GOLD, sides=8)
    tube(bm, [start.lerp(tip_start, k / 8) for k in range(9)] + [tip_start + d * 0.05], WIRE * 0.85, MAT_GOLD, sides=8)
    # embout noir : prolonge la branche, puis se recourbe vers le bas
    inward = Vector((-1.0, 0.0, 0.0))
    hook = [tip_start, tip_start.lerp(end, 0.5), end,
            end + d * (HOOK["ahead"] * 0.45) - Vector((0, 0, HOOK["drop"] * 0.18)),
            end + d * (HOOK["ahead"] * 0.8) + inward * (HOOK["inward"] * 0.5) - Vector((0, 0, HOOK["drop"] * 0.6)),
            end + d * HOOK["ahead"] + inward * HOOK["inward"] - Vector((0, 0, HOOK["drop"]))]
    tube(bm, catmull(hook, 22), lambda t: WIRE * (1.15 + 0.6 * math.sin(math.pi * min(1.0, 0.15 + t * 0.95))),
         MAT_TIP, sides=10)

    # --- côté droit : miroir de tout le côté gauche
    left_verts = list(bm.verts)
    left_faces = list(bm.faces)
    mirror = {}
    for v in left_verts:
        mirror[v] = bm.verts.new(Vector((-v.co.x, v.co.y, v.co.z)))
    for f in left_faces:
        nf = bm.faces.new([mirror[v] for v in reversed(f.verts)])
        nf.material_index = f.material_index

    # --- pont : d'une attache à l'autre, en arc par-dessus le museau
    attach = rim_point(BRIDGE_AT)
    top_z = attach.z + BRIDGE_RISE
    mid = Vector((0.0, min(attach.y, face_y(0.0, top_z) - (WIRE + GAP)), top_z))
    # (arc régulier : à mi-chemin, il a fait 75 % de sa montée)
    q1 = attach.lerp(mid, 0.5)
    q1.z = attach.z + BRIDGE_RISE * 0.75
    q1.y = min(q1.y, face_y(q1.x, q1.z) - (WIRE + GAP))
    mir = lambda p: Vector((-p.x, p.y, p.z))
    tube(bm, catmull([attach, q1, mid, mir(q1), mir(attach)], 33), WIRE * 0.95, MAT_GOLD, sides=10, cap=False)

    # (faces tournées vers l'extérieur : seule la face avant est dessinée)
    bmesh.ops.recalc_face_normals(bm, faces=[f for f in bm.faces if f.material_index != MAT_GLASS])
    for f in bm.faces:
        f.smooth = f.material_index != MAT_GLASS
    bm.normal_update()
    for f in bm.faces:                                    # verres tournés vers l'avant
        if f.material_index == MAT_GLASS and f.normal.y > 0:
            f.normal_flip()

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
    mesh.materials.append(material("Lunettes_Or", GOLD, 0.24, metal=1.0))
    mesh.materials.append(material("Lunettes_Verre", "#EEF5FB", 0.04, alpha=GLASS_ALPHA))
    mesh.materials.append(material("Lunettes_Embout", "#1B1A1E", 0.45))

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
              "frame_y": round(YC, 3), "temple_touch_y": round(y_touch, 2),
              "temple_splay_deg": round(math.degrees(math.atan(slope)), 1),
              "bbox": [[round(c, 2) for c in lo], [round(c, 2) for c in hi]]}
finally:
    rig.data.pose_position = prev_pose
    bpy.context.view_layer.update()
