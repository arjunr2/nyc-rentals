import { layers } from './layers.mjs'
import { defaults, routes, match } from './search.mjs'

const $ = (id) => document.getElementById(id)
const icon = (name) =>
  `<svg aria-hidden="true" class="icon"><use href="vendor/icons.svg#${name}"/></svg>`
const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const money = (n) => '$' + n.toLocaleString('en-US')
const date = (s, year = false) =>
  new Date(s + 'T12:00:00').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: year ? 'numeric' : undefined,
  })
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' }).format(new Date())
const load = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}
const save = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    $('stamp').textContent = 'Storage unavailable'
  }
}
let f = { ...defaults, ...load('rentmap.query', {}) }
let saved = new Set(load('rentmap.hearts', []))
let onlySaved = false,
  items = [],
  stations = [],
  results = [],
  feeds = {}
const closeButton = '<button class="close" type="button" aria-label="Close">' + icon('x') + '</button>'
document.querySelectorAll('i[data-i]').forEach((el) => (el.outerHTML = icon(el.dataset.i)))
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', (e) => {
    if (e.target.closest('.close') || e.target === dialog) dialog.close()
  })
}

const checkbox = (key, label) =>
  `<label class="choice"><input type="checkbox" name="${key}" ${f[key] ? 'checked' : ''}>${label}</label>`
const input = (key, label, min, max, type = 'number') =>
  `<label>${label}<input type="${type}" name="${key}" min="${min}" max="${max}" value="${esc(f[key])}" required></label>`
const both = (a, b) => `<div class="pair">${a}${b}</div>`
const sections = [
  [
    'map-pin',
    'Area',
    () =>
      [f.west ? 'Upper West Side' : '', f.brooklyn ? 'Brooklyn' : '', f.astoria ? 'Astoria' : '']
        .filter(Boolean)
        .join(' + '),
    () =>
      checkbox('west', 'Upper West Side') +
      both(input('south', 'From W. Street', 58, 110), input('north', 'To W. Street', 58, 110)) +
      checkbox('brooklyn', 'Brooklyn, including Williamsburg') +
      checkbox('astoria', 'Astoria, Queens') +
      '<p>Use the commute filter to set walk and ride limits.</p>',
  ],
  [
    'bed-double',
    'Bedrooms',
    () => (f.one && f.two ? '1–2 beds' : f.one ? '1 bed' : '2 beds'),
    () => checkbox('one', '1 bedroom') + checkbox('two', '2 bedrooms'),
  ],
  [
    'badge-dollar-sign',
    'Monthly rent',
    () =>
      f.one && f.two ? money(f.cap1) + ' / ' + money(f.cap2) : 'Up to ' + money(f.one ? f.cap1 : f.cap2),
    () =>
      both(input('cap1', '1 bed · max $', 1, 5500), input('cap2', '2 beds · max $', 1, 5500)) +
      '<p>The daily scan covers rents up to $5,500. Check the listing for fees and utilities.</p>',
  ],
  [
    'calendar-days',
    'Move-in dates',
    () =>
      date(f.from, f.from.slice(0, 4) !== f.to.slice(0, 4)) +
      ' – ' +
      date(f.to, true) +
      (f.earlier ? ' + earlier' : ''),
    () =>
      both(
        input('from', 'Earliest', '2020-01-01', '2100-01-01', 'date'),
        input('to', 'Latest', '2020-01-01', '2100-01-01', 'date'),
      ) +
      checkbox('earlier', 'Include earlier availability') +
      '<p>Confirm that the owner accepts a later start date for these apartments.</p>',
  ],
  [
    'train-front',
    'Brooklyn and Astoria commute',
    () => f.ride + ' min ride',
    () =>
      both(input('walk', 'Max walk (min)', 1, 30), input('ride', 'Max ride (min)', 1, 90)) +
      '<p>We estimate the walk and use the scheduled weekday morning ride to the first Manhattan stop. Times exclude waiting.</p>',
  ],
  [
    'sliders-horizontal',
    'Lease length',
    () => f.months + '+ mo',
    () =>
      input('months', 'Minimum stay in months', 1, 36) +
      '<p>Best match favors leases of 12 to 14 months. Confirm the term for open-ended listings.</p>',
  ],
]
function filters() {
  $('filters').innerHTML = sections
    .map(
      ([i, title, label], n) =>
        `<button title="${title}" aria-label="${title}, ${label()}" data-section="${n}">${icon(i)}${label()}${icon('chevron-down')}</button>`,
    )
    .join('')
}
$('filters').onclick = (e) => {
  const btn = e.target.closest('button')
  if (!btn) return
  const [, title, , body] = sections[btn.dataset.section]
  $('edit').innerHTML =
    `<h2>${title}</h2>${closeButton}${body()}<p id="error" role="alert"></p><button class="primary">Apply filters</button><small>Saved in this browser for future scans</small>`
  $('settings').showModal()
}
$('edit').onsubmit = (e) => {
  e.preventDefault()
  const next = { ...f }
  for (const el of e.target.elements)
    if (el.name)
      next[el.name] =
        el.type === 'checkbox' ? el.checked : el.type === 'number' ? el.valueAsNumber : el.value
  const error =
    !next.brooklyn && !next.west && !next.astoria
      ? 'Select an area.'
      : next.south > next.north
        ? 'Check the street range.'
        : !next.one && !next.two
          ? 'Select a bedroom count.'
          : next.from > next.to
            ? 'Check the date range.'
            : ''
  if (error) {
    $('error').textContent = error
    return
  }
  f = next
  save('rentmap.query', f)
  $('settings').close()
  onlySaved = false
  render()
}
$('reset').onclick = () => {
  f = { ...defaults }
  save('rentmap.query', f)
  $('sort').value = 'best'
  onlySaved = false
  render()
}
$('saved').onclick = () => {
  onlySaved = !onlySaved
  render()
}
$('sort').onchange = () => render(false)

const map = L.map('map', {
  zoomControl: false,
  preferCanvas: true,
  maxBounds: [
    [40.5, -74.21],
    [40.92, -73.7],
  ],
  zoomSnap: 0.25,
  minZoom: 10,
  maxZoom: 18,
  attributionControl: false,
}).setView([40.72, -73.962], 11)
map.attributionControl = L.control.attribution({ prefix: false }).addTo(map)
const markers = L.layerGroup().addTo(map)
const pins = new Map()
const ll = (r) => [r.lat, r.lon]
function fit() {
  const coords = results.length
    ? results.map(ll)
    : [
        [40.798, -73.971],
        [40.636, -73.9],
      ]
  map.fitBounds(coords, {
    maxZoom: 15,
    paddingTopLeft: [Math.min(80, map.getSize().x / 5), Math.min(105, map.getSize().y / 4)],
    paddingBottomRight: [Math.min(80, map.getSize().x / 5), Math.min(75, map.getSize().y / 5)],
    animate: false,
  })
}
$('in').onclick = () => map.zoomIn()
$('out').onclick = () => map.zoomOut()
$('fit').onclick = () => {
  context.closeRide()
  fit()
}
$('view').onclick = () => {
  context.closeRide()
  const show = document.body.classList.toggle('onmap')
  $('view').innerHTML = show ? icon('list') + 'List (' + results.length + ')' : icon('map') + 'Map'
  if (show) {
    map.invalidateSize()
    fit()
  }
}
const colors = {
  ACE: '#1759ae',
  BDFM: '#ed6714',
  G: '#6c9d29',
  L: '#767c82',
  JZ: '#905a2e',
  NQRW: '#efb70c',
  123: '#e63127',
  456: '#009454',
  7: '#a33c98',
}
const color = (line) =>
  Object.entries(colors).find(([routes]) => routes.includes(line[0]))?.[1] || '#586580'
const bullet = (line) => `<b class="line" style="background:${color(line)}">${esc(line)}</b>`
const context = layers(map, { icon, esc, color, bullet, load, save, get })
const cityData = get('city').catch(() => null)
function draw() {
  context.draw(results)
  markers.clearLayers()
  pins.clear()
  // Combine overlapping price tags. Each group opens its complete list.
  const groups = []
  for (const r of results) {
    const p = map.latLngToLayerPoint(ll(r))
    const g = groups.find((g) => Math.abs(g.p.x - p.x) < 83 && Math.abs(g.p.y - p.y) < 38)
    if (g) g.rows.push(r)
    else groups.push({ p, rows: [r] })
  }
  for (const { rows } of groups) {
    const price = Math.min(...rows.map((r) => r.price))
    const label = money(price) + (rows.length > 1 ? ` <span>+${rows.length - 1}</span>` : '')
    const marker = L.marker(ll(rows[0]), {
      icon: L.divIcon({ html: `<div class="tag">${label}</div>`, className: 'pin', iconSize: [0, 0] }),
      title: rows.length + ' rental(s) from ' + money(price),
      riseOnHover: true,
    }).addTo(markers)
    marker.on('click', () => openDetails(rows))
    marker.on('mouseover', () => highlight(rows, true))
    marker.on('mouseout', () => highlight(rows, false))
    rows.forEach((r) => pins.set(r.id, marker))
  }
}
function highlight(rows, on) {
  for (const r of rows) {
    $('row-' + r.id)?.classList.toggle('active', on)
    const pin = pins.get(r.id)
    pin?.getElement()?.classList.toggle('active', on)
    pin?.setZIndexOffset(on ? 1000 : 0)
  }
}
map.on('zoomend', draw)
new ResizeObserver(() => {
  map.invalidateSize()
  fit()
}).observe($('map'))

function place(r) {
  const area = ['Brooklyn', 'Duplex', 'Triplex', 'Loft'].includes(r.area)
    ? r.name.split(/ & | and /)[0]
    : r.area.replace(/-stuyvesant/i, '-Stuyvesant')
  return esc(area) + ', ' + esc(r.borough)
}
const term = (r) => (r.min === r.max ? `${r.min} mo` : r.max ? `${r.min}–${r.max} mo` : `${r.min}+ mo`)
const photo = (r) =>
  `<div class="photo">${icon('building-2')}${r.photo ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(r.photo)}" alt="">` : ''}</div>`
const sourceLink = (r) =>
  `<a target="_blank" rel="noopener noreferrer" href="${esc(r.url)}">${esc(r.source)}${icon('arrow-up-right')}</a>`
const heart = (r) =>
  `<button class="heart" aria-label="Save rental" aria-pressed="${saved.has(r.id)}" data-save="${esc(r.id)}">${icon('heart')}</button>`
const fare = (r) => `<strong>${money(r.price)}</strong><span class="mo">/mo</span>`
const facts = (r) =>
  `<div class="facts">${icon('bed-double')}${r.beds} bed <em></em>${icon('bath')}${r.baths || '–'} bath <em></em>${term(r)}</div>`
function trip(r) {
  const t = r.route
  if (!t) return ''
  return `<div class="trip">${bullet(t.line)}${t.walk} min walk · ${r.borough !== 'Manhattan' ? t.ride + ' min ride' : esc(t.s.name)}</div>`
}
function card(r) {
  return `<article id="row-${esc(r.id)}" data-id="${esc(r.id)}">
    ${photo(r)}
    <div class="body">
      <button class="open" aria-label="View rental at ${esc(r.name)}">${fare(r)}</button>
      <h3>${place(r)}</h3>
      ${facts(r)}${trip(r)}
      <div class="bottom">${icon('calendar-days')}${r.start < today() ? 'Now' : date(r.start)}<span class="grow"></span>${sourceLink(r)}</div>
    </div>${heart(r)}</article>`
}
function openDetails(rows) {
  $('detail').innerHTML =
    `<div>${closeButton}${rows.length > 1 ? `<h2>${rows.length} nearby rentals</h2>` : ''}${rows
      .map((r) => {
        const t = r.route
        return `<section>${photo(r)}<div class="info">${heart(r)}${fare(r)}<h2>${esc(r.name)}</h2>${place(r)}
      ${facts(r)}<p>${r.furnished == null ? '' : r.furnished ? 'Furnished. ' : 'Unfurnished. '}${esc(
        (r.amenities || [])
          .filter((a) => !['TV', 'Smoking not permitted'].includes(a))
          .slice(0, 5)
          .join(' · '),
      )}</p>
      <p>Available ${r.start < today() ? 'now' : date(r.start, true)}${r.end ? ' through ' + date(r.end, true) : ''}.${r.start < r.move && r.move > today() ? ' Confirm a later move-in date.' : ''}${r.extension ? ' The current tenant may extend.' : ''}${r.sleeps ? ' The quoted rate covers up to ' + r.sleeps + ' people.' : ''}</p>
      ${t ? `<div class="trip">${bullet(t.line)}${t.walk} min walk to ${esc(t.s.name)}</div>${r.borough !== 'Manhattan' ? `<p>Ride ${t.ride} min to ${esc(t.to)} in Manhattan.</p>` : ''}` : ''}
      ${context.nearest(r)}<p class="note">Locations and travel times are approximate. Confirm availability, fees and lease terms with the source.</p>
      ${sourceLink(r)} <button class="locate" data-locate="${esc(r.id)}">${icon('map-pin')}Show on map</button>
      </div></section>`
      })
      .join('')}</div>`
  $('detail').showModal()
  $('detail').scrollTop = 0
}
document.addEventListener(
  'error',
  (e) => {
    if (e.target.matches?.('.photo img')) e.target.remove()
  },
  true,
)
document.addEventListener('click', (e) => {
  const saveBtn = e.target.closest('[data-save]')
  if (saveBtn) {
    const id = saveBtn.dataset.save
    saved.has(id) ? saved.delete(id) : saved.add(id)
    save('rentmap.hearts', [...saved])
    document
      .querySelectorAll('[data-save]')
      .forEach((b) => b.setAttribute('aria-pressed', saved.has(b.dataset.save)))
    if (onlySaved) render()
    updateCount()
    return
  }
  const loc = e.target.closest('[data-locate]')
  if (loc) {
    const r = items.find((x) => x.id === loc.dataset.locate)
    $('detail').close()
    if (!results.some((x) => x.id === r.id)) return
    if (getComputedStyle($('view')).display !== 'none' && !document.body.classList.contains('onmap'))
      $('view').click()
    context.closeRide()
    map.setView(ll(r), 16, { animate: false })
    return
  }
  const row = e.target.closest('article')
  if (row && !e.target.closest('a')) openDetails([results.find((x) => x.id === row.dataset.id)])
})
function updateCount() {
  $('count').textContent = onlySaved ? results.length : items.filter((r) => saved.has(r.id)).length
  $('saved').setAttribute('aria-pressed', onlySaved)
}
function render(refit = true) {
  filters()
  const now = today()
  const byPrice = (a, b) => a.price - b.price
  const travel = (r) => (r.borough !== 'Manhattan' ? r.route.ride + r.route.walk : 0)
  const order = {
    best: (a, b) => a.rank - b.rank || byPrice(a, b),
    price: byPrice,
    move: (a, b) => a.move.localeCompare(b.move) || byPrice(a, b),
    trip: (a, b) => travel(a) - travel(b) || byPrice(a, b),
  }
  const query = onlySaved
    ? { ...defaults, cap1: 5500, cap2: 5500, walk: 30, ride: 90, from: now, to: '2100-01-01' }
    : f
  results = items
    .filter((r) => !onlySaved || saved.has(r.id))
    .map((r) => match(r, query, now))
    .filter(Boolean)
    .sort(order[$('sort').value])
  updateCount()
  $('order').textContent = $('sort').selectedOptions[0].text
  $('total').textContent =
    results.length + (onlySaved ? ' saved' : '') + (results.length === 1 ? ' rental' : ' rentals')
  $('sources').innerHTML =
    Object.keys(feeds)
      .reverse()
      .map((name) => esc(name) + ' · <b>' + results.filter((r) => r.source === name).length + '</b>')
      .join('<span></span>') + icon('info')
  $('list').innerHTML =
    results.map(card).join('') ||
    `<div class="empty">${icon(onlySaved ? 'heart' : 'search')}<h2>${onlySaved ? 'No saved rentals' : 'No matches'}</h2><p>${onlySaved ? 'Use the heart on a rental to save it here.' : 'Try a wider date range or a longer subway ride.'}</p><button class="primary" id="clear">${onlySaved ? 'Show rentals' : 'Reset filters'}</button></div>`
  if ($('clear')) $('clear').onclick = () => $(onlySaved ? 'saved' : 'reset').click()
  for (const row of $('list').querySelectorAll('article')) {
    const r = results.find((x) => x.id === row.dataset.id)
    row.onmouseenter = () => highlight([r], true)
    row.onmouseleave = () => highlight([r], false)
  }
  $('list').scrollTop = 0
  if (document.body.classList.contains('onmap'))
    $('view').innerHTML = icon('list') + 'List (' + results.length + ')'
  if (refit) fit()
  draw()
}
const timestamp = (time) =>
  new Date(time).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/New_York',
  }) + ' ET'
function status() {
  const sources = Object.values(feeds)
  const latest = sources
    .map((s) => s.time)
    .filter(Boolean)
    .sort()
    .at(-1)
  const warning = sources.some(
    (s) => s.failed || s.errors || !s.time || Date.now() - Date.parse(s.time) > 36 * 3600000,
  )
  $('status').classList.toggle('warning', warning)
  $('stamp').textContent = warning ? 'Check scan status' : 'Updated ' + timestamp(latest)
}
$('status').onclick = () => {
  $('about').innerHTML = `<div class="info">${closeButton}<h2>Daily rental scan</h2>
  ${Object.entries(feeds)
    .map(([name, s]) => {
      const rows = items.filter((r) => r.source === name)
      const dates = rows.flatMap((r) => r.rates.map((t) => t.start)).sort()
      const extra =
        !onlySaved && !f.earlier
          ? rows.filter((r) => !match(r, f, today()) && match(r, { ...f, earlier: true }, today()))
              .length
          : 0
      return `<p><b>${esc(name)}</b> · ${results.filter((r) => r.source === name).length} of ${rows.length} shown<br>${s.time ? timestamp(s.time) : 'No data'}${s.failed ? ' · Refresh failed' : s.errors ? ' · Some pages unavailable' : ''}</p>
        ${dates.length && dates.at(-1) < f.from && !onlySaved ? `<p>The latest listed start is ${date(dates.at(-1), true)}.</p>` : ''}
        ${extra ? `<p>${extra} more meet your other filters but start earlier. Confirm a later start with the owner.</p>` : ''}`
    })
    .join('')}
  <button class="primary" id="editDate">Edit move-in dates</button>
  <p>GitHub checks public listings each day at 11:23 UTC. The scan covers a selection of one- and two-bedroom apartments up to $5,500. It can miss listings.</p>
  <p>Your browser saves your filters and applies them to each scan. Saved rentals can disappear when a source removes them.</p>
  <p>Zoom in to see more subway stops and grocery stores. OpenStreetMap supplies grocery locations. Map pins use buildings or nearby intersections. We estimate walk time from distance. Ride times use the <a href="https://www.mta.info/developers" target="_blank" rel="noopener">MTA schedule</a> for weekday mornings. They exclude waiting and service changes.</p>
  <a href="https://github.com/arjunr2/nyc-rentals/actions" target="_blank" rel="noopener">Scan history ${icon('arrow-up-right')}</a></div>`
  $('editDate').onclick = () => {
    $('about').close()
    document.querySelector('[data-section="3"]').click()
  }
  $('about').showModal()
  $('about').scrollTop = 0
}
$('sources').onclick = () => $('status').click()
async function get(name) {
  const response = await fetch(name + '.json', { cache: 'no-cache' })
  if (!response.ok) throw Error('No data')
  return response.json()
}
let lastDay
async function refresh() {
  try {
    const [data, subway] = await Promise.all([get('rentals'), get('stations')])
    if (JSON.stringify(data) === JSON.stringify(feeds) && lastDay === today()) {
      status()
      return
    }
    lastDay = today()
    feeds = data
    stations = subway.stations
    context.update(subway, await cityData)
    items = Object.entries(data).flatMap(([source, s]) =>
      s.items.map((r) => ({ ...r, source, routes: routes(r, stations) })),
    )
    status()
    render()
  } catch (err) {
    console.error(err)
    $('stamp').textContent = 'Refresh failed'
    $('status').classList.add('warning')
    if (!items.length)
      $('list').innerHTML = '<p>Could not load rentals. Reload the page to try again.</p>'
  }
}
refresh()
setInterval(refresh, 30 * 60 * 1000)
