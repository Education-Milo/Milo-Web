"""Étape 3 du pull : capuche, cordons, logo, matériaux, objet final « hoodie_orange ».
Travaille sur « __hoodie_base » (hoodie_body.py puis hoodie_shell.py), pose de repos.
Repère du rig : Milo regarde -Y, sa gauche est +X, Z en haut."""
import bpy, bmesh, math
from mathutils import Vector, Matrix, kdtree
from mathutils.bvhtree import BVHTree

P = globals().get("PARAMS", {})
# Variantes : nom de l'objet (= mesh_name de la boutique) et couleurs
VARIANTS = {
    "hoodie_orange": {"mat": "Hoodie_Orange", "body": "#A8360A", "trim": "#7A2507", "cord": "#F4E9D8"},
    "hoodie_black": {"mat": "Hoodie_Noir", "body": "#1C1C21", "trim": "#0E0E11", "cord": "#F4E9D8"},
    "hoodie_yellow": {"mat": "Hoodie_Jaune", "body": "#F2AE12", "trim": "#C98A00", "cord": "#FFF8EC"},
}
NAME = P.get("name", "hoodie_orange")
VARIANT = VARIANTS[NAME]
LOGO_PATH = "/home/luca-giglio/Bureau/Milo 3D/Model 3D Milo/textures/hoodie_logo.png"
LOGO = P.get("logo", {"x": 0.62, "z": 3.52, "width": 0.68})   # poitrine gauche de Milo
UP = Vector((0, 0, 1))

rig = bpy.data.objects["rig"]
base = bpy.data.objects["__hoodie_base"]
vl = bpy.context.view_layer

def srgb(hex_):
    def lin(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(lin(int(hex_[i:i + 2], 16)) for i in (1, 3, 5))

# ── Matériaux ────────────────────────────────────────────────────────────────
def fabric(name, hex_, rough, sheen=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    col = srgb(hex_)
    b.inputs["Base Color"].default_value = (*col, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Specular IOR Level"].default_value = 0.25
    b.inputs["Sheen Weight"].default_value = sheen
    b.inputs["Sheen Roughness"].default_value = 0.6
    b.inputs["Sheen Tint"].default_value = (*col, 1)
    m.diffuse_color = (*col, 1)
    m.use_backface_culling = False     # une seule couche de tissu : visible des deux côtés
    return m

# (le pull orange garde ses noms de matériaux d'origine)
mat_orange = fabric(VARIANT["mat"], VARIANT["body"], 0.9, 0.06)
mat_bord = fabric("Hoodie_Bord" if NAME == "hoodie_orange" else VARIANT["mat"] + "_Bord", VARIANT["trim"], 0.93, 0.04)
mat_cord = fabric("Hoodie_Cordon" if NAME == "hoodie_orange" else VARIANT["mat"] + "_Cordon", VARIANT["cord"], 0.75)

mat_logo = bpy.data.materials.get("Hoodie_Logo") or bpy.data.materials.new("Hoodie_Logo")
mat_logo.use_nodes = True
nt = mat_logo.node_tree
for n in list(nt.nodes):
    if n.type not in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL"):
        nt.nodes.remove(n)
bsdf = nt.nodes.get("Principled BSDF")
img = bpy.data.images.get("hoodie_logo")
if img is None:
    img = bpy.data.images.load(LOGO_PATH)
    img.name = "hoodie_logo"
else:
    img.filepath = LOGO_PATH
    img.reload()
img.pack()
tex = nt.nodes.new("ShaderNodeTexImage")
tex.image = img
tex.extension = "EXTEND"          # au-delà de l'image : son bord, transparent
tex.location = (-500, 200)
rnd = nt.nodes.new("ShaderNodeMath")
rnd.operation = "ROUND"           # découpe nette (alphaMode MASK dans le glTF)
rnd.location = (-250, 0)
nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
nt.links.new(tex.outputs["Alpha"], rnd.inputs[0])
nt.links.new(rnd.outputs[0], bsdf.inputs["Alpha"])
bsdf.inputs["Roughness"].default_value = 0.55
mat_logo.diffuse_color = (1, 0.9, 0.8, 1)
mat_logo.use_backface_culling = True

me = base.data
# (vider les emplacements de matériaux remet toutes les faces sur le premier :
# on garde la répartition tissu / bords côtelés faite par hoodie_shell.py)
face_mats = [p.material_index for p in me.polygons]
me.materials.clear()
for m in (mat_orange, mat_bord, mat_cord, mat_logo):
    me.materials.append(m)
me.polygons.foreach_set("material_index", [min(i, 1) for i in face_mats])
MAT_ORANGE, MAT_BORD, MAT_CORD, MAT_LOGO = 0, 1, 2, 3

# ── Données du pull (surface, poids) ────────────────────────────────────────
bm = bmesh.new()
bm.from_mesh(me)
bm.normal_update()
bm.verts.ensure_lookup_table()
dl = bm.verts.layers.deform.verify()
uv = bm.loops.layers.uv.verify()
shell_verts = list(bm.verts)
shell_faces = list(bm.faces)
kd = kdtree.KDTree(len(shell_verts))
for v in shell_verts:
    kd.insert(v.co, v.index)
kd.balance()
bvh = BVHTree.FromBMesh(bm)

def outer_hit(target, out_dir):
    """Point de la face EXTÉRIEURE du pull vers `target`, vu depuis `out_dir`
    (le pull a deux faces à cause de l'épaisseur : le plus proche peut être
    l'intérieure, un rayon venu du dehors touche d'abord l'extérieure)"""
    out_dir = out_dir.normalized()
    loc, nrm, _, _ = bvh.ray_cast(target + out_dir * 3.0, -out_dir)
    if loc is None:
        loc, nrm, _, _ = bvh.find_nearest(target)
    if nrm.dot(out_dir) < 0:
        nrm = -nrm
    return loc, nrm

def copy_weights(v_new, co):
    _, idx, _ = kd.find(co)
    src = shell_verts[idx][dl]
    for g, w in src.items():
        v_new[dl][g] = w

def add_face(verts, mat):
    try:
        f = bm.faces.new(verts)
    except ValueError:
        return None
    f.material_index = mat
    f.smooth = True
    return f

def tube(path, radius, mat, sides=8, cap=True, closed=False, frames=None, weight_at=None):
    """Tube le long de `path` (rayon fixe ou fonction de l'indice). `weight_at` :
    un seul point dont il prend les poids (il bouge d'un bloc, sans se tordre)"""
    loops = []
    n = len(path)
    for i, p in enumerate(path):
        if frames:
            n1, n2 = frames[i]
        else:
            if closed:
                t = (path[(i + 1) % n] - path[i - 1]).normalized()
            else:
                t = (path[min(i + 1, n - 1)] - path[max(i - 1, 0)]).normalized()
            n1 = t.cross(Vector((1, 0, 0)))
            if n1.length < 1e-3:
                n1 = t.cross(Vector((0, 1, 0)))
            n1.normalize()
            n2 = t.cross(n1)
        r = radius(i) if callable(radius) else radius
        loop = []
        for j in range(sides):
            a = 2 * math.pi * j / sides
            v = bm.verts.new(p + n1 * (math.cos(a) * r) + n2 * (math.sin(a) * r))
            copy_weights(v, weight_at if weight_at is not None else p)
            loop.append(v)
        loops.append(loop)
    segs = n if closed else n - 1
    for i in range(segs):
        a, b = loops[i], loops[(i + 1) % n]
        for j in range(sides):
            add_face([a[j], a[(j + 1) % sides], b[(j + 1) % sides], b[j]], mat)
    if cap and not closed:
        add_face(list(reversed(loops[0])), mat)
        add_face(loops[-1], mat)

# ── Encolure : un tracé régulier et symétrique ──────────────────────────────
# Le bord du col du pull (maillage allégé) est irrégulier : on le décrit par sa
# distance au centre du cou et sa hauteur selon l'angle, lissées et rendues
# symétriques. Le col et la capuche s'appuient sur ce tracé, pas sur le bord.
neck = [Vector(base["__neck"][i:i + 3]) for i in range(0, len(base["__neck"]), 3)]
nc = sum(neck, Vector()) / len(neck)
NK = 72
samples = sorted(
    ((math.atan2(p.y - nc.y, p.x - nc.x), math.hypot(p.x - nc.x, p.y - nc.y), p.z) for p in neck),
    key=lambda x: x[0],
)
def at_angle(th):
    """Rayon et hauteur du bord du col à l'angle th (interpolés, en boucle)"""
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
thetas = [-math.pi + 2 * math.pi * k / NK for k in range(NK)]
rad = [at_angle(t)[0] for t in thetas]
hz = [at_angle(t)[1] for t in thetas]
for _ in range(P.get("neck_smooth", 10)):      # lissage circulaire [1 2 1]
    rad = [(rad[k - 1] + 2 * rad[k] + rad[(k + 1) % NK]) / 4 for k in range(NK)]
    hz = [(hz[k - 1] + 2 * hz[k] + hz[(k + 1) % NK]) / 4 for k in range(NK)]
for k in range(NK):                             # symétrie gauche/droite
    m = (NK // 2 - k) % NK
    if k < m:
        rad[k] = rad[m] = (rad[k] + rad[m]) / 2
        hz[k] = hz[m] = (hz[k] + hz[m]) / 2
curve = [Vector((nc.x + rad[k] * math.cos(thetas[k]), nc.y + rad[k] * math.sin(thetas[k]), hz[k])) for k in range(NK)]
def back_amount(th):
    """1 à la nuque (dans le dos, +Y), 0 devant"""
    return ((1 + math.sin(th)) / 2) ** 2

# ── Col en bourrelet tout autour du cou : désactivé (il faisait un anneau
# avec la capuche). L'encolure est nette d'elle-même (hoodie_shell.py).
if P.get("collar_ring", False):
    R_FRONT, R_BACK = P.get("collar_front", 0.075), P.get("collar_back", 0.15)
    col_path, col_frames, col_r = [], [], []
    for k in range(NK):
        th = thetas[k]
        r = R_FRONT + (R_BACK - R_FRONT) * back_amount(th)
        radial = Vector((math.cos(th), math.sin(th), 0))
        col_path.append(curve[k] + radial * (0.25 * r) + UP * (0.3 * r))
        col_r.append(r)
    for k in range(NK):
        t = (col_path[(k + 1) % NK] - col_path[k - 1]).normalized()
        radial = Vector((math.cos(thetas[k]), math.sin(thetas[k]), 0))
        n1 = (radial - t * radial.dot(t)).normalized()
        n2 = t.cross(n1)
        if n2.z < 0:
            n2 = -n2
        col_frames.append((n1, n2))
    tube(col_path, lambda i: col_r[i], MAT_ORANGE, sides=12, closed=True, frames=col_frames)

# ── Capuche baissée : attachée à l'encolure, dans le dos ────────────────────
# Une poche en écusson arrondi : son bord du haut EST l'encolure du dos (le
# tissu y est replié, en arrondi), ses côtés se resserrent, son bas est un arc
# de cercle. Son épaisseur s'amincit vers tous les bords (pas de coin qui
# dépasse) ; le repli du haut ne fait que la largeur de la capuche.
back_k = sorted([k for k in range(NK) if curve[k].y > nc.y], key=lambda k: curve[k].x)
back_pts = [curve[k] for k in back_k]
NECK_HALF = max(abs(p.x - nc.x) for p in back_pts)
W0 = NECK_HALF * P.get("hood_width", 0.9)    # demi-largeur en haut
H = P.get("hood_len", 1.2)                   # hauteur au milieu
PUFF = P.get("hood_puff", 0.16)              # volume de la poche
FOLD = P.get("hood_fold", 0.11)              # épaisseur du repli du haut
CLEAR, EDGE = 0.03, 0.022
NS, NT = 26, 14

def back_point(x):
    """Point du tracé de l'encolure dans le dos, à l'abscisse x"""
    pts = back_pts
    if x <= pts[0].x:
        return pts[0].copy()
    for a, b in zip(pts, pts[1:]):
        if a.x <= x <= b.x:
            return a.lerp(b, (x - a.x) / max(b.x - a.x, 1e-6))
    return pts[-1].copy()

BACK = Vector((0, 1, 0.12))                  # le dos, vu de derrière
grid_p, grid_n = [], []
for i in range(NS):
    s = -1 + 2 * i / (NS - 1)
    length = H * (1.0 - 0.72 * s * s) ** 0.5   # bas en arc (plus court sur les côtés)
    edge = back_point(nc.x + s * W0)            # le haut : sur l'encolure
    col_p, col_n = [], []
    for r in range(NT + 1):
        t = r / NT
        if r == 0:
            loc = edge
            _, nrm, _, _ = bvh.find_nearest(edge - UP * 0.08)
            radial = Vector((edge.x - nc.x, edge.y - nc.y, 0)).normalized()
            if nrm.dot(radial) < 0:
                nrm = -nrm
        else:
            x = nc.x + s * W0 * (1.0 - 0.3 * t ** 1.5)  # côtés qui se resserrent
            z = edge.z - length * t
            loc, nrm = outer_hit(Vector((x, nc.y + 0.5, z)), BACK)
        col_p.append(loc.copy())
        col_n.append(nrm.copy())
    grid_p.append(col_p)
    grid_n.append(col_n)
for _ in range(6):                              # lissage de la grille
    new_p = [[p.copy() for p in col] for col in grid_p]
    new_n = [[n.copy() for n in col] for col in grid_n]
    for i in range(1, NS - 1):
        for r in range(1, NT):
            nb = [grid_p[i - 1][r], grid_p[i + 1][r], grid_p[i][r - 1], grid_p[i][r + 1]]
            new_p[i][r] = grid_p[i][r] * 0.4 + sum(nb, Vector()) * 0.15
            nn = [grid_n[i - 1][r], grid_n[i + 1][r], grid_n[i][r - 1], grid_n[i][r + 1]]
            new_n[i][r] = (grid_n[i][r] + sum(nn, Vector()) * 0.25).normalized()
    grid_p, grid_n = new_p, new_n
for i in range(NS // 2):                        # symétrie gauche/droite
    j = NS - 1 - i
    for r in range(NT + 1):
        a, b = grid_p[i][r], grid_p[j][r]
        dx = (abs(a.x - nc.x) + abs(b.x - nc.x)) / 2
        y, z = (a.y + b.y) / 2, (a.z + b.z) / 2
        grid_p[i][r] = Vector((nc.x - dx, y, z))
        grid_p[j][r] = Vector((nc.x + dx, y, z))
        na, nb2 = grid_n[i][r], grid_n[j][r]
        nx = (abs(na.x) + abs(nb2.x)) / 2
        ny, nz = (na.y + nb2.y) / 2, (na.z + nb2.z) / 2
        grid_n[i][r] = Vector((-nx, ny, nz)).normalized()
        grid_n[j][r] = Vector((nx, ny, nz)).normalized()

def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)

outer, inner, thick = [], [], []
for i in range(NS):
    s = -1 + 2 * i / (NS - 1)
    # épaisseur qui monte doucement depuis les coins (sur ~45 % de la largeur) :
    # pas de marche là où la capuche rejoint l'encolure
    across = smoothstep(0.0, 0.45, 1.0 - abs(s))
    o_col, i_col, th_col = [], [], []
    for r in range(NT + 1):
        t = r / NT
        p, n = grid_p[i][r], grid_n[i][r]
        lift = CLEAR                              # jamais dans le pull
        hit = bvh.find_nearest(p + n * CLEAR)
        if hit[0] is not None:
            gap = (p + n * CLEAR - hit[0]).dot(hit[1])
            if gap < CLEAR * 0.8:
                lift += CLEAR * 0.8 - gap
        # repli épais en haut, poche bombée au milieu, fine en bas et sur les côtés
        fold = FOLD * (1.0 - smoothstep(0.0, 0.32, t))
        pouch = PUFF * math.sin(math.pi * t) ** 0.6 * (1.0 - 0.25 * t)
        th = EDGE + across * max(fold, pouch)
        pi = p + n * lift
        po = pi + n * th
        vi, vo = bm.verts.new(pi), bm.verts.new(po)
        copy_weights(vi, p)
        copy_weights(vo, p)
        i_col.append(vi)
        o_col.append(vo)
        th_col.append(th)
    outer.append(o_col)
    inner.append(i_col)
    thick.append(th_col)
for i in range(NS - 1):
    for r in range(NT):
        seam = i == (NS - 1) // 2 and 1 < r < NT - 1 and P.get("hood_seam", False)
        add_face([outer[i][r], outer[i + 1][r], outer[i + 1][r + 1], outer[i][r + 1]], MAT_BORD if seam else MAT_ORANGE)
        add_face([inner[i][r + 1], inner[i + 1][r + 1], inner[i + 1][r], inner[i][r]], MAT_ORANGE)
# Haut : le tissu replié, en arrondi (de la face extérieure à l'intérieure,
# par-dessus l'encolure)
ARC = 5
arcs = []
for i in range(NS):
    a, b = inner[i][0].co, outer[i][0].co
    n = (b - a)
    rho = n.length / 2
    n = n.normalized() if rho > 1e-6 else grid_n[i][0]
    up = (grid_p[i][0] - grid_p[i][1])
    up = (up - n * up.dot(n)).normalized()
    c = (a + b) / 2
    col = [outer[i][0]]
    for k in range(1, ARC):
        phi = math.pi * k / ARC
        v = bm.verts.new(c + n * (rho * math.cos(phi)) + up * (rho * math.sin(phi) * 1.15))
        copy_weights(v, grid_p[i][0])
        col.append(v)
    col.append(inner[i][0])
    arcs.append(col)
for i in range(NS - 1):
    for k in range(ARC):
        add_face([arcs[i][k + 1], arcs[i + 1][k + 1], arcs[i + 1][k], arcs[i][k]], MAT_ORANGE)
# Bas et côtés : bords fins
for i in range(NS - 1):
    add_face([outer[i + 1][NT], outer[i][NT], inner[i][NT], inner[i + 1][NT]], MAT_ORANGE)
for r in range(NT):
    add_face([outer[0][r + 1], outer[0][r], inner[0][r], inner[0][r + 1]], MAT_ORANGE)
    add_face([outer[NS - 1][r], outer[NS - 1][r + 1], inner[NS - 1][r + 1], inner[NS - 1][r]], MAT_ORANGE)

# ── Cordons : ils sortent de deux œillets, sous l'encolure ──────────────────
front_k = [k for k in range(NK) if curve[k].y < nc.y]
for side in (-1, 1):
    k0 = min(front_k, key=lambda k: abs(curve[k].x - (nc.x + side * 0.26)))
    edge = curve[k0]
    hole, hole_n = outer_hit(edge - UP * 0.16, Vector((0, -1, 0.15)))
    # œillet : un petit anneau posé à plat sur le tissu
    tan = hole_n.cross(UP).normalized()
    bit = hole_n.cross(tan).normalized()
    ring_path, R_EYE = [], 0.045
    for j in range(12):
        a = 2 * math.pi * j / 12
        ring_path.append(hole + hole_n * 0.012 + tan * (R_EYE * math.cos(a)) + bit * (R_EYE * math.sin(a)))
    tube(ring_path, 0.014, MAT_CORD, sides=6, closed=True, weight_at=hole)
    # le cordon part de l'œillet (son bout y est caché) et descend
    path = [hole + hole_n * 0.035]
    N = 8
    for i in range(1, N):
        t = i / (N - 1)
        q = hole + Vector((side * 0.04 * t, 0, -0.5 * t))
        loc, nrm = outer_hit(q, Vector((0, -1, 0)))
        path.append(loc + nrm * (0.05 + 0.02 * t))
    tube(path, 0.03, MAT_CORD, weight_at=hole)
    end, prev = path[-1], path[-2]                # embout au bout du cordon
    dirv = (end - prev).normalized()
    tube([end - dirv * 0.02, end + dirv * 0.1], 0.04, MAT_CORD, weight_at=hole)

# ── Logo sur la poitrine (côté gauche de Milo) ──────────────────────────────
origin = Vector((LOGO["x"], -6.0, LOGO["z"]))
hit_loc, hit_nrm, _, _ = bvh.ray_cast(origin, Vector((0, 1, 0)))
W = LOGO["width"]
H = W * 320 / 640
right = UP.cross(hit_nrm).normalized()            # vers la gauche de Milo (+X), vu de face
up = hit_nrm.cross(right).normalized()
# Écusson : une petite grille plaquée sur la poitrine, chaque point projeté sur
# le pull puis décollé de 1 cm, coordonnées de texture = position dans la grille
NX, NY = 16, 9
grid = []
for j in range(NY + 1):
    row = []
    for i in range(NX + 1):
        u, v_ = i / NX, j / NY
        p = hit_loc + right * ((u - 0.5) * W) + up * ((v_ - 0.5) * H)
        h = bvh.ray_cast(p + hit_nrm * 0.4, -hit_nrm)
        if h[0] is None:
            h = bvh.find_nearest(p)
        loc, nrm = h[0], h[1]
        vert = bm.verts.new(loc + nrm * 0.012)
        copy_weights(vert, loc)
        row.append((vert, (u, v_)))
    grid.append(row)
decal_faces = []
for j in range(NY):
    for i in range(NX):
        quad = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]]
        f = add_face([q[0] for q in quad], MAT_LOGO)
        if f:
            if f.normal.dot(hit_nrm) < 0:
                f.normal_flip()
            for loop in f.loops:
                loop[uv].uv = next(q[1] for q in quad if q[0] is loop.vert)
            decal_faces.append(f)

bm.to_mesh(me)
bm.free()
del base["__neck"]

# ── Objet final ─────────────────────────────────────────────────────────────
old = bpy.data.objects.get(NAME)
if old and old is not base:
    om = old.data
    bpy.data.objects.remove(old)
    if om.users == 0:
        bpy.data.meshes.remove(om)
base.name = NAME
me.name = NAME
base["cache_torse"] = True
base.parent = rig
base.parent_type = "OBJECT"
arm = base.modifiers.new("Armature", "ARMATURE")
arm.object = rig
result = {"verts": len(me.vertices), "faces": len(me.polygons), "logo_faces": len(decal_faces),
          "logo_at": [round(c, 2) for c in hit_loc], "neck_pts": len(neck)}
