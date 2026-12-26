/**
 * CycleMotionMath — a planned cycle as a motion in time (ADR-221). Pure.
 *
 * The plan is the fact: which poses, which way between them, what is touched. The times are
 * the player's: each leg gets a share by how far the arm goes in it, and the shares fill the
 * seconds the requirement gives one cycle. No robot's speed is known here, and none is claimed.
 *
 * @module view/CycleMotionMath
 */
import { LEG } from '../robotics/cyclePath.js'
import { clamp01 } from './MotionMath.js'

/** Seconds for one cycle where no requirement says any. */
export const PLAIN_SECONDS = 8

/** How the shares are made: radians and steps of a line per share, and what a stop takes. */
const TURN_PER_SHARE = 1.6
const LINE_SHARE = 0.18
const STOP_SHARE = Object.freeze({ [LEG.PICTURE]: 0.5, [LEG.TAKE]: 0.4, [LEG.LET_GO]: 0.4 })
/** However short a move is, it is seen. */
const LEAST_MOVE = 0.4

/** Where the part is during a leg. */
export const PART_AT = Object.freeze({ PICK: 'pick', HAND: 'hand', PUT: 'put' })
const IN_HAND = Object.freeze([LEG.LIFT, LEG.CARRY, LEG.LOWER])
const PUT_DOWN = Object.freeze([LEG.LET_GO, LEG.LEAVE, LEG.BACK])

const turnOf = (a, b) => Math.max(...a.map((x, i) => Math.abs(b[i] - x)))

function shareOf({ phase, points }) {
  if (points.length === 1) return STOP_SHARE[phase]
  // Two points are a move with every joint in proportion; more are the steps of a straight line.
  return points.length === 2 && ![LEG.DOWN, LEG.LIFT, LEG.LOWER, LEG.LEAVE].includes(phase)
    ? Math.max(LEAST_MOVE, turnOf(points[0], points[1]) / TURN_PER_SHARE) : (points.length - 1) * LINE_SHARE
}

/**
 * @typedef {{phase: string, points: number[][], start: number, length: number}} TimedLeg  seconds
 * @typedef {{legs: TimedLeg[], seconds: number, end: number, touches: boolean}} CycleTimeline
 *   `end` — where the motion stops: `seconds`, or where something is touched
 */

/**
 * @param {import('../robotics/cyclePath.js').Cycle} cycle
 * @param {number|null} seconds
 * @returns {CycleTimeline}
 */
export function cycleTimeline(cycle, seconds) {
  const whole = seconds ?? PLAIN_SECONDS
  const shares = cycle.legs.map(shareOf)
  const sum = shares.reduce((a, b) => a + b, 0)
  let start = 0
  const legs = cycle.legs.map((leg, i) => {
    const length = shares[i] / sum * whole
    const timed = { ...leg, start, length }
    start += length
    return timed
  })
  const { touch } = cycle
  const end = touch ? legs[touch.leg].start + whenAt(touch.at) * legs[touch.leg].length : whole
  return { legs, seconds: whole, end, touches: touch !== null }
}

/** Each leg starts and stops gently, as an arm does. */
const eased = (/** @type {number} */ p) => (1 - Math.cos(Math.PI * clamp01(p))) / 2
/** The time at which `eased` has come this far. */
const whenAt = (/** @type {number} */ way) => Math.acos(1 - 2 * clamp01(way)) / Math.PI

/**
 * What is drawn at one moment.
 * @param {CycleTimeline} timeline
 * @param {number} at  seconds
 * @returns {{phase: string, joints: number[], partAt: string, grip: number}}  `grip` — how far the jaw has closed, 0–1
 */
export function cycleFrame(timeline, at) {
  const leg = timeline.legs.findLast(l => at >= l.start) ?? timeline.legs[0]
  const { phase, points } = leg
  const p = leg.length > 0 ? clamp01((at - leg.start) / leg.length) : 1
  const along = eased(p) * (points.length - 1), i = Math.min(points.length - 1, Math.floor(along)), next = points[Math.min(points.length - 1, i + 1)]
  return {
    phase,
    joints: points[i].map((x, k) => x + (next[k] - x) * (along - i)),
    partAt: IN_HAND.includes(phase) ? PART_AT.HAND : PUT_DOWN.includes(phase) ? PART_AT.PUT : PART_AT.PICK,
    grip: phase === LEG.TAKE ? eased(p) : phase === LEG.LET_GO ? 1 - eased(p) : IN_HAND.includes(phase) ? 1 : 0,
  }
}

/** Where the next leg begins after `at`, for one step at a time; from the end, the first one. */
export function nextLeg({ legs, end }, at) {
  if (at >= end - 1e-6) return 0
  return Math.min(end, legs.find(l => l.start > at + 1e-6)?.start ?? end)
}
