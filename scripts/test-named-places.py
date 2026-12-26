"""Offline smoke test for the operator's osmium and pyosmium toolchain."""

import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPTS = Path(__file__).parent
PLANET = """<osm version="0.6">
<node id="1" lat="2" lon="5"><tag k="place" v="town"/><tag k="name:fr" v="Ville"/></node>
<node id="2" lat="1" lon="171"/>
<node id="3" lat="2" lon="179.9"/>
<node id="4" lat="3" lon="-179.9"/>
<node id="5" lat="5" lon="-176"/>
<node id="6" lat="7" lon="11"><tag k="natural" v="volcano"/><tag k="int_name" v="Etna"/></node>
<way id="1"><nd ref="2"/><nd ref="3"/></way>
<way id="2"><nd ref="4"/><nd ref="5"/></way>
<relation id="1">
 <member type="relation" ref="2" role="outer"/>
 <tag k="boundary" v="protected_area"/><tag k="name" v="Pacific"/>
</relation>
<relation id="2">
 <member type="way" ref="1" role="outer"/>
 <member type="way" ref="2" role="outer"/>
 <member type="relation" ref="1" role=""/>
</relation>
</osm>"""


class Extraction(unittest.TestCase):
    def test_translation_and_nested_boundary_across_date_line(self):
        with tempfile.TemporaryDirectory() as work:
            source = Path(work) / 'source.osm'
            source.write_text(PLANET)
            subprocess.run(['sh', SCRIPTS / 'filter-names.sh', source, work],
                           check=True, timeout=30)
            rows = subprocess.check_output(
                [sys.executable, SCRIPTS / 'named-places.py', Path(work) / 'named.osm.pbf'],
                timeout=30)
            node, volcano, park = map(json.loads, rows.splitlines())
            self.assertEqual(node['tags']['name:fr'], 'Ville')
            self.assertEqual(volcano['tags']['int_name'], 'Etna')
            self.assertEqual(park['id'], 'r1')
            self.assertEqual((park['latitude'], park['longitude']), (3, 177.5))


if __name__ == '__main__':
    unittest.main()
