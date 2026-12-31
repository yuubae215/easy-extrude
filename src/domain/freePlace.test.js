import { test } from 'node:test'
import assert from 'node:assert/strict'
import { besideWhatHidesIt, clearSpot } from './freePlace.js'

const box = (min, max) => ({ min, max })
const CUBE = { name: 'Cube', box: box([-50, -50, 0], [50, 50, 100]) }
const PART = box([0, 0, 0], [60, 40, 30])

test('a part that would start inside a box is put beside it, at its own height', () => {
  assert.deepEqual(besideWhatHidesIt(PART, [CUBE]), { dx: 70, name: 'Cube' })
})

test('it goes past what stands beside that box as well', () => {
  const next = { name: 'Next', box: box([60, 0, 0], [160, 40, 40]) }
  assert.equal(besideWhatHidesIt(PART, [CUBE, next]).dx, 180)
})

test('a part that stands free, or touches a box with less than half of itself, stays where the file has it', () => {
  assert.equal(besideWhatHidesIt(box([60, 0, 0], [120, 40, 30]), [CUBE]), null)
  assert.equal(besideWhatHidesIt(box([40, 0, 0], [100, 40, 30]), [CUBE]), null)
  assert.equal(besideWhatHidesIt(PART, []), null)
})

test('a jig that is bigger than the box in it stays, and a flat sheet inside a box does not', () => {
  assert.equal(besideWhatHidesIt(box([-200, -200, 0], [200, 200, 150]), [CUBE]), null)
  assert.equal(besideWhatHidesIt(box([0, 0, 10], [40, 40, 10]), [CUBE]).dx, 70)
})

test('a new box stands clear of what is there, on the screen, and with nothing in front of it (#617)', () => {
  const wall = box([-500, -20, 0], [500, 20, 1000])
  const eye = [0, -2000, 500]
  const at = clearSpot({ size: 100, boxes: [wall], eye, inView: () => true, from: [0, 100] })
  assert.ok(at[1] + 50 < -20, `in front of the wall, not behind it: ${at}`)
  assert.deepEqual(clearSpot({ size: 100, boxes: [wall], eye, inView: ([x]) => x > 700, from: [0, 0] })[0] > 700, true)
  assert.equal(clearSpot({ size: 100, boxes: [wall], eye, inView: () => false, from: [0, 0] }), null)
  assert.equal(clearSpot({ size: 100, boxes: [], eye, inView: () => true, from: [0, 0] }), null, 'an empty scene: where it always stood')
})
