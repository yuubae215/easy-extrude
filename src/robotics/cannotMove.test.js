import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { armFromUrdf } from '../context/ArmPreconditions.js'
import { NO_MOVE, stopBetween, whyNoPose } from './cannotMove.js'
import { canonicalKeyIn, QUOTIENT_TABLE } from '../context/SynonymQuotient.js'
import { noMoveShort, noMoveWords } from '../context/NoMoveWords.js'
import { forwardKinematics } from './urKinematics.js'

const arm = armFromUrdf('ur5e', readFileSync(new URL('../../public/robot/skeleton_arm.urdf', import.meta.url), 'utf8'))
/** The arm in front of itself, the hand down, the elbow bent this much. */
const pose = (/** @type {number} */ elbow) => [0, -1.2, elbow, -1.5, -Math.PI / 2, 0]
/** The flange moved, metres. */
const moved = (/** @type {number[]} */ t, /** @type {number[]} */ by) => t.map((v, i) => (i % 4 === 3 && i < 12 ? v + by[(i - 3) / 4] : v))
const DEG = Math.PI / 180

test('out of reach and too near are told apart, with how much is missing', () => {
  const there = forwardKinematics(arm.dh, pose(0.0001)), out = [there[3], there[7], there[11] - arm.dh.d1]
  const far = whyNoPose(arm, moved(there, out))
  assert.equal(far.why, NO_MOVE.FAR)
  assert.ok(far.short > 100, String(far.short))
  // The wrist inside the ring the shoulder's offset leaves.
  const near = whyNoPose(arm, [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, -1, arm.dh.d1, 0, 0, 0, 1])
  assert.equal(near.why, NO_MOVE.NEAR)
  assert.ok(near.short > 0)
})

test('a pose that is there but past the range of a joint names the joint', () => {
  const q = pose(1.5), target = forwardKinematics(arm.dh, q)
  const tight = { ...arm, jointLimits: arm.jointLimits.map((l, i) => (i === 3 ? { min: -0.01, max: 0.01 } : l)) }
  assert.deepEqual(whyNoPose(tight, target, q), { why: NO_MOVE.LIMIT, short: null, joint: 3 })
  assert.equal(whyNoPose(tight, target).why, NO_MOVE.LIMIT)
})

test('poses, but none next to the one the arm comes from: a singularity', () => {
  const q = pose(1.5), other = q.map((x, i) => (i === 0 ? x + 2 : x))
  assert.deepEqual(whyNoPose(arm, forwardKinematics(arm.dh, q), other), { why: NO_MOVE.FLIPS, short: null, joint: null })
})

test('a straight way that leaves the reach stops within a millimetre of where the arm is stretched out', () => {
  const q = pose(20 * DEG), start = forwardKinematics(arm.dh, q), out = Math.hypot(start[3], start[11] - arm.dh.d1), way = [start[3] / out, 0, (start[11] - arm.dh.d1) / out]
  const at = (/** @type {number} */ mm) => moved(start, way.map(w => w * mm / 1000))
  const { pose: last, stop } = stopBetween(arm, at, q, 0, 20)
  assert.equal(stop.why, NO_MOVE.FAR)
  assert.ok(stop.short < 1, `${stop.short} mm past it`)
  assert.ok(Math.abs(last[2]) < 8 * DEG, `the elbow is ${last[2] / DEG}° from straight`)
  assert.ok(stop.along > 0 && stop.along < 20)
})

test('every reason has a word in the dictionary, and one for the start and one for the way', () => {
  assert.deepEqual(QUOTIENT_TABLE.filter(e => e.cat === 'cannotMove').map(e => e.key).sort(), Object.values(NO_MOVE).sort())
  assert.equal(canonicalKeyIn('特異点を跨ぐ', 'cannotMove'), NO_MOVE.FLIPS)
  const stuck = { short: 12, joint: 3, of: 200, tip: { x: 0, y: 0, z: 0 }, away: { x: 0, y: 0, z: 1 } }
  for (const why of Object.values(NO_MOVE)) for (const [say, far] of /** @type {const} */ ([[noMoveWords, /80 mm of the 200 mm/], [noMoveShort, /80 mm from the part/]])) {
    assert.match(say({ ...stuck, why, along: 80 }), far)
    // With no pose to come from there is none it would have to flip out of.
    if (why === NO_MOVE.FLIPS) assert.throws(() => say({ ...stuck, why, along: null }), /undeclared/)
    else assert.ok(say({ ...stuck, why, along: null }))
  }
})
