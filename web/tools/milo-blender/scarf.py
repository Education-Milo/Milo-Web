"""Écharpe de Milo (`scarf_red`) : une écharpe en tricot rouge, enroulée autour
du cou (un gros boudin doux, un peu plissé), et deux pans qui retombent sur la
poitrine (l'un plus long que l'autre), rayés de blanc au bout et frangés.

Le tour du cou suit le cou de Milo (rayons lancés vers lui, à la hauteur de
l'écharpe), juste sous le menton ; les pans suivent la poitrine. Le tricot :
des mailles en « V » dessinées dans une petite texture répétée (comme le pull
tricoté). L'écharpe reprend les poids du squelette du torse (les sommets de
Milo les plus proches), limités au buste et à la tête : elle suit le corps
quand il bouge, mais pas les épaules ni les bras.

Les pans sont posés sur la fourrure. Un haut (t-shirt, pull, manteau : les
objets marqués `cache_torse`) est plus épais : la clé de forme `sur_haut`
avance les pans juste ce qu'il faut pour passer par-dessus le plus épais
d'entre eux, en lissant (un pan tombe, il ne suit pas chaque cordon). Le
site l'active quand un haut est porté (OVER_TOP_MORPH, miloModel.ts).

Relancer le script remplace l'écharpe. À lancer dans Blender, MiloV15.blend
ouvert. Repère du rig : Milo regarde -Y, sa gauche est +X, Z en haut."""
import bpy, bmesh, math
import numpy as np
from mathutils import Vector, kdtree, noise
from mathutils.bvhtree import BVHTree

P = globals().get("PARAMS", {})
NAME = P.get("name", "scarf_red")
RED = P.get("red", "#C42A2A")
STRIPE = P.get("stripe", "#F6EFE2")
RING = P.get("ring", {"z": 4.07, "h": 0.36, "t": 0.22, "gap": 0.03, "axis": (0.0, -0.35)})
TAILS = P.get("tails", [
    # (x en haut, x en bas, z du bas, largeur, épaisseur décalée)
    {"x0": 0.36, "x1": 0.46, "z1": 2.95, "w": 0.36, "layer": 0},
    {"x0": 0.12, "x1": 0.06, "z1": 3.28, "w": 0.34, "layer": 1},
])
TAIL_TOP = P.get("tail_top", 4.02)
STITCH = P.get("stitch", 0.07)           # taille d'une maille
OVER_KEY = "sur_haut"                     # nom lu par le site (OVER_TOP_MORPH)
OVER_GAP = P.get("over_gap", 0.025)       # écart entre le pan et le haut
# os qui font bouger l'écharpe : le buste et la tête, pas les épaules ni les bras
BONES = set(P.get("bones", ("DEF-spine", "DEF-spine.001", "DEF-spine.002", "DEF-spine.003", "DEF-head")))


def srgb(hex_):
    def lin(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(lin(int(hex_[i:i + 2], 16)) for i in (1, 3, 5))


def hex_rgb(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)], dtype=np.float32)


def knit_tile(name, hex_, cells=4, size=48):
    """Mailles en V (cellules × cellules), d'une seule couleur, répétables"""
    n = cells * size
    ys, xs = np.mgrid[0:n, 0:n].astype(np.float32)
    s = (xs % size + 0.5) / size
    t = (ys % size + 0.5) / size
    xl = 0.5 - 0.38 * t
    d = np.minimum(np.abs(s - xl), np.abs(s - (1 - xl)))
    shade = 0.7 + 0.32 * np.exp(-(d / 0.16) ** 2) * (0.88 + 0.12 * np.sin(np.pi * t))
    rgb = hex_rgb(hex_)[None, None, :] * shade[..., None]
    rgba = np.concatenate([np.clip(rgb, 0, 1), np.ones((n, n, 1), dtype=np.float32)], axis=2)
    img = bpy.data.images.get(name)
    if img and tuple(img.size) != (n, n):
        bpy.data.images.remove(img)
        img = None
    img = img or bpy.data.images.new(name, n, n, alpha=False)
    img.pixels.foreach_set(rgba.astype(np.float32).ravel())
    img.update()
    img.pack()
    return img


def knit_material(name, image, hex_):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        if n.type not in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL"):
            nt.nodes.remove(n)
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Roughness"].default_value = 0.95
    b.inputs["Metallic"].default_value = 0.0
    b.inputs["Sheen Weight"].default_value = 0.2
    tx = nt.nodes.new("ShaderNodeTexImage")
    tx.image = image
    tx.extension = "REPEAT"
    tx.location = (-400, 200)
    nt.links.new(tx.outputs["Color"], b.inputs["Base Color"])
    m.diffuse_color = (*srgb(hex_), 1)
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
    # le corps et tous les hauts : le rayon venu de devant touche le plus épais
    tops = sorted(o.name for o in bpy.data.objects if o.type == "MESH" and o.get("cache_torse"))
    overs, opolys = list(verts), list(polys)
    for name in tops:
        o = bpy.data.objects[name]
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        base = len(overs)
        overs += [o.matrix_world @ v.co for v in me.vertices]
        opolys += [[base + i for i in p.vertices] for p in me.polygons]
        ev.to_mesh_clear()
    outer = BVHTree.FromPolygons(overs, opolys)

    def front_y(x, z, tree=bvh):
        hit = tree.ray_cast(Vector((x, -10, z)), Vector((0, 1, 0)))
        return hit[0].y if hit[0] else None

    shift = {}                                # sommet → avance (y) de la clé sur_haut

    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    MAT_RED, MAT_WHITE = 0, 1

    def add(vs, uvs, mat=MAT_RED):
        f = bm.faces.new(vs)
        f.smooth = True
        f.material_index = mat
        for loop, c in zip(f.loops, uvs):
            loop[uv].uv = c
        return f

    # --- le tour du cou : un boudin qui épouse le cou, un peu plissé
    ax, ay = RING["axis"]
    N = 72
    zc = RING["z"]
    # rayons lancés depuis l'axe du cou vers l'extérieur (de l'extérieur, ils
    # tomberaient sur les épaules) ; plus haut que zc + 0.05, ils touchent
    # l'intérieur de la tête
    radii = []
    for k in range(N):
        th = 2 * math.pi * k / N
        d = Vector((math.cos(th), math.sin(th), 0))
        best = 0.0
        for dz in (-0.13, -0.06, 0.0, 0.05):
            c = Vector((ax, ay, zc + dz))
            hit = bvh.ray_cast(c, d, 1.5)
            if hit[0]:
                best = max(best, (hit[0] - c).length)
        radii.append(best or 0.8)
    for _ in range(6):
        radii = [max(radii[k], (radii[k - 1] + 2 * radii[k] + radii[(k + 1) % N]) / 4) for k in range(N)]
    SEC = 16
    ring = []
    for k in range(N):
        th = 2 * math.pi * k / N
        d = Vector((math.cos(th), math.sin(th), 0))
        # plis doux : épaisseur et hauteur qui ondulent un peu autour du cou
        wob = noise.noise(Vector((math.cos(th) * 2.2, math.sin(th) * 2.2, 0.7)))
        h = RING["h"] * (1 + 0.12 * wob)
        t = RING["t"] * (1 + 0.18 * noise.noise(Vector((math.cos(th) * 3.1, math.sin(th) * 3.1, 2.3))))
        center = Vector((ax, ay, zc)) + d * (radii[k] + RING["gap"] + t / 2)
        sec = []
        for j in range(SEC):
            a = 2 * math.pi * j / SEC
            # section : un ovale aplati contre le cou, bombé dehors
            out = math.cos(a) * (t / 2) * (1.0 if math.cos(a) > 0 else 0.7)
            up = math.sin(a) * h / 2
            sec.append(bm.verts.new(center + d * out + Vector((0, 0, up + 0.025 * math.sin(th * 5 + a)))))
        ring.append(sec)
    circ = sum(radii) / N * 2 * math.pi
    for k in range(N):
        k1 = (k + 1) % N
        u0, u1 = k / N * circ / STITCH / 4, (k + 1) / N * circ / STITCH / 4
        for j in range(SEC):
            j1 = (j + 1) % SEC
            v0, v1 = j / SEC * 2.5, (j + 1) / SEC * 2.5
            add([ring[k][j], ring[k1][j], ring[k1][j1], ring[k][j1]], [(v0, u0), (v0, u1), (v1, u1), (v1, u0)])

    # --- les pans : des bandes épaisses qui retombent sur la poitrine
    for tail in TAILS:
        NL, NW = 30, 8
        rows_f, rows_b = [], []
        for i in range(NL + 1):
            s = i / NL
            z = TAIL_TOP + (tail["z1"] - TAIL_TOP) * s
            xc = tail["x0"] + (tail["x1"] - tail["x0"]) * s ** 1.3
            w = tail["w"] * (1 - 0.08 * s)
            row_f, row_b = [], []
            for j in range(NW + 1):
                x = xc + (j / NW - 0.5) * w
                fy = front_y(x, z)
                fy = fy if fy is not None else -1.2
                lift = 0.04 + tail["layer"] * 0.07 + 0.015 * math.sin(s * 5 + j * 0.4)
                row_b.append(bm.verts.new((x, fy - lift, z)))
                row_f.append(bm.verts.new((x, fy - lift - 0.065, z)))
            rows_f.append(row_f)
            rows_b.append(row_b)
        length = TAIL_TOP - tail["z1"]

        # clé sur_haut : de combien avancer chaque point du pan pour passer
        # devant le plus épais des hauts, puis lissé (minimum glissant, puis
        # moyenne sur la même fenêtre : le pan reste devant le haut partout)
        need = []
        for i in range(NL + 1):
            row = []
            for j in range(NW + 1):
                v = rows_b[i][j].co
                oy = front_y(v.x, v.z, outer)
                limit = (oy if oy is not None else v.y) - OVER_GAP - tail["layer"] * 0.07
                row.append(min(0.0, limit - v.y))
            need.append(row)

        def around(grid, i, j):
            return [grid[a][b] for a in range(max(0, i - 3), min(NL, i + 3) + 1)
                    for b in range(max(0, j - 1), min(NW, j + 1) + 1)]

        low = [[min(around(need, i, j)) for j in range(NW + 1)] for i in range(NL + 1)]
        smooth = [[sum(around(low, i, j)) / len(around(low, i, j)) for j in range(NW + 1)] for i in range(NL + 1)]
        for i in range(NL + 1):
            for j in range(NW + 1):
                shift[rows_b[i][j]] = shift[rows_f[i][j]] = smooth[i][j]

        def band_mat(s):
            """Deux rayures blanches près du bout"""
            return MAT_WHITE if (0.72 < s < 0.79) or (0.86 < s < 0.93) else MAT_RED

        for i in range(NL):
            s = (i + 0.5) / NL
            m = band_mat(s)
            for j in range(NW):
                uvs = [(j / NW * tail["w"] / STITCH / 4, i / NL * length / STITCH / 4),
                       ((j + 1) / NW * tail["w"] / STITCH / 4, i / NL * length / STITCH / 4),
                       ((j + 1) / NW * tail["w"] / STITCH / 4, (i + 1) / NL * length / STITCH / 4),
                       (j / NW * tail["w"] / STITCH / 4, (i + 1) / NL * length / STITCH / 4)]
                add([rows_f[i][j], rows_f[i][j + 1], rows_f[i + 1][j + 1], rows_f[i + 1][j]], uvs, m)
                add([rows_b[i][j + 1], rows_b[i][j], rows_b[i + 1][j], rows_b[i + 1][j + 1]], uvs[::-1], m)
            for jj, flip in ((0, True), (NW, False)):
                q = [rows_f[i][jj], rows_b[i][jj], rows_b[i + 1][jj], rows_f[i + 1][jj]]
                add(q[::-1] if not flip else q, [(0, 0), (0.2, 0), (0.2, 0.2), (0, 0.2)], m)
        for j in range(NW):
            add([rows_f[NL][j], rows_f[NL][j + 1], rows_b[NL][j + 1], rows_b[NL][j]], [(0, 0), (0.2, 0), (0.2, 0.2), (0, 0.2)])
        # franges : de petits brins au bout du pan
        for j in range(9):
            x = rows_f[NL][0].co.x + (rows_f[NL][NW].co.x - rows_f[NL][0].co.x) * (j + 0.5) / 9
            top = Vector((x, (rows_f[NL][0].co.y + rows_b[NL][0].co.y) / 2, tail["z1"] + 0.01))
            bottom = top + Vector((0.01 * math.sin(j * 1.7), -0.005, -0.11 - 0.02 * math.sin(j * 2.3)))
            seg = 6
            ring_a, ring_b = [], []
            for kk in range(seg):
                a = 2 * math.pi * kk / seg
                o = Vector((math.cos(a) * 0.016, math.sin(a) * 0.016, 0))
                ring_a.append(bm.verts.new(top + o))
                ring_b.append(bm.verts.new(bottom + o * 0.7))
            for kk in range(seg):
                k1 = (kk + 1) % seg
                add([ring_a[kk], ring_b[kk], ring_b[k1], ring_a[k1]], [(0, 0), (0, 0.3), (0.1, 0.3), (0.1, 0)])
            tip = bm.verts.new(bottom + Vector((0, 0, -0.012)))
            for kk in range(seg):
                add([ring_b[kk], tip, ring_b[(kk + 1) % seg]], [(0, 0.3), (0.05, 0.35), (0.1, 0.3)])
            col = round((j + 0.5) / 9 * NW)
            for v in ring_a + ring_b + [tip]:
                shift[v] = smooth[NL][col]

    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.normal_update()
    alt = [shift.get(v, 0.0) for v in bm.verts]

    # --- poids du squelette : ceux des sommets du torse les plus proches, mais
    # seulement pour les os du buste et de la tête (BONES) : liée aux épaules,
    # l'écharpe s'étirait avec les bras
    torso = bpy.data.objects["Milo_torse"]
    names = {g.index: g.name for g in torso.vertex_groups}
    tv = torso.data.vertices
    tree = kdtree.KDTree(len(tv))
    for v in tv:
        tree.insert(torso.matrix_world @ v.co, v.index)
    tree.balance()

    def bone_weights(co):
        for n in (16, 64, 256):
            acc = {}
            for _, idx, d in tree.find_n(co, n):
                k = 1.0 / (d + 0.03) ** 2
                for g in tv[idx].groups:
                    if names[g.group] in BONES:
                        acc[names[g.group]] = acc.get(names[g.group], 0.0) + g.weight * k
            total = sum(acc.values())
            if total > 0:
                return {b: w / total for b, w in acc.items()}
        return {"DEF-spine.003": 1.0}

    def mix(ws):
        acc = {}
        for w in ws:
            for b, val in w.items():
                acc[b] = acc.get(b, 0.0) + val / len(ws)
        return acc

    bm.verts.index_update()
    weights = [bone_weights(v.co) for v in bm.verts]
    # le tour du cou bouge d'un bloc par tranche (sinon le boudin se tord) :
    # chaque tranche prend la moyenne de ses sommets et de ses voisines
    slices = [mix([weights[v.index] for v in sec]) for sec in ring]
    for k, sec in enumerate(ring):
        w = mix([slices[k - 1], slices[k], slices[k], slices[(k + 1) % N]])
        for v in sec:
            weights[v.index] = w
    for i, w in enumerate(weights):
        kept = {b: val for b, val in w.items() if val > 0.01}
        total = sum(kept.values())
        weights[i] = {b: val / total for b, val in kept.items()}

    old = bpy.data.objects.get(NAME)
    if old:
        om = old.data
        bpy.data.objects.remove(old)
        if om.users == 0:
            bpy.data.meshes.remove(om)
    mesh = bpy.data.meshes.new(NAME)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(knit_material("Echarpe_Rouge", knit_tile(f"{NAME}_tricot", RED), RED))
    mesh.materials.append(knit_material("Echarpe_Rayure", knit_tile(f"{NAME}_tricot_rayure", STRIPE), STRIPE))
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
    obj.shape_key_add(name="Basis", from_mix=False)
    over = obj.shape_key_add(name=OVER_KEY, from_mix=False)
    for i, dy in enumerate(alt):
        if dy:
            over.data[i].co.y += dy
    result = {"object": obj.name, "verts": len(mesh.vertices), "groups": sorted(groups),
              "neck_r": [round(min(radii), 2), round(max(radii), 2)],
              "tops": tops, "over_max": round(-min(alt), 3)}
finally:
    rig.data.pose_position = prev_pose
    bpy.context.view_layer.update()
