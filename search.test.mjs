import test from 'node:test'
import assert from 'node:assert/strict'
import { defaults, match, routes } from './site/search.mjs'

const fixture = { name: 'W 58th Street', borough: 'Manhattan', beds: 1, routes: [] }
const rate = { start: '2027-06-01', min: 1, price: 3500 }
function search(r = {}, offer = {}, filters = {}) {
  return match(
    { ...fixture, ...r, rates: [{ ...rate, ...offer }] },
    { ...defaults, ...filters },
    '2026-12-20',
  )
}
test('Include both boundaries and use the correct cap', () => {
  assert.ok(search())
  assert.ok(search({ name: 'West 110th St', beds: 2 }, { price: 4200, start: '2027-08-01' }))
  assert.ok(!search({ name: 'West 111th St' }))
  assert.ok(!search({}, { price: 3501 }))
  assert.ok(!search({ beds: 2 }, { price: 4201 }))
  assert.ok(!search({}, { start: '2027-08-02' }))
})
test('Require a direct subway and apply both time limits', () => {
  const bk = { borough: 'Brooklyn', lat: 40.7, lon: -73.9 }
  const s = { ...bk, options: [{ line: 'A', ride: 25 }] }
  assert.ok(!search(bk))
  const r = { ...bk, routes: routes(bk, [s]) }
  assert.ok(search(r))
  assert.ok(!search(r, {}, { ride: 24 }))
  assert.ok(!search({ ...r, routes: [{ walk: 13, ride: 10 }] }))
})
test('Check lease duration and earlier availability', () => {
  assert.ok(!search({}, { end: '2027-06-30' }))
  assert.ok(search({}, { end: '2027-07-01' }))
  assert.ok(!search({}, { max: 6 }, { months: 12 }))
  assert.equal(search({}, { min: 12, max: 14 }).rank, 0)
  assert.ok(!search({}, { start: '2027-05-30' }))
  assert.ok(search({}, { start: '2027-05-30' }, { earlier: true }))
})
test('Use the summer price even when earlier availability is enabled', () => {
  const r = {
    ...fixture,
    rates: [
      { ...rate, start: '2027-01-01', price: 2000 },
      { ...rate, end: '2027-09-01' },
    ],
  }
  const result = match(r, { ...defaults, earlier: true }, '2026-12-20')
  assert.equal(result.price, 3500)
  assert.equal(result.max, 3)
})
test('Astoria uses Queens trains and an independent area filter', () => {
  const apt = { borough: 'Queens', lat: 40.76, lon: -73.92 }
  const station = { ...apt, options: [{ line: 'N', ride: 14 }] }
  const r = { ...apt, routes: routes(apt, [station]) }
  assert.ok(search(r, {}, { west: false, brooklyn: false }))
  assert.ok(!search(r, {}, { astoria: false }))
  assert.ok(!search(r, {}, { ride: 13 }))
  assert.equal(routes(apt, [{ ...station, borough: 'Brooklyn' }]).length, 0)
})
