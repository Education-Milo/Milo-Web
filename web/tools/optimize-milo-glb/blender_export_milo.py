"""Exporte Milo depuis Blender, tel que le site l'attend (à lancer dans Blender,
fichier MiloV15.blend ouvert) :

  - le rig et tout ce qui y est accroché (accessoires masqués compris : ils
    sont affichés le temps de l'export, puis remasqués) ;
  - toutes les actions (mode « Actions » : un clip par action) ;
  - les propriétés personnalisées (cache_torse des hauts…).

Ensuite : node optimize.mjs <export>.glb ../../public/MiloV22.glb

Dans Blender (onglet Scripting) : changer OUT si besoin, puis lancer le script.
"""
import bpy
import os

OUT = globals().get("OUT", os.path.join(os.path.dirname(bpy.data.filepath), "Milo_export.glb"))

vl = bpy.context.view_layer
rig = bpy.data.objects["rig"]
ad = rig.animation_data

for area in bpy.context.window.screen.areas:
    if area.type == "VIEW_3D":
        area.spaces.active.overlay.show_overlays = True

prev_mode = bpy.context.mode
if prev_mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")
prev_action, prev_slot = ad.action, ad.action_slot
prev_sel = [o for o in vl.objects if o.select_get()]
prev_active = vl.objects.active
# (le rig lui-même peut être masqué dans la vue : masqué, il ne serait pas
# sélectionné, et le .glb partirait sans squelette ni animations)
hidden = [c for c in [rig, *rig.children_recursive] if c.name in vl.objects and c.hide_get()]
try:
    for c in hidden:
        c.hide_set(False)
    for o in vl.objects:
        o.select_set(False)
    rig.select_set(True)
    for c in rig.children_recursive:
        if c.name in vl.objects:
            c.select_set(True)
    vl.objects.active = rig
    bpy.ops.export_scene.gltf(
        filepath=OUT, export_format="GLB", use_selection=True,
        export_animations=True, export_animation_mode="ACTIONS",
        export_extras=True, export_skins=True, export_def_bones=False,
        export_yup=True, export_apply=False,
    )
finally:
    for c in hidden:
        c.hide_set(True)
    for o in vl.objects:
        o.select_set(o in prev_sel)
    vl.objects.active = prev_active
    ad.action = prev_action
    if prev_action:
        ad.action_slot = prev_slot
    if prev_mode == "POSE":
        vl.objects.active = rig
        bpy.ops.object.mode_set(mode="POSE")

result = {"out": OUT, "size": os.path.getsize(OUT), "rehidden": len(hidden)}
if result["size"] < 6_000_000:
    raise RuntimeError(f"Export suspect ({result['size']} octets) : squelette ou animations manquants ?")
