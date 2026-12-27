"""ClassEntrance : Milo entre en classe (salle de classe du site).

Une seule prise, du seuil de la porte jusqu'à sa place devant le tableau :
   0-32    il passe la tête dans l'embrasure et fait coucou
  32-70    il court (un pas toutes les 5 images)
  70-80    il freine des deux pieds, se ramasse…
  80-101   … et s'élance : salto groupé par-dessus la table du premier rang
 101-108   il atterrit, tout tassé derrière le bureau
 108-138   il se redresse d'un coup : ta-da ! Un clin d'œil, et la pose de repos

Sur place : le site déplace Milo (trajet, saut, rotation du salto) d'après
classroomEntrance.ts, avec les MÊMES images clés. Les pieds sont calés sur cette
vitesse : changer un temps ici, c'est le changer là-bas.

À lancer dans Blender, MiloV15.blend ouvert : refait l'action « ClassEntrance ».
Le clip a son propre fichier (public/classroom/entree.glb), chargé avec la salle.
Pour le refaire, en ligne de commande et sur une COPIE du .blend (l'export en
retire tout le reste) :
  blender -b copie.blend --python-expr "import runpy; runpy.run_path('…/class_entrance.py',
    init_globals={'PARAMS': {'export': '/chemin/entree_brut.glb'}})"
  puis, dans tools/optimize-milo-glb : node optimize-clip.mjs (usage dans ce fichier)
Images à 24 i/s dans ce scénario ; le clip est écrit à 48 i/s (la course est vive).
Gauche et droite sont celles de Milo ; angles en degrés."""
import bpy, sys, math, runpy
sys.dont_write_bytecode = True
DOSSIER = "/home/luca-giglio/Bureau/Milo-Web/web/tools/milo-blender"
if DOSSIER not in sys.path:
    sys.path.insert(0, DOSSIER)
import milo_anim as A
from milo_anim import bras, courbe, window, somme, clignements, POSE_REPOS as REPOS

P = globals().get("PARAMS", {})
NOM = "ClassEntrance"
CLES = 2                                                                  # clés par image (24 → 48 i/s)
cos, sin, pi = math.cos, math.sin, math.pi

# ── Les temps forts et la vitesse (mêmes nombres dans classroomEntrance.ts) ──
DEPART, LANCE, FREINE, ARRET = 32, 37, 70, 77                             # il part, il est lancé, il freine, il est arrêté
ENVOL, SOL, N = 80, 101, 138                                               # il décolle, il se pose, fin du clip
ECHELLE = 0.45                                                            # taille de Milo dans la classe
VITESSE = 5.0 / 24 / ECHELLE                                              # course : unités du modèle par image


def parcouru(f):
    """Distance parcourue par Milo à l'image f (unités du modèle)"""
    if f <= DEPART:
        return 0.0
    if f < LANCE:
        return VITESSE * (f - DEPART) ** 2 / (2 * (LANCE - DEPART))
    d = VITESSE * (LANCE - DEPART) / 2
    if f < FREINE:
        return d + VITESSE * (f - LANCE)
    d += VITESSE * (FREINE - LANCE)
    x = min(f, ARRET) - FREINE
    return d + VITESSE * (x - x * x / (2 * (ARRET - FREINE)))


# ── Les pieds ────────────────────────────────────────────────────────────────
# appuis de la course : (il pose, il décolle) ; entre deux, le pied passe
APPUIS = {"D": [(-9, 33.2), (35, 38), (45, 48), (55, 58), (65, 68)], "G": [(-9, 35.4), (40, 43), (50, 53), (60, 63), (69.6, 71.4)]}
POSE_Y = -0.72                                                            # le pied se pose devant lui…
DEUX_PIEDS = 73.5                                                         # … puis les deux ensemble, pour freiner


def pied(cote):
    """Clés (y, z, pointe) d'un pied, de la porte à la fin"""
    y, z, pointe = [], [], []
    for i, (a, b) in enumerate(APPUIS[cote]):
        y0 = 0.0 if i == 0 else POSE_Y
        for f in ([a] if i == 0 else [a, a + (b - a) / 3, a + 2 * (b - a) / 3]) + [b]:
            y.append((f, y0 + parcouru(f) - parcouru(a)))
        if i == 0:
            z += [(a, 0), (b - 2.2, 0), (b, 0.36)]
            pointe += [(a, 0), (b - 2.2, 0), (b, 40)]
        else:
            z += [(a, 0.03), (a + 0.3 * (b - a), 0), (a + 0.63 * (b - a), 0.10), (b, 0.44)]
            pointe += [(a, -11), (a + 0.3 * (b - a), 0), (a + 0.63 * (b - a), 12), (b, 48)]
        dernier = i + 1 == len(APPUIS[cote])
        suite = DEUX_PIEDS if dernier else APPUIS[cote][i + 1][0]
        d, y1 = suite - b, y[-1][1]
        if d > 4:                                                         # le pied repasse devant, talon haut
            y += [(b + 0.24 * d, y1 + 0.16), (b + 0.52 * d, -0.02), (b + 0.80 * d, -0.98)]
            z += [(b + 0.24 * d, 0.92), (b + 0.52 * d, 0.82), (b + 0.80 * d, 0.42)]
            pointe += [(b + 0.24 * d, 80), (b + 0.52 * d, 36), (b + 0.80 * d, -8)]
        else:                                                             # un petit pas rapide avant de freiner
            y += [(b + 0.5 * d, -0.30)]
            z += [(b + 0.5 * d, 0.34)]
            pointe += [(b + 0.5 * d, 14)]
    # freinage, élan, saut groupé (jambes ramenées devant lui), réception
    y += [(DEUX_PIEDS, -0.66), (75, -0.46), (77, -0.14), (79, -0.08), (82, 0.50), (85.5, -0.86), (92.5, -0.90), (97, -0.26), (SOL, -0.06), (104, -0.04), (110, 0), (N, 0)]
    z += [(DEUX_PIEDS, 0.0), (78.4, 0), (80, 0.22), (82, 0.02), (85.5, 0.86), (92, 0.86), (97, 0.10), (100, -0.06), (SOL, 0), (109, 0), (112, 0.20), (115, 0), (N, 0)]
    pointe += [(DEUX_PIEDS, -14), (75, 0), (78, 0), (80, 40), (82, 62), (85.5, -4), (92, -2), (97, 28), (100, 20), (SOL, 0), (109, 0), (112, 24), (115, 0), (N, 0)]
    return y, z, pointe


def scenario(q):
    th = lambda f: 2 * pi * (f - 35) / 10                                 # phase de la course : 0, le pied droit se pose
    court = lambda f: window(f, 32, 36.5, 68.5, 72.5)
    onde = lambda f: 2 * pi * (f - 11) / 9                                # phase du coucou : 0, la main est au plus loin
    salue = lambda f: window(f, 9, 13, 25, 30)
    # le corps : au plus bas au milieu de l'appui, au plus haut en l'air
    rebond = lambda f: court(f) * (0.05 - 0.15 * cos(2 * th(f - 1.4)))
    gy, gz, gp = pied("G")
    dy, dz, dp = pied("D")
    vent = lambda f: court(f) * (-17 - 9 * cos(2 * th(f - 2.6)))
    pistes = {
        # ── le corps
        "corps.z": somme(rebond, lambda f: 0.022 * salue(f) * cos(2 * onde(f)), [(0, 0), (5, 0), (9, -0.05), (13, 0.03), (27, 0), (32, -0.18), (36, 0), (70, 0), (73.5, -0.14), (77, -0.60), (78.6, -0.62), (80.4, 0.04), (82, 0.14), (85.5, 0.04), (93, 0.04), (98, 0.06), (SOL, 0.0),
                                  (104, -0.66), (107.5, -0.60), (112, 0.17), (116.5, -0.045), (121, 0.015), (126, 0), (N, 0)]),
        "corps.x": somme(lambda f: court(f) * -0.05 * cos(th(f - 1.4)), [(0, 0.16), (4, 0.16), (11, -0.46), (15, -0.39), (27.5, -0.42), (32.5, 0.02), (36, 0), (N, 0)]),
        "corps.incline": somme(lambda f: court(f) * 2.0 * cos(th(f - 1.4)), [(0, 6), (4, 7), (11, -23), (15, -17), (27.5, -18.5), (32.5, 3), (36, 0), (N, 0)]),
        "buste.incline": somme(lambda f: court(f) * -2.5 * cos(th(f - 1.4)), lambda f: 1.6 * salue(f) * cos(onde(f)), [(0, 2), (4, 3), (12, -9), (16, -7), (27.5, -7.5), (33, 2), (36, 0), (N, 0)]),
        "corps.penche": [(0, 0), (28, 0), (32, 7), (36.5, 24), (65, 25), (68.5, 17), (72.5, -9), (77, 10), (78.6, 10), (80.4, 2), (82, -9), (86, 8), (92, 8), (97, 0), (SOL, 1), (104, 5), (107.5, 3), (112, -4), (117, 0), (N, 0)],
        "buste.penche": somme(lambda f: court(f) * 3.0 * cos(2 * th(f - 2.0)), [(0, 0), (27, 1), (32, 11), (36.5, 10), (66, 10), (69, 6), (72.5, -5), (77, 20), (78.6, 20), (80.4, -4), (82, -13), (86, 20), (92, 19), (97, 2), (SOL, 0), (104, 16), (107.5, 12), (112, -11), (117, -4), (124, -3), (133, 0), (N, 0)]),
        "bassin.tourne": lambda f: court(f) * 10 * cos(th(f - 0.3)),
        "buste.tourne": somme(lambda f: court(f) * -13 * cos(th(f - 0.3)), [(0, 0), (8, 0), (13, 6), (28, 6), (34, 0), (N, 0)]),
        "bassin.incline": lambda f: court(f) * 3.5 * cos(th(f - 1.4)),
        "epaules.hausse": [(0, 0), (32, 0), (73, 5), (77, -4), (81, 12), (86, 5), (92, 4), (99, 10), (104, -4), (107.5, -3), (112, 11), (117, 7), (124, 5), (133, 0), (N, 0)],
        "epaules.avance": [(0, 0), (81, 0), (86, 12), (92, 12), (97, 0), (N, 0)],
        # ── les pieds
        "pied_G.y": gy, "pied_G.z": gz, "pied_G.pointe": gp, "pied_D.y": dy, "pied_D.z": dz, "pied_D.pointe": dp,
        "pied_G.x": [(0, 0), (4, 0), (10, 0.12), (28, 0.12), (33, 0), (37, -0.24), (69, -0.24), (73, 0.04), (80, 0.02), (85, -0.06), (93, -0.06), (SOL, 0.10), (109, 0.08), (113, 0.02), (115, 0), (N, 0)],
        "pied_D.x": [(0, 0), (33, 0), (36, 0.24), (68, 0.24), (73, -0.04), (80, -0.02), (85, 0.06), (93, 0.06), (SOL, -0.10), (109, -0.08), (113, -0.02), (115, 0), (N, 0)],
        "pied_G.tourne": [(0, 0), (69, 0), (73, 10), (80, 4), (86, 0), (98, 0), (SOL, 14), (109, 12), (114, 0), (N, 0)],
        "pied_D.tourne": [(0, 0), (68, 0), (73, -10), (80, -4), (86, 0), (98, 0), (SOL, -14), (109, -12), (114, 0), (N, 0)],
        # ── la tête : droite pendant qu'il se penche ; il regarde l'élève en courant, puis où il va sauter
        "tete.penche": somme(lambda f: court(f) * 2.4 * cos(th(f - 2.4)), lambda f: -2.4 * salue(f) * cos(onde(f - 1.5)), [(0, -2), (4, -5), (9, 5), (13, 16), (17, 11), (28, 12), (33, -3), (38, 3), (55, 3), (64, 0), (112, 0), (118, 7), (125, 6), (133, 0), (N, 0)]),
        "tete.baisse": somme(lambda f: court(f) * 3.0 * cos(2 * th(f - 3.0)), [(0, 0), (7, 2), (13, -11), (27, -10), (32, 4), (37, -8), (66, -9), (73, -6), (77, -14), (79, -14), (82, -14), (86, 24), (92, 22), (97, 2), (SOL, 3), (104, 14), (107.5, -9), (112, -9), (117, -4), (125, -2), (133, 0), (N, 0)]),
        "tete.tourne": [(0, 0), (8, -4), (13, 2), (31, 2), (36, -4), (41, -9), (46, -13), (48, -8), (50, 6), (52, 20), (54.5, 32), (58, 37), (62, 30), (67, 13), (73, 5), (80, 0), (92, 0), (97, -5), (102, -5), (112, 0), (118, -3), (126, -3), (133, 0), (N, 0)],
        # ── le visage
        "regard.x": [(0, 0), (6, -0.30), (11, 0), (53, 0), (57, 0.30), (61.5, 0.26), (65, 0), (N, 0)],
        "regard.z": [(0, 0), (69, 0), (73, 0.06), (80, 0.10), (86, 0), (SOL, -0.10), (105, 0.18), (111, 0.05), (118, 0), (N, 0)],
        "cligne": somme(clignements(31), clignements(64.5), [(0, 0), (85, 0), (87, 0.9), (91.5, 0.9), (94, 0), (100, 0), (101.5, 1), (103.5, 1), (106, 0), (N, 0)]),
        "clin_D": [(0, 0), (116.5, 0), (118.5, 1), (122.5, 1), (125.5, 0), (N, 0)],
        "plisser": [(0, 0), (8, 0), (13, 0.5), (30, 0.45), (38, 0.4), (60, 0.45), (69, 0.1), (75, 0.25), (82, 0.2), (86, 0.8), (93, 0.7), (98, 0.1), (107, 0), (112, 0.45), (126, 0.45), (134, 0), (N, 0)],
        "sourcils.z": [(0, 0), (8, 0.02), (12, 0.10), (29, 0.08), (38, 0.06), (61, 0.06), (71, 0.0), (77, -0.03), (82, 0.11), (88, 0.02), (96, 0.09), (SOL, 0.0), (104, -0.03), (108, 0.05), (112, 0.12), (126, 0.08), (134, 0), (N, 0)],
        # ── ce qui traîne derrière : oreilles et queue
        "oreilles.avant": somme(vent, [(0, 0), (7, -8), (12, 9), (17, 4), (28, 6), (33, -8), (37, 0), (70, 0), (73, 12), (77, -4), (81, -22), (86, -12), (92, -8), (98, 12), (SOL, 8), (103.5, -20), (106.5, -4), (111, -12), (114.5, 11), (119, 5), (126, 6), (134, 0), (N, 0)]),
        "oreilles.ecart": [(0, 0), (81, 0), (86, 8), (92, 8), (98, -5), (103.5, 9), (108, 0), (112, -4), (116, 3), (122, 0), (N, 0)],
        "queue.leve": somme(lambda f: court(f) * (14 + 12 * cos(2 * th(f - 3.0))), [(0, 0), (9, 6), (28, 10), (34, 0), (70, 0), (73, 14), (77, -4), (81, -22), (86, 24), (92, 26), (98, 30), (SOL, 26), (105, -10), (109, 8), (114, 22), (126, 15), (135, 0), (N, 0)]),
        "queue.cote": somme(lambda f: court(f) * 16 * sin(th(f - 1.0)), lambda f: 20 * window(f, 9, 13, 28, 34) * sin(2 * pi * (f - 9) / 9), lambda f: 26 * window(f, 109, 114, 125, 135) * sin(2 * pi * (f - 110) / 8)),
    }

    # ── les bras ─────────────────────────────────────────────────────────────
    decale = q["decale"]
    # le coucou, bien haut à côté de sa tête
    coucou = lambda pose, dx, dz: decale(pose, dx, 0.02, dz)
    ext, dedans = coucou(q["coucou_ext"], 0.12, 0.30), coucou(q["coucou_int"], 0.18, 0.34)
    # course : coudes pliés, poings fermés ; un bras devant, l'autre derrière
    devant = bras((1.18, -1.30, 3.56), (-0.40, -0.40, 0.82), (-0.90, 0.32, -0.28), (0.80, 0.45, -0.55))
    derriere = bras((1.58, 0.62, 2.92), (0.10, -0.66, -0.74), (-0.98, -0.10, -0.06), (0.52, 0.98, 0.32))
    freine = bras((1.98, -0.80, 3.30), (0.70, -0.52, 0.48), (-0.06, -0.62, -0.78), (0.60, 0.50, -0.62))        # bras écartés, paumes en avant
    elan = bras((1.44, 0.66, 2.74), (0.20, 0.80, -0.56), (-0.95, 0.24, 0.00), (0.52, 0.86, 0.06))             # bras jetés en arrière
    groupe = bras((1.12, -1.38, 2.22), (-0.36, -0.42, -0.83), (-0.88, 0.40, 0.18), (0.95, 0.05, -0.30), "racine")  # mains sur les tibias
    monte = bras((1.62, -1.12, 3.62), (0.10, -0.42, 0.90), (-0.50, -0.84, -0.10), (0.85, 0.35, -0.50))
    tasse = bras((1.92, -0.72, 2.46), (0.62, -0.48, -0.62), (-0.52, -0.30, -0.78), (0.55, 0.70, -0.20))
    haut = decale(q["victoire"], 0.04, -0.08, 0.10)
    # entre le bas et le haut : avant-bras devant lui, paumes vers le sol, la main dans l'axe du bras
    baisse = bras((1.64, -0.98, 3.05), (0.10, -0.80, 0.34), (-0.25, -0.32, -0.91), (0.80, 0.52, -0.28))

    fin = [(80, elan), (82.5, haut), (86, groupe), (92, groupe), (95, monte), (98, haut), (SOL, q["aile_haute"]), (104, tasse), (107, tasse), (109.3, decale(baisse, -0.12, -0.06, -0.16)), (113, haut), (116.5, decale(haut, 0.03, 0, -0.10)),
           (120, haut), (123.5, decale(haut, 0.02, 0, -0.04)), (127.5, baisse), (131.5, decale(REPOS, 0.08, -0.14, 0.16)), (136, REPOS), (N, REPOS)]
    freinage = [(73.5, freine), (76.8, elan)]
    # coucou de la main droite, dans l'embrasure ; la gauche reste derrière le mur
    D = [(0, REPOS), (3.5, REPOS), (7, q["passage"]), (11, ext), (15.5, dedans), (20, ext), (24.5, dedans), (30, q["passage"]),
         (35, derriere), (40, devant), (45, derriere), (50, devant), (55, derriere), (60, devant), (65, derriere), (69.6, devant)] + freinage + fin
    G = [(0, REPOS), (29, REPOS), (32, decale(REPOS, 0.05, -0.25, 0.2)), (35, devant), (40, derriere), (45, devant), (50, derriere), (55, devant), (60, derriere), (65, devant), (69.6, derriere)] + freinage + fin
    suite = [(70.5, 73, "ouverte"), (74, 76.5, "poing"), (79.5, 82, "ouverte"), (83, 85.5, "douce"), (92, 95, "ouverte"), (125, 133, "repos")]
    MG = [("repos",), (30, 34, "poing")] + suite
    MD = [("repos",), (4, 9, "ouverte"), (29, 33.5, "poing")] + suite
    return pistes, {"G": G, "D": D}, {"G": MG, "D": MD}


# ── Fabriquer le clip ────────────────────────────────────────────────────────
def poses():
    """Les poses de bras déjà réglées pour les autres animations (animations.py), sans rien refaire"""
    ns = runpy.run_path(f"{DOSSIER}/animations.py", init_globals={"PARAMS": {"faire": []}})
    q = ns["poses"]
    d = {k: getattr(q, k) for k in ("passage", "coucou_ext", "coucou_int", "victoire", "aile_haute")}
    d["decale"] = ns["decale"]
    return d


def action_neuve(nom):
    """Une action vide, au format des autres (même emplacement, même rig)"""
    vieille = bpy.data.actions.get(nom)
    if vieille:
        bpy.data.actions.remove(vieille)
    a = bpy.data.actions["Arrival"].copy()
    a.name = nom
    a.use_fake_user = True
    cb = A.sac(nom)
    for fc in list(cb.fcurves):
        cb.fcurves.remove(fc)
    return a


def fabriquer():
    q = poses()
    A.origine()
    A._origine[NOM] = {}
    action_neuve(NOM)
    pistes, bras_, mains_ = scenario(q)
    k = CLES
    lit = lambda p: (lambda f: p(f / k) if callable(p) else courbe(f / k, p))
    cote = {"G": "L", "D": "R"}
    return A.fabriquer(NOM, N * k, pistes={n: lit(p) for n, p in pistes.items()},
                       bras_={cote[s]: [(f * k, p) for f, p in v] for s, v in bras_.items()},
                       mains_={cote[s]: [v[0]] + [(a * k, b * k, nom) for a, b, nom in v[1:]] for s, v in mains_.items()},
                       gains={"oreilles": 0, "queue": 0}, traine=0.8 * k, sortie=0, ecarter=False)


def exporter(chemin):
    """Le squelette et ce seul clip, sans maillage (le reste du fichier est retiré)"""
    if not bpy.app.background:
        raise RuntimeError("L'export vide le fichier ouvert : à lancer avec blender -b, sur une copie du .blend")
    sc = bpy.context.scene
    sc.render.fps = 24 * CLES
    sc.frame_start, sc.frame_end = 0, N * CLES
    for a in list(bpy.data.actions):
        if a.name != NOM:
            bpy.data.actions.remove(a)
    A.ad.use_nla = False
    for t in list(A.ad.nla_tracks):
        A.ad.nla_tracks.remove(t)
    A.ad.action = bpy.data.actions[NOM]
    A.ad.action_slot = bpy.data.actions[NOM].slots[0]
    # (on garde ce sur quoi le rig s'appuie : les sourcils glissent sur « WGT-visage_guide »)
    appuis = {c.target for pb in A.rig.pose.bones for c in pb.constraints if getattr(c, "target", None)}
    for o in list(bpy.data.objects):
        if o is not A.rig and o not in appuis:
            bpy.data.objects.remove(o)
    A.rig.hide_set(False)
    A.rig.select_set(True)
    bpy.context.view_layer.objects.active = A.rig
    bpy.ops.export_scene.gltf(filepath=chemin, export_format="GLB", use_selection=True, export_animations=True,
                              export_animation_mode="ACTIONS", export_def_bones=False, export_yup=True, export_optimize_animation_size=False)


result = fabriquer()
print("RAPPORT", result, "longueur du bras", A.ARM)
if P.get("export"):
    exporter(P["export"])
    print("EXPORT", P["export"])
