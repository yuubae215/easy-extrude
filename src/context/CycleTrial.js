/**
 * CycleTrial — the cycle a document asks about, planned for one set of values (ADR-221).
 *
 * Which poses it joins is read from the checks: the first `can_place` says the robot, the part,
 * how it is held and where it goes; the first picture taken by a camera on that same robot is
 * where the cycle begins and ends. Without such a picture it begins at the arm's rest pose.
 *
 * It answers only for poses that say yes. A check that says no has its own reason, and there is
 * no cycle to play over it.
 *
 * Pure. As in `ArmPreconditions`, the arm's shape is handed in.
 *
 * @module context/CycleTrial
 */

import { asksWristCamera } from './WristCamera.js'
import { readHold } from './GripPreconditions.js'
import { partPutDown } from '../domain/putPlace.js'
import { handTipZ } from '../domain/robotHand.js'
import { planCycle } from '../robotics/cyclePath.js'
import { standsInTheWay, waysToHold } from '../robotics/gripSurvey.js'

/**
 * @typedef {{kind: 'way', robot: string, tcp: string, target: string, width: number|null, seconds: number|null, cycle: import('../robotics/cyclePath.js').Cycle}
 *   |{kind: 'none', why: 'answers', checks: string[]}|{kind: 'none', why: 'no_straight', checks: string[]}|{kind: 'none', why: 'no_way', checks: string[]}} CyclePlan
 *   `width` — how far the jaw closes, mm; null = a cup; `seconds` — what the requirement on the cycle time comes to, null = none;
 *   `checks` — the checks that stand in the way of a cycle
 */

/** The checks a cycle is made of, or null: nothing here says where a part is put down. @param {object} doc */
export function cycleAsked(doc) {
  const checks = (doc.acceptance ?? []).filter(c => c.predicate && typeof c.predicate === 'object')
  const place = checks.find(c => c.predicate.kind === 'can_place')
  if (!place) return null
  const layout = doc.specification?.layout, parentOf = ref => layout?.entities?.find(e => e.ref === ref)?.parentRef
  const picture = checks.find(c => asksWristCamera(c.predicate, layout) && parentOf(parentOf(c.predicate.camera)) === place.predicate.robot) ?? null
  return { place, picture }
}

/** The number of seconds a requirement gives one cycle, by the name both the catalogue and the templates use for it. */
export const isCycleTime = (requirement) => requirement.kpi?.unit === 's' && requirement.kpi.name.replace(/[\s_]/g, '').toLowerCase() === 'cycletime'

/**
 * @param {object} o
 * @param {{place: object, picture: object|null}} o.asked   `cycleAsked(doc)`
 * @param {(check: object) => import('./ManyTrial.js').Answer} o.answerOf  a check's answer with these values
 * @param {(check: object) => object} o.predicateOf         its predicate, the numbers in it
 * @param {object} o.layout                                 with these values in it
 * @param {(modelId: string) => import('./ArmPreconditions.js').Arm} o.armOf
 * @param {Array<{name: string, corners?: object[]}>} o.unseen  what only the screen shows
 * @param {number|null} o.seconds
 * @returns {Generator<void, CyclePlan>}
 */
export function* planCycleFor({ asked, answerOf, predicateOf, layout, armOf, unseen, seconds }) {
  const { place, picture } = asked
  const no = [picture, place].filter(c => c && answerOf(c).status !== 'pass').map(c => c.ref)
  if (no.length) return { kind: 'none', why: 'answers', checks: no }
  const p = predicateOf(place)
  if (p.preGraspDistance == null) return { kind: 'none', why: 'no_straight', checks: [place.ref] }

  const enclosed = unseen.flatMap(b => (b.corners?.length ? [{ name: b.name, corners: b.corners }] : []))
  const { target, r, arm, put, obstacles, isCup } = /** @type {any} */ (readHold(p, layout, armOf, { enclosed }))
  const { size } = target
  const puts = put.turns.map(turn => partPutDown(put.pose, size, turn)).map(({ position, rotation }) => ({ center: position, rotation }))
    .filter(at => standsInTheWay({ ...at, size }, obstacles).length === 0)
  const grips = waysToHold(r.hand, size, p.gripDepth ?? 0)
  const cycle = yield* planCycle({
    arm, base: r.base, tool: r.tool, handLength: handTipZ(r.hand), grips, puts, obstacles,
    part: { ref: p.target, center: target.center, rotation: target.rotation, size },
    clearance: p.clearance ?? 0, straight: p.preGraspDistance,
    start: picture ? { joints: answerOf(picture).detail.example.joints, picture: true } : { joints: arm.body.rest, picture: false },
  })
  if (!cycle) return { kind: 'none', why: 'no_way', checks: [place.ref] }
  return { kind: 'way', robot: p.robot, tcp: r.tcpRef, target: p.target, width: isCup ? null : cycle.width, seconds, cycle }
}
