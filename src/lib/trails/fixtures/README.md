# Golden squares of waymarked day hikes

Two squares west of Stuttgart from `trails-20261225-20`, read on 2026-12-26
from https://tiles.openhikes.app by `scripts/square-fixtures.ts`, kept whole.

- 11/753/556: 34 relations, 21136 bytes
- 11/753/557: 17 relations, 10814 bytes

To refresh these squares and the Swift checks on macOS, run from the web repository root:

```sh
node scripts/square-fixtures.ts --trails-only
python3 scripts/trail-cell-lines.py ../OpenHikes
```

The iOS checkout must contain the revision named in the script. It reads that revision
with `git show` and runs the app’s decoder and line assembly. Compare the output per file
and update `SWIFT_LINES` in `src/lib/trails/trail-cell-file.test.ts` in `CELLS` order.
Check the named routes in `trail-cell-library.test.ts` against any changed OSM data.

The data is © OpenStreetMap contributors, available under the Open Database License (ODbL):
https://www.openstreetmap.org/copyright.
