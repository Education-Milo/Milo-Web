"""OpenGift : émote de Noël. Un petit cadeau apparaît dans les mains de Milo,
il le secoue, curieux ; le couvercle saute et un petit sapin en jaillit. Surpris,
puis ravi, il bondit et le montre à la salle, et le cadeau disparaît.
(Accessoires : open_gift_setup.py. Effets du site : giftEmote.ts, synchronisés
sur les images ci-dessous.)

Repère du rig (Blender) : Milo regarde -Y, sa droite est -X, Z en haut.
Images (24 i/s) :
   0-12  le cadeau apparaît entre ses mains (petit « pop »)
  12-28  il le soulève et le secoue près de lui, la tête penchée
  28-34  il se ramasse, le couvercle tressaute…
     34  POP : le couvercle s'envole en tournoyant (disparaît vers 46), le
         sapin jaillit et rebondit sur son ressort
  34-46  surprise : il recule, sourcils levés, regarde l'étoile
  46-80  joie : un bond (46-58), yeux plissés, queue qui frétille, il montre
         le sapin à la salle en se balançant
  84-92  le cadeau et son sapin rapetissent et disparaissent
  86-100 les mains reviennent ; image 100 = image 0 de l'attente (Idle)
Il part de la pose de repos (Idle, image 0) : à relancer si elle change.
"""
import bpy, math, re, sys
from mathutils import Vector, Quaternion, Matrix, Euler
from bpy_extras import anim_utils
sys.dont_write_bytecode = True
DOSSIER = "/home/luca-giglio/Bureau/Milo-Web/web/tools/milo-blender"
if DOSSIER not in sys.path:
    sys.path.insert(0, DOSSIER)
import milo_anim as A           # queue, coudes, courbes : comme les autres animations

P = globals().get("PARAMS", {})
NAME = "OpenGift"
F_END = 100
POP = 34
GIFT, LID, TREE = "cadeau_racine", "cadeau_couvercle", "cadeau_sapin"
UP = Vector((0, 0, 1))
REACH = 0.96
HALF_X = 0.6                    # demi-largeur de la boîte (open_gift_setup.py)
GRIP_Z = 0.36                   # hauteur des mains sur les côtés de la boîte (sous le bord du couvercle)
LID_Z = 0.78                    # centre du couvercle (il tournoie autour)

rig = bpy.data.objects["rig"]
ad = rig.animation_data
scene = bpy.context.scene


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def window(f, a, b, c, d):
    if f <= a or f >= d:
        return 0.0
    if f < b:
        return smooth((f - a) / (b - a))
    if f <= c:
        return 1.0
    return 1.0 - smooth((f - c) / (d - c))


def bump(f, a, b):
    if f <= a or f >= b:
        return 0.0
    return math.sin(math.pi * (f - a) / (b - a))


def wave(f, start, period, phase=0.0):
    return math.sin(2 * math.pi * (f - start) / period + phase)


# ── Pose de départ : l'attente (Idle) à l'image 0 ─────────────────────────────
idle = bpy.data.actions["Idle"]
icb = anim_utils.action_get_channelbag_for_slot(idle, idle.slots[0])
RX_ATTR = re.compile(r'^pose\.bones\["(.+?)"\]\.(\w+)$')
RX_CUST = re.compile(r'^pose\.bones\["(.+?)"\]\["(.+?)"\]$')
channels = []


def make_setter(dp, i):
    m = RX_ATTR.match(dp)
    if m:
        pb = rig.pose.bones[m.group(1)]
        attr = m.group(2)

        def setter(v, pb=pb, attr=attr, i=i):
            getattr(pb, attr)[i] = v
        return setter
    m = RX_CUST.match(dp)
    if not m:
        return None
    pb = rig.pose.bones[m.group(1)]
    key = m.group(2)

    def setter(v, pb=pb, key=key):
        cur = pb[key]
        pb[key] = bool(round(v)) if isinstance(cur, bool) else int(round(v)) if isinstance(cur, int) else v
    return setter


for fc in icb.fcurves:
    s = make_setter(fc.data_path, fc.array_index)
    if s:
        channels.append((fc.data_path, fc.array_index, fc.group.name if fc.group else None, fc.evaluate(0), s))
# Os du cadeau : absents d'Idle, au repos
for bone in (GIFT, LID, TREE):
    for attr, n, rest in (("location", 3, (0, 0, 0)), ("rotation_quaternion", 4, (1, 0, 0, 0)), ("scale", 3, (1, 1, 1))):
        for i in range(n):
            dp = f'pose.bones["{bone}"].{attr}'
            channels.append((dp, i, bone, rest[i], make_setter(dp, i)))
base = {(c[0], c[1]): c[3] for c in channels}


def dp_of(bone, attr):
    return f'pose.bones["{bone}"].{attr}'


def base_quat(bone):
    pb = rig.pose.bones[bone]
    if pb.rotation_mode == "QUATERNION":
        return Quaternion([base.get((dp_of(bone, "rotation_quaternion"), k), (1, 0, 0, 0)[k]) for k in range(4)])
    return Euler([base.get((dp_of(bone, "rotation_euler"), k), 0.0) for k in range(3)], pb.rotation_mode).to_quaternion()


def rot_values(bone, q):
    pb = rig.pose.bones[bone]
    if pb.rotation_mode == "QUATERNION":
        return {(dp_of(bone, "rotation_quaternion"), k): q[k] for k in range(4)}
    e = q.to_euler(pb.rotation_mode)
    return {(dp_of(bone, "rotation_euler"), k): e[k] for k in range(3)}


def loc_values(bone, v):
    return {(dp_of(bone, "location"), k): v[k] for k in range(3)}


def base_loc(bone):
    return Vector([base.get((dp_of(bone, "location"), k), 0.0) for k in range(3)])


FINGERS = {
    "f_index.01": 0.5, "f_index.02": 0.6, "f_index.03": 0.4,
    "f_middle.01": 0.55, "f_middle.02": 0.65, "f_middle.03": 0.45,
    "f_ring.01": 0.6, "f_ring.02": 0.7, "f_ring.03": 0.45,
}
# Pouce (main gauche, vecteurs rotation en degrés) : posé au bord du couvercle
THUMB = ((-18, 0, 10), (6, 0, 0), (6, 0, 0))

# ── Trajet du cadeau (repère de root : centre du fond de la boîte) ───────────
P_HOLD = Vector((0, -1.92, 2.54))     # devant le ventre (sans le toucher)
P_CURIOUS = Vector((0.04, -1.94, 2.64))
P_SHOW = Vector((0, -2.02, 2.62))     # montré à la salle


def squash_at(f):
    """Ramassé avant le pop et avant le bond, tassé à l'atterrissage (le
    cadeau suit le buste)"""
    return -0.12 * bump(f, 27, 36) - 0.13 * bump(f, 41, 48) - 0.15 * bump(f, 57, 65)


def lean_at(f):
    """Buste penché vers le cadeau (curieux, > 0), reculé (surpris), fier"""
    return (0.06 * window(f, 12, 18, 26, 34) - 0.13 * window(f, 34, 37, 40, 48)
            - 0.06 * window(f, 46, 52, 74, 86))


def sway_at(f):
    """Balancement de joie (rotation du buste autour de la verticale)"""
    return 0.06 * wave(f, 48, 16) * window(f, 46, 52, 72, 82)


def gift_local(f):
    """Matrice de la boîte (repère de root) : position, rotation, échelle"""
    if f <= 12:
        pos = P_HOLD.copy()
    elif f <= 28:
        pos = P_HOLD.lerp(P_CURIOUS, window(f, 12, 16, 24, 30))
    else:
        pos = P_HOLD.copy()
    pos = pos.lerp(P_SHOW, window(f, 46, 54, 74, 84))
    # (repère de root : il bondit déjà avec Milo) il suit le buste : tassé,
    # penché (les épaules avancent ou reculent), balancé ; recul du pop
    pos = pos + UP * (squash_at(f) - 0.05 * bump(f, 34, 40)) + Vector((0, -0.6 * lean_at(f), 0))
    pivot = Vector((0, -0.2, pos.z))
    pos = pivot + Quaternion(UP, sway_at(f)) @ (pos - pivot)
    # secoué (curieux), secousse du pop, balancé de joie
    shake = wave(f, 14, 8) * bump(f, 13, 29)
    yaw = 0.2 * shake + sway_at(f)
    roll = 0.1 * shake + 0.07 * wave(f, 50, 16) * window(f, 48, 54, 74, 82)
    pitch = 0.1 + 0.1 * bump(f, 34, 40)         # penché vers la salle (on voit dedans)
    rot = Euler((pitch, roll, yaw), "XYZ").to_matrix().to_4x4()
    # apparition, ramassé avant le pop, disparition
    if f < 2 or f >= 91:
        s = Vector((0.001,) * 3)
    else:
        if f < 8:
            u = 1.15 * smooth((f - 2) / 6)
        elif f < 12:
            u = 1.15 - 0.15 * smooth((f - 8) / 4)
        elif f < 84:
            u = 1.0
        elif f < 86:
            u = 1.0 + 0.1 * smooth((f - 84) / 2)
        else:
            u = 1.1 * (1 - smooth((f - 86) / 5))
        sq = 0.1 * bump(f, 27, 35) - 0.08 * bump(f, 34, 39)                   # écrasé puis étiré
        s = Vector((u * (1 + sq * 0.5), u * (1 + sq * 0.5), u * (1 - sq)))
    s = Vector([max(c, 0.001) for c in s])
    return Matrix.Translation(pos) @ rot @ Matrix.Diagonal((*s, 1.0))


def lid_rel(f):
    """Couvercle (repère de la boîte) : il tressaute, puis s'envole en tournoyant"""
    if f < POP:
        jitter = 0.03 * abs(math.sin((f - 28) * 1.9)) * window(f, 28, 30, 33, 34)
        return Matrix.Translation((0, 0, jitter))
    u = (f - POP) / 12
    if u >= 1:
        return Matrix.Translation((1.9, -1.15, 1.1)) @ Matrix.Diagonal((0.001, 0.001, 0.001, 1))
    # (vers sa gauche et vers nous : il passe devant son épaule, sans la toucher)
    pos = Vector((1.9 * u ** 1.35, -1.15 * u ** 1.35, 2.3 * u - 1.2 * u * u))
    spin = Quaternion(Vector((0.6, -0.3, 1.0)).normalized(), 5.0 * u)
    s = max(0.001, 1 - smooth((u - 0.5) / 0.5))
    # il pivote autour de son centre (et non du fond de la boîte)
    c = Vector((0, 0, LID_Z))
    return (Matrix.Translation(pos + c) @ spin.to_matrix().to_4x4()
            @ Matrix.Diagonal((s, s, s, 1)) @ Matrix.Translation(-c))


def tree_rel(f):
    """Sapin (repère de la boîte) : rangé, puis il jaillit sur son ressort"""
    v = f - POP
    if v <= 0:
        return Matrix.Diagonal((0.001, 0.001, 0.001, 1))
    s = 1 - math.exp(-v / 3.2) * math.cos(v * 0.55)
    stretch = 0.16 * math.exp(-v / 4) * math.sin(v * 0.6)
    lift = 0.24 * (1 - math.exp(-v / 2.2))
    sway = 0.2 * math.exp(-v / 10) * math.sin(v * 0.45) + 0.06 * wave(f, 52, 16, 1.0) * window(f, 48, 56, 74, 82)
    rot = Quaternion((0, 1, 0), sway).to_matrix().to_4x4()
    sxy = max(0.001, s * (1 - stretch * 0.6))
    sz = max(0.001, s * (1 + stretch))
    return Matrix.Translation((0, 0, lift)) @ rot @ Matrix.Diagonal((sxy, sxy, sz, 1))


def hold_at(f):
    return smooth(f / 8) * (1 - smooth((f - 86) / 12))


def wag_at(f):
    """Queue (radians) : un balancement curieux, puis elle frétille de joie"""
    return (0.16 * wave(f, 10, 22) * window(f, 9, 16, 26, 34)
            + 0.45 * wave(f, 38, 9) * window(f, 36, 42, 74, 88))


# oreilles (degrés, + : en avant), en écart au repos : curieuses, plaquées par la
# surprise, puis dressées de joie
EARS = [(0, 0), (8, 3), (14, 9), (27, 9), (32, 2), (35, -18), (39, 6), (46, 0), (50, -9), (55, 8), (60, -5), (66, 6), (78, 5), (90, 0), (100, 0)]
TOES = [(0, 0), (46, 0), (50, 20), (55, 10), (58, 0), (100, 0)]


def frame_pose(f):
    out = {}
    out.update(loc_values("root", UP * (0.32 * bump(f, 46, 58))))
    out.update(loc_values("torso", base_loc("torso") + UP * squash_at(f)))
    # buste : penché vers le cadeau (curieux), recule (surpris), fier, balancé
    out.update(rot_values("chest", base_quat("chest") @ Quaternion((1, 0, 0), lean_at(f)) @ Quaternion(UP, sway_at(f))))
    # tête : penchée de côté (curieux), relevée (surpris), dodelinant de joie
    nod = 0.07 * window(f, 10, 16, 26, 33) - 0.12 * window(f, 34, 36, 40, 48)
    tilt = (0.2 * window(f, 12, 17, 25, 32) + 0.1 * wave(f, 48, 16, math.pi / 2) * window(f, 46, 52, 72, 82))
    out.update(rot_values("head", base_quat("head") @ Quaternion((1, 0, 0), nod) @ Quaternion((0, 0, 1), tilt)))
    # queue : chaque tronçon suit le précédent, elle ondule
    for j, (bone, k) in enumerate(A.QUEUE):
        out.update(rot_values(bone, base_quat(bone) @ Quaternion(UP, k * wag_at(f - 2 * j))))
    lift = 0.10 * window(f, 10, 16, 26, 33) + 0.36 * window(f, 33, 36, 40, 48) + 0.24 * window(f, 44, 50, 74, 88)
    out.update(rot_values("Tail_master", base_quat("Tail_master") @ Quaternion((1, 0, 0), lift)))
    # oreilles, pointes des pieds pendant le bond
    for side, tip in (("L", 7 * window(f, 13, 17, 25, 31)), ("R", 0)):
        out.update(rot_values(f"Ear.{side}", base_quat(f"Ear.{side}") @ Quaternion((1, 0, 0), math.radians(A.courbe(f, EARS) + tip))))
        out.update(rot_values(f"foot_ik.{side}", base_quat(f"foot_ik.{side}") @ Quaternion((1, 0, 0), math.radians(A.courbe(f, TOES)))))
    # épaules avancées : ses bras sont courts, la boîte reste loin du ventre ; elles sautent au pop
    lead, shrug = math.radians(14) * hold_at(f), math.radians(9) * window(f, 33, 35, 39, 46)
    for side, sg in (("L", 1), ("R", -1)):
        dp = dp_of(f"shoulder.{side}", "rotation_euler")
        out[(dp, 0)] = base.get((dp, 0), 0.0) + shrug
        out[(dp, 2)] = base.get((dp, 2), 0.0) - sg * lead
    # doigts : ils se posent sur les côtés de la boîte, et ne bougent plus
    grip = smooth((f - 2) / 7) * (1 - smooth((f - 87) / 10))
    for side, sg in (("L", 1), ("R", -1)):
        for i, v in enumerate(THUMB):
            name, v = f"thumb.0{i + 1}.{side}", Vector(v)
            a = v.length
            q = Quaternion(v / a, math.radians(a)) if a > 1e-6 else Quaternion()
            out.update(rot_values(name, base_quat(name).slerp(A.miroir(q, sg), grip)))
    for side in ("L", "R"):
        for bone, curl in FINGERS.items():
            name = f"{bone}.{side}"
            if name in rig.pose.bones:
                out.update(rot_values(name, base_quat(name) @ Quaternion((1, 0, 0), curl * grip)))
    # regard : la boîte (curieux), l'étoile (surpris), puis la salle
    eye = base_loc("yeux")
    look = -0.4 * window(f, 8, 14, 28, 35) + 0.22 * window(f, 34, 36, 42, 50)
    out.update(loc_values("yeux", eye + Vector((0, 0, look))))
    # sourcils : un seul levé (curieux), les deux très hauts (surpris), levés (joie)
    surprise = window(f, 33, 35, 42, 50)
    for side, extra in (("L", 0.05), ("R", 0.0)):
        b = f"sourcil.{side}"
        joy = 0.04 * window(f, 46, 50, 74, 82)
        out.update(loc_values(b, base_loc(b) + UP * (extra * window(f, 12, 16, 26, 32) + 0.075 * surprise + joy)))
    # yeux plissés de bonheur, deux clignements
    out[('pose.bones["yeux"]["plisser"]', 0)] = 0.9 * window(f, 46, 50, 74, 82)
    out[('pose.bones["yeux"]["paupieres_lourdes"]', 0)] = 0.0
    out[('pose.bones["yeux"]["clignement"]', 0)] = max(bump(f, 9, 13), bump(f, 88, 92))
    return out


def blend(m_a, m_b, t):
    la, ra, sa = m_a.decompose()
    lb, rb, sb = m_b.decompose()
    return Matrix.Translation(la.lerp(lb, t)) @ ra.slerp(rb, t).to_matrix().to_4x4()


def grip_matrix(box_m, side):
    """Poignet qui tient la boîte par le côté `side` (-1 : sa droite, +1 : sa gauche)"""
    loc, rot, _ = box_m.decompose()
    full = Matrix.Translation(loc) @ rot.to_matrix().to_4x4()
    # (prise vers l'arrière des côtés : ses bras sont courts)
    g = full @ Vector((side * (HALF_X + 0.045), 0.14, GRIP_Z))
    palm = rot @ Vector((-side, 0, 0))                     # vers la boîte
    fingers = (rot @ Vector((0, -1, -0.35))).normalized()  # vers l'avant, un peu vers le bas
    fingers = (fingers - palm * fingers.dot(palm)).normalized()
    wrist = g - fingers * 0.3 - palm * 0.12
    x = fingers.cross(palm)
    m = Matrix((x, fingers, palm)).transposed().to_4x4()
    m.translation = wrist
    return m


# ── Calcul image par image ────────────────────────────────────────────────────
ARM = {s: sum(rig.data.bones[n].length for n in (f"DEF-upper_arm.{s}", f"DEF-upper_arm.{s}.001", f"DEF-forearm.{s}", f"DEF-forearm.{s}.001")) for s in "LR"}
rest = {b: rig.data.bones[b].matrix_local.copy() for b in (GIFT, LID, TREE)}
saved = (ad.action, ad.action_slot, ad.use_nla, scene.frame_current)
ad.action = None
ad.use_nla = False
keys = {}
report = {"max_reach": 0}
# canaux écrits ici mais absents d'Idle : ajoutés (valeur de repos)
for k in frame_pose(0):
    if k not in base:
        dp, i = k
        m = RX_ATTR.match(dp)
        rest_v = 0.0
        if m and m.group(2) == "rotation_quaternion":
            rest_v = (1, 0, 0, 0)[i]
        elif m and m.group(2) == "scale":
            rest_v = 1.0
        channels.append((dp, i, m.group(1) if m else None, rest_v, make_setter(dp, i)))
        base[k] = rest_v
try:
    root = rig.pose.bones["root"]
    pbs = {b: rig.pose.bones[b] for b in (GIFT, LID, TREE)}
    hands = {"R": rig.pose.bones["hand_ik.R"], "L": rig.pose.bones["hand_ik.L"]}
    for f in range(F_END + 1):
        values = frame_pose(f)
        for dp, i, _, v, setter in channels:
            setter(values.get((dp, i), v))
        bpy.context.view_layer.update()
        R = root.matrix.copy()
        box = R @ gift_local(f)
        pbs[GIFT].matrix = box @ rest[GIFT]
        bpy.context.view_layer.update()
        pbs[LID].matrix = box @ lid_rel(f) @ rest[LID]
        pbs[TREE].matrix = box @ tree_rel(f) @ rest[TREE]
        bpy.context.view_layer.update()
        hold = hold_at(f)
        for s, side in (("R", -1), ("L", 1)):
            pb = hands[s]
            rest_m = pb.matrix.copy()
            target = grip_matrix(box, side)
            shoulder = rig.pose.bones[f"DEF-upper_arm.{s}"].head
            reach = (target.translation - shoulder).length / ARM[s]
            if hold > 0.5:
                report["max_reach"] = max(report["max_reach"], round(reach, 3))
                if reach > REACH:
                    report.setdefault("too_far", []).append(f"{s}{f}:{reach:.2f}")
            if reach > REACH:
                target.translation = shoulder + (target.translation - shoulder).normalized() * ARM[s] * REACH
            m = blend(rest_m, target, hold)
            # en chemin, elles s'écartent du ventre et des hanches
            m.translation += Vector((side * 0.34, -0.10, 0)) * math.sin(math.pi * hold)
            pb.matrix = m
        bpy.context.view_layer.update()
        # coudes écartés du corps, levés d'un coup par la surprise
        up = -0.1 + 0.35 * window(f, 32, 36, 41, 48)
        for s, side in (("R", -1), ("L", 1)):
            if hold > 0:
                rig.pose.bones[f"upper_arm_ik.{s}"].rotation_euler[1] += hold * A.torsion_coude(s, Vector((side * 1.0, 0.1, up)).normalized())
        bpy.context.view_layer.update()
        for s in "LR":
            values.update(loc_values(f"hand_ik.{s}", hands[s].location))
            values.update(rot_values(f"hand_ik.{s}", hands[s].rotation_quaternion.copy()))
            values.update({(dp_of(f"upper_arm_ik.{s}", "rotation_euler"), k): rig.pose.bones[f"upper_arm_ik.{s}"].rotation_euler[k] for k in range(3)})
        for b, pb in pbs.items():
            values.update(loc_values(b, pb.location))
            values.update(rot_values(b, pb.rotation_quaternion.copy()))
            values.update({(dp_of(b, "scale"), k): pb.scale[k] for k in range(3)})
        for k, v in values.items():
            keys.setdefault(k, [None] * (F_END + 1))[f] = v
finally:
    ad.action, ad.use_nla = saved[0], saved[2]
    if saved[0]:
        ad.action_slot = saved[1]
    scene.frame_set(saved[3])

# ── Action et piste NLA ──────────────────────────────────────────────────────
old = bpy.data.actions.get(NAME)
for tr in list(ad.nla_tracks):
    if tr.name == NAME:
        ad.nla_tracks.remove(tr)
if old:
    bpy.data.actions.remove(old)
act = bpy.data.actions.new(NAME)
act.use_fake_user = True
slot = act.slots.new(id_type="OBJECT", name="rig")
layer = act.layers.new("Layer")
strip = layer.strips.new(type="KEYFRAME")
cb = strip.channelbags.new(slot)
groups = {}
for dp, i, gname, v, _ in channels:
    fc = cb.fcurves.new(dp, index=i)
    if gname:
        g = groups.get(gname) or cb.groups.new(gname)
        groups[gname] = g
        fc.group = g
    series = keys.get((dp, i))
    pts = [(0, v), (F_END, v)] if series is None else [(f, series[f] if series[f] is not None else v) for f in range(F_END + 1)]
    fc.keyframe_points.add(len(pts))
    fc.keyframe_points.foreach_set("co", [c for p in pts for c in p])
    for kp in fc.keyframe_points:
        kp.interpolation = "LINEAR"
    fc.update()
act.frame_range = (0, F_END)
act.use_frame_range = True
track = ad.nla_tracks.new()
track.name = NAME
st = track.strips.new(NAME, 0, act)
try:
    st.action_slot = slot
except Exception:
    pass
# image finale = attente : tous les canaux d'Idle reviennent à leur valeur de départ
end_diffs = [f"{fc.data_path}[{fc.array_index}]" for fc in cb.fcurves
             if not any(b in fc.data_path for b in (GIFT, LID, TREE))
             and abs(fc.evaluate(F_END) - base.get((fc.data_path, fc.array_index), fc.evaluate(F_END))) > 1e-3]
report.update({"fcurves": len(cb.fcurves), "animated": len(keys), "end_diffs": end_diffs[:10]})
result = report
