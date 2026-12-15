# Truffle heart (3D)

A chunky, faceted, glossy heart prop in the same low-poly, banded-palette 90s-CG style as
the pig in `../pig` and the truffle in `../truffle`.

![Preview](preview.png)

| File | What it is |
| --- | --- |
| `build_heart.py` | Generates the mesh and palette texture, exports, and can render previews. |
| `heart.blend` | Editable Blender 4.4 source scene written by the build script. |
| `heart_palette.png` | The single 32x32 banded palette texture (also embedded in the `.glb`). |
| `../../src/Assets/heart.glb` | The real-time asset: one mesh, one material, no skeleton. |

## Rebuild

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background --python models/heart/build_heart.py -- /tmp/heart-previews
```

## Asset facts

- 128 triangles, flat-shaded, one material, one 32x32 PNG texture (nearest-filtered), about 11 KB.
- 1 unit tall, upright, facing +Z in glTF space and centred on the origin so it spins on its own axis.

`src/PigViewer.tsx` floats three of them up over the pig's head after it eats a truffle
(see `FLOATERS` there, which also drives the sleep Zs).
