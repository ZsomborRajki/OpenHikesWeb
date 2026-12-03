# Golden squares of heights

Squares of the tile server’s elevation archive `elevation-20261126-20`, read on 2026-12-03
from https://tiles.openhikes.app, written back as the app writes a square by `scripts/square-fixtures.ts`:
those under the two golden hikes in `src/lib/hikes/fixtures/`, keeping the heights of the posts within 400 m
of either, and the one of the points the app’s reading was checked at, keeping those within 100 m of them.
Every other post is one with no height, as the archive writes ground Copernicus does not give away.

- 12/1542/338: 8170 of 202500 posts, 6366 bytes
- 12/1543/339: 6729 of 202500 posts, 5809 bytes
- 12/1543/338: 264 of 202500 posts, 770 bytes

The heights are the Copernicus DEM’s (GLO-30), in whole meters:
produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.
