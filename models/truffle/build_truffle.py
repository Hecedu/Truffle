"""Builds the Truffle truffle: a lumpy, warty black truffle in the same
low-poly, banded-palette, glossy 90s-CG style as the pig.

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background \
        --python models/truffle/build_truffle.py -- [preview_dir]

Outputs:
    models/truffle/truffle.blend        editable source scene
    models/truffle/truffle_palette.png  the 32x32 banded palette texture
    src/Assets/truffle.glb              real-time asset (one mesh, one material)

If a preview directory is given, the exported .glb is re-imported into an
empty scene and rendered from a few angles.
"""

import json
import math
import os
import struct
import sys

import bmesh
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
BLEND_PATH = os.path.join(HERE, "truffle.blend")
TEXTURE_PATH = os.path.join(HERE, "truffle_palette.png")
GLB_PATH = os.path.join(REPO, "src", "Assets", "truffle.glb")
PREVIEW_DIR = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv and len(sys.argv) > sys.argv.index("--") + 1 else None

TEX = 32
BANDS = 8
PALETTE = [  # name, top colour, bottom colour (sRGB 0-255); bottom = earthy underside
    ("skin", (86, 62, 48), (34, 24, 22)),
    ("skin_warm", (112, 78, 54), (48, 32, 26)),
    ("skin_dark", (58, 44, 40), (22, 16, 16)),
    ("soil", (150, 112, 74), (84, 58, 40)),
]
RADIUS = 0.5
WART_HEIGHT = 0.075  # each face is raised into a little pyramid, like a black truffle's warts


def make_texture():
    img = bpy.data.images.new("truffle_palette", TEX, TEX, alpha=False)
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


def lump(p):
    """Radius multiplier that turns a sphere into an irregular, knobbly tuber."""
    x, y, z = p
    return (1.0
            + 0.16 * math.sin(3.1 * x + 1.0) * math.sin(2.7 * y + 2.0)
            + 0.12 * math.sin(4.3 * z + 0.5 + 2.0 * x)
            + 0.07 * math.sin(7.0 * y - 3.0 * z))


def pseudo_random(i):
    return (math.sin(i * 12.9898 + 4.1414) * 43758.5453) % 1.0


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    img = make_texture()

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    for v in bm.verts:
        d = v.co.normalized()
        r = RADIUS * lump(d)
        v.co = Vector((d.x * r * 1.12, d.y * r * 0.96, d.z * r * 0.84))
    bmesh.ops.poke(bm, faces=bm.faces[:], offset=WART_HEIGHT, center_mode="MEAN")
    lowest = min(v.co.z for v in bm.verts)
    highest = max(v.co.z for v in bm.verts)
    for v in bm.verts:
        v.co.z -= lowest  # sit on the ground
    bm.normal_update()

    uv = bm.loops.layers.uv.new("UVMap")
    height = highest - lowest
    for face in bm.faces:
        face.smooth = False  # hard facets: this is the whole look
        centre = face.calc_center_median()
        roll = pseudo_random(round(centre.x * 37) + round(centre.y * 53) * 7 + round(centre.z * 71) * 13)
        if centre.z < 0.10 * height and face.normal.z < -0.2:
            column = 3                       # a little soil still clinging underneath
        else:
            column = 0 if roll < 0.55 else 1 if roll < 0.8 else 2
        u = (column + 0.5) / len(PALETTE)
        for loop in face.loops:
            t = loop.vert.co.z / height
            loop[uv].uv = (u, 0.06 + 0.88 * max(0.0, min(1.0, t)))

    mesh = bpy.data.meshes.new("Truffle")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("Truffle", mesh)
    scene.collection.objects.link(obj)

    mat = bpy.data.materials.new("TruffleSkin")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Closest"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.35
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
    print("TRUFFLE bytes=%d meshes=%d prims=%d tris=%d verts=%d materials=%d images=%s sampler=%s size=%s" % (
        os.path.getsize(GLB_PATH), len(g["meshes"]), len(prims),
        sum(acc[p["indices"]]["count"] // 3 for p in prims), pos["count"], len(g["materials"]),
        [i.get("mimeType") for i in g["images"]], g["samplers"],
        [round(b - a, 3) for a, b in zip(pos["min"], pos["max"])]))


def preview():
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=GLB_PATH)
    scene = bpy.context.scene
    print("TRUFFLE import images=%s" % [(i.name, tuple(i.size)) for i in bpy.data.images if i.size[0]])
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
    target.location = (0, 0, 0.4)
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
    for name, az, el in (("front", 20, 15), ("side", 110, 10), ("top", -50, 50), ("back", 200, 20)):
        a, e = math.radians(az), math.radians(el)
        cam.location = target.location + Vector((3.2 * math.sin(a) * math.cos(e), -3.2 * math.cos(a) * math.cos(e),
                                                 3.2 * math.sin(e)))
        scene.render.filepath = os.path.join(PREVIEW_DIR, "truffle_%s.png" % name)
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    build()
    report()
    if PREVIEW_DIR:
        preview()
