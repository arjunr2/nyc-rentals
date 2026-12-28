import { ridePlanner } from './rides.mjs'
// Label only a few neighborhoods at city scale. Add more as the map expands.
const areas = [
  [40.753, -73.991, 'Manhattan'],
  [40.658, -73.952, 'Brooklyn'],
  [40.733, -73.86, 'Queens'],
  [40.785, -73.982, 'Upper West Side'],
  [40.763, -73.921, 'Astoria'],
  [40.715, -73.956, 'Williamsburg'],
  [40.696, -73.918, 'Bushwick'],
  [40.688, -73.944, 'Bed-Stuy'],
  [40.686, -73.989, 'Downtown Brooklyn'],
  [40.673, -73.984, 'Park Slope'],
  [40.67, -73.933, 'Crown Heights'],
  [40.641, -73.96, 'Flatbush'],
  [40.777, -73.956, 'Upper East Side'],
  [40.724, -74.001, 'SoHo'],
  [40.805, -73.947, 'Harlem'],
  [40.741, -73.999, 'Chelsea'],
  [40.732, -73.955, 'Greenpoint'],
  [40.745, -73.941, 'Long Island City'],
  [40.719, -73.987, 'Lower East Side'],
  [40.704, -74.011, 'Financial District'],
  [40.645, -74.013, 'Sunset Park'],
  [40.625, -74.029, 'Bay Ridge'],
  [40.68, -73.878, 'East New York'],
  [40.751, -73.887, 'Jackson Heights'],
  [40.742, -73.915, 'Sunnyside'],
  [40.727, -73.861, 'Forest Hills'],
  [40.745, -74.03, 'Hoboken'],
  [40.717, -74.05, 'Jersey City'],
  [40.849, -73.91, 'Bronx'],
  [40.706, -73.902, 'Ridgewood'],
  [40.696, -73.994, 'Brooklyn Heights'],
  [40.691, -73.976, 'Fort Greene'],
  [40.689, -73.966, 'Clinton Hill'],
  [40.725, -73.982, 'East Village'],
  [40.737, -74.004, 'West Village'],
  [40.764, -73.992, 'Hell’s Kitchen'],
  [40.758, -73.978, 'Midtown'],
  [40.795, -73.942, 'East Harlem'],
  [40.68, -73.967, 'Prospect Heights'],
  [40.653, -73.976, 'Windsor Terrace'],
  [40.648, -73.907, 'East Flatbush'],
  [40.617, -73.96, 'Midwood'],
]
export function layers(map, { icon, esc, color, bullet, load, save, get }) {
  const $ = (id) => document.getElementById(id)
  const base = L.layerGroup(),
    rail = L.layerGroup(),
    labels = L.layerGroup().addTo(map)
  const detail = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png')
  const on = (k) => $(k).getAttribute('aria-pressed') === 'true'
  let stations = [],
    stores = [],
    rentals = [],
    city
  const planner = ridePlanner(map, { get, color, bullet, refresh })
  const water = '#cbe4f5'
  map.attributionControl.addAttribution(
    '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · <a href="https://www.mta.info/developers">MTA</a>',
  )
  function background(data) {
    city = data
    stores = data.stores
    const fill = (polys, fillColor) =>
      L.polygon(
        polys.map((p) => [p]),
        { stroke: false, fillOpacity: 1, fillColor, interactive: false, fillRule: 'nonzero' },
      ).addTo(base)
    fill(data.land, '#f5f5f1')
    fill(data.parks, '#d7ead7')
    fill(data.lakes, water)
    for (const key of ['minor', 'major'])
      L.polyline(data[key], {
        color: '#fff',
        weight: key === 'major' ? 2.4 : 1.1,
        opacity: 0.93,
        interactive: false,
      }).addTo(base)
  }
  function refresh() {
    if (!stations.length) return
    const z = map.getZoom()
    labels.clearLayers()
    if (z >= 15 || !city) {
      base.remove()
      detail.addTo(map)
    } else {
      detail.remove()
      base.addTo(map)
    }
    rail.remove()
    if (planner.active() || on('subway')) rail.addTo(map)
    const taken = []
    const [w, h] = [map.getSize().x, map.getSize().y]
    function occupy(at, dx, dy, force = false) {
      const { x, y } = map.latLngToContainerPoint(at)
      if (
        !force &&
        (x < dx ||
          y < dy ||
          x > w - dx ||
          y > h - dy ||
          taken.some((b) => Math.abs(x - b.x) < dx + b.dx && Math.abs(y - b.y) < dy + b.dy))
      )
        return false
      taken.push({ x, y, dx, dy })
      return true
    }
    for (const r of planner.active() ? [] : rentals) {
      const { x, y } = map.latLngToContainerPoint([r.lat, r.lon])
      taken.push({ x, y: y - 20, dx: 47, dy: 18 })
    }
    const label = (at, html, cls, interactive = false) =>
      L.marker(at, {
        icon: L.divIcon({
          html: '<div>' + html + '</div>',
          className: 'map-label ' + cls,
          iconSize: [0, 0],
        }),
        zIndexOffset: -2000,
        interactive,
        keyboard: interactive,
      }).addTo(labels)
    if (z < 15)
      areas.forEach(([lat, lon, name], i) => {
        if ((i < 3 && z >= 13) || (i > 25 && z < 12.5)) return
        const at = [lat, lon]
        if (occupy(at, 6 + name.length * 3.65, 13)) label(at, esc(name), i < 3 ? 'borough' : 'hood')
      })
    if (planner.active() || on('subway')) {
      const used = []
      const dots = []
      for (const s of stations) {
        const at = [s.lat, s.lon]
        if (!map.getBounds().contains(at)) continue
        const available = planner.lines(s)
        if (!available.length) continue
        const p = map.latLngToContainerPoint(at)
        const gap = z >= 15 ? 55 : z >= 13 ? 85 : 117
        const nearby = used.filter((u) => p.distanceTo(u.p) < gap * 1.6)
        const lines = available
          .filter((l) => !nearby.some((u) => u.lines.includes(l)))
          .slice(0, z >= 13 ? 4 : 2)
        const print =
          lines.length &&
          !nearby.some((u) => p.distanceTo(u.p) < gap * 0.69) &&
          occupy(at, lines.length * 10 + 4, 12)
        const description = esc(s.name) + ' · ' + available.map(bullet).join(' ')
        let marker
        if (print) {
          used.push({ p, lines })
          marker = label(at, lines.map(bullet).join(''), 'route', true)
        } else if (planner.active() || z >= 13) {
          dots.push({ p, s })
          marker = label(
            at,
            '<span style="border-color:' + color(available[0]) + '"></span>',
            'station-dot',
            true,
          )
        }
        if (marker) {
          marker
            .getElement()
            .setAttribute('aria-label', s.name + ' · ' + available.join(' ') + ' · ' + s.borough)
          marker.on('keydown', (e) => {
            if (e.originalEvent.key === 'Enter') planner.pick(s)
          })
          marker
            .bindTooltip(description, { direction: 'top', offset: [0, -10] })
            .on('click', ({ originalEvent }) => {
              // Dots overlap at city scale. Use the closest center, independent of drawing order.
              if (print || !originalEvent) return planner.pick(s)
              const containerPoint = map.mouseEventToContainerPoint(originalEvent)
              const closest = dots.reduce((best, dot) =>
                dot.p.distanceTo(containerPoint) < best.p.distanceTo(containerPoint) ? dot : best,
              )
              planner.pick(closest.s)
            })
        }
      }
    }
    if (!planner.active() && on('groceries')) {
      const seen = []
      for (const [lat, lon, name] of stores) {
        const at = [lat, lon]
        if (!map.getBounds().contains(at)) continue
        const p = map.latLngToContainerPoint(at)
        if (
          z < 13 &&
          !rentals.some((r) => Math.abs(r.lat - lat) < 0.021 && Math.abs(r.lon - lon) < 0.024)
        )
          continue
        if (seen.some((other) => p.distanceTo(other) < (z >= 15 ? 28 : z >= 13 ? 58 : 88))) continue
        if (!occupy(at, 13, 13)) continue
        seen.push(p)
        label(at, icon('shopping-basket'), 'grocery', true)
          .bindTooltip(esc(name), { direction: 'top', offset: [0, -11] })
          .bindPopup('<strong>' + esc(name) + '</strong><br>Grocery store')
      }
    }
  }
  for (const k of ['subway', 'groceries']) {
    $(k).setAttribute('aria-pressed', load('rentmap.' + k, true))
    $(k).onclick = () => {
      $(k).setAttribute('aria-pressed', !on(k))
      save('rentmap.' + k, on(k))
      refresh()
    }
  }
  map.on('moveend', refresh)
  return {
    closeRide: planner.close,
    update(data, geo) {
      planner.update(data.stations)
      if (!city && geo) background(geo)
      stations = data.stations
      rail.clearLayers()
      for (const [route, points] of data.lines) {
        L.polyline(points, {
          color: color(route),
          weight: 2,
          opacity: 0.47,
          smoothFactor: 0.5,
          interactive: false,
        }).addTo(rail)
      }
    },
    draw(rows) {
      rentals = rows
      refresh()
    },
    nearest(r) {
      let best = Infinity,
        name = ''
      for (const [lat, lon, store] of stores) {
        const d = Math.hypot((r.lat - lat) * 111100, (r.lon - lon) * 84400)
        if (d < best) {
          best = d
          name = store
        }
      }
      return best < 1600
        ? '<div class="trip">' +
            icon('shopping-basket') +
            esc(name) +
            ' · ~' +
            Math.max(1, Math.ceil(best / 64)) +
            ' min walk</div>'
        : ''
    },
  }
}
