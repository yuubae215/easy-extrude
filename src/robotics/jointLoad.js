/**
 * jointLoad: how fast each joint of the arm has to turn, and to speed up, on every leg of a cycle (ADR-255). Pure.
 *
 * On a move from pose to pose every joint keeps its share of the one that turns most. On a straight way the hand
 * is told how fast it goes, and the joints follow: with the pose turned by J (the geometric Jacobian) and the
 * way `s` along the unit direction `d`,
 *
 *     q'(s) = J(q)⁻¹ · [d; 0]        turned per millimetre of the way
 *     q̇ = q' · ṡ        q̈ = q'' · ṡ² + q' · s̈
 *
 * q' grows without bound where the arm stretches out or the wrist lines up, so a hand that speeds up gently can
 * ask more of a joint than it can do. The hand speeds up evenly, goes evenly and slows down evenly
 * (`paceOf`), and is asked every few millimetres, and on both sides of where that changes.
 *
 * Not in it: what torque that takes, the rounding of a jerk-limited ramp (which asks more of a joint, not less), blends between moves.
 *
 * Units: mm, seconds, degrees; joint vectors in radians.
 *
 * @module robotics/jointLoad
 */

import { forwardKinematicsChain, UR_JOINT_COUNT } from './urKinematics.js'
import { LEG, TURNS, between } from './cyclePath.js'
import { mmToM } from '../domain/worldUnits.js'

const DEG = Math.PI / 180
/** The straight ways, and whether the hand goes the way it points (+1) or is drawn back (−1). */
const STRAIGHT = Object.freeze({ [LEG.DOWN]: 1, [LEG.LIFT]: -1, [LEG.LOWER]: 1, [LEG.LEAVE]: -1 })
/** How finely a straight way is looked at, mm; and how far to each side of a place it is followed to see the joints speed up. */
const STEP = 4
const NEAR = 0.05

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** Solves A·x = b, rows of A with b as the last column; null = the arm cannot go that way from there. */
function solved(rows) {
  const n = rows.length
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[p][c])) p = r
    if (Math.abs(rows[p][c]) < 1e-9) return null
    ;[rows[c], rows[p]] = [rows[p], rows[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = rows[r][c] / rows[c][c]
      if (f !== 0) for (let k = c; k <= n; k++) rows[r][k] -= f * rows[c][k]
    }
  }
  return rows.map((row, i) => row[n] / row[i])
}

/**
 * How far each joint turns for one millimetre of the hand along the way it points, without turning: radians per mm.
 * @param {object} dh @param {number[]} joints @returns {number[]|null}  null = exactly where the arm loses that way
 */
export function turnPerMm(dh, joints) {
  const chain = forwardKinematicsChain(dh, joints), end = chain[UR_JOINT_COUNT], tip = [end[3], end[7], end[11]]
  const columns = joints.map((_, i) => {
    const m = chain[i], axis = [m[2], m[6], m[10]]
    return [...cross(axis, [tip[0] - m[3], tip[1] - m[7], tip[2] - m[11]]), ...axis]
  })
  const goes = [end[2], end[6], end[10], 0, 0, 0]
  return solved(goes.map((g, row) => [...columns.map(c => c[row]), g * mmToM(1)]))
}

/** The pose `t` of the way from `a` to `b`, which are `mm` apart on a straight way and turn there as `da` and `db` say. */
const onCurve = (a, b, da, db, mm, t) => a.map((x, i) => {
  const s = 1 - t
  return s * s * (1 + 2 * t) * x + t * t * (3 - 2 * t) * b[i] + mm * (s * s * t * da[i] - t * t * s * db[i])
})

/**
 * @typedef {{phase: string, leg: number, at: number, joints: number[], speed: number[], acceleration: number[]}} JointMoment
 *   `at` how far along the leg, 0–1; of each joint, °/s and °/s², no sign
 * @param {object} o
 * @param {import('./cyclePath.js').Cycle} o.cycle
 * @param {object} o.dh  of the arm
 * @param {Pick<import('../domain/robotMotion.js').RobotMotion, 'jointSpeed'|'jointAcceleration'|'lineSpeed'|'lineAcceleration'>} o.motion
 * @returns {JointMoment[]}  Infinity where a joint would have to turn at once
 */
export function jointMoments({ cycle, dh, motion }) {
  return cycle.legs.flatMap(({ phase, points }, leg) => {
    if (/** @type {readonly string[]} */ (TURNS).includes(phase)) return turnMoments(points, motion).map(m => ({ phase, leg, ...m }))
    return phase in STRAIGHT && points.length > 1 ? lineMoments(points, cycle.straight, STRAIGHT[phase], dh, motion).map(m => ({ phase, leg, ...m })) : []
  })
}

function turnMoments(/** @type {number[][]} */ [from, to], { jointSpeed, jointAcceleration }) {
  const turns = from.map((x, i) => Math.abs(to[i] - x) / DEG), most = Math.max(...turns)
  if (most === 0) return []
  const top = Math.min(jointSpeed, Math.sqrt(jointAcceleration * most))
  const none = turns.map(() => 0)
  return [
    { at: 0, joints: from, speed: none, acceleration: turns.map(t => t / most * jointAcceleration) },
    { at: 0.5, joints: between(from, to, 0.5), speed: turns.map(t => t / most * top), acceleration: none },
  ]
}

function lineMoments(points, length, goes, dh, { lineSpeed, lineAcceleration }) {
  const pieces = points.length - 1, piece = length / pieces
  const slope = (/** @type {number[]} */ q) => turnPerMm(dh, q)?.map(x => x * goes) ?? null
  const slopes = points.map(slope)
  const poseAt = (/** @type {number} */ s) => {
    const k = Math.min(pieces - 1, Math.floor(s / piece)), [da, db] = [slopes[k], slopes[k + 1]], t = s / piece - k
    return da && db ? onCurve(points[k], points[k + 1], da, db, piece, t) : between(points[k], points[k + 1], t)
  }
  const ramp = Math.min(length / 2, lineSpeed ** 2 / (2 * lineAcceleration))
  const asked = (/** @type {number} */ s, /** @type {number} */ speeding) => {
    const joints = poseAt(s), here = slope(joints), v2 = Math.min(lineSpeed ** 2, 2 * lineAcceleration * Math.min(s, length - s))
    const ahead = here && slope(joints.map((q, i) => q + here[i] * NEAR)), behind = here && slope(joints.map((q, i) => q - here[i] * NEAR))
    if (!ahead || !behind) return { at: s / length, joints, speed: joints.map(() => Infinity), acceleration: joints.map(() => Infinity) }
    return { at: s / length, joints, speed: here.map(x => Math.abs(x) * Math.sqrt(v2) / DEG),
      acceleration: here.map((x, i) => Math.abs((ahead[i] - behind[i]) / (2 * NEAR) * v2 + x * speeding) / DEG) }
  }
  const steps = Math.ceil(length / STEP), moments = []
  for (let i = 0; i <= steps; i++) {
    const s = i / steps * length
    moments.push(asked(s, s < ramp ? lineAcceleration : s > length - ramp ? -lineAcceleration : 0))
  }
  // Where it stops speeding up it is the fastest and still speeding up; the same where it begins to slow down.
  moments.push(asked(ramp, lineAcceleration), asked(length - ramp, -lineAcceleration))
  return moments.sort((a, b) => a.at - b.at)
}

/**
 * The most each joint is asked for over the cycle, and where.
 * @typedef {{value: number, phase: string, leg: number, at: number, joints: number[]}} Most
 * @param {JointMoment[]} moments
 * @returns {{speed: Most, acceleration: Most}[]}  one for each joint
 */
export const mostOfEach = (moments) => moments[0].speed.map((_, j) => {
  const most = (/** @type {'speed'|'acceleration'} */ what) => {
    const { phase, leg, at, joints, [what]: values } = moments.reduce((a, b) => (b[what][j] > a[what][j] ? b : a))
    return { value: values[j], phase, leg, at, joints }
  }
  return { speed: most('speed'), acceleration: most('acceleration') }
})

/** Closer than this to stretched out, or to a lined-up wrist, the joints turn much more than the hand moves. */
const NEARLY = 20 * DEG
/**
 * What of the arm is nearly straight in this pose, and by how many degrees it is off; null = nothing.
 * @param {number[]} joints @returns {{joint: 'elbow'|'wrist', off: number}|null}
 */
export function nearlyStraight(joints) {
  const off = (/** @type {number} */ q) => Math.asin(Math.min(1, Math.abs(Math.sin(q))))
  const [elbow, wrist] = [off(joints[2]), off(joints[4])]
  if (Math.min(elbow, wrist) >= NEARLY) return null
  return elbow <= wrist ? { joint: 'elbow', off: elbow / DEG } : { joint: 'wrist', off: wrist / DEG }
}
