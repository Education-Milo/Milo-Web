"""Accessoires de l'émote « OpenGift » : un petit cadeau que Milo ouvre, et le
petit sapin de Noël qui en jaillit (l'animation : open_gift.py).

Comme le trophée (trophy_setup.py) : des os qui ne déforment rien, et des
maillages accrochés à ces os, masqués partout sur le site sauf pendant le
clip (cf. EMOTE_PROPS dans miloModel.ts).

  cadeau_racine     (enfant de root)  → cadeau_emote : la boîte, ouverte en haut
  cadeau_couvercle  (enfant du cadeau) → cadeau_emote_couvercle : le couvercle et son nœud
  cadeau_sapin      (enfant du cadeau) → sapin_emote : le sapin, rangé dans la boîte

Repère des maillages (au repos) : origine au centre du fond de la boîte, Z en
haut, -Y vers l'avant (vers la salle quand Milo tient le cadeau).
Relançable : remplace ce qui existe déjà."""
import bpy, bmesh, math
from mathutils import Matrix, Vector

P = globals().get("PARAMS", {})
HALF_X = P.get("half_x", 0.6)        # demi-largeur de la boîte
HALF_Y = P.get("half_y", 0.42)       # demi-profondeur (moins profonde : ses bras sont courts)
HEIGHT = P.get("height", 0.78)       # hauteur de la boîte
WALL = 0.035                         # épaisseur des parois
CORNER = 0.08                        # arrondi des coins (vu de dessus)
BAND = P.get("band", 0.08)           # demi-largeur du ruban
LID = {"over": 0.035, "z0": 0.68, "z1": 0.88}
BOW = 1.35                           # taille du nœud

rig = bpy.data.objects["rig"]
vl = bpy.context.view_layer
BONES = {"cadeau_racine": "root", "cadeau_couvercle": "cadeau_racine", "cadeau_sapin": "cadeau_racine"}
MESHES = {"cadeau_emote": "cadeau_racine", "cadeau_emote_couvercle": "cadeau_couvercle", "sapin_emote": "cadeau_sapin"}


def srgb(hex_):
    def lin(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(lin(int(hex_[i:i + 2], 16)) for i in (1, 3, 5))


def material(name, hex_, rough, metal=0.0, emit=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    col = srgb(hex_)
    b.inputs["Base Color"].default_value = (*col, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Emission Color"].default_value = (*col, 1)
    b.inputs["Emission Strength"].default_value = emit
    m.diffuse_color = (*col, 1)
    return m


RED = material("Cadeau_Rouge", "#D3252C", 0.45)
INSIDE = material("Cadeau_Interieur", "#7E1A1E", 0.8)
# or chaud, un peu lumineux (comme le trophée : sans environnement, un or
# trop métallique paraît sombre)
GOLD = material("Cadeau_Or", "#F4B632", 0.3, 0.45, 0.1)
GREEN = material("Sapin_Vert", "#2F8A43", 0.7)
GREEN_DARK = material("Sapin_Vert_Fonce", "#1F6531", 0.75)
TRUNK = material("Sapin_Tronc", "#6E4122", 0.8)
STAR = material("Sapin_Etoile", "#FFD44D", 0.25, 0.2, 0.9)
BALLS = [material("Boule_Rouge", "#E8323A", 0.22, 0.1, 0.05), GOLD,
         material("Boule_Bleue", "#3B8BE0", 0.22, 0.1, 0.05), material("Boule_Blanche", "#F5F1E6", 0.3)]

# ── Os ───────────────────────────────────────────────────────────────────────
prev_mode = bpy.context.mode
prev_active = vl.objects.active
if prev_mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")
vl.objects.active = rig
rig.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
eb = rig.data.edit_bones
for name in reversed(list(BONES)):
    if name in eb:
        eb.remove(eb[name])
for name, parent in BONES.items():
    b = eb.new(name)
    b.head = (0, 0, 0)
    b.tail = (0, 0, 0.5)
    b.roll = 0
    b.parent = eb[parent]
    b.use_connect = False
    b.use_deform = False
bpy.ops.object.mode_set(mode="POSE")
for name in BONES:
    rig.pose.bones[name].rotation_mode = "QUATERNION"
    for coll in rig.data.bones["root"].collections:
        coll.assign(rig.data.bones[name])
bpy.ops.object.mode_set(mode="OBJECT")


# ── Outils ───────────────────────────────────────────────────────────────────
def rounded_rect(hx, hy, corner, cuts=(), n_side=10, n_corner=6):
    """Contour d'un rectangle aux coins arrondis (sens trigonométrique), avec
    sa normale extérieure en chaque point ; passe exactement par les `cuts`
    (bords du ruban) sur chaque côté"""
    pts = []
    for side in range(4):
        ang = side * math.pi / 2
        rot = Matrix.Rotation(ang, 2)
        h_n, h_t = (hx, hy) if side % 2 == 0 else (hy, hx)
        inner = h_t - corner
        # côté : de -inner à +inner le long de la tangente
        ts = sorted({round(-inner + 2 * inner * i / n_side, 5) for i in range(n_side)} | {round(c, 5) for c in cuts if -inner < c < inner})
        for t in ts:
            p = rot @ Vector((h_n, t))
            pts.append((p, rot @ Vector((1, 0))))
        # coin
        for k in range(n_corner):
            a = ang + (k / n_corner) * math.pi / 2
            c = rot @ Vector((h_n - corner, inner))
            d = Vector((math.cos(a), math.sin(a)))
            pts.append((c + d * corner, d))
    return pts


def on_band(p, hx, hy):
    """Le point du contour est-il sous le ruban (bande verticale de son côté) ?"""
    on_side_x = (hx - abs(p.x)) < (hy - abs(p.y))
    return abs(p.y) < BAND if on_side_x else abs(p.x) < BAND


def sweep(bm, path, profile, mats, close_bottom=None, close_top=None):
    """Profil (décalage selon la normale, z) balayé le long du contour.
    mats(i_profil, point) → indice de matériau du segment"""
    rings = []
    for k, (r, z) in enumerate(profile):
        rings.append([bm.verts.new((p.x + n.x * r, p.y + n.y * r, z)) for p, n in path])
    n = len(path)
    for k in range(len(profile) - 1):
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new([rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]])
            mid = (path[i][0] + path[j][0]) / 2
            f.material_index = mats(k, mid)
            f.smooth = True
    for ring, mat, up in ((rings[0], close_bottom, False), (rings[-1], close_top, True)):
        if mat is None:
            continue
        c = bm.verts.new(sum((v.co for v in ring), Vector()) / len(ring))
        for i in range(n):
            q = [ring[i], ring[(i + 1) % n], c]
            f = bm.faces.new(q if up else q[::-1])
            f.material_index = mat
            f.smooth = False
    return rings


def plate(bm, lo, hi, mat):
    """Petite plaque (boîte) entre deux coins"""
    r = bmesh.ops.create_cube(bm, size=1.0)
    for v in r["verts"]:
        v.co = Vector((lo[i] + (hi[i] - lo[i]) * (v.co[i] + 0.5) for i in range(3)))
    for f in {f for v in r["verts"] for f in v.link_faces}:
        f.material_index = mat
        f.smooth = False


def ellipsoid(bm, center, radii, rot, mat, seg=16, rings=10):
    r = bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    m = Matrix.Translation(center) @ rot @ Matrix.Diagonal((*radii, 1.0))
    for v in r["verts"]:
        v.co = m @ v.co
    for f in {f for v in r["verts"] for f in v.link_faces}:
        f.material_index = mat
        f.smooth = True


def finish(name, bm, mats, bone):
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    old = bpy.data.objects.get(name)
    if old:
        om = old.data
        bpy.data.objects.remove(old)
        if om.users == 0:
            bpy.data.meshes.remove(om)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    (bpy.data.collections.get("Assets") or bpy.context.scene.collection).objects.link(ob)
    prev_pos = rig.data.pose_position
    rig.data.pose_position = "REST"
    vl.update()
    ob.parent = rig
    ob.parent_type = "BONE"
    ob.parent_bone = bone
    vl.update()
    ob.matrix_world = Matrix.Identity(4)
    rig.data.pose_position = prev_pos
    vl.update()
    ob.hide_set(True)
    return {"verts": len(me.vertices), "faces": len(me.polygons)}


report = {}

# ── La boîte : ouverte en haut, parois épaisses, ruban sur les côtés ─────────
bm = bmesh.new()
path = rounded_rect(HALF_X, HALF_Y, CORNER, cuts=(-BAND, BAND))
profile = [(-0.07, 0.0), (-0.025, 0.012), (0.0, 0.055), (0.0, HEIGHT), (-WALL, HEIGHT), (-WALL, 0.06)]


def box_mats(k, p):
    if k >= 3:
        return 1                            # bord et intérieur
    return 2 if on_band(p, HALF_X, HALF_Y) else 0


sweep(bm, path, profile, box_mats, close_bottom=0, close_top=1)
# ruban sous la boîte
plate(bm, (-BAND, -HALF_Y + 0.07, -0.008), (BAND, HALF_Y - 0.07, 0.002), 2)
plate(bm, (-HALF_X + 0.07, -BAND, -0.008), (HALF_X - 0.07, BAND, 0.002), 2)
report["cadeau_emote"] = finish("cadeau_emote", bm, [RED, INSIDE, GOLD], "cadeau_racine")

# ── Le couvercle : un peu plus large, le ruban en croix et un gros nœud ──────
bm = bmesh.new()
lx, ly = HALF_X + LID["over"], HALF_Y + LID["over"]
path = rounded_rect(lx, ly, CORNER + LID["over"], cuts=(-BAND, BAND))
z0, z1 = LID["z0"], LID["z1"]
profile = [(-0.02, z0), (0.0, z0 + 0.01), (0.0, z1 - 0.02), (-0.02, z1)]


def lid_mats(k, p):
    return 1 if on_band(p, lx, ly) else 0


sweep(bm, path, profile, lid_mats, close_bottom=0, close_top=0)
plate(bm, (-BAND, -ly - 0.004, z1 - 0.004), (BAND, ly + 0.004, z1 + 0.012), 1)
plate(bm, (-lx - 0.004, -BAND, z1 - 0.004), (lx + 0.004, BAND, z1 + 0.012), 1)
# nœud : deux boucles bombées, un cœur, deux pans
for side in (-1, 1):
    ellipsoid(bm, Vector((side * 0.15, 0.0, 0.1)) * BOW + Vector((0, 0, z1)), Vector((0.16, 0.07, 0.1)) * BOW,
              Matrix.Rotation(side * -0.5, 4, "Y"), 1)
    ellipsoid(bm, Vector((side * 0.09, -0.06, 0.025)) * BOW + Vector((0, 0, z1)), Vector((0.11, 0.025, 0.04)) * BOW,
              Matrix.Rotation(side * 0.35, 4, "Y") @ Matrix.Rotation(side * 0.5, 4, "Z"), 1, seg=12, rings=8)
ellipsoid(bm, Vector((0, 0, 0.08)) * BOW + Vector((0, 0, z1)), Vector((0.07, 0.07, 0.065)) * BOW, Matrix.Identity(4), 1)
report["cadeau_emote_couvercle"] = finish("cadeau_emote_couvercle", bm, [RED, GOLD], "cadeau_couvercle")

# ── Le sapin : tronc, trois étages festonnés, boules et étoile ───────────────
bm = bmesh.new()
SEG = 28


def cone(bm, r_base, z_base, z_top, mat, mat_under, scallops=7, droop=0.035):
    """Un étage : cône festonné (le bord ondule et retombe), dessous fermé"""
    n_r = 6
    rings = []
    for k in range(n_r + 1):
        t = k / n_r                         # 0 : bord ; 1 : pointe
        ring = []
        for i in range(SEG):
            a = 2 * math.pi * i / SEG
            wave = 0.5 + 0.5 * math.cos(a * scallops)
            r = r_base * (1 - t) * (1 + 0.06 * wave * (1 - t))
            z = z_base + (z_top - z_base) * t - droop * (1 - wave) * (1 - t) ** 3
            ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
        rings.append(ring)
    for k in range(n_r):
        for i in range(SEG):
            j = (i + 1) % SEG
            f = bm.faces.new([rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]])
            f.material_index = mat
            f.smooth = True
    c = bm.verts.new((0, 0, z_base + 0.03))
    for i in range(SEG):
        f = bm.faces.new([rings[0][(i + 1) % SEG], rings[0][i], c])
        f.material_index = mat_under
        f.smooth = True


# tronc
r = bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=0.08, radius2=0.07, depth=0.36)
for v in r["verts"]:
    v.co.z += 0.24
for f in {f for v in r["verts"] for f in v.link_faces}:
    f.material_index = 2
# (rayon du bord, z du bord, z de la pointe) : le bas tient dans la boîte
TIERS = [(0.36, 0.3, 0.86), (0.29, 0.64, 1.1), (0.21, 0.92, 1.3)]
for rb, zb, zt in TIERS:
    cone(bm, rb, zb, zt, 0, 1)
# boules : sur le bord de chaque étage, en quinconce
k = 0
for t_i, (rb, zb, zt) in enumerate(TIERS):
    n = (5, 4, 3)[t_i]
    for i in range(n):
        a = 2 * math.pi * (i + 0.5 * t_i) / n + 0.3
        rr = rb * 0.86
        ellipsoid(bm, Vector((rr * math.cos(a), rr * math.sin(a), zb + 0.05)), (0.05, 0.05, 0.05),
                  Matrix.Identity(4), 4 + (k % 4), seg=10, rings=6)
        k += 1
# étoile à cinq branches, face à la salle (-Y), épaisse
ZS, RO, RI, TH = 1.39, 0.15, 0.062, 0.038
front, back = [], []
for i in range(10):
    a = math.pi / 2 + i * math.pi / 5
    rr = RO if i % 2 == 0 else RI
    x, z = rr * math.cos(a), ZS + rr * math.sin(a)
    front.append(bm.verts.new((x, -TH, z)))
    back.append(bm.verts.new((x, TH, z)))
cf = bm.verts.new((0, -TH * 1.8, ZS))
cb = bm.verts.new((0, TH * 1.8, ZS))
for i in range(10):
    j = (i + 1) % 10
    for q in ([front[i], front[j], cf], [back[j], back[i], cb], [front[j], front[i], back[i], back[j]]):
        f = bm.faces.new(q)
        f.material_index = 3
        f.smooth = False
report["sapin_emote"] = finish("sapin_emote", bm, [GREEN, GREEN_DARK, TRUNK, STAR] + BALLS, "cadeau_sapin")

vl.objects.active = prev_active
result = {"bones": [b for b in BONES if b in rig.data.bones], "meshes": report}
