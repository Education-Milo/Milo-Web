"""Pull tricoté de Milo (`hoodie_nordic`) : le sweat à capuche, en version
pull d'hiver vert sapin, à jacquard rouge et crème (flocons, zigzags,
losanges), côtes aux poignets et en bas.

Part d'un sweat existant (hoodie_orange : même forme, mêmes poids du
squelette), sans son logo. Le motif est une vraie grille de tricot : chaque
case est une maille (un « V » dessiné dans la texture), sa couleur vient de
la grille. La grille du corps est enroulée autour du torse (couture au milieu
du dos), celle des manches autour de chaque bras (couture dessous). La
capuche est en tricot uni et les bords en côtes, en textures répétées.

Textures générées ici et rangées dans le .blend. Relancer le script remplace
le pull. À lancer dans Blender, MiloV15.blend ouvert.
Repère du rig : Milo regarde -Y, sa gauche est +X, Z en haut."""
import bpy, bmesh, math
import numpy as np
from mathutils import Vector

P = globals().get("PARAMS", {})
SOURCE = P.get("source", "hoodie_orange")
NAME = P.get("name", "hoodie_nordic")
PALETTE = P.get("palette", {
    "G": "#2C6A47",   # vert sapin (fond)
    "D": "#1F4D34",   # vert foncé (côtes, ombres)
    "C": "#F4EAD5",   # crème
    "R": "#C2312A",   # rouge
})
# Grilles (en mailles)
TORSO_COLS, TORSO_ROWS = 96, 46       # autour du torse × de l'ourlet à l'encolure
SLEEVE_COLS, SLEEVE_ROWS = 48, 18     # autour du bras × de l'épaule au poignet
TORSO_Z = (1.6, 4.36)                 # hauteurs couvertes par la grille du corps
ARM_X = (1.12, 2.26)                  # le bras commence là (sinon : torse)
TORSO_AXIS = (0.0, -0.28)             # axe du torse (x, y)
ARM_AXIS = (-0.14, 3.73)              # axe des bras (y, z)
STITCH = (0.075, 0.058)               # taille d'une maille (largeur, hauteur) pour les tricots répétés
TEX = 1024
# Zones de la texture du corps : torse en haut, manches en bas
TORSO_V = (0.28, 1.0)
SLEEVE_V = (0.0, 0.26)


def hex_rgb(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)], dtype=np.float32)


COLORS = {k: hex_rgb(v) for k, v in PALETTE.items()}


# ─── Grilles de tricot ─────────────────────────────────────────────────────
SNOWFLAKE = [
    "...C...",
    ".C.C.C.",
    "..CCC..",
    "CCC.CCC",
    "..CCC..",
    ".C.C.C.",
    "...C...",
]


def torso_chart():
    """Grille du corps, rang 0 en bas (juste au-dessus des côtes)"""
    g = np.full((TORSO_ROWS, TORSO_COLS), "G", dtype="<U1")

    def stripe(row, color):
        g[row, :] = color

    def pepper(r0, r1, step=6):
        for r in range(r0, r1):
            for c in range(TORSO_COLS):
                if (r - r0) % 3 == 1 and (c + (r // 3) * 3) % step == 0:
                    g[r, c] = "C"

    pepper(0, 9)
    # petite frise de zigzags, rouge sur crème
    for r in (9, 15):
        stripe(r, "C")
    for r in range(10, 15):
        g[r, :] = "C"
        for c in range(TORSO_COLS):
            k = c % 8
            if abs(k - 4) == r - 10 or abs(k - 4) == r - 10 - 1 and r > 10:
                g[r, c] = "R"
    pepper(16, 24)
    # grande frise de la poitrine : flocons crème sur rouge, entre deux bandes
    stripe(24, "C")
    stripe(25, "R")
    for r in range(26, 35):
        g[r, :] = "R"
    for c0 in range(0, TORSO_COLS, 12):
        for i, line in enumerate(SNOWFLAKE):
            for j, ch in enumerate(line):
                if ch == "C":
                    g[27 + (6 - i), c0 + 2 + j] = "C"
        # petits losanges verts entre les flocons
        for dr, dc in ((0, 0), (1, -1), (1, 1), (2, 0)):
            g[29 + dr, (c0 + 10 + dc) % TORSO_COLS] = "G"
    stripe(35, "R")
    stripe(36, "C")
    # losanges (yoke) jusqu'à l'encolure
    for r in range(37, TORSO_ROWS):
        for c in range(TORSO_COLS):
            k = c % 6
            d = abs(k - 3) + abs((r - 37) % 6 - 3)
            g[r, c] = "C" if d == 3 else "G"
    return g


def sleeve_chart():
    """Grille d'une manche, rang 0 à l'épaule"""
    g = np.full((SLEEVE_ROWS, SLEEVE_COLS), "G", dtype="<U1")
    for r in range(0, 11):
        for c in range(SLEEVE_COLS):
            if r % 3 == 1 and (c + (r // 3) * 3) % 6 == 0:
                g[r, c] = "C"
    for r, color in ((11, "C"), (12, "R"), (13, "R"), (14, "C"), (16, "R")):
        g[r, :] = color
    return g


# ─── Dessin des mailles ────────────────────────────────────────────────────
def stitch_shade(s, t):
    """Relief d'une maille (s, t dans [0, 1] : largeur, hauteur) : deux jambes
    en V, plus claires au milieu, sillons sombres entre les mailles"""
    xl = 0.5 - 0.38 * t
    d = np.minimum(np.abs(s - xl), np.abs(s - (1 - xl)))
    leg = np.exp(-(d / 0.16) ** 2)
    rows = 0.88 + 0.12 * np.sin(np.pi * t)
    return 0.7 + 0.32 * leg * rows


def render_chart(chart, width, height):
    rows, cols = chart.shape
    ys, xs = np.mgrid[0:height, 0:width].astype(np.float32)
    u = (xs + 0.5) / width * cols
    v = (ys + 0.5) / height * rows
    ci = np.clip(u.astype(int), 0, cols - 1)
    ri = np.clip(v.astype(int), 0, rows - 1)
    s, t = u - ci, v - ri
    lut = {k: i for i, k in enumerate(COLORS)}
    idx = np.vectorize(lut.get)(chart)
    palette = np.stack(list(COLORS.values()))
    rgb = palette[idx[ri, ci]] * stitch_shade(s, t)[..., None]
    return np.clip(rgb, 0, 1)


def make_image(name, rgb):
    h, w, _ = rgb.shape
    img = bpy.data.images.get(name)
    if img and (img.size[0] != w or img.size[1] != h):
        bpy.data.images.remove(img)
        img = None
    img = img or bpy.data.images.new(name, w, h, alpha=False)
    rgba = np.concatenate([rgb, np.ones((h, w, 1), dtype=np.float32)], axis=2)
    img.pixels.foreach_set(rgba.astype(np.float32).ravel())
    img.update()
    img.pack()
    return img


def body_texture():
    tex = np.zeros((TEX, TEX, 3), dtype=np.float32)
    t0, t1 = int(TORSO_V[0] * TEX), int(TORSO_V[1] * TEX)
    tex[t0:t1] = render_chart(torso_chart(), TEX, t1 - t0)
    s0, s1 = int(SLEEVE_V[0] * TEX), int(SLEEVE_V[1] * TEX)
    tex[s0:s1] = render_chart(sleeve_chart(), TEX, s1 - s0)
    # (entre les deux : du vert, pour le filtrage aux bords des zones)
    tex[s1:t0] = COLORS["G"]
    return tex


def tile(chart_rows, size=64):
    chart = np.array([list(r) for r in chart_rows])
    return render_chart(chart, size * chart.shape[1], size * chart.shape[0])


def material(name, image=None, color=None, rough=0.95, sheen=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        if n.type not in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL"):
            nt.nodes.remove(n)
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = 0.0
    b.inputs["Sheen Weight"].default_value = sheen
    if image:
        tx = nt.nodes.new("ShaderNodeTexImage")
        tx.image = image
        tx.extension = "REPEAT"
        tx.location = (-400, 200)
        nt.links.new(tx.outputs["Color"], b.inputs["Base Color"])
        m.diffuse_color = (*COLORS["G"], 1)
    if color is not None:
        b.inputs["Base Color"].default_value = (*[c ** 2.2 for c in color], 1)
        m.diffuse_color = (*color, 1)
    m.use_backface_culling = False     # une seule couche de tricot : visible des deux côtés
    return m


# ─── Le pull ───────────────────────────────────────────────────────────────
src = bpy.data.objects[SOURCE]
old = bpy.data.objects.get(NAME)
if old:
    om = old.data
    bpy.data.objects.remove(old)
    if om.users == 0:
        bpy.data.meshes.remove(om)
obj = src.copy()
obj.data = src.data.copy()
obj.name = NAME
obj.data.name = NAME
for coll in src.users_collection:
    coll.objects.link(obj)
obj["cache_torse"] = True

bm = bmesh.new()
bm.from_mesh(obj.data)
bm.faces.ensure_lookup_table()
OLD_BODY, OLD_TRIM, OLD_CORD, OLD_LOGO = 0, 1, 2, 3
# sans le logo
logo = [f for f in bm.faces if f.material_index == OLD_LOGO]
bmesh.ops.delete(bm, geom=logo, context="FACES")
# la capuche : le plus petit morceau de tissu (le corps est d'un seul tenant)
seen, parts = set(), []
for f in bm.faces:
    if f.material_index != OLD_BODY or f in seen:
        continue
    stack, part = [f], []
    while stack:
        x = stack.pop()
        if x in seen:
            continue
        seen.add(x)
        part.append(x)
        for e in x.edges:
            for g in e.link_faces:
                if g.material_index == OLD_BODY and g not in seen:
                    stack.append(g)
    parts.append(part)
parts.sort(key=len, reverse=True)
hood = {f for part in parts[1:] for f in part}

uv = bm.loops.layers.uv.verify()
MAT_KNIT, MAT_PLAIN, MAT_RIB, MAT_CORD = 0, 1, 2, 3


def wrap_face(f, us, period):
    """Une face à cheval sur la couture : ses u sont ramenés du même côté"""
    if max(us) - min(us) > period / 2:
        us = [u + period if u < period / 2 else u for u in us]
    for loop, u in zip(f.loops, us):
        loop[uv].uv.x = u


def torso_angle(co):
    return math.atan2(co.x - TORSO_AXIS[0], -(co.y - TORSO_AXIS[1]))     # 0 devant, ±π au milieu du dos


def arm_angle(co):
    return math.atan2(co.y - ARM_AXIS[0], co.z - ARM_AXIS[1])             # 0 dessus, ±π dessous


for f in bm.faces:
    c = f.calc_center_median()
    on_arm = abs(c.x) > ARM_X[0]
    if f.material_index == OLD_CORD:
        f.material_index = MAT_CORD
        continue
    if f.material_index == OLD_TRIM:
        # côtes : une côte = deux mailles de large, répétées
        f.material_index = MAT_RIB
        if on_arm:
            circ = 2 * math.pi * 0.47
            us = [(arm_angle(l.vert.co) + math.pi) / (2 * math.pi) * circ / (STITCH[0] * 2) for l in f.loops]
            for l in f.loops:
                l[uv].uv.y = abs(l.vert.co.x) / (STITCH[1] * 2)
            wrap_face(f, us, circ / (STITCH[0] * 2))
        else:
            circ = 2 * math.pi * 1.15
            us = [(torso_angle(l.vert.co) + math.pi) / (2 * math.pi) * circ / (STITCH[0] * 2) for l in f.loops]
            for l in f.loops:
                l[uv].uv.y = l.vert.co.z / (STITCH[1] * 2)
            wrap_face(f, us, circ / (STITCH[0] * 2))
        continue
    if f in hood:
        # capuche : tricot uni, projeté de dos
        f.material_index = MAT_PLAIN
        for l in f.loops:
            l[uv].uv = (l.vert.co.x / (STITCH[0] * 4), l.vert.co.z / (STITCH[1] * 4))
        continue
    f.material_index = MAT_KNIT
    if on_arm:
        us = [(arm_angle(l.vert.co) + math.pi) / (2 * math.pi) for l in f.loops]
        for l in f.loops:
            t = min(max((abs(l.vert.co.x) - ARM_X[0]) / (ARM_X[1] - ARM_X[0]), 0.0), 1.0)
            l[uv].uv.y = SLEEVE_V[0] + (SLEEVE_V[1] - SLEEVE_V[0]) * t
        wrap_face(f, us, 1.0)
    else:
        us = [(torso_angle(l.vert.co) + math.pi) / (2 * math.pi) for l in f.loops]
        for l in f.loops:
            t = min(max((l.vert.co.z - TORSO_Z[0]) / (TORSO_Z[1] - TORSO_Z[0]), 0.0), 0.999)
            l[uv].uv.y = TORSO_V[0] + (TORSO_V[1] - TORSO_V[0]) * t
        wrap_face(f, us, 1.0)

bm.to_mesh(obj.data)
bm.free()

body_img = make_image(f"{NAME}_tricot", body_texture())
# tricot uni (4 × 4 mailles) et côtes (une maille vert foncé, une verte, sur 2 rangs)
plain_img = make_image(f"{NAME}_uni", tile(["GGGG", "GGGG", "GGGG", "GGGG"], 48))
rib_img = make_image(f"{NAME}_cotes", tile(["DG", "DG"], 48))
me = obj.data
# (vider les emplacements de matériaux remet toutes les faces sur le premier :
# on garde la répartition faite plus haut)
face_mats = [p.material_index for p in me.polygons]
me.materials.clear()
me.materials.append(material("Pull_Nordique", image=body_img, rough=0.95, sheen=0.15))
me.materials.append(material("Pull_Nordique_Uni", image=plain_img, rough=0.95, sheen=0.15))
me.materials.append(material("Pull_Nordique_Cotes", image=rib_img, rough=0.95, sheen=0.15))
me.materials.append(material("Pull_Nordique_Cordon", color=COLORS["C"], rough=0.8))
me.polygons.foreach_set("material_index", face_mats)
me.update()
obj.hide_set(False)
result = {"object": obj.name, "verts": len(me.vertices), "faces": len(me.polygons), "hood_faces": len(hood),
          "parts": [len(p) for p in parts]}
