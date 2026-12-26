/**
 * CycleTrial — the cycle a document asks about, planned for one set of values (ADR-221).
 *
 * Which poses it joins is read from the checks: the first `can_place` says the robot, the part,
 * how it is held and where it goes, or the `can_carry` about the same (ADR-222); the first picture taken by a camera on that same robot is
 * where the cycle begins and ends. Without such a picture it begins at the arm's rest pose.
 *
 * It answers only for poses that say yes. A check that says no has its own reason, and there is
 * no cycle to play over it. A `can_carry` that says no is played up to what it touches.
 *
 * Pure. As in `ArmPreconditions`, the arm's shape is handed in.
 *
 * @module context/CycleTrial
 */

import { asksWristCamera } from './WristCamera.js'
import { readHold } from './GripPreconditions.js'
import { planFor } from './CarryPreconditions.js'

/**
 * @typedef {{kind: 'way', robot: string, tcp: string, target: string, width: number|null, seconds: number|null, cycle: import('../robotics/cyclePath.js').Cycle}
 *   |{kind: 'none', why: 'answers', checks: string[]}|{kind: 'none', why: 'no_straight', checks: string[]}|{kind: 'none', why: 'no_way'|'too_far', checks: string[]}} CyclePlan
 *   `width` — how far the jaw closes, mm; null = a cup; `seconds` — what the requirement on the cycle time comes to, null = none;
 *   `checks` — the checks that stand in the way of a cycle
 */

/**
 * The checks a cycle is made of, or null: nothing here says where a part is put down.
 * `carry` — the check that asks the way between the two places, null = none; its own values are then the ones the cycle is planned with.
 * @param {object} doc
 */
export function cycleAsked(doc) {
  const checks = (doc.acceptance ?? []).filter(c => c.predicate && typeof c.predicate === 'object')
  const isAbout = ({ robot, target, place }) => c => c.predicate.robot === robot && c.predicate.target === target && c.predicate.place === place
  const carries = checks.filter(c => c.predicate.kind === 'can_carry'), places = checks.filter(c => c.predicate.kind === 'can_place')
  const place = places[0] ?? null
  const carry = (place ? carries.find(isAbout(place.predicate)) : carries[0]) ?? null
  if (!place && !carry) return null
  const { robot } = (place ?? carry).predicate
  const layout = doc.specification?.layout, parentOf = ref => layout?.entities?.find(e => e.ref === ref)?.parentRef
  const picture = checks.find(c => asksWristCamera(c.predicate, layout) && parentOf(parentOf(c.predicate.camera)) === robot) ?? null
  return { place, carry, picture }
}

/** The number of seconds a requirement gives one cycle, by the name both the catalogue and the templates use for it. */
export const isCycleTime = (requirement) => requirement.kpi?.unit === 's' && requirement.kpi.name.replace(/[\s_]/g, '').toLowerCase() === 'cycletime'

/**
 * @param {object} o
 * @param {{place: object|null, carry: object|null, picture: object|null}} o.asked   `cycleAsked(doc)`
 * @param {(check: object) => import('./ManyTrial.js').Answer} o.answerOf  a check's answer with these values
 * @param {(check: object) => object} o.predicateOf         its predicate, the numbers in it
 * @param {object} o.layout                                 with these values in it
 * @param {(modelId: string) => import('./ArmPreconditions.js').Arm} o.armOf
 * @param {Array<{name: string, corners?: object[]}>} o.unseen  what only the screen shows
 * @param {number|null} o.seconds
 * @returns {Generator<void, CyclePlan>}
 */
export function* planCycleFor({ asked, answerOf, predicateOf, layout, armOf, unseen, seconds }) {
  const { place, carry, picture } = asked
  const no = [picture, place].filter(c => c && answerOf(c).status !== 'pass').map(c => c.ref)
  if (no.length) return { kind: 'none', why: 'answers', checks: no }
  // A "no" about the way across is what the cycle shows; one about an end has nothing to show.
  const across = carry && answerOf(carry)
  if (across && across.status !== 'pass' && !across.detail?.carry) return { kind: 'none', why: 'answers', checks: [carry.ref] }
  const said = carry ?? place, p = predicateOf(said)
  if (p.preGraspDistance == null) return { kind: 'none', why: 'no_straight', checks: [said.ref] }

  const enclosed = unseen.flatMap(b => (b.corners?.length ? [{ name: b.name, corners: b.corners }] : []))
  const read = /** @type {any} */ (readHold(p, layout, armOf, { enclosed }))
  const start = picture ? { joints: answerOf(picture).detail.example.joints, picture: true } : { joints: read.arm.body.rest, picture: false }
  const { cycle, leastTurn } = yield* planFor(p, read, start)
  if (!cycle) return { kind: 'none', why: leastTurn === null ? 'no_way' : 'too_far', checks: [said.ref] }
  return { kind: 'way', robot: p.robot, tcp: read.r.tcpRef, target: p.target, width: read.isCup ? null : cycle.width, seconds, cycle }
}
