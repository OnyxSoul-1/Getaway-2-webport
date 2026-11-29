#!/usr/bin/env python3
"""Export supported body and wheel geometry from a local car PXC to G2MP.

Experimental: recognizes only selected nodes with identity local rotation and
scale, applying their observed translations. Materials, textures, animation and
parent transforms are not exported. No game assets are distributed here.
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


def node_info(data, mesh_offset):
    node = data.rfind(b'SGPS', max(0, mesh_offset - 4096), mesh_offset)
    if node < 0 or node + 14 > mesh_offset:
        return None
    size, version, name_length = struct.unpack_from('<IIH', data, node + 4)
    end = node + 8 + size
    name_end = node + 14 + name_length
    if version != 1 or not (node + 14 < name_end < mesh_offset < end <= len(data)):
        return None
    name = data[node + 14:name_end]
    if not name.endswith(b'\0') or b'\0' in name[:-1]:
        return None
    if name not in (b'body\0', b'Wheel_FL\0', b'Wheel_FR\0', b'Wheel_RL\0', b'Wheel_RR\0'):
        return None
    # The observed resource block immediately follows 12 transform floats and
    # one byte. Reject any variant that does not have that exact layout.
    res = mesh_offset - 12
    if res - 49 < name_end or data[res:mesh_offset] != b'#RES\x04\x00\x00\x00\x00\x00\x00\x00' or data[res-1] != 0:
        return None
    values = struct.unpack_from('<12f', data, res - 49)
    if not all(math.isfinite(x) and abs(x) < 1e7 for x in values):
        return None
    if any(abs(x-y) > 1e-5 for x, y in zip(values[:9], (1,0,0,0,1,0,0,0,1))):
        return None
    return name[:-1].decode('ascii'), values[9:]


def export_car(data):
    # Observed version 0x10050 stores the transforms as floats. Older versions
    # can use fixed point, which this experimental exporter must not guess.
    if data[:16] != b'\x17\x39\x7e\xb1\0\0\x01\0M<+\x1aP\0\x01\0':
        raise ValueError('unsupported PXC container/version for car export')
    meshes, skipped = meshes_from_pxc(data, with_offsets=True, with_uv=True)
    selected = []
    names = set()
    for vertices, indices, offset, uvs in meshes:
        node = node_info(data, offset)
        if node is None:
            skipped += 1
            continue
        name, translation = node
        if name in names:
            raise ValueError('duplicate supported car node')
        names.add(name)
        moved = [tuple(v + t for v, t in zip(vertex, translation)) for vertex in vertices]
        selected.append((moved, indices, uvs))
    if 'body' not in names:
        raise ValueError('no supported car body found')
    if sum(len(v) for v, _, _ in selected) > 2_000_000 or sum(len(i) for _, i, _ in selected) > 6_000_000:
        raise ValueError('export exceeds geometry limits')
    min_y = min(v[1] for verts, _, _ in selected for v in verts)
    vertices, texcoords, indices = bytearray(), bytearray(), bytearray()
    n = m = 0
    for verts, inds, uvs in selected:
        for x, y, z in verts:
            vertices.extend(struct.pack('<fff', x, y - min_y, z))
        for uv in uvs:
            texcoords.extend(struct.pack('<ff', *uv))
        for index in inds:
            indices.extend(struct.pack('<I', index + n))
        n += len(verts)
        m += len(inds)
    return b'G2M2' + struct.pack('<II', n, m) + vertices + texcoords + indices, names, skipped


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', help='unwrapped car PXC')
    parser.add_argument('output', help='car output file; must not already exist')
    args = parser.parse_args()
    try:
        path = Path(args.input)
        if path.stat().st_size > MAX_FILE:
            raise ValueError('input exceeds size limit')
        result, names, skipped = export_car(path.read_bytes())
        with Path(args.output).open('xb') as out:
            out.write(result)
        print(f'Exported {", ".join(sorted(names))}; skipped {skipped} candidates. No textures or animation.')
    except (OSError, ValueError) as exc:
        print(f'Export failed: {exc}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
