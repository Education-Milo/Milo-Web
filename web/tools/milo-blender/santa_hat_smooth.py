"""Lisse le bonnet de Noël (`santa_hat`) tel qu'il est dans le fichier, après
des retouches à la main (sculpt) : enlève les bosses de la partie posée sur la
tête sans refaire le bonnet.

Le maillage vient de santa_hat.py, dont il garde la structure :
  - cône : 64 anneaux de 64 sommets (indices i * 64 + j), puis la pointe ;
  - bordure : 64 sections de 14 sommets (même angle j que les anneaux) ;
  - pompon ensuite.

  1. Cône : chaque anneau ne garde que sa forme d'ensemble (basses fréquences
     autour de son centre : les petites bosses disparaissent), puis lissage
     d'un anneau à l'autre. Pleinement dans le bas (sur la tête), de moins en
     moins en montant : le haut et la pointe restent tels quels.
  2. Bordure : trajet lissé (il suit toujours la forme générale), section
     ronde d'épaisseur régulière, fourrure à peine bombée.
  3. La base du cône est recollée dans la bordure.

PARAMS optionnels : {"keep_ring": 30, "fade_to": 44}."""
import bpy, math
import numpy as np
from mathutils import Vector, noise

P = globals().get("PARAMS", {})
NAME = "santa_hat"
RINGS, SEG, TS = 64, 64, 14
KEEP = P.get("keep_ring", 30)      # anneaux 0..KEEP : lissage complet
FADE_TO = P.get("fade_to", 44)     # au-delà : intact
TILT_SIDE, TILT_FRONT = math.radians(22.5), math.radians(10)


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def lowpass_ring(points, keep):
    """Garde les `keep` premières harmoniques d'une courbe fermée (N, 3)"""
    spec = np.fft.rfft(points, axis=0)
    spec[keep + 1:] = 0
    return np.fft.irfft(spec, n=len(points), axis=0)


hat = bpy.data.objects[NAME]
if bpy.context.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")
me = hat.data
n_cone = RINGS * SEG
tip_i = n_cone
brim0 = n_cone + 1
assert len(me.vertices) >= brim0 + SEG * TS, "maillage inattendu : relancer santa_hat.py"
co = np.array([v.co[:] for v in me.vertices], dtype=float)
before = co.copy()

# --- 1. cône
rings = co[:n_cone].reshape(RINGS, SEG, 3).copy()
centers = rings.mean(axis=1)
offsets = rings - centers[:, None, :]
filtered = np.empty_like(offsets)
for i in range(RINGS):
    keep = 3 if i <= 20 else int(3 + (i - 20) * 0.25)
    filtered[i] = lowpass_ring(offsets[i], keep)
# lissage d'un anneau à l'autre (centres et formes), gaussien
def gauss_rows(a, sigma):
    k = np.arange(-3, 4)
    w = np.exp(-0.5 * (k / sigma) ** 2)
    w /= w.sum()
    out = a.copy()
    for i in range(len(a)):
        idx = np.clip(i + k, 0, len(a) - 1)
        out[i] = np.tensordot(w, a[idx], axes=(0, 0))
    return out
centers_s = gauss_rows(centers, 1.4)
filtered_s = gauss_rows(filtered, 1.4)
new_rings = centers_s[:, None, :] + filtered_s
amount = np.array([1.0 if i <= KEEP else 1 - smooth((i - KEEP) / (FADE_TO - KEEP)) for i in range(RINGS)])
rings = rings + (new_rings - rings) * amount[:, None, None]
# passe douce sur tout le cône (pointe comprise) : seules les toutes petites
# bosses (traces de brosse) s'en vont, la forme ne bouge pas
centers = rings.mean(axis=1)
offsets = np.stack([lowpass_ring(rings[i] - centers[i], 8) for i in range(RINGS)])
gentle = gauss_rows(centers, 0.9)[:, None, :] + gauss_rows(offsets, 0.9)
gentle[-1] = rings[-1]          # (le dernier anneau tient la pointe et le pompon)
rings = gentle

# --- 2. bordure
brim = co[brim0:brim0 + SEG * TS].reshape(SEG, TS, 3)
b_centers = brim.mean(axis=1)
n = Vector((math.tan(TILT_SIDE), math.tan(TILT_FRONT), 1)).normalized()
nn = np.array(n[:])
b_centers = lowpass_ring(b_centers, 6)
C = b_centers.mean(axis=0)
# épaisseur : médiane des sections retouchées (régulière partout)
rad_r, rad_n = [], []
for j in range(SEG):
    o = b_centers[j] - C
    o -= nn * o.dot(nn)
    o /= np.linalg.norm(o)
    d = brim[j] - brim[j].mean(axis=0)
    rad_r.append(np.abs(d @ o).max())
    rad_n.append(np.abs(d @ nn).max())
RR, RN = float(np.median(rad_r)), float(np.median(rad_n))
new_brim = np.empty_like(brim)
outs = []
for j in range(SEG):
    o = b_centers[j] - C
    o -= nn * o.dot(nn)
    o /= np.linalg.norm(o)
    outs.append(o)
    for k in range(TS):
        a = 2 * math.pi * k / TS
        d = o * math.cos(a) * RR + nn * math.sin(a) * RN
        p = b_centers[j] + d
        q = Vector(p) * 4.0
        fluff = 0.012 * noise.noise(q) + 0.006 * noise.noise(q * 2.4)
        new_brim[j, k] = p + d / np.linalg.norm(d) * fluff

# --- 3. base du cône recollée à l'intérieur de la bordure
for j in range(SEG):
    inside = b_centers[j] - outs[j] * (RR * 0.45)
    rings[0, j] = inside
for i in range(1, 5):
    f = smooth(i / 5)
    for j in range(SEG):
        anchor = b_centers[j] - outs[j] * (RR * 0.45)
        rings[i, j] = anchor + (rings[i, j] - anchor) * f

co[:n_cone] = rings.reshape(-1, 3)
co[brim0:brim0 + SEG * TS] = new_brim.reshape(-1, 3)
for v, p in zip(me.vertices, co):
    v.co = p
me.update()
moved = np.linalg.norm(co - before, axis=1)
result = {"moved_verts": int((moved > 0.002).sum()), "max_move": round(float(moved.max()), 3),
          "brim_radii": [round(RR, 3), round(RN, 3)]}
