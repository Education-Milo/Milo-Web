"""Image de boutique d'une emote (danse) : Milo en entier, sans accessoire,
figé sur une image de l'animation, un peu de trois-quarts, fond transparent,
1024×1024. `props` : les objets que Milo tient dans cette emote (le cadeau
d'OpenGift…), rendus avec lui.

PARAMS = {"clip": "Hello", "frame": 40, "out": "/chemin/Hello.png", "props": []}
Caméra et lumières sont temporaires ; réglages de rendu, visibilité des
objets et action du rig sont remis comme avant."""
import bpy, math
from mathutils import Vector

P = globals().get("PARAMS", {})
CLIP, FRAME, OUT = P["clip"], P["frame"], P["out"]
YAW = math.radians(P.get("yaw", 18))
MARGIN = P.get("margin", 1.1)
BODY = ("Milo", "Milo_torse")
PROPS = tuple(P.get("props", ()))

sc = bpy.context.scene
rig = bpy.data.objects["rig"]
ad = rig.animation_data
saved = {
    "engine": sc.render.engine, "x": sc.render.resolution_x, "y": sc.render.resolution_y,
    "pct": sc.render.resolution_percentage, "transparent": sc.render.film_transparent,
    "fmt": sc.render.image_settings.file_format, "mode": sc.render.image_settings.color_mode,
    "camera": sc.camera, "frame": sc.frame_current, "action": ad.action, "slot": ad.action_slot,
    "use_nla": ad.use_nla, "view": sc.view_settings.view_transform, "look": sc.view_settings.look,
}
hidden_render = {o.name: o.hide_render for o in bpy.data.objects}
hidden_view = {n: bpy.data.objects[n].hide_get() for n in PROPS}
temp = []
try:
    act = bpy.data.actions[CLIP]
    ad.use_nla = False                      # seule l'emote compte
    ad.action = act
    ad.action_slot = act.slots[0]
    sc.frame_set(FRAME)
    for o in bpy.data.objects:
        o.hide_render = o.name not in BODY + PROPS
    for n in PROPS:
        bpy.data.objects[n].hide_set(False)
    bpy.context.view_layer.update()

    # Boîte de Milo dans cette pose
    dg = bpy.context.evaluated_depsgraph_get()
    pts = []
    for name in BODY + PROPS:
        ob = bpy.data.objects[name]
        ev = ob.evaluated_get(dg)
        me = ev.to_mesh()
        pts += [ob.matrix_world @ v.co for v in me.vertices]
        ev.to_mesh_clear()
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    center = (lo + hi) / 2
    size = max(hi.x - lo.x, hi.z - lo.z) * MARGIN

    cam_data = bpy.data.cameras.new("__shop_cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = size
    cam = bpy.data.objects.new("__shop_cam", cam_data)
    sc.collection.objects.link(cam)
    temp.append(cam)
    direction = Vector((math.sin(YAW), -math.cos(YAW), 0.12)).normalized()
    cam.location = center + direction * 30
    cam.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam

    def light(name, energy, loc, color, size_):
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = energy
        ld.color = color
        ld.size = size_
        lo_ = bpy.data.objects.new(name, ld)
        sc.collection.objects.link(lo_)
        lo_.location = center + Vector(loc)
        lo_.rotation_euler = (center - lo_.location).to_track_quat("-Z", "Y").to_euler()
        temp.append(lo_)
    light("__shop_key", 2600, (-7, -10, 8), (1.0, 0.96, 0.9), 9)
    light("__shop_fill", 900, (9, -8, 2), (0.9, 0.95, 1.0), 12)
    light("__shop_rim", 1400, (0, 10, 7), (1, 1, 1), 8)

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
    for name_, h in hidden_view.items():
        bpy.data.objects[name_].hide_set(h)
    sc.view_settings.view_transform = saved["view"]
    sc.view_settings.look = saved["look"]
    sc.render.engine = saved["engine"]
    sc.render.resolution_x, sc.render.resolution_y = saved["x"], saved["y"]
    sc.render.resolution_percentage = saved["pct"]
    sc.render.film_transparent = saved["transparent"]
    sc.render.image_settings.file_format = saved["fmt"]
    sc.render.image_settings.color_mode = saved["mode"]
    sc.camera = saved["camera"]
    ad.use_nla = saved["use_nla"]
    ad.action = saved["action"]
    if saved["action"]:
        ad.action_slot = saved["slot"]
    sc.frame_set(saved["frame"])

result = {"out": OUT}
