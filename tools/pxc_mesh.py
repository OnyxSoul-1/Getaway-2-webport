#!/usr/bin/env python3
"""Experimental extraction of certain PXC MESH variants to geometry-only OBJ.

Mesh layouts were inferred from the supplied APK; unsupported layouts are
skipped. Object transforms, materials, UVs, textures and animation are not
exported. Never execute data from an untrusted file.
"""
import argparse
import math
import struct
import sys
from pathlib import Path

# Observed vertex layouts. Only the first three little-endian floats (position)
# are currently understood well enough for export.
STRIDES = {0x2101: 24, 0x2141: 28, 0x2121: 36, 0xc02141: 36}
MAX_VERTICES = 1_000_000
MAX_INDICES = 3_000_000
MAX_FILE = 128 * 1024 * 1024


def meshes_from_pxc(data, with_offsets=False, with_uv=False):
    if len(data) > MAX_FILE:
        raise ValueError('PXC exceeds safety limit')
    if data[:4] == b'M<+\x1a':
        pos = 8
    elif data[:8] == b'\x17\x39\x7e\xb1\x00\x00\x01\x00' and data[8:12] == b'M<+\x1a':
        pos = 16
    else:
        raise ValueError('not a recognized unwrapped PXC scene object')
    meshes = []
    skipped = 0
    while True:
        at = data.find(b'MESH', pos)
        if at < 0:
            break
        pos = at + 4
        if at + 60 > len(data):
            skipped += 1
            continue
        size = struct.unpack_from('<I', data, at + 4)[0]
        start, end = at + 8, at + 8 + size
        if end > len(data) or size < 52:
            skipped += 1
            continue
        vertex_streams, index_streams = struct.unpack_from('<II', data, start + 32)
        if vertex_streams not in (1, 2) or index_streams != 1:
            skipped += 1
            continue
        fmt, count = struct.unpack_from('<II', data, start + 40)
        stride = STRIDES.get(fmt)
        if stride is None or not 0 < count <= MAX_VERTICES:
            skipped += 1
            continue
        vertices_start = start + 52
        index_header = vertices_start + count * stride
        if vertex_streams == 2:
            # The observed SmallTown tile has a separate four-vertex stream,
            # followed by indices referencing only the first stream. Its
            # purpose is not known; don't pretend to export its geometry.
            if index_header + 12 > end:
                skipped += 1
                continue
            extra_fmt, extra_count, extra_type = struct.unpack_from('<III', data, index_header)
            if extra_fmt != 0xa141 or extra_count != 4 or extra_type != 0x10005:
                skipped += 1
                continue
            index_header += 12 + extra_count * 36
        if index_header + 12 > end:
            skipped += 1
            continue
        kind, index_count, index_format = struct.unpack_from('<III', data, index_header)
        index_start = index_header + 12
        index_end = index_start + 2 * index_count
        if (kind != 4 or index_format not in (0x10000, 0x10005) or
                not 0 < index_count <= MAX_INDICES or index_count % 3 or
                index_end + 4 > end or data[index_end:index_end + 4] != b'GaRM'):
            skipped += 1
            continue
        indices = struct.unpack_from('<' + str(index_count) + 'H', data, index_start)
        if max(indices) >= count:
            skipped += 1
            continue
        vertices = [struct.unpack_from('<fff', data, vertices_start + stride * i) for i in range(count)]
        if not all(math.isfinite(c) and abs(c) <= 1e7 for v in vertices for c in v):
            skipped += 1
            continue
        result = (vertices, indices)
        if with_offsets:
            result += (at,)
        if with_uv:
            # Only this layout's final two float fields have been identified as
            # UVs; do not guess for the other supported position layouts.
            if fmt != 0x2141:
                skipped += 1
                continue
            uvs = [struct.unpack_from('<ff', data, vertices_start + stride * i + 20) for i in range(count)]
            if not all(math.isfinite(c) and abs(c) <= 1e7 for uv in uvs for c in uv):
                skipped += 1
                continue
            result += (uvs,)
        meshes.append(result)
        pos = end
    return meshes, skipped


def to_obj(meshes):
    lines = ['# Experimental geometry-only PXC export',
             '# Local coordinates only; no hierarchy, materials, UVs or animations.']
    base = 1
    for i, (vertices, indices) in enumerate(meshes, 1):
        lines.append(f'o mesh_{i}')
        lines.extend('v {:.9g} {:.9g} {:.9g}'.format(*vertex) for vertex in vertices)
        for j in range(0, len(indices), 3):
            lines.append('f {} {} {}'.format(*(base + x for x in indices[j:j + 3])))
        base += len(vertices)
    return '\n'.join(lines) + '\n'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', help='unwrapped local PXC (use bar.py extract --decompress first)')
    parser.add_argument('output', help='OBJ output path; must not already exist')
    args = parser.parse_args()
    try:
        input_path = Path(args.input)
        if input_path.stat().st_size > MAX_FILE:
            raise ValueError('PXC exceeds safety limit')
        meshes, skipped = meshes_from_pxc(input_path.read_bytes())
        if not meshes:
            raise ValueError(f'no supported mesh layouts found ({skipped} candidates skipped)')
        with Path(args.output).open('x', encoding='utf-8') as out:
            out.write(to_obj(meshes))
    except (OSError, ValueError) as exc:
        print(f'Export failed: {exc}', file=sys.stderr)
        return 1
    print(f'Exported {len(meshes)} mesh(es), {sum(len(v) for v, _ in meshes)} vertices, '
          f'{sum(len(i) // 3 for _, i in meshes)} triangles; {skipped} candidates skipped. '
          'Transforms and materials are not included.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
