"""Les animations de Milo : le scénario de chacune, en poses clés.

À lancer dans Blender, MiloV15.blend ouvert :
  PARAMS = {"faire": ["Idle", "Hello"]}   refait ces animations (toutes par défaut)
  PARAMS = {"restaurer": ["Idle"]}        remet celles d'origine

Chaque relance repart des animations d'origine (gardées dans le .blend) : on peut
changer un chiffre et relancer. Les outils sont dans milo_anim.py ; durées et
moments clés ne bougent pas, le site compte dessus (24 images par seconde).
Gauche et droite sont celles de Milo ; angles en degrés."""
import sys, math, importlib
sys.dont_write_bytecode = True
DOSSIER = "/home/luca-giglio/Bureau/Milo-Web/web/tools/milo-blender"
if DOSSIER not in sys.path:
    sys.path.insert(0, DOSSIER)
import milo_anim as A
from milo_anim import bras, toucher, courbe, rise, window, bump, somme, clignements, respire, fabriquer, POSE_REPOS as REPOS

P = globals().get("PARAMS", {})
sin, pi = math.sin, math.pi


def onde(f, periode, phase=0.0):
    return sin(2 * pi * (f / periode + phase))


def decale(pose, dx=0, dy=0, dz=0, **autres):
    """La même pose, poignet déplacé"""
    q = dict(pose, p=pose["p"] + A.Vector((dx, dy, dz)))
    q.update(autres)
    return q


def pincer(pose, point, main_="pince"):
    """La même pose, déplacée pour que le bout du pouce et de l'index soit à ce point"""
    return dict(pose, p=pose["p"] + A.Vector(point) - A.point_de_pince(pose, main_))


# ── Poses de bras ────────────────────────────────────────────────────────────
class Poses:
    """Calculées une fois : la main est amenée au contact de Milo, sans y entrer"""

    def __init__(self):
        self.repos = REPOS
        # à mi-chemin entre le bas et le visage : coude plié, main devant l'épaule
        self.passage = bras((1.38, -0.95, 3.05), (-0.05, -0.62, 0.78), (-0.85, 0.35, 0.30), (0.75, 0.35, -0.75))
        self.joue = toucher(bras((1.95, -0.95, 4.35), (-0.05, 0.10, 1.0), (-0.80, 0.60, 0.05), (0.9, -0.2, -0.7), "tete"),
                            "douce", (-0.8, 0.6, 0.05), -0.02, zone="f_")
        self.ventre = toucher(bras((1.08, -1.55, 2.98), (-0.96, -0.20, -0.18), (0.15, 0.98, 0.0), (0.95, 0.1, -0.5)), "douce", (0, 1, 0), -0.015)
        # (un rien écarté : les pulls sont plus épais que lui)
        self.hanche = toucher(bras((1.50, -0.40, 2.50), (-0.90, -0.15, -0.35), (-0.15, 0.98, 0.0), (1.0, 0.45, 0.0), "ventre"), "poing", (-1, 0.1, 0), 0.02)
        self.menton = toucher(bras((0.62, -1.62, 3.72), (-0.30, 0.10, 0.95), (-0.25, 0.95, -0.15), (0.75, 0.05, -0.9), "tete"),
                              "index", (-0.2, 0.6, 0.75), -0.01, zone="f_index")
        # étirement : coudes levés, poings près du cou, puis bras en Y
        self.etire1 = bras((1.62, -0.70, 3.74), (-0.70, -0.25, 0.65), (-0.35, -0.65, -0.65), (1.0, 0.15, 0.30))
        self.etire2 = bras((2.06, -0.58, 4.68), (0.40, -0.04, 0.91), (-0.10, -0.99, 0.02), (0.80, 0.35, -0.50))
        # coucou : la main ouverte, paume vers nous, qui va et vient autour du coude
        self.coucou_ext = bras((2.12, -0.72, 4.16), (0.46, -0.06, 0.88), (0.05, -0.99, -0.05), (0.80, 0.30, -0.75))
        self.coucou_int = bras((1.80, -0.92, 4.32), (-0.22, -0.06, 0.97), (0.05, -0.99, -0.05), (0.80, 0.30, -0.75))
        # bras en l'air
        self.victoire = bras((2.13, -0.50, 4.62), (0.46, -0.02, 0.89), (-0.10, -0.99, 0.02), (0.80, 0.35, -0.50))
        # applaudir : paumes l'une contre l'autre, puis écartées
        self.clap = A.paume_contre_paume(bras((0.22, -1.64, 3.36), (-0.04, -0.50, 0.86), (-1.0, 0.02, -0.02), (1.0, -0.30, -0.12)), "jointe", 0.0, {"epaules.avance": 16})
        self.clap_ouvert = decale(self.clap, 0.42, 0.10, 0.02, y=A.Vector((0.22, -0.58, 0.78)).normalized(), z=A.Vector((-0.92, -0.38, 0.0)).normalized())
        # poing levé, puis tiré vers soi : « oui ! »
        self.poing_haut = bras((1.66, -1.02, 3.92), (-0.05, -0.22, 0.97), (-0.97, -0.15, -0.05), (0.85, 0.30, -0.60))
        self.poing_bas = bras((1.36, -0.90, 2.86), (-0.15, -0.80, 0.58), (-0.92, 0.10, -0.15), (0.55, 0.90, -0.30))
        # paumes offertes : devant, sur le côté, grandes ouvertes, et plus basses
        self.offre = bras((1.40, -1.10, 2.98), (0.32, -0.90, 0.26), (-0.12, 0.10, 0.99), (0.75, 0.35, -0.80))
        self.montre = bras((1.92, -0.92, 3.22), (0.70, -0.52, 0.48), (-0.45, -0.10, 0.89), (0.65, 0.30, -0.90))
        self.tada = bras((2.06, -0.74, 3.36), (0.74, -0.32, 0.58), (-0.42, -0.62, 0.66), (0.60, 0.35, -0.90))
        self.hausse = bras((1.72, -0.90, 2.92), (0.74, -0.62, 0.14), (-0.10, 0.02, 0.99), (0.42, 0.70, -0.75))
        self.index = bras((1.46, -1.08, 3.52), (-0.04, -0.22, 0.97), (-0.18, -0.96, -0.20), (0.85, 0.25, -0.75))
        self.soupese_haut = bras((1.48, -1.06, 3.52), (0.20, -0.93, 0.32), (-0.06, 0.25, 0.97), (0.80, 0.30, -0.75))
        self.soupese_bas = bras((1.50, -1.00, 2.72), (0.24, -0.96, -0.08), (-0.06, -0.10, 0.99), (0.70, 0.50, -0.70))
        # bras en balancier : ailes levées, à plat, baissées
        self.aile_haute = bras((2.08, -0.42, 4.56), (0.62, -0.06, 0.78), (0.45, -0.55, -0.70), (0.45, 0.45, -0.77))
        self.aile = bras((2.30, -0.42, 3.82), (0.96, -0.12, 0.25), (0.20, -0.35, -0.91), (0.20, 0.60, -0.77))
        self.aile_basse = bras((2.10, -0.48, 2.92), (0.80, -0.22, -0.56), (-0.45, -0.45, -0.77), (0.30, 0.75, -0.40))
        # lunettes : les branches pincées entre le pouce et l'index, de chaque côté du visage
        self.branche = pincer(bras((1.42, -1.10, 4.62), (-0.10, -0.26, 0.96), (-0.72, 0.66, 0.10), (0.90, -0.05, -0.85), "tete"), (1.36, -1.42, 5.42))
        self.devant = bras((0.92, -1.62, 3.20), (-0.18, -0.55, 0.82), (-0.80, 0.55, 0.20), (0.90, 0.10, -0.70))
        # pouce levé, devant l'épaule
        self.pouce = bras((1.34, -1.28, 3.34), (-0.62, -0.76, 0.16), (-0.76, 0.64, 0.10), (0.85, 0.35, -0.70))
        # il montre la porte, à sa gauche
        self.porte = bras((2.14, -0.02, 4.14), (0.90, 0.20, 0.38), (0.36, -0.20, -0.91), (0.10, 0.75, -0.65))
        # marche : le bras part devant, puis derrière
        self.pas_avant = bras((1.36, -0.98, 2.56), (-0.02, -0.66, -0.75), (-0.95, 0.12, -0.12), (0.60, 0.80, -0.10))
        self.pas_arriere = bras((1.56, 0.28, 2.40), (0.26, 0.30, -0.92), (-0.94, 0.20, -0.18), (0.62, 0.78, 0.05))
        # en chemin entre une main levée et le repos, ou la hanche
        self.quitte = bras((1.72, -0.45, 2.55), (-0.15, -0.30, -0.90), (-0.85, 0.45, -0.1), (1.0, 0.45, -0.1))
        self.redescend = bras((1.88, -0.75, 2.85), (0.45, -0.55, -0.62), (-0.70, -0.05, -0.55), (0.75, 0.55, -0.40))


# ── Attente 1 : il respire, regarde autour de lui, se gratte la joue ─────────
def Idle(q):
    N = 240
    # il passe son poids d'une jambe à l'autre
    poids = [(0, 0), (30, -1), (88, -1), (122, 1), (176, 1), (216, 0), (240, 0)]
    s = lambda k: (lambda f: k * courbe(f, poids))
    resp = lambda k: (lambda f: respire(f, 60, k))
    frotte = lambda f: window(f, 128, 131, 150, 156) * onde(f - 128, 9)          # les petits frottements sur la joue
    secoue = lambda f: window(f, 163, 166, 168, 184) * onde(f - 163, 7.5)        # il s'ébroue
    pistes = {
        "corps.x": s(0.07), "bassin.incline": s(-3.0), "buste.incline": s(2.0),
        "corps.z": somme(resp(0.022), [(0, 0), (30, -0.02), (88, -0.02), (105, 0.0), (122, -0.02), (160, -0.02), (170, -0.05), (184, 0), (240, 0)]),
        "buste.penche": somme(resp(-1.4), [(0, 0), (112, 0), (126, 1.5), (156, 1.5), (172, 0), (240, 0)]),
        "epaules.hausse": resp(1.6),
        "corps.tourne": [(0, 0), (38, 0), (52, 5), (68, 5), (86, -4.5), (98, -4.5), (112, 0), (240, 0)],
        "tete.tourne": somme([(0, 0), (37, 0), (49, 21), (67, 19), (83, -18), (99, -16.5), (113, -2), (126, -4), (156, -4), (170, 0), (240, 0)], lambda f: 7 * secoue(f)),
        "tete.baisse": somme(resp(1.0), [(0, 0), (37, 0), (43, 3), (50, -2), (67, -2), (75, 3), (84, -1), (99, -1), (112, 2), (126, 3), (156, 3), (165, 5), (184, 0), (240, 0)]),
        "tete.penche": somme(s(1.0), [(0, 0), (72, 0), (86, -6), (99, -6), (112, -2), (126, -8), (156, -8), (170, 0), (240, 0)], lambda f: -1.6 * frotte(f), lambda f: 2 * secoue(f - 2)),
        "regard.x": [(0, 0), (12, 0), (14, -0.10), (24, -0.10), (26, 0), (33, 0), (36, 0.42), (48, 0.30), (66, 0.30), (70, -0.42), (82, -0.30), (98, -0.30), (103, 0), (240, 0)],
        "regard.z": [(0, 0), (12, 0), (14, 0.05), (24, 0.05), (26, 0), (70, 0), (74, 0.10), (98, 0.10), (103, 0), (112, 0), (124, -0.05), (156, -0.05), (166, 0), (240, 0)],
        "cligne": somme(clignements(19, 40, 74, 208), [(0, 0), (163, 0), (166, 0.95), (176, 0.95), (181, 0), (240, 0)]),
        "lourdes": [(0, 0), (120, 0), (130, 0.42), (152, 0.42), (160, 0), (240, 0)],
        "plisser": [(0, 0), (120, 0), (130, 0.45), (152, 0.45), (160, 0), (186, 0), (194, 0.28), (214, 0.28), (224, 0), (240, 0)],
        "sourcils.z": [(0, 0), (34, 0), (40, 0.035), (66, 0.035), (78, 0.05), (98, 0.05), (108, 0), (122, 0), (130, 0.04), (152, 0.04), (162, 0), (240, 0)],
        "oreilles.avant": [(0, 0), (34, 0), (40, 7), (66, 6), (78, 8), (98, 7), (112, 0), (124, -7), (154, -7), (164, 0), (240, 0)],
        "oreille_D.avant": [(0, 0), (200, 0), (203, -11), (206, 2), (209, -7), (213, 0), (240, 0)],      # un frisson de l'oreille droite
        "queue.cote": lambda f: 13 * onde(f, 60) * (1 - window(f, 108, 122, 150, 168)) + 24 * window(f, 116, 128, 150, 168) * onde(f - 118, 14),
        "queue.leve": [(0, 0), (112, 0), (126, 14), (152, 14), (174, 0), (240, 0)],
    }
    haut, bas_ = decale(q.joue, 0.0, -0.01, 0.045), decale(q.joue, 0.01, -0.01, -0.055)
    frottements = [(128 + i * 4.5, haut if i % 2 else bas_) for i in range(6)]
    R = [(0, REPOS), (106, REPOS), (115, q.passage), (125, q.joue), *frottements, (156, q.joue), (165, q.passage), (174, decale(REPOS, -0.02, 0.10, 0.02)), (184, decale(REPOS, 0, -0.05, 0.0)), (194, REPOS), (240, REPOS)]
    L = [(0, REPOS), (240, REPOS)]
    return dict(fin=N, pistes=pistes, bras_={"L": L, "R": R}, mains_={"L": [("repos",)], "R": [("repos",), (110, 123, "douce"), (156, 170, "repos")]}, boucle=True, sortie=22)


# ── Attente 2 : il s'assoupit, sursaute, puis s'étire de tout son long ────────
def Idle2(q):
    N = 192
    resp = lambda k: (lambda f: respire(f, 64, k) * (1 - window(f, 60, 72, 112, 128)))
    tremble = lambda f: window(f, 88, 92, 102, 108) * onde(f, 4)
    pistes = {
        "corps.x": [(0, 0), (30, 0.045), (60, 0.03), (74, 0), (130, 0), (150, -0.04), (172, -0.02), (192, 0)],
        "corps.z": somme(resp(0.022), [(0, 0), (16, 0), (42, -0.035), (47, -0.05), (52, 0.035), (58, 0), (64, 0), (73, -0.085), (90, 0.10), (106, 0.10), (120, -0.095), (131, 0.015), (140, 0), (192, 0)], lambda f: 0.004 * tremble(f)),
        "buste.penche": somme(resp(-1.4), [(0, 0), (16, 0), (42, 5), (47, 7), (53, -3), (60, 0), (73, 5), (90, -9), (106, -9), (120, 6), (132, -1), (142, 0), (192, 0)]),
        "corps.penche": [(0, 0), (64, 0), (73, 2), (90, -4), (106, -4), (120, 3), (134, 0), (192, 0)],
        "buste.tourne": [(0, 0), (88, 0), (95, 4), (104, -4), (114, 0), (192, 0)],
        "epaules.hausse": somme(resp(1.6), [(0, 0), (64, 0), (80, 8), (92, 12), (106, 12), (120, -4), (134, 0), (192, 0)]),
        "tete.baisse": somme(resp(1.0), [(0, 0), (16, 0), (40, 9), (47, 17), (52, -5), (59, 0), (66, 0), (74, 6), (91, -13), (106, -13), (121, 9), (133, -1), (142, 0), (192, 0)], lambda f: 0.5 * tremble(f)),
        "tete.penche": [(0, 0), (18, 0), (42, 5), (47, 7), (53, 0), (66, 0), (88, 0), (95, -5), (104, 4), (118, 0), (136, 0), (150, -4), (170, -3), (186, 0), (192, 0)],
        "tete.tourne": [(0, 0), (20, 0), (42, -4), (52, 0), (56, 12), (61, 12), (67, -7), (73, 0), (140, 0), (152, -8), (170, -6), (184, 0), (192, 0)],
        "regard.x": [(0, 0), (52, 0), (54, 0.40), (60, 0.40), (62, -0.36), (68, -0.36), (71, 0), (142, 0), (145, -0.25), (168, -0.20), (172, 0), (192, 0)],
        "regard.z": [(0, 0), (18, 0), (36, -0.12), (46, -0.12), (50, 0.05), (72, 0), (192, 0)],
        "lourdes": [(0, 0), (14, 0), (30, 0.55), (36, 0.45), (43, 0.85), (47, 0.85), (50, 0), (192, 0)],
        "cligne": somme(clignements(8, 162), [(0, 0), (41, 0), (45, 1), (48, 1), (50, 0), (72, 0), (80, 1), (114, 1), (121, 0), (125, 0), (127, 1), (129, 0), (192, 0)]),
        "plisser": [(0, 0), (72, 0), (82, 0.5), (106, 0.5), (118, 0), (126, 0), (136, 0.4), (152, 0.4), (164, 0), (192, 0)],
        "sourcils.z": [(0, 0), (16, 0), (36, 0.03), (47, 0.02), (51, 0.085), (62, 0.07), (70, 0), (80, -0.03), (106, -0.03), (118, 0.03), (150, 0.02), (164, 0), (192, 0)],
        "oreilles.avant": [(0, 0), (16, 0), (42, -13), (47, -15), (51, 12), (62, 10), (72, 0), (90, -16), (106, -16), (122, 4), (134, 0), (192, 0)],
        "oreilles.ecart": [(0, 0), (16, 0), (42, 7), (47, 7), (51, -2), (64, 0), (90, 5), (106, 5), (120, 0), (192, 0)],
        "queue.cote": lambda f: 10 * onde(f, 64) * (1 - window(f, 24, 44, 120, 140)) + window(f, 124, 134, 150, 172) * (15 * onde(f - 124, 14) - 8),      # vers sa gauche, cf. Thinking
        "queue.leve": [(0, 0), (20, 0), (44, -8), (47, -9), (52, 14), (64, 6), (74, 0), (90, 24), (106, 24), (122, -2), (134, 8), (152, 6), (172, 0), (192, 0)],
    }
    B = [(0, REPOS), (66, REPOS), (72, decale(REPOS, 0.02, 0.02, 0.0)), (82, q.etire1), (92, decale(q.etire2, 0.03, 0.0, -0.20)), (101, q.etire2), (106, decale(q.etire2, 0.01, 0.02, 0.0)),
         (114, bras((2.10, -0.45, 3.35), (0.85, -0.10, -0.40), (-0.25, -0.75, -0.55), (0.6, 0.6, -0.5))), (122, decale(REPOS, 0.05, 0.03, 0.02)), (131, decale(REPOS, -0.0, -0.05, 0.02)), (141, REPOS), (192, REPOS)]
    M = [("repos",), (70, 80, "poing"), (87, 95, "ouverte"), (109, 121, "repos")]
    return dict(fin=N, pistes=pistes, bras_={"L": B, "R": B}, mains_={"L": M, "R": M}, boucle=True, sortie=20)


# ── Attente 3 : il cherche sa queue d'un côté, de l'autre, puis se tapote le ventre ──
def Idle3(q):
    N = 192
    resp = lambda k: (lambda f: respire(f, 64, k))
    tour = [(0, 0), (26, 0), (32, -0.10), (46, 1), (62, 0.92), (79, -1), (95, -0.92), (110, 0), (192, 0)]      # + : sa gauche
    t = lambda k: (lambda f: k * courbe(f, tour))
    pats = (120, 128, 136, 144)                                          # une main puis l'autre
    tape = lambda f: sum(bump(f, i, i + 7) for i in pats)
    pistes = {
        "corps.x": somme(t(-0.05), [(0, 0), (110, 0), (124, -0.03), (132, 0.03), (140, -0.03), (148, 0.03), (160, 0), (192, 0)]),
        "corps.z": somme(resp(0.022), [(0, 0), (30, -0.03), (46, 0), (62, 0), (70, -0.045), (79, 0), (96, 0), (106, -0.03), (118, 0), (192, 0)], lambda f: -0.018 * tape(f)),
        "corps.tourne": t(9), "buste.tourne": t(8), "bassin.tourne": t(4), "corps.incline": t(-2.0),
        "buste.penche": somme(resp(-1.4), [(0, 0), (108, 0), (118, -3), (150, -3), (162, 0), (192, 0)]),
        "epaules.hausse": resp(1.6),
        "tete.tourne": somme([(0, 0), (25, 0), (30, -3), (43, 42), (62, 38), (77, -31), (95, -28), (109, 0), (192, 0)]),
        "tete.baisse": somme(resp(1.0), [(0, 0), (26, 0), (34, 5), (46, 8), (62, 8), (70, 3), (79, 8), (95, 8), (106, 2), (116, 6), (150, 6), (162, 0), (192, 0)], lambda f: 1.5 * tape(f)),
        "tete.penche": [(0, 0), (26, 0), (46, 5), (62, 5), (79, -5), (95, -5), (110, 0), (120, -3), (128, 3), (136, -3), (144, 3), (154, 0), (192, 0)],
        "regard.x": [(0, 0), (22, 0), (25, 0.46), (60, 0.46), (64, 0.2), (68, -0.46), (94, -0.46), (99, 0), (192, 0)],
        "regard.z": [(0, 0), (22, 0), (26, -0.16), (62, -0.16), (70, -0.16), (94, -0.16), (100, 0), (110, 0), (116, -0.17), (148, -0.17), (156, 0), (192, 0)],
        "cligne": clignements(10, 28, 66, 104, 166),
        "plisser": [(0, 0), (96, 0), (106, 0.35), (152, 0.4), (166, 0), (192, 0)],
        "sourcils.z": [(0, 0), (22, 0), (28, 0.06), (62, 0.05), (72, 0.06), (94, 0.05), (106, 0.02), (150, 0.03), (164, 0), (192, 0)],
        "oreilles.avant": [(0, 0), (22, 0), (27, 9), (62, 7), (94, 7), (106, 0), (192, 0)],
        # la queue lui échappe : elle passe de l'autre côté dès qu'il se retourne
        "queue.cote": somme(lambda f: 10 * onde(f, 64) * (1 - window(f, 14, 26, 156, 176)), [(0, 0), (16, 0), (28, -30), (40, -22), (48, -32), (58, -22), (64, -28), (76, 30), (84, 20), (92, 32), (100, 20), (112, 0), (192, 0)],
                            lambda f: 17 * window(f, 112, 120, 150, 166) * onde(f - 112, 16)),
        "queue.leve": [(0, 0), (16, 0), (30, 14), (96, 14), (112, 6), (150, 8), (168, 0), (192, 0)],
    }
    loin = decale(q.ventre, 0.24, -0.02, 0.22, y=A.Vector((-0.88, -0.42, 0.22)).normalized())

    def bras_ventre(coups, arrivee):
        k = [(0, REPOS), (27, REPOS), (46, decale(REPOS, 0.04, 0.02, 0.02)), (62, decale(REPOS, 0.04, 0.02, 0.02)), (79, decale(REPOS, 0.04, 0.02, 0.02)), (92, REPOS), (99, REPOS), (arrivee - 5, loin), (arrivee, q.ventre)]
        for c in coups:                                                  # elle se lève, puis retombe : « pof »
            k += [(c - 1, q.ventre), (c + 3, loin), (c + 6, q.ventre)]
        return k + [(153, q.ventre), (160, bras((1.62, -0.95, 2.72), (-0.30, -0.55, -0.78), (-0.75, 0.65, -0.1), (0.9, 0.4, -0.3))), (170, decale(REPOS, 0.01, 0.04, 0.0)), (180, REPOS), (192, REPOS)]
    M = [("repos",), (102, 113, "douce"), (155, 167, "repos")]
    return dict(fin=N, pistes=pistes, bras_={"L": bras_ventre(pats[0::2], 114), "R": bras_ventre(pats[1::2], 116)}, mains_={"L": M, "R": M}, boucle=True, sortie=18)


# ── Bonjour ! ────────────────────────────────────────────────────────────────
def Hello(q):
    N = 96
    va = [26 + 5 * i for i in range(7)]                                  # 26 → 56 : trois allers-retours
    pistes = {
        "corps.z": [(0, 0), (8, -0.13), (17, 0.075), (24, -0.03), (31, 0), (56, 0), (64, -0.05), (74, 0.01), (82, 0), (96, 0)],
        "corps.x": [(0, 0), (8, 0.02), (20, -0.06), (56, -0.06), (72, 0), (96, 0)],
        "bassin.incline": [(0, 0), (8, 0), (20, -3.5), (56, -3.5), (72, 0), (96, 0)],
        "corps.incline": [(0, 0), (8, 1), (20, -3), (56, -3), (72, 0), (96, 0)],
        "buste.incline": somme([(0, 0), (8, -1), (20, 4), (56, 4), (72, 0), (96, 0)], lambda f: 1.4 * window(f, 24, 28, 54, 60) * onde(f - 26, 10)),
        "buste.penche": [(0, 0), (8, 6), (18, -4), (30, -2), (56, -2), (66, 2), (78, 0), (96, 0)],
        "buste.tourne": [(0, 0), (8, 3), (20, -4), (56, -4), (72, 0), (96, 0)],
        "epaule_D.hausse": [(0, 0), (8, -2), (20, 9), (56, 8), (70, 0), (96, 0)],
        "tete.baisse": [(0, 0), (8, 8), (18, -6), (28, -2), (56, -2), (66, 4), (78, 0), (96, 0)],
        "tete.penche": somme([(0, 0), (8, 0), (22, 8), (56, 8), (70, 0), (96, 0)], lambda f: -1.8 * window(f, 24, 28, 54, 60) * onde(f - 28, 10)),
        "tete.tourne": [(0, 0), (8, 3), (22, -5), (56, -5), (70, 0), (96, 0)],
        "regard.z": [(0, 0), (6, -0.08), (14, 0.05), (26, 0), (96, 0)],
        "cligne": clignements(8, 74),
        "plisser": [(0, 0), (16, 0), (24, 0.5), (54, 0.5), (66, 0), (96, 0)],
        "sourcils.z": [(0, 0), (8, -0.02), (16, 0.09), (30, 0.06), (54, 0.06), (68, 0), (96, 0)],
        "oreilles.avant": [(0, 0), (8, -6), (16, 8), (54, 5), (68, 0), (96, 0)],
        "queue.cote": lambda f: 26 * window(f, 12, 20, 56, 74) * onde(f - 14, 10),
        "queue.leve": [(0, 0), (8, -4), (20, 14), (56, 14), (74, 0), (96, 0)],
    }
    R = [(0, REPOS), (3, REPOS), (9, decale(REPOS, 0.03, 0.10, 0.05)), (15, q.passage), (21, q.coucou_ext)]
    R += [(f, q.coucou_int if i % 2 == 0 else q.coucou_ext) for i, f in enumerate(va)]
    R += [(66, bras((2.02, -0.75, 3.05), (0.60, -0.55, -0.20), (-0.40, -0.45, -0.80), (0.7, 0.5, -0.5))), (74, decale(REPOS, 0.02, 0.05, 0.01)), (82, decale(REPOS, 0, -0.035, 0)), (90, REPOS), (96, REPOS)]
    L = [(0, REPOS), (4, REPOS), (9, decale(REPOS, 0.05, 0.08, 0.05)), (16, bras((1.75, -0.62, 2.95), (-0.35, -0.45, -0.60), (-0.65, 0.75, 0.0), (1.0, 0.4, 0.0))), (23, q.hanche), (57, q.hanche),
         (65, bras((1.72, -0.45, 2.55), (-0.15, -0.30, -0.90), (-0.85, 0.45, -0.1), (1.0, 0.45, -0.1))), (76, decale(REPOS, 0, 0.03, 0)), (86, REPOS), (96, REPOS)]
    return dict(fin=N, pistes=pistes, bras_={"L": L, "R": R}, mains_={"L": [("repos",), (12, 21, "poing"), (58, 70, "repos")], "R": [("repos",), (10, 19, "ouverte"), (59, 72, "repos")]}, sortie=12, traine=2.0)


# ── Essayage d'un chapeau : il le regarde, réfléchit, l'adopte ───────────────
def HatLook(q):
    N = 104
    pistes = {
        "corps.z": [(0, 0), (8, -0.03), (16, 0), (36, 0), (41, -0.10), (48, 0.06), (55, -0.01), (62, 0), (74, 0), (82, -0.03), (94, 0), (104, 0)],
        "corps.x": [(0, 0), (12, 0.04), (30, 0.04), (46, 0), (54, -0.06), (72, -0.06), (90, 0), (104, 0)],
        "bassin.incline": [(0, 0), (12, 2), (30, 2), (46, 0), (54, -4), (72, -4), (90, 0), (104, 0)],
        "buste.incline": [(0, 0), (12, -1.5), (30, -1.5), (46, 0), (54, 3), (72, 3), (90, 0), (104, 0)],
        "buste.penche": [(0, 0), (10, -2), (34, -2), (41, 4), (49, -7), (72, -6), (88, 0), (104, 0)],
        "buste.tourne": [(0, 0), (12, 3), (24, 3), (36, -3), (46, 0), (56, 4), (64, -4), (72, 0), (104, 0)],
        "epaules.hausse": [(0, 0), (40, 0), (49, 5), (72, 4), (88, 0), (104, 0)],
        "tete.baisse": [(0, 0), (4, 2), (14, -10), (34, -9), (41, 6), (49, -5), (55, 4), (60, -3), (72, -2), (80, 3), (92, 0), (104, 0)],
        "tete.penche": [(0, 0), (6, 0), (16, 8), (23, 8), (30, 1), (35, 1), (45, 0), (56, -7), (64, 6), (72, 5), (86, 0), (104, 0)],
        "tete.tourne": [(0, 0), (6, 0), (16, 9), (23, 9), (30, -3), (35, -3), (46, 0), (56, -10), (64, 10), (74, 0), (104, 0)],
        "regard.z": [(0, 0), (2, 0), (7, 0.62), (35, 0.62), (41, 0), (104, 0)],
        "regard.x": [(0, 0), (8, 0.0), (12, 0.12), (22, 0.12), (28, -0.16), (36, -0.16), (42, 0), (54, 0.16), (62, -0.16), (72, 0), (104, 0)],
        "cligne": clignements(3, 26, 40, 76),
        "plisser": [(0, 0), (42, 0), (50, 0.5), (72, 0.5), (84, 0), (104, 0)],
        "sourcils.z": [(0, 0), (8, 0.06), (24, 0.05), (32, 0.08), (40, 0), (49, 0.07), (72, 0.05), (86, 0), (104, 0)],
        "oreilles.avant": [(0, 0), (6, 0), (12, 6), (36, 5), (41, -6), (49, 6), (72, 4), (88, 0), (104, 0)],
        "queue.cote": lambda f: 12 * window(f, 6, 14, 34, 42) * onde(f - 6, 26) + 26 * window(f, 42, 48, 72, 88) * onde(f - 42, 10),
        "queue.leve": [(0, 0), (40, 0), (49, 14), (72, 14), (88, 0), (104, 0)],
    }
    vers_hanche = bras((1.78, -0.62, 3.05), (-0.45, -0.45, -0.45), (-0.55, 0.80, 0.0), (1.0, 0.4, 0.0))
    L = [(0, REPOS), (4, REPOS), (9, q.passage), (15, q.joue), (33, q.joue), (40, vers_hanche), (48, q.hanche), (73, q.hanche), (81, q.quitte), (91, decale(REPOS, 0, 0.03, 0)), (99, REPOS), (104, REPOS)]
    R = [(0, REPOS), (3, REPOS), (9, q.quitte), (15, q.hanche), (72, q.hanche), (80, q.quitte), (90, decale(REPOS, 0, 0.03, 0)), (98, REPOS), (104, REPOS)]
    return dict(fin=N, pistes=pistes, bras_={"L": L, "R": R}, mains_={"L": [("repos",), (5, 13, "douce"), (35, 46, "poing"), (74, 86, "repos")], "R": [("repos",), (4, 13, "poing"), (73, 85, "repos")]}, sortie=10)


# ── Bravo ! Il saute, applaudit, tire le poing (« oui ! ») et ouvre les bras ──
def Success(q):
    N = 116
    claps = (31, 38, 45, 52)
    frappe = lambda f: sum(bump(f, c - 3, c + 4) for c in claps)
    saut = [(0, 0), (8, 0), (15, 0.52), (22, 0), (116, 0)]
    pistes = {
        "corps.z": somme([(0, 0), (6, -0.26), (9, 0.02), (15, 0.60), (21, 0.02), (25, -0.22), (31, 0), (56, 0), (62, 0.05), (68, -0.17), (76, -0.02), (82, -0.08), (88, 0.06), (96, 0), (104, -0.025), (112, 0), (116, 0)], lambda f: -0.045 * frappe(f)),
        "corps.penche": [(0, 0), (6, 5), (13, -3), (21, 0), (25, 5), (32, 0), (62, -1), (68, 5), (76, 1), (88, -2), (100, 0), (116, 0)],
        "buste.penche": somme([(0, 0), (6, 9), (13, -9), (21, -3), (25, 9), (32, 0), (56, 0), (62, -5), (68, 9), (76, 3), (82, 6), (88, -9), (96, -6), (106, 0), (116, 0)], lambda f: 2.5 * frappe(f)),
        "buste.tourne": [(0, 0), (56, 0), (62, -9), (68, 9), (76, 5), (86, 0), (116, 0)],
        "epaules.hausse": [(0, 0), (6, -4), (13, 11), (24, 0), (56, 0), (82, -3), (89, 7), (96, 5), (106, 0), (116, 0)],
        "epaules.avance": [(0, 0), (22, 0), (28, 16), (53, 16), (61, 0), (116, 0)],                          # pour que les mains se joignent devant lui
        "pied_G.z": saut, "pied_D.z": saut, "pied_G.pointe": [(0, 0), (8, 0), (12, 20), (18, 10), (22, 0), (116, 0)], "pied_D.pointe": [(0, 0), (8, 0), (12, 20), (18, 10), (22, 0), (116, 0)],
        "tete.baisse": somme([(0, 0), (6, 9), (13, -11), (20, -4), (26, 8), (33, 0), (56, 0), (62, -7), (69, 9), (77, 2), (83, 5), (89, -9), (96, -5), (106, 1), (116, 0)], lambda f: 3.5 * frappe(f)),
        "tete.penche": [(0, 0), (28, 0), (34, 6), (41, -6), (48, 6), (55, -3), (62, 4), (70, -4), (80, 0), (89, 6), (96, 5), (106, 0), (116, 0)],
        "tete.tourne": [(0, 0), (56, 0), (62, -8), (69, 4), (80, 0), (116, 0)],
        "regard.z": [(0, 0), (5, 0.12), (15, 0.15), (24, 0), (116, 0)],
        "cligne": somme(clignements(3, 106), [(0, 0), (64, 0), (67, 0.9), (73, 0.9), (77, 0), (116, 0)]),
        "plisser": [(0, 0), (6, 0), (12, 0.75), (54, 0.65), (66, 0.9), (76, 0.5), (96, 0.6), (106, 0), (116, 0)],
        "sourcils.z": [(0, 0), (6, -0.02), (12, 0.09), (30, 0.05), (62, 0.05), (68, -0.03), (80, 0.03), (89, 0.09), (98, 0.06), (108, 0), (116, 0)],
        "oreilles.avant": [(0, 0), (8, 0), (15, 6), (54, 4), (68, -6), (80, 2), (89, 7), (98, 5), (108, 0), (116, 0)],
        "queue.cote": lambda f: 28 * window(f, 20, 28, 92, 108) * onde(f - 20, 9),
        "queue.leve": [(0, 0), (8, -8), (15, 22), (24, 6), (34, 16), (92, 16), (108, 0), (116, 0)],
    }
    elan = bras((1.46, 0.22, 2.42), (0.22, 0.35, -0.91), (-0.90, 0.30, -0.10), (0.5, 0.85, -0.1))                 # bras en arrière, pour sauter
    debut = [(0, REPOS), (6, elan), (10, bras((1.72, -0.85, 3.25), (0.10, -0.60, 0.79), (-0.60, -0.75, 0.10), (0.85, 0.35, -0.50))), (15, q.victoire), (20, decale(q.victoire, 0.06, 0.02, -0.20))]
    clap = [x for c in claps for x in ((c - 3.5, q.clap_ouvert), (c, q.clap))]
    fin = [(83, q.offre), (90, q.tada), (96, decale(q.tada, 0.01, 0.0, -0.03)), (102, q.redescend), (109, decale(REPOS, 0.0, -0.03, 0.0)), (114, REPOS), (116, REPOS)]
    R = debut + clap + [(62, q.poing_haut), (68, q.poing_bas), (74, decale(q.poing_bas, 0.02, 0.0, 0.05))] + fin
    L = debut + clap + [(62, bras((1.42, -0.98, 2.98), (-0.25, -0.75, 0.55), (-0.90, 0.15, -0.20), (0.85, 0.50, -0.45))), (68, q.poing_bas), (74, decale(q.poing_bas, 0.02, 0.0, 0.05))] + fin
    M = [("repos",), (8, 14, "ouverte"), (23, 28, "jointe"), (55, 61, "poing"), (77, 85, "offerte"), (98, 108, "repos")]
    return dict(fin=N, pistes=pistes, bras_={"L": L, "R": R}, mains_={"L": M, "R": M}, sortie=10, traine=1.0)


# ── « 6-7 » : il soupèse, une main puis l'autre ──────────────────────────────
def Six_sept(q):
    N = 72
    temps = list(range(11, 60, 4))                                       # un temps toutes les 4 images
    rebond = lambda f: window(f, 6, 11, 56, 64) * abs(sin(pi * (f - 11) / 4))
    pistes = {
        "corps.z": somme([(0, 0), (5, -0.07), (11, 0), (56, 0), (63, -0.04), (69, 0), (72, 0)], lambda f: 0.045 * rebond(f)),
        "corps.x": lambda f: -0.085 * window(f, 6, 14, 54, 66) * sin(2 * pi * (f - 7) / 32),
        "bassin.incline": lambda f: 4 * window(f, 6, 14, 54, 66) * sin(2 * pi * (f - 7) / 32),
        "buste.incline": lambda f: 3.2 * window(f, 7, 12, 55, 63) * sin(pi * (f - 9) / 4),
        "buste.tourne": lambda f: 3.0 * window(f, 7, 12, 55, 63) * sin(pi * (f - 9) / 4),
        "buste.penche": [(0, 0), (5, 4), (12, -2), (56, -2), (64, 2), (72, 0)],
        "epaule_D.hausse": lambda f: 4 * window(f, 7, 12, 55, 63) * sin(pi * (f - 9) / 4),
        "epaule_G.hausse": lambda f: -4 * window(f, 7, 12, 55, 63) * sin(pi * (f - 9) / 4),
        "tete.penche": lambda f: 7 * window(f, 7, 14, 54, 64) * sin(pi * (f - 9) / 8),
        "tete.baisse": somme([(0, 0), (5, 4), (12, 1), (56, 1), (64, 3), (72, 0)], lambda f: 3.0 * window(f, 8, 12, 56, 62) * (0.5 - rebond(f))),
        "tete.tourne": lambda f: 5 * window(f, 7, 14, 54, 64) * sin(2 * pi * (f - 7) / 32),
        "regard.x": [(0, 0), (20, 0), (22, 0.34), (28, 0.34), (30, -0.34), (36, -0.34), (38, 0), (72, 0)],
        "regard.z": [(0, 0), (20, 0), (22, -0.10), (36, -0.10), (38, 0), (72, 0)],
        "plisser": [(0, 0), (6, 0), (12, 0.35), (58, 0.35), (66, 0), (72, 0)],
        "lourdes": [(0, 0), (8, 0), (14, 0.22), (56, 0.22), (64, 0), (72, 0)],
        "clin_G": [(0, 0), (44, 0), (47, 1), (51, 1), (55, 0), (72, 0)],
        "cligne": clignements(19, 64),
        "sourcils.z": [(0, 0), (8, 0.04), (40, 0.04), (47, 0.08), (54, 0.05), (66, 0), (72, 0)],
        "oreilles.avant": [(0, 0), (8, 4), (56, 4), (66, 0), (72, 0)],
        "queue.cote": lambda f: window(f, 6, 13, 54, 67) * (18 * sin(2 * pi * (f - 7) / 16) - 8),      # vers sa gauche, cf. Thinking
        "queue.leve": [(0, 0), (12, 12), (56, 12), (68, 0), (72, 0)],
    }

    def cote(depart):
        k = [(0, REPOS), (2, REPOS), (6, bras((1.52, -0.85, 2.60), (0.25, -0.92, -0.30), (-0.60, 0.10, 0.79), (0.75, 0.50, -0.55)))]
        k += [(f, (q.soupese_haut, q.soupese_bas)[(i + depart) % 2]) for i, f in enumerate(temps)]
        return k + [(65, q.redescend), (70, REPOS), (72, REPOS)]
    M = [("repos",), (3, 9, "offerte"), (60, 69, "repos")]
    return dict(fin=N, pistes=pistes, bras_={"L": cote(1), "R": cote(0)}, mains_={"L": M, "R": M}, sortie=9, traine=1.0)


# ── Il explique : paumes offertes, l'index levé, il montre, puis « voilà » ────
def Explaining(q):
    N = 144
    accents = (17, 27, 49, 58, 78, 108)
    acc = lambda f: sum(bump(f, a - 4, a + 6) for a in accents)
    pistes = {
        "corps.z": somme([(0, 0), (6, -0.045), (15, 0.01), (34, 0), (40, -0.05), (47, 0.015), (62, 0), (68, -0.04), (76, 0), (94, 0), (101, -0.06), (109, 0.03), (120, 0.01), (130, -0.03), (140, 0), (144, 0)], lambda f: -0.022 * acc(f)),
        "corps.x": [(0, 0), (14, 0), (34, 0), (46, -0.055), (62, -0.055), (74, 0.05), (90, 0.05), (106, 0), (144, 0)],
        "bassin.incline": [(0, 0), (34, 0), (46, -2.6), (62, -2.6), (74, 2.4), (90, 2.4), (106, 0), (144, 0)],
        "buste.incline": [(0, 0), (34, 0), (46, 2), (62, 2), (74, -1), (90, -1), (106, 0), (144, 0)],
        "buste.penche": somme([(0, 0), (7, 3), (16, -2), (34, -2), (40, 3), (47, -4), (62, -3), (76, 1), (92, 0), (101, 4), (109, -6), (122, -5), (134, 0), (144, 0)], lambda f: 1.6 * acc(f)),
        "buste.tourne": [(0, 0), (34, 0), (46, -5), (62, -5), (75, 8), (90, 7), (104, 0), (144, 0)],
        "epaules.hausse": [(0, 0), (16, 2), (92, 2), (109, 8), (122, 6), (134, 0), (144, 0)],
        "tete.baisse": somme([(0, 0), (7, 4), (16, -1), (34, 0), (40, 4), (47, -4), (62, -3), (68, 3), (76, 0), (92, 0), (101, 5), (109, -5), (122, -4), (134, 2), (142, 0), (144, 0)], lambda f: 3.4 * acc(f)),
        "tete.penche": [(0, 0), (12, 0), (22, 4), (34, 2), (47, -7), (62, -6), (75, 4), (90, 4), (102, 0), (110, 7), (122, 6), (134, 0), (144, 0)],
        "tete.tourne": [(0, 0), (12, -3), (24, 4), (34, 0), (47, -4), (62, -3), (72, 17), (84, 15), (94, 0), (110, -3), (122, -3), (134, 0), (144, 0)],
        "regard.x": [(0, 0), (64, 0), (67, 0.42), (80, 0.36), (86, 0), (144, 0)],
        "regard.z": [(0, 0), (40, 0), (46, 0.05), (62, 0), (67, -0.05), (80, -0.05), (86, 0), (144, 0)],
        "cligne": clignements(6, 38, 66, 100, 130),
        "plisser": [(0, 0), (12, 0.12), (92, 0.12), (108, 0.5), (122, 0.5), (134, 0), (144, 0)],
        "sourcils.z": [(0, 0), (12, 0.02), (34, 0.02), (45, 0.08), (60, 0.07), (70, 0.03), (92, 0.03), (108, 0.09), (122, 0.07), (134, 0), (144, 0)],
        "oreilles.avant": [(0, 0), (12, 4), (45, 8), (62, 7), (92, 4), (109, 7), (124, 4), (136, 0), (144, 0)],
        "queue.cote": lambda f: 15 * window(f, 4, 16, 122, 140) * onde(f - 4, 24),
        "queue.leve": [(0, 0), (14, 7), (124, 7), (140, 0), (144, 0)],
    }
    scande = lambda pose, a, d=0.11: [(a - 5, decale(pose, 0.0, 0.0, 0.05)), (a, decale(pose, 0.02, -0.03, -d)), (a + 4, pose)]          # la main marque le mot
    monte = bras((1.46, -0.85, 2.60), (0.10, -0.90, -0.10), (-0.75, 0.10, 0.65), (0.75, 0.50, -0.55))
    L = [(0, REPOS), (3, REPOS), (8, monte), *scande(q.offre, 17), *scande(q.offre, 27), (34, q.offre), (39, decale(q.offre, -0.02, 0.05, 0.10)), (44, decale(q.index, 0, 0.02, 0.04)),
         (49, decale(q.index, 0.0, -0.10, -0.08)), (54, decale(q.index, 0, 0.02, 0.03)), (59, decale(q.index, 0.0, -0.10, -0.08)), (64, q.index), (74, q.montre), (79, decale(q.montre, 0.05, -0.02, -0.06)), (90, q.montre),
         (100, decale(q.offre, 0, 0, -0.04)), (109, q.tada), (122, decale(q.tada, 0.0, 0.0, -0.03)), (130, q.redescend), (138, REPOS), (144, REPOS)]
    R = [(0, REPOS), (4, REPOS), (9, monte), *scande(q.offre, 18), *scande(q.offre, 28), (35, q.offre), (41, bras((1.72, -0.70, 2.85), (-0.35, -0.60, -0.40), (-0.60, 0.70, 0.20), (1.0, 0.45, -0.1))), (47, q.hanche), (88, q.hanche),
         (94, bras((1.72, -0.70, 2.70), (-0.10, -0.80, -0.30), (-0.75, 0.50, 0.30), (0.9, 0.5, -0.3))), (101, decale(q.offre, 0, 0, -0.04)), (110, q.tada), (123, decale(q.tada, 0.0, 0.0, -0.03)), (131, q.redescend), (139, REPOS), (144, REPOS)]
    return dict(fin=N, pistes=pistes, bras_={"L": L, "R": R}, boucle=True, sortie=16,
                mains_={"L": [("repos",), (5, 13, "offerte"), (35, 43, "index"), (64, 73, "offerte"), (125, 136, "repos")], "R": [("repos",), (6, 14, "offerte"), (36, 45, "poing"), (89, 99, "offerte"), (126, 137, "repos")]})


# ── Déçu : il soupire, secoue la tête, hausse les épaules… et repart ──────────
def Disapointed(q):
    N = 120
    chute = [(0, 0), (20, 0), (34, 1), (80, 1), (92, 0.25), (104, 0.12), (118, 0), (120, 0)]                      # 1 : tout est retombé
    k = lambda a: (lambda f: a * courbe(f, chute))
    non = lambda f: window(f, 40, 46, 66, 76) * sin(2 * pi * (f - 42) / 17)                                      # « non », lentement
    pistes = {
        "corps.z": somme([(0, 0), (17, 0.075), (22, 0.075), (36, -0.115), (80, -0.105), (90, 0.035), (99, 0.01), (110, -0.02), (118, 0), (120, 0)], lambda f: 0.012 * window(f, 38, 46, 70, 78) * onde(f, 40)),
        "buste.penche": [(0, 0), (17, -8), (22, -8), (37, 14), (80, 13), (90, -2), (100, 0), (120, 0)],
        "buste.tourne": lambda f: -3 * non(f - 2),
        "epaules.hausse": [(0, 0), (17, 11), (22, 11), (36, -8), (80, -7), (90, 20), (99, 19), (108, -2), (117, 0), (120, 0)],
        "epaules.avance": [(0, 0), (24, 0), (38, 9), (80, 8), (90, 0), (120, 0)],
        "tete.baisse": [(0, 0), (17, -10), (22, -10), (38, 21), (80, 18), (91, 4), (101, 3), (112, 1), (119, 0), (120, 0)],
        "tete.tourne": lambda f: 11 * non(f),
        "tete.penche": [(0, 0), (30, 0), (40, 3), (78, 3), (90, 9), (100, 8), (113, 0), (120, 0)],
        "regard.z": [(0, 0), (10, 0.12), (22, 0.10), (34, -0.42), (78, -0.46), (86, 0), (120, 0)],
        "regard.x": somme(lambda f: 0.12 * non(f), [(0, 0), (120, 0)]),
        "lourdes": [(0, 0), (22, 0), (36, 0.5), (80, 0.46), (92, 0.22), (106, 0.1), (118, 0), (120, 0)],
        "cligne": somme(clignements(24, 82, 108), [(0, 0), (40, 0), (47, 0.75), (62, 0.75), (70, 0), (120, 0)]),
        "colere": [(0, 0), (10, -0.2), (22, -0.4), (36, -1), (82, -1), (96, -0.75), (110, -0.25), (119, 0), (120, 0)],
        "sourcils.z": [(0, 0), (22, 0.03), (84, 0.0), (91, 0.06), (101, 0.05), (114, 0), (120, 0)],
        "oreilles.avant": somme([(0, 0), (12, 6), (22, 5), (28, 0), (120, 0)], k(-28)),
        "oreilles.ecart": k(32),
        "queue.leve": somme([(0, 0), (16, 8), (24, 5), (30, 0), (120, 0)], k(-44)),
        "queue.cote": lambda f: 6 * non(f - 4),
    }
    pend = decale(REPOS, -0.05, -0.16, -0.02)
    B = [(0, REPOS), (17, decale(REPOS, 0.03, 0.03, 0.02)), (22, decale(REPOS, 0.03, 0.03, 0.02)), (38, pend), (46, decale(pend, 0.01, 0.05, 0.0)), (56, pend), (80, pend),
         (85, bras((1.58, -0.72, 2.50), (0.35, -0.85, -0.45), (-0.70, 0.10, 0.65), (0.65, 0.70, -0.40))), (91, q.hausse), (99, decale(q.hausse, 0.0, 0.0, -0.02)), (106, bras((1.66, -0.55, 2.50), (0.45, -0.45, -0.75), (-0.80, -0.05, -0.40), (0.65, 0.65, -0.40))), (113, REPOS), (120, REPOS)]
    M = [("repos",), (82, 90, "offerte"), (101, 111, "repos")]
    return dict(fin=N, pistes=pistes, bras_={"L": B, "R": [(a if a in (0, 120) else a + 1, p) for a, p in B]}, mains_={"L": M, "R": M}, boucle=True, sortie=16, gains={"oreilles": 0.7, "queue": 0.6})


# ── Il arrive : il retombe d'un bond, manque de perdre l'équilibre… et voilà ! ─
def Arrival(q):
    N = 60
    # l'entrée en classe le fait bondir pendant les 15 premières images : il touche le sol à la 15e
    saut = [(0, 0.10), (6, 0.30), (14, 0), (60, 0)]
    pistes = {
        "corps.z": [(0, 0.10), (6, 0.34), (14, 0.0), (18, -0.24), (24, -0.03), (30, -0.05), (37, -0.02), (41, -0.10), (46, 0.05), (52, 0), (60, 0)],
        "corps.x": [(0, 0), (14, 0), (25, 0.27), (33, -0.23), (40, 0), (60, 0)],
        "corps.incline": [(0, 0), (14, 0), (18, 3), (25, 18), (33, -15), (40, 2), (46, 0), (60, 0)],
        "bassin.incline": [(0, 0), (16, 0), (25, -6), (33, 5), (40, 0), (60, 0)],
        "buste.penche": [(0, -5), (8, -6), (14, 0), (18, 11), (25, 2), (33, 0), (40, 7), (46, -8), (52, -4), (59, 0), (60, 0)],
        "buste.tourne": [(0, 0), (16, 0), (25, -6), (33, 5), (40, 0), (60, 0)],
        "epaules.hausse": [(0, 6), (8, 8), (17, -4), (26, 5), (36, 4), (41, -3), (46, 8), (52, 4), (59, 0), (60, 0)],
        "pied_G.z": somme(saut, [(0, 0), (27, 0), (33, 0.42), (39, 0), (60, 0)]),
        "pied_D.z": somme(saut, [(0, 0), (17, 0), (25, 0.55), (31, 0), (60, 0)]),
        "pied_D.x": [(0, 0), (17, 0), (25, -0.38), (31, -0.06), (38, 0), (60, 0)], "pied_G.x": [(0, 0), (26, 0), (33, 0.30), (39, 0.05), (45, 0), (60, 0)],
        "pied_G.pointe": [(0, 18), (8, 20), (14, 0), (27, 0), (33, 16), (39, 0), (60, 0)],
        "pied_D.pointe": [(0, 18), (8, 20), (14, 0), (18, 0), (25, 18), (31, 0), (60, 0)],
        "tete.baisse": [(0, -6), (8, -4), (14, 2), (18, 11), (25, -4), (33, -2), (40, 7), (46, -8), (52, -4), (59, 0), (60, 0)],
        "tete.penche": [(0, 0), (16, 0), (26, -13), (34, 12), (41, 0), (47, 5), (52, 4), (59, 0), (60, 0)],
        "tete.tourne": [(0, 0), (16, 0), (25, 12), (33, -10), (40, 0), (60, 0)],
        "regard.x": [(0, 0), (17, 0), (20, 0.36), (27, 0.36), (30, -0.34), (36, -0.34), (39, 0), (60, 0)],
        "regard.z": [(0, -0.05), (12, -0.16), (20, -0.20), (36, -0.16), (40, 0), (60, 0)],
        "cligne": somme(clignements(40, 53), [(0, 0), (13, 0), (15, 1), (17, 1), (20, 0), (60, 0)]),
        "plisser": [(0, 0.3), (10, 0.3), (18, 0), (40, 0), (46, 0.6), (52, 0.6), (59, 0), (60, 0)],
        "sourcils.z": [(0, 0.05), (14, 0.02), (20, 0.10), (36, 0.10), (41, 0.0), (46, 0.09), (52, 0.07), (59, 0), (60, 0)],
        "oreilles.avant": [(0, -10), (8, -12), (16, 0), (24, 6), (36, 4), (46, 7), (59, 0), (60, 0)],
        "queue.leve": [(0, 16), (8, 20), (18, 0), (26, 18), (36, 14), (46, 14), (58, 0), (60, 0)],
        "queue.cote": somme([(0, 0), (16, 0), (25, 24), (33, -22), (40, 0), (60, 0)], lambda f: 24 * window(f, 38, 44, 50, 57) * onde(f - 38, 8)),
    }
    fin = [(41, bras((1.62, -0.88, 2.92), (0.10, -0.86, -0.20), (-0.55, -0.10, 0.83), (0.80, 0.45, -0.60))), (47, q.tada), (52, decale(q.tada, 0.02, 0, 0.02)), (56, q.redescend), (60, REPOS)]
    vol = [(0, q.aile), (8, q.victoire), (13, decale(q.victoire, 0.02, 0.0, 0.0)), (18, q.aile_basse)]
    # les bras moulinent en sens contraire : l'un monte pendant que l'autre descend
    L = vol + [(25, q.aile_haute), (33, q.aile_basse), (37, q.aile)] + fin
    R = vol + [(25, decale(q.aile_basse, 0.0, 0.0, 0.05)), (33, q.aile_haute), (37, q.aile)] + fin
    M = [("ouverte",), (52, 59, "repos")]
    return dict(fin=N, pistes=pistes, bras_={"L": L, "R": R}, mains_={"L": M, "R": M}, sortie=6, traine=1.0, ecarter=False)


# ── Il réfléchit : l'index sur le menton, d'un côté, puis de l'autre ──────────
def Thinking(q):
    N = 144
    resp = lambda k: (lambda f: respire(f, 72, k))
    cote = [(0, 1), (54, 1), (72, -1), (120, -1), (138, 1), (144, 1)]                      # + : penché vers sa gauche
    c = lambda k: (lambda f: k * courbe(f, cote))
    coups = (24, 31, 38, 90, 97, 104)                                                     # l'index tapote le menton
    pistes = {
        "corps.x": c(0.055), "bassin.incline": c(2.4), "buste.incline": c(-1.5), "buste.tourne": c(3),
        "corps.z": somme(resp(0.02), [(0, -0.01), (54, -0.01), (63, -0.04), (72, -0.01), (120, -0.01), (129, -0.04), (138, -0.01), (144, -0.01)]),
        "buste.penche": somme(resp(-1.3), 2.0),
        "epaules.hausse": resp(1.4),
        "tete.tourne": c(10), "tete.penche": somme(c(7), lambda f: 0.0),
        "tete.baisse": somme(resp(1.0), [(0, -5), (54, -5), (63, 3), (72, -6), (120, -6), (129, 3), (138, -5), (144, -5)]),
        "regard.x": [(0, 0.30), (20, 0.30), (23, 0.18), (44, 0.18), (47, 0.32), (58, 0.32), (64, -0.30), (86, -0.30), (89, -0.18), (110, -0.18), (113, -0.32), (124, -0.32), (130, 0.30), (144, 0.30)],
        "regard.z": [(0, 0.30), (20, 0.30), (23, 0.24), (44, 0.24), (47, 0.32), (56, 0.30), (61, 0.05), (66, 0.30), (122, 0.30), (127, 0.05), (132, 0.30), (144, 0.30)],
        "cligne": clignements(21, 59, 87, 125),
        "lourdes": [(0, 0.12), (54, 0.12), (63, 0), (72, 0.12), (120, 0.12), (129, 0), (138, 0.12), (144, 0.12)],
        "sourcil_G.z": [(0, 0.075), (54, 0.075), (70, -0.015), (120, -0.015), (136, 0.075), (144, 0.075)],
        "sourcil_D.z": [(0, -0.015), (54, -0.015), (70, 0.075), (120, 0.075), (136, -0.015), (144, -0.015)],
        "oreille_G.avant": [(0, 5), (54, 5), (70, -4), (120, -4), (136, 5), (144, 5)],
        "oreille_D.avant": [(0, -4), (54, -4), (70, 5), (120, 5), (136, -4), (144, -4)],
        # en classe, l'ardoise est juste derrière lui : la queue balance surtout vers sa
        # gauche, sinon l'élève la voit s'y enfoncer
        "queue.cote": lambda f: -9 - 13 * math.cos(2 * pi * f / 72),
        "queue.leve": 5,
    }
    loin = decale(q.menton, 0.03, -0.02, -0.09, y=A.Vector((-0.20, -0.26, 0.94)).normalized())      # la main bascule au poignet : le bout du doigt s'éloigne
    R = [(0, q.menton)] + [k for i in coups for k in ((i - 3, q.menton), (i, loin), (i + 3, q.menton))] + [(144, q.menton)]
    L = [(0, q.hanche), (144, q.hanche)]
    return dict(fin=N, pistes=pistes, bras_={"L": L, "R": R}, mains_={"L": [("poing",)], "R": [("index",)]}, boucle=True, traine=0)


# ── Essayage de lunettes : il les chausse à deux mains, clin d'œil, pouce levé ─
def EquipGlasses(q):
    N = 108                                                              # le site affiche les lunettes à l'image 36
    pistes = {
        "corps.z": [(0, 0), (9, -0.06), (20, 0.0), (31, -0.04), (37, -0.07), (45, 0.03), (51, 0), (57, -0.07), (64, 0.03), (72, 0), (84, 0), (92, -0.03), (102, 0), (108, 0)],
        "corps.x": [(0, 0), (48, 0), (62, -0.05), (82, -0.05), (98, 0), (108, 0)],
        "bassin.incline": [(0, 0), (48, 0), (62, -3), (82, -3), (98, 0), (108, 0)],
        "buste.incline": [(0, 0), (48, 0), (62, 3), (82, 3), (98, 0), (108, 0)],
        "buste.penche": [(0, 0), (9, 5), (20, 4), (30, 8), (37, 9), (44, -5), (52, 0), (57, 4), (64, -5), (82, -4), (94, 0), (108, 0)],
        "buste.tourne": [(0, 0), (50, 0), (62, -5), (82, -5), (98, 0), (108, 0)],
        "epaules.hausse": [(0, 0), (12, 2), (30, 12), (38, 12), (48, 2), (54, 0), (64, 3), (82, 2), (96, 0), (108, 0)],
        "epaules.avance": [(0, 0), (12, 4), (30, 14), (38, 14), (48, 0), (108, 0)],
        "tete.baisse": [(0, 0), (10, 15), (18, 15), (30, 23), (38, 23), (45, -8), (52, -2), (58, 4), (65, -4), (82, -3), (92, 2), (102, 0), (108, 0)],
        "tete.penche": [(0, 0), (52, 0), (64, 10), (82, 9), (97, 0), (108, 0)],
        "tete.tourne": [(0, 0), (52, 0), (64, -6), (82, -5), (97, 0), (108, 0)],
        "regard.z": [(0, 0), (4, -0.30), (20, -0.30), (30, -0.05), (38, 0), (108, 0)],
        "cligne": somme(clignements(3, 88), [(0, 0), (30, 0), (33, 1), (39, 1), (43, 0), (108, 0)]),
        "clin_G": [(0, 0), (62, 0), (65, 1), (76, 1), (80, 0), (108, 0)],
        "plisser": [(0, 0), (56, 0), (64, 0.5), (80, 0.5), (92, 0), (108, 0)],
        "sourcils.z": [(0, 0), (8, 0.04), (24, 0.04), (36, -0.01), (43, 0.09), (54, 0.05), (64, 0.08), (82, 0.05), (96, 0), (108, 0)],
        "oreilles.avant": [(0, 0), (10, 6), (30, 3), (37, -7), (46, 7), (64, 5), (82, 4), (96, 0), (108, 0)],
        "queue.cote": lambda f: 14 * window(f, 4, 12, 28, 38) * onde(f - 4, 24) + 25 * window(f, 42, 50, 78, 94) * onde(f - 42, 10),
        "queue.leve": [(0, 0), (12, 6), (36, 4), (46, 14), (80, 14), (98, 0), (108, 0)],
    }
    recul = decale(q.branche, 0.02, -0.16, 0.0)                                           # les branches glissent le long du visage
    monte = [(4, REPOS), (12, q.devant), (19, decale(q.devant, 0.03, -0.02, 0.06)), (30, recul), (36, q.branche), (39, q.branche)]
    lache = bras((1.86, -0.96, 3.72), (0.22, -0.40, 0.89), (-0.62, -0.76, 0.05), (0.85, 0.30, -0.70))
    L = [(0, REPOS)] + monte + [(48, lache), (57, decale(q.pouce, 0.02, 0.04, -0.22)), (63, q.pouce), (70, decale(q.pouce, 0.0, -0.02, 0.03)), (82, q.pouce), (91, q.redescend), (101, REPOS), (108, REPOS)]
    R = [(0, REPOS)] + monte + [(49, lache), (56, bras((1.76, -0.70, 3.05), (-0.45, -0.50, -0.45), (-0.55, 0.80, 0.0), (1.0, 0.4, 0.0))), (63, q.hanche), (83, q.hanche), (91, q.quitte), (101, REPOS), (108, REPOS)]
    return dict(fin=N, pistes=pistes, bras_={"L": L, "R": R}, sortie=10,
                mains_={"L": [("repos",), (5, 13, "pince"), (39, 44, "ouverte"), (51, 60, "pouce"), (84, 95, "repos")], "R": [("repos",), (5, 13, "pince"), (39, 44, "ouverte"), (52, 61, "poing"), (84, 95, "repos")]})


# ── Essayage d'un haut : il se frotte le ventre… et hop, il parade ────────────
def EquipTop(q):
    N = 120                                                              # le site change le vêtement à l'image 45
    frotte = lambda f: window(f, 14, 18, 33, 38) * onde(f - 14, 12)
    pistes = {
        "corps.z": [(0, 0), (9, -0.03), (16, 0), (33, 0), (40, -0.20), (47, 0.07), (54, -0.02), (62, 0), (72, -0.03), (79, 0), (86, -0.03), (94, 0), (102, -0.03), (112, 0), (120, 0)],
        "corps.x": [(0, 0), (58, 0), (67, 0.05), (74, 0.05), (83, -0.05), (90, -0.05), (102, 0), (120, 0)],
        "corps.tourne": [(0, 0), (57, 0), (67, 12), (74, 12), (84, -12), (91, -12), (103, 0), (120, 0)],
        "buste.tourne": somme([(0, 0), (57, 0), (67, 6), (74, 6), (84, -6), (91, -6), (103, 0), (120, 0)], lambda f: 2.0 * frotte(f)),
        "bassin.incline": [(0, 0), (58, 0), (67, 2.5), (74, 2.5), (83, -2.5), (90, -2.5), (102, 0), (120, 0)],
        "buste.penche": [(0, 0), (12, 4), (34, 4), (40, 13), (47, -9), (56, -4), (92, -5), (104, 0), (120, 0)],
        "epaules.hausse": [(0, 0), (40, -4), (47, 9), (56, 4), (92, 4), (104, 0), (120, 0)],
        "tete.baisse": somme([(0, 0), (12, 15), (33, 14), (40, 19), (47, -7), (53, 4), (60, 11), (74, 9), (78, 4), (91, 9), (97, -3), (106, 1), (114, 0), (120, 0)], 0),
        "tete.penche": somme([(0, 0), (40, 0), (54, 0), (68, -6), (75, -6), (85, 6), (91, 6), (103, 0), (120, 0)], lambda f: 3.5 * frotte(f)),
        "tete.tourne": [(0, 0), (54, 0), (67, -6), (74, -6), (84, 6), (91, 6), (102, 0), (120, 0)],
        "regard.z": [(0, 0), (4, -0.32), (36, -0.32), (42, 0), (51, 0), (55, -0.34), (90, -0.30), (95, 0), (120, 0)],
        "regard.x": [(0, 0), (56, 0), (66, -0.16), (74, -0.16), (83, 0.16), (90, 0.16), (95, 0), (120, 0)],
        "cligne": somme(clignements(4, 53, 78, 106), [(0, 0), (36, 0), (40, 1), (44, 1), (47, 0), (120, 0)]),
        "plisser": [(0, 0), (44, 0), (50, 0.35), (60, 0.2), (92, 0.3), (97, 0.6), (104, 0.5), (112, 0), (120, 0)],
        "sourcils.z": [(0, 0), (10, 0.02), (34, 0.02), (40, -0.03), (47, 0.10), (60, 0.07), (92, 0.05), (106, 0), (120, 0)],
        "oreilles.avant": [(0, 0), (12, 5), (34, 4), (40, -12), (47, 9), (60, 5), (92, 5), (106, 0), (120, 0)],
        "queue.cote": lambda f: 13 * window(f, 4, 12, 32, 38) * onde(f - 4, 24) + 26 * window(f, 42, 48, 94, 110) * onde(f - 42, 11),
        "queue.leve": [(0, 0), (12, 4), (38, 0), (47, 16), (94, 14), (110, 0), (120, 0)],
    }
    haut, bas_ = decale(q.ventre, 0.0, 0.0, 0.13), decale(q.ventre, 0.0, 0.0, -0.13)
    arrive = decale(q.ventre, 0.24, -0.04, 0.10, y=A.Vector((-0.80, -0.50, 0.10)).normalized())
    serre = bras((1.12, -1.36, 3.02), (-0.72, -0.40, 0.50), (-0.35, 0.92, 0.05), (0.95, 0.05, -0.60))

    def cote(i):
        va = [(18, (haut, bas_)[i]), (24, (bas_, haut)[i]), (30, (haut, bas_)[i]), (35, q.ventre)]
        return [(0, REPOS), (3, REPOS), (9, arrive), (13, q.ventre), *va, (40, serre), (47, q.tada), (53, decale(q.tada, 0.02, 0.0, 0.02)), (59, bras((1.80, -0.66, 3.00), (-0.35, -0.55, -0.30), (-0.55, 0.80, 0.0), (1.0, 0.4, 0.0))),
                (65, q.hanche), (95, q.hanche), (102, q.quitte), (112, REPOS), (120, REPOS)]
    M = [("repos",), (4, 12, "douce"), (40, 46, "ouverte"), (55, 63, "poing"), (95, 107, "repos")]
    return dict(fin=N, pistes=pistes, bras_={"L": cote(0), "R": cote(1)}, mains_={"L": M, "R": M}, sortie=10, traine=1.0)


# ── « Par ici ! » : il montre la porte, et nous regarde ──────────────────────
def Point(q):
    N = 48
    vers = [(0, 0), (4, 0), (12, 1), (25, 1), (34, 0), (48, 0)]                             # 1 : il regarde la porte
    v = lambda k: (lambda f: k * courbe(f, vers))
    la = lambda f: bump(f, 10, 18) + bump(f, 18, 26)                                      # « là, là ! »
    pistes = {
        "corps.x": somme(0.05, v(0.025)), "bassin.incline": 2.4, "corps.incline": somme(2.0, v(1.2)),
        "corps.z": somme([(0, 0), (4, 0), (9, -0.035), (14, 0), (26, 0), (31, -0.02), (37, 0), (48, 0)], lambda f: 0.02 * la(f)),
        "buste.tourne": somme(8, v(4)), "buste.penche": somme(-2, v(-1.5)),
        "epaule_G.hausse": somme(7, lambda f: 3 * la(f)),
        "tete.tourne": somme(-9, v(36)), "tete.penche": somme(6, v(-9)), "tete.baisse": somme([(0, -1), (4, -1), (9, 3), (14, -3), (25, -3), (30, 2), (37, -1), (48, -1)], lambda f: 1.5 * la(f)),
        "regard.x": [(0, 0), (3, 0), (6, 0.42), (22, 0.34), (26, 0.0), (48, 0)], "regard.z": v(0.08),
        "cligne": clignements(4, 27), "plisser": [(0, 0.4), (4, 0.4), (12, 0.1), (25, 0.1), (34, 0.4), (48, 0.4)],
        "sourcils.z": somme(0.045, v(0.03)), "oreilles.avant": somme(5, v(4)),
        "queue.cote": lambda f: -22 * math.cos(2 * pi * f / 12), "queue.leve": 14,
    }
    montre = decale(q.porte, 0.10, 0.03, 0.045)
    L = [(0, q.porte), (10, q.porte), (14, montre), (18, q.porte), (22, montre), (27, q.porte), (48, q.porte)]
    R = [(0, q.hanche), (48, q.hanche)]
    return dict(fin=N, pistes=pistes, bras_={"L": L, "R": R}, mains_={"L": [("index",)], "R": [("poing",)]}, boucle=True, traine=0)


# ── La marche : pas et trajet d'origine ; bras souples, oreilles et queue vivantes ──
def Walk(q):
    N = 16                                                               # pied gauche posé à 0, droit à 8 : le site y cale les pas
    pistes = {
        "tete.penche": lambda f: 2.2 * math.cos(2 * pi * f / 16), "tete.baisse": lambda f: 1.5 * math.cos(4 * pi * (f - 2) / 16),
        "oreilles.avant": lambda f: -6 * math.cos(4 * pi * (f - 3) / 16) - 3, "queue.cote": lambda f: 17 * math.sin(2 * pi * f / 16), "queue.leve": lambda f: 8 + 4 * math.cos(4 * pi * (f - 3) / 16),
    }
    a, b = q.pas_avant, q.pas_arriere
    return dict(fin=N, pistes=pistes, bras_={"L": [(0, b), (8, a), (16, b)], "R": [(0, a), (8, b), (16, a)]}, mains_={"L": [("repos",)], "R": [("repos",)]}, boucle=True, depuis="origine", gains={"oreilles": 0, "queue": 0})


# ── Au tableau : il se tourne vers l'ardoise, écrit une ligne, se retourne ────
class Classe:
    """La salle de classe vue depuis Milo (cf. classroomEntrance.ts : place, orientation et échelle) :
    l'ardoise est un plan. n : vers l'ardoise ; u : vers la droite du tableau."""
    SPOT_Z, YAW, ECHELLE, ARDOISE = 1.4, -0.4, 0.45, 0.44
    N = A.Vector((sin(YAW), math.cos(YAW), 0))
    U = A.Vector((math.cos(YAW), -sin(YAW), 0))
    DISTANCE = (SPOT_Z - ARDOISE) / ECHELLE                               # de Milo à l'ardoise
    # la craie dans la main (repère de l'os : Y vers le bout des doigts) ; les mêmes nombres sont dans ChalkFx.component.tsx
    CRAIE_POS, CRAIE_ROT, CRAIE_LONG = (-0.258, 0.487, 0.400), (0.9045, 0.0, 0.4682), 0.55

    @classmethod
    def point(cls, u, d, z):
        """Un point : u le long de l'ardoise, d devant elle, z la hauteur"""
        p = cls.U * u + cls.N * (cls.DISTANCE - d)
        p.z = z
        return p

    @classmethod
    def bout_local(cls):
        rx, _, rz = cls.CRAIE_ROT
        d = A.Vector((-sin(rz), math.cos(rz) * math.cos(rx), math.cos(rz) * sin(rx)))
        return A.Vector(cls.CRAIE_POS) + d * (cls.CRAIE_LONG / 2)

    @classmethod
    def ecrit(cls, u, d, z):
        """Pose du bras gauche qui met le bout de la craie à ce point"""
        haut = A.Vector((0, 0, 1))
        y = (cls.N * 0.72 + haut * 0.60 - cls.U * 0.10).normalized()                      # la main de profil : on voit la craie dépasser
        paume = (cls.U * 0.72 + cls.N * 0.42 - haut * 0.42).normalized()
        m = A.matrice_main(A.Vector((0, 0, 0)), y, paume).to_3x3()
        return bras(cls.point(u, d, z) - m @ cls.bout_local(), y, paume, -cls.U * 0.75 - cls.N * 0.25 - haut * 0.75, "monde")


def writingBoard(q):
    N = 92                                                               # craie en main 10 → 78 ; boucle 20 → 68 ; elle touche l'ardoise jusqu'à 56
    racine = [A.origine()["writingBoard"][(A.canal("root", "location"), i)] for i in range(2)]
    boucle = lambda f: rise(f, 4, 13) * (1 - rise(f, 69, 84))
    pistes = {
        # il pivote presque sur place : plus près, son museau entrait dans l'ardoise
        "racine.x": lambda f: -0.35 * racine[0][int(f)], "racine.y": lambda f: -1.0 * racine[1][int(f)] - 0.16 * window(f, 68, 72, 74, 86),
        "queue.cote": lambda f: 14 * boucle(f) * onde(f - 20, 24), "queue.leve": lambda f: 8 * boucle(f),
        "oreilles.avant": lambda f: 5 * boucle(f),
        "tete.tourne": lambda f: 17 * boucle(f), "tete.penche": lambda f: 3 * boucle(f) * onde(f - 20, 48), "regard.x": lambda f: 0.25 * boucle(f), "regard.z": lambda f: -0.16 * boucle(f),
    }
    u0, large, z0 = -1.06, 0.50, 3.92

    def craie(f):
        """Où est le bout de la craie (u, distance à l'ardoise, hauteur)"""
        if f <= 56:                                                       # six boucles, comme des « e »
            t = (f - 20) / 36
            a = 2 * pi * 6 * t
            return u0 + large * t - 0.045 * sin(a), -0.01, z0 + 0.075 * (1 - math.cos(a))
        t = rise(f, 56, 68)                                               # elle se lève et revient au début de la ligne
        return u0 + large * (1 - t), -0.01 + 0.26 * bump(f, 56, 68), z0
    ecrit = [(f, Classe.ecrit(*craie(f))) for f in range(20, 69)]
    leve = Classe.ecrit(u0 - 0.04, 0.32, z0 - 0.04)
    L = [(0, REPOS), (3, REPOS), (10, q.passage), (16, leve), *ecrit, (71, leve), (77, q.passage), (84, decale(REPOS, 0.03, -0.05, 0.03)), (89, REPOS), (92, REPOS)]
    R = [(0, REPOS), (6, REPOS), (13, q.quitte), (19, q.hanche), (69, q.hanche), (76, q.quitte), (85, REPOS), (92, REPOS)]
    return dict(fin=N, pistes=pistes, bras_={"L": L, "R": R}, depuis="origine", gains={"oreilles": 0, "queue": 0}, traine=0, ecarter=False,
                mains_={"L": [("repos",), (3, 11, "craie"), (78, 87, "repos")], "R": [("repos",), (8, 18, "poing"), (70, 81, "repos")]})


SCENARIOS = {f.__name__: f for f in (Idle, Idle2, Idle3, Hello, HatLook, Success, Explaining, Disapointed, Arrival, Thinking, EquipGlasses, EquipTop, Point, Walk, writingBoard)}
SCENARIOS["67"] = Six_sept

if P.get("restaurer"):
    A.restaurer(*P["restaurer"])
    result = {"restaurées": P["restaurer"]}
else:
    result = {}
    poses = Poses()
    for nom in P.get("faire", SCENARIOS):
        result[nom] = fabriquer(nom, **SCENARIOS[nom](poses))
