# Rentmap

[Open the rental map](https://arjunr2.github.io/nyc-rentals/) · [Check the daily scan](https://github.com/arjunr2/nyc-rentals/actions/workflows/rentals.yml) · [March 2027 checklist](TODO.md)

Rentmap shows apartments on the Upper West Side, in Brooklyn and in Astoria. Select a price pin or a rental card for details. Select the source link to check the original posting.

## Search settings

| Filter | Initial setting |
| --- | --- |
| Upper West Side | West 58th through West 110th Street |
| Brooklyn (including Williamsburg) and Astoria, Queens | Up to a 12-minute walk and a 25-minute direct ride to the first Manhattan stop |
| Monthly rent | Up to $3,500 for one bedroom or $4,200 for two bedrooms |
| Move-in | June 1 through August 1, 2027, inclusive |
| Stay | At least one month, with a preference for 12 to 14 months |

Use the filters above the map to change the search. On a phone, scroll the filters horizontally. Each browser saves its own filters and favorites. **Reset** restores the initial search and keeps favorites.

The daily scan collects a broader set of listings. Your browser applies your filters when you open the site and checks for new data every 30 minutes. No account or API key is necessary.

## Reading the map

- Select **Subway** and **Groceries** to show or hide each layer. The site remembers these choices in this browser.
- Select a subway badge to start a trip. Colored paths show typical weekday routes. They omit some branches, express variants and service changes.
- Select a basket for the store name. The map shows a sample near rentals at city scale. Zoom in for more stores.
- Select the source counts under the results heading to see how many rentals each source returned and how many start earlier.

## Measure a subway ride

1. Select **Ride time** on the map. Select a day and departure period. The default is 7–10 a.m. on weekdays.
2. Select two stations on the map or use the **From** and **To** lists. The calculator checks direct trains and routes with up to two transfers.
3. Compare **Weekday**, **Saturday** and **Sunday**. Each direct line has its own row. The calculator shows the fastest one-transfer route if it saves time or there is no direct train. It shows the fastest two-transfer route if it beats the simpler options or is the only route. A dash means there is no qualifying route for that day.
4. Select a time to highlight the route. The numbered pins match the transfer stops below the table. A dashed line connects platforms when you change trains.
5. Use the arrows to reverse the trip. Select **Clear** to choose a new pair. Close the panel to restore the rental map.

For **Nostrand Av**, select **Fulton St** (A/C) or **Eastern Pkwy** (3). Select **Penn Station** for either side of 34 St. The calculator shows the avenue for your train and places the pin at that subway stop.

The calculator uses the regular [MTA schedule](https://www.mta.info/developers) for Wednesday (weekday), Saturday and Sunday. It does not account for holidays, delays or temporary service changes.

Times are median minutes from the first departure to the last arrival, rounded up. Only the first train must depart in the selected period. The planner uses the MTA transfer links and allows at least the published minimum time to change trains, with a one-minute minimum. It includes the time to change platforms and wait for connecting trains. It excludes your walk to and from the subway and your wait for the first train. The highlighted route and stop count represent one trip near the median.

## Coverage and limits

- [New York Habitat](https://www.nyhabitat.com/new-york-apartment/furnished) provides monthly rentals. The scanner reads each qualifying unit's availability table, including date ranges and common minimum stays.
- [openigloo](https://www.openigloo.com/listings/borough:brooklyn) provides the first page of public results for each selected area and bedroom count. The scanner uses gross rent when available.
- The scan covers a selection of one- and two-bedroom apartments up to $5,500. Listings can expire between scans. Check fees, occupancy, lease terms and availability at the source.
- By default, the advertised start date must fall inside the selected window. The site treats past start dates as available today. Select **Include earlier availability** to consider a later start. Confirm the date with the owner.
- **Best match** favors a stated 12–14 month option, then open terms that could fit, then other leases. Lower rents come first within each group. An open end date does not guarantee a specific lease length.
- Pins mark buildings or approximate intersections. The map groups nearby pins. Zoom in to separate them.
- Walk estimates use straight-line distance times 1.25 at 80 meters per minute. The ride estimate uses the median scheduled trip to the first Manhattan stop for direct trains that depart between 7 and 10 a.m. on a typical Wednesday. Allow extra time for waits, service changes and travel to your destination.

## Daily updates

[GitHub Actions](.github/workflows/rentals.yml) runs at 11:23 UTC each day. Select **Run workflow** to start an extra scan. A push to main publishes the stored data. A scheduled or manual run also refreshes the data.

The scanner keeps the previous results if a source fails or returns unusually few listings. Select the update time to check each source. A failure can leave the last successful snapshot online. Check the workflow log if the warning persists.

## Local development

Use Python 3.12 and Node.js 22 or later. Preview the stored data without a scan.

```sh
python3 -m http.server 8000 --directory site
```

Open [the local map](http://localhost:8000/). To test the code and refresh both data files, run these commands from the repository root.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python -m unittest
node --test
python transit.py
python scan.py
```

## Credits

The map uses [OpenStreetMap](https://www.openstreetmap.org/copyright) and [Leaflet](https://leafletjs.com/). Travel estimates use [MTA subway schedules](https://www.mta.info/developers) and [station data](https://data.ny.gov/Transportation/MTA-Subway-Stations/39hk-dx4f). The listing sites host the photos. The vendor directory includes licenses for Leaflet, DM Sans and Lucide.


## Rebuild the background map

The daily scan updates the rentals, subway stations, routes and schedules. The background map and grocery locations use a separate December 2026 snapshot. Grocery locations include named supermarkets in OpenStreetMap. Some locations may be missing or out of date.

The [city dataset](site/city.json) contains data from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) via [BBBike](https://download.bbbike.org/osm/bbbike/NewYork/) and [NYC Parks](https://data.cityofnewyork.us/d/enfh-gkve). The derived database uses the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).

To rebuild the optional map data in the virtual environment, run these commands.

```sh
python -m pip install osmium shapely
curl -fsSL https://download.bbbike.org/osm/bbbike/NewYork/NewYork.osm.pbf -o /tmp/nyc.osm.pbf
curl -fsSG https://data.cityofnewyork.us/resource/enfh-gkve.geojson --data-urlencode '$where=acres>20' -o /tmp/parks.geojson
python build_map.py /tmp/nyc.osm.pbf /tmp/parks.geojson
```
