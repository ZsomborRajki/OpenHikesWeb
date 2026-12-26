"""Read the twice-filtered planet. Keep even untagged ways for multipolygons."""

import json
import sys

import osmium


def bounds(boxes):
    first = next(boxes, None)
    if first is None:
        return None
    south, west, north, east = first
    for s, w, n, e in boxes:
        south = min(s, south)
        west = min(w, west)
        north = max(n, north)
        east = max(e, east)
    return south, west, north, east


def point(location):
    return location.lat, location.lon, location.lat, location.lon


def places(path):
    objects = osmium.FileProcessor(path).with_locations("sparse_mem_array")
    objects.with_filter(osmium.filter.EmptyTagFilter().enable_for(osmium.osm.NODE))
    ways = {}
    for obj in objects:
        if obj.is_node():
            box = point(obj.location)
        elif obj.is_way():
            box = bounds(point(n.location) for n in obj.nodes if n.location.valid())
            if box:
                ways[obj.id] = box
        elif obj.is_relation():
            box = bounds(ways[m.ref] for m in obj.members
                         if m.type == 'w' and m.role != 'inner' and m.ref in ways)
        else:
            continue
        if not box or not obj.tags:
            continue
        south, west, north, east = box
        # Follow the shorter arc for polygons split by the antimeridian.
        longitude = (west + east) / 2
        if east - west > 180:
            longitude += 180 if longitude < 0 else -180
        yield dict(id=obj.type_str() + str(obj.id), tags=dict(obj.tags),
                   latitude=(south + north) / 2, longitude=longitude)


for place in places(sys.argv[1]):
    print(json.dumps(place, ensure_ascii=False, separators=(',', ':')))
