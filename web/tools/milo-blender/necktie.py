"""Cravates de Milo : un nœud sous le menton, un pan qui descend en épousant
la poitrine et le ventre, élargi vers le bas et terminé en pointe.

Le pan suit la surface du corps (rayons lancés de face sur Milo au repos),
juste devant elle ; la cravate reprend les poids du squelette du torse (le
sommet de Milo le plus proche), si bien qu'elle suit le corps quand il bouge.

Variantes (PARAMS = {"name": …}) :
  tie_black     — satin noir
  tie_christmas — rouge, rayures diagonales vertes et dorées, petits flocons
                  (texture générée)

Relancer le script remplace la variante. À lancer dans Blender, MiloV15.blend
ouvert. Repère du rig : Milo regarde -Y, sa gauche est +X, Z en haut."""
import bpy, bmesh, math
import numpy as np
from mathutils import Vector, kdtree
from mathutils.bvhtree import BVHTree

P = globals().get("PARAMS", {})
NAME = P.get("name", "tie_black")
KNOT = P.get("knot", {"z": 4.08, "h": 0.27, "top": 0.36, "bottom": 0.19, "d": 0.13})
BLADE = P.get("blade", {"top": 3.98, "end": 2.35, "w_top": 0.2, "w_bottom": 0.44, "tip": 0.17, "thick": 0.028})
GAP = P.get("gap", 0.035)                 # écart avec le corps

VARIANTS = {
    "tie_black": {"material": "Cravate_Noire", "color": "#16161A", "rough": 0.36, "sheen": 0.3},
    "tie_christmas": {"material": "Cravate_Noel", "texture": True, "rough": 0.55, "sheen": 0.2},
}
V = VARIANTS[NAME]


def srgb(hex_):
    def lin(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(lin(int(hex_[i:i + 2], 16)) for i in (1, 3, 5))


def hex_rgb(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)], dtype=np.float32)


SNOWFLAKE = [
    "..#..",
    "#.#.#",
    ".###.",
    "#.#.#",
    "..#..",
]


def christmas_image(name, w=256, h=512):
    """Rouge de Noël, rayures diagonales vertes bordées d'or, et un petit flocon
    blanc entre deux rayures ; se répète dans les deux sens"""
    red, green, gold, white = hex_rgb("#C21F26"), hex_rgb("#1F5E37"), hex_rgb("#F2C14E"), hex_rgb("#FBF5EA")
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    period = 128.0
    d = ((xx + yy) % period) / period                 # position le long de la diagonale
    rgb = np.empty((h, w, 3), dtype=np.float32)
    rgb[:] = red
    rgb[(d > 0.08) & (d < 0.26)] = green
    rgb[((d > 0.04) & (d < 0.08)) | ((d > 0.26) & (d < 0.30))] = gold
    # flocons : au milieu des bandes rouges, sur une grille alignée sur la diagonale
    px = 7                                           # taille d'un « point » du flocon
    flake = np.array([[c == "#" for c in row] for row in SNOWFLAKE])
    for cy in range(0, h, 128):
        for cx in range(0, w, 128):
            # (au milieu de la bande rouge, entre deux rayures)
            oy, ox = (cy + 64 + 10) % h, (cx + 10) % w
            for j in range(5):
                for i in range(5):
                    if flake[j, i]:
                        y0, x0 = (oy + j * px) % h, (ox + i * px) % w
                        rgb[y0:y0 + px - 1, x0:x0 + px - 1] = white
    # léger grain de tissage
    rgb *= (0.96 + 0.04 * ((xx.astype(int) + yy.astype(int)) % 2))[..., None]
    rgba = np.concatenate([rgb, np.ones((h, w, 1), dtype=np.float32)], axis=2)
    img = bpy.data.images.get(name)
    if img and tuple(img.size) != (w, h):
        bpy.data.images.remove(img)
        img = None
    img = img or bpy.data.images.new(name, w, h, alpha=False)
    img.pixels.foreach_set(rgba.astype(np.float32).ravel())
    img.update()
    img.pack()
    return img


def make_material():
    m = bpy.data.materials.get(V["material"]) or bpy.data.materials.new(V["material"])
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        if n.type not in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL"):
            nt.nodes.remove(n)
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Roughness"].default_value = V["rough"]
    b.inputs["Metallic"].default_value = 0.0
    b.inputs["Sheen Weight"].default_value = V["sheen"]
    if V.get("texture"):
        tx = nt.nodes.new("ShaderNodeTexImage")
        tx.image = christmas_image(f"{NAME}_motif")
        tx.extension = "REPEAT"
        tx.location = (-400, 200)
        nt.links.new(tx.outputs["Color"], b.inputs["Base Color"])
        m.diffuse_color = (*srgb("#C21F26"), 1)
    else:
        col = srgb(V["color"])
        b.inputs["Base Color"].default_value = (*col, 1)
        m.diffuse_color = (*col, 1)
    m.use_backface_culling = True
    return m


rig = bpy.data.objects["rig"]
prev_pose = rig.data.pose_position
rig.data.pose_position = "REST"
bpy.context.view_layer.update()
try:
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

    def front_y(x, z):
        hit = bvh.ray_cast(Vector((x, -10, z)), Vector((0, 1, 0)))
        return hit[0].y if hit[0] else None

    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    tex_scale = BLADE["w_bottom"]             # une largeur de pan = une largeur de motif

    def add(vs, uvs=None):
        f = bm.faces.new(vs)
        f.smooth = True
        for loop in f.loops:
            co = loop.vert.co
            # (texture deux fois plus haute que large : mêmes proportions sur le pan)
            loop[uv].uv = (co.x / tex_scale + 0.5, co.z / (tex_scale * 2))
        return f

    # --- le pan : une grille (en travers, le long), posée devant le corps
    NU, NZ = 10, 44
    length = BLADE["top"] - BLADE["end"]
    rows_f, rows_b = [], []
    for j in range(NZ + 1):
        t = j / NZ                                   # 0 en haut, 1 à la pointe
        z = BLADE["top"] - length * t
        # largeur : s'élargit vers le bas, puis la pointe se referme en V
        tip_start = 1 - BLADE["tip"] / length
        if t <= tip_start:
            half = (BLADE["w_top"] + (BLADE["w_bottom"] - BLADE["w_top"]) * (t / tip_start) ** 1.2) / 2
        else:
            half = BLADE["w_bottom"] / 2 * max(0.0, 1 - (t - tip_start) / (1 - tip_start))
        row_f, row_b = [], []
        for i in range(NU + 1):
            s = -1 + 2 * i / NU
            x = s * half
            zz = z
            fy = front_y(x, zz)
            fy = fy if fy is not None else -1.2
            # léger bombé au milieu du pan
            bulge = 0.012 * (1 - s * s)
            row_f.append(bm.verts.new((x, fy - GAP - BLADE["thick"] - bulge, zz)))
            row_b.append(bm.verts.new((x, fy - GAP, zz)))
        rows_f.append(row_f)
        rows_b.append(row_b)
    for j in range(NZ):
        for i in range(NU):
            add([rows_f[j][i], rows_f[j][i + 1], rows_f[j + 1][i + 1], rows_f[j + 1][i]])
            add([rows_b[j][i + 1], rows_b[j][i], rows_b[j + 1][i], rows_b[j + 1][i + 1]])
    # tranches (bords, haut) : l'avant rejoint l'arrière
    for j in range(NZ):
        add([rows_f[j + 1][0], rows_b[j + 1][0], rows_b[j][0], rows_f[j][0]])
        add([rows_f[j][NU], rows_b[j][NU], rows_b[j + 1][NU], rows_f[j + 1][NU]])
    for i in range(NU):
        add([rows_f[0][i + 1], rows_f[0][i], rows_b[0][i], rows_b[0][i + 1]])
        add([rows_f[NZ][i], rows_f[NZ][i + 1], rows_b[NZ][i + 1], rows_b[NZ][i]])

    # --- le nœud : un trapèze arrondi, plus large en haut, bombé devant
    kz, kh = KNOT["z"], KNOT["h"]
    fy0 = front_y(0, kz) or -1.0
    kback = min(fy0, front_y(0, kz - kh / 2) or fy0, front_y(0, kz + kh / 2) or fy0) - GAP
    SEG_U, SEG_V = 22, 12
    grid = []
    for j in range(SEG_V + 1):
        phi = -math.pi / 2 + math.pi * j / SEG_V
        cp, sp = math.cos(phi), math.sin(phi)
        z = math.copysign(abs(sp) ** 0.4, sp) * kh / 2
        f = (z / kh) + 0.5                          # 0 en bas, 1 en haut
        half_w = (KNOT["bottom"] + (KNOT["top"] - KNOT["bottom"]) * f) / 2
        row = []
        for i in range(SEG_U):
            th = 2 * math.pi * i / SEG_U
            ct, st = math.cos(th), math.sin(th)
            x = math.copysign(abs(cp * ct) ** 0.35, cp * ct) * half_w
            y = math.copysign(abs(cp * st) ** 0.75, cp * st) * KNOT["d"] / 2
            row.append(bm.verts.new((x, kback - KNOT["d"] / 2 + y, kz + z)))
        grid.append(row)
    for j in range(SEG_V):
        for i in range(SEG_U):
            i1 = (i + 1) % SEG_U
            add([grid[j][i], grid[j][i1], grid[j + 1][i1], grid[j + 1][i]])
    bmesh.ops.remove_doubles(bm, verts=[v for row in (grid[0], grid[-1], rows_f[NZ], rows_b[NZ]) for v in row], dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.normal_update()

    # --- poids du squelette : ceux du sommet du torse le plus proche
    torso = bpy.data.objects["Milo_torse"]
    names = {g.index: g.name for g in torso.vertex_groups}
    tv = torso.data.vertices
    tree = kdtree.KDTree(len(tv))
    for v in tv:
        tree.insert(torso.matrix_world @ v.co, v.index)
    tree.balance()
    weights = []
    for v in bm.verts:
        acc, total = {}, 0.0
        for _, idx, d in tree.find_n(v.co, 6):
            k = 1.0 / (d + 0.03) ** 2
            total += k
            for g in tv[idx].groups:
                acc[names[g.group]] = acc.get(names[g.group], 0.0) + g.weight * k
        weights.append({n: w / total for n, w in acc.items() if w / total > 0.01})

    old = bpy.data.objects.get(NAME)
    if old:
        om = old.data
        bpy.data.objects.remove(old)
        if om.users == 0:
            bpy.data.meshes.remove(om)
    mesh = bpy.data.meshes.new(NAME)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(make_material())
    obj = bpy.data.objects.new(NAME, mesh)
    (bpy.data.collections.get("Assets") or bpy.context.scene.collection).objects.link(obj)
    groups = {}
    for i, w in enumerate(weights):
        for n, val in w.items():
            g = groups.get(n) or obj.vertex_groups.new(name=n)
            groups[n] = g
            g.add([i], val, "REPLACE")
    obj.parent = rig
    obj.parent_type = "OBJECT"
    arm = obj.modifiers.new("Armature", "ARMATURE")
    arm.object = rig
    result = {"object": obj.name, "verts": len(mesh.vertices), "groups": sorted(groups)}
finally:
    rig.data.pose_position = prev_pose
    bpy.context.view_layer.update()
