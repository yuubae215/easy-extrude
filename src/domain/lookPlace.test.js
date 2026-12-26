/** ADR-208 — where a place to look at stands, and the rectangle that is judged and drawn. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isLookPlace, lookAreaIssues, poseOnFace, faceTowards, rectOnFace, layoutWorldPose, lookRectangle } from './lookPlace.js'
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

test('a stroke on each of the six faces gives the rectangle between its ends, on that face', () => {
  for (const axis of ['x', 'y', 'z']) for (const sign of [1, -1]) {
    const flat = ['x', 'y', 'z'].filter(a => a !== axis)
    const from = { x: -10, y: -8, z: -12, [axis]: sign * SIZE[axis] / 2 }
    // The far end is off the plane, as a ray that grazes it gives; the face still decides.
    const { pose, size } = rectOnFace(from, { x: 6.4, y: 9.2, z: 5.1, [axis]: sign * SIZE[axis] / 2 + 3 }, SIZE)
    const { corners } = lookRectangle(size, pose)
    for (const a of flat) {
      const at = corners.map(c => c[a])
      assert.ok(Math.abs(Math.min(...at) - from[a]) < 1e-9 && Math.abs(Math.max(...at) - { x: 6, y: 9, z: 5 }[a]) < 1e-9, `${sign}${axis}: ${a}`)
    }
    assert.ok(corners.every(c => Math.abs(c[axis] - sign * SIZE[axis] / 2) < 1e-9))
  }
})

test('a stroke over the edge ends at the edge; a line has a side of 0', () => {
  const start = { x: 30, y: 0, z: 30 }
  assert.deepEqual(rectOnFace(start, { x: 500, y: 15, z: 30 }, SIZE).size, [10, 15])
  assert.deepEqual(rectOnFace(start, { x: 10, y: 0.3, z: 30 }, SIZE).size, [20, 0])
})

test('the face towards a point is the one it stands most outside of', () => {
  const out = p => rotateVec3({ x: 0, y: 0, z: 1 }, faceTowards(p, SIZE))
  assert.ok(near(out({ x: 60, y: 0, z: 300 }), { x: 0, y: 0, z: 1 }))
  assert.ok(near(out({ x: 60, y: -300, z: 100 }), { x: 0, y: -1, z: 0 }))
  // 45 mm out along x is only 5 mm outside; 40 along y is 20.
  assert.ok(near(out({ x: 45, y: 40, z: 0 }), { x: 0, y: 1, z: 0 }))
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
