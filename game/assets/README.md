# Included prototype assets

These files were generated from the APK supplied for this project (version
2.35.08). They are included so that the experimental driving prototype has a
map immediately. They are not original game source and do not make the project
a complete or faithful web port.

- `smalltown.g2map`: recovered map geometry, translated tile positions and UVs.
- `car.g2map`: fallback geometry and UVs for the 50s Cruiser.
- `cars/`: fifteen experimentally recovered body/wheel models and a manifest of
  inferred wheel pivots and vertex ranges. Handling profiles are prototype
  choices, not original vehicle stats; this is not the full playable roster.
- `maps/`: experimental patch scene exports (Gamble, Miami, SmallTown B); unsupported
  transforms are skipped, and the prototype uses the city palette for all maps.
- `palette-city.png` and `palette-car.png`: converted palette textures.

The curated roster can be regenerated with `python3 -m tools.export_roster
/path/to/game.apk game/assets/cars`. The exporter supports only a particular
observed body/wheel layout and excludes unsupported vehicle nodes. Selected patch
scenes can be reproduced with `python3 -m tools.export_patch_maps /path/to/game.apk
game/assets/maps`; the scene exporter skips unrecognized transforms.

Some geometry, materials and UV conventions are not understood; the renderer
uses a single palette per mesh and therefore renders some objects incorrectly.
The game and its original assets belong to their respective rights holders.
Have permission before distributing these derived files. APKs and full extracted
asset archives should remain outside the repository.
