"""Print the Swift reference hashes for trail-cell-file.test.ts on macOS."""

import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile


# Read the exact app sources used for these fixtures, even in a newer checkout.
REVISION = "eb7ce0971ea95c586d6cb8d7554ca4193eff1e29"
CURATED = "OpenHikes/Community/Curated/"
SHARED = "OpenHikesShared/Sources/OpenHikesShared/Trails/"


def source(path):
    return subprocess.check_output(
        ["git", "-C", sys.argv[1], "show", f"{REVISION}:{path}"], text=True
    )


def section(text, start, end):
    return text[text.index(start):text.index(end)]


# The app links Algorithms and DequeModule. For this small, offline check,
# zip and an array give the same adjacent pairs and prepend order. Supply
# only the fields of the Overpass response that routeWays actually reads.
support = """
import CoreLocation

extension Double {
    func clamped(to range: ClosedRange<Double>) -> Double {
        min(max(self, range.lowerBound), range.upperBound)
    }
}

typealias Deque<T> = Array<T>
extension Array {
    mutating func prepend<C: Collection>(contentsOf c: C) where C.Element == Element {
        insert(contentsOf: c, at: 0)
    }
    func adjacentPairs() -> Zip2Sequence<Array<Element>, ArraySlice<Element>> {
        zip(self, dropFirst())
    }
}
"""

members = """
extension CuratedTrailDecoding {
    struct Element { let members: [Member] }
    struct Member {
        let type = "way"
        let role: String
        let geometry: [GeometryPoint]
    }
    struct GeometryPoint { let lat: Double; let lon: Double }
"""

main = """
typealias D = CuratedTrailDecoding
for path in CommandLine.arguments.dropFirst() {
    let cell = try TrailCellFile(decoding: Data(contentsOf: URL(fileURLWithPath: path)))
    let scale = Double(cell.coordinateScale)
    var lines = [[[Int64]]]()
    for relation in cell.relations {
        let element = D.Element(members: relation.ways.map { way in
            D.Member(role: way.role, geometry: way.points.map {
                D.GeometryPoint(lat: Double($0.latitude) / scale, lon: Double($0.longitude) / scale)
            })
        })
        let route = D.assemble(D.routeWays(of: element))
        lines.append([[relation.id]] + route.map {
            [Int64(($0.latitude * scale).rounded()), Int64(($0.longitude * scale).rounded())]
        })
    }
    print(String(decoding: try JSONEncoder().encode(lines), as: UTF8.self))
}
"""

decoding = source(CURATED + "CuratedTrailDecoding.swift")
geometry = source("OpenHikesData/Sources/OpenHikesData/Hikes/HikeSupportingTypes.swift")
parts = [
    support,
    source("OpenHikes/General/PackedBytes.swift"),
    source(CURATED + "Cells/TrailCellFile.swift"),
    source(SHARED + "Geodesy.swift"),
    source(SHARED + "Mercator.swift"),
    section(geometry, "nonisolated public enum RouteGeometry", "    /// ``Geodesy/localOffset"),
    "}",
    section(decoding, "nonisolated enum CuratedTrailDecoding", "// MARK: - Area searches"),
    members,
    section(decoding, "    static func routeWays", "// MARK: - The wire format"),
    main,
]

cells = sorted(Path("src/lib/trails/fixtures").glob("*.bin"))
if not cells:
    sys.exit("Run from the web repository root after generating the fixtures.")
with tempfile.TemporaryDirectory() as folder:
    program = Path(folder) / "main.swift"
    program.write_text("\n".join(parts))
    result = subprocess.check_output(["swift", program, *cells]).splitlines()
    if len(result) != len(cells):
        sys.exit("Expected one answer per square.")
    for cell, encoded in zip(cells, result):
        print(cell.name, hashlib.sha256(encoded).hexdigest())
