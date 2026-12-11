"""Costume cadeau de Milo (`gift_box`) : tout son corps est un gros paquet
cadeau. Une boîte aux coins arrondis, en papier vert, ceinte d'un ruban rouge
en croix (une bande verticale qui fait le tour par le dessus et le dessous,
une bande horizontale à mi-hauteur) ; la tête dépasse en haut, les bras sur
les côtés, les pieds en bas (cf. l'image de référence : renard dans un cadeau).

La boîte est fermée : ce qui dépasse (tête, bras, pattes, queue) la traverse,
le reste du corps est caché dedans. Pas de trou à découper, et rien à masquer
côté site : le cou reste visible entre la boîte et le menton.

Elle suit le buste, pas les bras ni les jambes, et d'un bloc : tous ses
sommets ont les mêmes poids (milieu et haut de la colonne). Elle se penche et
tourne avec Milo sans jamais se tordre, comme un vrai carton.

Sur le site, le cadeau ferme l'emplacement « Cravates & nœuds »
(cf. COSTUME_BLOCKED_SLOTS, features/cosmetics/utils/outfitRules.ts).

Relancer le script remplace le costume. À lancer dans Blender, MiloV15.blend
ouvert. Repère du rig : Milo regarde -Y, sa gauche est +X, Z en haut."""
import bpy, bmesh, math
from mathutils import Vector

P = globals().get("PARAMS", {})
NAME = P.get("name", "gift_box")
GREEN = P.get("green", "#224D3A")         # papier (couleurs de l'image de référence)
RED = P.get("red", "#A11C14")             # ruban
# boîte (repère de repos) : du dessous du menton jusqu'au-dessus des genoux,
# juste un peu plus large que le ventre. Les bras pendent dehors, le long des
# côtés : plus large, la boîte les avalait et Milo paraissait figé (ses
# attentes bougent surtout les bras)
X = P.get("x", 1.12)                       # demi-largeur
Y = P.get("y", (-1.5, 0.95))               # devant, dos
Z = P.get("z", (0.95, 4.02))               # dessous, dessus
ROUND = P.get("round", 0.15)               # rayon des coins
RIBBON = P.get("ribbon", {"half": 0.18, "thick": 0.03, "z": None})    # z : mi-hauteur par défaut
# mêmes poids partout : la boîte suit le buste d'un bloc, sans se tordre
BONES = P.get("bones", {"DEF-spine.001": 0.35, "DEF-spine.002": 0.4, "DEF-spine.003": 0.25})


def srgb(hex_):
    def lin(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(lin(int(hex_[i:i + 2], 16)) for i in (1, 3, 5))


def material(name, hex_, rough, sheen=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        if n.type not in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL"):
            nt.nodes.remove(n)
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    col = srgb(hex_)
    b.inputs["Base Color"].default_value = (*col, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = 0.0
    b.inputs["Sheen Weight"].default_value = sheen
    m.diffuse_color = (*col, 1)
    m.use_backface_culling = True
    return m


center = Vector((0.0, (Y[0] + Y[1]) / 2, (Z[0] + Z[1]) / 2))
half = Vector((X, (Y[1] - Y[0]) / 2, (Z[1] - Z[0]) / 2))
band_z = (RIBBON["z"] if RIBBON["z"] is not None else center.z) - center.z
bw = RIBBON["half"]


def axis(h, cuts, n):
    """Coordonnées d'un axe du cube de base : régulières au milieu, serrées
    dans l'arrondi, et passant exactement par les bords du ruban"""
    inner = h - ROUND
    pts = {round(-inner + 2 * inner * i / n, 5) for i in range(n + 1)}
    for t in (0.2, 0.42, 0.62, 0.8, 0.93, 1.0):
        pts.add(round(inner + ROUND * math.sin(t * math.pi / 2), 5))
        pts.add(round(-inner - ROUND * math.sin(t * math.pi / 2), 5))
    for c in cuts:
        pts.add(round(c, 5))
    return sorted(pts)


xs = axis(half.x, (-bw, bw), 14)
ys = axis(half.y, (), 14)
zs = axis(half.z, (band_z - bw, band_z + bw), 20)
AX = (xs, ys, zs)


def rounded(p):
    """Point du cube de base → point de la boîte arrondie, et sa normale"""
    inner = half - Vector((ROUND,) * 3)
    q = Vector((max(-inner[i], min(inner[i], p[i])) for i in range(3)))
    d = p - q
    n = d.normalized() if d.length > 1e-9 else Vector((0, 0, 1))
    return q + n * ROUND, n


def in_ribbon(c):
    return abs(c.x) < bw or abs(c.z - band_z) < bw


bm = bmesh.new()
box_v, rib_v, seat_v = {}, {}, {}


def lattice(key):
    return Vector((AX[0][key[0]], AX[1][key[1]], AX[2][key[2]]))


def vert(store, key, offset):
    if key not in store:
        pos, n = rounded(lattice(key))
        store[key] = bm.verts.new(center + pos + n * offset)
    return store[key]


# les faces du cube de base, grille par grille
quads = []
for a in range(3):
    b, c = (a + 1) % 3, (a + 2) % 3
    for end in (0, len(AX[a]) - 1):
        for i in range(len(AX[b]) - 1):
            for j in range(len(AX[c]) - 1):
                keys = []
                for di, dj in ((0, 0), (1, 0), (1, 1), (0, 1)):
                    k = [0, 0, 0]
                    k[a], k[b], k[c] = end, i + di, j + dj
                    keys.append(tuple(k))
                quads.append(keys)

ribbon_quads = []
for keys in quads:
    f = bm.faces.new([vert(box_v, k, 0.0) for k in keys])
    f.smooth = True
    f.material_index = 0
    mid = sum((lattice(k) for k in keys), Vector()) / 4
    if in_ribbon(mid):
        ribbon_quads.append(keys)

# le ruban : une peau posée un peu au-dessus du papier, et ses tranches
edge_count = {}
for keys in ribbon_quads:
    f = bm.faces.new([vert(rib_v, k, RIBBON["thick"]) for k in keys])
    f.smooth = True
    f.material_index = 1
    for i in range(4):
        e = (keys[i], keys[(i + 1) % 4])
        edge_count[frozenset(e)] = edge_count.get(frozenset(e), []) + [e]
for edges in edge_count.values():
    if len(edges) != 1:
        continue
    k0, k1 = edges[0]
    f = bm.faces.new([vert(rib_v, k1, RIBBON["thick"]), vert(rib_v, k0, RIBBON["thick"]),
                      vert(seat_v, k0, -0.006), vert(seat_v, k1, -0.006)])
    f.smooth = False
    f.material_index = 1

bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
bm.normal_update()

# --- poids : les mêmes pour tous les sommets (boîte rigide)
total = sum(BONES.values())
weights = [{k: val / total for k, val in BONES.items()} for _ in bm.verts]

old = bpy.data.objects.get(NAME)
if old:
    om = old.data
    bpy.data.objects.remove(old)
    if om.users == 0:
        bpy.data.meshes.remove(om)
mesh = bpy.data.meshes.new(NAME)
bm.to_mesh(mesh)
bm.free()
mesh.materials.append(material("Cadeau_Papier", GREEN, 0.55))
mesh.materials.append(material("Cadeau_Ruban", RED, 0.32, sheen=0.3))
obj = bpy.data.objects.new(NAME, mesh)
(bpy.data.collections.get("Assets") or bpy.context.scene.collection).objects.link(obj)
rig = bpy.data.objects["rig"]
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
result = {"object": obj.name, "verts": len(mesh.vertices), "faces": len(mesh.polygons),
          "groups": sorted(groups), "size": [round(2 * half.x, 2), round(2 * half.y, 2), round(2 * half.z, 2)]}
