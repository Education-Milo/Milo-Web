"""Milo : la jointure du majeur se plie enfin avec le doigt.

Défaut du modèle : la base du majeur restait accrochée à l'os de la main (38 % à
mi-phalange, contre 13 % pour l'index et l'annulaire). Main fermée, sa jointure
dépassait toute seule au-dessus du poing : vu de face, un doigt d'honneur.

Correction : le long du majeur, les poids suivent le même profil que ceux de ses
voisins (moyenne de l'index et de l'annulaire, en fonction de la position entre
les articulations). Rien d'autre ne change : ni la forme de la main ouverte, ni
les autres doigts, ni les sommets.

Les poids d'origine sont gardés dans le texte Blender « Milo_poids_majeur_origine
.json » : relancer le script repart toujours d'eux, et PARAMS = {"restore": True}
les remet tels quels. À lancer dans Blender, MiloV15.blend ouvert."""
import bpy, json
import numpy as np

P = globals().get("PARAMS", {})
SAUVE = "Milo_poids_majeur_origine.json"
o = bpy.data.objects["Milo"]
rig = bpy.data.objects["rig"]
vg = o.vertex_groups
noms = [g.name for g in vg]


def poids(i):
    return {noms[g.group]: g.weight for g in o.data.vertices[i].groups if g.weight > 0}


def ecrire(i, w):
    for g in list(o.data.vertices[i].groups):
        if noms[g.group] not in w:
            vg[g.group].remove([i])
    for n, v in w.items():
        vg[n].add([i], v, "REPLACE")


# ── Toujours repartir des poids d'origine ────────────────────────────────────
txt = bpy.data.texts.get(SAUVE)
if txt:
    for i, w in json.loads(txt.as_string()).items():
        ecrire(int(i), w)

co = np.array([list(v.co) for v in o.data.vertices])
co = np.c_[co, np.ones(len(co))] @ np.array(o.matrix_world).T
modifies, rapport = {}, {}


def lisse(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


if P.get("restore"):
    if txt:
        bpy.data.texts.remove(txt)
    result = {"restaure": bool(txt)}
else:
    for s in "LR":
        H = np.linalg.inv(np.array(rig.matrix_world) @ np.array(rig.data.bones[f"DEF-hand.{s}"].matrix_local))
        loc = (co @ H.T)[:, :3]

        def axe(doigt):
            b = [rig.data.bones[f"{doigt}.0{j}.{s}"] for j in (1, 2, 3)]
            pts = [b[0].head_local, b[1].head_local, b[2].head_local, b[2].tail_local]
            return np.array([(np.array([*p, 1]) @ (H @ np.array(rig.matrix_world)).T)[:3] for p in pts])

        def reperer(doigt, idx):
            """Position le long du doigt (0, 1, 2 : articulations, 3 : bout) et distance à son axe, vu du dessus"""
            a = axe(doigt)[:, :2]
            p = loc[idx][:, :2]
            u = np.full(len(idx), -9.0)
            best = np.full(len(idx), 9.0)
            for k in range(3):
                d = a[k + 1] - a[k]
                L2 = (d ** 2).sum()
                t = ((p - a[k]) @ d) / L2
                tc = np.clip(t, -9 if k == 0 else 0, 9 if k == 2 else 1)
                dist = np.linalg.norm(p - (a[k] + tc[:, None] * d), axis=1)
                m = dist < best
                best[m], u[m] = dist[m], k + tc[m]
            return u, best

        main = np.array([i for i, v in enumerate(o.data.vertices)
                         if any(noms[g.group] == f"DEF-hand.{s}" or (noms[g.group].startswith(("f_", "thumb")) and noms[g.group].endswith(f".{s}"))
                                for g in v.groups if g.weight > 0.01)])
        # profil de référence : index et annulaire, près de leur axe
        grille = np.arange(-1.6, 3.01, 0.1)
        prof = []
        for d in ("f_index", "f_ring"):
            u, dist = reperer(d, main)
            pres = main[dist < 0.085]
            uu = u[dist < 0.085]
            W = np.array([[poids(i).get(n, 0) for n in (f"DEF-hand.{s}", f"{d}.01.{s}", f"{d}.02.{s}", f"{d}.03.{s}")] for i in pres])
            W = W / np.maximum(W.sum(1, keepdims=True), 1e-6)
            lignes = []
            for g in grille:
                k = np.exp(-((uu - g) / 0.16) ** 2)
                lignes.append((W * k[:, None]).sum(0) / max(k.sum(), 1e-6))
            prof.append(np.array(lignes))
        prof = (prof[0] + prof[1]) / 2
        # le majeur : même profil, fondu vers les poids d'origine sur les bords et dans la paume
        u, dist = reperer("f_middle", main)
        force = (1 - lisse((dist - 0.10) / 0.05)) * lisse((u + 1.1) / 0.7)
        cible = [f"DEF-hand.{s}", f"f_middle.01.{s}", f"f_middle.02.{s}", f"f_middle.03.{s}"]
        n = 0
        for i, uu, k in zip(main, u, force):
            if k < 0.01:
                continue
            w0 = poids(i)
            r = [float(np.interp(uu, grille, prof[:, c])) for c in range(4)]
            t = sum(r)
            w = {g: v * (1 - k) for g, v in w0.items()}
            for g, v in zip(cible, r):
                w[g] = w.get(g, 0) + k * v / t
            # quatre os au plus par sommet (format du .glb), somme 1
            w = dict(sorted(w.items(), key=lambda x: -x[1])[:4])
            tot = sum(w.values())
            w = {g: v / tot for g, v in w.items() if v / tot > 0.002}
            modifies[int(i)] = w0
            ecrire(int(i), w)
            n += 1
        rapport[s] = n
    if not txt:
        txt = bpy.data.texts.new(SAUVE)
    txt.clear()
    txt.write(json.dumps({str(i): w for i, w in modifies.items()}))
    txt.use_fake_user = True
    o.data.update()
    result = {"sommets corrigés": rapport}
