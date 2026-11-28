#!/usr/bin/env python3
"""Inspect a locally supplied Android package and experimental PxZP asset blocks.

This does not execute the APK or distribute its contents. The format is only
partly understood: scanning is heuristic, not a complete BAR archive parser.
"""
import argparse
import json
import re
import struct
import sys
import zipfile
import zlib

MAX_FILE = 256 * 1024 * 1024
MAX_BLOCK = 64 * 1024 * 1024


def scan_pxzp(data, max_blocks=10, max_uncompressed=MAX_BLOCK):
    """Find and validate PxZP + uint32 LE lengths + zlib payloads.

    Other bytes in a BAR may contain the magic by chance, so invalid candidates
    are skipped. A valid block requires an exact stream and declared output size.
    """
    blocks = []
    pos = 0
    while len(blocks) < max_blocks:
        start = data.find(b'PxZP', pos)
        if start < 0 or start + 12 > len(data):
            break
        raw_len, packed_len = struct.unpack_from('<II', data, start + 4)
        end = start + 12 + packed_len
        pos = start + 1
        if raw_len > max_uncompressed or packed_len == 0 or end > len(data):
            continue
        try:
            decoder = zlib.decompressobj()
            raw = decoder.decompress(data[start + 12:end], raw_len + 1)
        except zlib.error:
            continue
        if len(raw) != raw_len or not decoder.eof or decoder.unused_data or decoder.unconsumed_tail:
            continue
        strings = []
        for match in re.findall(rb'[\x20-\x7e]{6,}', raw):
            text = match.decode('ascii')[:120]
            if text not in strings:
                strings.append(text)
            if len(strings) == 8:
                break
        blocks.append({'offset': start, 'compressed_bytes': packed_len,
                       'uncompressed_bytes': raw_len,
                       'content_magic_hex': raw[:8].hex(), 'sample_strings': strings})
        pos = end
    return blocks


def inspect_apk(path, member=None, max_blocks=10):
    if max_blocks < 1:
        raise ValueError('max-blocks must be positive')
    with zipfile.ZipFile(path) as apk:
        infos = apk.infolist()
        libs = [i.filename for i in infos if i.filename.startswith('lib/') and i.filename.endswith('.so')]
        sources = [i.filename for i in infos if i.filename.lower().endswith(('.cpp', '.c', '.h', '.cs'))]
        assets = [{'name': i.filename, 'bytes': i.file_size} for i in infos
                  if i.filename.startswith('assets/') and i.filename.endswith(('.bar', '.pxc'))]
        result = {'apk': str(path), 'entries': len(infos), 'native_libraries': libs,
                  'source_files': sources, 'wasm_files': [i.filename for i in infos if i.filename.endswith('.wasm')],
                  'game_archives': assets}
        if member is not None:
            info = apk.getinfo(member)
            if info.file_size > MAX_FILE:
                raise ValueError('selected member exceeds the 256 MiB inspection limit')
            data = apk.read(info)
            result['selected_member'] = {'name': member, 'bytes': len(data),
                                         'header_hex': data[:16].hex(),
                                         'pxzp_blocks': scan_pxzp(data, max_blocks)}
    return result


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('apk', help='path to an APK provided locally')
    p.add_argument('--member', help='exact APK entry name to scan for PxZP blocks')
    p.add_argument('--max-blocks', type=int, default=10, help='maximum valid blocks to report (default: 10)')
    args = p.parse_args()
    try:
        result = inspect_apk(args.apk, args.member, args.max_blocks)
    except (OSError, ValueError, KeyError, zipfile.BadZipFile, RuntimeError) as e:
        print(f'Inspection failed: {e}', file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
