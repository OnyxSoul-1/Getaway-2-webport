#!/usr/bin/env python3
"""Experimental SmallTown map export for the local driving research demo.

Recognizes a subset of scene chunks with an identity rotation/scale and a tile
translation after SGPS. Skips unrecognized layouts and never executes the APK.
The output is geometry only; it is not a playable port of the original game.
"""
import argparse
import math
import struct
import sys
from pathlib import Path

try:
    from .pxc_mesh import MAX_FILE, meshes_from_pxc
except ImportError:
    from pxc_mesh import MAX_FILE, meshes_from_pxc


def tile_translation(data, mesh_offset):
    # Observed SmallTown SGPS node immediately precedes each supported mesh.
    node = data.rfind(b'SGPS', max(0, mesh_offset - 4096), mesh_offset)
    if node < 0 or node + 12 > mesh_offset:
        return None
    size, version = struct.unpack_from('<II', data, node + 4)
    end = node + 8 + size
    if version != 1 or not (node + 12 <= mesh_offset < end) or end + 88 > len(data):
        return None
    # Seven bounding values, then a 3x3 matrix and translation. The marker
    # after the 76-byte float block guards against treating random data as one.
    if data[end + 76:end + 81] != b'\x00#RES':
        return None
    values = struct.unpack_from('<19f', data, end)
    matrix, translation = values[7:16], values[16:19]
    if not all(math.isfinite(x) and abs(x) < 1e7 for x in values):
        return None
    identity = (1, 0, 0, 0, 1, 0, 0, 0, 1)
    if any(abs(x - y) > 1e-5 for x, y in zip(matrix, identity)):
        return None
    return translation


def export_scene(data):
    meshes, skipped = meshes_from_pxc(data, with_offsets=True, with_uv=True)
    vertices = bytearray()
    texcoords = bytearray()
    indices = bytearray()
    vertex_count = index_count = used = 0
    for verts, inds, offset, uvs in meshes:
        translation = tile_translation(data, offset)
        if translation is None:
            skipped += 1
            continue
        if vertex_count + len(verts) > 2_000_000 or index_count + len(inds) > 6_000_000:
            raise ValueError('export exceeds geometry limits')
        for vertex in verts:
            vertices.extend(struct.pack('<fff', *(v + t for v, t in zip(vertex, translation))))
        for uv in uvs:
            texcoords.extend(struct.pack('<ff', *uv))
        for index in inds:
            indices.extend(struct.pack('<I', index + vertex_count))
        vertex_count += len(verts)
        index_count += len(inds)
        used += 1
    if not used:
        raise ValueError('no map tiles with supported transforms were found')
    return b'G2M2' + struct.pack('<II', vertex_count, index_count) + vertices + texcoords + indices, used, skipped


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', help='unwrapped scene PXC')
    parser.add_argument('output', help='map output file; must not already exist')
    args = parser.parse_args()
    try:
        path = Path(args.input)
        if path.stat().st_size > MAX_FILE:
            raise ValueError('input exceeds size limit')
        result, used, skipped = export_scene(path.read_bytes())
        with Path(args.output).open('xb') as out:
            out.write(result)
        print(f'Exported {used} tiles; skipped {skipped} unsupported candidates ({len(result)} bytes).')
    except (OSError, ValueError) as exc:
        print(f'Export failed: {exc}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
