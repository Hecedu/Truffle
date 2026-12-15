# Truffle sleep "Z" (3D)

A blocky extruded letter Z in the same low-poly, banded-palette, glossy 90s-CG style as the
pig, truffle and heart.

![Preview](preview.png)

| File | What it is |
| --- | --- |
| `build_z.py` | Generates the mesh and palette texture, exports, and can render previews. |
| `z.blend` | Editable Blender 4.4 source scene written by the build script. |
| `z_palette.png` | The single 32x32 banded palette texture (also embedded in the `.glb`). |
| `../../src/Assets/z.glb` | The real-time asset: one mesh, one material, no skeleton. |

## Rebuild

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background --python models/zzz/build_z.py -- /tmp/z-previews
```

## Asset facts

- 36 triangles, flat-shaded, one material, one 32x32 PNG texture (nearest-filtered), about 4 KB.
- 1 unit tall, upright, facing +Z in glTF space and centred on the origin.

`src/PigViewer.tsx` floats three of them, each bigger than the last, up over the pig while
it naps (see `FLOATERS` there, which also drives the hearts).
