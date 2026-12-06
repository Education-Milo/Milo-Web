"""Manteau du Père Noël de Milo (`santa_coat`) : velours rouge, col châle en
fourrure blanche croisé en V qui descend jusqu'en bas du devant, bordure de
fourrure en bas et aux poignets, ceinture noire et grosse boucle dorée (cf. la
photo de référence : veste de Père Noël).

Même base que le pull (le torse et les bras de Milo, épaissis, poids du
squelette conservés) : le script lance hoodie_body.py puis hoodie_shell.py,
réglés pour un manteau (plus long, plus épais, sans bords côtelés), puis pose
par-dessus la fourrure, la ceinture et la boucle. Le devant reste fermé : le
creux du V est en velours rouge, comme le pan croisé de la photo.

Relancer le script remplace le manteau existant. À lancer dans Blender,
MiloV15.blend ouvert, en pose de repos (rig en mode REST ou action sans effet).
Repère du rig : Milo regarde -Y, sa gauche est +X, Z en haut."""
import bpy, bmesh, math
from mathutils import Vector, kdtree, noise
from mathutils.bvhtree import BVHTree

P = globals().get("PARAMS", {})
NAME = "santa_coat"
TOOLS = P.get("tools", "/home/luca-giglio/Bureau/Milo-Web/web/tools/milo-blender")
HEM_LOW = P.get("hem_low", 1.42)       # bas du velours (le pull : 1.6)
FLARE = P.get("flare", 0.1)            # le bas s'évase un peu
THICK = P.get("thick", 0.14)           # écart avec le corps (manteau épais)
RED = P.get("red", "#B3121F")          # même rouge que le bonnet (Bonnet_Rouge)
FUR = P.get("fur", "#F7F6F1")          # même blanc cassé que la bordure du bonnet (Bonnet_Fourrure)
BELT = P.get("belt", {"z": 2.8, "height": 0.27, "thick": 0.045})
COLLAR = P.get("collar", {"width": 0.38, "height": 0.12})       # col châle
PLACKET = P.get("placket", {"width": 0.32, "height": 0.12, "x": -0.03})   # bande du devant
HEM = P.get("hem", {"up": 0.3, "down": 0.06, "out": 0.13, "in": 0.1})      # bordure du bas
CUFF = P.get("cuff", {"up": 0.3, "down": 0.04, "out": 0.13, "in": 0.1})    # poignets
V_POINT = P.get("v_point", 0.16)       # pointe du V : au-dessus de la ceinture
FLUFF = P.get("fluff", {"scale": 4.5, "amount": 0.036})
BUCKLE = P.get("buckle", {"w": 0.5, "h": 0.54, "inner_w": 0.2, "inner_h": 0.28, "depth": 0.06})
UP = Vector((0, 0, 1))


def run(script, params):
    g = {"PARAMS": params, "__name__": "__milo__"}
    exec(open(f"{TOOLS}/{script}").read(), g)
    return g.get("result")


def srgb(hex_):
    def lin(c):
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(lin(int(hex_[i:i + 2], 16)) for i in (1, 3, 5))


def material(name, hex_, rough, metal=0.0, sheen=0.0, two_sided=False):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    col = srgb(hex_)
    b.inputs["Base Color"].default_value = (*col, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Sheen Weight"].default_value = sheen
    b.inputs["Sheen Roughness"].default_value = 0.5
    b.inputs["Sheen Tint"].default_value = (*col, 1)
    m.diffuse_color = (*col, 1)
    # (le velours n'a qu'une couche : visible des deux côtés ; fourrure,
    # ceinture et boucle sont des volumes fermés)
    m.use_backface_culling = not two_sided
    return m


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def catmull(points, n, closed=False):
    pts = [Vector(p) for p in points]
    if closed:
        pts = [pts[-1]] + pts + [pts[0], pts[1]]
    else:
        pts = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    segs = len(pts) - 3
    out = []
    for k in range(n):
        t = k / (n if closed else n - 1) * segs
        i = min(int(t), segs - 1)
        f = t - i
        p0, p1, p2, p3 = pts[i:i + 4]
        out.append(0.5 * ((2 * p1) + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f
                          + (-p0 + 3 * p1 - 3 * p2 + p3) * f ** 3))
    return out


def resample(pts, step, closed=False):
    """Points régulièrement espacés le long de la ligne"""
    seq = pts + [pts[0]] if closed else pts
    acc = [0.0]
    for a, b in zip(seq, seq[1:]):
        acc.append(acc[-1] + (b - a).length)
    total = acc[-1]
    n = max(3, int(round(total / step)))
    out, j = [], 0
    for k in range(n if closed else n + 1):
        d = total * k / n
        while j < len(acc) - 2 and acc[j + 1] < d:
            j += 1
        f = (d - acc[j]) / max(acc[j + 1] - acc[j], 1e-9)
        out.append(seq[j].lerp(seq[j + 1], f))
    return out


rig = bpy.data.objects["rig"]
prev_pose = rig.data.pose_position
rig.data.pose_position = "REST"
bpy.context.view_layer.update()
try:
    # ── 1. Corps du manteau : base du pull, plus longue et plus épaisse ─────
    body_info = run("hoodie_body.py", {"hem_low": HEM_LOW, "flare": FLARE, "target_verts": P.get("target_verts", 2600)})
    shell_info = run("hoodie_shell.py", {"thick": THICK, "rim": 0.07, "band_bulge": 0.0,
                                         "band_rings": {"cuff": 0, "hem": 0, "neck": 0}})
    base = bpy.data.objects["__hoodie_base"]
    me = base.data

    mat_red = material("Manteau_Rouge", RED, 0.82, two_sided=True)       # (comme le bonnet : sans reflet satiné)
    mat_fur = material("Manteau_Fourrure", FUR, 0.95)
    mat_belt = material("Manteau_Ceinture", "#16151A", 0.42)
    mat_gold = material("Manteau_Or", "#E9B54E", 0.26, metal=1.0)
    me.materials.clear()
    for m in (mat_red, mat_fur, mat_belt, mat_gold):
        me.materials.append(m)
    MAT_RED, MAT_FUR, MAT_BELT, MAT_GOLD = 0, 1, 2, 3
    me.polygons.foreach_set("material_index", [MAT_RED] * len(me.polygons))

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.normal_update()
    bm.verts.ensure_lookup_table()
    dl = bm.verts.layers.deform.verify()
    shell_verts = list(bm.verts)
    kd = kdtree.KDTree(len(shell_verts))
    for v in shell_verts:
        kd.insert(v.co, v.index)
    kd.balance()
    bvh = BVHTree.FromBMesh(bm)

    def blend_weights(co, k=8):
        """Poids du squelette au point `co` : moyenne des sommets du manteau les
        plus proches, pondérée par la distance (pas de saut d'un sommet à l'autre)"""
        acc, tot = {}, 0.0
        for _, idx, d in kd.find_n(co, k):
            w0 = 1.0 / (d + 0.03) ** 2
            tot += w0
            for g, w in shell_verts[idx][dl].items():
                acc[g] = acc.get(g, 0.0) + w * w0
        return {g: w / tot for g, w in acc.items() if w / tot > 1e-3}

    def smooth_line(ws, closed, passes=4):
        """Poids lissés le long d'une bande : ses tranches voisines bougent ensemble
        (sinon la ceinture fait des marches quand le dos se plie)"""
        n = len(ws)
        for _ in range(passes):
            new = []
            for i in range(n):
                a = ws[i - 1] if (closed or i > 0) else ws[i]
                b = ws[(i + 1) % n] if (closed or i < n - 1) else ws[i]
                keys = set(a) | set(ws[i]) | set(b)
                new.append({g: (a.get(g, 0.0) + 2 * ws[i].get(g, 0.0) + b.get(g, 0.0)) / 4 for g in keys})
            ws = new
        return ws

    def set_weights(v, ws):
        for g, w in ws.items():
            v[dl][g] = w

    def outer_hit(target, out_dir):
        """Point de la face extérieure du manteau vers `target`, vu depuis `out_dir`"""
        out_dir = out_dir.normalized()
        loc, nrm, _, _ = bvh.ray_cast(target + out_dir * 3.0, -out_dir)
        if loc is None:
            loc, nrm, _, _ = bvh.find_nearest(target)
        if nrm.dot(out_dir) < 0:
            nrm = -nrm
        return loc, nrm

    def front(x, z):
        return outer_hit(Vector((x, 0.0, z)), Vector((0, -1, 0)))

    def fluff(p, amount=None):
        q = p * FLUFF["scale"]
        a = FLUFF["amount"] if amount is None else amount
        return a * (noise.noise(q) * 0.7 + noise.noise(q * 2.3 + Vector((3.1, 1.7, 5.3))) * 0.3)

    def boundary_loops():
        seen, out = set(), []
        for e in bm.edges:
            if not e.is_boundary or e in seen:
                continue
            start = e.verts[0]
            order, prev, cur = [start], None, start
            while True:
                nxt = [x.other_vert(cur) for x in cur.link_edges if x.is_boundary and x.other_vert(cur) is not prev]
                for x in cur.link_edges:
                    if x.is_boundary:
                        seen.add(x)
                if not nxt or nxt[0] is start:
                    break
                prev, cur = cur, nxt[0]
                order.append(cur)
            out.append(order)
        return out

    def sweep(frames, profile, mat, closed=False, weight_from=None, cap=True):
        """Profil (liste de (s, n) dans le repère local) balayé le long des
        repères (p, s_dir, n_dir) ; poids pris au point de la ligne (ou à
        `weight_from` : l'objet bouge alors d'un bloc)"""
        rings = []
        ws = smooth_line([blend_weights(weight_from if weight_from is not None else fr[0]) for fr in frames],
                         closed, passes=6)
        for i, (p, s_dir, n_dir, scale) in enumerate(frames):
            ring = []
            for s, n in profile(i, len(frames)):
                co = p + s_dir * (s * scale) + n_dir * n
                v = bm.verts.new(co)
                set_weights(v, ws[i])
                ring.append(v)
            rings.append(ring)
        m = len(rings[0])
        segs = len(rings) if closed else len(rings) - 1
        for i in range(segs):
            a, b = rings[i], rings[(i + 1) % len(rings)]
            for j in range(m):
                f = bm.faces.new([a[j], a[(j + 1) % m], b[(j + 1) % m], b[j]])
                f.material_index = mat
                f.smooth = True
        if cap and not closed:
            for ring, rev, w_end in ((rings[0], True, ws[0]), (rings[-1], False, ws[-1])):
                c = bm.verts.new(sum((v.co for v in ring), Vector()) / m)
                set_weights(c, w_end)
                for j in range(m):
                    q = [ring[j], ring[(j + 1) % m], c]
                    f = bm.faces.new(list(reversed(q)) if rev else q)
                    f.material_index = mat
                    f.smooth = True
        return rings

    def surface_frames(pts, closed=False, smooth_n=10):
        """Repères posés sur le manteau le long de la ligne : (point, côté, normale)"""
        hits = [bvh.find_nearest(p) for p in pts]
        locs = [h[0] for h in hits]
        nrms = []
        for p, h in zip(pts, hits):
            n = h[1].copy()
            # normale tournée vers l'extérieur : à l'opposé de l'axe du torse
            # (ou du bras), un peu vers le haut sur les épaules
            if abs(h[0].x) < 1.4:
                ref = h[0] - Vector((0, -0.25, h[0].z))
                ref.z = 0.0
                if h[0].z > 3.9:
                    ref = ref.normalized() + UP * 0.8
            else:
                ref = Vector((math.copysign(1, h[0].x), 0, 0))
            if n.dot(ref) < 0:
                n = -n
            nrms.append(n)
        for _ in range(smooth_n):
            nn = []
            for i in range(len(nrms)):
                a = nrms[i - 1] if (closed or i > 0) else nrms[i]
                b = nrms[(i + 1) % len(nrms)] if (closed or i < len(nrms) - 1) else nrms[i]
                nn.append((a + nrms[i] * 2 + b).normalized())
            nrms = nn
        frames = []
        for i in range(len(locs)):
            if closed:
                t = locs[(i + 1) % len(locs)] - locs[i - 1]
            else:
                t = locs[min(i + 1, len(locs) - 1)] - locs[max(i - 1, 0)]
            t.normalize()
            n = (nrms[i] - t * nrms[i].dot(t)).normalized()
            frames.append((locs[i], n.cross(t).normalized(), n))
        return frames

    def pillow(width, height, sides=10, sink=0.03, boxy=1.0, taper=None):
        """Profil bombé (demi-ellipse posée sur le tissu, refermée dessous)"""
        def prof(i, n):
            kw, kh = taper(i / max(n - 1, 1)) if taper else (1.0, 1.0)
            out = []
            for j in range(sides + 1):
                phi = math.pi * j / sides
                c, s = math.cos(phi), math.sin(phi)
                c = math.copysign(abs(c) ** boxy, c)
                s = abs(s) ** boxy
                out.append((width / 2 * c * kw, height * s * kh - sink * (1 - s)))
            out.append((-width / 2 * 0.9 * kw, -sink * 1.6))
            out.append((width / 2 * 0.9 * kw, -sink * 1.6))
            return out
        return prof

    def fluff_rings(rings, frames, amount=None, keep_edges=True):
        """Fourrure : petits reliefs irréguliers, le long de la normale du profil"""
        for ring, (p, s_dir, n_dir, _) in zip(rings, frames):
            c = sum((v.co for v in ring), Vector()) / len(ring)
            for v in ring:
                d = v.co - c
                if d.length < 1e-6:
                    continue
                lift = max(0.0, (v.co - p).dot(n_dir))
                w = smoothstep(0.0, 0.05, lift) if keep_edges else 1.0
                v.co += d.normalized() * fluff(v.co, amount) * w

    added = {}

    # ── 2. Bordures de fourrure : bas et poignets ─────────────────────────
    # Un boudin au profil ovale enroule le bord (dehors, dessous, un peu dedans)
    def edge_trim(loop, axis_sign, spec, label):
        lc = sum((v.co for v in loop), Vector()) / len(loop)
        pts = resample(catmull([v.co for v in loop], len(loop) * 2, closed=True), 0.055, closed=True)
        for _ in range(3):
            pts = [(pts[i - 1] + pts[i] * 2 + pts[(i + 1) % len(pts)]) / 4 for i in range(len(pts))]
        if label == "hem":
            axis = UP.copy()
        else:
            axis = Vector((-math.copysign(1, lc.x), 0, 0))     # vers l'épaule
        frames = []
        for i, b in enumerate(pts):
            radial = b - lc
            radial = (radial - axis * radial.dot(axis)).normalized()
            edge = b + radial * 0.07                            # bord extérieur (la tranche fait 0.07)
            mid_r = (spec["out"] - spec["in"]) / 2
            mid_a = (spec["up"] - spec["down"]) / 2
            c = edge + radial * mid_r + axis * mid_a
            frames.append((c, axis, radial, 1.0))
        ra = (spec["out"] + spec["in"]) / 2
        aa = (spec["up"] + spec["down"]) / 2
        SIDES = 12
        def prof(i, n):
            return [(aa * math.sin(2 * math.pi * j / SIDES), ra * math.cos(2 * math.pi * j / SIDES)) for j in range(SIDES)]
        rings = []
        ws = smooth_line([blend_weights(c - r_dir * mid_r) for c, a_dir, r_dir, _ in frames], True, passes=4)
        for i, (c, a_dir, r_dir, _) in enumerate(frames):
            ring = []
            for s, nn in prof(0, 0):
                # boudin un peu aplati contre le tissu, rond dehors
                if nn < 0:
                    nn *= 0.85
                v = bm.verts.new(c + a_dir * s + r_dir * nn)
                set_weights(v, ws[i])
                ring.append(v)
            rings.append(ring)
        for i in range(len(rings)):
            a, b = rings[i], rings[(i + 1) % len(rings)]
            for j in range(SIDES):
                f = bm.faces.new([a[j], b[j], b[(j + 1) % SIDES], a[(j + 1) % SIDES]])
                f.material_index = MAT_FUR
                f.smooth = True
        for ring, (c, a_dir, r_dir, _) in zip(rings, frames):
            for v in ring:
                d = (v.co - c).normalized()
                v.co += d * fluff(v.co, FLUFF["amount"] * 1.2)
        added[label] = len(rings) * SIDES

    loops = boundary_loops()
    loop_info = []
    for loop in loops:
        c = sum((v.co for v in loop), Vector()) / len(loop)
        kind = "tail" if len(loop) < 12 else ("cuff" if abs(c.x) > 1.5 else ("neck" if c.z > 3.5 else "hem"))
        loop_info.append((kind, loop, c))
    for kind, loop, c in loop_info:
        if kind == "hem":
            edge_trim(loop, 1, HEM, "hem")
        elif kind == "cuff":
            edge_trim(loop, 1, CUFF, "cuff_" + ("L" if c.x > 0 else "R"))

    # ── 3. Encolure : tracé régulier et symétrique (comme hoodie_finish.py) ─
    neck = [Vector(base["__neck"][i:i + 3]) for i in range(0, len(base["__neck"]), 3)]
    nc = sum(neck, Vector()) / len(neck)
    NK = 72
    samples = sorted(((math.atan2(p.y - nc.y, p.x - nc.x), math.hypot(p.x - nc.x, p.y - nc.y), p.z) for p in neck),
                     key=lambda x: x[0])

    def at_angle(th):
        for k in range(len(samples)):
            a0, r0, z0 = samples[k - 1]
            a1, r1, z1 = samples[k]
            if k == 0:
                a0 -= 2 * math.pi
            if a0 <= th <= a1:
                f = (th - a0) / max(a1 - a0, 1e-6)
                return r0 + (r1 - r0) * f, z0 + (z1 - z0) * f
        a0, r0, z0 = samples[-1]
        a1, r1, z1 = samples[0]
        f = (th - a0) / max(a1 + 2 * math.pi - a0, 1e-6)
        return r0 + (r1 - r0) * f, z0 + (z1 - z0) * f

    thetas = [-math.pi + 2 * math.pi * k / NK for k in range(NK)]
    rad = [at_angle(t)[0] for t in thetas]
    hz = [at_angle(t)[1] for t in thetas]
    for _ in range(10):
        rad = [(rad[k - 1] + 2 * rad[k] + rad[(k + 1) % NK]) / 4 for k in range(NK)]
        hz = [(hz[k - 1] + 2 * hz[k] + hz[(k + 1) % NK]) / 4 for k in range(NK)]
    for k in range(NK):
        m = (NK // 2 - k) % NK
        if k < m:
            rad[k] = rad[m] = (rad[k] + rad[m]) / 2
            hz[k] = hz[m] = (hz[k] + hz[m]) / 2

    def neck_point(th, below):
        """Point du manteau sous le bord de l'encolure, à l'angle th"""
        k = (th + math.pi) / (2 * math.pi) * NK
        k0 = int(math.floor(k)) % NK
        f = k - math.floor(k)
        k1 = (k0 + 1) % NK
        r = rad[k0] + (rad[k1] - rad[k0]) * f
        z = hz[k0] + (hz[k1] - hz[k0]) * f
        radial = Vector((math.cos(th), math.sin(th), 0))
        edge = Vector((nc.x + r * math.cos(th), nc.y + r * math.sin(th), z))
        loc, _ = outer_hit(edge + radial * below * 0.6 - UP * below * 0.8, radial + UP * 0.9)
        return loc

    # ── 4. Col châle croisé + bande du devant : une seule ligne de fourrure ─
    # Du bas du devant, elle monte jusqu'à la pointe du V, part vers le côté
    # droit du cou (gauche de l'image), fait le tour de la nuque, redescend du
    # côté gauche et finit glissée sous elle-même, au-dessus de la pointe du V.
    hem_top = HEM_LOW + HEM["up"] * 0.6
    z_v = BELT["z"] + BELT["height"] / 2 + V_POINT
    xf = PLACKET["x"]
    below = COLLAR["width"] * 0.42
    TH_R, TH_L = math.radians(-128), math.radians(-52)
    ctrl = [front(xf, hem_top)[0], front(xf, (hem_top + BELT["z"]) / 2)[0], front(xf, BELT["z"])[0],
            front(xf, z_v)[0], front(xf - 0.2, z_v + 0.42)[0], front(xf - 0.38, z_v + 0.8)[0]]
    ctrl += [neck_point(math.radians(a), below) for a in (-128, -150, -175, 160, 125, 90, 55, 20, -5, -30, -52)]
    ctrl += [front(-xf + 0.38, z_v + 0.8)[0], front(-xf + 0.22, z_v + 0.44)[0], front(xf + 0.02, z_v + 0.08)[0]]
    path = catmull(ctrl, 260)
    path = resample(path, 0.042)
    for _ in range(3):
        for _ in range(5):
            path = [path[0]] + [(path[i - 1] + path[i] * 2 + path[i + 1]) / 4 for i in range(1, len(path) - 1)] + [path[-1]]
        path = [bvh.find_nearest(p)[0] for p in path]
    frames = surface_frames(path)
    n_f = len(frames)
    # largeur : bande du devant plus étroite, col plus large ; le bout glissé
    # sous la bande s'amincit et s'enfonce
    i_v = min(range(n_f), key=lambda i: (frames[i][0] - ctrl[3]).length)
    def width_at(i):
        if i <= i_v:
            return PLACKET["width"]
        t = (i - i_v) / max(n_f - 1 - i_v, 1)
        return PLACKET["width"] + (COLLAR["width"] - PLACKET["width"]) * smoothstep(0.0, 0.15, t) * (1 - smoothstep(0.85, 1.0, t))
    fr4 = [(p, s, n, width_at(i)) for i, (p, s, n) in enumerate(frames)]
    # le bout glissé sous la bande s'aplatit (il disparaît dessous)
    end_taper = lambda t: (1.0 - 0.35 * smoothstep(0.88, 1.0, t), 1.0 - 0.75 * smoothstep(0.84, 1.0, t))
    rings = sweep(fr4, pillow(1.0, COLLAR["height"], sides=9, taper=end_taper), MAT_FUR)
    fluff_rings(rings, fr4)
    added["collar"] = sum(len(r) for r in rings)

    # ── 5. Ceinture : un ruban noir tout autour, posé sur le velours ────────
    ring_pts = []
    for k in range(96):
        a = 2 * math.pi * k / 96
        d = Vector((math.cos(a), math.sin(a), 0))
        ring_pts.append(outer_hit(Vector((0, -0.25, BELT["z"])), d)[0])
    for _ in range(4):
        ring_pts = [(ring_pts[i - 1] + ring_pts[i] * 2 + ring_pts[(i + 1) % 96]) / 4 for i in range(96)]
        ring_pts = [Vector((p.x, p.y, BELT["z"])) for p in ring_pts]
    bframes = surface_frames(ring_pts, closed=True)
    # (le côté du repère doit monter : la hauteur de la ceinture est verticale)
    bframes = [(p, s if s.z > 0 else -s, n, 1.0) for p, s, n in bframes]
    belt_prof = pillow(BELT["height"], BELT["thick"], sides=8, sink=0.02, boxy=0.35)
    rings = sweep(bframes, belt_prof, MAT_BELT, closed=True)
    added["belt"] = sum(len(r) for r in rings)

    # ── 6. Boucle dorée : cadre carré arrondi, le ruban noir au milieu ──────
    b0, n0 = front(0.0, BELT["z"])
    n0 = Vector((n0.x * 0.3, n0.y, n0.z * 0.3)).normalized()
    right = UP.cross(n0).normalized()
    upv = n0.cross(right).normalized()
    back_off = PLACKET["height"] + 0.02
    D = BUCKLE["depth"]

    def rrect(hw, hh, n=40, e=0.22):
        pts = []
        for k in range(n):
            a = 2 * math.pi * (k + 0.5) / n
            c, s = math.cos(a), math.sin(a)
            pts.append((hw * math.copysign(abs(c) ** e, c), hh * math.copysign(abs(s) ** e, s)))
        return pts

    outer = rrect(BUCKLE["w"] / 2, BUCKLE["h"] / 2)
    inner = rrect(BUCKLE["inner_w"] / 2, BUCKLE["inner_h"] / 2)
    BEV = 0.02
    outer_in = rrect(BUCKLE["w"] / 2 - BEV, BUCKLE["h"] / 2 - BEV)
    inner_out = rrect(BUCKLE["inner_w"] / 2 + BEV, BUCKLE["inner_h"] / 2 + BEV)

    buckle_w = blend_weights(b0, k=16)       # la boucle bouge d'un bloc

    def bv(xy, depth):
        v = bm.verts.new(b0 + right * xy[0] + upv * xy[1] + n0 * (back_off + depth))
        set_weights(v, buckle_w)
        return v

    loops_b = [
        [bv(p, 0.0) for p in outer],              # dos, bord extérieur
        [bv(p, D - BEV) for p in outer],          # flanc extérieur
        [bv(p, D) for p in outer_in],             # face avant (chanfrein)
        [bv(p, D) for p in inner_out],
        [bv(p, D - BEV) for p in inner],          # flanc intérieur
        [bv(p, 0.0) for p in inner],              # dos, bord intérieur
    ]
    nb = len(outer)
    for a, b in zip(loops_b, loops_b[1:] + loops_b[:1]):
        for k in range(nb):
            f = bm.faces.new([a[k], a[(k + 1) % nb], b[(k + 1) % nb], b[k]])
            f.material_index = MAT_GOLD
            f.smooth = True
    # le ruban qui passe dans la boucle : plaque noire en retrait
    strap = [bv(p, D * 0.35) for p in rrect(BUCKLE["inner_w"] / 2 + 0.01, BUCKLE["inner_h"] / 2 + 0.01)]
    strap_face = bm.faces.new(strap)
    strap_face.material_index = MAT_BELT
    strap_face.smooth = False
    added["buckle"] = nb * 6 + nb

    # volumes ajoutés (fourrure, ceinture, boucle) : faces tournées vers l'extérieur
    closed = [f for f in bm.faces if f.material_index != MAT_RED and len(f.verts) <= 4]
    bmesh.ops.recalc_face_normals(bm, faces=closed)
    bm.normal_update()
    if strap_face.normal.dot(n0) < 0:        # la plaque du ruban regarde devant
        strap_face.normal_flip()
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    del base["__neck"]

    # ── Objet final ───────────────────────────────────────────────────────
    old = bpy.data.objects.get(NAME)
    if old and old is not base:
        om = old.data
        bpy.data.objects.remove(old)
        if om.users == 0:
            bpy.data.meshes.remove(om)
    base.name = NAME
    me.name = NAME
    base["cache_torse"] = True
    base.parent = rig
    base.parent_type = "OBJECT"
    for m in list(base.modifiers):
        base.modifiers.remove(m)
    arm = base.modifiers.new("Armature", "ARMATURE")
    arm.object = rig
    result = {"verts": len(me.vertices), "faces": len(me.polygons), "parts": added,
              "loops": [(k, len(l), [round(x, 2) for x in c]) for k, l, c in loop_info],
              "body": body_info, "shell": shell_info}
finally:
    rig.data.pose_position = prev_pose
    bpy.context.view_layer.update()
