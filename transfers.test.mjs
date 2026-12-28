import test from 'node:test'
import assert from 'node:assert/strict'
import { compareRides } from './site/rides.mjs'

const stops = new Map(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => [id, { id, complex: id }]))
function train(line, from, to, ...trips) {
  return {
    line,
    stops: [from, to],
    segments: [0],
    trains: {
      weekday: trips.map(([start, end]) => [start, start, end, end]),
    },
  }
}
function search(services, transfers, destination = 'g') {
  return compareRides({ services, transfers, tracks: [[]] }, stops, 'a', destination, [420, 600])
}

test('Include the transfer walk and wait, even if the connecting train leaves after the period', () => {
  const first = train('A', 'a', 'b', [590, 600])
  const second = train('F', 'c', 'g', [602, 608], [605, 615])
  const services = [first, second]
  const { fastest } = search(services, [['b', 'c', 180]])
  assert.equal(fastest.weekday.minutes, 25)
  assert.equal(fastest.weekday.legs[1].depart, 605)
  assert.equal(fastest.sunday, undefined)
  assert.equal(search(services, [['c', 'b', 180]]).fastest.weekday, undefined)
})
test('Allow at least a minute to change and account for a faster train overtaking a local', () => {
  const services = [
    train('A', 'a', 'b', [425, 435]),
    train('F', 'b', 'g', [435, 443], [436, 458], [439, 450]),
  ]
  const result = search(services, [['b', 'b', 0]])
  assert.equal(result.fastest.weekday.minutes, 25)
})
test('Keep all direct lines and show only connections that improve on simpler trips', () => {
  const services = [
    train('1', 'a', 'g', [420, 475]),
    train('2', 'a', 'g', [420, 480]),
    train('A', 'a', 'b', [420, 425]),
    train('B', 'b', 'g', [429, 460]),
    train('C', 'b', 'd', [428, 434]),
    train('D', 'e', 'g', [436, 440], [438, 450]),
  ]
  const links = [
    ['b', 'b', 120],
    ['d', 'e', 180],
  ]
  const { lines, fastest } = search(services, links)
  assert.deepEqual([...lines.keys()], ['1', '2', '1 transfer', '2 transfers'])
  assert.equal(lines.get('1 transfer').weekday.minutes, 40)
  assert.equal(fastest.weekday.minutes, 30)
  assert.deepEqual(
    fastest.weekday.legs.map((l) => l.line),
    ['A', 'C', 'D'],
  )
  services.push(train('3', 'a', 'g', [420, 450]))
  assert.deepEqual([...search(services, links).lines.keys()], ['3', '1', '2'])
})
test('Reject trips requiring three transfers', () => {
  const services = [
    train('A', 'a', 'b', [420, 425]),
    train('B', 'b', 'c', [430, 435]),
    train('C', 'c', 'd', [440, 445]),
    train('D', 'd', 'g', [450, 455]),
  ]
  const links = ['b', 'c', 'd'].map((id) => [id, id, 180])
  assert.equal(search(services, links, 'd').fastest.weekday.legs.length, 3)
  assert.equal(search(services, links).lines.size, 0)
})
