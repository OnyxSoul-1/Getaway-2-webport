import struct
import unittest
from tools.export_map import export_scene, tile_translation
from test_pxc_mesh import pxc


def scene(rotation=None):
    mesh = pxc()[8:]
    sgps = b'SGPS' + struct.pack('<II', len(mesh) + 4, 1) + mesh
    matrix = rotation or (1, 0, 0, 0, 1, 0, 0, 0, 1)
    footer = struct.pack('<19f', *([0] * 7 + list(matrix) + [10, 2, -5])) + b'\0#RES' + bytes(7)
    return b'M<+\x1a\x50\0\x01\0' + sgps + footer


class MapTests(unittest.TestCase):
    def test_export_translation(self):
        raw, used, skipped = export_scene(scene())
        self.assertEqual((used, skipped), (1, 0))
        self.assertEqual(struct.unpack_from('<II', raw, 4), (3, 3))
        self.assertEqual(struct.unpack_from('<fff', raw, 12), (9, 2, -5))
        self.assertEqual(raw[:4], b'G2M2')
        self.assertEqual(struct.unpack_from('<2f', raw, 48), (0, 0))
        self.assertEqual(struct.unpack_from('<III', raw, 72), (0, 1, 2))

    def test_unknown_transform_and_footer_rejected(self):
        raw = scene((0, -1, 0, 1, 0, 0, 0, 0, 1))
        self.assertIsNone(tile_translation(raw, raw.index(b'MESH')))
        with self.assertRaises(ValueError): export_scene(raw)
        raw = scene()[:-1]
        with self.assertRaises(ValueError): export_scene(raw)


if __name__ == '__main__': unittest.main()
