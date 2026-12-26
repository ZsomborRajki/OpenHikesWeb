"""Read the twice-filtered planet. Keep untagged ways and child boundaries."""

import json
import sys

import osmium


def bounds(boxes):
    first = next(boxes, None)
    if first is None:
        return None
    south, west, north, east, start, end = first
    for s, w, n, e, a, b in boxes:
        if s < south:
            south = s
        if w < west:
            west = w
        if n > north:
            north = n
        if e > east:
            east = e
        if a < start:
            start = a
        if b > end:
            end = b
    return south, west, north, east, start, end


def point(location):
    y, x = location.lat, location.lon
    shifted = x + 360 if x < 0 else x
    return y, x, y, x, shifted, shifted


def feature(key, tags, box):
    # Compare both longitude frames using all vertices, even when separate
    # children of a boundary fall on opposite sides of the date line.
    south, west, north, east, start, end = box
    longitude = (west + east) / 2
    if end - start < east - west:
        longitude = (start + end) / 2
        if longitude >= 180:
            longitude -= 360
    return dict(id=key, tags=tags, latitude=(south + north) / 2, longitude=longitude)


def descendants(root, relations):
    pending = [root]
    seen = set()
    while pending:
        key = pending.pop()
        if key in seen or key not in relations:
            continue
        seen.add(key)
        box, children = relations[key]
        if box:
            yield box
        pending.extend(children)


def places(path):
    objects = osmium.FileProcessor(path).with_locations("sparse_mem_array")
    objects.with_filter(osmium.filter.EmptyTagFilter().enable_for(osmium.osm.NODE))
    ways = {}
    relations = {}
    named = {}
    for obj in objects:
        if obj.is_node():
            box = point(obj.location)
        elif obj.is_way():
            box = bounds(point(n.location) for n in obj.nodes if n.location.valid())
            if box:
                ways[obj.id] = box
        elif obj.is_relation():
            direct = bounds(ways[m.ref] for m in obj.members
                            if m.type == 'w' and m.role != 'inner' and m.ref in ways)
            children = [m.ref for m in obj.members if m.type == 'r' and m.role != 'inner']
            relations[obj.id] = direct, children
            if obj.tags:
                named[obj.id] = dict(obj.tags)
            continue
        else:
            continue
        if box and obj.tags:
            yield feature(obj.type_str() + str(obj.id), dict(obj.tags), box)

    # A parent can precede its children in the planet.
    for key, tags in named.items():
        box = bounds(descendants(key, relations))
        if box:
            yield feature('r' + str(key), tags, box)


if __name__ == '__main__':
    for place in places(sys.argv[1]):
        print(json.dumps(place, ensure_ascii=False, separators=(',', ':')))
