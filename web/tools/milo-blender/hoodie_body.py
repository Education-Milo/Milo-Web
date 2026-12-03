"""Étape 1 du pull : le torse de Milo + ses bras jusqu'aux poignets, soudés.
Crée l'objet de travail « __hoodie_base » (poids du squelette conservés)."""
import bpy, bmesh
from mathutils import Vector

P = globals().get("PARAMS", {})
WRIST_X = P.get("wrist_x", 2.22)
rig = bpy.data.objects["rig"]
body = bpy.data.objects["Milo"]
torse = bpy.data.objects["Milo_torse"]
vl = bpy.context.view_layer
coll = bpy.data.collections.get("Assets") or bpy.context.scene.collection

for name in ("__hoodie_base", "__hoodie_arms"):
    o = bpy.data.objects.get(name)
    if o:
        me = o.data
        bpy.data.objects.remove(o)
        if me.users == 0:
            bpy.data.meshes.remove(me)

if bpy.context.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")

def copy_obj(src, name):
    o = src.copy()
    o.data = src.data.copy()
    o.name = name
    o.data.name = name
    for k in list(o.keys()):
        del o[k]
    coll.objects.link(o)
    o.hide_set(False)
    return o

base = copy_obj(torse, "__hoodie_base")
arms = copy_obj(body, "__hoodie_arms")

# Bras : sommets pondérés surtout par le haut du bras / l'avant-bras, jusqu'au poignet
ARM_GROUPS = [g.index for g in arms.vertex_groups if g.name.startswith(("DEF-upper_arm", "DEF-forearm"))]
bm = bmesh.new()
bm.from_mesh(arms.data)
dl = bm.verts.layers.deform.active
drop = []
for v in bm.verts:
    w = sum(v[dl].get(i, 0.0) for i in ARM_GROUPS) if dl else 0
    if w < 0.5 or abs(v.co.x) > WRIST_X or abs(v.co.x) < 1.0:
        drop.append(v)
bmesh.ops.delete(bm, geom=drop, context="VERTS")
bm.to_mesh(arms.data)
bm.free()

# Soudure : un seul objet, les bords communs fusionnés
for o in vl.objects:
    o.select_set(False)
base.select_set(True)
arms.select_set(True)
vl.objects.active = base
bpy.ops.object.join()
bm = bmesh.new()
bm.from_mesh(base.data)
before = len(bm.verts)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
after = len(bm.verts)
# Bas du pull : le bord du torse est irrégulier (plus bas devant) ; on le
# prolonge vers le bas jusqu'à une ligne droite aux hanches, un peu évasée
HEM_LOW = P.get("hem_low", 1.6)
FLARE = P.get("flare", 0.05)
def boundary_loops(bm):
    bnd = [e for e in bm.edges if e.is_boundary]
    seen, out = set(), []
    for e in bnd:
        if e in seen:
            continue
        stack, comp = [e], []
        while stack:
            x = stack.pop()
            if x in seen:
                continue
            seen.add(x)
            comp.append(x)
            for v in x.verts:
                for y in v.link_edges:
                    if y.is_boundary and y not in seen:
                        stack.append(y)
        out.append(comp)
    return out
loops_now = boundary_loops(bm)
def center(comp):
    pts = [v.co for x in comp for v in x.verts]
    return sum(pts, Vector()) / len(pts)
hem = [c for c in loops_now if center(c).z < 2.3 and len(c) > 20]
if hem:
    hem = hem[0]
    hem_verts = list({v for e in hem for v in e.verts})
    mid = sum((v.co for v in hem_verts), Vector()) / len(hem_verts)
    # Ovale régulier autour des hanches (un peu plus large que le bord)
    half_x = max(abs(v.co.x - mid.x) for v in hem_verts) + FLARE
    front = max(mid.y - v.co.y for v in hem_verts) + FLARE
    back = max(v.co.y - mid.y for v in hem_verts) + FLARE
    ret = bmesh.ops.extrude_edge_only(bm, edges=hem)
    new_verts = [g for g in ret["geom"] if isinstance(g, bmesh.types.BMVert)]
    import math
    for v in new_verts:
        a = math.atan2(v.co.y - mid.y, v.co.x - mid.x)
        ry = back if math.sin(a) > 0 else front
        v.co.x = mid.x + half_x * math.cos(a)
        v.co.y = mid.y + ry * math.sin(a)
        v.co.z = HEM_LOW
    # un rang intermédiaire pour que le tissu tombe en douceur
    edges_mid = [e for e in bm.edges if all(v in set(new_verts) or v in set(hem_verts) for v in e.verts)
                 and len({v in set(new_verts) for v in e.verts}) == 2]
    bmesh.ops.subdivide_edges(bm, edges=edges_mid, cuts=2, use_grid_fill=False)
bm.to_mesh(base.data)
bm.free()

# Allègement : le maillage des bras de Milo est très dense (on garde ~2 400
# sommets, symétriques ; les poids du squelette sont interpolés)
for m in list(base.modifiers):
    base.modifiers.remove(m)
TARGET = P.get("target_verts", 2400)
dec = base.modifiers.new("Allegement", "DECIMATE")
dec.decimate_type = "COLLAPSE"
dec.ratio = min(1.0, TARGET / max(len(base.data.vertices), 1))
dec.use_symmetry = True
dec.symmetry_axis = "X"
for o in vl.objects:
    o.select_set(False)
base.select_set(True)
vl.objects.active = base
bpy.ops.object.modifier_apply(modifier=dec.name)
bm = bmesh.new()
bm.from_mesh(base.data)

bnd = [e for e in bm.edges if e.is_boundary]
# Boucles de bord : regroupées
loops = []
seen = set()
for e in bnd:
    if e in seen:
        continue
    stack, comp = [e], []
    while stack:
        x = stack.pop()
        if x in seen:
            continue
        seen.add(x)
        comp.append(x)
        for v in x.verts:
            for y in v.link_edges:
                if y.is_boundary and y not in seen:
                    stack.append(y)
    pts = [v.co for x in comp for v in x.verts]
    c = sum(pts, Vector()) / len(pts)
    loops.append({"edges": len(comp), "center": [round(a, 2) for a in c],
                  "z": [round(min(p.z for p in pts), 2), round(max(p.z for p in pts), 2)]})
bm.to_mesh(base.data)
bm.free()
result = {"verts": [before, after], "faces": len(base.data.polygons), "loops": sorted(loops, key=lambda l: -l["edges"])[:12]}
