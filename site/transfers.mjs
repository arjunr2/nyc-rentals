// Each segment joins two physical stops on one line. Group local, express
// and short-turn patterns only when they serve the same pair of stops.
function addSegment(index, service, from, to, day) {
  const start = service.stops[from]
  const end = service.stops[to]
  const key = [service.line, start, end].join('/')
  if (!index.has(key)) index.set(key, { start, end, min: Infinity, trips: [] })
  const segment = index.get(key)
  for (const times of service.trains[day]) {
    const depart = times[2 * from + 1]
    const arrive = times[2 * to]
    if (arrive <= depart) continue
    segment.min = Math.min(segment.min, arrive - depart)
    segment.trips.push({ depart, arrive, service, from, to })
  }
}

// Keep the earliest arrival for each possible connection time, even if
// a later train overtakes an earlier one.
function nextTrain(segment, ready) {
  const trips = segment.trips
  if (!segment.best) {
    trips.sort((a, b) => a.depart - b.depart)
    const best = []
    for (let i = trips.length - 1; i >= 0; i--) {
      best[i] = best[i + 1]?.arrive < trips[i].arrive ? best[i + 1] : trips[i]
    }
    segment.best = best
  }
  let lo = 0,
    hi = trips.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (trips[mid].depart < ready) lo = mid + 1
    else hi = mid
  }
  return segment.best[lo]
}

function connect(segments, changes, period, bound) {
  const minimum =
    segments.reduce((sum, segment) => sum + segment.min, 0) + changes.reduce((a, b) => a + b, 0)
  if (Math.ceil(minimum) >= bound) return
  const [start, end] = period
  const journeys = []
  for (const first of segments[0].trips) {
    if (first.depart < start || first.depart >= end) continue
    const legs = [first]
    for (let i = 0; i < changes.length; i++) {
      const train = nextTrain(segments[i + 1], legs[i].arrive + changes[i])
      if (!train) break
      legs.push(train)
    }
    if (legs.length === segments.length) {
      journeys.push({ legs, minutes: legs.at(-1).arrive - first.depart })
    }
  }
  if (!journeys.length) return
  journeys.sort((a, b) => a.minutes - b.minutes)
  const mid = Math.floor(journeys.length / 2)
  const { legs, minutes } = journeys[mid]
  const median = journeys.length % 2 ? minutes : (minutes + journeys[mid - 1].minutes) / 2
  if (Math.ceil(median) >= bound) return
  // Discard detours that visit the same stop twice.
  const visited = new Set()
  let previous
  for (const { service, from, to } of legs) {
    for (let i = from; i <= to; i++) {
      const stop = service.stops[i]
      if (i === from && stop === previous) continue
      if (visited.has(stop)) return
      visited.add(stop)
      previous = stop
    }
  }
  return { legs, minutes: Math.ceil(median) }
}

function group(index, id, item) {
  if (!index.has(id)) index.set(id, [])
  index.get(id).push(item)
}

export function connections(
  schedule,
  stations,
  origin,
  destination,
  period,
  day,
  directMinutes = Infinity,
) {
  const first = new Map(),
    last = new Map(),
    middle = new Map()
  const services = schedule.services.filter((s) => s.trains[day]?.length)
  for (const service of services) {
    const stops = service.stops
    const from = stops.findIndex((id) => stations.get(id)?.complex === origin)
    const to = stops.findIndex((id) => stations.get(id)?.complex === destination)
    if (from >= 0) {
      for (let j = from + 1; j < stops.length && j !== to; j++) addSegment(first, service, from, j, day)
    }
    if (to >= 0) {
      for (let i = to - 1; i >= 0 && i !== from; i--) addSegment(last, service, i, to, day)
    }
  }

  const arrivals = new Map(),
    departures = new Map()
  for (const leg of first.values()) group(arrivals, leg.end, leg)
  for (const leg of last.values()) group(departures, leg.start, leg)
  const incoming = new Map(),
    outgoing = new Map()
  let one, two
  for (const [a, b, seconds] of schedule.transfers) {
    const minutes = Math.max(1, seconds / 60)
    for (const entry of arrivals.get(a) || []) {
      group(incoming, b, { entry, minutes })
      for (const exit of departures.get(b) || []) {
        one = connect([entry, exit], [minutes], period, one?.minutes ?? directMinutes) || one
      }
    }
    for (const exit of departures.get(b) || []) group(outgoing, a, { exit, minutes })
  }
  const bound = one?.minutes ?? directMinutes
  // Even the shortest two-transfer trip needs two changes and three positive ride times.
  if (bound > 3) {
    // Only inspect middle trains linking a reachable first change to a
    // stop with a train to the destination.
    for (const service of services) {
      const stops = service.stops
      for (let i = 0; i < stops.length; i++) {
        if (!incoming.has(stops[i])) continue
        for (let j = i + 1; j < stops.length; j++) {
          if (outgoing.has(stops[j])) addSegment(middle, service, i, j, day)
        }
      }
    }
    for (const segment of middle.values()) {
      for (const a of incoming.get(segment.start)) {
        for (const b of outgoing.get(segment.end)) {
          two =
            connect([a.entry, segment, b.exit], [a.minutes, b.minutes], period, two?.minutes ?? bound) ||
            two
        }
      }
    }
  }
  return [one, two].filter(Boolean)
}
