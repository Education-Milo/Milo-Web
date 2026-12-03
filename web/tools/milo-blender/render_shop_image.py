"""Image de boutique d'un habit de Milo : l'habit seul, porté (pose « en A »,
bras écartés et baissés), un peu de trois-quarts, fond transparent, 1024×1024.

PARAMS = {"name": "hoodie_black", "out": "/chemin/hoodie_black.png"}
Caméra et lumières sont temporaires ; les réglages de rendu, la visibilité des
objets et l'action du rig sont remis comme avant. (Ensuite : PNG → WebP dans
web/public/cosmetics/<name>.webp.)"""
import bpy, math
from mathutils import Vector

P = globals().get("PARAMS", {})
NAME = P["name"]
OUT = P["out"]
YAW = math.radians(P.get("yaw", 14))
MARGIN = P.get("margin", 1.12)

sc = bpy.context.scene
rig = bpy.data.objects["rig"]
ad = rig.animation_data
target = bpy.data.objects[NAME]
vl = bpy.context.view_layer

saved = {
    "engine": sc.render.engine, "x": sc.render.resolution_x, "y": sc.render.resolution_y,
    "pct": sc.render.resolution_percentage, "transparent": sc.render.film_transparent,
    "fmt": sc.render.image_settings.file_format, "mode": sc.render.image_settings.color_mode,
    "camera": sc.camera, "frame": sc.frame_current, "action": ad.action, "slot": ad.action_slot,
    "pose_position": rig.data.pose_position,
    "view": sc.view_settings.view_transform, "look": sc.view_settings.look,
}
hidden_render = {o.name: o.hide_render for o in bpy.data.objects}
hidden_view = target.hide_get()
temp = []
try:
    # Pose « en A » des photos produit : bras écartés et baissés (les manches
    # se voient en entier). Pose posée à la main, sans action : remise ensuite.
    rig.data.pose_position = "POSE"
    saved["use_nla"] = ad.use_nla
    ad.action = None
    ad.use_nla = False
    for pb in rig.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.rotation_euler = (0, 0, 0)
        pb.scale = (1, 1, 1)
    vl.update()
    from mathutils import Matrix
    A = math.radians(P.get("arm_down", 42))
    for side, sign in (("R", -1), ("L", 1)):
        pb = rig.pose.bones[f"hand_ik.{side}"]
        pivot = rig.pose.bones[f"DEF-upper_arm.{side}"].head.copy()
        rot = Matrix.Translation(pivot) @ Matrix.Rotation(sign * A, 4, "Y") @ Matrix.Translation(-pivot)
        pb.matrix = rot @ pb.bone.matrix_local
        vl.update()
    target.hide_set(False)
    for o in bpy.data.objects:
        o.hide_render = o is not target
    vl.update()

    # Boîte de l'habit tel qu'il est porté
    dg = bpy.context.evaluated_depsgraph_get()
    ev = target.evaluated_get(dg)
    me = ev.to_mesh()
    pts = [target.matrix_world @ v.co for v in me.vertices]
    ev.to_mesh_clear()
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    center = (lo + hi) / 2
    size = max(hi.x - lo.x, hi.z - lo.z) * MARGIN

    # Caméra orthographique, de face (Milo regarde -Y), un peu de côté et d'en haut
    cam_data = bpy.data.cameras.new("__shop_cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = size
    cam = bpy.data.objects.new("__shop_cam", cam_data)
    sc.collection.objects.link(cam)
    temp.append(cam)
    direction = Vector((math.sin(YAW), -math.cos(YAW), 0.18)).normalized()
    cam.location = center + direction * 20
    cam.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam

    # Lumières : clé chaude de face-gauche, contre-jour doux, remplissage
    def light(name, kind, energy, loc, color=(1, 1, 1), size_=4.0):
        ld = bpy.data.lights.new(name, kind)
        ld.energy = energy
        ld.color = color
        if kind == "AREA":
            ld.size = size_
        lo_ = bpy.data.objects.new(name, ld)
        sc.collection.objects.link(lo_)
        lo_.location = center + Vector(loc)
        lo_.rotation_euler = (center - lo_.location).to_track_quat("-Z", "Y").to_euler()
        temp.append(lo_)
    light("__shop_key", "AREA", 1300, (-5, -7, 6), (1.0, 0.96, 0.9), 6)
    light("__shop_fill", "AREA", 350, (6, -6, 1), (0.9, 0.95, 1.0), 8)
    light("__shop_rim", "AREA", 800, (0, 7, 5), (1, 1, 1), 5)

    # couleurs « standard » : proches de ce qu'affiche le site (sans le
    # rendu filmique de Blender, qui ternit les teintes)
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = sc.render.resolution_y = 1024
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.filepath = OUT
    bpy.ops.render.render(write_still=True)
finally:
    for o in temp:
        data = o.data
        bpy.data.objects.remove(o)
        if isinstance(data, bpy.types.Camera):
            bpy.data.cameras.remove(data)
        elif isinstance(data, bpy.types.Light):
            bpy.data.lights.remove(data)
    for name_, h in hidden_render.items():
        o = bpy.data.objects.get(name_)
        if o:
            o.hide_render = h
    target.hide_set(hidden_view)
    sc.view_settings.view_transform = saved["view"]
    sc.view_settings.look = saved["look"]
    sc.render.engine = saved["engine"]
    sc.render.resolution_x, sc.render.resolution_y = saved["x"], saved["y"]
    sc.render.resolution_percentage = saved["pct"]
    sc.render.film_transparent = saved["transparent"]
    sc.render.image_settings.file_format = saved["fmt"]
    sc.render.image_settings.color_mode = saved["mode"]
    sc.camera = saved["camera"]
    for pb in rig.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.rotation_euler = (0, 0, 0)
        pb.scale = (1, 1, 1)
    ad.use_nla = saved.get("use_nla", True)
    ad.action = saved["action"]
    if saved["action"]:
        ad.action_slot = saved["slot"]
    rig.data.pose_position = saved["pose_position"]
    sc.frame_set(saved["frame"])

result = {"out": OUT}
