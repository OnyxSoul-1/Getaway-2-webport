#!/usr/bin/env python3
"""Convert a limited subset of PVR v3 textures into PNG, without dependencies.

Supports uncompressed 8-bit r/g/b/a and luminance channels, a single 2D image,
and the first mip level only. Compressed PVR formats are intentionally rejected.
"""
import argparse
import struct
import sys
import zlib
from pathlib import Path

MAX_PIXELS = 32_000_000


def chunk(kind, data):
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff)


def convert_pvr(data):
    if len(data) < 52:
        raise ValueError('truncated PVR header')
    (version, flags, fmt, colorspace, channel_type, height, width, depth,
     surfaces, faces, mipmaps, metadata_size) = struct.unpack_from('<IIQIIIIIIIII', data)
    if version != 0x03525650:
        raise ValueError('not a little-endian PVR v3 texture')
    if width < 1 or height < 1 or width * height > MAX_PIXELS:
        raise ValueError('invalid dimensions or texture too large')
    if depth != 1 or surfaces != 1 or faces != 1 or mipmaps < 1:
        raise ValueError('only single 2D textures are supported')
    # PVR v3 stores channel letters in the low 32 bits, their bit widths in
    # the high 32. Numeric formats (e.g. ETC/PVRTC) have a zero high half.
    channels = struct.pack('<I', fmt & 0xffffffff).rstrip(b'\0')
    sizes = struct.pack('<I', fmt >> 32)
    if not channels or len(set(channels)) != len(channels) or any(c not in b'rgba l'.replace(b' ', b'') for c in channels):
        raise ValueError('unsupported or compressed pixel format')
    if any(sizes[i] != 8 for i in range(len(channels))) or any(sizes[len(channels):]):
        raise ValueError('only 8-bit channels are supported')
    if channel_type != 0:
        raise ValueError('only unsigned normalized byte channels are supported')
    start = 52 + metadata_size
    pixel_size = len(channels)
    end = start + width * height * pixel_size
    if start > len(data) or end > len(data):
        raise ValueError('truncated pixel data')
    pixels = memoryview(data)[start:end]
    rows = bytearray()
    for y in range(height):
        rows.append(0)  # PNG filter: none
        for x in range(width):
            p = (y * width + x) * pixel_size
            values = dict(zip(channels, pixels[p:p + pixel_size]))
            lum = values.get(ord('l'), 0)
            rows.extend((values.get(ord('r'), lum), values.get(ord('g'), lum),
                         values.get(ord('b'), lum), values.get(ord('a'), 255)))
    header = struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('input', help='local uncompressed PVR v3 file')
    p.add_argument('output', help='PNG output path; must not already exist')
    args = p.parse_args()
    try:
        image = convert_pvr(Path(args.input).read_bytes())
        with Path(args.output).open('xb') as out:
            out.write(image)
    except (ValueError, OSError) as exc:
        print(f'Conversion failed: {exc}', file=sys.stderr)
        return 1
    print(f'Wrote {len(image)} bytes to {args.output}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
