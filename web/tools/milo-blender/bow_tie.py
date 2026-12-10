"""Nœuds papillon de Milo : deux ailes gonflées, pincées au centre (avec les
plis qui partent du nœud), et un petit nœud arrondi par-dessus. Posés sous le
menton, juste devant le cou, accrochés à l'os `chest` (comme le nœud
papillon d'origine, `tie`).

Variantes (PARAMS = {"name": …}) :
  bowtie_gold      — satin doré (métallique : le site lui donne des reflets)
  bowtie_christmas — tartan rouge et vert à filets dorés (texture générée)

Relancer le script remplace la variante. À lancer dans Blender, MiloV15.blend
ouvert. Repère du rig : Milo regarde -Y, sa gauche est +X, Z en haut."""
import bpy, bmesh, math
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

P = globals().get("PARAMS", {})
NAME = P.get("name", "bowtie_gold")
BONE = "chest"
CENTER_Z = P.get("z", 4.03)
GAP = P.get("gap", 0.025)                 # écart avec le cou
WING = P.get("wing", {"inner": 0.07, "outer": 0.6, "h_in": 0.09, "h_out": 0.245, "depth": 0.11})
KNOT = P.get("knot", {"w": 0.17, "h": 0.22, "d": 0.15})

VARIANTS = {
    "bowtie_gold": {"material": "Noeud_Or", "color": "#E3A92B", "rough": 0.32, "metal": 0.9},
    "bowtie_christmas": {"material": "Noeud_Noel", "texture": "tartan", "rough": 0.7, "metal": 0.0},
}
V = VARIANTS[NAME]


def srgb(hex_):
    def lin(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(lin(int(hex_[i:i + 2], 16)) for i in (1, 3, 5))


def hex_rgb(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)], dtype=np.float32)


def tartan_image(name, size=256):
    """Tartan de Noël : bandes rouges et vertes, filets dorés et sombres,
    tissage en sergé (un fil sur deux passe dessus, en diagonale)"""
    sett = [("R", 20), ("K", 2), ("R", 4), ("G", 12), ("Y", 2), ("G", 12), ("R", 4), ("K", 2)]
    colors = {"R": hex_rgb("#B3141E"), "G": hex_rgb("#1E5B34"), "Y": hex_rgb("#F2C14E"), "K": hex_rgb("#2A1512")}
    threads = []
    for c, n in sett:
        threads += [colors[c]] * n
    threads = np.array(threads)
    period = len(threads)
    xs = np.arange(size) * period // size
    warp = threads[xs][None, :, :].repeat(size, axis=0)
    weft = threads[xs][:, None, :].repeat(size, axis=1)
    yy, xx = np.mgrid[0:size, 0:size]
    twill = ((xx // 2 + yy // 2) % 2 == 0)[..., None]
    rgb = np.where(twill, warp, weft) * 0.92 + 0.08 * (warp + weft) / 2
    rgba = np.concatenate([rgb, np.ones((size, size, 1), dtype=np.float32)], axis=2)
    img = bpy.data.images.get(name)
    if img and tuple(img.size) != (size, size):
        bpy.data.images.remove(img)
        img = None
    img = img or bpy.data.images.new(name, size, size, alpha=False)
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
    b.inputs["Metallic"].default_value = V["metal"]
    if V.get("texture") == "tartan":
        tx = nt.nodes.new("ShaderNodeTexImage")
        tx.image = tartan_image(f"{NAME}_tartan")
        tx.extension = "REPEAT"
        tx.location = (-400, 200)
        nt.links.new(tx.outputs["Color"], b.inputs["Base Color"])
        m.diffuse_color = (*srgb("#B3141E"), 1)
    else:
        col = srgb(V["color"])
        b.inputs["Base Color"].default_value = (*col, 1)
        m.diffuse_color = (*col, 1)
    m.use_backface_culling = True
    return m


def wing_outline(side, n=56):
    """Contour d'une aile (x, z autour du centre du nœud) : étroite contre le
    nœud, haute et arrondie au bout"""
    pts = []
    cx = (WING["inner"] + WING["outer"]) / 2
    a = (WING["outer"] - WING["inner"]) / 2
    for k in range(n):
        t = 2 * math.pi * k / n
        c, s = math.cos(t), math.sin(t)
        x = cx + a * math.copysign(abs(c) ** 0.7, c)
        f = max(0.0, (x - WING["inner"]) / (WING["outer"] - WING["inner"]))
        h = WING["h_in"] + (WING["h_out"] - WING["h_in"]) * f ** 0.75
        z = math.copysign(abs(s) ** 0.75, s) * h
        pts.append((side * x, z))
    return pts


rig = bpy.data.objects["rig"]
prev_pose = rig.data.pose_position
rig.data.pose_position = "REST"
bpy.context.view_layer.update()
try:
    # --- le devant du cou, pour poser le nœud juste devant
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
    need = []
    for side in (-1, 1):
        for x, z in wing_outline(side):
            hit = bvh.ray_cast(Vector((x, -10, CENTER_Z + z)), Vector((0, 1, 0)))
            if hit[0]:
                need.append(hit[0].y)
    back_y = min(need) - GAP                 # dos des ailes : à plat, devant le cou

    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()

    def add_face(vs, smooth=True):
        f = bm.faces.new(vs)
        f.smooth = smooth
        for loop in f.loops:                  # projection de face (tartan droit)
            loop[uv].uv = (loop.vert.co.x / 0.55 + 0.5, (loop.vert.co.z - CENTER_Z) / 0.55 + 0.5)
        return f

    # --- les ailes : un coussin bombé devant, presque plat derrière, plissé
    RINGS = 9
    for side in (-1, 1):
        outline = wing_outline(side)
        n = len(outline)
        cx = side * (WING["inner"] + WING["outer"]) / 2
        front_rows, back_rows = [], []
        for r in range(RINGS + 1):
            k = 1 - r / RINGS                 # 1 : bord ; 0 : centre de l'aile
            row_f, row_b = [], []
            for x, z in outline:
                px = cx + (x - cx) * k
                pz = z * k
                bulge = WING["depth"] * (1 - k ** 2.2) ** 0.6
                # plis qui rayonnent depuis le nœud
                ang = math.atan2(pz, abs(px) - 0.04)
                fold = 0.014 * math.cos(ang * 7) * min(1.0, (abs(px) - WING["inner"]) / 0.15)
                pinch = 0.55 + 0.45 * min(1.0, (abs(px) - WING["inner"]) / 0.18)
                row_f.append(bm.verts.new((px, back_y - 0.02 - (bulge + fold * (1 - k)) * pinch, CENTER_Z + pz)))
                row_b.append(bm.verts.new((px, back_y - 0.015 * (1 - k), CENTER_Z + pz)))
            front_rows.append(row_f)
            back_rows.append(row_b)
        for rows, flip in ((front_rows, False), (back_rows, True)):
            for r in range(RINGS):
                for i in range(n):
                    a, b = rows[r][i], rows[r][(i + 1) % n]
                    c, d = rows[r + 1][(i + 1) % n], rows[r + 1][i]
                    add_face([d, c, b, a] if flip else [a, b, c, d])
            # centre de l'aile
            center = bm.verts.new(sum((v.co for v in rows[RINGS]), Vector()) / n)
            for i in range(n):
                q = [rows[RINGS][i], rows[RINGS][(i + 1) % n], center]
                add_face(list(reversed(q)) if flip else q)
        # tranche arrondie entre l'avant et l'arrière
        mid = []
        for i, (x, z) in enumerate(outline):
            f, b = front_rows[0][i].co, back_rows[0][i].co
            out = Vector((x - cx, 0, z)).normalized()
            mid.append(bm.verts.new((f + b) / 2 + out * 0.025))
        for i in range(n):
            j = (i + 1) % n
            add_face([front_rows[0][j], front_rows[0][i], mid[i], mid[j]])
            add_face([mid[j], mid[i], back_rows[0][i], back_rows[0][j]])

    # --- le nœud : un petit coussin arrondi par-dessus les ailes
    seg_u, seg_v = 24, 14
    kc = Vector((0, back_y - 0.06, CENTER_Z))
    grid = []
    for j in range(seg_v + 1):
        phi = -math.pi / 2 + math.pi * j / seg_v
        row = []
        for i in range(seg_u):
            th = 2 * math.pi * i / seg_u
            cp, sp = math.cos(phi), math.sin(phi)
            ct, st = math.cos(th), math.sin(th)
            x = math.copysign(abs(cp * ct) ** 0.55, cp * ct) * KNOT["w"] / 2
            y = math.copysign(abs(cp * st) ** 0.7, cp * st) * KNOT["d"] / 2
            z = math.copysign(abs(sp) ** 0.55, sp) * KNOT["h"] / 2
            row.append(bm.verts.new(kc + Vector((x, y, z))))
        grid.append(row)
    for j in range(seg_v):
        for i in range(seg_u):
            i1 = (i + 1) % seg_u
            add_face([grid[j][i], grid[j][i1], grid[j + 1][i1], grid[j + 1][i]])
    # pôles du nœud, et dernier anneau de chaque aile (réduit à un point) :
    # des sommets confondus, à fusionner (sinon reflet tordu au centre)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.normal_update()

    lo = Vector((min(v.co.x for v in bm.verts), min(v.co.y for v in bm.verts), min(v.co.z for v in bm.verts)))
    hi = Vector((max(v.co.x for v in bm.verts), max(v.co.y for v in bm.verts), max(v.co.z for v in bm.verts)))
    origin = (lo + hi) / 2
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
    mesh.materials.append(make_material())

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
    result = {"object": obj.name, "verts": len(mesh.vertices), "back_y": round(back_y, 3),
              "bbox": [[round(c, 2) for c in lo], [round(c, 2) for c in hi]]}
finally:
    rig.data.pose_position = prev_pose
    bpy.context.view_layer.update()
