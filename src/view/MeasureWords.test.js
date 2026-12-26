import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { axisLegs } from '../domain/measurement.js'
import { axisDifferenceText, manhattanText, readingText } from './MeasureWords.js'

test('the Manhattan distance is the sum of the three differences, whichever way they go', () => {
  const [a, b] = [{ x: 10, y: -20, z: 100 }, { x: -20, y: 20.5, z: 0 }]
  assert.equal(axisDifferenceText(a, b), 'X 30 · Y 40.5 · Z 100')
  assert.equal(manhattanText(a, b), 'Manhattan 170.5 mm')
  assert.equal(manhattanText(b, a), 'Manhattan 170.5 mm')
})

test('the way along the axes goes X, Y, Z from one point to the other, as long as the Manhattan distance', () => {
  const [a, b] = [new Vector3(10, -20, 100), new Vector3(-20, 20.5, 0)]
  const legs = axisLegs(a, b)
  assert.deepEqual(legs.map(l => l.axis), ['x', 'y', 'z'])
  assert.ok(legs[0].from.equals(a) && legs.at(-1).to.equals(b))
  legs.slice(1).forEach((l, i) => assert.ok(l.from.equals(legs[i].to)))
  assert.equal(legs.reduce((sum, l) => sum + l.from.distanceTo(l.to), 0), 170.5)
  // An axis with no difference has no leg; one axis alone is the straight line itself.
  assert.deepEqual(axisLegs(a, new Vector3(10, 0, 0)).map(l => l.axis), ['y', 'z'])
  assert.deepEqual(axisLegs(a, new Vector3(10, -20, 0)), [])
})

test('a round edge reads as on a drawing: a whole circle its diameter, an arc its radius', () => {
  const at = { state: 'value', p1: new Vector3(), p2: new Vector3(), reach: null }
  assert.equal(readingText({ ...at, value: 15, size: 'diameter' }), '⌀ 15 mm')
  assert.equal(readingText({ ...at, value: 5, size: 'radius' }), 'R 5 mm')
  assert.equal(readingText({ ...at, value: 5 }), '5 mm')
})
