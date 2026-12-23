"""FirstClassment : le 1er du classement reçoit son trophée et le garde.

Repère du rig (Blender) : Milo regarde -Y, sa droite est -X, Z en haut.
Images (24 i/s) :
   0-12  le trophée apparaît entre ses mains (petit « pop »), il le regarde
  12-28  il se ramasse, puis bondit de joie en le soulevant vers la salle
  28-50  atterrissage, puis il le secoue pour fêter ça
  50-60  il le garde fièrement contre lui
  60-108 pose fière en boucle (sans raccord : 108 == 60) ; il jette un œil au
         trophée, puis revient vers la salle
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
NAME = "FirstClassment"
F_END = 108
LOOP_A, LOOP_B = 60, 108
TROPHY_BONE = "trophee_racine"
UP = Vector((0, 0, 1))
REACH = 0.96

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

def loop_sin(f, cycles=1, phase=0.0):
    """Sinus nul aux deux bouts de la boucle (et avant elle)"""
    if f < LOOP_A:
        return 0.0
    return math.sin(2 * math.pi * cycles * (f - LOOP_A) / (LOOP_B - LOOP_A) + phase) - math.sin(phase)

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
# Os du trophée : absent d'Idle, au repos
for attr, n, rest in (("location", 3, (0, 0, 0)), ("rotation_quaternion", 4, (1, 0, 0, 0)), ("scale", 3, (1, 1, 1))):
    for i in range(n):
        dp = f'pose.bones["{TROPHY_BONE}"].{attr}'
        channels.append((dp, i, TROPHY_BONE, rest[i], make_setter(dp, i)))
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
    "f_index.01": 0.7, "f_index.02": 0.9, "f_index.03": 0.6,
    "f_middle.01": 0.8, "f_middle.02": 1.0, "f_middle.03": 0.7,
    "f_ring.01": 0.9, "f_ring.02": 1.05, "f_ring.03": 0.7,
    "thumb.02": 0.3, "thumb.03": 0.35,
}

# ── Trajet du trophée (repère de root) ───────────────────────────────────────
P_POP = Vector((0, -2.11, 1.95))      # entre ses mains, devant la poitrine
P_DIP = Vector((0, -2.14, 1.84))      # il se ramasse
P_UP = Vector((0, -2.04, 2.48))       # soulevé vers la salle, au sommet du bond
P_HOLD = Vector((0, -2.02, 2.2))       # gardé contre lui

def lerp(a, b, t):
    return a + (b - a) * t

def squash_at(f):
    """Ramassé avant le bond, tassé à l'atterrissage (le trophée suit le buste)"""
    return -0.16 * bump(f, 12, 20) - 0.18 * bump(f, 29, 38)

def trophy_local(f):
    """Matrice du trophée (repère de root) : position, rotation, échelle"""
    if f <= 12:
        pos = P_POP
    elif f <= 18:
        pos = P_POP.lerp(P_DIP, smooth((f - 12) / 6))
    elif f <= 26:
        pos = P_DIP.lerp(P_UP, smooth((f - 18) / 8))
    elif f <= 34:
        pos = P_UP
    elif f <= 50:
        pos = P_UP.lerp(P_HOLD, smooth((f - 34) / 16) * 0.5)
    elif f <= LOOP_A:
        mid = P_UP.lerp(P_HOLD, 0.5)
        pos = mid.lerp(P_HOLD, smooth((f - 50) / 10))
    else:
        pos = P_HOLD.copy()
    # Il suit le buste qui se tasse, et la respiration de la pose fière (boucle).
    # Quand Milo se ramasse, le pied du trophée s'écarte de son ventre
    ecart = 0.02 - squash_at(f) * 0.9
    pos = pos + UP * (squash_at(f) + 0.035 * loop_sin(f, 1)) + Vector((0, -ecart, 0))
    # Penché vers la salle, secoué de joie, balancé doucement en boucle
    shake = 0.0
    if 34 <= f <= 50:
        shake = math.sin(2 * math.pi * 2 * (f - 34) / 16) * bump(f, 33, 51)
    yaw = 0.16 * shake
    roll = 0.14 * shake + 0.05 * loop_sin(f, 1, math.pi / 2)
    tilt = -0.12 - ecart * 0.68
    rot = Euler((tilt, roll, yaw), "XYZ").to_matrix().to_4x4()
    # Apparition : de presque rien à un peu plus grand, puis sa taille
    if f < 3:
        s = 0.001
    elif f < 9:
        s = 1.14 * smooth((f - 3) / 6)
    elif f < 13:
        s = 1.14 - 0.14 * smooth((f - 9) / 4)
    else:
        s = 1.0
    s = max(s, 0.001)
    return Matrix.Translation(pos) @ rot @ Matrix.Diagonal((s, s, s, 1.0))

HANDLE_Z = 1.45
HANDLE_X = 0.97

def wag_at(f):
    """Queue (radians) : elle frétille pendant la fête, puis se balance, fière"""
    return (0.42 * math.sin(2 * math.pi * (f - 16) / 9) * window(f, 13, 21, 40, 52)
            + 0.23 * math.sin(2 * math.pi * 2 * (f - LOOP_A) / (LOOP_B - LOOP_A)) * smooth((f - 40) / 12))

def glance_at(f):
    """Dans la boucle, il baisse un instant les yeux vers son trophée"""
    return window(f, 66, 72, 80, 87)

EARS = [(0, 0), (4, 8), (12, 6), (17, -13), (24, 9), (30, -10), (36, 6), (50, 5), (60, 3), (108, 3)]
BROWS = [(0, 0), (5, 0.07), (12, 0.05), (18, -0.01), (24, 0.08), (48, 0.06), (60, 0.035), (108, 0.035)]
TOES = [(0, 0), (18, 0), (22, 20), (27, 10), (30, 0), (108, 0)]

def grip_matrix(trophy_m, side):
    """Poignet qui tient l'anse du côté `side` (-1 : sa droite, +1 : sa gauche)"""
    # Les mains tiennent les anses du trophée à sa taille : pendant qu'il
    # apparaît (échelle < 1), elles sont déjà là où il va se poser
    rot = trophy_m.to_quaternion()
    full = Matrix.Translation(trophy_m.translation) @ rot.to_matrix().to_4x4()
    g = full @ Vector((side * HANDLE_X, 0, HANDLE_Z))
    palm = rot @ Vector((-side, 0, 0))            # vers la coupe
    fingers = (rot @ Vector((0, -1, -0.3))).normalized()  # vers l'avant, un peu vers le bas
    fingers = (fingers - palm * fingers.dot(palm)).normalized()
    wrist = g - fingers * 0.32 - palm * 0.12
    x = fingers.cross(palm)                        # pouce vers le haut
    m = Matrix((x, fingers, palm)).transposed().to_4x4()
    m.translation = wrist
    return m

def frame_pose(f):
    out = {}
    hop = 0.42 * bump(f, 18, 30)
    out.update(loc_values("root", UP * hop))
    # Ramassé avant le bond, tassé à l'atterrissage, puis il respire
    squash = squash_at(f) + 0.03 * loop_sin(f, 1)
    out.update(loc_values("torso", base_loc("torso") + UP * squash))
    # Buste : fier (un peu en arrière) en le soulevant, balancé quand il le secoue
    proud = 0.1 * window(f, 16, 24, 40, 56) + 0.04 * window(f, 50, 60, 200, 201)
    sway = 0.0
    if 34 <= f <= 50:
        sway = 0.12 * math.sin(2 * math.pi * 2 * (f - 34) / 16) * bump(f, 33, 51)
    sway += 0.03 * loop_sin(f, 1, math.pi / 2)
    out.update(rot_values("chest", base_quat("chest") @ Quaternion((1, 0, 0), -proud) @ Quaternion(UP, sway)))
    # Queue : chaque tronçon suit le précédent, elle ondule
    for j, (bone, k) in enumerate(A.QUEUE):
        out.update(rot_values(bone, base_quat(bone) @ Quaternion(UP, k * wag_at(f - 2 * j))))
    out.update(rot_values("Tail_master", base_quat("Tail_master") @ Quaternion((1, 0, 0), 0.2 * window(f, 16, 24, 200, 201))))
    # Épaules avancées : ses bras sont courts, le trophée reste loin du ventre
    lead = math.radians(13) * smooth(f / 8)
    for side, sg in (("L", 1), ("R", -1)):
        z = base.get((dp_of(f"shoulder.{side}", "rotation_euler"), 2), 0.0)
        out[(dp_of(f"shoulder.{side}", "rotation_euler"), 2)] = z - sg * lead
    # Oreilles, sourcils, regard : surpris, puis ravi
    twitch = bump(f, 92, 97)
    for side, flick in (("L", 0), ("R", 10)):
        out.update(rot_values(f"Ear.{side}", base_quat(f"Ear.{side}") @ Quaternion((1, 0, 0), math.radians(A.courbe(f, EARS) - flick * twitch))))
        out.update(loc_values(f"sourcil.{side}", base_loc(f"sourcil.{side}") + UP * A.courbe(f, BROWS)))
        out.update(rot_values(f"foot_ik.{side}", base_quat(f"foot_ik.{side}") @ Quaternion((1, 0, 0), math.radians(A.courbe(f, TOES)))))
    look = -0.30 * window(f, 1, 5, 12, 17) - 0.30 * glance_at(f)
    out.update(loc_values("yeux", base_loc("yeux") + UP * look))
    # Doigts : ils se referment sur les anses quand le trophée arrive
    grip = smooth((f - 3) / 7)
    for side in ("L", "R"):
        for bone, curl in FINGERS.items():
            name = f"{bone}.{side}"
            if name in rig.pose.bones:
                out.update(rot_values(name, base_quat(name) @ Quaternion((1, 0, 0), curl * grip)))
    # Yeux plissés de bonheur pendant la fête, un battement de paupières au
    # sommet du bond, et un autre quand il relève les yeux dans la boucle
    out[('pose.bones["yeux"]["plisser"]', 0)] = 0.8 * window(f, 20, 26, 46, 56) + 0.35 * smooth((f - 46) / 10)
    out[('pose.bones["yeux"]["clignement"]', 0)] = max(bump(f, 13, 19), bump(f, 82, 88))
    return out

def blend(m_a, m_b, t):
    la, ra, sa = m_a.decompose()
    lb, rb, sb = m_b.decompose()
    m = Matrix.Translation(la.lerp(lb, t)) @ ra.slerp(rb, t).to_matrix().to_4x4()
    return m

def look_matrix(origin, target_dir):
    z = target_dir.normalized()
    y = (UP - z * UP.dot(z)).normalized()
    x = y.cross(z)
    m = Matrix((x, y, z)).transposed().to_4x4()
    m.translation = origin
    return m

# ── Calcul image par image ────────────────────────────────────────────────────
ARM = {s: sum(rig.data.bones[n].length for n in (f"DEF-upper_arm.{s}", f"DEF-upper_arm.{s}.001", f"DEF-forearm.{s}", f"DEF-forearm.{s}.001")) for s in "LR"}
bone_rest = rig.data.bones[TROPHY_BONE].matrix_local.copy()
saved = (ad.action, ad.action_slot, ad.use_nla, scene.frame_current)
ad.action = None
ad.use_nla = False
keys = {}
report = {"max_reach": 0}
try:
    root = rig.pose.bones["root"]
    head = rig.pose.bones["head"]
    trophy = rig.pose.bones[TROPHY_BONE]
    hands = {"R": rig.pose.bones["hand_ik.R"], "L": rig.pose.bones["hand_ik.L"]}
    for f in range(F_END + 1):
        values = frame_pose(f)
        for dp, i, _, v, setter in channels:
            setter(values.get((dp, i), v))
        bpy.context.view_layer.update()
        R = root.matrix.copy()
        t_local = trophy_local(f)
        t_arm = R @ t_local
        trophy.matrix = t_arm @ bone_rest
        # Mains : de l'attente vers les anses, en s'écartant du ventre au passage
        hold = smooth((f - 0) / 8)
        for s, side in (("R", -1), ("L", 1)):
            pb = hands[s]
            rest_m = pb.matrix.copy()
            target = grip_matrix(t_arm, side)
            shoulder = rig.pose.bones[f"DEF-upper_arm.{s}"].head
            reach = (target.translation - shoulder).length / ARM[s]
            if hold > 0.5:
                report["max_reach"] = max(report["max_reach"], round(reach, 3))
                if reach > 0.95:
                    report.setdefault("reach", {})[f"{s}{f}"] = round(reach, 2)
            if reach > REACH:
                target.translation = shoulder + (target.translation - shoulder).normalized() * ARM[s] * REACH
            m = blend(rest_m, target, hold)
            m.translation += Vector((side * 0.30, -0.10, 0)) * math.sin(math.pi * hold)
            pb.matrix = m
        bpy.context.view_layer.update()
        # Coudes écartés, un peu relevés : il le porte haut
        for s, side in (("R", -1), ("L", 1)):
            if hold > 0:
                rig.pose.bones[f"upper_arm_ik.{s}"].rotation_euler[1] += hold * A.torsion_coude(s, Vector((side * 1.0, 0.15, -0.45)).normalized())
        bpy.context.view_layer.update()
        # Tête : il regarde le trophée qui apparaît, puis la salle, fier
        rest_head = head.matrix.copy()
        cup = t_arm @ Vector((0, 0, 1.4))
        look_cup = 0.5 * smooth(f / 10) * (1 - smooth((f - 14) / 8)) + 0.16 * glance_at(f)
        head_m = blend(rest_head, look_matrix(rest_head.translation, cup - rest_head.translation), look_cup)
        tilt = 0.12 * window(f, 20, 26, 44, 54) + 0.07 * loop_sin(f, 1, math.pi / 2)
        r = (Matrix.Rotation(tilt, 4, R.to_3x3() @ Vector((0, -1, 0))).to_3x3() @ head_m.to_3x3()).to_4x4()
        r.translation = head_m.translation
        head.matrix = r
        bpy.context.view_layer.update()
        for s in "LR":
            values.update(loc_values(f"hand_ik.{s}", hands[s].location))
            values.update(rot_values(f"hand_ik.{s}", hands[s].rotation_quaternion.copy()))
            values.update({(dp_of(f"upper_arm_ik.{s}", "rotation_euler"), k): rig.pose.bones[f"upper_arm_ik.{s}"].rotation_euler[k] for k in range(3)})
        values.update(rot_values("head", head.rotation_quaternion.copy()))
        values.update(loc_values(TROPHY_BONE, trophy.location))
        values.update(rot_values(TROPHY_BONE, trophy.rotation_quaternion.copy()))
        values.update({(dp_of(TROPHY_BONE, "scale"), k): trophy.scale[k] for k in range(3)})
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
loop_diffs = [fc.data_path for fc in cb.fcurves if abs(fc.evaluate(LOOP_A) - fc.evaluate(LOOP_B)) > 1e-4]
report.update({"fcurves": len(cb.fcurves), "animated": len(keys), "loop_diffs": loop_diffs[:10]})
result = report
