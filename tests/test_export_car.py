import struct
import unittest
from tools.export_car import export_car
from test_pxc_mesh import pxc


def car_node(name, tx=0, matrix=None):
    name = name.encode('ascii') + b'\0'
    matrix = matrix or (1,0,0,0,1,0,0,0,1)
    body = struct.pack('<IH', 1, len(name)) + name
    body += struct.pack('<12f', *(tuple(matrix) + (tx, 0, 0))) + b'\0'
    body += b'#RES\x04\0\0\0\0\0\0\0' + pxc()[8:]
    return b'SGPS' + struct.pack('<I', len(body)) + body


def car_file(*nodes):
    return b'\x17\x39\x7e\xb1\0\0\x01\0M<+\x1aP\0\x01\0' + b''.join(nodes)


class CarTests(unittest.TestCase):
    def test_extract_body_and_wheel_translation(self):
        data, names, skipped = export_car(car_file(car_node('body'), car_node('Wheel_FL', tx=3)))
        self.assertEqual(names, {'body', 'Wheel_FL'})
        self.assertEqual(skipped, 0)
        self.assertEqual(struct.unpack_from('<II', data, 4), (6, 6))
        self.assertEqual(struct.unpack_from('<fff', data, 12 + 3*12), (2, 0, 0))
        self.assertEqual(data[:4], b'G2M2')
        self.assertEqual(struct.unpack_from('<6I', data, 12 + 6*20), (0,1,2,3,4,5))

    def test_reject_unknown_body_transform_and_version(self):
        with self.assertRaises(ValueError): export_car(car_file(car_node('body', matrix=(0,-1,0,1,0,0,0,0,1))))
        with self.assertRaises(ValueError): export_car(pxc())
        with self.assertRaises(ValueError): export_car(car_file(car_node('body'), car_node('body')))


if __name__ == '__main__': unittest.main()
