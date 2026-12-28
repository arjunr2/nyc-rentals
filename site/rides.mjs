// A complex can include several platforms. Both endpoints must occur on one train.
const displayLine = (line) => (['GS', 'FS', 'H'].includes(line) ? 'S' : line)
export function directRides(schedule, stations, origin, destination, period, day = 'weekday') {
  const byLine = new Map()
  const [start, end] = period
  for (const service of schedule.services) {
    const from = service.stops.findIndex((id) => stations.get(id)?.complex === origin)
    if (from < 0) continue
    const to = service.stops.findIndex((id) => stations.get(id)?.complex === destination)
    if (to <= from) continue
    for (const times of service.trains[day] || []) {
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

// Before the first pick, show lines with departures at each station.
// After it, show only the lines that go directly from the origin to each stop.
export function stationLines(schedule, stations, origin, [start, end], day = 'weekday') {
  const reachable = new Map()
  for (const service of schedule.services) {
    const trains = service.trains[day]
    if (!trains) continue
    const departs = (i) => trains.some((t) => t[2 * i + 1] >= start && t[2 * i + 1] < end)
    const from =
      origin == null ? -1 : service.stops.findIndex((id) => stations.get(id)?.complex === origin)
    if (origin != null && (from < 0 || !departs(from))) continue
    for (let i = from + 1; i < service.stops.length; i++) {
      if (origin == null && (i === service.stops.length - 1 || !departs(i))) continue
      const id = service.stops[i]
      if (!reachable.has(id)) reachable.set(id, new Set())
      reachable.get(id).add(displayLine(service.line))
    }
  }
  return reachable
}

export function ridePlanner(map, { get, color, bullet, refresh }) {
  const $ = (id) => document.getElementById(id)
  const panel = $('ride-panel')
  const days = $('ride-days').querySelectorAll('button')
  let day = 'weekday'
  let preferredLine
  for (const button of days) {
    button.onclick = () => {
      day = button.dataset.day
      for (const other of days) other.setAttribute('aria-pressed', other === button)
      show(preferredLine)
    }
  }
  function resetTimes() {
    for (const button of days) button.querySelector('span').replaceChildren()
    $('ride-options').replaceChildren()
  }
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
      active() && schedule
        ? stationLines(schedule, stations, stations.get(from.value)?.complex, period(), day)
        : null
    refresh()
  }
  const active = () => !panel.hidden
  function clear() {
    from.value = to.value = ''
    route.clearLayers()
    preferredLine = undefined
    resetTimes()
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
  function show(line, zoom = true) {
    preferredLine = line
    route.clearLayers()
    const options = $('ride-options'),
      message = $('ride-message')
    resetTimes()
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
    const label = (ride) => bullet(ride.line) + ' ' + ride.minutes + ' min'
    let rides, ride
    for (const button of days) {
      const key = button.dataset.day
      const choices = directRides(schedule, stations, a.complex, b.complex, period(), key)
      const best = choices.find((r) => r.line === line) || choices[0]
      button.querySelector('span').innerHTML = best ? label(best) : 'No direct'
      if (key === day) {
        rides = choices
        ride = best
      }
    }
    if (!ride) {
      message.textContent = 'No direct train. Try another day, time or station.'
      if (zoom) frame([coord(a), coord(b)])
      return
    }
    if (rides.length > 1) {
      for (const r of rides) {
        const btn = document.createElement('button')
        btn.innerHTML = label(r)
        btn.setAttribute('aria-pressed', r === ride)
        btn.onclick = () => show(r.line)
        options.append(btn)
      }
    }
    const n = ride.stops.length - 1
    message.textContent =
      n + ' stop' + (n === 1 ? '' : 's') + ' · Median ride · Excludes walking and waiting'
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
  for (const input of [from, to]) input.onchange = () => show()
  $('ride-period').onchange = () => show(preferredLine)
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
      if (active()) show(preferredLine, false)
    },
    pick(s) {
      start()
      if (!from.value) from.value = s.id
      else to.value = s.id
      show()
    },
  }
}
