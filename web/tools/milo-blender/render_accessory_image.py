"""Image de boutique d'un accessoire de Milo (chapeau, barbe, bois…) : l'objet
seul, dans sa forme au repos, un peu de trois-quarts, fond transparent,
1024×1024 (même éclairage que les images des habits, cf. render_shop_image.py).

PARAMS = {"name": "santa_hat", "out": "/chemin/santa_hat.png",
          "yaw": 15, "pitch": 15, "margin": 1.1}
Caméra et lumières sont temporaires ; réglages de rendu, visibilité des
objets et pose du rig sont remis comme avant. (Ensuite : PNG → WebP dans
web/public/cosmetics/<name>.webp.)"""
import bpy, math
from mathutils import Vector

P = globals().get("PARAMS", {})
NAME = P["name"]
OUT = P["out"]
YAW = math.radians(P.get("yaw", 15))
PITCH = P.get("pitch", 15)
MARGIN = P.get("margin", 1.1)

sc = bpy.context.scene
rig = bpy.data.objects["rig"]
target = bpy.data.objects[NAME]
vl = bpy.context.view_layer

saved = {
    "engine": sc.render.engine, "x": sc.render.resolution_x, "y": sc.render.resolution_y,
    "pct": sc.render.resolution_percentage, "transparent": sc.render.film_transparent,
    "fmt": sc.render.image_settings.file_format, "mode": sc.render.image_settings.color_mode,
    "camera": sc.camera, "pose_position": rig.data.pose_position,
    "view": sc.view_settings.view_transform, "look": sc.view_settings.look, "path": sc.render.filepath,
}
hidden_render = {o.name: o.hide_render for o in bpy.data.objects}
hidden_view = target.hide_get()
temp = []
try:
    rig.data.pose_position = "REST"
    target.hide_set(False)
    for o in bpy.data.objects:
        o.hide_render = o is not target
    vl.update()

    # boîte de l'accessoire, vue de la caméra : cadrage serré
    dg = bpy.context.evaluated_depsgraph_get()
    ev = target.evaluated_get(dg)
    me = ev.to_mesh()
    pts = [target.matrix_world @ v.co for v in me.vertices]
    ev.to_mesh_clear()
    direction = Vector((math.sin(YAW), -math.cos(YAW), math.tan(math.radians(PITCH)))).normalized()
    side = Vector((0, 0, 1)).cross(direction).normalized()
    up = direction.cross(side).normalized()
    center = sum(pts, Vector()) / len(pts)
    xs = [(p - center).dot(side) for p in pts]
    ys = [(p - center).dot(up) for p in pts]
    center = center + side * (max(xs) + min(xs)) / 2 + up * (max(ys) + min(ys)) / 2
    size = max(max(xs) - min(xs), max(ys) - min(ys)) * MARGIN

    cam_data = bpy.data.cameras.new("__shop_cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = size
    cam = bpy.data.objects.new("__shop_cam", cam_data)
    sc.collection.objects.link(cam)
    temp.append(cam)
    cam.location = center + direction * 20
    cam.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam

    def light(name, energy, loc, color, size_):
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = energy
        ld.color = color
        ld.size = size_
        lo = bpy.data.objects.new(name, ld)
        sc.collection.objects.link(lo)
        lo.location = center + Vector(loc)
        lo.rotation_euler = (center - lo.location).to_track_quat("-Z", "Y").to_euler()
        temp.append(lo)
    light("__shop_key", 1300, (-5, -7, 6), (1.0, 0.96, 0.9), 6)
    light("__shop_fill", 350, (6, -6, 1), (0.9, 0.95, 1.0), 8)
    light("__shop_rim", 800, (0, 7, 5), (1, 1, 1), 5)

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
    sc.render.filepath = saved["path"]
    sc.camera = saved["camera"]
    rig.data.pose_position = saved["pose_position"]

result = {"out": OUT}
