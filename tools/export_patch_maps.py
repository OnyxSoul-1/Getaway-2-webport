#!/usr/bin/env python3
"""Extract selected partial scene geometry from the APK's bundled patch ZIP."""
from io import BytesIO
from pathlib import Path
import sys
from zipfile import ZipFile
from .bar import parse_bar, extract_entry
from .export_map import export_scene

MAPS = ('Gamble', 'Miami', 'SmallTown_B')

def main():
    if len(sys.argv) != 3:
        raise SystemExit('Usage: python3 -m tools.export_patch_maps input.apk output_directory')
    out = Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
    with ZipFile(sys.argv[1]) as apk, ZipFile(BytesIO(apk.read('assets/youtubeapi.html'))) as patch:
        path = next(n for n in patch.namelist() if n.endswith('/patch_missions.bar'))
        archive = patch.read(path)
    entries = parse_bar(archive)
    for name in MAPS:
        scene = extract_entry(archive, entries, f'data/exported/{name}/{name}.scene.pxc', True)
        geometry, used, skipped = export_scene(scene)
        (out / f'{name}.g2map').write_bytes(geometry)
        print(f'{name}: exported {used} meshes; skipped {skipped} unsupported candidates')

if __name__ == '__main__': main()
