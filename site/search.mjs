export const defaults = {
  west: true,
  brooklyn: true,
  astoria: true,
  south: 58,
  north: 110,
  walk: 12,
  ride: 25,
  one: true,
  two: true,
  cap1: 3500,
  cap2: 4200,
  from: '2027-06-01',
  to: '2027-08-01',
  earlier: false,
  months: 1,
}

export function street(r) {
  const exact = r.name.match(/\b(?:W(?:est)?\.? )?(\d+)(?:st|nd|rd|th)? St/i)
  // Project onto the Manhattan street grid between Columbus Circle and W 110th.
  return exact ? Number(exact[1]) : Math.round(59 + (r.lat - 40.7681) * 1202 + (r.lon + 73.9819) * 505)
}

export function routes(r, stations) {
  const choices = []
  for (const s of stations) {
    if (s.borough !== r.borough) continue
    const meters = Math.hypot((r.lat - s.lat) * 111100, (r.lon - s.lon) * 84400)
    const walk = Math.max(1, Math.ceil((meters * 1.25) / 80))
    if (walk > 30) continue
    if (r.borough === 'Manhattan') choices.push({ s, walk, ride: 0, line: s.lines[0] })
    else for (const option of s.options) choices.push({ s, walk, ...option })
  }
  return choices.sort((a, b) => a.walk + a.ride - b.walk - b.ride || a.walk - b.walk)
}

function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number)
  const last = new Date(Date.UTC(y, m + n - 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m + n - 1, Math.min(last, d))).toISOString().slice(0, 10)
}

export function match(r, f, today) {
  if (r.beds === 1 ? !f.one : !f.two) return
  const route = r.routes.find((t) => r.borough === 'Manhattan' || (t.walk <= f.walk && t.ride <= f.ride))
  if (r.borough === 'Manhattan') {
    if (!f.west || street(r) < f.south || street(r) > f.north) return
  } else if (!route || !(r.borough === 'Queens' ? f.astoria : f.brooklyn)) return
  const offers = []
  for (const rate of r.rates) {
    if (rate.price > f['cap' + r.beds]) continue
    const available = rate.start < today ? today : rate.start
    if (available > f.to || (!f.earlier && available < f.from)) continue
    const move = available < f.from ? f.from : available
    // A later seasonal rate takes precedence over an earlier open-ended rate.
    const end =
      rate.end ||
      r.rates
        .map((t) => t.start)
        .filter((start) => start > rate.start)
        .sort()[0]
    const length = Math.max(f.months, rate.min)
    let max = rate.max
    if (end) {
      if (addMonths(move, length) > end) continue
      const [year, month] = end.split('-').map(Number)
      const [startYear, startMonth] = move.split('-').map(Number)
      let availableMonths = (year - startYear) * 12 + month - startMonth
      if (addMonths(move, availableMonths) > end) availableMonths--
      max = Math.min(max || Infinity, availableMonths)
    }
    if (max && max < length) continue
    const preferred = Math.max(length, 12)
    const fits = preferred <= 14 && (!max || max >= preferred)
    // Open-ended availability does not guarantee a year-long lease.
    const rank = fits ? (rate.max || rate.min >= 12 ? 0 : 1) : 2
    offers.push({ ...rate, move, rank, max, end })
  }
  offers.sort((a, b) => a.rank - b.rank || a.price - b.price)
  if (offers.length) return { ...r, ...offers[0], route }
}
