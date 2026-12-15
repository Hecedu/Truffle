"""Builds the Truffle heart: a chunky, faceted, glossy heart prop in the same
low-poly, banded-palette 90s-CG style as the pig and the truffle. The pig's
"happy" moment uses it.

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background \
        --python models/heart/build_heart.py -- [preview_dir]

Outputs:
    models/heart/heart.blend         editable source scene
    models/heart/heart_palette.png   the 32x32 banded palette texture
    src/Assets/heart.glb             real-time asset (one mesh, one material)

The heart stands upright facing -Y in Blender (+Z in glTF), is 1 unit tall
and is centred on the origin so it can spin about its own axis.
"""

import json
import math
import os
import struct
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
BLEND_PATH = os.path.join(HERE, "heart.blend")
TEXTURE_PATH = os.path.join(HERE, "heart_palette.png")
GLB_PATH = os.path.join(REPO, "src", "Assets", "heart.glb")
PREVIEW_DIR = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv and len(sys.argv) > sys.argv.index("--") + 1 else None

TEX = 32
BANDS = 8
PALETTE = [  # name, top colour, bottom colour (sRGB 0-255)
    ("rim", (236, 40, 84), (150, 8, 48)),
    ("face", (255, 84, 120), (196, 22, 66)),
    ("shine", (255, 150, 172), (236, 70, 108)),
    ("spare", (255, 255, 255), (255, 200, 214)),
]
OUTLINE_POINTS = 16
HALF_THICKNESS = 0.13   # of the flat rim
PUFF = 0.30             # how far the middle of each face bulges out


def make_texture():
    img = bpy.data.images.new("heart_palette", TEX, TEX, alpha=False)
    px = [0.0] * (TEX * TEX * 4)
    col_w = TEX // len(PALETTE)
    for y in range(TEX):
        t = int(y * BANDS / TEX) / (BANDS - 1)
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


def outline():
    """The classic heart curve, scaled to 1 unit tall and centred on the origin (x, z)."""
    pts = []
    for i in range(OUTLINE_POINTS):
        t = 2 * math.pi * (i + 0.5) / OUTLINE_POINTS  # offset so no point sits in the notch or on the tip
        x = 16 * math.sin(t) ** 3
        z = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((x, z))
    zs = [z for _, z in pts]
    scale = 1.0 / (max(zs) - min(zs))
    mid = (max(zs) + min(zs)) / 2
    return [(x * scale, (z - mid) * scale) for x, z in pts]


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    img = make_texture()

    pts = outline()
    n = len(pts)
    hub = (0.0, 0.08)  # every outline point can be seen from here, so fans from it never fold
    verts, faces, cells = [], [], []

    def add(p):
        verts.append(p)
        return len(verts) - 1

    def face(idx, cell, outward):
        a, b, c = (Vector(verts[i]) for i in idx[:3])
        if (b - a).cross(c - a).dot(outward(sum((Vector(verts[i]) for i in idx), Vector()) / len(idx))) < 0:
            idx = tuple(reversed(idx))
        faces.append(tuple(idx))
        cells.append(cell)

    rims, inners, hubs = {}, {}, {}
    for side in (-1, 1):  # -1 = front (towards -Y), +1 = back
        rims[side] = [add((x, side * HALF_THICKNESS, z)) for x, z in pts]
        inners[side] = [add((hub[0] + (x - hub[0]) * 0.55, side * (HALF_THICKNESS + PUFF * 0.75), hub[1] + (z - hub[1]) * 0.55))
                        for x, z in pts]
        hubs[side] = add((hub[0], side * (HALF_THICKNESS + PUFF), hub[1]))
    for i in range(n):
        j = (i + 1) % n
        face((rims[-1][i], rims[-1][j], rims[1][j], rims[1][i]), "rim",
             lambda c: Vector((c.x - hub[0], 0, c.z - hub[1])))
        for side in (-1, 1):
            out = lambda c, side=side: Vector((0, side, 0))
            face((rims[side][i], rims[side][j], inners[side][j], inners[side][i]), "face", out)
            # the upper-left of each face gets the lighter "shine" colour, like a painted highlight
            mx = (pts[i][0] + pts[j][0]) / 2 * -side
            mz = (pts[i][1] + pts[j][1]) / 2
            face((inners[side][i], inners[side][j], hubs[side]), "shine" if (mx < -0.02 and mz > 0.05) else "face", out)

    mesh = bpy.data.meshes.new("Heart")
    mesh.from_pydata(verts, [], faces)
    uv = mesh.uv_layers.new(name="UVMap")
    names = [name for name, _, _ in PALETTE]
    for poly in mesh.polygons:
        poly.use_smooth = False  # hard facets
        u = (names.index(cells[poly.index]) + 0.5) / len(PALETTE)
        for li in poly.loop_indices:
            z = mesh.vertices[mesh.loops[li].vertex_index].co.z
            uv.data[li].uv = (u, 0.06 + 0.88 * max(0.0, min(1.0, z + 0.5)))
    mesh.update()
    mesh.validate()
    obj = bpy.data.objects.new("Heart", mesh)
    scene.collection.objects.link(obj)

    mat = bpy.data.materials.new("HeartCandy")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Closest"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.25
    bsdf.inputs["Metallic"].default_value = 0.0
    mesh.materials.append(mat)

    os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    bpy.ops.export_scene.gltf(filepath=GLB_PATH, export_format="GLB", export_yup=True, export_animations=False,
                              export_tangents=False, export_cameras=False, export_lights=False)
    backup = BLEND_PATH + "1"
    if os.path.exists(backup):
        os.remove(backup)


def report():
    with open(GLB_PATH, "rb") as fh:
        fh.read(12)
        chunk_len, _ = struct.unpack("<I4s", fh.read(8))
        g = json.loads(fh.read(chunk_len))
    acc = g["accessors"]
    prims = [p for m in g["meshes"] for p in m["primitives"]]
    pos = acc[prims[0]["attributes"]["POSITION"]]
    print("HEART bytes=%d meshes=%d prims=%d tris=%d verts=%d materials=%d images=%s sampler=%s size=%s" % (
        os.path.getsize(GLB_PATH), len(g["meshes"]), len(prims),
        sum(acc[p["indices"]]["count"] // 3 for p in prims), pos["count"], len(g["materials"]),
        [i.get("mimeType") for i in g["images"]], g["samplers"],
        [round(b - a, 3) for a, b in zip(pos["min"], pos["max"])]))


def preview():
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=GLB_PATH)
    scene = bpy.context.scene
    print("HEART import images=%s" % [(i.name, tuple(i.size)) for i in bpy.data.images if i.size[0]])
    world = bpy.data.worlds.new("W")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.62, 0.72, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.6
    scene.world = world
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    sun.data.energy = 4.0
    sun.rotation_euler = (math.radians(50), 0, math.radians(-35))
    scene.collection.objects.link(sun)
    target = bpy.data.objects.new("Target", None)
    target.location = (0, 0, 0)
    scene.collection.objects.link(target)
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    cam.data.lens = 60
    scene.collection.objects.link(cam)
    cam.constraints.new("TRACK_TO").target = target
    scene.camera = cam
    for engine in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE", "BLENDER_WORKBENCH"):
        try:
            scene.render.engine = engine
            break
        except TypeError:
            continue
    scene.render.resolution_x, scene.render.resolution_y = 400, 360
    scene.view_settings.view_transform = "Standard"
    for name, az, el in (("front", 0, 5), ("front34", 35, 12), ("side", 80, 10), ("back34", 215, 15)):
        a, e = math.radians(az), math.radians(el)
        cam.location = target.location + Vector((3.2 * math.sin(a) * math.cos(e), -3.2 * math.cos(a) * math.cos(e),
                                                 3.2 * math.sin(e)))
        scene.render.filepath = os.path.join(PREVIEW_DIR, "heart_%s.png" % name)
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    build()
    report()
    if PREVIEW_DIR:
        preview()
