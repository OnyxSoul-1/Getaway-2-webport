import array
import math
import struct
import sys
import unittest
from pathlib import Path

ASSETS = Path(__file__).resolve().parent.parent / 'game' / 'assets'


class BundledAssetTests(unittest.TestCase):
    def test_geometry_files_are_usable_v2(self):
        for name in ('smalltown.g2map', 'car.g2map', 'maps/Gamble.g2map', 'maps/Miami.g2map', 'maps/SmallTown_B.g2map'):
            with self.subTest(name=name):
                data = (ASSETS / name).read_bytes()
                self.assertEqual(data[:4], b'G2M2')
                vertices, indices = struct.unpack_from('<II', data, 4)
                self.assertGreater(vertices, 0)
                self.assertGreater(indices, 0)
                self.assertEqual(indices % 3, 0)
                self.assertEqual(len(data), 12 + vertices * 20 + indices * 4)
                floats = array.array('f')
                floats.frombytes(data[12:12 + vertices * 20])
                index_data = array.array('I')
                index_data.frombytes(data[12 + vertices * 20:])
                if sys.byteorder != 'little':
                    floats.byteswap()
                    index_data.byteswap()
                self.assertTrue(all(math.isfinite(value) and abs(value) <= 1e7 for value in floats))
                self.assertLess(max(index_data), vertices)

    def test_palette_files_have_png_signatures(self):
        for name in ('palette-car.png', 'palette-city.png'):
            with self.subTest(name=name):
                self.assertEqual((ASSETS / name).read_bytes()[:8], b'\x89PNG\r\n\x1a\n')


if __name__ == '__main__':
    unittest.main()
