"""Étape 2 du pull : épaisseur, bords côtelés, col roulé (poche kangourou en option).
Travaille sur « __hoodie_base » (créé par hoodie_body.py), en pose de repos.

Une seule couche de tissu (le matériau est visible des deux côtés) : pas de
doublure complète, qui doublait le nombre de sommets pour rien. L'épaisseur
n'est construite qu'aux ouvertures (une tranche rentrée vers l'intérieur), là
où elle se voit. Matériaux : 0 tissu, 1 bords côtelés / coutures."""
import bpy, bmesh, math
from mathutils import Vector
from mathutils.bvhtree import BVHTree

P = globals().get("PARAMS", {})
THICK = P.get("thick", 0.12)          # écart avec le corps (pull épais)
RIM = P.get("rim", 0.07)              # épaisseur du tissu, visible aux ouvertures
BAND_BULGE = P.get("band_bulge", 0.035)
# (pas de bande au col : le col est un bourrelet construit dans hoodie_finish.py)
BAND_RINGS = P.get("band_rings", {"cuff": 2, "hem": 2, "neck": 0})
# Col roulé obtenu en déplaçant les rangs du col : désactivé (dentelé sur le
# maillage allégé), remplacé par le bourrelet de hoodie_finish.py
COLLAR = P.get("collar", {"out": 0.0, "up": 0.0})
# Poche kangourou en relief : désactivée (bulge 0). Sur le maillage allégé, son
# bord accrochait la lumière en facettes claires.
POCKET = P.get("pocket", {"x": 0.62, "z0": 1.98, "z1": 2.7, "y": -0.5, "bulge": 0.0})

ob = bpy.data.objects["__hoodie_base"]
me = ob.data
bm = bmesh.new()
bm.from_mesh(me)
bm.normal_update()
dl = bm.verts.layers.deform.verify()

def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)

def boundary_loops():
    """Ouvertures, chacune comme liste ordonnée de sommets"""
    seen, out = set(), []
    for e in bm.edges:
        if not e.is_boundary or e in seen:
            continue
        start = e.verts[0]
        order, prev, cur = [start], None, start
        while True:
            nxt = [x.other_vert(cur) for x in cur.link_edges if x.is_boundary and x.other_vert(cur) is not prev]
            for x in cur.link_edges:
                if x.is_boundary:
                    seen.add(x)
            if not nxt or nxt[0] is start:
                break
            prev, cur = cur, nxt[0]
            order.append(cur)
        out.append(order)
    return out

def kind_of(loop):
    c = sum((v.co for v in loop), Vector()) / len(loop)
    if len(loop) < 12:
        return "tail", c
    return ("cuff" if abs(c.x) > 1.5 else ("neck" if c.z > 3.5 else "hem")), c

# ── Anneaux autour des ouvertures (bords côtelés, col) ──────────────────────
band_level, band_kind = {}, {}
for loop in boundary_loops():
    kind, _ = kind_of(loop)
    if kind == "tail":
        continue
    front = set(loop)
    for level in range(BAND_RINGS[kind]):
        nxt = set()
        for v in front:
            if v in band_level:
                continue
            band_level[v] = level
            band_kind[v] = kind
            for e in v.link_edges:
                o = e.other_vert(v)
                if o not in band_level:
                    nxt.add(o)
        front = nxt

def in_pocket(co):
    if co.y > POCKET["y"] or co.z < POCKET["z0"] or co.z > POCKET["z1"]:
        return 0.0
    t = (co.z - POCKET["z0"]) / (POCKET["z1"] - POCKET["z0"])
    half = POCKET["x"] * (1.0 - 0.3 * t)          # trapèze, plus large en bas
    edge = 1.0 - smoothstep(half - 0.12, half, abs(co.x))
    top = 1.0 - smoothstep(POCKET["z1"] - 0.1, POCKET["z1"], co.z)
    return edge * top

# Le corps tel qu'il est (avant gonflement) : le pull ne doit jamais y rentrer
body_bvh = BVHTree.FromBMesh(bm)
MIN_GAP = P.get("min_gap", 0.1)

# ── Gonflement le long des normales, col roulé ──────────────────────────────
normals = {v: v.normal.copy() for v in bm.verts}
for v in bm.verts:
    off = THICK
    if v in band_level:
        off += BAND_BULGE
        if band_kind[v] == "neck":
            roll = 1.0 if band_level[v] == 0 else 0.55
            off += COLLAR["out"] * roll
            v.co.z += COLLAR["up"] * roll
    else:
        off += POCKET["bulge"] * in_pocket(v.co)
    v.co += normals[v] * off

# Lissage : un tissu épais efface les reliefs (et les facettes de l'allègement)
inner = [v for v in bm.verts if not v.is_boundary]
for _ in range(P.get("smooth_iter", 4)):
    bmesh.ops.smooth_vert(bm, verts=inner, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
# Le lissage contracte un peu le tissu (il rentrait dans les flancs) : chaque
# point est repoussé à MIN_GAP au moins du corps
for _ in range(3):
    pushed = 0
    for v in bm.verts:
        loc, nrm, _, dist = body_bvh.find_nearest(v.co)
        if loc is None:
            continue
        side = (v.co - loc).dot(nrm)
        if side < MIN_GAP:
            v.co += nrm * (MIN_GAP - side)
            pushed += 1
    bmesh.ops.smooth_vert(bm, verts=inner, factor=0.25, use_axis_x=True, use_axis_y=True, use_axis_z=True)
for v in bm.verts:
    loc, nrm, _, _ = body_bvh.find_nearest(v.co)
    if loc is not None and (v.co - loc).dot(nrm) < MIN_GAP * 0.9:
        v.co += nrm * (MIN_GAP * 0.9 - (v.co - loc).dot(nrm))

# Bords des ouvertures lissés le long d'eux-mêmes
for _ in range(8):
    moves = {}
    for v in bm.verts:
        if not v.is_boundary:
            continue
        nb = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
        if len(nb) == 2:
            moves[v] = v.co * 0.5 + (nb[0].co + nb[1].co) * 0.25
    for v, co in moves.items():
        v.co = co

# ── Encolure nette : son bord est recalé sur un tracé lisse et symétrique ───
# (le maillage allégé a des rangs irréguliers autour du cou : sans ça, le bord
# du col est dentelé). Distance au centre du cou et hauteur selon l'angle,
# lissées en boucle puis rendues symétriques.
def smooth_neck_curve(loop, nk=72, passes=10):
    c = sum((v.co for v in loop), Vector()) / len(loop)
    samples = sorted(((math.atan2(v.co.y - c.y, v.co.x - c.x), math.hypot(v.co.x - c.x, v.co.y - c.y), v.co.z)
                      for v in loop), key=lambda x: x[0])
    def at(th):
        for k in range(len(samples)):
            a0, r0, z0 = samples[k - 1]
            a1, r1, z1 = samples[k]
            if k == 0:
                a0 -= 2 * math.pi
            if a0 <= th <= a1:
                f = (th - a0) / max(a1 - a0, 1e-6)
                return r0 + (r1 - r0) * f, z0 + (z1 - z0) * f
        a0, r0, z0 = samples[-1]
        a1, r1, z1 = samples[0]
        f = (th - a0) / max(a1 + 2 * math.pi - a0, 1e-6)
        return r0 + (r1 - r0) * f, z0 + (z1 - z0) * f
    th = [-math.pi + 2 * math.pi * k / nk for k in range(nk)]
    rad = [at(t)[0] for t in th]
    hz = [at(t)[1] for t in th]
    for _ in range(passes):
        rad = [(rad[k - 1] + 2 * rad[k] + rad[(k + 1) % nk]) / 4 for k in range(nk)]
        hz = [(hz[k - 1] + 2 * hz[k] + hz[(k + 1) % nk]) / 4 for k in range(nk)]
    for k in range(nk):
        m = (nk // 2 - k) % nk
        if k < m:
            rad[k] = rad[m] = (rad[k] + rad[m]) / 2
            hz[k] = hz[m] = (hz[k] + hz[m]) / 2
    def value(t):
        x = (t + math.pi) / (2 * math.pi) * nk
        k0 = int(math.floor(x)) % nk
        f = x - math.floor(x)
        k1 = (k0 + 1) % nk
        return rad[k0] + (rad[k1] - rad[k0]) * f, hz[k0] + (hz[k1] - hz[k0]) * f
    return c, value

for loop in boundary_loops():
    kind, _ = kind_of(loop)
    if kind != "neck":
        continue
    c, value = smooth_neck_curve(loop)
    for v in loop:
        th = math.atan2(v.co.y - c.y, v.co.x - c.x)
        r, z = value(th)
        v.co = Vector((c.x + r * math.cos(th), c.y + r * math.sin(th), z))
    # les deux rangs suivants se détendent pour ne pas faire de pli sous le bord
    ring1 = {e.other_vert(v) for v in loop for e in v.link_edges} - set(loop)
    ring2 = {e.other_vert(v) for v in ring1 for e in v.link_edges} - set(loop) - ring1
    for _ in range(8):
        bmesh.ops.smooth_vert(bm, verts=list(ring1 | ring2), factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
bm.normal_update()

for f in bm.faces:
    in_band = all(v in band_level for v in f.verts)
    # (la poche n'est qu'un relief : un contour coloré, sur un maillage
    # allégé, donnait des taches en triangles)
    f.material_index = 1 if in_band else 0
    f.smooth = True
bm.normal_update()

# Encolure (bord, dans l'ordre) : la capuche et les cordons s'y posent
neck_loop = None
for loop in boundary_loops():
    kind, _ = kind_of(loop)
    if kind == "neck":
        neck_loop = [c for v in loop for c in v.co]
ob["__neck"] = neck_loop or []

# ── Tranche aux ouvertures : le tissu rentre vers l'intérieur ───────────────
lips = 0
for loop in boundary_loops():
    n = len(loop)
    lip_mat = 0 if kind_of(loop)[0] in ("neck", "tail") else 1   # col : couleur du tissu
    inside = []
    # vers le centre de l'ouverture (pas le long des normales : sur le maillage
    # allégé elles partent dans tous les sens et la tranche faisait des zigzags)
    lc = sum((v.co for v in loop), Vector()) / n
    for v in loop:
        nv = bm.verts.new(v.co + (lc - v.co).normalized() * RIM)
        for g, w in v[dl].items():
            nv[dl][g] = w
        inside.append(nv)
    for i in range(n):
        a, b = loop[i], loop[(i + 1) % n]
        la, lb = inside[i], inside[(i + 1) % n]
        try:
            f = bm.faces.new([a, la, lb, b])
        except ValueError:
            continue
        f.material_index = lip_mat
        f.smooth = True
        lips += 1

bm.normal_update()
bm.to_mesh(me)
bm.free()
for m in list(ob.modifiers):
    ob.modifiers.remove(m)
result = {"verts": len(me.vertices), "faces": len(me.polygons), "band_verts": len(band_level), "lip_faces": lips,
          "neck_pts": len(neck_loop or []) // 3}
