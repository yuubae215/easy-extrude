/**
 * CarryPreconditions — "does the part get from where it is taken to where it is put down without
 * touching anything" (`can_carry`, ADR-222).
 *
 * `can_place` asks the two ends and the straight way in and out of each. Between them the arm
 * turns, with the part in the hand: lifted too little, the part meets the wall of its own tray.
 * This asks that turn, by the plain move the cycle is played with (`robotics/cyclePath`), so a
 * cycle that plays to its end has a yes here. One that also has to come and go can stop earlier.
 *
 * A way right over the arm's back is nearly always free, and nobody wants it. `maxTurn` says how
 * far a joint may turn on the way, degrees; absent = any turn is taken, and the answer says how far.
 *
 * Not judged: the way to the part and back from where it is put down (the cycle plays them),
 * another way round, whether the part slips.
 *
 * Pure. As in `ArmPreconditions`, the arm's shape is handed in.
 *
 * @module context/CarryPreconditions
 */

import { judgeHolds, readHold } from './GripPreconditions.js'
import { MalformedSensingPredicate } from './SensingPreconditions.js'
import { partPutDown } from '../domain/putPlace.js'
import { handTipZ } from '../domain/robotHand.js'
import { between, LEG, planCycle, turnOf } from '../robotics/cyclePath.js'
import { standsInTheWay, waysToHold } from '../robotics/gripSurvey.js'

const DEG = Math.PI / 180

/**
 * The ways to take the part from here to there, as a check about holding asks it.
 * @param {object} p  a predicate with a `place` and a `preGraspDistance`
 * @param {Exclude<ReturnType<typeof readHold>, {blockedBy: string[]}>} read  `readHold(p, …)`
 * @param {{joints: number[], picture: boolean}|null} start  as in `planCycle`
 */
export function planFor(p, { target, r, arm, put, obstacles }, start) {
  const { size } = target
  const puts = put.turns.map(turn => partPutDown(put.pose, size, turn)).map(({ position, rotation }) => ({ center: position, rotation }))
    .filter(at => standsInTheWay({ ...at, size }, obstacles).length === 0)
  return planCycle({
    arm, base: r.base, tool: r.tool, handLength: handTipZ(r.hand), grips: waysToHold(r.hand, size, p.gripDepth ?? 0), puts, obstacles,
    part: { ref: p.target, center: target.center, rotation: target.rotation, size },
    clearance: p.clearance ?? 0, straight: p.preGraspDistance, start, maxTurn: p.maxTurn == null ? null : p.maxTurn * DEG,
  })
}

/**
 * @param {object} p  `{kind: 'can_carry', robot, target, place, gripDepth, preGraspDistance, maxTurn?, clearance?, peopleClearance?}`
 * @param {object|null|undefined} layout
 * @param {((modelId: string) => import('./ArmPreconditions.js').Arm)|null} armOf
 * @param {{enclosed: Array<{name: string, corners: object[]}>}} [more]  as in `judgeArmPredicate`
 * @returns {{blockedBy: string[]}|{pass: boolean, violations: object[], detail: object}}
 *   `detail.carry` is there when the part can be held at both ends; without it the answer is the one of the end that fails
 * @throws {MalformedSensingPredicate}
 */
export function judgeCarry(p, layout, armOf, { enclosed } = { enclosed: [] }) {
  if (p.maxTurn != null && !(Number.isFinite(p.maxTurn) && p.maxTurn > 0)) throw new MalformedSensingPredicate(`can_carry: maxTurn must be a number > 0 (degrees) — got ${JSON.stringify(p.maxTurn)}`)
  const read = readHold(p, layout, armOf, { enclosed })
  if (read.blockedBy) return read
  const { cycle, leastTurn } = run(planFor(p, read, null))
  if (leastTurn === null) return judgeHolds(p, layout, armOf, { enclosed })

  const about = { robot: p.robot, target: p.target, place: p.place }
  const detail = { ...read.said, carry: { maxTurn: p.maxTurn ?? null }, okAt: null }
  const turnIn = (/** @type {number} */ radians) => Math.round(radians / DEG)
  if (cycle === null) return { pass: false, violations: [{ kind: 'turns_too_far', ...about, turn: turnIn(leastTurn), maxTurn: p.maxTurn }], detail: { ...detail, ok: 0, example: null } }
  const { touch } = cycle, [over, there] = cycle.legs.find(l => l.phase === LEG.CARRY).points
  const example = { joints: between(over, there, touch?.at ?? 0.5), turn: turnIn(turnOf(over, there)), lean: cycle.lean }
  return { pass: touch === null, violations: touch ? [{ kind: 'touches_on_the_way', ...about, by: touch.by, part: touch.part }] : [], detail: { ...detail, ok: touch ? 0 : 1, example } }
}

function run(steps) {
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
  }
}
