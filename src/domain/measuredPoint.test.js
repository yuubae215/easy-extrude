/** ADR-220 D9 — a measured point says what it is on, read from the thing it names. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { AnnotatedPoint } from './AnnotatedPoint.js'
import { CoordinateFrame } from './CoordinateFrame.js'
import { FrameOrigin } from './FrameOrigin.js'
import { MeasureLine } from './MeasureLine.js'
import { POINT_ON, measuredPoints, pointOn } from './measuredPoint.js'
import { MEASURE_KIND } from './measurement.js'
import { pointText } from '../view/MeasureWords.js'

const V = (x, y, z) => new Vector3(x, y, z)
const v = (p) => ({ position: p })
const round = (full) => ({ v0: v(V(5, 0, 0)), v1: v(V(5, 0, 0)), straight: false, round: { center: V(0, 0, 0), radius: 5, full, middle: V(-5, 0, 0) } })
const body = { vertices: [v(V(0, 0, 9))], edges: [{ v0: v(V(0, 0, 0)), v1: v(V(2, 0, 0)) }, round(true), round(false)], faces: [{ corners: [] }] }
const line = new MeasureLine('line', 'line', [v(V(0, 0, 0)), v(V(1, 0, 0))], [], null)
const marker = new AnnotatedPoint('marker', 'marker', [v(V(0, 0, 0))], null)
const robot = new FrameOrigin(new CoordinateFrame('robot', 'Robot', null, null), V(0, 0, 0), null)
const arm = new FrameOrigin(Object.assign(new CoordinateFrame('arm', 'Robot A', null, null), { robotRole: 'base' }), V(0, 0, 0), null, V(0, 0, 7))
const tcp = new FrameOrigin(Object.assign(new CoordinateFrame('tcp', 'Hand', 'arm', null), { robotRole: 'tcp' }), V(0, 0, 9), { name: 'Robot A' })
const own = new FrameOrigin(new CoordinateFrame('own', 'Origin', 'body', null), V(0, 0, 0), { name: 'Cube' })
const objectOf = (id) => ({ body, line, marker, robot, own, arm, tcp })[id]
const said = (objectId, type, index) => pointText(pointOn({ objectId, type, index }, V(0, 0, 5), objectOf))

test('each kind of point has its own words, and a centre says of which circle', () => {
  assert.equal(said('body', 'vertex', 0), 'Corner')
  assert.equal(said('body', 'edge', 0), 'Edge middle')
  assert.equal(said('body', 'edge', 1), 'Center · ⌀ 10 mm')
  assert.equal(said('body', 'edge', 2), 'Center · R 5 mm')
  assert.equal(said('body', 'face', 0), 'Face center')
  assert.equal(said('line', 'vertex', 1), 'Line point')
  assert.equal(said('marker', 'vertex', 0), 'Marker')
  assert.equal(said('robot', 'vertex', 0), 'Frame origin · Robot')
  assert.equal(said('arm', 'vertex', 0), 'Robot base · Robot A')
  assert.equal(said('arm', 'vertex', 1), 'Flange · Robot A')
  assert.equal(said('tcp', 'vertex', 0), 'TCP · Robot A', 'a tcp is called that, whatever its name')
  assert.deepEqual([arm.vertices.length, arm.withoutFlange().vertices.length, arm.withoutFlange().pointAt(0)], [2, 1, 'base'])
  assert.equal(said('own', 'vertex', 0), 'Frame origin · Cube')
  assert.equal(pointText(pointOn(null, V(1, 2, 0), objectOf)), 'Ground')
  assert.equal(said('deleted', 'vertex', 0), 'Free point')
  for (const on of Object.values(POINT_ON)) assert.ok(pointText({ on }), on)
})

test('a kept distance says it of both ends, a size and a gap of none', () => {
  const p1 = V(0, 0, 9), p2 = V(3, 3, 0)
  const ends = measuredPoints({ measures: { kind: MEASURE_KIND.DISTANCE, from: { objectId: 'body', type: 'vertex', index: 0 }, to: null }, p1, p2 }, objectOf)
  assert.deepEqual(ends, [{ at: p1, on: POINT_ON.CORNER }, { at: p2, on: POINT_ON.GROUND }])
  assert.deepEqual(measuredPoints({ measures: { kind: MEASURE_KIND.EDGE_LENGTH, edge: { objectId: 'body', type: 'edge', index: 0 } }, p1, p2 }, objectOf), [])
})
