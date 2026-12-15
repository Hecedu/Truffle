# Truffle truffle (3D)

A lumpy, warty black truffle in the same low-poly, banded-palette, glossy 90s-CG style as
the pig in `../pig`.

![Preview](preview.png)

| File | What it is |
| --- | --- |
| `build_truffle.py` | Generates the mesh and palette texture, exports, and can render previews. |
| `truffle.blend` | Editable Blender 4.4 source scene written by the build script. |
| `truffle_palette.png` | The single 32x32 banded palette texture (also embedded in the `.glb`). |
| `../../src/Assets/truffle.glb` | The real-time asset: one mesh, one material, no skeleton. |

## Rebuild

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background --python models/truffle/build_truffle.py -- /tmp/truffle-previews
```

## Asset facts

- 240 triangles, flat-shaded, one material, one 32x32 PNG texture (nearest-filtered), about 26 KB.
- About 1.1 units wide and 1 unit tall, sitting on the origin (the pig is about 1.4 units tall).

`src/TruffleViewer.tsx` shows it in the lower-left corner of the landing page: it pops into
place and turns slowly until the user drags it. Dropped over the divider it lands there
and the pig eats it; dropped anywhere else it falls off the page. Either way a new one
pops into the corner. Size, resolution, frame rate, gravity and the rest are the props
listed in `TRUFFLE_VIEWER_DEFAULTS` there.
