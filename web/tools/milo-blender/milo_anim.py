"""Outils communs aux animations de Milo (Blender) : poses de main, bras, contacts.

Idée générale : une animation est une suite de POSES CLÉS, et rien ne bouge sans
raison entre elles. Les doigts, surtout : ils ont une pose par geste (main au
repos, paume offerte, poing…) et ne changent que quand le geste change.

Repère du rig : Milo regarde -Y, sa gauche est +X, Z en haut. Toutes les poses
sont décrites pour le côté GAUCHE ; le droit est son miroir (x → -x).

  bras(...)    une pose de bras : poignet, direction des doigts, de la paume et
               du coude, dans le repère d'une partie du corps qu'elle suit
               (buste, tête, bassin, racine) ;
  MAINS[...]   une pose de main : flexion et écart de chaque phalange (degrés) ;
  courbe(...)  passage d'une valeur clé à l'autre, sans dépassement : elle
               ralentit aux extrêmes et file entre deux (comme les poignées
               « auto-limitées » de Blender).
"""
import bpy, math, re, io, json, base64
import numpy as np
from mathutils import Vector, Matrix, Quaternion, Euler
from mathutils.bvhtree import BVHTree
from bpy_extras import anim_utils

rig = bpy.data.objects["rig"]
ad = rig.animation_data
pbs = rig.pose.bones
bones = rig.data.bones
scene = bpy.context.scene
UP = Vector((0, 0, 1))
SIDES = (("L", 1), ("R", -1))
REACH = 0.985           # extension maximale d'un bras (au-delà, l'IK l'étire)
POIGNET = 62.0          # au-delà (degrés), la butée du poignet commence
ARM = {s: sum(bones[f"DEF-{b}.{s}{k}"].length for b in ("upper_arm", "forearm") for k in ("", ".001")) for s in "LR"}


# ── Le temps ─────────────────────────────────────────────────────────────────
def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def rise(f, a, b):
    """0 avant a, 1 après b"""
    return float(f >= b) if b <= a else smooth((f - a) / (b - a))


def window(f, a, b, c, d):
    """0 → 1 entre a et b, tenu jusqu'à c, 1 → 0 entre c et d"""
    return rise(f, a, b) * (1 - rise(f, c, d))


def bump(f, a, b):
    """Une bosse entre a et b"""
    return math.sin(math.pi * (f - a) / (b - a)) ** 2 if a < f < b else 0.0


def _slopes(ts, vs):
    """Pentes d'une cubique monotone (Fritsch-Carlson) : nulles aux extrêmes"""
    n = len(ts)
    h = np.diff(ts)
    d = np.diff(vs, axis=0) / h[:, None]
    m = np.zeros_like(vs)
    for i in range(1, n - 1):
        a, b = d[i - 1], d[i]
        w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
        with np.errstate(divide="ignore", invalid="ignore"):
            hm = (w1 + w2) / (w1 / a + w2 / b)
        m[i] = np.where(a * b > 0, hm, 0.0)
    return m


def courbe(f, keys):
    """Valeur à l'image f d'une suite de clés [(image, valeur ou vecteur), …]"""
    ts = np.array([k[0] for k in keys], float)
    vs = np.array([np.atleast_1d(np.asarray(k[1], float)) for k in keys])
    scalar = np.ndim(keys[0][1]) == 0
    if f <= ts[0]:
        out = vs[0]
    elif f >= ts[-1]:
        out = vs[-1]
    else:
        m = _slopes(ts, vs)
        i = int(np.searchsorted(ts, f, side="right") - 1)
        h = ts[i + 1] - ts[i]
        t = (f - ts[i]) / h
        t2, t3 = t * t, t * t * t
        out = ((2 * t3 - 3 * t2 + 1) * vs[i] + (t3 - 2 * t2 + t) * h * m[i]
               + (-2 * t3 + 3 * t2) * vs[i + 1] + (t3 - t2) * h * m[i + 1])
    return float(out[0]) if scalar else out


def ressort(cible, raideur=0.16, frein=0.62, boucle=False):
    """Une chose souple (oreille, queue) qui suit `cible` (liste, une valeur par
    image) avec du retard et un petit rebond. En boucle : le mouvement est
    établi avant la première image, donc sans raccord."""
    n = len(cible)
    x, v = cible[0], 0.0 * cible[0]
    tours = 4 if boucle else 1
    out = [x] * n
    for k in range(tours):
        for i in range(n - 1 if boucle else n):
            v = (v + (cible[i] - x) * raideur) * frein
            x = x + v
            out[i] = x
        if boucle:
            out[n - 1] = None
    if boucle:
        out[n - 1] = out[0]
    return out


# ── Les mains ────────────────────────────────────────────────────────────────
# doigts : (flexions des 3 phalanges, écart, vrille) ; pouce : 3 vecteurs rotation.
# Degrés, main gauche. Écart > 0 : vers le pouce.
FINGERS = ("f_index", "f_middle", "f_ring")
PHALANGES = [f"{f}.0{j}" for f in (*FINGERS, "thumb") for j in (1, 2, 3)]
MAINS = {}


def main(nom, index, majeur, annulaire, pouce):
    pose = {}
    for f, (flex, ecart, vrille) in zip(FINGERS, (index, majeur, annulaire)):
        q = Quaternion((0, 0, 1), math.radians(ecart)) @ Quaternion((0, 1, 0), math.radians(vrille))
        pose[f"{f}.01"] = q @ Quaternion((1, 0, 0), math.radians(flex[0]))
        pose[f"{f}.02"] = Quaternion((1, 0, 0), math.radians(flex[1]))
        pose[f"{f}.03"] = Quaternion((1, 0, 0), math.radians(flex[2]))
    for j, v in enumerate(pouce):
        v = Vector(v)
        a = v.length
        pose[f"thumb.0{j + 1}"] = Quaternion(v / a, math.radians(a)) if a > 1e-6 else Quaternion()
    MAINS[nom] = pose
    return pose


# Fléchies, ouvertes… mais jamais à l'envers : aucune phalange ne part en arrière.
# (Le pouce du poing, de l'index et de la pince est calculé pour se poser sur les
# autres doigts sans les traverser.)
main("repos", ((7, 15, 10), 1, 0), ((10, 18, 12), 0, 0), ((14, 22, 14), -1, 0), ((2, 0, -32), (8, 0, 0), (10, 0, 0)))
main("ouverte", ((-3, 5, 4), 6, 0), ((-2, 5, 4), 0, 0), ((-1, 6, 5), -7, 0), ((-6, 0, 4), (2, 0, 0), (4, 0, 0)))
main("offerte", ((6, 12, 8), 4, 0), ((10, 16, 10), 0, 0), ((14, 20, 12), -4, 0), ((-4, 0, 2), (6, 0, 0), (8, 0, 0)))
main("douce", ((12, 14, 9), 0, 0), ((14, 16, 10), 0, 0), ((16, 18, 11), 0, 0), ((2, 0, -10), (8, 0, 0), (8, 0, 0)))
main("jointe", ((3, 8, 6), -12, 0), ((3, 8, 6), 0, 0), ((4, 9, 6), 12, 0), ((-4, 0, -26), (4, 0, 0), (4, 0, 0)))
main("poing", ((66, 94, 46), -3, 0), ((69, 95, 46), 0, 0), ((72, 95, 46), 3, 0), ((38, 26.6, -44.1), (7.3, -0.9, -22.1), (5.6, 2.9, -41.7)))
main("pouce", ((66, 94, 46), -3, 0), ((69, 95, 46), 0, 0), ((72, 95, 46), 3, 0), ((-10, 0, 32), (-4, 0, 0), (-6, 0, 0)))
main("index", ((-2, 5, 4), 2, 0), ((69, 95, 46), 0, 0), ((72, 95, 46), 3, 0), ((35, 20.4, -55.5), (8, -2.4, -15.5), (-1, 4.7, -36.7)))
# la craie du tableau, serrée entre le pouce, l'index et le majeur (place de la craie : CRAIE, plus bas)
main("craie", ((18, 26, 9), 2, 0), ((39, 54, 34), 0, 0), ((52, 62, 34), -2, 0), ((8.7, 45, -37.4), (10.1, 0, 3.5), (31.2, 0, 0.3)))
main("pince", ((38, 36, 20), 4, 0), ((32, 38, 22), 0, 0), ((38, 44, 26), -2, 0), ((-6.4, 27.9, -51.1), (34.2, 0, 7.1), (36.2, 0, 2.2)))


def melange_mains(parts):
    """Mélange pondéré de poses de main : [(nom, poids), …]"""
    out = {}
    parts = [(MAINS[n] if isinstance(n, str) else n, w) for n, w in parts if w > 1e-6]
    for b in PHALANGES:
        ref = parts[0][0][b]
        q = [0.0] * 4
        for p, w in parts:
            c = p[b]
            sg = 1 if ref.dot(c) >= 0 else -1
            for i in range(4):
                q[i] += w * sg * c[i]
        q = Quaternion(q)
        q.normalize()
        out[b] = q
    return out


def doigts(f, suite, decalage=0.8):
    """Pose des doigts à l'image f. `suite` = [("repos",), (a, b, "poing"), …] :
    entre les images a et b, la main passe à la pose donnée ; sinon elle ne
    bouge pas. L'annulaire part en premier, l'index puis le pouce suivent."""
    out = {}
    retard = {"f_ring": 0.0, "f_middle": 0.5, "f_index": 1.0, "thumb": 1.0}
    for b in PHALANGES:
        d = retard[b.split(".")[0]] * decalage
        q = MAINS[suite[0][0]][b].copy()
        for a, z, nom in suite[1:]:
            t = rise(f, a + d, z + d)
            if t > 0:
                c = MAINS[nom][b]
                q = q.slerp(c if q.dot(c) >= 0 else -c, t)
        out[b] = q
    return out


def miroir(q, s):
    return q.copy() if s > 0 else Quaternion((q[0], q[1], -q[2], -q[3]))


def poser_doigts(side, pose):
    s = 1 if side == "L" else -1
    for b, q in pose.items():
        pbs[f"{b}.{side}"].rotation_quaternion = miroir(q, s)


# ── Les bras ─────────────────────────────────────────────────────────────────
# repère suivi par une pose de bras : l'os du corps qui l'emmène
SUIVI = {"buste": "DEF-spine.003", "ventre": "DEF-spine.001", "bassin": "DEF-spine", "tete": "DEF-head", "racine": "root"}
REPOS = {}              # matrices de ces os dans la pose de référence (attente, image 0)


def bras(poignet, doigts, paume, coude=(0.5, 0.25, -1.0), suit="buste"):
    """Une pose de bras (côté gauche), donnée dans le monde pour un Milo au repos"""
    return {"p": Vector(poignet), "y": Vector(doigts).normalized(), "z": Vector(paume).normalized(),
            "e": Vector(coude).normalized(), "suit": suit}


def _miroir_v(v, s):
    return Vector((v.x * s, v.y, v.z))


def repere(suit):
    if suit == "monde":                                      # une pose qui ne suit rien : la craie sur le tableau
        return Matrix.Identity(4)
    return pbs[SUIVI[suit]].matrix @ REPOS[suit].inverted()


def dans_le_monde(pose, s):
    """(poignet, doigts, paume, coude) d'une pose pour le côté s, corps à l'image en cours"""
    m = repere(pose["suit"])
    r = m.to_3x3().normalized()
    return (m @ _miroir_v(pose["p"], s), r @ _miroir_v(pose["y"], s), r @ _miroir_v(pose["z"], s), r @ _miroir_v(pose["e"], s))


def matrice_main(p, y, z):
    y = y.normalized()
    z = (z - y * z.dot(y)).normalized()
    m = Matrix((y.cross(z), y, z)).transposed().to_4x4()
    m.translation = p
    return m


def suivre(f, side, cles):
    """Bras à l'image f, entre ses poses clés [(image, pose), …]. Le poignet
    décrit des arcs autour de l'épaule, il ne coupe pas tout droit."""
    s = 1 if side == "L" else -1
    sh = pbs[f"DEF-upper_arm.{side}"].head.copy()
    ks = [k for k in cles]
    # clés utiles autour de f (la cubique n'en regarde que quatre)
    i = max(0, sum(1 for k in ks if k[0] <= f) - 1)
    lo, hi = max(0, i - 1), min(len(ks), i + 3)
    pts, ref = [], None
    for t, pose in ks[lo:hi]:
        p, y, z, e = dans_le_monde(pose, s)
        rel = p - sh
        q = matrice_main(p, y, z).to_quaternion()
        if ref is not None and ref.dot(q) < 0:
            q = -q
        ref = q
        pts.append((t, [*rel.normalized(), rel.length, *q, *e]))
    v = courbe(f, pts) if len(pts) > 1 else np.array(pts[0][1])
    d = Vector(v[:3]).normalized()
    q = Quaternion(v[4:8])
    q.normalize()
    m = q.to_matrix().to_4x4()
    m.translation = sh + d * float(v[3])
    return m, Vector(v[8:11]).normalized()


def torsion_coude(side, coude):
    """Correction de upper_arm_ik (torsion) qui met le coude dans cette direction"""
    p0, e, w = pbs[f"DEF-upper_arm.{side}"].head, pbs[f"DEF-forearm.{side}"].head, pbs[f"DEF-hand.{side}"].head
    ax = (w - p0).normalized()
    side_v = ax.cross(Vector((0, 0, -1)))
    if side_v.length < 1e-4:
        side_v = Vector((1, 0, 0))
    side_v.normalize()
    down = side_v.cross(ax)
    ang = lambda v: math.atan2(v.dot(side_v), v.dot(down))
    d = ang(coude) - ang(e - p0)
    return (d + math.pi) % (2 * math.pi) - math.pi


def poser_bras(cibles):
    """Place les deux bras : {"L": (matrice de la main, direction du coude), …}.
    Renvoie l'extension demandée (1 = bras tendu)."""
    ext = {}
    for side, (m, _) in cibles.items():
        sh = pbs[f"DEF-upper_arm.{side}"].head
        v = m.translation - sh
        ext[side] = v.length / ARM[side]
        # butée douce : au-delà de 94 %, le bras se tend de moins en moins
        x = ext[side]
        if x > 0.94:
            x = 0.94 + (REACH - 0.94) * (1 - math.exp(-(x - 0.94) / (REACH - 0.94)))
            m = m.copy()
            m.translation = sh + v.normalized() * ARM[side] * x
        pbs[f"hand_ik.{side}"].matrix = m
    bpy.context.view_layer.update()
    for _ in range(2):
        for side, (_, coude) in cibles.items():
            pbs[f"upper_arm_ik.{side}"].rotation_euler[1] += torsion_coude(side, coude)
        bpy.context.view_layer.update()
    # butée douce du poignet : au-delà de 62°, la main se redresse vers l'avant-bras
    for side in cibles:
        h = pbs[f"DEF-hand.{side}"]
        av, y = (h.head - pbs[f"DEF-forearm.{side}.001"].head).normalized(), h.y_axis.copy()
        a = math.degrees(av.angle(y))
        if a > POIGNET:
            juste = POIGNET + 14 * (1 - math.exp(-(a - POIGNET) / 14))
            q = Quaternion(y.cross(av).normalized(), math.radians(a - juste))
            m = pbs[f"hand_ik.{side}"].matrix.copy()
            n = (q.to_matrix() @ m.to_3x3()).to_4x4()
            n.translation = m.translation
            pbs[f"hand_ik.{side}"].matrix = n
            bpy.context.view_layer.update()
    return ext


def epaule(side, hausse=0.0, avance=0.0):
    """Épaule : haussée et avancée (degrés)"""
    s = 1 if side == "L" else -1
    pb = pbs[f"shoulder.{side}"]
    pb.rotation_euler = Euler((math.radians(hausse), 0, math.radians(-avance) * s), pb.rotation_mode)


# ── Lecture et écriture des actions ──────────────────────────────────────────
RX_ATTR = re.compile(r'^pose\.bones\["(.+?)"\]\.(\w+)$')
RX_PROP = re.compile(r'^pose\.bones\["(.+?)"\]\["(.+?)"\]$')


def sac(nom):
    a = bpy.data.actions[nom]
    return anim_utils.action_get_channelbag_for_slot(a, a.slots[0])


def ecrire_valeur(dp, i, v):
    m = RX_ATTR.match(dp)
    if m:
        if m.group(1) in pbs:
            getattr(pbs[m.group(1)], m.group(2))[i] = v
        return
    m = RX_PROP.match(dp)
    if m and m.group(1) in pbs:
        pb, k = pbs[m.group(1)], m.group(2)
        cur = pb[k]
        pb[k] = bool(round(v)) if isinstance(cur, bool) else int(round(v)) if isinstance(cur, int) else float(v)


def canal(os_, attr):
    return f'pose.bones["{os_}"].{attr}'


def prop(os_, nom):
    return f'pose.bones["{os_}"]["{nom}"]'


# ── Le corps de Milo (contacts) ──────────────────────────────────────────────
class Corps:
    """Milo tel qu'il est à l'image en cours : ses mains, et le reste de son corps"""
    _init = False

    @classmethod
    def preparer(cls):
        if cls._init:
            return
        cls.milo, cls.torse = bpy.data.objects["Milo"], bpy.data.objects["Milo_torse"]

        def dominant(o):
            gn = [g.name for g in o.vertex_groups]
            return np.array([gn[max(v.groups, key=lambda g: g.weight).group] if v.groups else "" for v in o.data.vertices])
        cls.dom = dominant(cls.milo)
        dt = dominant(cls.torse)
        sw = lambda a, *p: np.array([x.startswith(p) for x in a])
        bras_ = sw(cls.dom, "DEF-hand", "DEF-forearm", "DEF-upper_arm", "f_", "thumb", "DEF-shoulder")
        cote = {s: np.array([x.endswith((f".{s}", f".{s}.001")) for x in cls.dom]) for s in "LR"}
        cls.main = {s: np.where(sw(cls.dom, "DEF-hand", "f_", "thumb") & cote[s])[0] for s in "LR"}
        cls.avant_bras = {s: np.where(sw(cls.dom, "DEF-forearm") & cote[s])[0] for s in "LR"}
        cls.phal = {b: np.where(cls.dom == b)[0] for b in {x for x in cls.dom if x.startswith(("f_", "thumb"))}}
        cls.paume = {s: np.where(cls.dom == f"DEF-hand.{s}")[0] for s in "LR"}
        cls.faces = [tuple(p.vertices) for p in cls.milo.data.polygons if not any(bras_[i] for i in p.vertices)]
        tb = sw(dt, "DEF-upper_arm", "DEF-forearm")
        cls.faces_t = [tuple(p.vertices) for p in cls.torse.data.polygons if not any(tb[i] for i in p.vertices)]
        cls.faces_main = {s: [tuple(p.vertices) for p in cls.milo.data.polygons if all(i in set_ for i in p.vertices)]
                          for s, set_ in ((s, set(cls.main[s].tolist())) for s in "LR")}
        cls._init = True

    def __init__(self):
        self.preparer()
        dg = bpy.context.evaluated_depsgraph_get()
        self.v = self._sommets(self.milo, dg)
        self.vt = self._sommets(self.torse, dg)
        self._bvh = None

    @staticmethod
    def _sommets(o, dg):
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        a = np.empty(len(me.vertices) * 3, dtype=np.float32)
        me.vertices.foreach_get("co", a)
        ev.to_mesh_clear()
        m = np.array(o.matrix_world)
        return a.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]

    @property
    def bvh(self):
        if self._bvh is None:
            n = len(self.v)
            self._bvh = BVHTree.FromPolygons([Vector(p) for p in np.r_[self.v, self.vt]],
                                             self.faces + [tuple(i + n for i in t) for t in self.faces_t])
        return self._bvh

    def bvh_main(self, side):
        return BVHTree.FromPolygons([Vector(p) for p in self.v], self.faces_main[side])


def ecart(bvh, pts, lim=3.0):
    """Distance signée la plus petite entre des points et une surface (< 0 : dedans)"""
    best, ou = 9.0, None
    for q in pts:
        q = Vector(q)
        loc, nor, _, d = bvh.find_nearest(q, lim)
        if loc is None:
            continue
        if (q - loc).dot(nor) < 0:
            d = -d
        if d < best:
            best, ou = d, q
    return best, ou


# ── Les animations d'origine ─────────────────────────────────────────────────
# Gardées dans le .blend (texte « Milo_animations_origine ») avant la première
# reprise : relancer un script repart toujours d'elles.
SAUVE = "Milo_animations_origine"
_origine = {}


def origine():
    """{animation: {(canal, axe): valeurs image par image}}, avant toute reprise"""
    if _origine:
        return _origine
    txt = bpy.data.texts.get(SAUVE)
    if txt is None:
        tab, cles = {}, {}
        for a in bpy.data.actions:
            cb, fin = sac(a.name), int(a.frame_range[1])
            cles[a.name] = [(fc.data_path, fc.array_index) for fc in cb.fcurves]
            tab["v_" + a.name] = np.array([[fc.evaluate(f) for f in range(fin + 1)] for fc in cb.fcurves], dtype=np.float32)
        buf = io.BytesIO()
        np.savez_compressed(buf, cles=json.dumps(cles), **tab)
        b = base64.b64encode(buf.getvalue()).decode()
        txt = bpy.data.texts.new(SAUVE)
        txt.write("\n".join(b[i:i + 120] for i in range(0, len(b), 120)))
        txt.use_fake_user = True
    z = np.load(io.BytesIO(base64.b64decode(txt.as_string().replace("\n", ""))))
    for nom, ks in json.loads(str(z["cles"])).items():
        v = z["v_" + nom]
        _origine[nom] = {(dp, i): v[j] for j, (dp, i) in enumerate(ks)}
    return _origine


# ── Le corps : des pistes nommées, en écart à la pose de repos ───────────────
# Degrés et unités du rig. Gauche/droite : celles de Milo.
ROT = {
    "corps.penche": ("torso", 0, 1), "corps.incline": ("torso", 1, 1), "corps.tourne": ("torso", 2, 1),        # + : en avant, vers sa gauche, vers sa gauche
    "bassin.penche": ("hips", 0, 1), "bassin.incline": ("hips", 1, 1), "bassin.tourne": ("hips", 2, 1),
    "buste.penche": ("chest", 0, 1), "buste.incline": ("chest", 1, 1), "buste.tourne": ("chest", 2, 1),
    "tete.baisse": ("head", 0, 1), "tete.tourne": ("head", 1, 1), "tete.penche": ("head", 2, -1),              # + : en bas, vers sa gauche, vers sa gauche
    "oreille_G.avant": ("Ear.L", 0, 1), "oreille_D.avant": ("Ear.R", 0, 1), "oreille_G.ecart": ("Ear.L", 2, -1), "oreille_D.ecart": ("Ear.R", 2, 1),
    "queue.leve": ("Tail_master", 0, 1), "pied_G.pointe": ("foot_ik.L", 0, 1), "pied_D.pointe": ("foot_ik.R", 0, 1),
    "pied_G.tourne": ("foot_ik.L", 2, 1), "pied_D.tourne": ("foot_ik.R", 2, 1),
}
LOC = {f"{n}.{a}": (o, i) for n, o in (("corps", "torso"), ("regard", "yeux"), ("sourcil_G", "sourcil.L"), ("sourcil_D", "sourcil.R"),
                                         ("pied_G", "foot_ik.L"), ("pied_D", "foot_ik.R"), ("racine", "root")) for i, a in enumerate("xyz")}
YEUX = {"cligne": "clignement", "clin_D": "clin_oeil_D", "clin_G": "clin_oeil_G", "lourdes": "paupieres_lourdes", "plisser": "plisser", "colere": "colere"}
DEUX = {"oreilles.avant": ("oreille_G.avant", "oreille_D.avant"), "oreilles.ecart": ("oreille_G.ecart", "oreille_D.ecart"),
        "sourcils.z": ("sourcil_G.z", "sourcil_D.z"), "epaules.hausse": ("epaule_G.hausse", "epaule_D.hausse"),
        "epaules.avance": ("epaule_G.avance", "epaule_D.avance"), "sourcils.triste": ("sourcil_G.triste", "sourcil_D.triste")}
QUEUE = (("Tail", 1.0), ("Tail.001", 0.85), ("Tail.002", 0.75), ("Tail.003", 0.65))
AUTRES = ("queue.cote", "epaule_G.hausse", "epaule_D.hausse", "epaule_G.avance", "epaule_D.avance", "sourcil_G.triste", "sourcil_D.triste")


def valeurs(piste, n):
    """Une piste (clés, fonction de l'image ou nombre) → une valeur par image"""
    if callable(piste):
        return np.array([float(piste(f)) for f in range(n + 1)])
    if isinstance(piste, (int, float)):
        return np.full(n + 1, float(piste))
    return np.array([courbe(f, piste) for f in range(n + 1)])


def etaler(pistes, n):
    out = {}
    for nom, p in pistes.items():
        v = valeurs(p, n) if not isinstance(p, np.ndarray) else p
        for k in DEUX.get(nom, (nom,)):
            assert k in ROT or k in LOC or k in YEUX or k in AUTRES, f"piste inconnue : {k}"
            out[k] = out.get(k, 0) + v
    return out


def somme(*pistes):
    """Superpose plusieurs pistes (clés ou fonctions)"""
    return lambda f: sum(p(f) if callable(p) else p if isinstance(p, (int, float)) else courbe(f, p) for p in pistes)


def clignements(*images, dur=6):
    """Battements de paupières : fermer vite, rouvrir un peu moins vite"""
    def g(f):
        return max([courbe(f, [(i, 0), (i + 2, 1), (i + 3, 1), (i + dur, 0)]) for i in images] or [0])
    return g


def respire(f, periode, ampl=1.0):
    """Respiration : nulle, et immobile, au début de chaque cycle"""
    return ampl * (1 - math.cos(2 * math.pi * f / periode)) / 2


def souplesse(p, n, boucle, gains):
    """Oreilles et queue traînent derrière le corps, puis se remettent en place"""
    zero = np.zeros(n + 1)
    g = lambda k: p.get(k, zero)

    def retard(s, raideur, frein):
        return np.array(ressort(list(s), raideur, frein, boucle)) - s
    if gains.get("oreilles", 1):
        k = gains.get("oreilles", 1)
        hoche = 0.45 * retard(g("tete.baisse"), 0.2, 0.72) + 34 * retard(g("corps.z"), 0.2, 0.72)
        vire = 0.35 * retard(g("tete.tourne"), 0.2, 0.72)
        roule = 0.40 * retard(g("tete.penche"), 0.2, 0.72)
        for c, s in (("G", 1), ("D", -1)):
            p[f"oreille_{c}.avant"] = g(f"oreille_{c}.avant") + np.clip(k * (hoche - s * vire), -26, 20)
            p[f"oreille_{c}.ecart"] = g(f"oreille_{c}.ecart") + np.clip(k * s * roule, -12, 12)
    if gains.get("queue", 1):
        k = gains.get("queue", 1)
        lacet = g("corps.tourne") + g("bassin.tourne")
        p["queue.cote"] = g("queue.cote") + np.clip(k * (0.7 * retard(lacet, 0.12, 0.8) - 60 * retard(g("corps.x"), 0.12, 0.8)), -22, 22)
        p["queue.leve"] = g("queue.leve") + np.clip(k * 34 * retard(g("corps.z"), 0.14, 0.76), -20, 20)
    return p


def poser_corps(p, f, n, boucle):
    """Ajoute les pistes à la pose en place (os déjà à leurs valeurs de base)"""
    rots = {}
    for k, v in p.items():
        x = float(v[f])
        if k in ROT:
            o, i, sg = ROT[k]
            rots.setdefault(o, [0.0, 0.0, 0.0])[i] += sg * x
        elif k in LOC:
            o, i = LOC[k]
            pbs[o].location[i] += x
        elif k in YEUX:
            pbs["yeux"][YEUX[k]] = max(-1.0 if k == "colere" else 0.0, min(1.0, float(pbs["yeux"][YEUX[k]]) + x))      # colere < 0 : triste
        elif k.endswith(".triste"):
            sg = 1 if k.startswith("sourcil_G") else -1
            pbs["sourcil.L" if sg > 0 else "sourcil.R"].rotation_euler[1] += math.radians(x) * sg
        elif k.startswith("epaule"):
            c, quoi = k.split(".")
            sg, pb = (1, pbs["shoulder.L"]) if c == "epaule_G" else (-1, pbs["shoulder.R"])
            if quoi == "hausse":
                pb.rotation_euler[0] += math.radians(x)
            else:
                pb.rotation_euler[2] -= math.radians(x) * sg
    for o, (x, y, z) in rots.items():
        qx, qy, qz = (Quaternion(a, math.radians(v)) for a, v in (((1, 0, 0), x), ((0, 1, 0), y), ((0, 0, 1), z)))
        d = qy @ qx @ qz if o == "head" else qz @ qx @ qy
        pbs[o].rotation_quaternion = pbs[o].rotation_quaternion @ d
    if "queue.cote" in p:
        v = p["queue.cote"]
        for j, (o, k) in enumerate(QUEUE):
            # chaque tronçon suit le précédent : elle ondule (et tous se posent ensemble à la fin)
            g = (f - 2 * j) % n if boucle else max(0, round(f - 2 * j * (1 - rise(f, n - 10, n))))
            pbs[o].rotation_quaternion = pbs[o].rotation_quaternion @ Quaternion((0, 0, 1), math.radians(k * float(v[g])))


# ── Fabriquer une animation ──────────────────────────────────────────────────
CORPS_OS = ("torso", "hips", "chest", "head", "Ear.L", "Ear.R", "Tail_master", "Tail", "Tail.001", "Tail.002", "Tail.003",
            "yeux", "sourcil.L", "sourcil.R", "shoulder.L", "shoulder.R", "foot_ik.L", "foot_ik.R")
# mains le long du corps, coudes souples, paumes vers les cuisses
POSE_REPOS = bras((1.40, -0.27, 2.28), (0.19, -0.11, -0.97), (-0.92, 0.33, -0.16), (0.65, 0.75, -0.2))
_base = {}


def pose_de_base():
    """Valeurs de tous les canaux dans la pose de repos (attente, image 0, bras refaits)"""
    if not _base:
        _base.update({k: float(v[0]) for k, v in origine()["Idle"].items()})
    return _base


class _Atelier:
    """Rig détaché de ses animations, maillages masqués (calcul rapide) ; tout est remis en place à la fin"""

    def __init__(self, maillages=False):
        self.maillages = maillages

    def __enter__(self):
        self.etat = (ad.action, ad.action_slot, ad.use_nla, scene.frame_current)
        self.caches = []
        if not self.maillages:
            for o in bpy.data.objects:
                if o.type == "MESH" and not o.name.startswith("WGT") and not o.hide_get():
                    self.caches.append(o)
                    o.hide_set(True)
        ad.use_nla = False
        ad.action = None
        appliquer(pose_de_base())
        bpy.context.view_layer.update()
        REPOS.clear()
        for k, b in SUIVI.items():
            REPOS[k] = pbs[b].matrix.copy()
        return self

    def __exit__(self, *_):
        for o in self.caches:
            o.hide_set(False)
        ad.action, ad.use_nla = self.etat[0], self.etat[2]
        if self.etat[0]:
            ad.action_slot = self.etat[1]
        scene.frame_set(self.etat[3])
        return False


def appliquer(vals):
    for (dp, i), v in vals.items():
        ecrire_valeur(dp, i, v)


BRAS_CANAUX = [(o, a, n) for s in "LR" for o, a, n in ((f"hand_ik.{s}", "location", 3), (f"hand_ik.{s}", "rotation_quaternion", 4), (f"upper_arm_ik.{s}", "rotation_euler", 3))]
DOIGTS_CANAUX = [(f"{b}.{s}", "rotation_quaternion", 4) for s in "LR" for b in PHALANGES]


def _ecarter(cles, fin, boucle, au_repos=True, pas=2):
    """De combien écarter chaque main du corps, image par image, pour qu'une main
    qui pend n'entre pas dans la hanche quand le corps bouge. Lissé : la main
    s'écarte avant, et revient après."""
    besoin = {s: np.zeros(fin + 1) for s in "LR"}
    fs = sorted({*range(0, fin + 1, pas), fin})
    with _Atelier(maillages=True):
        lu = {s: [] for s in "LR"}
        for f in fs:
            for (dp, i), v in cles.items():
                if i is None:
                    ecrire_valeur(dp, 0, v[f])
                else:
                    ecrire_valeur(dp, i, v[f])
            bpy.context.view_layer.update()
            c = Corps()
            hanches = repere("bassin")
            for s, sg in SIDES:
                u = hanches.to_3x3().normalized() @ Vector((sg, 0, 0))
                pire = 0.0
                h = hanches.inverted() @ pbs[f"DEF-hand.{s}"].head
                if abs(h.x) > 0.95 and h.z < 3.0:            # une main qui pend sur le côté
                    for q in c.v[c.main[s][::4]]:
                        loc, nor, _, d = c.bvh.find_nearest(Vector(q), 0.4)
                        if loc is not None and (Vector(q) - loc).dot(nor) < 0:
                            pire = max(pire, d / max(0.5, nor.dot(u)))
                lu[s].append(max(0.0, pire - 0.008))
    for s in "LR":
        r = np.interp(np.arange(fin + 1), fs, lu[s])
        if r.max() <= 0:
            continue
        n = fin if boucle else fin + 1
        prend = (lambda i: r[i % n]) if boucle else (lambda i: r[min(max(i, 0), fin)])
        large = np.array([max(prend(f + k) for k in range(-6, 7)) for f in range(fin + 1)])
        prend2 = (lambda i: large[i % n]) if boucle else (lambda i: large[min(max(i, 0), fin)])
        w = np.exp(-(np.arange(-9, 10) / 4.0) ** 2)
        w /= w.sum()
        doux = np.array([sum(w[k + 9] * prend2(f + k) for k in range(-9, 10)) for f in range(fin + 1)])
        besoin[s] = doux * np.array([rise(f, 0, 6) * (1 - rise(f, fin - 6, fin)) if au_repos else 1.0 for f in range(fin + 1)])
    return besoin


def fabriquer(nom, fin, pistes=None, bras_=None, mains_=None, boucle=False, depuis="repos", gains=None, traine=1.5, retouche=None, sortie=0, ecarter=True):
    """Refait l'animation `nom` (0 → fin).

    pistes   le corps, en écart à la base ;
    bras_    {"L": [(image, pose), …], "R": …} ; None : on garde le bras d'origine ;
    mains_   {"L": [("repos",), (a, b, "poing"), …], …} ; None : doigts d'origine ;
    depuis   base du corps : "repos" (pose de repos) ou "origine" (l'ancienne animation) ;
    gains    souplesse des oreilles et de la queue (0 : aucune) ;
    traine   retard du poignet sur le bras, en images ;
    sortie   nombre d'images, à la fin, où oreilles et queue s'arrêtent (retour exact au repos) ;
    ecarter  une main qui pend s'écarte si la hanche vient vers elle."""
    base, orig = pose_de_base(), origine()[nom]
    p = etaler(pistes or {}, fin)
    p = souplesse(p, fin, boucle, gains or {})
    if sortie:
        for k in ("oreille_G.avant", "oreille_D.avant", "oreille_G.ecart", "oreille_D.ecart", "queue.cote", "queue.leve"):
            if k in p:                                        # en boucle, le bout de la queue lit 6 images plus tôt : elle s'arrête avant
                z = fin - 6 if boucle and k == "queue.cote" else fin - 1
                p[k] = p[k] * np.array([(1 - rise(f, fin - sortie, z)) * (rise(f, 0, 10) if boucle else 1) for f in range(fin + 1)])
    bras_, mains_ = bras_ or {}, mains_ or {}
    lus = []
    for o in CORPS_OS:
        quat = pbs[o].rotation_mode == "QUATERNION"
        lus += [(o, "location", 3), (o, "rotation_quaternion" if quat else "rotation_euler", 4 if quat else 3)]
    if any(k.startswith("racine") for k in p):
        lus += [("root", "location", 3)]
    lus += BRAS_CANAUX + DOIGTS_CANAUX

    def valeurs_de_base(f):
        vals = dict(base)
        if depuis == "origine":
            vals.update({k: float(v[min(f, len(v) - 1)]) for k, v in orig.items()})
            return vals
        for s in "LR":                                        # bras ou doigts gardés tels quels
            garde = [c for c in BRAS_CANAUX if c[0].endswith("." + s)] if bras_.get(s) is None else []
            garde += [c for c in DOIGTS_CANAUX if c[0].endswith("." + s)] if mains_.get(s) is None else []
            for o, a, n in garde:
                for i in range(n):
                    k = (canal(o, a), i)
                    if k in orig:
                        vals[k] = float(orig[k][f])
        return vals

    def passe(pousse=None):
        cles, prec, bras_max = {}, {}, {}
        with _Atelier():
            for f in range(fin + 1):
                appliquer(valeurs_de_base(f))
                poser_corps(p, f, fin, boucle)
                bpy.context.view_layer.update()
                cibles = {}
                for s, sg in SIDES:
                    if bras_.get(s) is None:
                        continue
                    m, coude = suivre(f, s, bras_[s])
                    if traine:                                # la main suit le poignet avec un temps de retard
                        g = (f - traine) % fin if boucle else max(0, f - traine)
                        if not boucle:
                            g += (f - g) * rise(f, fin - 6, fin)
                        r, _ = suivre(g, s, bras_[s])
                        t = m.translation.copy()
                        m = r.to_3x3().to_4x4()
                        m.translation = t
                    if pousse is not None:
                        m.translation += repere("bassin").to_3x3().normalized() @ Vector((sg * float(pousse[s][f]), 0, 0))
                    cibles[s] = (m, coude)
                if cibles:
                    for s, e in poser_bras(cibles).items():
                        bras_max[s] = max(bras_max.get(s, (0, 0)), (round(e, 3), f))
                for s in "LR":
                    if mains_.get(s) is not None:
                        poser_doigts(s, doigts(f, mains_[s]))
                if retouche:
                    retouche(f)
                    bpy.context.view_layer.update()
                for o, a, n in lus:
                    v = list(getattr(pbs[o], a))
                    if a == "rotation_quaternion":
                        if o in prec and sum(x * y for x, y in zip(v, prec[o])) < 0:
                            v = [-x for x in v]
                        prec[o] = v
                    elif a == "rotation_euler":
                        if o in prec:
                            v = [x + 2 * math.pi * round((y - x) / (2 * math.pi)) for x, y in zip(v, prec[o])]
                        prec[o] = v
                    for i in range(n):
                        cles.setdefault((canal(o, a), i), []).append(v[i])
                for k in YEUX.values():
                    cles.setdefault((prop("yeux", k), None), []).append(float(pbs["yeux"][k]))
        return cles, bras_max

    cles, bras_max = passe()
    rapport = {"bras_max": bras_max}
    if ecarter and any(bras_.get(s) is not None for s in "LR"):
        # la pose de repos, aux deux bouts, est exacte : on n'y touche pas
        au_repos = all((k[0][1]["p"] - POSE_REPOS["p"]).length < 1e-6 for k in bras_.values() if k)
        besoin = _ecarter(cles, fin, boucle, au_repos, 1 if fin < 30 else 2)
        if max(b.max() for b in besoin.values()) > 0.004:
            cles, rapport["bras_max"] = passe(besoin)
            rapport["mains écartées de"] = {s: round(float(b.max()), 3) for s, b in besoin.items()}
    ecrire(nom, fin, cles, {} if depuis == "origine" else valeurs_de_base(0))
    return rapport


def ecrire(nom, fin, cles, fixes):
    """Écrit les valeurs (une clé par image ; deux seulement si rien ne bouge) dans l'action, sur place"""
    cb = sac(nom)
    faits = set()
    for (dp, i), v in cles.items():
        v = np.array(v, dtype=np.float64)
        faits.add((dp, 0 if i is None else i))
        fixe = float(v.max() - v.min()) < 1e-6
        x = np.array([0, fin]) if fixe else np.arange(fin + 1)
        y = np.array([v[0], v[0]]) if fixe else v
        _courbe(cb, dp, 0 if i is None else i, x, y)
    for (dp, i), v in fixes.items():
        if (dp, i) not in faits:
            _courbe(cb, dp, i, np.array([0, fin]), np.array([v, v]))


def _courbe(cb, dp, i, x, y):
    fc = cb.fcurves.find(dp, index=i)
    if fc is None:
        fc = cb.fcurves.new(dp, index=i)
        m = RX_ATTR.match(dp) or RX_PROP.match(dp)
        if m:
            fc.group = cb.groups.get(m.group(1)) or cb.groups.new(m.group(1))
    fc.keyframe_points.clear()
    fc.keyframe_points.add(len(x))
    fc.keyframe_points.foreach_set("co", np.column_stack([x, y]).astype(np.float32).ravel())
    fc.keyframe_points.foreach_set("interpolation", [1] * len(x))       # linéaire
    fc.update()


def restaurer(*noms):
    """Remet des animations telles qu'elles étaient avant la reprise"""
    for nom in noms or origine():
        o = origine()[nom]
        cb = sac(nom)
        for fc in list(cb.fcurves):
            if (fc.data_path, fc.array_index) not in o:
                cb.fcurves.remove(fc)
        for (dp, i), v in o.items():
            n = len(v) - 1
            fixe = float(v.max() - v.min()) < 1e-6
            _courbe(cb, dp, i, np.array([0, n]) if fixe else np.arange(n + 1), np.array([v[0], v[0]]) if fixe else v)


# ── Poser une main sur Milo ──────────────────────────────────────────────────
_contacts = {}


def toucher(pose, main_, vers, marge=0.0, cote="L", zone="main", tours=5, corps=None):
    """Avance le poignet dans la direction `vers` jusqu'à ce que la main touche
    Milo (écart `marge`, négatif : elle appuie). Renvoie la pose corrigée, valable
    des deux côtés. `corps` : pistes {nom: valeur} si Milo n'est pas au repos."""
    vers = Vector(vers).normalized()
    cle = (tuple(pose["p"]), tuple(pose["y"]), tuple(pose["z"]), tuple(pose["e"]), pose["suit"], str(main_), tuple(vers), marge, zone, str(sorted((corps or {}).items())))
    if cle in _contacts:
        return dict(pose, p=_contacts[cle].copy())
    s = 1 if cote == "L" else -1
    p = dict(pose, p=pose["p"].copy())
    with _Atelier(maillages=True):
        for _ in range(tours):
            appliquer(pose_de_base())
            if corps:
                poser_corps({k: np.array([v]) for k, v in etaler(corps, 0).items()}, 0, 1, False)
            bpy.context.view_layer.update()
            poser_bras({cote: suivre(0, cote, [(0, p)])})
            poser_doigts(cote, MAINS[main_] if isinstance(main_, str) else main_)
            bpy.context.view_layer.update()
            c = Corps()
            idx = c.main[cote] if zone == "main" else c.paume[cote] if zone == "paume" else np.concatenate([c.phal[f"{b}.{cote}"] for b in PHALANGES if b.startswith(zone)])
            d, _ = ecart(c.bvh, c.v[idx[::3]], 1.5)
            if d > 8:
                d = 0.6
            if abs(d - marge) < 0.004:
                break
            p["p"] = p["p"] + vers * (d - marge) * 0.9
    _contacts[cle] = p["p"].copy()
    return p


def paume_contre_paume(pose, main_, marge=0.0, corps=None):
    """Amène la main au plan du milieu de Milo : avec l'autre, en miroir, les paumes
    se touchent. Renvoie la pose corrigée."""
    cle = ("paumes", tuple(pose["p"]), tuple(pose["y"]), tuple(pose["z"]), tuple(pose["e"]), main_, marge, str(corps))
    p = dict(pose, p=pose["p"].copy())
    if cle in _contacts:
        p["p"] = _contacts[cle].copy()
        return p
    with _Atelier(maillages=True):
        for _ in range(4):
            appliquer(pose_de_base())
            if corps:
                poser_corps({k: np.array([v]) for k, v in etaler(corps, 0).items()}, 0, 1, False)
            bpy.context.view_layer.update()
            poser_bras({"L": suivre(0, "L", [(0, p)])})
            poser_doigts("L", MAINS[main_])
            bpy.context.view_layer.update()
            c = Corps()
            x = float(np.percentile(c.v[c.main["L"]][:, 0], 2))        # les 2 % de peau les plus avancés s'écrasent
            if abs(x - marge) < 0.003:
                break
            p["p"].x += marge - x
    _contacts[cle] = p["p"].copy()
    return p


def point_de_pince(pose, main_="pince"):
    """Où tombe le bout du pouce et de l'index (main gauche, Milo au repos)"""
    with _Atelier(maillages=True):
        appliquer(pose_de_base())
        bpy.context.view_layer.update()
        poser_bras({"L": suivre(0, "L", [(0, pose)])})
        poser_doigts("L", MAINS[main_])
        bpy.context.view_layer.update()
        c = Corps()
        m = np.array(pbs["DEF-hand.L"].matrix.inverted())
        bouts = []
        for b in ("thumb.03.L", "f_index.03.L"):
            v = c.v[c.phal[b]]
            y = v @ m[1, :3] + m[1, 3]
            bouts.append(v[y > np.percentile(y, 80)].mean(0))
        return Vector((bouts[0] + bouts[1]) / 2) - (pbs["DEF-hand.L"].head - pose["p"])
