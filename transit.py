"""Summarize scheduled weekday morning subway trips into Manhattan."""

import csv
import io
import json
import math
import statistics
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from urllib.request import urlopen

STATIONS = "https://data.ny.gov/resource/39hk-dx4f.json"
SCHEDULE = "https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip"


def minutes(clock):
    h, m, s = map(int, clock.split(":"))
    return h * 60 + m + s / 60


def summarize(stations, archive):
    def rows(table):
        with archive.open(table + ".txt") as data:
            yield from csv.DictReader(io.TextIOWrapper(data, encoding="utf-8-sig"))

    by_id = {s["gtfs_stop_id"]: s for s in stations}
    weekdays = {r["service_id"] for r in rows("calendar") if r["wednesday"] == "1"}
    routes = {r["trip_id"]: r["route_id"] for r in rows("trips") if r["service_id"] in weekdays}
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
    for trip, stops in trips.items():
        target = None
        for _, sid, arrival, departure in sorted(stops, reverse=True):
            borough = by_id.get(sid, {}).get("borough")
            if borough == "M":
                target = sid, arrival
            elif borough in ("Bk", "Q") and target and 420 <= departure < 600:
                rides[sid, routes[trip], target[0]].append(target[1] - departure)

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
    for trip in rows("trips"):
        if trip["service_id"] in weekdays and trip["direction_id"] == "0":
            counts[trip["route_id"]][trip["shape_id"]] += 1
    selected = {}
    for line, counter in counts.items():
        if line.endswith("X") or line == "SI":
            continue
        for shape, _ in counter.most_common(2 if line == "A" else 1):
            selected[shape] = "S" if line in ("H", "FS", "GS") else line
    shapes = defaultdict(list)
    for pt in rows("shapes"):
        sid = pt["shape_id"]
        if sid in selected:
            shapes[sid].append(
                (
                    int(pt["shape_pt_sequence"]),
                    round(float(pt["shape_pt_lat"]), 5),
                    round(float(pt["shape_pt_lon"]), 5),
                )
            )
    return {
        "stations": result,
        "lines": [[line, [[y, x] for _, y, x in sorted(shapes[sid])]] for sid, line in selected.items()],
    }


if __name__ == "__main__":
    with urlopen(STATIONS, timeout=45) as response:
        stations = json.load(response)
    with urlopen(SCHEDULE, timeout=60) as response:
        archive = zipfile.ZipFile(io.BytesIO(response.read()))
    data = summarize(stations, archive)
    Path("site/stations.json").write_text(json.dumps(data, separators=(",", ":")) + "\n")
