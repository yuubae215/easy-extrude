/**
 * CarryPreconditions — "does the part get from where it is taken to where it is put down without
 * touching anything" (`can_carry`, ADR-222), and does the arm come to it and go back so too (ADR-223).
 *
 * `can_place` asks the two ends and the straight way in and out of each. Between them the arm
 * turns, with the part in the hand: lifted too little, the part meets the wall of its own tray.
 * This asks that turn, by the plain move the cycle is played with (`robotics/cyclePath`).
 *
 * Where another check has a camera on the robot's wrist take a picture (`picture`, put there by
 * `predicateForChecks`), the ways from it and back to it are asked with it, from any pose that
 * takes it: the answer and the cycle are then one and the same. While that check has no yes, or
 * there is none, only the carrying is asked, and the answer says so.
 *
 * A way right over the arm's back is nearly always free, and nobody wants it: no move changes the
 * arm's form (ADR-224). Within its form a joint turns as far as the places ask, and the answer says
 * how far. `maxTurn` limits that as well, degrees, for whoever has such a limit.
 *
 * Not judged: a way from the rest pose, another way round, whether the part slips.
 *
 * Pure. As in `ArmPreconditions`, the arm's shape is handed in.
 *
 * @module context/CarryPreconditions
 */

import { judgeHolds, readHold } from './GripPreconditions.js'
import { judgeWristCamera } from './WristCamera.js'
import { undecidedVariableIn } from './LayoutReferences.js'
import { MalformedSensingPredicate } from './SensingPreconditions.js'
import { partPutDown } from '../domain/putPlace.js'
import { handTipZ } from '../domain/robotHand.js'
import { between, LEG, planCycle, turnOf } from '../robotics/cyclePath.js'
import { standsInTheWay, waysToHold } from '../robotics/gripSurvey.js'

const DEG = Math.PI / 180
/** The moves between the poses, where every joint turns in proportion. */
const MOVES = Object.freeze([LEG.TO_PART, LEG.CARRY, LEG.BACK])

/**
 * The ways to take the part from here to there, as a check about holding asks it.
 * @param {object} p  a predicate with a `place` and a `preGraspDistance`
 * @param {Exclude<ReturnType<typeof readHold>, {blockedBy: string[]}>} read  `readHold(p, …)`
 * @param {{poses: number[][], picture: boolean}|null} start  as in `planCycle`
 */
export function planFor(p, { target, r, arm, put, obstacles }, start) {
  const { size } = target
  const puts = put.turns.map(turn => partPutDown(put.pose, size, turn)).map(({ position, rotation }) => ({ center: position, rotation }))
    .filter(at => standsInTheWay({ ...at, size }, obstacles).length === 0)
  return planCycle({
    arm, base: r.base, tool: r.tool, handLength: handTipZ(r.hand), closedOn: r.closedOn, grips: waysToHold(r.hand, size, p.gripDepth ?? 0), puts, obstacles,
    part: { ref: p.target, center: target.center, rotation: target.rotation, size },
    clearance: p.clearance ?? 0, straight: p.preGraspDistance, start, maxTurn: p.maxTurn == null ? null : p.maxTurn * DEG,
  })
}

/**
 * @param {object} p  `{kind: 'can_carry', robot, target, place, gripDepth, preGraspDistance, maxTurn?, clearance?, peopleClearance?}`
 * @param {object|null|undefined} layout
 * @param {((modelId: string) => import('./ArmPreconditions.js').Arm)|null} armOf
 * @param {{enclosed: Array<{name: string, corners: object[]}>, poses?: number[][]|null}} [more]  as in `judgeArmPredicate`; `poses`: that take the picture, where they are known already
 * @returns {import('../types/one-of').OneOf<{blockedBy: string[]}|{pass: boolean, violations: object[], detail: object}>}
 *   `detail.carry` is there when the part can be held at both ends; without it the answer is the one of the end that fails.
 *   Its `cycle` is the one that is answered about, null = none turns so little
 * @throws {MalformedSensingPredicate}
 */
export function judgeCarry(p, layout, armOf, { enclosed, poses: known } = { enclosed: [] }) {
  if (p.maxTurn != null && !(Number.isFinite(p.maxTurn) && p.maxTurn > 0)) throw new MalformedSensingPredicate(`can_carry: maxTurn must be a number > 0 (degrees) — got ${JSON.stringify(p.maxTurn)}`)
  const read = readHold(p, layout, armOf, { enclosed })
  if (read.blockedBy) return /** @type {any} */ (read)
  const poses = known === undefined ? picturePoses(p.picture, layout, armOf, enclosed) : known
  const { cycle, held, leastTurn } = run(planFor(p, /** @type {any} */ (read), poses && { poses, picture: true }))
  if (!held) return judgeHolds(p, layout, armOf, { enclosed })

  const about = { robot: p.robot, target: p.target, place: p.place }
  const detail = { ...read.said, carry: { maxTurn: p.maxTurn ?? null, from: poses ? p.picture.camera : null, cycle }, okAt: null }
  const turnIn = (/** @type {number} */ radians) => Math.round(radians / DEG)
  if (cycle === null && leastTurn === null) return { pass: false, violations: [{ kind: 'changes_form', ...about }], detail: { ...detail, ok: 0, example: null } }
  if (cycle === null) return { pass: false, violations: [{ kind: 'turns_too_far', ...about, turn: turnIn(leastTurn), maxTurn: p.maxTurn }], detail: { ...detail, ok: 0, example: null } }
  const { touch, legs } = cycle, moves = legs.filter(l => MOVES.includes(l.phase))
  const [from, to] = (touch ? legs[touch.leg] : legs.find(l => l.phase === LEG.CARRY)).points
  const example = { joints: between(from, to, touch?.at ?? 0.5), turn: turnIn(Math.max(...moves.map(m => turnOf(m.points[0], m.points[1])))), lean: cycle.lean, ...(read.r.closedOn ? { width: cycle.width } : {}) }
  return { pass: touch === null, violations: touch ? [{ kind: 'touches_on_the_way', ...about, phase: legs[touch.leg].phase, by: touch.by, part: touch.part }] : [], detail: { ...detail, ok: touch ? 0 : 1, example } }
}

/** Every pose that takes the picture, or null: none is asked for, or there is no yes to it. */
function picturePoses(picture, layout, armOf, enclosed) {
  if (!picture || undecidedVariableIn(picture)) return null
  try {
    const seen = judgeWristCamera(picture, layout, armOf, { enclosed })
    return seen.pass ? seen.detail.poses : null
  } catch (e) {
    if (e instanceof MalformedSensingPredicate) return null   // its own check says what is wrong with it
    throw e
  }
}

function run(steps) {
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
  }
}
