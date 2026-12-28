import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compareRides, directRides, plannerStations, stationLines } from './site/rides.mjs'

const stations = new Map(
  ['a', 'b', 'c', 'd', 'e'].map((id, i) => [id, { id, complex: [1, 2, 3, 4, 1][i] }]),
)
const schedule = {
  tracks: [
    [
      [1, 2],
      [3, 4],
    ],
    [
      [3, 4],
      [5, 6],
    ],
  ],
  services: [
    {
      line: 'L',
      stops: ['a', 'b', 'c'],
      segments: [0, 1],
      trains: {
        weekday: [
          [417, 420, 424, 425, 427, 430],
          [477, 480, 485, 486, 490, 491],
          [599, 600, 610, 611, 620, 621],
        ],
        saturday: [[440, 440, 446, 447, 451, 452]],
        sunday: [[470, 470, 478, 479, 484, 485]],
      },
    },
    { line: 'L', stops: ['b', 'd'], segments: [1], trains: { weekday: [[425, 425, 430, 430]] } },
    { line: 'M', stops: ['e', 'c'], segments: [0], trains: { weekday: [[430, 431, 436, 437]] } },
  ],
}
const morning = [420, 600]
const rides = (a, b) => directRides(schedule, stations, a, b, morning)
test('Use the origin departure and destination arrival, then round the median up', () => {
  const [result] = rides(1, 2)
  assert.equal(result.minutes, 5)
  assert.deepEqual(result.path, schedule.tracks[0])
  assert.deepEqual(
    result.stops.map((s) => s.id),
    ['a', 'b'],
  )
})
test('Only count trains that stop at both stations in the selected direction', () => {
  assert.deepEqual(rides(1, 4), [])
  assert.deepEqual(rides(3, 1), [])
  assert.deepEqual(rides(1, 1), [])
  assert.deepEqual([...stationLines(schedule, stations, 1, morning).keys()], ['b', 'c'])
})
test('Compare services at the same station complex and list the fastest first', () => {
  assert.deepEqual(
    rides(1, 3).map((r) => [r.line, r.minutes]),
    [
      ['M', 5],
      ['L', 9],
    ],
  )
  const midday = directRides(schedule, stations, 1, 3, [600, 960])
  assert.equal(midday.length, 1)
  assert.equal(midday[0].minutes, 20)
})

test('Compare the same departure window on weekdays, Saturdays and Sundays', () => {
  const days = ['weekday', 'saturday', 'sunday']
  const times = days.map((day) => directRides(schedule, stations, 1, 2, morning, day)[0].minutes)
  assert.deepEqual(times, [5, 6, 8])
  assert.deepEqual(directRides(schedule, stations, 1, 2, [420, 460], 'sunday'), [])
})
test('Omit weekday-only trains from weekend routes and destination markers', () => {
  for (const day of ['saturday', 'sunday']) {
    assert.deepEqual(directRides(schedule, stations, 2, 4, morning, day), [])
    assert.deepEqual([...stationLines(schedule, stations, 2, morning, day).keys()], ['c'])
    assert.deepEqual(
      directRides(schedule, stations, 1, 3, morning, day).map((r) => r.line),
      ['L'],
    )
  }
})

test('Only show starting lines with departures in the chosen period and day', () => {
  const starts = stationLines(schedule, stations, null, [420, 460], 'saturday')
  assert.deepEqual([...starts.keys()], ['a', 'b'])
  assert.deepEqual([...starts.get('a')], ['L'])
  assert.equal(stationLines(schedule, stations, null, [420, 460], 'sunday').size, 0)
})

test('Show every direct line including lines that only run on certain days', () => {
  const { lines, fastest } = compareRides(schedule, stations, 1, 3, morning)
  assert.deepEqual([...lines.keys()], ['M', 'L'])
  assert.equal(lines.get('M').weekday.minutes, 5)
  assert.equal(lines.get('M').saturday, undefined)
  assert.equal(lines.get('L').weekday.minutes, 9)
  assert.equal(lines.get('L').saturday.minutes, 11)
  assert.equal(lines.get('L').sunday.minutes, 14)
  assert.equal(fastest.weekday.line, 'M')
  assert.equal(fastest.saturday.line, 'L')
})

test('Nostrand Av to Penn Station uses the actual platform on both sides of Penn', () => {
  const load = (name) => JSON.parse(readFileSync(new URL('./site/' + name + '.json', import.meta.url)))
  const stops = plannerStations(load('stations').stations)
  const timetable = load('rides')
  const penn = stops.get('penn').complex
  for (const [id, platform, expected] of [
    ['A46', 'A28', ['A', 'C']],
    ['248', '128', ['3']],
  ]) {
    const origin = stops.get(id).complex
    const { lines } = compareRides(timetable, stops, origin, penn, morning)
    const reverse = compareRides(timetable, stops, penn, origin, morning)
    for (const train of expected) {
      assert.equal(lines.get(train).weekday.stops.at(-1).id, platform)
      assert.equal(reverse.lines.get(train).weekday.stops[0].id, platform)
    }
    for (const times of lines.values()) {
      for (const trip of Object.values(times)) {
        assert.equal(trip.stops[0].id, id)
        assert.equal(trip.stops.at(-1).id, platform)
      }
    }
  }
})
