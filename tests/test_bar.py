import struct
import unittest
import zlib

from tools.bar import extract_entry, parse_bar, unwrap_pxzp


def pxzp(data):
    packed = zlib.compress(data)
    return b'PxZP' + struct.pack('<II', len(data), len(packed)) + packed


def make_bar(items):
    data = bytearray(b'CRAB\x01\x00\x00\x00')
    index_entries = []
    for name, payload in items:
        offset = len(data)
        data.extend(payload)
        name = name.encode() + b'\0'
        index_entries.append(struct.pack('<IIBH', offset, len(payload), 0, len(name)) + name + struct.pack('<I', 1))
    index = len(data)
    data.extend(struct.pack('<I', len(items)))
    data.extend(b''.join(index_entries))
    data.extend(struct.pack('<I', index) + b'CAOE')
    return bytes(data)


class BarTests(unittest.TestCase):
    def test_list_and_extract(self):
        content = pxzp(b'mesh data')
        bar = make_bar([('data/model.pxc', content), ('other.txt', b'plain')])
        entries = parse_bar(bar)
        self.assertEqual([e.name for e in entries], ['data/model.pxc', 'other.txt'])
        self.assertEqual(extract_entry(bar, entries, 'data/model.pxc'), content)
        self.assertEqual(extract_entry(bar, entries, 'data/model.pxc', True), b'mesh data')
        self.assertEqual(extract_entry(bar, entries, 'other.txt'), b'plain')
        with self.assertRaises(ValueError):
            extract_entry(bar, entries, 'missing')

    def test_bad_archives(self):
        bar = make_bar([('a', b'hello')])
        with self.assertRaises(ValueError):
            parse_bar(bar[:-1])
        with self.assertRaises(ValueError):
            parse_bar(bar[:-8] + struct.pack('<I', 0) + b'CAOE')
        dup = make_bar([('a', b'a'), ('a', b'b')])
        with self.assertRaises(ValueError):
            parse_bar(dup)
        index = struct.unpack_from('<I', bar, len(bar) - 8)[0]
        corrupted = bytearray(bar)
        struct.pack_into('<I', corrupted, index + 4, index + 1)
        with self.assertRaises(ValueError):
            parse_bar(corrupted)

    def test_bad_pxzp(self):
        payload = pxzp(b'a' * 500)
        with self.assertRaises(ValueError):
            unwrap_pxzp(payload, limit=100)
        with self.assertRaises(ValueError):
            unwrap_pxzp(payload[:-1])
        with self.assertRaises(ValueError):
            unwrap_pxzp(b'not a block')


if __name__ == '__main__':
    unittest.main()
