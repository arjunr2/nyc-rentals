import test from 'node:test'
import assert from 'node:assert/strict'
import { directRides, destinations } from './site/rides.mjs'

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
      trains: [
        [417, 420, 424, 425, 427, 430],
        [477, 480, 485, 486, 490, 491],
        [599, 600, 610, 611, 620, 621],
      ],
    },
    { line: 'L', stops: ['b', 'd'], segments: [1], trains: [[425, 425, 430, 430]] },
    { line: 'M', stops: ['e', 'c'], segments: [0], trains: [[430, 431, 436, 437]] },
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
  assert.deepEqual([...destinations(schedule, stations, 1, morning).keys()], ['b', 'c'])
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
