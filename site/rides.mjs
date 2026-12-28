// A complex can include several platforms. Both endpoints must occur on one train.
const displayLine = (line) => (['GS', 'FS', 'H'].includes(line) ? 'S' : line)
export function directRides(schedule, stations, origin, destination, period) {
  const byLine = new Map()
  const [start, end] = period
  for (const service of schedule.services) {
    const from = service.stops.findIndex((id) => stations.get(id)?.complex === origin)
    if (from < 0) continue
    const to = service.stops.findIndex((id) => stations.get(id)?.complex === destination)
    if (to <= from) continue
    for (const times of service.trains) {
      const depart = times[from * 2 + 1]
      if (depart < start || depart >= end) continue
      const minutes = times[to * 2] - depart
      if (minutes <= 0) continue
      if (!byLine.has(service.line)) byLine.set(service.line, [])
      byLine.get(service.line).push({ minutes, service, from, to })
    }
  }
  return Array.from(byLine, ([line, trains]) => {
    trains.sort((a, b) => a.minutes - b.minutes)
    const middle = Math.floor(trains.length / 2)
    const { service, from, to, minutes } = trains[middle]
    const median = trains.length % 2 ? minutes : (minutes + trains[middle - 1].minutes) / 2
    return {
      line: displayLine(line),
      minutes: Math.ceil(median),
      stops: service.stops.slice(from, to + 1).map((id) => stations.get(id)),
      path: service.segments.slice(from, to).flatMap((i) => schedule.tracks[i]),
    }
  }).sort((a, b) => a.minutes - b.minutes)
}

export function destinations(schedule, stations, origin, [start, end]) {
  const reachable = new Map()
  for (const service of schedule.services) {
    const from = service.stops.findIndex((id) => stations.get(id)?.complex === origin)
    if (from < 0 || !service.trains.some((t) => t[2 * from + 1] >= start && t[2 * from + 1] < end))
      continue
    for (const id of service.stops.slice(from + 1)) {
      if (!reachable.has(id)) reachable.set(id, new Set())
      reachable.get(id).add(displayLine(service.line))
    }
  }
  return reachable
}

export function ridePlanner(map, { get, color, bullet, refresh }) {
  const $ = (id) => document.getElementById(id)
  const panel = $('ride-panel')
  const from = $('ride-from'),
    to = $('ride-to')
  const route = L.layerGroup().addTo(map)
  const stations = new Map()
  const coord = (station) => [station.lat, station.lon]
  let schedule, loading, previousView, reachable
  const period = () => $('ride-period').value.split('-').map(Number)
  function updateFields() {
    for (const field of [from, to]) {
      const s = stations.get(field.value)
      field.previousElementSibling.textContent = s?.name || (field === from ? 'From' : 'To')
      field.title = field.selectedOptions[0].textContent
    }
    reachable =
      from.value && schedule
        ? destinations(schedule, stations, stations.get(from.value).complex, period())
        : null
    refresh()
  }
  const active = () => !panel.hidden
  function clear() {
    from.value = to.value = ''
    route.clearLayers()
    $('ride-options').replaceChildren()
    $('ride-message').textContent = 'Select a starting station on the map or from the list.'
    $('ride-reset').disabled = $('ride-swap').disabled = true
    updateFields()
  }
  function close() {
    if (!active()) return
    panel.hidden = true
    $('mapPanel').classList.remove('measuring')
    clear()
    map.setView(previousView.center, previousView.zoom, { animate: false })
  }
  function start() {
    if (active()) return
    previousView = { center: map.getCenter(), zoom: map.getZoom() }
    map.closePopup()
    $('mapPanel').classList.add('measuring')
    panel.hidden = false
    clear()
    if (!schedule && !loading) {
      loading = true
      get('rides')
        .then((data) => {
          schedule = data
          if (active()) show()
        })
        .catch(() => {
          if (active())
            $('ride-message').textContent = 'Could not load ride times. Close and reopen to retry.'
        })
        .finally(() => {
          loading = false
        })
    }
  }
  function pin(s, letter) {
    L.marker(coord(s), {
      icon: L.divIcon({
        className: letter === 'B' ? 'endpoint destination' : 'endpoint',
        html: letter,
        iconSize: [26, 26],
      }),
      zIndexOffset: 1500,
      interactive: false,
      keyboard: false,
    }).addTo(route)
  }
  function frame(points) {
    const top = Math.min(panel.offsetHeight + 46, map.getSize().y * 0.48)
    map.fitBounds(points, {
      paddingTopLeft: [35, top],
      paddingBottomRight: [62, 80],
      maxZoom: 15,
      animate: false,
    })
  }
  function show(index = 0, zoom = true) {
    route.clearLayers()
    const options = $('ride-options'),
      message = $('ride-message')
    options.replaceChildren()
    $('ride-reset').disabled = !from.value && !to.value
    $('ride-swap').disabled = !from.value || !to.value
    const a = stations.get(from.value),
      b = stations.get(to.value)
    if (!a && !b) return clear()
    updateFields()
    if (a) pin(a, 'A')
    if (b) pin(b, 'B')
    if (!a || !b) {
      message.textContent = a
        ? reachable?.size === 0
          ? 'No departures in this period. Try another time.'
          : 'Select a destination. Dots show direct stops.'
        : 'Select a starting station.'
      const point = map.latLngToContainerPoint(coord(a || b))
      if (zoom && a && map.getZoom() < 12.5) {
        map.setView(coord(a), 12.5, { animate: false })
      } else if (
        zoom &&
        (!map.getBounds().contains(coord(a || b)) || point.y < panel.offsetHeight + 42)
      ) {
        map.panTo(coord(a || b), { animate: false })
      }
      return
    }
    if (a.complex === b.complex) {
      message.textContent = 'These stops share a station. Select another destination.'
      return
    }
    if (!schedule) {
      message.textContent = loading
        ? 'Loading ride times…'
        : 'Could not load ride times. Close and reopen to retry.'
      return
    }
    const rides = directRides(schedule, stations, a.complex, b.complex, period())
    if (!rides.length) {
      message.textContent = 'No direct train in this period. Try another time or station.'
      if (zoom) frame([coord(a), coord(b)])
      return
    }
    const ride = rides[index]
    rides.forEach((r, i) => {
      const btn = document.createElement('button')
      btn.innerHTML = bullet(r.line) + ' ' + r.minutes + ' min'
      btn.setAttribute('aria-pressed', i === index)
      btn.onclick = () => show(i)
      options.append(btn)
    })
    const n = ride.stops.length - 1
    message.textContent =
      n + ' stop' + (n === 1 ? '' : 's') + ' · Median weekday ride · Excludes walking and waiting'
    route.clearLayers()
    const path = ride.path.length > 1 ? ride.path : ride.stops.map(coord)
    const stroke = color(ride.line)
    for (const [weight, c] of [
      [8, 'white'],
      [5, stroke],
    ]) {
      L.polyline(path, { weight, color: c, interactive: false, pane: 'rideTrack' }).addTo(route)
    }
    for (const stop of ride.stops.slice(1, -1)) {
      L.circleMarker(coord(stop), {
        radius: 3.5,
        color: stroke,
        weight: 2,
        fillColor: 'white',
        fillOpacity: 1,
        interactive: false,
        pane: 'rideTrack',
      }).addTo(route)
    }
    pin(ride.stops[0], 'A')
    pin(ride.stops.at(-1), 'B')
    if (zoom) frame([...path, ...ride.stops.map(coord)])
  }
  map.createPane('rideTrack').style.zIndex = 420
  $('ride-start').onclick = start
  $('ride-close').onclick = close
  $('ride-reset').onclick = () => {
    clear()
    map.setView(previousView.center, previousView.zoom, { animate: false })
  }
  $('ride-swap').onclick = () => {
    const id = from.value
    from.value = to.value
    to.value = id
    show()
  }
  for (const input of [from, to, $('ride-period')]) input.onchange = () => show()
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) close()
  })
  return {
    active,
    close,
    lines(s) {
      return reachable ? [...(reachable.get(s.id) || [])] : s.lines
    },
    update(rows) {
      stations.clear()
      const sorted = [...rows].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
      for (const input of [from, to]) {
        const value = input.value
        input.options.length = 1
        for (const s of sorted) {
          stations.set(s.id, s)
          input.add(new Option(s.name + ' · ' + s.lines.join(' ') + ' · ' + s.borough, s.id))
        }
        if (stations.has(value)) input.value = value
      }
      $('ride-start').disabled = false
      if (active()) show(0, false)
    },
    pick(s) {
      start()
      if (!from.value) from.value = s.id
      else to.value = s.id
      show()
    },
  }
}
