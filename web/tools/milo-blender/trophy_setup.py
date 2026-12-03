"""Trophée du 1er du classement : un os « trophee_racine » (enfant de root, ne
déforme rien) et le maillage « trophee » accroché à cet os, comme les accessoires.
Relançable : remplace ce qui existe déjà."""
import bpy, bmesh, math
from mathutils import Matrix, Vector

rig = bpy.data.objects["rig"]
BONE = "trophee_racine"
OBJ = "trophee"
vl = bpy.context.view_layer

prev_mode = bpy.context.mode
prev_active = vl.objects.active
if bpy.context.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")

# ── Os ───────────────────────────────────────────────────────────────────────
vl.objects.active = rig
rig.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
eb = rig.data.edit_bones
if BONE in eb:
    eb.remove(eb[BONE])
b = eb.new(BONE)
b.head = (0, 0, 0)
b.tail = (0, 0, 0.5)
b.roll = 0
b.parent = eb["root"]
b.use_connect = False
b.use_deform = False
bpy.ops.object.mode_set(mode="POSE")
pb = rig.pose.bones[BONE]
pb.rotation_mode = "QUATERNION"
# Visible dans la même collection d'os que root, pour qu'on puisse le sélectionner
for coll in rig.data.bones["root"].collections:
    coll.assign(rig.data.bones[BONE])
bpy.ops.object.mode_set(mode="OBJECT")

# ── Maillage ─────────────────────────────────────────────────────────────────
old = bpy.data.objects.get(OBJ)
if old:
    me_old = old.data
    bpy.data.objects.remove(old)
    if me_old.users == 0:
        bpy.data.meshes.remove(me_old)

def material(name, color, metallic, roughness, emission=None, strength=0.0):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1)
        bsdf.inputs["Emission Strength"].default_value = strength
    mat.diffuse_color = (*color, 1)
    return mat

# Or chaud (la scène du podium n'a pas d'environnement : un or trop métallique
# y paraîtrait sombre, d'où un peu d'émission)
gold = material("Trophee_Or", (1.0, 0.62, 0.08), 0.45, 0.28, (1.0, 0.55, 0.05), 0.12)
base_mat = material("Trophee_Socle", (0.16, 0.08, 0.04), 0.0, 0.55)

bm = bmesh.new()
# Profil (rayon, hauteur) tourné autour de Z : socle, pied, coupe (avec son intérieur)
profile = [
    (0.0, 0.0), (0.6, 0.0), (0.6, 0.14), (0.54, 0.18), (0.5, 0.34), (0.38, 0.38),
    (0.16, 0.44), (0.11, 0.6), (0.11, 0.8), (0.18, 0.88), (0.32, 0.95), (0.5, 1.1),
    (0.6, 1.35), (0.64, 1.62), (0.68, 1.84), (0.63, 1.87), (0.56, 1.68), (0.47, 1.44),
    (0.0, 1.38),
]
SEG = 28
rings = []
for i in range(SEG):
    a = 2 * math.pi * i / SEG
    ring = []
    for r, z in profile:
        ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
    rings.append(ring)
for i in range(SEG):
    r0, r1 = rings[i], rings[(i + 1) % SEG]
    for k in range(len(profile) - 1):
        verts = [r0[k], r1[k], r1[k + 1], r0[k + 1]]
        if len({v.co.to_tuple(5) for v in verts}) < 3:
            continue
        try:
            f = bm.faces.new(verts)
        except ValueError:
            continue
        f.material_index = 1 if profile[k + 1][1] <= 0.38 else 0
        f.smooth = True

# Anses : deux arcs de tore, de chaque côté de la coupe
def handle(side):
    cx, cz, R, rr = 0.7 * side, 1.45, 0.26, 0.065
    MAJ, MIN = 14, 8
    loops = []
    for i in range(MAJ + 1):
        t = math.radians(-110 + 220 * i / MAJ)
        c = Vector((cx + side * R * math.cos(t), 0, cz + R * math.sin(t)))
        radial = Vector((side * math.cos(t), 0, math.sin(t)))
        loop = []
        for j in range(MIN):
            s = 2 * math.pi * j / MIN
            p = c + radial * (rr * math.cos(s)) + Vector((0, 1, 0)) * (rr * math.sin(s))
            loop.append(bm.verts.new(p))
        loops.append(loop)
    for i in range(MAJ):
        for j in range(MIN):
            f = bm.faces.new([loops[i][j], loops[i][(j + 1) % MIN], loops[i + 1][(j + 1) % MIN], loops[i + 1][j]])
            f.smooth = True
handle(1)
handle(-1)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
me = bpy.data.meshes.new(OBJ)
bm.to_mesh(me)
bm.free()
me.materials.append(gold)
me.materials.append(base_mat)

ob = bpy.data.objects.new(OBJ, me)
assets = bpy.data.collections.get("Assets") or bpy.context.scene.collection
assets.objects.link(ob)

# Accroché à l'os, base du trophée sur la tête de l'os (pose de repos)
prev_pos = rig.data.pose_position
rig.data.pose_position = "REST"
vl.update()
ob.parent = rig
ob.parent_type = "BONE"
ob.parent_bone = BONE
vl.update()
ob.matrix_world = Matrix.Identity(4)
rig.data.pose_position = prev_pos
vl.update()
# Masqué dans la vue comme les autres accessoires (le site l'affiche lui-même)
ob.hide_set(True)

vl.objects.active = prev_active
result = {"bone": BONE in rig.data.bones, "obj": ob.name, "verts": len(me.vertices), "faces": len(me.polygons), "parent": (ob.parent.name, ob.parent_bone)}
