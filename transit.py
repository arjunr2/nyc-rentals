"""Summarize scheduled weekday morning subway trips into Manhattan."""
import csv
import io
import json
import math
import statistics
import zipfile
from collections import defaultdict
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
            trips[r["trip_id"]].append((int(r["stop_sequence"]), r["stop_id"][:-1],
                                        minutes(r["arrival_time"]), minutes(r["departure_time"])))
    rides = defaultdict(list)
    for trip, stops in trips.items():
        target = None
        for _, sid, arrival, departure in sorted(stops, reverse=True):
            borough = by_id.get(sid, {}).get("borough")
            if borough == "M":
                target = sid, arrival
            elif borough == "Bk" and target and 420 <= departure < 600:
                rides[sid, routes[trip], target[0]].append(target[1] - departure)

    result = []
    for sid, s in by_id.items():
        if s["borough"] not in ("Bk", "M"):
            continue
        options = []
        for (origin, route, dest), times in rides.items():
            if origin == sid and len(times) >= 3:
                options.append(dict(line=route, to=by_id[dest]["stop_name"],
                                    ride=math.ceil(statistics.median(times))))
        result.append(dict(name=s["stop_name"], bk=s["borough"] == "Bk",
                           lat=float(s["gtfs_latitude"]), lon=float(s["gtfs_longitude"]),
                           lines=s["daytime_routes"].split(), options=options))
    if sum(bool(s["options"]) for s in result) < 90:
        raise ValueError("Too few subway stations have direct service.")
    return result


if __name__ == "__main__":
    with urlopen(STATIONS, timeout=45) as response:
        stations = json.load(response)
    with urlopen(SCHEDULE, timeout=60) as response:
        archive = zipfile.ZipFile(io.BytesIO(response.read()))
    data = summarize(stations, archive)
    Path("site/stations.json").write_text(json.dumps(data, separators=(",", ":")) + "\n")
