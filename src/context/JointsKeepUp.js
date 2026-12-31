/**
 * JointsKeepUp: can the arm's joints do what the way asks of them (`joints_keep_up`, ADR-254)?
 *
 * `can_carry` finds the way and the program says how fast the hand goes on it. Whether the joints can
 * follow is a question of its own: the nearer the arm is to stretched out, the more a joint has to turn for
 * the same step of the hand, and past its limits a real controller stops. So a "no" here is a robot that may stop, not
 * one that is slower; the time of the cycle is not touched by it.
 *
 * How fast a joint may turn comes with the model of the arm. How fast it may speed up no data sheet of these arms
 * says, so it is asked for on the robot (`motion.jointAccelerationLimit`) and never filled in.
 *
 * Pure.
 *
 * @module context/JointsKeepUp
 */
import { readHold } from './GripPreconditions.js'
import { cycleOf, FOR_JOINTS, motionFor } from './CycleLoad.js'
import { TURNS } from '../robotics/cyclePath.js'
import { jointMoments, mostOfEach, nearlyStraight } from '../robotics/jointLoad.js'

/**
 * @typedef {import('../robotics/jointLoad.js').Most & {limit: number}} JointAsked  °/s or °/s²
 * @typedef {JointAsked & {joint: number, what: 'speed'|'acceleration', along: number|null, near: {joint: 'elbow'|'wrist', off: number}|null}} Tightest
 *   `joint` from 0; `along`: how far on the straight way, mm, null = a move between the poses; `near`: what of the arm is nearly straight there
 * @typedef {{joints: {speed: JointAsked, acceleration: JointAsked}[], tightest: Tightest}} JointRates
 */

/** How much of its limit is asked. */
export const shareOf = ({ value, limit }) => value / limit
/** Exactly at the limit keeps up; numbers that are computed miss it by a hair. */
const isOver = (asked) => shareOf(asked) > 1 + 1e-9

/**
 * @param {object} p  `{kind, robot, target, place, carry}`; `carry` is put there by `predicateForChecks`
 * @param {object|null|undefined} layout
 * @param {((modelId: string) => import('./ArmPreconditions.js').Arm)|null} armOf
 * @param {import('./ManyTrial.js').Answer|null} carried  the answer to `carry`
 * @returns {import('../types/one-of').OneOf<{blockedBy: string[], waitsForYes?: boolean}|{pass: boolean, violations: object[], detail: {rates: JointRates}}>}
 */
export function judgeJointsKeepUp(p, layout, armOf, carried) {
  if (!p.carry) return { blockedBy: ['the way the part goes: add “can carry” for the same part and place'] }
  const way = cycleOf(carried)
  if (way.blockedBy) return /** @type {any} */ (way)
  const read = /** @type {any} */ (readHold(p.carry, layout, armOf, { enclosed: [] }))
  if (read.blockedBy) return read
  const { motion, gaps } = motionFor(layout, p.robot, FOR_JOINTS), { dh, jointSpeedLimits } = read.arm
  if (!jointSpeedLimits) gaps.push(`how fast each joint of "${p.robot}" may turn: its model does not say it`)
  if (gaps.length) return { blockedBy: gaps }

  const { cycle } = way, most = /** @type {import('../domain/robotMotion.js').RobotMotion} */ (motion)
  const joints = mostOfEach(jointMoments({ cycle, dh, motion: most })).map(({ speed, acceleration }, j) => ({
    speed: { ...speed, limit: jointSpeedLimits[j] }, acceleration: { ...acceleration, limit: most.jointAccelerationLimit },
  }))
  const asked = joints.flatMap((of, joint) => /** @type {const} */ (['acceleration', 'speed']).map(what => ({ joint, what, ...of[what] })))
  const worst = asked.reduce((a, b) => (shareOf(b) > shareOf(a) + 1e-9 ? b : a)), straight = !(/** @type {readonly string[]} */ (TURNS)).includes(worst.phase)
  const tightest = { ...worst, along: straight ? worst.at * cycle.straight : null, near: straight ? nearlyStraight(worst.joints) : null }
  const over = asked.filter(isOver), pass = over.length === 0
  return {
    pass, detail: { rates: { joints, tightest } },
    violations: pass ? [] : [{ kind: 'joint_over_limit', robot: p.robot, target: p.target, place: p.place, joint: worst.joint + 1, what: worst.what, value: worst.value, limit: worst.limit, phase: worst.phase, joints: [...new Set(over.map(o => o.joint + 1))] }],
  }
}
