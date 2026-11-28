import struct
import unittest
import zlib
from tools.pvr_to_png import convert_pvr


def pvr(channels=b'rgba', pixels=b'\x01\x02\x03\x04', width=1, height=1, metadata=b''):
    spec = channels.ljust(4, b'\0') + bytes([8] * len(channels)).ljust(4, b'\0')
    fmt = struct.unpack('<Q', spec)[0]
    return struct.pack('<IIQIIIIIIIII', 0x03525650, 0, fmt, 0, 0, height, width, 1, 1, 1, 1, len(metadata)) + metadata + pixels


def first_row(png):
    size = struct.unpack_from('>I', png, 33)[0]
    return zlib.decompress(png[41:41 + size])


class PvrTests(unittest.TestCase):
    def test_rgba_and_metadata(self):
        png = convert_pvr(pvr(metadata=b'hello'))
        self.assertTrue(png.startswith(b'\x89PNG\r\n\x1a\n'))
        self.assertEqual(first_row(png), b'\0\x01\x02\x03\x04')

    def test_luminance_alpha(self):
        self.assertEqual(first_row(convert_pvr(pvr(b'la', b'\x44\x80'))), b'\0\x44\x44\x44\x80')

    def test_reject_bad_or_truncated(self):
        with self.assertRaises(ValueError): convert_pvr(b'invalid')
        with self.assertRaises(ValueError): convert_pvr(pvr()[:-1])
        with self.assertRaises(ValueError): convert_pvr(pvr(b'xyz', b'abc'))
        with self.assertRaises(ValueError): convert_pvr(pvr(width=50000000))


if __name__ == '__main__':
    unittest.main()
