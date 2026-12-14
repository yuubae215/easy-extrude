/**
 * faceSnapDelta — the face snap (ADR-185, Issue #477 S4). The snap and the
 * contact reading share one arithmetic, so the first test asks the round trip:
 * a snapped body is `touching` on exactly the face the snap named.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  faceSnapDelta, faceSnapCapture, observeContact, OBSERVED_CONTACT, FACE_SNAP_REACH_PX, FACE_SNAP_CAP_MM,
} from './arrangementGeometry.js'

const box = (center, size, extra = {}) => ({ center, size, ...extra })
const shelf = box({ x: 0, y: 0, z: 500 }, { x: 400, y: 300, z: 1000 })
const moved = (x, y = 0, z = 100, extra = {}) => box({ x, y, z }, { x: 100, y: 100, z: 200 }, extra)
const shift = (b, d) => ({ ...b, center: { x: b.center.x + d.x, y: b.center.y + d.y, z: b.center.z + d.z } })
const rotZ = (deg) => ({ x: 0, y: 0, z: Math.sin(deg * Math.PI / 360), w: Math.cos(deg * Math.PI / 360) })
// Where the gesture started: further out along the approach (the snap takes only
// faces the move approached — ADR-185 D2).
const from = (b, d) => ({ x: b.center.x + d.x, y: b.center.y + d.y, z: b.center.z + d.z })
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≉ ${b}`)

test('within capture, the box is moved flat onto the +x face — and then reads touching on +x', () => {
  const s = moved(270)  // its -x side at 220, the shelf's +x face at 200: 20 mm apart
  const r = faceSnapDelta(s, [{ id: 'shelf', body: shelf }], { capture: 50, from: from(s, { x: 300, y: 0, z: 0 }) })
  assert.equal(r.partnerId, 'shelf')
  assert.equal(r.face, '+x')
  near(r.delta.x, -20); near(r.delta.y, 0); near(r.delta.z, 0)
  near(r.outward.x, 1)   // from the shelf toward the box
  const c = observeContact(shift(s, r.delta), shelf)
  assert.equal(c.contact, OBSERVED_CONTACT.TOUCHING)
  assert.deepEqual(c.faces, ['+x'])
})

test('a slight overlap from outside is pushed back to the face (-y side)', () => {
  const s = moved(0, -195)  // its +y side at -145, the shelf's -y face at -150: 5 mm in
  const r = faceSnapDelta(s, [{ id: 'shelf', body: shelf }], { capture: 50, from: from(s, { x: 0, y: -300, z: 0 }) })
  assert.equal(r.face, '-y')
  near(r.delta.y, -5)
  assert.deepEqual(observeContact(shift(s, r.delta), shelf).faces, ['-y'])
})

test('beyond capture nothing snaps (0 is a state: null)', () => {
  assert.equal(faceSnapDelta(moved(301), [{ id: 'shelf', body: shelf }], { capture: 50, from: { x: 600, y: 0, z: 100 } }), null)
})

test('the top face is the stack assist\'s, not the snap\'s: a box above the shelf is not pulled down', () => {
  const s = moved(0, 0, 1120)  // 20 mm over the top, x/y overlapping
  assert.equal(faceSnapDelta(s, [{ id: 'shelf', body: shelf }], { capture: 50, from: from(s, { x: 0, y: 0, z: 300 }) }), null)
})

test('meeting only an edge (no overlap on the other side axis) does not snap', () => {
  const s = moved(270, 210)  // past the +x face AND past the +y face — a corner
  assert.equal(faceSnapDelta(s, [{ id: 'shelf', body: shelf }], { capture: 50, from: from(s, { x: 300, y: 300, z: 0 }) }), null)
})

test('a tilted box (axes not parallel) does not snap; a 90° turn is still parallel', () => {
  assert.equal(faceSnapDelta(moved(280, 0, 100, { rotation: rotZ(20) }), [{ id: 'shelf', body: shelf }], { capture: 50, from: { x: 600, y: 0, z: 100 } }), null)
  const r = faceSnapDelta(moved(270, 0, 100, { rotation: rotZ(90) }), [{ id: 'shelf', body: shelf }], { capture: 50, from: { x: 600, y: 0, z: 100 } })
  assert.equal(r.face, '+x')
})

test('a rotated partner: the face word is the partner\'s, the delta is along its world normal', () => {
  const turned = { ...shelf, rotation: rotZ(90) }  // its +x now faces world +y; its y half (150) is along world x
  const s = moved(0, 270, 100, { rotation: rotZ(90) })
  const r = faceSnapDelta(s, [{ id: 'shelf', body: turned }], { capture: 50, from: from(s, { x: 0, y: 300, z: 0 }) })
  assert.equal(r.face, '+x')
  near(r.delta.x, 0); near(r.delta.y, -20)
  assert.deepEqual(observeContact(shift(s, r.delta), turned).faces, ['+x'])
})

test('a thing inside a container is not pushed out through its wall (outer box only)', () => {
  const bin = box({ x: 0, y: 0, z: 150 }, { x: 400, y: 400, z: 300 }, { inner: { x: 380, y: 380, z: 290 } })
  const inside = moved(140, 0, 160)  // its +x side 10 mm inside the outer +x face
  assert.equal(faceSnapDelta(inside, [{ id: 'bin', body: bin }], { capture: 50, from: { x: 0, y: 0, z: 160 } }), null)
})

test('with an axis constraint only a face whose normal is that axis snaps', () => {
  const s = moved(270)
  const f = from(s, { x: 300, y: 0, z: 0 })
  assert.equal(faceSnapDelta(s, [{ id: 'shelf', body: shelf }], { capture: 50, from: f, along: { x: 0, y: 1, z: 0 } }), null)
  assert.equal(faceSnapDelta(s, [{ id: 'shelf', body: shelf }], { capture: 50, from: f, along: { x: -1, y: 0, z: 0 } }).face, '+x')
})

test('several approached faces: the smallest gap wins (ADR-185 D6)', () => {
  const s = moved(0)                                                          // x, y −50..50
  const left  = box({ x: -160, y: 0, z: 100 }, { x: 200, y: 200, z: 200 })   // its +x at −60: 10 mm
  const front = box({ x: 0, y: -165, z: 100 }, { x: 200, y: 200, z: 200 })   // its +y at −65: 15 mm
  const f = { x: 30, y: 30, z: 100 }   // came in diagonally: both gaps shrank
  assert.equal(faceSnapDelta(s, [{ id: 'a', body: front }, { id: 'b', body: left }], { capture: 50, from: f }).partnerId, 'b')
})

test('two faces in one plane (gaps within 1 mm): the one the box mostly faces wins, not the id (ADR-185 D6)', () => {
  // Two boxes side by side make one wall at x = −60; the moved box (y −50..50)
  // faces 80 mm of "z_big" (y −80..30 → overlap −50..30) and 20 mm of "a_small".
  const s = moved(0)
  const big   = box({ x: -160, y: -25, z: 100 }, { x: 200, y: 110, z: 200 })      // y −80..30, face at −60
  const small = box({ x: -160.4, y: 80, z: 100 }, { x: 200, y: 100, z: 200 })     // y 30..130, face at −60.4
  const r = faceSnapDelta(s, [{ id: 'a_small', body: small }, { id: 'z_big', body: big }], { capture: 50, from: { x: 30, y: 0, z: 100 } })
  assert.equal(r.partnerId, 'z_big')
  near(r.area, 80 * 200)
})

test('same plane and the same facing area: the partner id decides, as the last resort', () => {
  const s = moved(0)
  const lower = box({ x: -160, y: -50, z: 100 }, { x: 200, y: 100, z: 200 })   // y −100..0 → overlaps 50
  const upper = box({ x: -160, y: 50, z: 100 }, { x: 200, y: 100, z: 200 })    // y 0..100 → overlaps 50
  const f = { x: 30, y: 0, z: 100 }
  assert.equal(faceSnapDelta(s, [{ id: 'q', body: upper }, { id: 'c', body: lower }], { capture: 50, from: f }).partnerId, 'c')
})

test('only an approached face is taken: grabbing in reach without moving, or moving away, snaps nothing (ADR-185 D2)', () => {
  const s = moved(270)
  assert.equal(faceSnapDelta(s, [{ id: 'shelf', body: shelf }], { capture: 50, from: s.center }), null)
  assert.equal(faceSnapDelta(s, [{ id: 'shelf', body: shelf }], { capture: 50, from: { x: 250, y: 0, z: 100 } }), null)
})

test('`from` is required — "approached" has no meaning without where the move began (原則 #31)', () => {
  assert.throws(() => faceSnapDelta(moved(270), [{ id: 'shelf', body: shelf }], { capture: 50 }), TypeError)
})

test('the same request twice gives the same answer (a function of the request, 原則 #24)', () => {
  const s = moved(262.5)
  const a = faceSnapDelta(s, [{ id: 'shelf', body: shelf }], { capture: 50, from: { x: 500, y: 0, z: 100 } })
  const b = faceSnapDelta(s, [{ id: 'shelf', body: shelf }], { capture: 50, from: { x: 500, y: 0, z: 100 } })
  assert.deepEqual(a, b)
})

test('no capture, or a point body as partner, snaps nothing', () => {
  const f = { x: 600, y: 0, z: 100 }
  assert.equal(faceSnapDelta(moved(270), [{ id: 'shelf', body: shelf }], { capture: 0, from: f }), null)
  const point = box({ x: 220, y: 0, z: 0 }, { x: 0, y: 0, z: 0 })
  assert.equal(faceSnapDelta(moved(270), [{ id: 'base', body: point }], { capture: 50, from: f }), null)
  const pointSubject = box({ x: 210, y: 0, z: 100 }, { x: 0, y: 0, z: 0 })   // a robot base beside the shelf
  assert.equal(faceSnapDelta(pointSubject, [{ id: 'shelf', body: shelf }], { capture: 50, from: f }), null)
})

test('the reach is on screen, capped in the world (原則 #27)', () => {
  assert.equal(faceSnapCapture(0.5), FACE_SNAP_REACH_PX * 0.5)
  assert.equal(faceSnapCapture(100), FACE_SNAP_CAP_MM)
  assert.equal(faceSnapCapture(0), 0)
  assert.equal(faceSnapCapture(NaN), 0)
})
