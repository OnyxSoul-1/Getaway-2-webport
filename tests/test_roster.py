import json
import struct
import unittest
from pathlib import Path

class RosterTests(unittest.TestCase):
    def test_exported_roster_parts_cover_matching_geometry(self):
        directory = Path('game/assets/cars')
        roster = json.loads((directory / 'roster.json').read_text())
        self.assertGreaterEqual(len(roster), 6)
        self.assertEqual(len({item['id'] for item in roster}), len(roster))
        for item in roster:
            self.assertIn(item['tier'], ('slow', 'medium', 'fast'))
            data = (directory / item['file']).read_bytes()
            self.assertEqual(data[:4], b'G2M2')
            vertex_count, indices = struct.unpack_from('<II', data, 4)
            self.assertEqual(len(data), 12 + vertex_count * 20 + indices * 4)
            self.assertEqual([p['name'] for p in item['parts']],
                             ['body', 'Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'])
            offset = 0
            for part in item['parts']:
                self.assertEqual(part['start'], offset)
                self.assertEqual(len(part['pivot']), 3)
                self.assertGreater(part['count'], 0)
                offset += part['count']
            self.assertEqual(offset, vertex_count)

if __name__ == '__main__': unittest.main()
