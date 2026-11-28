# Getaway 2 web-port research

This repository is an **early investigation**, not a playable web port. The
Android APKs examined contain an ARM64 Android `libgame.so` and packaged game
assets, not a browser build or game source. Rebuilding a faithful game requires
substantial further work; offline play and unlocked cars are not implemented.

## APK inspection

These experimental tools run on a local APK without executing it. They require
Python 3 and no third-party packages:

```sh
# General package and compressed-block inventory
python3 tools/inspect_apk.py /path/to/game.apk
python3 tools/inspect_apk.py /path/to/game.apk --member assets/objects.bar --max-blocks 5

# List the inferred BAR index, or extract one named file to an explicit path
python3 tools/bar.py /path/to/game.apk assets/objects.bar list --filter helicopter
python3 tools/bar.py /path/to/game.apk assets/data.bar extract data/particles/particles.pvr --output /tmp/particles.pvr --decompress

# Export supported PXC geometry to OBJ (no transforms/materials)
python3 tools/bar.py /path/to/game.apk assets/objects.bar extract data/objects/airstrike/Helicopter.pxc --output /tmp/helicopter.pxc --decompress
python3 tools/pxc_mesh.py /tmp/helicopter.pxc /tmp/helicopter.obj

# Decode supported uncompressed PVR v3 textures to PNG
python3 tools/pvr_to_png.py /tmp/particles.pvr /tmp/particles.png
python3 -m unittest discover -s tests -v
```

The BAR reader understands the index of the examined version 1 archives. It
validates offsets and can optionally unwrap `PxZP` zlib blocks; the index flag
and final per-entry value are not yet understood. It never uses an archive path
as an output path and does not overwrite existing files. The texture converter
supports only 2D uncompressed 8-bit channel textures, reads the first mip level,
and ignores orientation and color-space metadata. Compressed textures and most scene, animation, and game data formats still
need investigation. `tools/pxc_mesh.py` exports positions and triangle indices
from some observed PXC mesh layouts, but does not apply node transforms or
export materials, UVs or animation. Other mesh variants are skipped. See
`viewer/README.md` for the experimental browser geometry viewer.

In the supplied APK version 2.35.08, the library is AArch64. The BAR reader
listed 1,249 object entries and two mission entries; an extracted particle PVR
converted to a 512 × 144 PNG. The helicopter object yielded two mesh chunks
with 297 vertices and 220 triangles in local coordinates. These observations do not establish how to load
the game or whether a full browser implementation can be completed. The
modified APK was not run or verified for safety, offline operation, or unlocked
content.

Do not commit APKs, extracted game assets, or other large copyrighted binaries
to this repository. Use only files you have permission to inspect and use.
