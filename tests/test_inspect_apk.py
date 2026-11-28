import struct
import tempfile
import unittest
import zipfile
import zlib
from pathlib import Path

from tools.inspect_apk import inspect_apk, scan_pxzp


def block(data):
    packed = zlib.compress(data)
    return b'PxZP' + struct.pack('<II', len(data), len(packed)) + packed


class TestPxZP(unittest.TestCase):
    def test_multiple_and_invalid_candidates(self):
        first = block(b'TLPB sample_string')
        second = block(b'MESH sample content')
        invalid = b'PxZP' + struct.pack('<II', 20, 100000) + b'x'
        items = scan_pxzp(b'CRAB' + invalid + first + b'padding' + second)
        self.assertEqual(len(items), 2)
        self.assertEqual(items[0]['offset'], 4 + len(invalid))
        self.assertEqual(items[1]['uncompressed_bytes'], len(b'MESH sample content'))
        self.assertEqual(len(scan_pxzp(first + second, max_blocks=1)), 1)

    def test_corrupt_and_bad_sizes_are_skipped(self):
        payload = block(b'hello there')
        self.assertEqual(scan_pxzp(payload[:-1]), [])
        self.assertEqual(scan_pxzp(payload[:4] + struct.pack('<I', 4) + payload[8:]), [])
        self.assertEqual(scan_pxzp(payload, max_uncompressed=2), [])

    def test_inventory_and_member(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'test.apk'
            with zipfile.ZipFile(path, 'w') as apk:
                apk.writestr('lib/arm64-v8a/libgame.so', b'ELF')
                apk.writestr('assets/db.pxc', block(b'database sample'))
            result = inspect_apk(path, 'assets/db.pxc')
            self.assertEqual(result['entries'], 2)
            self.assertEqual(result['native_libraries'], ['lib/arm64-v8a/libgame.so'])
            self.assertEqual(result['selected_member']['pxzp_blocks'][0]['offset'], 0)
            with self.assertRaises(KeyError):
                inspect_apk(path, 'missing')


if __name__ == '__main__':
    unittest.main()
