"""Read public listing pages. Keep only fields used by the rental map."""

import json
import re
import time
from datetime import UTC, datetime
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup

HAB = "https://www.nyhabitat.com"
IGLOO = "https://www.openigloo.com"
OUTPUT = Path("site/rentals.json")
LIMIT = 5500
TODAY = datetime.now(ZoneInfo("America/New_York")).date().isoformat()


def fetch(url):
    req = Request(
        url, headers={"User-Agent": "NYCRentals/1.0 (+https://github.com/arjunr2/nyc-rentals)"}
    )
    for attempt in range(2):
        time.sleep(1 if not attempt else 5)
        try:
            with urlopen(req, timeout=20) as response:
                return response.read().decode(errors="replace")
        except OSError as error:
            if attempt or getattr(error, "code", 0) in (401, 403, 404, 429):
                raise


def dollars(text):
    return int(re.search(r"\$\s*([\d,]+)", text)[1].replace(",", ""))


def date(text):
    return TODAY if text.lower() == "now" else datetime.strptime(text, "%b %d %Y").date().isoformat()


def terms(note):
    text = re.sub(r"\b1[- ]year", "12 months", note.lower())
    span = re.search(r"(\d+)\s*(?:-|to)\s*(\d+)\s*month", text)
    if span:
        return [int(span[1]), int(span[2])]
    low = re.search(r"(\d+)[- ]*months?\s*(?:min|and (?:over|up)|or more|\+)", text)
    low = low or re.search(r"min(?:imum)?(?: of)?\s*(\d+)[- ]*month", text)
    high = re.search(r"(\d+)[- ]*months?\s*max", text)
    return [int(low[1]) if low else 1, int(high[1]) if high else None]


def habitat_detail(html, key, borough, area):
    doc = BeautifulSoup(html, "html.parser")
    coords = re.search(r"staticmap\?center=([\d.]+),(-[\d.]+)", html)
    title = doc.select_one(".ap-descr-subtitle").get_text(strip=True)
    beds = re.match(r"([12]) Bedroom", title)
    if not beds:
        return
    baths = re.search(r"(\d+) Bathroom", title)
    address = doc.select_one(".ap-info-address").get_text(strip=True).split(" - ")[-1]
    address = re.split(r" (?:New York|Brooklyn|Astoria|Queens),? NY", address)[0].removeprefix("At ")
    amenities = [
        li.get_text(strip=True).rstrip(",") for li in doc.select(".description .ap-info-row li")
    ]
    rates = []
    since = until = None
    for row in doc.select(".ap-avail-table tr"):
        cells = row.select("td")
        if not cells or not row.select_one(".price-cur-1"):
            continue
        start, end = [c.get_text(strip=True) for c in cells[:2]]
        if start:
            since = date(start)
            until = None if end.lower() == "open" else date(end)
        if not since:
            continue
        guests = cells[2].get_text(strip=True)
        price = dollars(row.select_one(".price-cur-1").get_text(" ", strip=True))
        note = cells[-1].get_text(" ", strip=True)
        low, high = terms(note)
        if price <= LIMIT and (not until or until > TODAY):
            rates.append(
                {
                    "start": since,
                    "end": until,
                    "price": price,
                    "min": low,
                    "max": high,
                    "sleeps": int(guests) if guests.isdigit() else None,
                    "furnished": "unfurnished" not in note.lower(),
                    "extension": "may extend" in note.lower(),
                }
            )
    if rates:
        return {
            "id": "h" + key,
            "borough": borough,
            "area": area,
            "name": address,
            "lat": float(coords[1]),
            "lon": float(coords[2]),
            "beds": int(beds[1]),
            "baths": (int(baths[1]) if baths else 0) + (0.5 if "Half Bathroom" in title else 0),
            "amenities": amenities,
            "url": HAB + "/new-york-apartment/furnished/" + key,
            "photo": HAB + doc.select_one(".apt-photo")["src"],
            "rates": rates,
        }


def habitat(read):
    candidates = {}
    for borough, path in [
        ("Brooklyn", "brooklyn"),
        ("Manhattan", "manhattan/upper-west-side"),
        ("Queens", "queens"),
    ]:
        url = HAB + "/new-york-apartment/furnished/" + path
        page, last = 1, 1
        while page <= last:
            doc = BeautifulSoup(read(url + (f"-{page}" if page > 1 else "")), "html.parser")
            if page == 1:
                last = min(40, max([int(t["data-page"]) for t in doc.select("a[data-page]")] or [1]))
            for a in doc.select('a[id^="apt_"]'):
                if not re.match(
                    "[12] Bedroom", a.select_one(".slider-descr-line2").get_text(strip=True)
                ):
                    continue
                if dollars(a.select_one(".apt-price").text) > LIMIT:
                    continue
                area = a.select_one(".slider-descr-2-row").get_text(strip=True).split(", ")
                neighborhood = (
                    area[-2]
                    if len(area) > 1 and area[-1] in ("Brooklyn", "Manhattan", "Queens")
                    else area[-1]
                )
                if borough == "Queens" and neighborhood != "Astoria":
                    continue
                candidates[a["id"][4:]] = borough, neighborhood
            page += 1
    for key, (borough, area) in candidates.items():
        html = read(HAB + "/new-york-apartment/furnished/" + key)
        if html:
            try:
                item = habitat_detail(html, key, borough, area)
                if item:
                    yield item
            except (ValueError, TypeError, IndexError, AttributeError, KeyError) as error:
                print("Skipped NY Habitat", key, error, flush=True)


def igloo_page(html):
    chunks = re.findall(r"self\.__next_f\.push\((.*?)\)</script>", html, re.DOTALL)
    content = "".join(str(json.loads(s)[1]) for s in chunks if s.startswith("[1,"))
    for segment in content.split('"listings":[')[1:]:
        items, _ = json.JSONDecoder().raw_decode("[" + segment)
        for item in items:
            listing = item.get("activeListing")
            if not listing or item["hideAddress"] or item["numBedrooms"] not in (1, 2):
                continue
            price = listing["grossRent"] or listing["rent"]
            months = listing["leaseTermMonths"]
            if not (listing["availableDate"] and months and price and 0 < price <= LIMIT):
                continue
            neighborhood = item["neighborhood"]
            if neighborhood["borough"] == "Queens" and neighborhood["name"] != "Astoria":
                continue
            yield {
                "id": "o" + item["id"],
                "borough": neighborhood["borough"],
                "area": neighborhood["name"],
                "name": item["fullAddress"].split(",")[0],
                "lat": item["buildingLat"],
                "lon": item["buildingLon"],
                "beds": item["numBedrooms"],
                "baths": (item["numBathrooms"] or 0) + 0.5 * (item["numHalfBathrooms"] or 0),
                "url": IGLOO + "/unit/nyc/" + item["slug"] + "/" + item["addressSlug"],
                "photo": next((i["imageM"] for i in item["images"] if i.get("imageM")), ""),
                "rates": [
                    {"start": listing["availableDate"], "price": price, "min": months, "max": months}
                ],
            }


def igloo(read):
    areas = ["manhattan|nbr:upper-west-side", "brooklyn", "queens|nbr:astoria"]
    areas += [
        "brooklyn|nbr:" + n
        for n in [
            "bedford-stuyvesant",
            "bushwick",
            "williamsburg",
            "crown-heights",
            "park-slope",
            "downtown-brooklyn",
            "prospect-heights",
            "clinton-hill",
            "flatbush",
            "fort-greene",
            "brooklyn-heights",
            "sunset-park",
            "boerum-hill",
            "prospect-lefferts-gardens",
            "kensington",
            "bay-ridge",
            "ditmas-park",
        ]
    ]
    for area in areas:
        for beds in (1, 2):
            url = f"{IGLOO}/listings/borough:{area}|bedrooms:{beds}"
            yield from igloo_page(read(url))


def refresh(name, scanner, previous):
    errors = []

    def read(url):
        try:
            return fetch(url)
        except OSError as error:
            print(url, error, flush=True)
            errors.append(url)
            if getattr(error, "code", None) in (401, 403, 429) or len(errors) >= 10:
                raise
            return ""

    try:
        found = {
            r["id"]: r
            for r in scanner(read)
            if r["lat"] and r["lon"] and 40.5 < r["lat"] < 40.91 and -74.1 < r["lon"] < -73.8
        }
        if not found or len(found) < len(previous.get("items", [])) * 0.45:
            raise ValueError("Unexpectedly few listings")
        print(name, len(found), "listings", len(errors), "page errors", flush=True)
        return {
            "time": datetime.now(UTC).isoformat(),
            "errors": len(errors),
            "items": list(found.values()),
        }
    except (OSError, ValueError, KeyError, TypeError, AttributeError, IndexError) as error:
        print(name, error, flush=True)
        return {**previous, "failed": True}


if __name__ == "__main__":
    old = json.loads(OUTPUT.read_text()) if OUTPUT.exists() else {}
    result = {
        name: refresh(name, scanner, old.get(name, {"items": []}))
        for name, scanner in [("openigloo", igloo), ("New York Habitat", habitat)]
    }
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n")
    if any(s.get("failed") for s in result.values()):
        raise SystemExit(1)
