"""Builds the Truffle pig: a low-poly, 90s-CG-style, fully rigged pig.

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background \
        --python models/pig/build_pig.py

Outputs:
    models/pig/pig.blend          editable source scene
    models/pig/pig_palette.png    the 64x64 banded palette texture
    src/Assets/pig.glb            real-time asset (mesh + skeleton + animations)

The pig faces -Y in Blender (Z up), which becomes +Z in glTF (Y up).
Everything is generated from the numbers in this file, so tweak and re-run.
"""

import math
import os

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
BLEND_PATH = os.path.join(HERE, "pig.blend")
TEXTURE_PATH = os.path.join(HERE, "pig_palette.png")
GLB_PATH = os.path.join(REPO, "src", "Assets", "pig.glb")

FPS = 24

# --------------------------------------------------------------------------
# Palette texture: 8 columns, each a vertical gradient quantised into bands
# (the banding is deliberate: it reads as a 256-colour 90s render).
# --------------------------------------------------------------------------
TEX = 64
BANDS = 16
PALETTE = [  # name, top colour, bottom colour (sRGB 0-255)
    ("body", (250, 178, 186), (190, 104, 122)),
    ("head", (252, 160, 172), (206, 108, 126)),
    ("snout", (255, 134, 158), (216, 98, 124)),
    ("dark", (26, 22, 26), (10, 8, 10)),
    ("white", (255, 255, 255), (214, 214, 226)),
    ("mouth", (172, 52, 76), (108, 26, 46)),
    ("ear_inner", (226, 110, 132), (176, 78, 100)),
    ("lid", (240, 140, 156), (188, 94, 114)),
]
CELL = {name: i for i, (name, _, _) in enumerate(PALETTE)}


def make_texture():
    img = bpy.data.images.new("pig_palette", TEX, TEX, alpha=False)
    px = [0.0] * (TEX * TEX * 4)
    col_w = TEX // len(PALETTE)
    for y in range(TEX):
        band = int(y * BANDS / TEX)
        t = band / (BANDS - 1)  # 0 bottom .. 1 top
        for x in range(TEX):
            _, top, bottom = PALETTE[min(x // col_w, len(PALETTE) - 1)]
            i = (y * TEX + x) * 4
            for c in range(3):
                px[i + c] = (bottom[c] + (top[c] - bottom[c]) * t) / 255.0
            px[i + 3] = 1.0
    img.pixels = px
    img.filepath_raw = TEXTURE_PATH
    img.file_format = "PNG"
    img.save()
    img.pack()
    return img


def cell_uv(cell, t):
    u = (CELL[cell] + 0.5) / len(PALETTE)
    v = 0.04 + 0.92 * max(0.0, min(1.0, t))
    return (u, v)


# --------------------------------------------------------------------------
# Mesh accumulation
# --------------------------------------------------------------------------
V = []        # vertex positions
VW = []       # per-vertex weights {bone: weight}
VT = []       # per-vertex gradient parameter 0..1
F = []        # faces (vertex index tuples)
FCELL = []    # per-face palette cell
FSMOOTH = []  # per-face smooth flag


def smoothstep(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def hat(x, stops):
    """Piecewise-linear blend between named stops [(name, position), ...] ascending."""
    if x <= stops[0][1]:
        return {stops[0][0]: 1.0}
    for (n0, p0), (n1, p1) in zip(stops, stops[1:]):
        if x <= p1:
            k = smoothstep((x - p0) / (p1 - p0))
            return {n0: 1.0 - k, n1: k}
    return {stops[-1][0]: 1.0}


def height_t(p):
    return (p.z - 0.05) / 1.0


def mean(points):
    s = Vector((0, 0, 0))
    for p in points:
        s += p
    return s / len(points)


def newell(points):
    n = Vector((0, 0, 0))
    for i, a in enumerate(points):
        b = points[(i + 1) % len(points)]
        n.x += (a.y - b.y) * (a.z + b.z)
        n.y += (a.z - b.z) * (a.x + b.x)
        n.z += (a.x - b.x) * (a.y + b.y)
    return n


def add_loft(rings, cell, wfn, tfn=height_t, cap0=None, cap1=None, smooth=True,
             cellfn=None, inside=None, cap_cell=None, caps_flat=False):
    """Skin a list of rings (each a list of Vectors, same length) with quads.

    cap0 / cap1 are optional points closing the first / last ring with a fan.
    Winding is fixed automatically so normals face away from the inside.
    """
    base = len(V)
    n = len(rings[0])
    for ring in rings:
        for p in ring:
            V.append(p.copy())
            VW.append(wfn(p))
            VT.append(tfn(p))

    def emit(idx, ref, is_cap=False):
        pts = [V[i] for i in idx]
        c = mean(pts)
        nrm = newell(pts)
        if nrm.dot(c - (inside if inside is not None else ref)) < 0:
            idx = tuple(reversed(idx))
            nrm = -nrm
        F.append(tuple(idx))
        if cellfn is not None:
            FCELL.append(cellfn(c, nrm.normalized()))
        else:
            FCELL.append(cap_cell if (is_cap and cap_cell) else cell)
        FSMOOTH.append(smooth and not (is_cap and caps_flat))

    def ring_idx(i, j):
        return base + i * n + (j % n)

    for i in range(len(rings) - 1):
        ref = (mean(rings[i]) + mean(rings[i + 1])) / 2
        for j in range(n):
            emit((ring_idx(i, j), ring_idx(i, j + 1), ring_idx(i + 1, j + 1), ring_idx(i + 1, j)), ref)

    for cap, ri, neighbour in ((cap0, 0, 1), (cap1, len(rings) - 1, len(rings) - 2)):
        if cap is None:
            continue
        ci = len(V)
        V.append(cap.copy())
        VW.append(wfn(cap))
        VT.append(tfn(cap))
        ref = mean(rings[neighbour]) if len(rings) > 1 else None
        for j in range(n):
            emit((ring_idx(ri, j), ring_idx(ri, j + 1), ci), ref, is_cap=True)


def add_grid(rows, cell, wfn, tfn=height_t, inside=None, smooth=True):
    """Skin an open sheet of points (rows of equal length) facing away from `inside`."""
    base = len(V)
    n = len(rows[0])
    for row in rows:
        for p in row:
            V.append(p.copy())
            VW.append(wfn(p))
            VT.append(tfn(p))
    for i in range(len(rows) - 1):
        for j in range(n - 1):
            idx = (base + i * n + j, base + i * n + j + 1, base + (i + 1) * n + j + 1, base + (i + 1) * n + j)
            pts = [V[k] for k in idx]
            if newell(pts).dot(mean(pts) - inside) < 0:
                idx = tuple(reversed(idx))
            F.append(idx)
            FCELL.append(cell)
            FSMOOTH.append(smooth)


def ellipse_y(c, rx, rz, n, phase=0.0):
    """Ring in the XZ plane (for parts lofted along Y)."""
    return [c + Vector((rx * math.cos(phase + 2 * math.pi * j / n), 0, rz * math.sin(phase + 2 * math.pi * j / n)))
            for j in range(n)]


def ellipse_z(c, rx, ry, n, phase=0.0):
    """Ring in the XY plane (for parts lofted along Z)."""
    return [c + Vector((rx * math.cos(phase + 2 * math.pi * j / n), ry * math.sin(phase + 2 * math.pi * j / n), 0))
            for j in range(n)]


def add_ellipsoid_y(c, radii, segs, rings, cell, wfn, power=1.0, **kw):
    """Ellipsoid with poles on the Y axis; power < 1 makes it fuller (barrel-like)."""
    rs = []
    for i in range(1, rings):
        th = math.pi * i / rings
        k = math.sin(th) ** power
        rs.append(ellipse_y(c + Vector((0, -radii[1] * math.cos(th), 0)), radii[0] * k, radii[2] * k, segs,
                            phase=math.pi / segs))
    add_loft(rs, cell, wfn, cap0=c + Vector((0, -radii[1], 0)), cap1=c + Vector((0, radii[1], 0)),
             inside=c, **kw)


def mirror_x(p):
    return Vector((-p.x, p.y, p.z))


# --------------------------------------------------------------------------
# Proportions (metres; pig is ~1.8 long, ~1.3 tall to the ear tips)
# --------------------------------------------------------------------------
BODY_C = Vector((0, 0.08, 0.56))
BODY_R = (0.37, 0.56, 0.36)
HEAD_C = Vector((0, -0.62, 0.76))
HEAD_R = (0.38, 0.35, 0.36)
EYE_C = Vector((0.175, -0.895, 0.85))
EYE_R = 0.125
EYE_SX = 0.86         # eyes are slightly narrower than tall
# The eyelid is a shell around the eye that swings down about X to blink. The
# eye bulges out of the head, so from the side a lot of eyeball shows: the
# shell has to wrap well past a hemisphere (LID_SPAN) or a closed lid leaves a
# wedge of white behind its back edge. Angles are measured from straight up,
# towards the face.
LID_R = 1.17          # shell radius, in eye radii: its flat facets must clear the pupil's catch-light
LID_SPAN = 108        # half-angle of the shell
LID_OPEN_EDGE = 36    # where the shell's front edge sits when the eye is open
LID_SHUT_CENTRE = 66  # where the shell's middle points when the eye is shut
LID_OPEN_CENTRE = LID_OPEN_EDGE - LID_SPAN
LID_SHUT = LID_SHUT_CENTRE - LID_OPEN_CENTRE   # degrees the eyelid bone turns to shut the eye
LEG_X = 0.21
FORE_Y = -0.28
HIND_Y = 0.44
TAIL_BASE = Vector((0, 0.62, 0.66))
TAIL_LEN = 0.20
EAR_BASE = Vector((0.20, -0.60, 1.04))
EAR_TIP = Vector((0.37, -0.68, 1.30))
JAW_PIVOT = Vector((0, -0.70, 0.56))


def head_surface_y(x, z):
    """Y of the front of the head ellipsoid at (x, z), for sticking features on the face."""
    rho = math.sqrt((x / HEAD_R[0]) ** 2 + ((z - HEAD_C.z) / HEAD_R[2]) ** 2)
    th = math.asin(min(1.0, rho) ** (1 / 0.85))
    return HEAD_C.y - HEAD_R[1] * math.cos(th)


def build_geometry():
    # ---- body ----------------------------------------------------------
    body_stops = [("neck", -0.50), ("chest", -0.22), ("spine", 0.10), ("hips", 0.45)]
    add_ellipsoid_y(BODY_C, BODY_R, 14, 9, "body", lambda p: hat(p.y, body_stops), power=0.72)

    # ---- head ----------------------------------------------------------
    def head_w(p):
        k = smoothstep((-0.36 - p.y) / 0.14)
        return {"head": k, "neck": 1.0 - k} if k < 1.0 else {"head": 1.0}

    add_ellipsoid_y(HEAD_C, HEAD_R, 12, 8, "head", head_w, power=0.85)

    # ---- snout: small and round, with a rosy tip ---------------------
    sz = 0.70
    snout_w = lambda p: hat(-p.y, [("head", 0.90), ("snout", 1.00)])
    rings = [
        ellipse_y(Vector((0, -0.88, sz)), 0.145, 0.108, 10),
        ellipse_y(Vector((0, -1.01, sz)), 0.148, 0.110, 10),
        ellipse_y(Vector((0, -1.08, sz)), 0.160, 0.120, 10),
        ellipse_y(Vector((0, -1.098, sz)), 0.148, 0.110, 10),
    ]
    add_loft(rings, "head", snout_w, cap1=Vector((0, -1.104, sz)), cap_cell="snout", caps_flat=True,
             tfn=lambda p: 0.75)
    for side in (1, -1):  # nostrils: dark discs floating just in front of the snout
        c = Vector((side * 0.055, -1.109, sz + 0.010))
        add_loft([ellipse_y(c, 0.022, 0.034, 6)], "dark", lambda p: {"snout": 1.0}, cap0=c,
                 inside=c + Vector((0, 1, 0)), smooth=False)

    # ---- mouth ---------------------------------------------------------
    # One simple idea: the mouth is the seam between the face and the chin.
    # A red patch lies on the face under a smile-shaped curve, and the chin
    # (a shell that hugs the face, skinned to the jaw) covers all of it but
    # a thin strip, which reads as a closed smile. Opening the jaw slides
    # the chin down and uncovers the red: an open, D-shaped happy mouth.
    def lip_z(a):  # the smile curve: lowest in the middle, corners turned up
        return 0.570 + 0.055 * a * a

    def on_face(x, z, lift):
        return Vector((x, head_surface_y(x, z) - lift, z))

    cols = [-1 + 2 * j / 8 for j in range(9)]
    inside_rows = []
    for b in (0.0, 0.5, 1.0):  # red mouth interior, part of the head
        inside_rows.append([on_face(0.165 * a, lip_z(a) + 0.016 - b * (0.016 + 0.105 * (1 - a * a)), 0.006)
                            for a in cols])
    add_grid(inside_rows, "mouth", lambda p: {"head": 1.0}, tfn=lambda p: 0.35, inside=HEAD_C)

    chin_rows = []
    for b in (0.0, 0.3, 0.65, 1.0):  # chin: bulges in the middle, sinks into the face at its edges
        row = []
        for a in cols:
            x = 0.170 * a * (1 - 0.30 * b)
            z = lip_z(a) + (0.445 + 0.030 * a * a - lip_z(a)) * b
            lift = -0.014 + (0.030 * (1 - b) + 0.034 * math.sin(math.pi * b)) * (1 - a ** 4)
            row.append(on_face(x, z, lift))
        chin_rows.append(row)
    add_grid(chin_rows, "head", lambda p: {"jaw": 1.0}, inside=HEAD_C)

    # ---- rosy cheeks ---------------------------------------------------
    for side in (1, -1):
        cx, cz = side * 0.245, 0.675
        add_ellipsoid_y(Vector((cx, head_surface_y(cx, cz) + 0.012, cz)), (0.068, 0.030, 0.055), 8, 4, "snout",
                        lambda p: {"head": 1.0}, tfn=lambda p: 0.95)

    # ---- eyes, pupils, eyelids -----------------------------------------
    def eye_shape(c, d):
        return c + Vector((d.x * EYE_SX, d.y, d.z))

    for side in (1, -1):
        c = Vector((side * EYE_C.x, EYE_C.y, EYE_C.z))
        add_ellipsoid_y(c, (EYE_R * EYE_SX, EYE_R, EYE_R), 8, 6, "white", lambda p: {"head": 1.0},
                        tfn=lambda p, c=c: 0.5 + (p.z - c.z) / (2 * EYE_R))
        # Big pupils with a white catch-light: the classic friendly 90s mascot eye.
        pc = c + Vector((-side * 0.012, -(EYE_R - 0.010), -0.008))
        add_ellipsoid_y(pc, (0.058, 0.016, 0.072), 8, 4, "dark", lambda p: {"head": 1.0})
        add_ellipsoid_y(pc + Vector((side * 0.020, -0.012, 0.028)), (0.017, 0.008, 0.019), 6, 4, "white",
                        lambda p: {"head": 1.0}, tfn=lambda p: 1.0)

        # Eyelid: spherical shell around direction d. At rest it is tipped
        # right back, so only its front edge shows as an upper lid and the
        # rest lines the socket; rotating its bone about X swings it down to
        # blink. It is tilted slightly outward so the open eyes look soft.
        lid_bone = "eyelid_L" if side > 0 else "eyelid_R"
        d = (Matrix.Rotation(math.radians(side * -12), 3, "Y") @ Matrix.Rotation(math.radians(LID_OPEN_CENTRE), 3, "X")
             @ Vector((0, 0, 1)))
        u = d.cross(Vector((0, 1, 0))).normalized()
        v = d.cross(u).normalized()
        lid_r = EYE_R * LID_R
        lid_rings = []
        for phi_deg in (LID_SPAN, 86, 64, 42, 21):
            phi = math.radians(phi_deg)
            lid_rings.append([
                eye_shape(c, lid_r * (math.sin(phi) * (math.cos(a) * u + math.sin(a) * v) + math.cos(phi) * d))
                for a in [2 * math.pi * j / 12 for j in range(12)]
            ])
        add_loft(lid_rings, "lid", lambda p, b=lid_bone: {b: 1.0}, cap1=eye_shape(c, lid_r * d), inside=c,
                 tfn=lambda p, c=c: 0.5 + (p.z - c.z) / (2 * EYE_R))

    # ---- ears ----------------------------------------------------------
    for side in (1, -1):
        base = Vector((side * EAR_BASE.x, EAR_BASE.y, EAR_BASE.z))
        tip = Vector((side * EAR_TIP.x, EAR_TIP.y, EAR_TIP.z))
        axis = (tip - base).normalized()
        front = (Vector((0, -1, 0)) - axis * axis.dot(Vector((0, -1, 0)))).normalized()
        wide = axis.cross(front).normalized()
        bone = "ear_L" if side > 0 else "ear_R"

        def ear_ring(k, w, th):
            cc = base.lerp(tip, k)
            return [cc + w * math.cos(a) * wide + th * math.sin(a) * front
                    for a in [2 * math.pi * j / 6 for j in range(6)]]

        add_loft([ear_ring(0.0, 0.105, 0.050), ear_ring(0.5, 0.115, 0.036)], "head",
                 lambda p, b=bone: {b: 1.0}, cap1=tip, smooth=False,
                 tfn=lambda p: 0.8,
                 cellfn=lambda c, n, f=front: "ear_inner" if n.dot(f) > 0.45 else "head")

    # ---- legs and hooves -----------------------------------------------
    # Each leg ends in a closed, rounded shoulder/haunch that leans into the
    # barrel and is skinned partly to the body, so the joint stays sealed
    # from every angle and while the leg swings.
    def leg(prefix, x, y, body_bone):
        up, lo, hoof = prefix + "_upper", prefix + "_lower", prefix + "_hoof"
        side = "_L" if x > 0 else "_R"
        up, lo, hoof = up + side, lo + side, hoof + side

        def w(p):
            k = smoothstep((0.29 - p.z) / 0.10)  # knee blend
            if k <= 0:
                b = smoothstep((p.z - 0.42) / 0.18)  # shoulder blend into the body
                return {up: 1.0 - b, body_bone: b} if b > 0 else {up: 1.0}
            if k >= 1:
                return {lo: 1.0}
            return {up: 1.0 - k, lo: k}

        prof = [(0.50, 0.130), (0.37, 0.118), (0.29, 0.104), (0.24, 0.098), (0.19, 0.092), (0.10, 0.084)]
        rings = [ellipse_z(Vector((x, y, z)), r, r * 1.08, 8) for z, r in prof]
        inward = -1 if x > 0 else 1
        shoulder = [(0.57, 0.128, 0.035), (0.63, 0.100, 0.070), (0.67, 0.055, 0.095)]  # z, radius, lean
        rings = [ellipse_z(Vector((x + inward * lean, y, z)), r, r * 1.15, 8) for z, r, lean in reversed(shoulder)] + rings
        add_loft(rings, "body", w, cap0=Vector((x + inward * 0.10, y, 0.685)),
                 tfn=lambda p: height_t(p) if p.z > 0.5 else 0.15 + 0.6 * (p.z / 0.5))
        hoof_rings = [ellipse_z(Vector((x, y, z)), r, r * 1.1, 8) for z, r in [(0.115, 0.090), (0.0, 0.098)]]
        add_loft(hoof_rings, "dark", lambda p: {hoof: 1.0}, cap0=Vector((x, y, 0.115)), cap1=Vector((x, y, 0.0)),
                 caps_flat=True, tfn=lambda p: 1.0)

    for x in (LEG_X, -LEG_X):
        leg("foreleg", x, FORE_Y, "chest")
        leg("hindleg", x, HIND_Y, "hips")

    # ---- curly tail ----------------------------------------------------
    turns, coil_r, steps, sides = 1.5, 0.06, 14, 5
    tail_stops = [("hips", -0.05), ("tail_01", 0.15), ("tail_02", 0.5), ("tail_03", 0.85)]

    def tail_point(s):
        a = 2 * math.pi * turns * s
        return TAIL_BASE + Vector((coil_r * math.sin(a), TAIL_LEN * s, 0.06 * s + coil_r * (1 - math.cos(a))))

    rings, params = [], {}
    for i in range(steps + 1):
        s = i / steps
        c = tail_point(s)
        tangent = (tail_point(s + 0.01) - tail_point(s - 0.01)).normalized()
        n1 = tangent.cross(Vector((0, 1, 0)))
        n1 = n1.normalized() if n1.length > 1e-4 else Vector((1, 0, 0))
        n2 = tangent.cross(n1).normalized()
        r = 0.034 * (1 - s) + 0.012 * s
        ring = [c + r * (math.cos(a) * n1 + math.sin(a) * n2) for a in [2 * math.pi * j / sides for j in range(sides)]]
        for p in ring:
            params[p.to_tuple(6)] = s
        rings.append(ring)
    end = tail_point(1.02)
    params[end.to_tuple(6)] = 1.0
    add_loft(rings, "body", lambda p: hat(params[p.to_tuple(6)], tail_stops), cap1=end, tfn=lambda p: 0.55)


# --------------------------------------------------------------------------
# Skeleton
# --------------------------------------------------------------------------
def bone_table():
    """name -> (head, tail, parent, connected)"""
    B = {}
    B["root"] = ((0, 0, 0), (0, 0, 0.2), None, False)
    B["hips"] = ((0, 0.55, 0.60), (0, 0.28, 0.60), "root", False)
    B["spine"] = ((0, 0.28, 0.60), (0, -0.05, 0.60), "hips", True)
    B["chest"] = ((0, -0.05, 0.60), (0, -0.36, 0.62), "spine", True)
    B["neck"] = ((0, -0.36, 0.62), (0, -0.50, 0.68), "chest", True)
    B["head"] = ((0, -0.50, 0.68), (0, -0.94, 0.76), "neck", True)
    B["snout"] = ((0, -0.94, 0.70), (0, -1.10, 0.70), "head", False)
    B["jaw"] = (tuple(JAW_PIVOT), (0, -1.04, 0.50), "head", False)
    for s, sx in (("_L", 1), ("_R", -1)):
        B["ear" + s] = ((sx * EAR_BASE.x, EAR_BASE.y, EAR_BASE.z), (sx * EAR_TIP.x, EAR_TIP.y, EAR_TIP.z), "head", False)
        B["eyelid" + s] = ((sx * EYE_C.x, EYE_C.y, EYE_C.z), (sx * EYE_C.x, EYE_C.y - 0.12, EYE_C.z), "head", False)
        for prefix, y, parent in (("foreleg", FORE_Y, "chest"), ("hindleg", HIND_Y, "hips")):
            x = sx * LEG_X
            B[prefix + "_upper" + s] = ((x, y, 0.48), (x, y, 0.24), parent, False)
            B[prefix + "_lower" + s] = ((x, y, 0.24), (x, y, 0.10), prefix + "_upper" + s, True)
            B[prefix + "_hoof" + s] = ((x, y, 0.10), (x, y, 0.0), prefix + "_lower" + s, True)
    ty, tz = TAIL_BASE.y, TAIL_BASE.z + 0.055
    B["tail_01"] = ((0, ty - 0.02, tz), (0, ty + 0.06, tz), "hips", False)
    B["tail_02"] = ((0, ty + 0.06, tz), (0, ty + 0.13, tz), "tail_01", True)
    B["tail_03"] = ((0, ty + 0.13, tz), (0, ty + 0.21, tz), "tail_02", True)
    return B


def build_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS

    img = make_texture()
    build_geometry()

    # ---- mesh ----------------------------------------------------------
    mesh = bpy.data.meshes.new("Pig")
    mesh.from_pydata([tuple(p) for p in V], [], F)
    uv = mesh.uv_layers.new(name="UVMap")
    for poly in mesh.polygons:
        poly.use_smooth = FSMOOTH[poly.index]
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            uv.data[li].uv = cell_uv(FCELL[poly.index], VT[vi])
    mesh.update()
    mesh.validate()
    obj = bpy.data.objects.new("Pig", mesh)
    scene.collection.objects.link(obj)

    # ---- material (one, shared by everything) --------------------------
    mat = bpy.data.materials.new("PigPlastic")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Closest"  # exported as NEAREST: crisp colour bands
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.28  # tight, glossy 90s highlight
    bsdf.inputs["Metallic"].default_value = 0.0
    mesh.materials.append(mat)

    # ---- armature ------------------------------------------------------
    arm = bpy.data.armatures.new("PigRig")
    rig = bpy.data.objects.new("PigRig", arm)
    scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    table = bone_table()
    for name, (head, tail, parent, connected) in table.items():
        eb = arm.edit_bones.new(name)
        eb.head, eb.tail = head, tail
    for name, (head, tail, parent, connected) in table.items():
        if parent:
            arm.edit_bones[name].parent = arm.edit_bones[parent]
            arm.edit_bones[name].use_connect = connected
    bpy.ops.object.mode_set(mode="OBJECT")

    # ---- skin ----------------------------------------------------------
    groups = {name: obj.vertex_groups.new(name=name) for name in table}
    for vi, weights in enumerate(VW):
        total = sum(weights.values())
        for bone, w in weights.items():
            if w > 1e-4:
                groups[bone].add([vi], w / total, "REPLACE")
    obj.parent = rig
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = rig

    build_animations(rig)
    return obj, rig


# --------------------------------------------------------------------------
# Animation. Rotations are given in rig space (X = pitch: positive swings a
# forward-pointing bone down / a leg backwards; Y = roll; Z = yaw) and are
# converted to each bone's own axes, so bone roll never matters.
# --------------------------------------------------------------------------
def key(rig, bone, frame, rx=0.0, ry=0.0, rz=0.0, loc=None, scale=None):
    pb = rig.pose.bones[bone]
    pb.rotation_mode = "QUATERNION"
    R = pb.bone.matrix_local.to_3x3()
    Q = (Matrix.Rotation(math.radians(rz), 3, "Z") @ Matrix.Rotation(math.radians(ry), 3, "Y")
         @ Matrix.Rotation(math.radians(rx), 3, "X"))
    pb.rotation_quaternion = (R.inverted() @ Q @ R).to_quaternion()
    pb.keyframe_insert("rotation_quaternion", frame=frame)
    if loc is not None:
        pb.location = R.inverted() @ Vector(loc)
        pb.keyframe_insert("location", frame=frame)
    if scale is not None:
        pb.scale = scale
        pb.keyframe_insert("scale", frame=frame)


def new_action(rig, name):
    for pb in rig.pose.bones:  # reset pose so actions do not leak into each other
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data.action = act
    return act


def build_animations(rig):
    rig.animation_data_create()
    actions = []
    legs = [("foreleg", "_L", 0.0), ("hindleg", "_R", 0.0), ("foreleg", "_R", 0.5), ("hindleg", "_L", 0.5)]

    # ---- Idle: 48 frames, loops. Curious head tilts, wiggly ears, a
    # wagging tail and a little smile. ----------------------------------
    act = new_action(rig, "Idle")
    n = 48
    for f in range(0, n + 1, 4):
        t = f / n
        s1, s2 = math.sin(2 * math.pi * t), math.sin(4 * math.pi * t)
        key(rig, "spine", 1 + f, rx=1.0 * s1)
        key(rig, "neck", 1 + f, rx=2.0 * s2, rz=3.0 * s1)
        key(rig, "head", 1 + f, rx=-2.0 + 2.5 * s2, ry=8.0 * s1, rz=4.0 * math.sin(2 * math.pi * t + 0.8))
        key(rig, "ear_L", 1 + f, ry=9 * s2, rx=5 * s1)
        key(rig, "ear_R", 1 + f, ry=-9 * s2, rx=5 * s1)
        key(rig, "jaw", 1 + f, rx=4 + 3 * s2)
        key(rig, "tail_01", 1 + f, rz=22 * math.sin(6 * math.pi * t))
        key(rig, "tail_02", 1 + f, rz=18 * math.sin(6 * math.pi * t - 0.7))
        key(rig, "tail_03", 1 + f, rz=14 * math.sin(6 * math.pi * t - 1.4))
        sniff = 1.0 + 0.07 * max(0.0, math.sin(8 * math.pi * t))
        key(rig, "snout", 1 + f, rx=-3 * max(0.0, math.sin(8 * math.pi * t)), scale=(sniff, 1.0, sniff))
    actions.append((act, 1, n + 1))

    # ---- Blink: only the eyelids, so it can be layered on anything -----
    act = new_action(rig, "Blink")
    # Keys sit on odd frames only: the export samples every second frame from
    # frame 1, and a key it steps over (the shut eye, or the last, open one)
    # would never make it into the file. Shuts fast, opens a little slower.
    for f, a in ((1, 0), (5, LID_SHUT), (7, LID_SHUT), (11, 0)):
        key(rig, "eyelid_L", f, rx=a)
        key(rig, "eyelid_R", f, rx=a)
    actions.append((act, 1, 11))

    # ---- Walk: 24-frame bouncy trot in place, loops --------------------
    act = new_action(rig, "Walk")
    n = 24
    for f in range(0, n + 1, 2):
        t = f / n
        for prefix, side, phase in legs:
            a = 2 * math.pi * (t + phase)
            swing = -math.cos(a)                 # > 0 while the leg travels forward
            lift = max(0.0, swing)
            key(rig, prefix + "_upper" + side, 1 + f, rx=26 * math.sin(a) - 12 * lift)
            key(rig, prefix + "_lower" + side, 1 + f, rx=48 * lift)
            key(rig, prefix + "_hoof" + side, 1 + f, rx=-12 * math.sin(a) + 16 * lift)
        bob = math.cos(4 * math.pi * t)
        sway = math.sin(2 * math.pi * t)
        key(rig, "hips", 1 + f, rz=4.0 * sway, ry=3.0 * sway, loc=(0, 0, -0.018 + 0.018 * bob))
        key(rig, "spine", 1 + f, rz=-3.0 * sway)
        key(rig, "chest", 1 + f, rz=-4.0 * sway, ry=-3.5 * sway)
        key(rig, "neck", 1 + f, rx=3.5 * bob, rz=2.0 * sway)
        key(rig, "head", 1 + f, rx=-3.0 - 4.0 * bob, rz=2.0 * sway, ry=5.0 * sway)
        key(rig, "ear_L", 1 + f, rx=12 * bob, ry=6 * bob)
        key(rig, "ear_R", 1 + f, rx=12 * bob, ry=-6 * bob)
        key(rig, "jaw", 1 + f, rx=6 + 3 * bob)
        key(rig, "tail_01", 1 + f, rz=24 * sway)
        key(rig, "tail_02", 1 + f, rz=20 * math.sin(2 * math.pi * t - 0.7))
        key(rig, "tail_03", 1 + f, rz=16 * math.sin(2 * math.pi * t - 1.4))
    actions.append((act, 1, n + 1))

    # ---- Eat: head down at the trough, chewing, loops ------------------
    act = new_action(rig, "Eat")
    n = 24
    for f in range(0, n + 1, 2):
        t = f / n
        chew = 0.5 - 0.5 * math.cos(6 * math.pi * t)  # three chomps
        nod = math.sin(2 * math.pi * t)
        key(rig, "spine", 1 + f, rx=4)
        key(rig, "chest", 1 + f, rx=8)
        key(rig, "neck", 1 + f, rx=16 + 2 * nod)
        key(rig, "head", 1 + f, rx=18 + 3 * nod - 4 * chew)
        key(rig, "jaw", 1 + f, rx=4 + 22 * chew)
        key(rig, "snout", 1 + f, rx=-4 * chew)
        key(rig, "ear_L", 1 + f, rx=8 * chew)
        key(rig, "ear_R", 1 + f, rx=8 * chew)
        key(rig, "tail_01", 1 + f, rz=20 * math.sin(4 * math.pi * t))
        key(rig, "tail_02", 1 + f, rz=16 * math.sin(4 * math.pi * t - 0.7))
    actions.append((act, 1, n + 1))

    # ---- Hop: a happy jump with cartoon squash and stretch on the root.
    # The root bone points up, so its local Y scale is the pig's height.
    act = new_action(rig, "Hop")
    #        frame  height  (wide, tall)   tuck  ears  head  jaw  tail
    hop = [(1,     0.00,   (1.00, 1.00),  0.0,   0,    0,    0,   0),
           (5,     0.00,   (1.08, 0.86),  0.0,  14,    7,    2,  10),
           (9,     0.14,   (0.93, 1.13),  0.3,  22,   -6,   12, -20),
           (13,    0.32,   (1.00, 1.00),  1.0, -14,  -12,   22, -30),
           (17,    0.12,   (0.95, 1.09),  0.4, -22,   -6,   16, -10),
           (20,    0.00,   (1.09, 0.85),  0.0,  20,    8,    6,  14),
           (23,    0.00,   (0.98, 1.04),  0.0,  -6,   -2,    2,  -6),
           (25,    0.00,   (1.00, 1.00),  0.0,   0,    0,    0,   0)]
    for f, height, (wide, tall), tuck, ears, head, jaw, tail in hop:
        key(rig, "root", f, loc=(0, 0, height), scale=(wide, tall, wide))
        for s in ("_L", "_R"):
            key(rig, "foreleg_upper" + s, f, rx=-28 * tuck)
            key(rig, "foreleg_lower" + s, f, rx=50 * tuck)
            key(rig, "hindleg_upper" + s, f, rx=26 * tuck)
            key(rig, "hindleg_lower" + s, f, rx=36 * tuck)
            key(rig, "ear" + s, f, rx=ears)
        key(rig, "neck", f, rx=head * 0.5)
        key(rig, "head", f, rx=head)
        key(rig, "jaw", f, rx=jaw)
        key(rig, "tail_01", f, rx=tail)
        key(rig, "tail_02", f, rx=tail * 0.6)
    actions.append((act, 1, 25))

    # ---- Sleep: lies down (legs fold, body sinks), dozes, gets back up --
    act = new_action(rig, "Sleep")
    n = 120
    for f in range(0, n + 1, 4):
        k = smoothstep(f / 16) if f < 16 else smoothstep((n - f) / 20) if f > 100 else 1.0
        lids = smoothstep(f / 12) if f < 50 else smoothstep((n - f) / 10)
        breath = math.sin(2 * math.pi * (f - 16) / 28) * k
        key(rig, "root", 1 + f, loc=(0, 0, -0.19 * k), scale=(1 + 0.012 * breath, 1 + 0.035 * breath, 1 + 0.012 * breath))
        for s in ("_L", "_R"):
            key(rig, "foreleg_upper" + s, 1 + f, rx=-53 * k)
            key(rig, "foreleg_lower" + s, 1 + f, rx=106 * k)
            key(rig, "foreleg_hoof" + s, 1 + f, rx=-50 * k)
            key(rig, "hindleg_upper" + s, 1 + f, rx=53 * k)
            key(rig, "hindleg_lower" + s, 1 + f, rx=-106 * k)
            key(rig, "hindleg_hoof" + s, 1 + f, rx=50 * k)
            key(rig, "eyelid" + s, 1 + f, rx=LID_SHUT * lids)
            key(rig, "ear" + s, 1 + f, rx=18 * k + 3 * breath)
        key(rig, "neck", 1 + f, rx=10 * k)
        key(rig, "head", 1 + f, rx=14 * k + 2.5 * breath)
        key(rig, "tail_01", 1 + f, rx=22 * k)
    actions.append((act, 1, n + 1))

    # ---- Dig: nose down, front trotters pawing at the ground -----------
    act = new_action(rig, "Dig")
    n = 48
    for f in range(0, n + 1, 2):
        t = f / n
        e = smoothstep(min(f, n - f) / 8)
        paw = 8 * math.pi * t
        key(rig, "spine", 1 + f, rx=4 * e)
        key(rig, "chest", 1 + f, rx=8 * e)
        key(rig, "neck", 1 + f, rx=18 * e)
        key(rig, "head", 1 + f, rx=e * (20 + 6 * math.sin(paw)))
        key(rig, "snout", 1 + f, rx=-6 * e * max(0.0, math.sin(paw)))
        for s, ph in (("_L", 0.0), ("_R", math.pi)):
            key(rig, "foreleg_upper" + s, 1 + f, rx=e * (-10 + 28 * math.sin(paw + ph)))
            key(rig, "foreleg_lower" + s, 1 + f, rx=e * 42 * max(0.0, math.cos(paw + ph)))
            key(rig, "ear" + s, 1 + f, rx=e * (10 + 6 * math.sin(paw)))
        key(rig, "tail_01", 1 + f, rz=22 * e * math.sin(paw))
        key(rig, "tail_02", 1 + f, rz=18 * e * math.sin(paw - 0.7))
    actions.append((act, 1, n + 1))

    # ---- Sniff: nose to the ground, sweeping side to side, snout twitching
    act = new_action(rig, "Sniff")
    n = 48
    for f in range(0, n + 1, 2):
        t = f / n
        e = smoothstep(min(f, n - f) / 8)
        sweep = math.sin(4 * math.pi * t)
        twitch = max(0.0, math.sin(16 * math.pi * t))
        key(rig, "chest", 1 + f, rx=6 * e)
        key(rig, "neck", 1 + f, rx=20 * e, rz=8 * e * sweep)
        key(rig, "head", 1 + f, rx=22 * e, rz=14 * e * sweep)
        key(rig, "snout", 1 + f, rx=-5 * e * twitch, scale=(1 + 0.12 * e * twitch, 1.0, 1 + 0.12 * e * twitch))
        key(rig, "ear_L", 1 + f, rx=-8 * e)
        key(rig, "ear_R", 1 + f, rx=-8 * e)
        key(rig, "tail_01", 1 + f, rz=12 * e * sweep)
    actions.append((act, 1, n + 1))

    # ---- Oink: chin up, two big open-mouthed oinks ---------------------
    act = new_action(rig, "Oink")
    n = 30
    for f in range(0, n + 1, 2):
        e = smoothstep(min(f, n - f) / 4)
        o = max(0.0, math.sin(math.pi * (f - 3) / 10)) if f < 13 else max(0.0, math.sin(math.pi * (f - 13) / 10)) if f < 23 else 0.0
        key(rig, "root", 1 + f, scale=(1 + 0.04 * o, 1 - 0.04 * o, 1 + 0.04 * o))
        key(rig, "neck", 1 + f, rx=-8 * e)
        key(rig, "head", 1 + f, rx=-14 * e - 7 * o)
        key(rig, "jaw", 1 + f, rx=4 + 26 * o)
        key(rig, "snout", 1 + f, rx=-6 * o, scale=(1 + 0.15 * o, 1.0, 1 + 0.15 * o))
        key(rig, "ear_L", 1 + f, rx=-12 * o)
        key(rig, "ear_R", 1 + f, rx=-12 * o)
        key(rig, "tail_01", 1 + f, rx=-18 * e)
    actions.append((act, 1, n + 1))

    # ---- Eager: bouncing on the spot, chin up, tail going like mad ------
    act = new_action(rig, "Eager")
    n = 12
    for f in range(0, n + 1, 2):
        t = f / n
        bounce = max(0.0, math.sin(2 * math.pi * t))
        wag = math.sin(4 * math.pi * t)
        key(rig, "root", 1 + f, loc=(0, 0, 0.05 * bounce), scale=(1 - 0.03 * bounce, 1 + 0.05 * bounce, 1 - 0.03 * bounce))
        key(rig, "neck", 1 + f, rx=-8)
        key(rig, "head", 1 + f, rx=-12 - 4 * bounce)
        key(rig, "jaw", 1 + f, rx=12 + 8 * bounce)
        for s, sign in (("_L", 1), ("_R", -1)):
            key(rig, "ear" + s, 1 + f, rx=-10 + 14 * bounce)
            key(rig, "foreleg_upper" + s, 1 + f, rx=-14 * bounce)
            key(rig, "foreleg_lower" + s, 1 + f, rx=26 * bounce)
        key(rig, "tail_01", 1 + f, rz=30 * wag)
        key(rig, "tail_02", 1 + f, rz=24 * math.sin(4 * math.pi * t - 0.7))
    actions.append((act, 1, n + 1))

    # ---- Sad: head and ears droop, heavy lids, a slow shake of the head -
    act = new_action(rig, "Sad")
    n = 72
    for f in range(0, n + 1, 4):
        e = smoothstep(min(f, n - f) / 12)
        shake = math.sin(2 * math.pi * f / 36)
        key(rig, "root", 1 + f, scale=(1 + 0.02 * e, 1 - 0.04 * e, 1 + 0.02 * e))
        key(rig, "spine", 1 + f, rx=3 * e)
        key(rig, "neck", 1 + f, rx=12 * e)
        key(rig, "head", 1 + f, rx=20 * e, rz=7 * e * shake)
        key(rig, "jaw", 1 + f, rx=0)
        for s, sign in (("_L", 1), ("_R", -1)):
            key(rig, "ear" + s, 1 + f, rx=26 * e, ry=sign * 18 * e)
            key(rig, "eyelid" + s, 1 + f, rx=60 * e)
        key(rig, "tail_01", 1 + f, rx=28 * e)
        key(rig, "tail_02", 1 + f, rx=16 * e)
    actions.append((act, 1, n + 1))

    # Stash every action on its own NLA track so the glTF exporter writes
    # each one as a separate named animation.
    ad = rig.animation_data
    ad.action = None
    for act, start, end in actions:
        act.frame_range = (start, end)
        track = ad.nla_tracks.new()
        track.name = act.name
        strip = track.strips.new(act.name, start, act)
        strip.name = act.name
        track.mute = True
    for pb in rig.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)


def export(obj, rig):
    os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_skins=True,
        export_all_influences=False,
        export_morph=False,
        export_tangents=False,
        export_cameras=False,
        export_lights=False,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_frame_range=False,
        export_force_sampling=True,
        export_frame_step=2,  # 12 samples a second is plenty for a GIF-style pig
        export_optimize_animation_size=True,
        export_optimize_animation_keep_anim_armature=False,
        export_anim_slide_to_zero=True,
    )


if __name__ == "__main__":
    pig, pig_rig = build_scene()
    export(pig, pig_rig)
    pig.data.calc_loop_triangles()
    print("PIG_BUILD tris=%d verts=%d bones=%d actions=%s glb_bytes=%d" % (
        len(pig.data.loop_triangles), len(pig.data.vertices), len(pig_rig.data.bones),
        [a.name for a in bpy.data.actions], os.path.getsize(GLB_PATH)))
