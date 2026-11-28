#!/usr/bin/env python3
"""Experimental reader for BAR archives in a locally supplied APK.

The index layout is inferred from observed files, not an official format spec.
Extraction writes only to an explicit output path; archive paths are never used
as filesystem paths. Does not execute code from the APK or create a web port.
"""
import argparse
import json
import struct
import sys
import zipfile
import zlib
from dataclasses import asdict, dataclass
from pathlib import Path

MAX_ARCHIVE = 256 * 1024 * 1024
MAX_RAW = 128 * 1024 * 1024
MAX_ENTRIES = 100_000


@dataclass(frozen=True)
class Entry:
    name: str
    offset: int
    size: int
    flag: int
    unknown: int


def parse_bar(data):
    if len(data) < 20 or data[:4] != b'CRAB' or data[4:8] != b'\x01\x00\x00\x00' or data[-4:] != b'CAOE':
        raise ValueError('not a supported CRAB version 1 archive')
    index = struct.unpack_from('<I', data, len(data) - 8)[0]
    if index < 8 or index > len(data) - 12:
        raise ValueError('invalid index offset')
    count = struct.unpack_from('<I', data, index)[0]
    if count > MAX_ENTRIES:
        raise ValueError('too many index entries')
    pos = index + 4
    entries = []
    names = set()
    for _ in range(count):
        if pos + 11 > len(data) - 8:
            raise ValueError('truncated index header')
        offset, size, flag, name_length = struct.unpack_from('<IIBH', data, pos)
        pos += 11
        if name_length < 2 or pos + name_length + 4 > len(data) - 8:
            raise ValueError('invalid index name length')
        name_bytes = data[pos:pos + name_length]
        pos += name_length
        if name_bytes[-1] != 0 or b'\0' in name_bytes[:-1]:
            raise ValueError('invalid index name terminator')
        try:
            name = name_bytes[:-1].decode('utf-8')
        except UnicodeDecodeError as exc:
            raise ValueError('invalid index name encoding') from exc
        unknown = struct.unpack_from('<I', data, pos)[0]
        pos += 4
        if offset < 8 or offset + size > index:
            raise ValueError('entry points outside archive data')
        if name in names:
            raise ValueError('duplicate entry name')
        names.add(name)
        entries.append(Entry(name, offset, size, flag, unknown))
    if pos != len(data) - 8:
        raise ValueError('index length does not match footer')
    return entries


def unwrap_pxzp(data, limit=MAX_RAW):
    if len(data) < 12 or data[:4] != b'PxZP':
        raise ValueError('entry is not a PxZP block')
    raw_size, packed_size = struct.unpack_from('<II', data, 4)
    if raw_size > limit or packed_size != len(data) - 12:
        raise ValueError('invalid PxZP size or output exceeds safety limit')
    try:
        decoder = zlib.decompressobj()
        output = decoder.decompress(data[12:], raw_size + 1)
    except zlib.error as exc:
        raise ValueError('invalid compressed stream') from exc
    if len(output) != raw_size or not decoder.eof or decoder.unused_data or decoder.unconsumed_tail:
        raise ValueError('compressed stream does not match declared size')
    return output


def load_archive(apk_path, member):
    with zipfile.ZipFile(apk_path) as archive:
        info = archive.getinfo(member)
        if info.file_size > MAX_ARCHIVE:
            raise ValueError('archive exceeds inspection safety limit')
        return archive.read(info)


def extract_entry(data, entries, name, decompress=False):
    matches = [entry for entry in entries if entry.name == name]
    if not matches:
        raise ValueError('entry not found')
    entry = matches[0]
    payload = data[entry.offset:entry.offset + entry.size]
    return unwrap_pxzp(payload) if decompress else payload


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('apk', help='local APK path')
    parser.add_argument('archive', help='exact BAR member in the APK, e.g. assets/objects.bar')
    sub = parser.add_subparsers(dest='command', required=True)
    ls = sub.add_parser('list', help='print archive index as JSON')
    ls.add_argument('--filter', default='', help='case-insensitive substring match on entry name')
    extract = sub.add_parser('extract', help='extract one entry to an explicitly specified path')
    extract.add_argument('entry', help='exact entry name from list')
    extract.add_argument('--output', required=True, help='output file; must not already exist')
    extract.add_argument('--decompress', action='store_true', help='unwrap a PxZP block, if present')
    args = parser.parse_args()
    try:
        data = load_archive(args.apk, args.archive)
        entries = parse_bar(data)
        if args.command == 'list':
            print(json.dumps([asdict(e) for e in entries if args.filter.lower() in e.name.lower()], indent=2))
        else:
            output = extract_entry(data, entries, args.entry, args.decompress)
            with Path(args.output).open('xb') as out:
                out.write(output)
            print(f'Wrote {len(output)} bytes to {args.output}')
    except (OSError, KeyError, ValueError, zipfile.BadZipFile, RuntimeError) as exc:
        print(f'BAR operation failed: {exc}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
