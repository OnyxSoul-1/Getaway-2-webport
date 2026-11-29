#!/usr/bin/env python3
"""Experimental extraction of certain PXC MESH variants to geometry-only OBJ.

Mesh layouts were inferred from the supplied APK; unsupported layouts are
skipped. Draw ranges select supported vertex streams, and optional UVs are
exported for two layouts. The OBJ output has no transforms or materials.
Never execute data from an untrusted file.
"""
import argparse
import math
import struct
import sys
from pathlib import Path

# Observed vertex layouts; positions and selected UVs are decoded.
STRIDES = {0x2101: 24, 0x2141: 28, 0xa141: 36, 0x2121: 36, 0xc02141: 36}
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
        # The first vertex stream header is embedded in the fixed mesh header;
        # later streams each have a 12-byte format/count/type header. Material
        # draw ranges below specify which stream each triangle range uses.
        cursor = start + 40
        streams = []
        valid = True
        for stream_index in range(vertex_streams):
            if cursor + 12 > end:
                valid = False; break
            fmt, count, _ = struct.unpack_from('<III', data, cursor)
            stride = STRIDES.get(fmt)
            vertex_start = cursor + 12
            if stride is None or not 0 < count <= MAX_VERTICES or vertex_start + count * stride > end:
                valid = False; break
            if with_uv and fmt not in (0x2141, 0xa141):
                valid = False; break
            streams.append((fmt, count, stride, vertex_start))
            cursor = vertex_start + count * stride
        if not valid or cursor + 12 > end:
            skipped += 1
            continue
        kind, index_count, index_format = struct.unpack_from('<III', data, cursor)
        width = {4: 2, 6: 4}.get(kind)
        index_start = cursor + 12
        index_end = index_start + (width or 0) * index_count
        if (width is None or index_format not in (0x10000, 0x10005) or
                not 0 < index_count <= MAX_INDICES or index_count % 3 or
                index_end + 4 > end or data[index_end:index_end + 4] not in (b'GaRM', b'RMAR')):
            skipped += 1
            continue
        indices = struct.unpack_from('<' + str(index_count) + ('H' if width == 2 else 'I'), data, index_start)
        # Material record is followed by a draw-range table: eight uint32s per
        # group, including index count/start and vertex stream. Validate every
        # range before remapping; never guess which stream a group references.
        groups = None
        if index_end + 8 <= end:
            group_start = index_end + 8 + struct.unpack_from('<I', data, index_end + 4)[0]
            if group_start + 8 <= end:
                n_groups = struct.unpack_from('<I', data, group_start)[0]
                if 0 < n_groups <= 10000 and group_start + 4 + n_groups * 32 + 4 == end:
                    groups = [struct.unpack_from('<8I', data, group_start + 4 + i * 32) for i in range(n_groups)]
        if groups is None:
            # Older minimal meshes and fixtures have no decoded draw table.
            # Only the unambiguous first-stream-only layout is safe to export.
            if (len(streams) > 1 and index_end + 4 != end) or max(indices) >= streams[0][1]:
                skipped += 1; continue
            groups = [(5, 0, index_count, 0, 0, 0, 0, 0)]
        bases = []
        vertices = []
        uvs = []
        for fmt, count, stride, vertex_start in streams:
            bases.append(len(vertices))
            vertices.extend(struct.unpack_from('<fff', data, vertex_start + stride * i) for i in range(count))
            if with_uv:
                uvs.extend(struct.unpack_from('<ff', data, vertex_start + stride * i + 20) for i in range(count))
        if not all(math.isfinite(c) and abs(c) <= 1e7 for v in vertices for c in v) or (with_uv and not all(math.isfinite(c) and abs(c) <= 1e7 for uv in uvs for c in uv)):
            skipped += 1; continue
        remapped = []
        next_index = 0
        for primitive, material, count, first, stream, _, min_vertex, max_vertex in groups:
            if primitive != 5 or stream >= len(streams) or first != next_index or not count or count % 3 or first + count > index_count:
                valid = False; break
            group_indices = indices[first:first + count]
            if max(group_indices) >= streams[stream][1]:
                valid = False; break
            remapped.extend(bases[stream] + i for i in group_indices)
            next_index += count
        if not valid or next_index != index_count:
            skipped += 1; continue
        # Discard unused streams so car exporters retain their original layout.
        if len(groups) == 1 and groups[0][4] == 0:
            vertices = vertices[:streams[0][1]]
            if with_uv: uvs = uvs[:streams[0][1]]
        result = (vertices, tuple(remapped))
        if with_offsets:
            result += (at,)
        if with_uv:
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
