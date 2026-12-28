import { connections } from './transfers.mjs'

// Penn Station has two subway stops on opposite sides of the same building.
// Search both, but draw the actual stop served by the chosen train.
const crossStreet = { A46: 'Fulton St', 248: 'Eastern Pkwy', A28: '8th Av', 128: '7th Av' }
const choiceId = (s) => (s.name === '34 St-Penn Station' ? 'penn' : s.id)
export function plannerStations(rows) {
  const stations = new Map()
  const penn = []
  for (const s of rows) {
    if (choiceId(s) === 'penn') {
      penn.push(s)
      stations.set(s.id, { ...s, complex: 'penn', name: 'Penn Station' })
    } else stations.set(s.id, s)
  }
  if (penn.length) {
    const mean = (key) => penn.reduce((total, s) => total + s[key], 0) / penn.length
    stations.set('penn', {
      id: 'penn',
      complex: 'penn',
      name: 'Penn Station',
      borough: 'Manhattan',
      lat: mean('lat'),
      lon: mean('lon'),
      lines: penn.flatMap((s) => s.lines).sort(),
    })
  }
  return stations
}

// A complex can include several platforms. Both endpoints must occur on one train.
const displayLine = (line) => (['GS', 'FS', 'H'].includes(line) ? 'S' : line)
function rideLeg(schedule, stations, { service, from, to, depart, arrive }) {
  return {
    line: displayLine(service.line),
    depart,
    arrive,
    stops: service.stops.slice(from, to + 1).map((id) => stations.get(id)),
    path: service.segments.slice(from, to).flatMap((i) => schedule.tracks[i]),
  }
}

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
      byLine.get(service.line).push({ minutes, service, from, to, depart, arrive: times[to * 2] })
    }
  }
  return Array.from(byLine.values(), (trains) => {
    trains.sort((a, b) => a.minutes - b.minutes)
    const middle = Math.floor(trains.length / 2)
    const { minutes } = trains[middle]
    const median = trains.length % 2 ? minutes : (minutes + trains[middle - 1].minutes) / 2
    return {
      ...rideLeg(schedule, stations, trains[middle]),
      minutes: Math.ceil(median),
    }
  }).sort((a, b) => a.minutes - b.minutes)
}

// With an origin, return direct destinations. Otherwise list all departures.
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

export function compareRides(schedule, stations, origin, destination, period) {
  const lines = new Map()
  const fastest = {}
  const transfers = new Map()
  for (const day of ['weekday', 'saturday', 'sunday']) {
    const rides = directRides(schedule, stations, origin, destination, period, day)
    fastest[day] = rides[0]
    for (const ride of rides) {
      if (!lines.has(ride.line)) lines.set(ride.line, {})
      lines.get(ride.line)[day] = ride
    }
    if (!schedule.transfers) continue
    const routes = connections(
      schedule,
      stations,
      origin,
      destination,
      period,
      day,
      fastest[day]?.minutes,
    )
    for (const route of routes) {
      const count = route.legs.length - 1
      const key = count === 1 ? '1 transfer' : '2 transfers'
      const ride = {
        minutes: route.minutes,
        legs: route.legs.map((leg) => rideLeg(schedule, stations, leg)),
      }
      if (!transfers.has(key)) transfers.set(key, {})
      transfers.get(key)[day] = ride
      fastest[day] = ride
    }
  }
  for (const key of ['1 transfer', '2 transfers']) {
    if (transfers.has(key)) lines.set(key, transfers.get(key))
  }
  return { lines, fastest }
}

export function ridePlanner(map, { get, color, bullet, refresh }) {
  const $ = (id) => document.getElementById(id)
  const panel = $('ride-panel')
  const days = $('ride-days').querySelectorAll('button')
  let day = 'weekday'
  let preferredLine
  function selectDay(key, line) {
    day = key
    for (const button of days) button.setAttribute('aria-pressed', button.dataset.day === day)
    show(line)
  }
  for (const button of days) button.onclick = () => selectDay(button.dataset.day, preferredLine)
  const options = $('ride-options')
  function renderOptions(lines, selected) {
    for (const [line, times] of lines) {
      const row = document.createElement('div')
      row.dataset.line = line
      const badge = document.createElement('button')
      const available = times[day] ? day : Object.keys(times)[0]
      const connecting = !!times[available].legs
      if (connecting) badge.textContent = line
      else badge.innerHTML = bullet(line)
      badge.setAttribute('aria-label', 'Show ' + line + ' on ' + available)
      badge.onclick = () => selectDay(available, line)
      row.append(badge)
      for (const button of days) {
        const key = button.dataset.day
        const ride = times[key]
        const cell = document.createElement('button')
        const time = ride ? ride.minutes + ' min' : '—'
        const description = ride?.legs ? ride.legs.map((leg) => leg.line).join(' to ') : line + ' train'
        const unavailable = connecting ? 'No faster route with ' + line : 'No direct train'
        cell.setAttribute('aria-label', ride ? description + ', ' + key + ', ' + time : unavailable)
        if (!ride) cell.title = unavailable
        if (ride?.legs) {
          const trains = document.createElement('span')
          trains.innerHTML = ride.legs.map((leg) => bullet(leg.line)).join('›')
          cell.append(trains)
        }
        cell.append(time)
        cell.disabled = !ride
        if (ride) {
          cell.setAttribute('aria-pressed', ride === selected)
          cell.onclick = () => selectDay(key, line)
        }
        row.append(cell)
      }
      options.append(row)
    }
  }
  const from = $('ride-from'),
    to = $('ride-to')
  const route = L.layerGroup().addTo(map)
  let stations = new Map()
  const coord = (station) => [station.lat, station.lon]
  let schedule, loading, previousView, reachable, comparison
  const period = () => $('ride-period').value.split('-').map(Number)
  function stationLabel(field, s) {
    const label = field.previousElementSibling
    label.textContent = s?.name || (field === from ? 'From' : 'To')
    if (s && crossStreet[s.id]) {
      const detail = document.createElement('small')
      detail.textContent = crossStreet[s.id]
      label.append(detail)
    }
    field.title = field.selectedOptions[0].textContent
  }
  function updateFields() {
    for (const field of [from, to]) stationLabel(field, stations.get(field.value))
    reachable = active() && schedule ? stationLines(schedule, stations, null, period(), day) : null
    refresh()
  }
  const active = () => !panel.hidden
  function resetRoute() {
    route.clearLayers()
    $('mapPanel').classList.remove('showing-route')
    options.replaceChildren()
  }
  function clear() {
    from.value = to.value = ''
    resetRoute()
    preferredLine = undefined
    comparison = undefined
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
        className: 'endpoint ' + (letter === 'B' ? 'destination' : letter === 'A' ? '' : 'transfer'),
        html: letter,
        iconSize: [26, 26],
      }),
      zIndexOffset: 1500,
      interactive: false,
      keyboard: false,
    }).addTo(route)
  }
  function frame(points) {
    const top = Math.min(panel.offsetHeight + 40, map.getSize().y * 0.67)
    map.fitBounds(points, {
      paddingTopLeft: [35, top],
      paddingBottomRight: [62, map.getSize().y < 620 ? 58 : 80],
      maxZoom: 15,
      animate: false,
    })
  }
  function show(line, zoom = true) {
    preferredLine = line
    resetRoute()
    const message = $('ride-message')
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
        ? 'Select a destination. Routes can include up to 2 transfers.'
        : 'Select a starting station.'
      const point = map.latLngToContainerPoint(coord(a || b))
      // Keep visible destinations in reach after the first click.
      if (zoom && (!map.getBounds().contains(coord(a || b)) || point.y < panel.offsetHeight + 42)) {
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
    const key = [a.complex, b.complex, ...period()].join(':')
    if (comparison?.key !== key) {
      comparison = { key, ...compareRides(schedule, stations, a.complex, b.complex, period()) }
    }
    const { lines, fastest } = comparison
    const ride = lines.get(line)?.[day] || fastest[day]
    renderOptions(lines, ride)
    const selected = options.querySelector('[aria-pressed="true"]')
    if (selected) options.scrollTop = selected.offsetTop - options.offsetTop - options.clientHeight / 2
    if (!ride) {
      message.textContent = 'No route with up to 2 transfers. Try another day or time.'
      if (zoom) frame([coord(a), coord(b)])
      return
    }
    const legs = ride.legs || [ride]
    const first = legs[0].stops[0],
      last = legs.at(-1).stops.at(-1)
    const n = legs.reduce((sum, leg) => sum + leg.stops.length - 1, 0)
    message.textContent =
      n +
      ' stop' +
      (n === 1 ? '' : 's') +
      ' · Median ride · ' +
      (ride.legs ? 'Includes transfer waits' : 'Excludes walking and waiting')
    route.clearLayers()
    $('mapPanel').classList.add('showing-route')
    const points = []
    for (const leg of legs) {
      points.push(...drawLeg(leg), ...leg.stops.map(coord))
    }
    for (let i = 1; i < legs.length; i++) {
      const before = legs[i - 1],
        after = legs[i]
      const off = before.stops.at(-1),
        on = after.stops[0]
      const change = document.createElement('div')
      change.className = 'ride-change'
      const name = off.name === on.name ? off.name : off.name + ' → ' + on.name
      const text = document.createElement('span')
      text.textContent = name
      change.innerHTML = '<b>' + i + '</b>' + bullet(before.line) + ' → ' + bullet(after.line)
      change.append(text)
      message.append(change)
      if (off.id !== on.id) {
        L.polyline([coord(off), coord(on)], {
          weight: 3,
          color: '#263650',
          dashArray: '3 4',
          interactive: false,
          pane: 'rideTrack',
        }).addTo(route)
      }
      pin(off, String(i))
    }
    if (a.id === 'penn') stationLabel(from, first)
    if (b.id === 'penn') stationLabel(to, last)
    pin(first, 'A')
    pin(last, 'B')
    if (zoom) frame(points)
  }
  function drawLeg(ride) {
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
    return path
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
      if (!reachable || (from.value && !reachable.has(s.id))) return s.lines
      return [...(reachable.get(s.id) || [])]
    },
    update(rows) {
      comparison = undefined
      stations = plannerStations(rows)
      const choices = rows.filter((s) => choiceId(s) !== 'penn')
      if (stations.has('penn')) choices.push(stations.get('penn'))
      const sorted = choices.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
      for (const input of [from, to]) {
        const value = input.value
        input.options.length = 1
        for (const s of sorted) {
          const street = s.id === 'penn' ? '34 St' : crossStreet[s.id]
          const label = [s.name, street, s.lines.join(' '), s.borough].filter(Boolean).join(' · ')
          input.add(new Option(label, s.id))
        }
        if (stations.has(value)) input.value = value
      }
      $('ride-start').disabled = false
      if (active()) show(preferredLine, false)
    },
    pick(s) {
      start()
      if (!from.value) from.value = choiceId(s)
      else to.value = choiceId(s)
      show()
    },
  }
}
