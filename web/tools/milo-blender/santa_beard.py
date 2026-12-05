"""Barbe de Père Noël de Milo (`santa_beard`) : grosse barbe blanche en nuage
qui part des joues, couvre le bas du museau et le menton et retombe en pointe
arrondie sur la poitrine, avec sa moustache sous la truffe.

Faite de boules fusionnées (metaballs), posées d'après la surface réelle du
visage de Milo au repos (rayons lancés de face sur le corps), puis convertie
en maillage allégé. Accrochée à l'os `head`, comme la moustache.

Relancer le script remplace la barbe existante. À lancer dans Blender,
MiloV15.blend ouvert ; le rig repasse ensuite dans sa pose d'avant."""
import bpy, bmesh, math
from mathutils import Vector, Matrix, Euler, noise
from mathutils.bvhtree import BVHTree

NAME = "santa_beard"
BONE = "head"
WHITE = (0.93, 0.93, 0.9, 1)
RESOLUTION = 0.045           # finesse des metaballs avant allègement
TARGET_FACES = 5200          # après allègement
VISIBLE = 0.575              # rayon visible d'une boule isolée / rayon du champ (seuil 0.6, raideur 2)


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def table(x, keys):
    """Interpolation douce dans une table (x croissant)"""
    if x <= keys[0][0]:
        return keys[0][1]
    for (x0, v0), (x1, v1) in zip(keys, keys[1:]):
        if x <= x1:
            return v0 + (v1 - v0) * smooth((x - x0) / (x1 - x0))
    return keys[-1][1]


rig = bpy.data.objects["rig"]
prev_pose = rig.data.pose_position
rig.data.pose_position = "REST"
bpy.context.view_layer.update()
temp = []
try:
    # --- surface du corps au repos, pour poser la barbe dessus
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
    bvh = BVHTree.FromPolygons(verts, polys)

    def front(x, z):
        """y de la surface vue de face (Milo regarde -Y), ou None"""
        hit = bvh.ray_cast(Vector((x, -10, z)), Vector((0, 1, 0)))
        return hit[0].y if hit[0] else None

    def make_mball(name):
        data = bpy.data.metaballs.new(name)
        data.resolution = RESOLUTION
        data.render_resolution = RESOLUTION
        data.threshold = 0.6
        obj = bpy.data.objects.new(name, data)
        bpy.context.scene.collection.objects.link(obj)
        temp.append(obj)
        return obj, data

    def blob(mb, center, radii, rot=(0, 0, 0)):
        """Ellipsoïde de demi-axes `radii` (taille visible, une fois seul),
        tourné de `rot` (degrés, XYZ)"""
        e = mb.elements.new()
        e.type = "ELLIPSOID"
        e.co = Vector(center)
        e.radius = 1 / VISIBLE
        e.size_x, e.size_y, e.size_z = radii
        e.rotation = Euler([math.radians(a) for a in rot], "XYZ").to_quaternion()
        e.stiffness = 2.0

    # --- la barbe, dessinée en grandes formes : une masse sur la mâchoire,
    #     des lobes arrondis qui festonnent le bas, des mèches qui remontent sur
    #     les joues jusqu'aux touffes. Le dos des formes s'enfonce dans le
    #     visage et le cou (caché) : de profil, la barbe est pleine.
    beard_obj, beard = make_mball("__barbe_nuage")
    B = [
        # masse centrale (menton, bas du museau)
        ((0.0, -1.4, 4.12), (0.78, 0.46, 0.42), (0, 0, 0)),
        ((0.0, -1.34, 3.66), (0.62, 0.35, 0.42), (0, 0, 0)),
        # haut, sous la moustache : couvre le bas du museau
        ((0.0, -1.66, 4.4), (0.46, 0.22, 0.18), (0, 0, 0)),
        ((0.46, -1.48, 4.36), (0.32, 0.24, 0.22), (0, 0, 28)),
        ((-0.46, -1.48, 4.36), (0.32, 0.24, 0.22), (0, 0, -28)),
        # (bouche les creux entre le haut et la masse centrale)
        ((0.3, -1.6, 4.28), (0.2, 0.18, 0.16), (0, 0, 0)),
        ((-0.3, -1.6, 4.28), (0.2, 0.18, 0.16), (0, 0, 0)),
        ((0.72, -1.36, 4.24), (0.24, 0.21, 0.2), (0, 0, 30)),
        ((-0.72, -1.36, 4.24), (0.24, 0.21, 0.2), (0, 0, -30)),
        # lobes du bas : la pointe, puis deux paires qui remontent
        ((0.0, -1.42, 3.2), (0.3, 0.27, 0.3), (0, 0, 0)),
        ((0.47, -1.38, 3.4), (0.3, 0.27, 0.3), (0, 0, 20)),
        ((-0.47, -1.38, 3.4), (0.3, 0.27, 0.3), (0, 0, -20)),
        ((0.9, -1.22, 3.8), (0.28, 0.27, 0.3), (0, 0, 35)),
        ((-0.9, -1.22, 3.8), (0.28, 0.27, 0.3), (0, 0, -35)),
        ((1.24, -0.98, 4.24), (0.27, 0.26, 0.3), (0, 0, 50)),
        ((-1.24, -0.98, 4.24), (0.27, 0.26, 0.3), (0, 0, -50)),
        # favoris : la barbe remonte le long des joues jusqu'aux touffes
        ((1.02, -0.98, 4.5), (0.32, 0.27, 0.3), (0, 0, 45)),
        ((-1.02, -0.98, 4.5), (0.32, 0.27, 0.3), (0, 0, -45)),
        ((1.42, -0.72, 4.68), (0.23, 0.27, 0.3), (0, 0, 60)),
        ((-1.42, -0.72, 4.68), (0.23, 0.27, 0.3), (0, 0, -60)),
    ]
    for c, r, rot in B:
        blob(beard, c, r, rot)

    # --- la moustache : deux mèches en boudin plaquées sous la truffe, qui
    #     suivent le museau (il recule vite sur les côtés), tombent un peu et
    #     remontent au bout. Leur face avant reste en retrait de la truffe.
    stache_obj, stache = make_mball("__barbe_moustache")
    for s_ in (-1, 1):
        for x, z, (rx, ry, rz), (tilt, turn) in (
            (0.24, 4.65, (0.3, 0.17, 0.15), (14, 22)),
            (0.58, 4.56, (0.24, 0.16, 0.135), (6, 55)),
            (0.8, 4.6, (0.11, 0.11, 0.11), (0, 0)),
        ):
            surf = front(x, z)
            y = (surf if surf is not None else -1.0) - ry * 0.55
            blob(stache, (s_ * x, y, z), (rx, ry, rz), (0, s_ * tilt, s_ * turn))
    balls = len(B) + 6

    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()

    # --- metaballs → maillage, allégé, lissé, avec un peu de bouclettes
    bm = bmesh.new()
    for obj in (beard_obj, stache_obj):
        me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg))
        part = bmesh.new()
        part.from_mesh(me)
        bpy.data.meshes.remove(me)
        bmesh.ops.remove_doubles(part, verts=part.verts, dist=1e-4)
        ratio = min(1.0, TARGET_FACES * (0.78 if obj is beard_obj else 0.22) / max(len(part.faces), 1))
        tmp = bpy.data.meshes.new("__tmp")
        part.to_mesh(tmp)
        part.free()
        o = bpy.data.objects.new("__tmp", tmp)
        bpy.context.scene.collection.objects.link(o)
        temp.append(o)
        dec = o.modifiers.new("dec", "DECIMATE")
        dec.ratio = ratio
        sm = o.modifiers.new("smooth", "SMOOTH")
        sm.factor = 0.5
        sm.iterations = 3
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        done = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
        bm.from_mesh(done)
        bpy.data.meshes.remove(done)

    bm.normal_update()
    for v in bm.verts:
        q = v.co * 4.2
        v.co += v.normal * (0.018 * noise.noise(q) + 0.008 * noise.noise(q * 2.6))
    for f in bm.faces:
        f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    old = bpy.data.objects.get(NAME)
    if old:
        old_mesh = old.data
        bpy.data.objects.remove(old)
        if old_mesh and old_mesh.users == 0:
            bpy.data.meshes.remove(old_mesh)

    lo = Vector((min(v.co.x for v in bm.verts), min(v.co.y for v in bm.verts), min(v.co.z for v in bm.verts)))
    hi = Vector((max(v.co.x for v in bm.verts), max(v.co.y for v in bm.verts), max(v.co.z for v in bm.verts)))
    origin = (lo + hi) / 2
    for v in bm.verts:
        v.co -= origin
    mesh = bpy.data.meshes.new(NAME)
    bm.to_mesh(mesh)
    bm.free()

    m = bpy.data.materials.get("Barbe_Blanc") or bpy.data.materials.new("Barbe_Blanc")
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = WHITE
    bsdf.inputs["Roughness"].default_value = 0.95
    bsdf.inputs["Metallic"].default_value = 0.0
    m.diffuse_color = WHITE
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
    result = {"object": obj.name, "balls": balls, "verts": len(mesh.vertices), "faces": len(mesh.polygons),
              "bbox": [[round(c, 2) for c in lo], [round(c, 2) for c in hi]]}
finally:
    for o in temp:
        data = o.data
        bpy.data.objects.remove(o)
        if isinstance(data, bpy.types.MetaBall):
            bpy.data.metaballs.remove(data)
        elif isinstance(data, bpy.types.Mesh) and data.users == 0:
            bpy.data.meshes.remove(data)
    rig.data.pose_position = prev_pose
    bpy.context.view_layer.update()
