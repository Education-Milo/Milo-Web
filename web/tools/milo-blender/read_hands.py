"""Read / ReadLoop : Milo tient le livre entre ses deux mains.

Les deux animations existaient déjà (le livre apparaît et s'ouvre, puis Milo le
feuillette en boucle), mais ses pattes restaient fermées sous le livre, sans le
toucher. Ce script refait la tenue et garde tout le reste (corps, tête, regard,
rythme du livre) :

  - une main de chaque côté, paumes face à face : la tranche est au creux de la
    main, les trois doigts s'enroulent sur la couverture (on les voit de face)
    et le pouce se pose sur la page. La pose des doigts a été calculée en
    refermant la main sur le livre, phalange par phalange, jusqu'au contact ;
  - les mains suivent le livre à chaque image (balancements, bascules). Le livre
    garde sa place : 90 % de sa taille, quelques centièmes plus haut et plus
    près, pour rester à portée de ses bras courts sans qu'ils se tendent ;
  - Read : ses mains s'écartent, le livre fermé apparaît entre elles et elles se
    referment dessus. Le pouce droit fait sauter la couverture, les deux mains
    s'écartent avec le livre qui s'ouvre et la gauche saisit la couverture ;
  - ReadLoop : le pouce droit décolle la page (le livre penche un peu pour
    l'aider à tomber), le pouce gauche se lève, la laisse passer et la bloque ;
  - la queue se balance pour de bon : ce mouvement existait, mais sur un os
    (Tail_master) qui ne l'entraîne pas.

Read (0-44) part de la pose de repos (Idle, image 0 : à relancer si elle change)
et finit dans la pose où ReadLoop (0-160) commence ; ReadLoop boucle.

Les courbes d'origine des canaux repris sont gardées dans le texte Blender
« Read_ReadLoop_origine.json » : relancer le script repart toujours d'elles, et
PARAMS = {"restore": True} les remet telles quelles. À lancer dans Blender,
MiloV15.blend ouvert. Repère du rig : Milo regarde -Y, sa gauche est +X, Z en
haut. Repère du livre (os livre_racine) : x vers la droite de Milo, y le long du
dos (vers le haut du livre), z côté pages (vers Milo)."""
import bpy, math, re, json
from mathutils import Vector, Matrix, Quaternion
from bpy_extras import anim_utils

P = globals().get("PARAMS", {})
RESTORE = P.get("restore", False)
ACTIONS = {"Read": (0, 44), "ReadLoop": (0, 160)}
BACKUP = "Read_ReadLoop_origine.json"

# ── Le livre ─────────────────────────────────────────────────────────────────
BOOK_SCALE = P.get("book_scale", 0.90)          # × sa taille d'origine
BOOK_SHIFT = Vector(P.get("book_shift", (0, 0.09, 0.10)))   # monde : plus près, plus haut
FLAT = P.get("flat", 0.7)                       # part gardée des bascules à plat (ouverture, pages)
ROLL = P.get("roll", 0.05)                      # il penche vers la gauche quand la page part (rad)
COVER, SPINE = 0.625, 0.82                      # couverture × dos (repère du livre)
MID_Z = 0.05                                    # milieu de l'épaisseur, livre fermé
NOMINAL = Vector((2.3, 1.9, 2.3)) * BOOK_SCALE  # échelle du livre une fois apparu
TILT0 = 2 * math.asin(-0.087)                   # inclinaison de lecture d'origine

# ── La prise ─────────────────────────────────────────────────────────────────
GRIP_T = P.get("grip_t", 0.14)                  # hauteur sur le côté du livre (0 bas, 1 haut)
PITCH, TURN = math.radians(34), math.radians(14)   # main redressée le long du livre ; paume tournée vers la couverture
EDGE_Y, EDGE_Z = 0.28, 0.135                    # où passe la tranche dans la main (depuis le poignet, devant la paume)
ELBOW = Vector((0.85, 0.1, -0.5))               # coudes : en bas, un peu écartés du corps
WIDE = P.get("wide", 1.0)                       # … et davantage quand les mains sont rapprochées
REACH = 0.985                                   # extension maximale d'un bras (au-delà, l'IK l'étire)
# Main gauche (la droite est son miroir) : rotations des phalanges
FINGERS = {
    "f_index.01": (0.9766, 0.1327, -0.0228, -0.1676), "f_index.02": (0.9838, 0.179, 0, 0), "f_index.03": (0.9793, 0.2026, 0, 0),
    "f_middle.01": (0.9667, 0.2559, 0, 0), "f_middle.02": (0.9411, 0.3382, 0, 0), "f_middle.03": (0.9622, 0.2725, 0, 0),
    "f_ring.01": (0.9223, 0.3832, 0.0192, 0.0462), "f_ring.02": (0.8653, 0.5012, 0, 0), "f_ring.03": (0.9131, 0.4078, 0, 0),
}
THUMB = ("thumb.01", "thumb.02", "thumb.03")
THUMBS = {
    # posé sur la page, livre ouvert
    "page": ((0.9282, 0.1568, -0.0189, -0.337), (0.995, 0.0305, 0, -0.0947), (0.9981, 0.0258, 0, -0.0564)),
    # posé sur la couverture du dessus, livre fermé
    "ferme": ((0.9132, 0.3488, -0.1758, -0.1164), (0.9904, -0.0454, 0, -0.1309), (0.9946, -0.0398, 0, -0.0961)),
    # levé, hors du passage des pages
    "leve": ((0.9631, 0.1381, 0.1172, 0.1991), (0.9979, 0.0536, 0, 0.0365), (0.9991, 0.0308, 0, 0.0285)),
}

rig = bpy.data.objects["rig"]
ad = rig.animation_data
scene = bpy.context.scene
pbs = rig.pose.bones


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * t * (t * (6 * t - 15) + 10)


def rise(f, a, b):
    return smooth((f - a) / (b - a))


def window(f, a, b, c, d):
    """0 → 1 entre a et b, 1 → 0 entre c et d"""
    return rise(f, a, b) * (1 - rise(f, c, d))


def bump(f, a, b):
    return math.sin(math.pi * (f - a) / (b - a)) ** 2 if a < f < b else 0.0


def curve(keys, f):
    if f <= keys[0][0]:
        return keys[0][1]
    for (fa, va), (fb, vb) in zip(keys, keys[1:]):
        if f <= fb:
            t = (f - fa) / (fb - fa)
            return va + (vb - va) * t * t * (3 - 2 * t)
    return keys[-1][1]


# ── Canaux repris, courbes d'origine ─────────────────────────────────────────
def channelbag(act):
    return anim_utils.action_get_channelbag_for_slot(act, act.slots[0])


ROOT = "livre_racine"
dp_of = lambda bone, attr: f'pose.bones["{bone}"].{attr}'
XYZ, WXYZ = (0, 1, 2), (0, 1, 2, 3)
TOUCHED = [(dp_of(ROOT, "location"), XYZ), (dp_of(ROOT, "scale"), XYZ), (dp_of(ROOT, "rotation_quaternion"), WXYZ)]
TOUCHED += [(dp_of(b, "rotation_euler"), (1,)) for b in ("livre_couv_G", "livre_page1_bout", "livre_page2_bout")]
for side in "LR":
    TOUCHED += [(dp_of(f"hand_ik.{side}", "location"), XYZ), (dp_of(f"hand_ik.{side}", "rotation_quaternion"), WXYZ),
                (dp_of(f"upper_arm_ik.{side}", "rotation_euler"), (1,))]
    TOUCHED += [(dp_of(f"{b}.{side}", "rotation_quaternion"), WXYZ) for b in (*FINGERS, *THUMB)]
TOUCHED += [(dp_of("Tail", "rotation_quaternion"), WXYZ)]
WAG = P.get("wag", 0.8)                         # part du balancement de Tail_master rendue à la queue


def snapshot(fc):
    return {"kp": [[*kp.co, *kp.handle_left, *kp.handle_right, kp.interpolation, kp.handle_left_type,
                    kp.handle_right_type, kp.easing] for kp in fc.keyframe_points],
            "group": fc.group.name if fc.group else None}


def rebuild(cb, dp, idx, snap):
    fc = cb.fcurves.find(dp, index=idx)
    if snap is None:
        if fc:
            cb.fcurves.remove(fc)
        return
    if fc is None:
        fc = cb.fcurves.new(dp, index=idx)
        if snap["group"]:
            fc.group = cb.groups.get(snap["group"]) or cb.groups.new(snap["group"])
    fc.keyframe_points.clear()
    fc.keyframe_points.add(len(snap["kp"]))
    for kp, d in zip(fc.keyframe_points, snap["kp"]):
        kp.co, kp.handle_left, kp.handle_right = d[0:2], d[2:4], d[4:6]
        kp.interpolation, kp.handle_left_type, kp.handle_right_type, kp.easing = d[6:10]
    fc.update()


text = bpy.data.texts.get(BACKUP) or bpy.data.texts.new(BACKUP)
backup = json.loads(text.as_string() or "{}")
grew = False
for name in ACTIONS:
    cb = channelbag(bpy.data.actions[name])
    kept = backup.setdefault(name, {})
    for dp, axes in TOUCHED:
        for i in axes:
            if f"{dp}|{i}" not in kept:         # canal jamais repris : il est encore d'origine
                fc = cb.fcurves.find(dp, index=i)
                kept[f"{dp}|{i}"] = snapshot(fc) if fc else None
                grew = True
if grew:
    text.clear()
    text.write(json.dumps(backup))
for name in ACTIONS:
    cb = channelbag(bpy.data.actions[name])
    for key, snap in backup[name].items():
        dp, idx = key.rsplit("|", 1)
        rebuild(cb, dp, int(idx), snap)

# Mains au départ de Read : celles de la pose de repos
AU_REPOS = {(fc.data_path, fc.array_index): fc.evaluate(0) for fc in channelbag(bpy.data.actions["Idle"]).fcurves}
lacet = lambda q: 2 * math.atan2(q[3], q[0])
LACET_AU_REPOS = lacet([AU_REPOS[(dp_of("Tail_master", "rotation_quaternion"), i)] for i in WXYZ])
MAINS_AU_REPOS = {(dp, i): AU_REPOS[(dp, i)] for dp, axes in TOUCHED for i in axes if "livre" not in dp and (dp, i) in AU_REPOS}

# ── Outils de pose ───────────────────────────────────────────────────────────
RX_ATTR = re.compile(r'^pose\.bones\["(.+?)"\]\.(\w+)$')
RX_CUST = re.compile(r'^pose\.bones\["(.+?)"\]\["(.+?)"\]$')


def make_setter(dp, i):
    m = RX_ATTR.match(dp)
    if m and m.group(1) in pbs:
        pb, attr = pbs[m.group(1)], m.group(2)
        return lambda v: getattr(pb, attr).__setitem__(i, v)
    m = RX_CUST.match(dp)
    if not m or m.group(1) not in pbs:
        return None
    pb, key = pbs[m.group(1)], m.group(2)

    def setter(v):
        cur = pb[key]
        pb[key] = bool(round(v)) if isinstance(cur, bool) else int(round(v)) if isinstance(cur, int) else v
    return setter


def update():
    bpy.context.view_layer.update()


SHIFT = rig.data.bones[ROOT].matrix_local.to_3x3().inverted() @ BOOK_SHIFT
ARM = {s: sum(rig.data.bones[f"DEF-{n}.{s}{k}"].length for n in ("upper_arm", "forearm") for k in ("", ".001")) for s in "LR"}


def grip(edge, s, gap=0.0, bone=ROOT):
    """Matrice de la main `s` (+1 gauche, -1 droite) dont le creux tient la
    tranche au point `edge` (monde) de la pièce `bone` ; `gap` : écart avec le
    livre"""
    m3 = pbs[bone].matrix.to_3x3()
    xb, yb, zb = (m3.col[i].normalized() for i in range(3))
    inward = xb * s
    zh = inward * math.cos(TURN) + zb * math.sin(TURN)                  # sortie de la paume
    yh = (inward * math.sin(TURN) - zb * math.cos(TURN)) * math.cos(PITCH) + yb * math.sin(PITCH)   # vers les doigts
    yh.normalize()
    xh = yh.cross(zh)
    out = Matrix((xh, yh, zh)).transposed().to_4x4()
    out.translation = edge - inward * gap - yh * EDGE_Y - zh * EDGE_Z
    return out


def mirror(q, s):
    return Quaternion(q) if s > 0 else Quaternion((q[0], q[1], -q[2], -q[3]))


def elbow_swivel(side, s, wide):
    """Correction de upper_arm_ik (torsion) qui met le coude du bon côté"""
    p0, e, w = pbs[f"DEF-upper_arm.{side}"].head, pbs[f"DEF-forearm.{side}"].head, pbs[f"DEF-hand.{side}"].head
    ax = (w - p0).normalized()
    side_v = ax.cross(Vector((0, 0, -1)))
    down = side_v.cross(ax)
    ang = lambda v: math.atan2(v.dot(side_v), v.dot(down))
    d = ang(Vector(((ELBOW.x + WIDE * wide) * s, ELBOW.y, ELBOW.z))) - ang(e - p0)
    return (d + math.pi) % (2 * math.pi) - math.pi


# ── Le scénario ──────────────────────────────────────────────────────────────
TURNS = (48, 106)                               # ReadLoop : images où une page commence à tourner
# bout de la page (repère : début de la tourne) : il se décolle avec le pouce,
# puis traîne derrière la page et se pose
TIP = [(-4, 0), (-2, -0.1), (0, -0.36), (2, -0.42), (4, -0.32), (7, 0.12), (10, 0.42), (14, 0.36), (17, 0.12), (19, -0.08), (23, 0)]


def plan(name, f):
    """Ce que font les mains à l'image f"""
    p = {"hold": 1.0, "gap": {1: 0.0, -1: 0.0}, "edge": {1: -COVER, -1: COVER}, "open": {1: 0.0, -1: 0.0},
         "thumb": {1: {"page": 1.0}, -1: {"page": 1.0}}, "roll": 0.0, "cover": 1.0, "wide": 0.0}
    if name == "Read":
        p["hold"] = rise(f, 3, 13)                                       # les mains montent…
        near = rise(f, 13, 17)                                           # … et se referment sur le livre qui apparaît
        slide = rise(f, 25.5, 35)                                        # la gauche suit la couverture qui s'ouvre
        p["edge"][1] = -COVER * slide
        p["cover"] = rise(f, 34.5, 37.5)
        p["wide"] = 1 - rise(f, 27, 37)                                  # livre fermé, mains proches : coudes plus écartés
        p["gap"] = {1: 0.24 * (1 - near) + 0.06 * window(f, 27, 31, 34, 38), -1: 0.24 * (1 - near)}
        p["open"] = {1: 0.9 * (1 - near) + 0.45 * window(f, 27, 31, 34, 38), -1: 0.9 * (1 - near)}
        up_l, up_r = window(f, 24, 28, 36, 41), window(f, 22, 27, 31, 36)   # pouces : hors du passage de la couverture
        sh_l, sh_r = 1 - rise(f, 28, 34), 1 - rise(f, 27, 31)
        for s, up, shut in ((1, up_l, sh_l), (-1, up_r, sh_r)):
            p["thumb"][s] = {"leve": up, "ferme": (1 - up) * shut, "page": (1 - up) * (1 - shut)}
        return p
    for t0 in TURNS:
        g = f - t0
        up_r, up_l = window(g, -5, 2, 8, 15), window(g, 7, 12, 16.5, 22)
        if up_r > 0:
            p["thumb"][-1] = {"leve": up_r, "page": 1 - up_r}
        if up_l > 0:
            p["thumb"][1] = {"leve": up_l, "page": 1 - up_l}
        p["roll"] += ROLL * bump(g, -3, 12)
    return p


def blend_quats(parts):
    """Mélange pondéré de rotations voisines"""
    acc = Quaternion((0, 0, 0, 0))
    ref = None
    for q, w in parts:
        ref = ref or q
        acc += q * (w if q.dot(ref) >= 0 else -w)
    return acc.normalized()


# ── Calcul image par image ───────────────────────────────────────────────────
report, keys = {}, {}
saved = (ad.action, ad.action_slot, ad.use_nla, scene.frame_current)
try:
    ad.use_nla = False
    for name, (f0, f1) in ({} if RESTORE else ACTIONS).items():
        channels = []
        for fc in channelbag(bpy.data.actions[name]).fcurves:
            st = make_setter(fc.data_path, fc.array_index)
            if st:
                channels.append(((fc.data_path, fc.array_index), fc, st))
        ad.action = None
        rep = {"bras_max": 0.0, "trop_loin": [], "poignet_max": 0.0}
        keys[name] = {}
        last = {}
        for f in range(f0, f1 + 1):
            val = {k: fc.evaluate(f) for k, fc, _ in channels}
            if name == "Read":
                val.update({k: v for k, v in MAINS_AU_REPOS.items() if k in val})
            p = plan(name, f)
            get = lambda bone, attr, n: [val[(dp_of(bone, attr), i)] for i in range(n)]

            def put(bone, attr, v):
                for i, x in enumerate(v):
                    val[(dp_of(bone, attr), i)] = x
            # ── le livre
            scale = Vector(get(ROOT, "scale", 3)) * BOOK_SCALE
            loc = Vector(get(ROOT, "location", 3))
            q = get(ROOT, "rotation_quaternion", 4)
            tilt = TILT0 + (2 * math.atan2(q[1], q[0]) - TILT0) * FLAT
            rot = Quaternion((1, 0, 0), tilt) @ Quaternion((0, 1, 0), -p["roll"])
            ratio = scale.x / NOMINAL.x
            loc = Vector((loc.x * BOOK_SCALE, loc.y, loc.z)) + SHIFT
            if name == "Read" and f < 26:
                # il grossit autour de son centre, entre les mains (et non depuis son dos)
                # (et, quand il dépasse un instant sa taille, depuis son bord bas :
                # il ne mord pas dans le ventre)
                c = Vector((COVER / 2, SPINE / 2 if ratio < 1 else 0, MID_Z))
                loc += rot @ Vector([c[i] * (NOMINAL[i] - scale[i]) for i in range(3)])
            put(ROOT, "scale", scale)
            put(ROOT, "location", loc)
            put(ROOT, "rotation_quaternion", rot)
            cover = (dp_of("livre_couv_G", "rotation_euler"), 1)
            if val[cover] < 0:
                val[cover] *= 0.35                                       # la main amortit le rebond de la couverture
            if name == "ReadLoop":
                for page, t0 in (("livre_page2_bout", TURNS[0]), ("livre_page1_bout", TURNS[1])):
                    val[(dp_of(page, "rotation_euler"), 1)] = curve(TIP, f - t0)
            # ── la queue (Read part de la pose de repos, puis rejoint le balancement)
            wag = lacet(get("Tail_master", "rotation_quaternion", 4)) - (LACET_AU_REPOS * (1 - rise(f, 0, 20)) if name == "Read" else 0)
            put("Tail", "rotation_quaternion", Quaternion((0, 0, 1), WAG * wag))
            for k, _, st in channels:
                st(val[k])
            root = pbs[ROOT]
            if ratio < 1 and f < 17:
                # pas encore à sa taille : les mains l'attendent à ses bords définitifs
                root.scale = NOMINAL
                root.location = loc - rot @ Vector([c[i] * (NOMINAL[i] - scale[i]) for i in range(3)])
            update()
            m = root.matrix.copy()
            sy = m.to_3x3().col[1].length
            y = GRIP_T * SPINE * NOMINAL.y / sy                          # la prise ne glisse pas pendant le « pop »
            # ── les mains sur les côtés du livre
            swivel = {}
            for s, side in ((1, "L"), (-1, "R")):
                target = grip(m @ Vector((p["edge"][s], y, 0)), s, p["gap"][s])
                if s > 0 and p["cover"] > 0:
                    # elle tient la couverture gauche : elle la suit quand elle rebondit
                    b = pbs["livre_couv_G"]
                    held = grip(b.matrix @ Vector((p["edge"][s], y, -MID_Z)), s, p["gap"][s], b.name)
                    loc_, rot_ = target.translation.lerp(held.translation, p["cover"]), target.to_quaternion().slerp(held.to_quaternion(), p["cover"])
                    target = rot_.to_matrix().to_4x4()
                    target.translation = loc_
                hand = pbs[f"hand_ik.{side}"]
                if p["hold"] < 1:
                    # depuis la pose de repos : trajet un peu écarté du ventre
                    a, b, t = hand.matrix.copy(), target, p["hold"]
                    mid = a.translation.lerp(b.translation, t) + Vector((s * 0.22, -0.05, 0)) * math.sin(math.pi * t)
                    target = a.to_quaternion().slerp(b.to_quaternion(), t).to_matrix().to_4x4()
                    target.translation = mid
                shoulder = pbs[f"DEF-upper_arm.{side}"].head
                reach = (target.translation - shoulder).length / ARM[side]
                if p["hold"] > 0.5:
                    rep["bras_max"] = max(rep["bras_max"], round(reach, 3))
                    if reach > REACH:
                        rep["trop_loin"].append(f"{side}{f}:{reach:.2f}")
                        target.translation = shoulder + (target.translation - shoulder).normalized() * ARM[side] * REACH
                hand.matrix = target
                # ── doigts et pouce
                for b, qf in FINGERS.items():
                    pb = pbs[f"{b}.{side}"]
                    closed = Quaternion().slerp(mirror(qf, s), 1 - 0.75 * p["open"][s])
                    pb.rotation_quaternion = pb.rotation_quaternion.slerp(closed, p["hold"])
                for i, b in enumerate(THUMB):
                    pb = pbs[f"{b}.{side}"]
                    th = blend_quats([(mirror(THUMBS[k][i], s), w) for k, w in p["thumb"][s].items() if w > 0])
                    pb.rotation_quaternion = pb.rotation_quaternion.slerp(th, p["hold"])
            update()
            for s, side in ((1, "L"), (-1, "R")):
                pbs[f"upper_arm_ik.{side}"].rotation_euler.y += elbow_swivel(side, s, p["wide"]) * p["hold"]
            update()
            for s, side in ((1, "L"), (-1, "R")):
                h, w = pbs[f"DEF-hand.{side}"], pbs[f"DEF-forearm.{side}"]
                if p["hold"] == 1:
                    bend = math.degrees((h.head - w.head).angle(h.y_axis))
                    if bend > rep["poignet_max"]:
                        rep["poignet_max"], rep["poignet_image"] = round(bend, 1), f"{side}{f}"
            # ── valeurs à écrire (rotations sans saut de signe)
            out = {}
            for dp, axes in TOUCHED:
                bone, attr = RX_ATTR.match(dp).groups()
                if bone.startswith("livre"):
                    out.update({(dp, i): val[(dp, i)] for i in axes})
                    continue
                v = list(getattr(pbs[bone], attr))
                if attr == "rotation_quaternion":
                    if bone in last and sum(x * y_ for x, y_ in zip(v, last[bone])) < 0:
                        v = [-x for x in v]
                    last[bone] = v
                out.update({(dp, i): v[i] for i in axes})
            for k, v in out.items():
                keys[name].setdefault(k, []).append((f, v))
        report[name] = rep
finally:
    ad.action, ad.use_nla = saved[0], saved[2]
    if saved[0]:
        ad.action_slot = saved[1]
    scene.frame_set(saved[3])

# ── Écriture : une clé par image sur la plage exportée ───────────────────────
if not RESTORE:
    for name, (f0, f1) in ACTIONS.items():
        cb = channelbag(bpy.data.actions[name])
        for (dp, i), pts in keys[name].items():
            fc = cb.fcurves.find(dp, index=i)
            if fc is None:
                fc = cb.fcurves.new(dp, index=i)
                bone = RX_ATTR.match(dp).group(1)
                fc.group = cb.groups.get(bone) or cb.groups.new(bone)
            for kp in [kp for kp in fc.keyframe_points if f0 - 0.5 <= kp.co[0] <= f1 + 0.5][::-1]:
                fc.keyframe_points.remove(kp)
            for f, v in pts:
                fc.keyframe_points.insert(f, v, options={"FAST"}).interpolation = "LINEAR"
            fc.update()
    rl = keys["ReadLoop"]
    report["raccord_boucle"] = round(max(abs(p[0][1] - p[-1][1]) for p in rl.values()), 4)
    report["raccord_read_readloop"] = round(max(abs(keys["Read"][k][-1][1] - rl[k][0][1]) for k in rl), 4)
result = {"restored": list(ACTIONS)} if RESTORE else report
