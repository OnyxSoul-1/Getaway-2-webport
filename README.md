# Getaway 2 web-port research

This repository is an **early investigation**, not a complete web port. The
Android APKs examined contain an ARM64 Android `libgame.so` and packaged game
assets, not a browser build or game source. A basic driving experiment can show
extracted map geometry and an optional reconstructed car, but it is not the
original game. Rebuilding the game and unlocking its original cars still require
substantial further work.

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

# Prepare locally extracted map geometry for the driving experiment
mkdir -p .cache/research
python3 tools/bar.py /path/to/game.apk assets/missions.bar extract data/exported/SmallTown/SmallTown.scene.pxc --output /tmp/smalltown.pxc --decompress
python3 tools/export_map.py /tmp/smalltown.pxc .cache/research/smalltown.g2map

# Optional untextured car model; the demo falls back to a placeholder without it
python3 tools/bar.py /path/to/game.apk assets/data.bar extract data/models/Car_50sCruiser.pxc --output /tmp/cruiser.pxc --decompress
python3 tools/export_car.py /tmp/cruiser.pxc .cache/research/car.g2map

# Decode supported uncompressed PVR v3 textures to PNG
python3 tools/pvr_to_png.py /tmp/particles.pvr /tmp/particles.png
python3 -m unittest discover -s tests -v
node tests/smoke_game.cjs  # mocked WebGL, not a real-browser test
```

## Driving experiment

With the map export above, run `python3 -m http.server 8000` from the repository
root and visit `http://localhost:8000/`. A WebGL 2 browser is required. The map
loads automatically if the local export exists. Use WASD or arrow keys (or touch
controls) to drive; reset returns to the starting position. Click **Save map**
to keep a copy, and use **Load map** to choose it in a later session. Files
chosen in the browser are not uploaded to a server. When running locally, no
online game service is needed. The assets are not included in Git or snapshots,
so save a copy or regenerate them if `.cache` is lost.

This is a geometry and input experiment, **not the original game**. An optional
untextured body and wheels have been extracted from one car model; its handling
is a placeholder and its appearance and transforms are not fully verified.
There is no obstacle collision, traffic, police, missions, textures, save system,
or unlocks. Ground following and tile transforms are approximations, and some
scene data may be missing. There is no offline install or service worker; the
files must be served locally after obtaining the APK.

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
with 297 vertices and 220 triangles in local coordinates. The SmallTown scene
export recovered indexed geometry from all 20 tiles. One tile also contains an
additional four-vertex stream whose purpose remains unknown and is not exported.
Inferred tile translations are only applied when the rotation/scale matrix is
identity. The cruiser body and wheel nodes were also exported using inferred
identity transforms and translations, without textures or animation.
These observations do not establish how to load the game or whether a full
browser implementation can be completed. The modified APK was not run or
verified for safety, offline operation, or unlocked content.

Do not commit APKs, extracted game assets, or other large copyrighted binaries
to this repository. Use only files you have permission to inspect and use.
