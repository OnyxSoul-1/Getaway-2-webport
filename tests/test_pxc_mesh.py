import struct
import unittest

from tools.pxc_mesh import meshes_from_pxc, to_obj


def pxc(fmt=0x2141, stride=28):
    vertices = [(-1.0, 0.0, 0.0), (1.0, 0.0, 0.0), (0.0, 1.0, 0.0)]
    header = bytearray(52)
    struct.pack_into('<IIII', header, 32, 1, 1, fmt, len(vertices))
    body = bytearray(header)
    for v in vertices:
        body += struct.pack('<fff', *v) + bytes(stride - 12)
    body += struct.pack('<III3H', 4, 3, 0x10000, 0, 1, 2) + b'GaRM'
    return b'M<+\x1a\x45\0\x01\0' + b'MESH' + struct.pack('<I', len(body)) + body


class MeshTests(unittest.TestCase):
    def test_obj_geometry(self):
        meshes, skipped = meshes_from_pxc(pxc())
        self.assertEqual(skipped, 0)
        self.assertEqual(len(meshes), 1)
        self.assertEqual(meshes[0][0][0], (-1, 0, 0))
        self.assertIn('f 1 2 3\n', to_obj(meshes))

    def test_uvs_are_exported_only_for_known_layout(self):
        raw = bytearray(pxc())
        struct.pack_into('<ff', raw, 16 + 52 + 20, 0.25, 0.75)
        meshes, skipped = meshes_from_pxc(bytes(raw), with_offsets=True, with_uv=True)
        self.assertEqual(skipped, 0)
        self.assertEqual(meshes[0][3][0], (0.25, 0.75))
        struct.pack_into('<ff', raw, 16 + 52 + 20, float('nan'), 0.75)
        self.assertEqual(meshes_from_pxc(bytes(raw), with_uv=True)[0], [])
        self.assertEqual(meshes_from_pxc(pxc(fmt=0x2101, stride=24), with_uv=True)[0], [])

    def test_multiple_mesh_offsets(self):
        a = pxc()
        meshes, _ = meshes_from_pxc(a + a[8:])
        obj = to_obj(meshes)
        self.assertIn('f 4 5 6\n', obj)

    def test_prefixed_format_and_original_offset(self):
        raw = b'\x17\x39\x7e\xb1\x00\x00\x01\x00' + pxc()
        meshes, skipped = meshes_from_pxc(raw, with_offsets=True)
        self.assertEqual(skipped, 0)
        self.assertEqual(meshes[0][2], 16)
        self.assertEqual(meshes[0][1], (0, 1, 2))

    def test_observed_two_stream_layout(self):
        original = bytearray(pxc())
        struct.pack_into('<I', original, 16 + 32, 2)
        index = original.find(struct.pack('<III3H', 4, 3, 0x10000, 0, 1, 2))
        extra = struct.pack('<III', 0xa141, 4, 0x10005) + bytes(4 * 36)
        original[index:index] = extra
        struct.pack_into('<I', original, 12, len(original) - 16)
        meshes, skipped = meshes_from_pxc(bytes(original))
        self.assertEqual(skipped, 0)
        self.assertEqual(meshes[0][1], (0, 1, 2))
        # Indexing the unexplained stream is not supported.
        struct.pack_into('<H', original, index + len(extra) + 12, 3)
        self.assertEqual(meshes_from_pxc(bytes(original))[0], [])
        original[index:index + 4] = struct.pack('<I', 0xdeadbeef)
        self.assertEqual(meshes_from_pxc(bytes(original))[0], [])

    def test_draw_groups_select_vertex_streams_and_32bit_indices(self):
        header = bytearray(52)
        struct.pack_into('<IIII', header, 32, 2, 1, 0x2141, 3)
        first = b''.join(struct.pack('<fff', x, 0, 0) + bytes(16) for x in (0, 1, 2))
        second = b''.join(struct.pack('<fff', x, 1, 0) + bytes(8) + struct.pack('<ff', .25, .75) + bytes(8) for x in (10, 11, 12))
        indices = struct.pack('<III6I', 6, 6, 0x10000, 0, 1, 2, 0, 1, 2)
        groups = struct.pack('<I', 2) + struct.pack('<8I', 5, 0, 3, 0, 0, 0, 0, 2) + struct.pack('<8I', 5, 1, 3, 3, 1, 0, 0, 2) + bytes(4)
        body = bytes(header) + first + struct.pack('<III', 0xa141, 3, 0x10005) + second + indices + b'GaRM' + bytes(4) + groups
        data = b'M<+\x1a\x45\0\x01\0MESH' + struct.pack('<I', len(body)) + body
        meshes, skipped = meshes_from_pxc(data, with_uv=True)
        self.assertEqual(skipped, 0)
        self.assertEqual(meshes[0][1], (0, 1, 2, 3, 4, 5))
        self.assertEqual(meshes[0][0][3], (10, 1, 0))
        self.assertEqual(meshes[0][2][3], (.25, .75))
        malformed = bytearray(data)
        # Second draw range has an invalid stream index.
        struct.pack_into('<I', malformed, len(data) - 4 - 32 + 16, 2)
        self.assertEqual(meshes_from_pxc(bytes(malformed), with_uv=True)[0], [])

    def test_invalid_or_unsupported(self):
        with self.assertRaises(ValueError): meshes_from_pxc(b'bad')
        self.assertEqual(meshes_from_pxc(pxc(fmt=0xffffffff))[0], [])
        self.assertEqual(meshes_from_pxc(pxc()[:-1])[0], [])
        bad = bytearray(pxc())
        at = bad.find(b'GaRM') - 2
        struct.pack_into('<H', bad, at, 99)
        self.assertEqual(meshes_from_pxc(bad)[0], [])


if __name__ == '__main__': unittest.main()
