"""Re-imports src/Assets/pig.glb into an empty scene, prints what survived the
export, and renders turnaround + animation-pose previews of the imported file.

    /Applications/Blender.app/Contents/MacOS/Blender --background \
        --python models/pig/verify_pig.py -- <output_dir>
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
GLB_PATH = os.path.join(REPO, "src", "Assets", "pig.glb")
OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else os.path.join(HERE, "previews")


def glb_json(path):
    with open(path, "rb") as fh:
        magic, version, length = struct.unpack("<4sII", fh.read(12))
        chunk_len, chunk_type = struct.unpack("<I4s", fh.read(8))
        return json.loads(fh.read(chunk_len))


def report():
    g = glb_json(GLB_PATH)
    acc = g["accessors"]
    tris = sum(acc[p["indices"]]["count"] // 3 for m in g["meshes"] for p in m["primitives"])
    verts = sum(acc[p["attributes"]["POSITION"]]["count"] for m in g["meshes"] for p in m["primitives"])
    prim = g["meshes"][0]["primitives"][0]
    print("GLB bytes        :", os.path.getsize(GLB_PATH))
    print("GLB meshes/prims :", len(g["meshes"]), sum(len(m["primitives"]) for m in g["meshes"]))
    print("GLB triangles    :", tris, " vertices:", verts)
    print("GLB attributes   :", sorted(prim["attributes"]))
    print("GLB skins/joints :", len(g.get("skins", [])), [len(s["joints"]) for s in g.get("skins", [])])
    print("GLB materials    :", len(g.get("materials", [])), " textures:", len(g.get("textures", [])),
          " images:", [(i.get("name"), i.get("mimeType")) for i in g.get("images", [])])
    print("GLB samplers     :", g.get("samplers"))
    for a in g.get("animations", []):
        dur = max(acc[s["input"]]["max"][0] for s in a["samplers"])
        nodes = {g["nodes"][c["target"]["node"]]["name"] for c in a["channels"]}
        print("GLB animation    : %-6s %2d channels, %.2fs, %d bones" % (a["name"], len(a["channels"]), dur, len(nodes)))


def main():
    os.makedirs(OUT, exist_ok=True)
    report()

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=GLB_PATH)
    scene = bpy.context.scene
    rig = next(o for o in scene.objects if o.type == "ARMATURE")
    mesh = next(o for o in scene.objects if o.type == "MESH")
    mesh.data.calc_loop_triangles()
    print("IMPORT bones     :", len(rig.data.bones))
    print("IMPORT tris      :", len(mesh.data.loop_triangles), " vertex groups:", len(mesh.vertex_groups))
    unweighted = sum(1 for v in mesh.data.vertices if not v.groups)
    max_infl = max(len(v.groups) for v in mesh.data.vertices)
    print("IMPORT unweighted verts:", unweighted, " max influences:", max_infl)
    print("IMPORT degenerate normals:", sum(1 for v in mesh.data.vertices if not 0.9 < v.normal.length < 1.1))
    print("IMPORT actions   :", sorted(a.name for a in bpy.data.actions))
    print("IMPORT images    :", [(i.name, tuple(i.size)) for i in bpy.data.images if i.size[0]])

    # --- a plain 90s-looking stage: one hard key light, flat backdrop ----
    world = bpy.data.worlds.new("W")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.62, 0.72, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.45
    scene.world = world
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(50), 0, math.radians(-35))
    scene.collection.objects.link(sun)
    target = bpy.data.objects.new("Target", None)
    target.location = (0, -0.15, 0.58)
    scene.collection.objects.link(target)
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    cam.data.lens = 60
    scene.collection.objects.link(cam)
    con = cam.constraints.new("TRACK_TO")
    con.target = target
    scene.camera = cam
    for engine in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE", "BLENDER_WORKBENCH"):
        try:
            scene.render.engine = engine
            break
        except TypeError:
            continue
    scene.render.resolution_x, scene.render.resolution_y = 480, 400
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "Standard"

    def shot(name, az_deg, el_deg, dist=5.2):
        az, el = math.radians(az_deg), math.radians(el_deg)
        cam.location = target.location + Vector((dist * math.sin(az) * math.cos(el), -dist * math.cos(az) * math.cos(el),
                                                 dist * math.sin(el)))
        scene.render.filepath = os.path.join(OUT, name + ".png")
        bpy.ops.render.render(write_still=True)

    def pose(action_name, frame):
        ad = rig.animation_data or rig.animation_data_create()
        for track in ad.nla_tracks:
            track.mute = True
        ad.action = None
        for pb in rig.pose.bones:  # clear whatever the previous action left behind
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)
            pb.scale = (1, 1, 1)
        if action_name is not None:
            act = bpy.data.actions[action_name]
            ad.action = act
            if hasattr(ad, "action_slot") and ad.action_slot is None and act.slots:
                ad.action_slot = act.slots[0]
        scene.frame_set(frame)

    pose(None, 1)
    shot("rest_front34", 35, 12)       # az 0 = looking at the face
    shot("rest_front", 0, 5)
    shot("rest_side", 90, 5)
    shot("rest_back34", 215, 18)
    shot("rest_top34", -40, 40)
    shot("rest_face", 12, 6, dist=3.0)
    for frame in (5, 9, 13, 20):
        pose("Hop", frame)
        shot("hop_f%02d" % frame, 60, 6, dist=6.2)
    for name, frame in (("Walk", 1), ("Walk", 7), ("Walk", 13), ("Walk", 19)):
        pose(name, frame)
        shot("walk_f%02d" % frame, 70, 8)
    pose("Blink", 5)
    shot("blink_f05", 20, 8, dist=3.4)
    pose("Blink", 3)
    shot("blink_f03", 20, 8, dist=3.4)
    pose("Hop", 13)
    shot("mouth_open", 15, 0, dist=3.0)
    pose("Idle", 9)
    shot("mouth_idle", -35, 4, dist=3.0)
    shot("mouth_side", 80, 2, dist=3.0)
    for name, frame in ((None, 1), ("Walk", 7), ("Walk", 19), ("Hop", 13)):
        pose(name, frame)
        tag = "legs_%s%02d" % (name or "Rest", frame)
        shot(tag + "_top", 60, 55, dist=4.6)
        shot(tag + "_rear", 150, 25, dist=4.6)
        shot(tag + "_low", 100, -25, dist=4.6)
    for name, frame in (("Eager", 3), ("Sad", 37), ("Sleep", 60), ("Dig", 13), ("Dig", 19), ("Sniff", 16), ("Oink", 9)):
        pose(name, frame)
        shot("flare_%s%03d" % (name, frame), 55, 8, dist=5.4)
    pose("Eat", 5)
    shot("eat_f05", 55, 6)
    pose("Eat", 1)
    shot("eat_f01", 20, 0, dist=3.6)
    pose("Idle", 20)
    shot("idle_f20", -30, 10)
    pose("Idle", 32)
    shot("idle_f32_back", 160, 20)


if __name__ == "__main__":
    main()
