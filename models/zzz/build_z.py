"""Builds the Truffle sleep "Z": a blocky extruded letter Z in the same
low-poly, banded-palette, glossy 90s-CG style as the pig, truffle and heart.
The pig's nap uses it.

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background \
        --python models/zzz/build_z.py -- [preview_dir]

Outputs:
    models/zzz/z.blend          editable source scene
    models/zzz/z_palette.png    the 32x32 banded palette texture
    src/Assets/z.glb            real-time asset (one mesh, one material)

The Z stands upright facing -Y in Blender (+Z in glTF), is 1 unit tall and
is centred on the origin.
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
BLEND_PATH = os.path.join(HERE, "z.blend")
TEXTURE_PATH = os.path.join(HERE, "z_palette.png")
GLB_PATH = os.path.join(REPO, "src", "Assets", "z.glb")
PREVIEW_DIR = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv and len(sys.argv) > sys.argv.index("--") + 1 else None

TEX = 32
BANDS = 8
PALETTE = [  # name, top colour, bottom colour (sRGB 0-255): a sleepy night-sky blue
    ("face", (150, 170, 255), (70, 84, 214)),
    ("side", (84, 98, 220), (34, 40, 140)),
    ("spare1", (255, 255, 255), (200, 210, 255)),
    ("spare2", (255, 255, 255), (200, 210, 255)),
]
HALF_DEPTH = 0.16
# The letter's outline (x, z), going round once: top bar, diagonal, bottom bar.
OUTLINE = [(-0.40, 0.50), (0.40, 0.50), (0.40, 0.28), (-0.06, -0.26), (0.40, -0.26), (0.40, -0.50),
           (-0.40, -0.50), (-0.40, -0.28), (0.06, 0.26), (-0.40, 0.26)]


def make_texture():
    img = bpy.data.images.new("z_palette", TEX, TEX, alpha=False)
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


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    img = make_texture()

    bm = bmesh.new()
    front = [bm.verts.new((x, -HALF_DEPTH, z)) for x, z in OUTLINE]
    back = [bm.verts.new((x, HALF_DEPTH, z)) for x, z in OUTLINE]
    n = len(OUTLINE)
    caps = [bm.faces.new(front), bm.faces.new(list(reversed(back)))]
    sides = [bm.faces.new((front[i], back[i], back[(i + 1) % n], front[(i + 1) % n])) for i in range(n)]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bmesh.ops.triangulate(bm, faces=caps)  # the caps are concave; split them up cleanly
    uv = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        f.smooth = False
        u = (0.5 if abs(f.normal.y) > 0.5 else 1.5) / len(PALETTE)
        for loop in f.loops:
            loop[uv].uv = (u, 0.06 + 0.88 * max(0.0, min(1.0, loop.vert.co.z + 0.5)))
    mesh = bpy.data.meshes.new("Z")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("Z", mesh)
    scene.collection.objects.link(obj)

    mat = bpy.data.materials.new("ZPlastic")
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
    print("ZZZ bytes=%d meshes=%d prims=%d tris=%d verts=%d materials=%d images=%s sampler=%s size=%s" % (
        os.path.getsize(GLB_PATH), len(g["meshes"]), len(prims),
        sum(acc[p["indices"]]["count"] // 3 for p in prims), pos["count"], len(g["materials"]),
        [i.get("mimeType") for i in g["images"]], g["samplers"],
        [round(b - a, 3) for a, b in zip(pos["min"], pos["max"])]))


def preview():
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=GLB_PATH)
    scene = bpy.context.scene
    print("ZZZ import images=%s" % [(i.name, tuple(i.size)) for i in bpy.data.images if i.size[0]])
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
        scene.render.filepath = os.path.join(PREVIEW_DIR, "z_%s.png" % name)
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    build()
    report()
    if PREVIEW_DIR:
        preview()
