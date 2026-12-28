"""Build subway timetables and weekday morning travel estimates into Manhattan."""

import csv
import io
import itertools
import json
import math
import statistics
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from urllib.request import urlopen

STATIONS = "https://data.ny.gov/resource/39hk-dx4f.json"
SCHEDULE = "https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip"
DAYS = {"weekday": "wednesday", "saturday": "saturday", "sunday": "sunday"}


def minutes(clock):
    h, m, s = map(int, clock.split(":"))
    return h * 60 + m + s / 60


def station_paths(stops, points, stations):
    """Split an ordered MTA shape at the closest vertex to each platform."""
    cuts = []
    for stop in stops:
        lat = float(stations[stop]["gtfs_latitude"])
        lon = float(stations[stop]["gtfs_longitude"])
        cuts.append(
            min(
                range(len(points)),
                key=lambda i: (points[i][0] - lat) ** 2 + ((points[i][1] - lon) * 0.76) ** 2,
            )
        )
    for a, b in itertools.pairwise(cuts):
        yield tuple(points[a : b + 1])


def timetable(patterns, shapes, stations):
    # Many trains share the same track between stops. Store each segment once.
    tracks = {}
    services = []
    for (line, shape, stops), trains in patterns.items():
        segments = [
            tracks.setdefault(path, len(tracks))
            for path in station_paths(stops, shapes[shape], stations)
        ]
        services.append({"line": line, "stops": stops, "segments": segments, "trains": trains})
    return {"tracks": list(tracks), "services": services}


def summarize(stations, archive):
    def rows(table):
        with archive.open(table + ".txt") as data:
            yield from csv.DictReader(io.TextIOWrapper(data, encoding="utf-8-sig"))

    by_id = {s["gtfs_stop_id"]: s for s in stations}
    calendar = {
        r["service_id"]: [day for day, column in DAYS.items() if r[column] == "1"]
        for r in rows("calendar")
    }
    scheduled = [r for r in rows("trips") if calendar.get(r["service_id"]) and r["route_id"] != "SI"]
    routes = {r["trip_id"]: r for r in scheduled}
    trips = defaultdict(list)
    for r in rows("stop_times"):
        if r["trip_id"] in routes:
            trips[r["trip_id"]].append(
                (
                    int(r["stop_sequence"]),
                    r["stop_id"][:-1],
                    minutes(r["arrival_time"]),
                    minutes(r["departure_time"]),
                )
            )
    rides = defaultdict(list)
    patterns = defaultdict(lambda: defaultdict(list))
    for trip, stops in trips.items():
        route = routes[trip]
        days = calendar[route["service_id"]]
        stops.sort()
        ids = tuple(row[1] for row in stops)
        if all(s in by_id for s in ids):
            # Keep arrivals and departures separate to exclude dwell at both endpoints.
            times = [int(t) if t.is_integer() else t for _, _, arr, dep in stops for t in (arr, dep)]
            trains = patterns[route["route_id"], route["shape_id"], ids]
            for day in days:
                trains[day].append(times)
        if "weekday" not in days:
            continue
        target = None
        for _, sid, arrival, departure in reversed(stops):
            borough = by_id.get(sid, {}).get("borough")
            if borough == "M":
                target = sid, arrival
            elif borough in ("Bk", "Q") and target and 420 <= departure < 600:
                rides[sid, route["route_id"], target[0]].append(target[1] - departure)

    for day in DAYS:
        if not any(trains.get(day) for trains in patterns.values()):
            raise ValueError(f"Missing {day} subway service.")
    result = []
    for sid, s in by_id.items():
        if s["borough"] not in ("Bk", "M", "Q", "Bx"):
            continue
        options = []
        for (origin, route, dest), times in rides.items():
            if origin == sid and len(times) >= 3:
                options.append(
                    {
                        "line": route,
                        "to": by_id[dest]["stop_name"],
                        "ride": math.ceil(statistics.median(times)),
                    }
                )
        result.append(
            {
                "id": sid,
                "complex": s["complex_id"],
                "name": s["stop_name"],
                "borough": {"Bk": "Brooklyn", "M": "Manhattan", "Q": "Queens", "Bx": "Bronx"}[
                    s["borough"]
                ],
                "lat": float(s["gtfs_latitude"]),
                "lon": float(s["gtfs_longitude"]),
                "lines": s["daytime_routes"].split(),
                "options": options,
            }
        )
    if sum(bool(s["options"]) for s in result) < 90:
        raise ValueError("Too few subway stations have direct service.")
    # Use a representative weekday shape for each line plus both common A branches.
    counts = defaultdict(Counter)
    for trip in scheduled:
        if trip["direction_id"] == "0" and "weekday" in calendar[trip["service_id"]]:
            counts[trip["route_id"]][trip["shape_id"]] += 1
    selected = {}
    for line, counter in counts.items():
        if line.endswith("X") or line == "SI":
            continue
        for shape, _ in counter.most_common(2 if line == "A" else 1):
            selected[shape] = "S" if line in ("H", "FS", "GS") else line
    shapes = defaultdict(list)
    needed = {shape for _, shape, _ in patterns} | selected.keys()
    for pt in rows("shapes"):
        sid = pt["shape_id"]
        if sid in needed:
            shapes[sid].append(
                (
                    int(pt["shape_pt_sequence"]),
                    round(float(pt["shape_pt_lat"]), 5),
                    round(float(pt["shape_pt_lon"]), 5),
                )
            )
    points = {sid: [(y, x) for _, y, x in sorted(path)] for sid, path in shapes.items()}
    schedule = timetable(patterns, points, by_id)
    # Keep the directed platform links separate from station complexes.
    schedule["transfers"] = [
        (r["from_stop_id"], r["to_stop_id"], int(r["min_transfer_time"]))
        for r in rows("transfers")
        if r["transfer_type"] == "2" and r["from_stop_id"] in by_id and r["to_stop_id"] in by_id
    ]
    if not schedule["transfers"]:
        raise ValueError("Missing subway transfers.")
    return {
        "stations": result,
        "lines": [[line, points[sid]] for sid, line in selected.items()],
    }, schedule


if __name__ == "__main__":
    with urlopen(STATIONS, timeout=45) as response:
        stations = json.load(response)
    with urlopen(SCHEDULE, timeout=60) as response:
        archive = zipfile.ZipFile(io.BytesIO(response.read()))
    data, rides = summarize(stations, archive)
    Path("site/rides.json").write_text(json.dumps(rides, separators=(",", ":")) + "\n")
    Path("site/stations.json").write_text(json.dumps(data, separators=(",", ":")) + "\n")
