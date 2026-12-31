/**
 * cannotMove: why the arm has no pose for a place, or none that goes on from the one it is in (ADR-255 D6). Pure.
 *
 * "The closed form gives nothing" is three different things to somebody who has to move the robot, a value or the part:
 *
 *   `far` / `near`  no joint angles at all put the hand there: stretched out the arm is too short, or folded up too long;
 *   `limit`         there are some, and a joint would be past the end of its range;
 *   `flips`         there are some, and none next to where the arm is: on a straight way it has come to a singularity, and would have
 *                   to turn the shoulder, the elbow or the wrist over in no time.
 *
 * At a place alone there is nothing to go on from, so there it is one of the first two.
 *
 * Units: mm; joint vectors in radians, flange targets as `inverseKinematics` takes them.
 *
 * @module robotics/cannotMove
 */
import { inverseKinematics, withinJointLimits, wrapAngle } from './urKinematics.js'
import { mToMM } from '../domain/worldUnits.js'

/** Between two steps of a straight way no joint turns more than this: more is another shape of the arm, rad. */
const LINE_MAX_TURN = 0.6
/** Where a straight way stops is told this exactly, as halvings of one of its steps. */
const STOP_HALVINGS = 5

export const NO_MOVE = Object.freeze({ FAR: 'far', NEAR: 'near', LIMIT: 'limit', FLIPS: 'flips' })

/**
 * @typedef {{why: 'far'|'near'|'limit'|'flips', short: number|null, joint: number|null}} NoMove
 *   `short`: how much is missing, mm, of the arm's length (`far`) or to fold up (`near`); `joint`: which one is past its range, from 0
 * @typedef {{x: number, y: number, z: number}} Vec3
 * @typedef {NoMove & {along: number|null, of: number|null, tip: Vec3, away: Vec3}} Stuck
 *   A way to hold a part, or a direction to come from, that the arm cannot do. `along`: how far of the straight way it gets, mm, null = it
 *   cannot be at its start; `of`: how long the way is, null = none is asked; `tip`: where the hand is at its start, world; `away`: the way it leaves
 * @param {{dh: object, jointLimits: {min: number, max: number}[]|null}} arm
 * @param {number[]} target  where the flange cannot be
 * @param {number[]|null} from  the pose it comes from, null = from none
 * @returns {NoMove}
 */
export function whyNoPose({ dh, jointLimits }, target, from = null) {
  /** @type {number[]} */
  const over = []
  const found = inverseKinematics(dh, target, by => over.push(mToMM(by)))
  if (found.length === 0) {
    const [least = null] = over.sort((a, b) => Math.abs(a) - Math.abs(b))
    return { why: least !== null && least > 0 ? NO_MOVE.FAR : NO_MOVE.NEAR, short: least === null ? null : Math.abs(least), joint: null }
  }
  const past = from === null ? found[0] : continueFrom(from, found, null)
  const joint = past?.findIndex((x, i) => jointLimits !== null && (x < jointLimits[i].min || x > jointLimits[i].max)) ?? -1
  return joint >= 0 ? { why: NO_MOVE.LIMIT, short: null, joint } : { why: NO_MOVE.FLIPS, short: null, joint: null }
}

/** The solution that carries on from `q` without the arm changing its shape, or null. */
export function continueFrom(q, solutions, limits) {
  const { next, turn } = nearestTo(q, solutions, limits)
  return turn <= LINE_MAX_TURN ? next : null
}

/** The solution the joints turn least to, each from where it stands. @returns {{next: number[]|null, turn: number}} */
function nearestTo(q, solutions, limits) {
  let best = null
  let bestTurn = Infinity
  for (const s of solutions) {
    const next = s.map((x, i) => q[i] + wrapAngle(x - q[i]))
    const turn = Math.max(...next.map((x, i) => Math.abs(x - q[i])))
    if (turn < bestTurn && withinJointLimits(next, limits)) { best = next; bestTurn = turn }
  }
  return { next: best, turn: bestTurn }
}

/**
 * Where a straight way stops, between a place the arm gets to and one it does not.
 * @param {{dh: object, jointLimits: {min: number, max: number}[]|null}} arm
 * @param {(back: number) => number[]} targetAt  the flange so far along the way
 * @param {number[]} pose  at `gets` @param {number} gets  mm along @param {number} fails  mm along
 * @returns {{pose: number[], stop: NoMove & {along: number}}}
 */
export function stopBetween(arm, targetAt, pose, gets, fails) {
  for (let i = 0; i < STOP_HALVINGS; i++) {
    const middle = (gets + fails) / 2, next = continueFrom(pose, inverseKinematics(arm.dh, targetAt(middle)), arm.jointLimits)
    if (next) { pose = next; gets = middle } else fails = middle
  }
  return { pose, stop: { ...whyNoPose(arm, targetAt(fails), pose), along: gets } }
}

/**
 * Of what a survey found, what the arm itself cannot do and came nearest to: the straight way it gets farthest along, or, where every one
 * it holds at all goes on or touches something, the most frequent reason it does not get there. null = the arm can do them all.
 * @param {{stopped: {joints: number[], stuck?: Stuck}[], unreached: {directions: number, stuck: Stuck}[]}} found
 * @returns {{stuck: Stuck, joints: number[]|null}|null}  `joints`: the pose it stops in, null = it has none
 */
export function nearestStuck({ stopped, unreached }) {
  const [onTheWay] = stopped.flatMap(s => (s.stuck ? [{ stuck: s.stuck, joints: s.joints }] : [])).sort((a, b) => b.stuck.along - a.stuck.along)
  return onTheWay ?? (unreached.length ? { stuck: unreached[0].stuck, joints: null } : null)
}
