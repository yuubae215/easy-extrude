import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  swingArcPicture, swingArcSignature, ARC_RADIUS_FRACTION, ARC_SEGMENTS_PER_HALF_TURN, SWING_ARC_CUE,
} from './SwingArcMath.js'
import { swingAngleDeg } from '../domain/throughputEstimate.js'
import { SELECTION_CUE, cueLevel, retargetCue, CUE_REST } from './CueFollowMath.js'

const ORIGIN = { position: { x: 0, y: 0, z: 0 }, quaternion: null }
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`)
const closeP = (p, q, eps = 1e-6) => p.forEach((v, i) => close(v, q[i], eps))

test('the arc says the angle the estimate reads — same function, same number', () => {
  const from = { x: 1000, y: 0, z: 400 }, to = { x: 0, y: 800, z: 200 }
  const pic = swingArcPicture(ORIGIN, from, to)
  close(pic.swingDeg, swingAngleDeg(ORIGIN, from, to))
  close(pic.sweepDeg, 90)
  assert.equal(pic.caption, 'swing 90°')
})

test('the arc runs from the from-azimuth to the to-azimuth at a share of the nearer radius', () => {
  const pic = swingArcPicture(ORIGIN, { x: 1000, y: 0, z: 0 }, { x: 0, y: 800, z: 0 })
  const r = ARC_RADIUS_FRACTION * 800
  closeP(pic.arc[0], [r, 0, 0])
  closeP(pic.arc[pic.arc.length - 1], [0, r, 0])
  // Spokes reach each end's own radius — a difference of radii shows (D3).
  closeP(pic.spokes[0][1], [1000, 0, 0])
  closeP(pic.spokes[1][1], [0, 800, 0])
  assert.equal(pic.arc.length, ARC_SEGMENTS_PER_HALF_TURN / 2 + 1)
})

test('the short way round, signed: across ±180° the arc does not go the long way', () => {
  const pic = swingArcPicture(ORIGIN, { x: -1000, y: 10, z: 0 }, { x: -1000, y: -10, z: 0 })
  assert.ok(Math.abs(pic.sweepDeg) < 2)
  assert.equal(pic.arc.length, 3)   // at least 2 segments
  const cw = swingArcPicture(ORIGIN, { x: 0, y: 1000, z: 0 }, { x: 1000, y: 0, z: 0 })
  close(cw.sweepDeg, -90)
})

test('the plane is the base\'s: a base turned and raised turns and raises the picture', () => {
  const s = Math.SQRT1_2
  const base = { position: { x: 100, y: 200, z: 700 }, quaternion: { x: 0, y: 0, z: s, w: s } } // +90° about Z
  const pic = swingArcPicture(base, { x: 100, y: 1200, z: 0 }, { x: -900, y: 200, z: 0 })
  close(pic.sweepDeg, 90)
  closeP(pic.center, [100, 200, 700])
  closeP(pic.spokes[0][1], [100, 1200, 700])   // on the base plane, at the end's azimuth
})

test('no angle → no arc (an end on the axis, an end that is gone) — never a default one', () => {
  assert.equal(swingArcPicture(ORIGIN, { x: 0, y: 0, z: 500 }, { x: 1000, y: 0, z: 0 }), null)
  assert.equal(swingArcPicture(ORIGIN, null, { x: 1000, y: 0, z: 0 }), null)
  assert.equal(swingArcPicture(ORIGIN, { x: 1000, y: 0, z: 0 }, null), null)
  assert.equal(swingArcPicture(null, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }), null)
})

test('the signature moves with an end and stays put otherwise', () => {
  const a = swingArcPicture(ORIGIN, { x: 1000, y: 0, z: 0 }, { x: 0, y: 800, z: 0 })
  const b = swingArcPicture(ORIGIN, { x: 1000, y: 0, z: 0 }, { x: 0, y: 800, z: 0 })
  const c = swingArcPicture(ORIGIN, { x: 1000, y: 0, z: 0 }, { x: -10, y: 800, z: 0 })
  assert.equal(swingArcSignature(a), swingArcSignature(b))
  assert.notEqual(swingArcSignature(a), swingArcSignature(c))
  assert.equal(swingArcSignature(null), '-')
})

test('Tier F motion: the arc rides the selection cue; reduced motion lands at once', () => {
  assert.equal(SWING_ARC_CUE, SELECTION_CUE)
  const seg = retargetCue(10, CUE_REST, 1, SWING_ARC_CUE, false)
  assert.ok(cueLevel(10.01, seg, SWING_ARC_CUE, false) < 1)
  assert.equal(cueLevel(10.01, seg, SWING_ARC_CUE, true), 1)
  assert.equal(cueLevel(10 + SWING_ARC_CUE.rise.duration, seg, SWING_ARC_CUE, false), 1)
})
