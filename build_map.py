"""Build a simplified city map and store index from a local BBBike New York extract."""

import json
import sys
from pathlib import Path

import osmium
from shapely import LineString, MultiLineString, Point, Polygon, box
from shapely.geometry import shape
from shapely.geometry.polygon import orient
from shapely.ops import linemerge, polygonize, unary_union

bounds = box(-74.235, 40.49, -73.695, 40.935)
coast = []
roads = [[], []]
parks = []
lakes = []
stores = []


def store(tags, lon, lat):
    if -74.05 < lon < -73.82 and 40.55 < lat < 40.82 and tags.get("name"):
        stores.append([round(lat, 5), round(lon, 5), tags["name"]])


def collect(source):
    filters = osmium.filter.TagFilter(
        ("natural", "coastline"),
        ("natural", "water"),
        ("leisure", "park"),
        ("highway", "primary"),
        ("highway", "trunk"),
        ("highway", "motorway"),
        ("highway", "secondary"),
        ("highway", "tertiary"),
        ("shop", "supermarket"),
    )
    for obj in osmium.FileProcessor(source).with_locations().with_filter(filters):
        t = obj.tags
        if obj.is_node():
            if t.get("shop") == "supermarket":
                store(t, obj.location.lon, obj.location.lat)
            continue
        if not obj.is_way():
            continue
        coords = [(n.lon, n.lat) for n in obj.nodes if n.location.valid()]
        if len(coords) < 2:
            continue
        line = LineString(coords)
        if not line.intersects(bounds):
            continue
        if t.get("natural") == "coastline":
            coast.append(line.intersection(bounds))
        elif t.get("highway"):
            roads[int(t["highway"] not in ("tertiary", "secondary"))].append(line)
        elif len(coords) > 3 and obj.is_closed():
            poly = Polygon(coords)
            if t.get("shop") == "supermarket":
                store(t, poly.centroid.x, poly.centroid.y)
            if poly.area > 0.000004:
                if t.get("leisure") == "park":
                    parks.append(poly)
                if t.get("natural") == "water":
                    lakes.append(poly)


def pack(line, tolerance):
    simple = line.simplify(tolerance)
    return [[round(y, 5), round(x, 5)] for x, y in simple.coords]


def build():
    # The exterior ocean touches the south edge of the extract.
    regions = list(polygonize(unary_union([bounds.boundary, *coast])))
    sea = next(p for p in regions if p.contains(Point(-73.91, 40.504)))
    for f in json.loads(Path(sys.argv[2]).read_text())["features"]:
        if f["geometry"]:
            parks.extend(p for p in shape(f["geometry"]).geoms if p.area > 0.00002)
    land = [pack(p.exterior, 0.00013) for p in regions if p != sea and p.area > 0.000003]
    print("land", len(land), "sea", sea.area, "parks", len(parks), "stores", len(stores))

    def streets(lines):
        return [pack(l, 0.00012) for l in linemerge(MultiLineString(lines)).geoms if l.length > 0.00045]

    data = {
        "land": land,
        "parks": [pack(orient(p).exterior, 0.00009) for p in parks],
        "lakes": [pack(orient(p).exterior, 0.00009) for p in lakes],
        "major": streets(roads[1]),
        "minor": streets(roads[0]),
        "stores": sorted(stores),
    }
    Path("site/city.json").write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n")


if __name__ == "__main__":
    collect(sys.argv[1])
    build()
