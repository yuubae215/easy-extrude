/** ADR-208 — where a place to look at stands, and the rectangle that is judged and drawn. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isLookPlace, lookAreaIssues, poseOnFace, layoutWorldPose, lookRectangle } from './lookPlace.js'
import { rotateVec3 } from './rotateVec3.js'

const SIZE = { x: 80, y: 40, z: 60 }
const near = (a, b) => ['x', 'y', 'z'].every(k => Math.abs(a[k] - b[k]) < 1e-9)

test('only a frame that says so is a place; without a size it still is one', () => {
  assert.equal(isLookPlace({ type: 'CoordinateFrame', lookArea: {} }), true)
  assert.equal(isLookPlace({ type: 'CoordinateFrame' }), false)
  assert.equal(isLookPlace({ type: 'Solid', lookArea: {} }), false)
  assert.equal(isLookPlace(undefined), false)
  assert.deepEqual(lookAreaIssues({}), [])
  assert.deepEqual(lookAreaIssues({ size: [30, 20] }), [])
  for (const bad of [{ size: [30] }, { size: [30, 0] }, { size: ['30', 20] }, [], 'x']) assert.equal(lookAreaIssues(bad).length, 1, JSON.stringify(bad))
})

test('a touch on each of the six faces gives a frame on that face, looking out of it', () => {
  for (const axis of ['x', 'y', 'z']) for (const sign of [1, -1]) {
    const touch = { x: 3.4, y: -5.6, z: 7.2, [axis]: sign * SIZE[axis] / 2 }
    const { position, rotation } = poseOnFace(touch, SIZE)
    assert.equal(position[axis], sign * SIZE[axis] / 2)
    for (const other of ['x', 'y', 'z'].filter(a => a !== axis)) assert.equal(position[other], Math.round(touch[other]))
    assert.ok(near(rotateVec3({ x: 0, y: 0, z: 1 }, rotation), { x: 0, y: 0, z: 0, [axis]: sign }), `${sign}${axis}`)
    if (axis !== 'z') assert.ok(near(rotateVec3({ x: 0, y: 1, z: 0 }, rotation), { x: 0, y: 0, z: 1 }), 'Y is up on a side')
  }
})

test('the place turns and moves with what it hangs from; a parent with no written place stops it', () => {
  const half = Math.SQRT1_2
  const part = { ref: 'part', type: 'Solid', position: { x: 100, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: half, w: half } }
  const place = { ref: 'p', type: 'CoordinateFrame', parentRef: 'part', position: { x: 10, y: 0, z: 30 }, lookArea: { size: [20, 10] } }
  const { pose } = layoutWorldPose(new Map([['part', part], ['p', place]]), place)
  assert.ok(near(pose.position, { x: 100, y: 10, z: 30 }))
  const { corners, normal } = lookRectangle([20, 10], pose)
  // A quarter turn: the 20 mm side now runs along world Y.
  assert.ok(Math.abs(Math.max(...corners.map(c => c.y)) - 20) < 1e-9)
  assert.ok(Math.abs(Math.max(...corners.map(c => c.x)) - 105) < 1e-9)
  assert.ok(near(normal, { x: 0, y: 0, z: 1 }))
  assert.ok(Math.abs(Math.max(...lookRectangle([20, 10], pose, 5).corners.map(c => c.y)) - 25) < 1e-9)

  const waiting = { ...part, position: { $variable: 'v' } }
  assert.equal(layoutWorldPose(new Map([['part', waiting], ['p', place]]), place).stops, waiting)
  const loop = { ref: 'a', parentRef: 'a', position: { x: 0, y: 0, z: 0 } }
  assert.equal(layoutWorldPose(new Map([['a', loop]]), loop).stops, loop)
})
