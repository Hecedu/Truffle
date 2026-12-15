# Truffle pig (3D)

A low-poly, 90s-CG-style, fully rigged, friendly pig inspired by the pig GIFs in `src/Assets/`.

![Preview](preview.png)

| File | What it is |
| --- | --- |
| `build_pig.py` | Generates everything (mesh, palette texture, rig, weights, animations) and exports. |
| `verify_pig.py` | Re-imports the exported `.glb`, prints its stats and renders preview stills. |
| `pig.blend` | Editable Blender 4.4 source scene written by the build script. |
| `pig_palette.png` | The single 64x64 banded palette texture (also embedded in the `.glb`). |
| `../../src/Assets/pig.glb` | The real-time asset: one mesh, one material, skeleton and animations. |

## Rebuild

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background --python models/pig/build_pig.py
/Applications/Blender.app/Contents/MacOS/Blender --background --python models/pig/verify_pig.py -- /tmp/pig-previews
```

`pig.blend` and `pig.glb` are build outputs: change proportions, colours, bones or
animations in `build_pig.py` and re-run, rather than editing them by hand.

## Asset facts

- 2,047 triangles, one mesh primitive, one material, one 64x64 PNG texture (nearest-filtered).
- 27 bones: `root`, `hips`, `spine`, `chest`, `neck`, `head`, `snout`, `jaw`, `ear_L/R`,
  `eyelid_L/R`, `tail_01..03`, and `foreleg_/hindleg_` + `upper/lower/hoof` + `_L/_R`.
- At most 2 bone influences per vertex.
- Animations (authored at 24 fps, exported at 12 samples a second):
  `Idle` (2 s loop), `Walk` (1 s loop, in place), `Eat` (1 s loop), and the one-shot tricks
  `Hop` (1 s), `Sleep` (5 s: lies down, dozes, gets up), `Dig` (2 s), `Sniff` (2 s), `Oink` (1.25 s).
  `Eager` (0.5 s loop, begging for a truffle) and `Sad` (3 s, after losing one) are used by the truffle game.
  `Blink` (0.4 s) only moves the eyelids, so it can be layered over the others. Each eyelid is a
  shell that wraps well past half the eye, so a shut eye is covered from the side as well as the front.
- The pig faces +Z in glTF space (Y up) and stands on the origin; it is about 1.4 units tall.

## Using it on the site

`src/PigViewer.tsx` shows the pig as a small pet that wanders along the landing page's
divider, plays a random trick every so often and whenever it is clicked. Its size,
resolution, frame rate and temperament are the props listed in `PIG_VIEWER_DEFAULTS`
there; the tricks are the `FLARES` list.

The pig and the draggable truffle (`src/TruffleViewer.tsx`) talk through `src/petWorld.ts`:
while the truffle is dragged the pig runs along under it, a truffle dropped on the divider
gets eaten (hearts), and one dropped anywhere else falls off the page (a sad pig).

The material is exported as glossy glTF PBR (roughness 0.28); the viewer swaps it at load
time for a `MeshPhongMaterial` that reuses the same texture, for a harder 90s highlight.
