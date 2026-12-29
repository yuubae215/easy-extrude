/**
 * CycleMotionMath — a planned cycle as a motion in time (ADR-221). Pure.
 *
 * The plan is the fact: which poses, which way between them, what is touched. Where the robot
 * says how fast it is told to go, each leg lasts as long as that takes and starts and stops as a
 * robot does (`paces`, ADR-228). Where it does not, the times are the player's: each leg gets a
 * share by how far the arm goes in it, the shares fill the seconds the requirement gives one
 * cycle, and no robot's speed is claimed.
 *
 * @module view/CycleMotionMath
 */
import { LEG } from '../robotics/cyclePath.js'
import { timeAt, wayAfter } from '../robotics/cycleTiming.js'
import { clamp01 } from './MotionMath.js'

/** Metres per second squared. */
const GRAVITY = 9.80665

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
 * @typedef {{phase: string, points: number[][], start: number, length: number, ramp: number|null}} TimedLeg  seconds; `ramp` as in `Pace`, null = the player's own easing
 * @typedef {{legs: TimedLeg[], seconds: number, end: number, stops: boolean, slip: {at: number, phase: string, fall: number}|null}} CycleTimeline
 *   `end` — where the motion stops: `seconds`, where something is touched, or once the part has fallen; `slip` — when the part leaves the fingers, and how far it falls, mm
 */

/**
 * @param {import('../robotics/cyclePath.js').Cycle} cycle
 * @param {number|null} seconds
 * @param {import('../robotics/cycleTiming.js').Pace[]|null} [paces]  one for each leg
 * @param {import('../context/CycleTrial.js').PlayedSlip|null} [slip]
 * @returns {CycleTimeline}
 */
export function cycleTimeline(cycle, seconds, paces = null, slip = null) {
  const shares = paces ? paces.map(p => p.seconds) : cycle.legs.map(shareOf)
  const sum = shares.reduce((a, b) => a + b, 0)
  const whole = paces ? sum : seconds ?? PLAIN_SECONDS
  let start = 0
  const legs = cycle.legs.map((leg, i) => {
    const length = shares[i] / sum * whole
    const timed = { ...leg, start, length, ramp: paces?.[i].ramp ?? null }
    start += length
    return timed
  })
  const { touch } = cycle
  const momentOf = (leg, at) => leg.start + whenAt(at, leg.ramp) * leg.length
  if (slip) {
    const leg = legs.find(l => l.phase === slip.phase), at = momentOf(leg, slip.at)
    // Not lifted: the hand goes up without it. Dropped: the arm stands where it was, and the part falls.
    const end = slip.phase === LEG.LIFT ? leg.start + leg.length : at + Math.sqrt(2 * slip.fall / 1000 / GRAVITY)
    return { legs, seconds: Math.max(whole, end), end, stops: true, slip: { at, phase: slip.phase, fall: slip.fall } }
  }
  const end = touch ? momentOf(legs[touch.leg], touch.at) : whole
  return { legs, seconds: whole, end, stops: touch !== null, slip: null }
}

/** Each leg starts and stops gently, as an arm does; with a `ramp`, as this one is told to. */
const eased = (/** @type {number} */ p, /** @type {number|null} */ ramp = null) => (ramp ? wayAfter(clamp01(p), ramp) : (1 - Math.cos(Math.PI * clamp01(p))) / 2)
/** The time at which `eased` has come this far. */
const whenAt = (/** @type {number} */ way, /** @type {number|null} */ ramp) => (ramp ? timeAt(clamp01(way), ramp) : Math.acos(1 - 2 * clamp01(way)) / Math.PI)

/**
 * What is drawn at one moment.
 * @param {CycleTimeline} timeline
 * @param {number} now  seconds
 * @returns {{phase: string, joints: number[], partAt: string, grip: number, fallen: number}}  `grip` — how far the jaw has closed, 0–1; `fallen` — how far under the hand the part is, mm
 */
export function cycleFrame(timeline, now) {
  const { slip } = timeline, dropped = slip !== null && slip.phase !== LEG.LIFT && now > slip.at
  // Where the part was left behind the hand stops at the end of its lift, and does not begin the next leg.
  const left = slip !== null && slip.phase === LEG.LIFT
  const at = dropped ? slip.at : left ? Math.min(now, timeline.end - 1e-6) : now
  const leg = timeline.legs.findLast(l => at >= l.start) ?? timeline.legs[0]
  const { phase, points } = leg
  const p = leg.length > 0 ? clamp01((at - leg.start) / leg.length) : 1
  const along = eased(p, leg.ramp) * (points.length - 1), i = Math.min(points.length - 1, Math.floor(along)), next = points[Math.min(points.length - 1, i + 1)]
  return {
    phase,
    joints: points[i].map((x, k) => x + (next[k] - x) * (along - i)),
    partAt: left && phase === LEG.LIFT ? PART_AT.PICK : IN_HAND.includes(phase) ? PART_AT.HAND : PUT_DOWN.includes(phase) ? PART_AT.PUT : PART_AT.PICK,
    grip: phase === LEG.TAKE ? eased(p) : phase === LEG.LET_GO ? 1 - eased(p) : IN_HAND.includes(phase) ? 1 : 0,
    fallen: dropped ? Math.min(slip.fall, GRAVITY * (now - slip.at) ** 2 / 2 * 1000) : 0,
  }
}

/** Where the next leg begins after `at`, for one step at a time; from the end, the first one. */
export function nextLeg({ legs, end }, at) {
  if (at >= end - 1e-6) return 0
  return Math.min(end, legs.find(l => l.start > at + 1e-6)?.start ?? end)
}
