# Getaway 2 web-port research

This repository is an **early investigation**, not a complete web port. The
Android APKs examined contain an ARM64 Android `libgame.so` and packaged game
assets, not a browser build or game source. A basic driving experiment includes
extracted map geometry and a reconstructed car, but it is not the original game.
Rebuilding the game and unlocking its original cars still require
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

# Optional: reproduce the map geometry from a local APK
mkdir -p .cache/research
python3 tools/bar.py /path/to/game.apk assets/missions.bar extract data/exported/SmallTown/SmallTown.scene.pxc --output /tmp/smalltown.pxc --decompress
python3 tools/export_map.py /tmp/smalltown.pxc .cache/research/smalltown.g2map

# Optional car geometry; the demo falls back to a placeholder without it
python3 tools/bar.py /path/to/game.apk assets/data.bar extract data/models/Car_50sCruiser.pxc --output /tmp/cruiser.pxc --decompress
python3 tools/export_car.py /tmp/cruiser.pxc .cache/research/car.g2map

# Optional experimental palette colors for the map and car
python3 tools/bar.py /path/to/game.apk assets/data.bar extract data/textures/Palette_Env_City.pvr --output /tmp/city.pvr --decompress
python3 tools/pvr_to_png.py /tmp/city.pvr .cache/research/palette-city.png
python3 tools/bar.py /path/to/game.apk assets/data.bar extract data/textures/Palette_Car.pvr --output /tmp/car-palette.pvr --decompress
python3 tools/pvr_to_png.py /tmp/car-palette.pvr .cache/research/palette-car.png

# Decode supported uncompressed PVR v3 textures to PNG
python3 tools/pvr_to_png.py /tmp/particles.pvr /tmp/particles.png
python3 -m unittest discover -s tests -v
node tests/smoke_game.cjs  # mocked WebGL, not a real-browser test
node tests/physics.cjs
node tests/map_collision.cjs
node tests/chunks.cjs
node tests/controls.cjs
node tests/effects.cjs

# Optional: regenerate the curated roster from the supplied APK
python3 -m tools.export_roster /path/to/game.apk game/assets/cars
```

## Netlify previews and automated checks

`netlify.toml` prepares a static deploy preview: its build runs the Python and
Node regression checks, then stages only `index.html`, `game/`, and `viewer/`
in `build/netlify`. Connect this GitHub repository to a Netlify site and enable
Deploy Previews for pull requests in Netlify. Once these files are pushed, each
PR update can get a Netlify preview link. No Netlify site is created or linked
by this repository alone. The generated preview includes the APK-derived assets
in `game/assets`; check redistribution permission before publishing it.

The GitHub Actions **Preview checks** workflow runs the regression checks and a
real Chromium/WebGL smoke test of the staged site on pushes and pull requests.
It tests loading, driving, controls, vehicle selection, damage and silhouette
occlusion; it does not guarantee that every game feature works. These GitHub
checks and Netlify deployments run independently; configure branch protection
if passing checks should be required before merging.

To run the same checks locally:

```sh
npm ci
npm run build:preview
npx playwright install chromium  # Chromium and OS libraries are required
npm run test:browser
```

To test an actual public Netlify deploy instead of the local staged site, set
`PREVIEW_URL` to its HTTPS `netlify.app` site URL before `npm run test:browser`.
You can also run **Preview checks** manually in GitHub Actions with that URL
once the workflow is on the default branch. Live Netlify testing is manual;
the automatic browser check runs against the staged build, not the deployed URL.

## Driving experiment

The prototype includes its map and car geometry under `game/assets`, so no map
upload or APK is needed to try it. Run `python3 -m http.server 8000` from the
repository root and visit `http://localhost:8000/`, or open the live preview.
A WebGL 2 browser is required. The car accelerates automatically. Use A/D or
left/right arrows to steer, S or down to brake, and hold both steering controls
to reverse. Controls settings offers keyboard or touch controls and remappable
primary keys. Space, W, up, and the touch item button report that no item is
available; power-ups are not implemented. Settings are stored locally when
browser storage is available.

The selector offers 15 experimentally recovered vehicles; each defaults to
an approximate heavy, balanced, or sport handling profile. Engine force and
drag determine the cruising pace rather than a fixed speed cap. Profiles can
also be selected separately. In Controls, choose experimental paint colors or a
police-style paint and flashing roof lights (body recoloring is currently supported
only for the original seven cars). These assignments and effects are
not recovered game stats or liveries, and this is not the full original roster.
The car does not back away automatically when blocked; reverse is manual.
Reset returns to the starting position. **Save map** and **Load map** are optional. Files chosen in the browser are not uploaded to a server. When
served locally, no online game service is needed. Reproducing the files in
`.cache/research` is optional research and does not change the bundled assets.

This is a geometry and input experiment, **not the original game**. Body and
wheel geometry for 15 cars has been recovered; their handling is a placeholder
and appearance and transforms are not fully verified. New
exports preserve UVs for two observed layouts and use draw ranges to combine multiple vertex streams. The preview can sample the city
and car palettes, but applies one palette to the entire map and one to the entire
car: material groups, UV orientation, and other textures are not decoded, so
some colors will be incorrect. Previously saved geometry without UVs still loads
in flat colors. The elevated perspective chase camera smoothly rotates behind
the vehicle, with damped tracking, a lower angle, the car framed below center, look-ahead and speed-based zoom. A stencil-
and depth-tested cyan silhouette appears behind
higher scenery, not flat ground. Prototype collisions are inferred from
near-vertical triangles and a conservative model-sized footprint; low curb and road-marking edges are excluded. They are
approximate, can miss or misidentify obstacles, and are not the original
collision or damage system. The flattened map lacks the metadata needed to
distinguish breakable props from solid walls. Glancing collisions retain
momentum; hard impacts shake the camera and reduce vehicle health, with simple
body deformation, wheel wobble and engine smoke at low health. Wrecked vehicles
can be restarted with Reset. Wheels, body tilt, skid marks, smoke, and sparks
are prototype animations; separate detachable panels have not been recovered.
The prototype samples the surface around the car for slope pitch and bank,
uses gravity and reduced air steering when leaving a crest or ledge, and adds
suspension movement, a ground shadow, dust, camera shake and damage on hard landings. These are
approximate arcade mechanics, not the original physics, and unsuitable or
missing scene geometry can still make ramps and terrain behave incorrectly.

The map selector includes SmallTown and three partial scene exports from the APK
patch: Gamble (13 supported meshes, none skipped), Miami (36 supported, none
skipped), and SmallTown B (36 supported, 8 skipped). Mesh counts cover only
the exporter’s recognized mesh candidates, not every original object or scene
system. Materials, dynamic props, map generation and spawn points have not been
reconstructed faithfully. Regenerate these with
`python3 -m tools.export_patch_maps /path/to/game.apk game/assets/maps`.

The prototype repeats the selected mesh in a moving 3×3 chunk grid,
with plain asphalt connector strips filling gaps between copies. Completely
empty spatial cells get neutral placeholder fields; a safety surface and a
zero-height ground approximation remain in other missing areas. These fillers
are not original scenery, can still appear empty, and do not restore the
original map layout. Collisions and ground queries repeat with the geometry. This is not the original procedural
world: road layouts at chunk edges do not necessarily line up, and the
additional regions are incomplete experiments. There is no traffic, breakable objects,
police, missions, progress save system, or unlocks. Ground following and tile
transforms are approximations, and some scene data may be missing. There is no
offline install or service worker;
the included files must be served locally to run without internet.

The BAR reader understands the index of the examined version 1 archives. It
validates offsets and can optionally unwrap `PxZP` zlib blocks; the index flag
and final per-entry value are not yet understood. It never uses an archive path
as an output path and does not overwrite existing files. The texture converter
supports only 2D uncompressed 8-bit channel textures, reads the first mip level,
and ignores orientation and color-space metadata. Compressed textures and most scene, animation, and game data formats still
need investigation. `tools/pxc_mesh.py` exports positions and triangle indices
as OBJ from some observed PXC mesh layouts, without node transforms, materials,
UVs or animation. The experimental map/car exporters additionally preserve UVs
for one observed layout. Other mesh variants are skipped. See `viewer/README.md`
for the experimental browser geometry viewer.

In the supplied APK version 2.35.08, the library is AArch64. The BAR reader
listed 1,249 object entries and two mission entries; an extracted particle PVR
converted to a 512 × 144 PNG. The helicopter object yielded two mesh chunks
with 297 vertices and 220 triangles in local coordinates. The SmallTown scene
export recovered indexed geometry from all 20 tiles. One tile also contains an
additional four-vertex stream whose purpose remains unknown and is not exported.
Inferred tile translations are only applied when the rotation/scale matrix is
identity. The cruiser body and wheel nodes were also exported using inferred
identity transforms and translations. Palette sampling is experimental; animation
and per-material textures are not yet reconstructed.
These observations do not establish how to load the game or whether a full
browser implementation can be completed. The modified APK was not run or
verified for safety, offline operation, or unlocked content.

The small set of bundled files in `game/assets` is derived from the supplied
APK and belongs to the respective rights holders. Have permission before
redistributing them. Do not add APKs or complete extracted asset archives to
the repository; use only files you have permission to inspect and use.
