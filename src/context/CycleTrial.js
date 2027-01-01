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

import { pictureCheckOf } from './WristCamera.js'
import { readHold } from './GripPreconditions.js'
import { planFor } from './CarryPreconditions.js'
import { between, fallFrom, LEG } from '../robotics/cyclePath.js'
import { handOn } from './ArmPreconditions.js'

/**
 * @typedef {{kind: 'none', why: 'cannot_take', checks: string[], robot: string, tcp: string, target: string, width: null, index: number, cycle: {size: object, pick: object}, joints: number[]|null, place: import('./SupplySurvey.js').AskedPlace}} StillPlan
 *   A part that lies so that it cannot be taken (ADR-229): no cycle, but the part there and, where the arm gets that far, the pose it is stopped in
 * @typedef {import('../robotics/gripLoad.js').Slip & {fall: number}} PlayedSlip  `fall`: how far the part falls, mm; 0 = it was never lifted
 * @typedef {{kind: 'way', robot: string, tcp: string, target: string, width: number|null, seconds: number|null, paces: import('../robotics/cycleTiming.js').Pace[]|null, slip: PlayedSlip|null, cycle: import('../robotics/cyclePath.js').Cycle}
 *   |StillPlan|{kind: 'none', why: 'answers', checks: string[]}|{kind: 'none', why: 'no_straight', checks: string[]}|{kind: 'none', why: 'no_way'|'other_form'|'too_far', checks: string[]}} CyclePlan
 *   `width` — how far the jaw closes, mm; null = a cup; `seconds` — what the requirement on the cycle time comes to, null = none;
 *   `paces` — how long each leg takes at the speeds the robot is told, null = nobody asks for a time measured on the way, or something is missing for it (ADR-228);
 *   `slip` — where the part leaves the fingers, null = it does not, or nobody asks (ADR-228 D6);
 *   `checks` — the checks that stand in the way of a cycle
 */

/**
 * The checks a cycle is made of, or null: nothing here says where a part is put down.
 * `carry` — the check that asks the way between the two places, null = none; its own values are then the ones the cycle is planned with.
 * @param {ContextDoc} doc
 */
export function cycleAsked(doc) {
  const checks = (doc.acceptance ?? []).filter(c => c.predicate && typeof c.predicate === 'object')
  const isAbout = (/** @type {import('../types/context-doc').PredicateObject} */ { robot, target, place }) => (/** @type {import('../types/context-file').Check} */ c) => c.predicate.robot === robot && c.predicate.target === target && c.predicate.place === place
  const carries = checks.filter(c => c.predicate.kind === 'can_carry'), places = checks.filter(c => c.predicate.kind === 'can_place')
  const place = places[0] ?? null
  const carry = (place ? carries.find(isAbout(place.predicate)) : carries[0]) ?? null
  if (!place && !carry) return null
  const { robot } = (place ?? carry).predicate
  return { place, carry, picture: pictureCheckOf(doc, robot) }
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
 * @param {((cycle: import('../robotics/cyclePath.js').Cycle) => import('../robotics/cycleTiming.js').Pace[]|null)|null} [o.pacesOf]
 * @param {import('../robotics/gripLoad.js').Slip|null} [o.slip]  from the answer to whether the part stays in the hand
 * @returns {Generator<void, CyclePlan>}
 */
export function* planCycleFor({ asked, answerOf, predicateOf, layout, armOf, unseen, seconds, pacesOf = null, slip = null }) {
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
  const start = picture ? { poses: answerOf(picture).detail.poses, picture: true } : { poses: [read.arm.body.rest], picture: false }
  const { cycle, held, leastTurn } = yield* planFor(p, read, start)
  if (!cycle) return { kind: 'none', why: !held ? 'no_way' : leastTurn === null ? 'other_form' : 'too_far', checks: [said.ref] }
  const played = cycle.touch ? null : fallenFrom(cycle, slip, read)
  return { kind: 'way', robot: p.robot, tcp: read.r.tcpRef, target: p.target, width: read.isCup ? null : cycle.width, seconds, paces: pacesOf?.(cycle) ?? null, slip: played, cycle }
}

/** The slip with how far the part falls from there. @param {import('../robotics/cyclePath.js').Cycle} cycle @param {import('../robotics/gripLoad.js').Slip|null|undefined} slip @param {any} read  of `readHold` @returns {PlayedSlip|null} */
export function fallenFrom(cycle, slip, { arm, r, obstacles }) {
  return slip ? { ...slip, fall: slip.phase === LEG.LIFT ? 0 : fallFrom(cycle, poseAt(cycle, slip), { body: arm.body, base: r.base, handLength: handOn(r, cycle.width).handLength, obstacles }) } : null
}

/** The arm at a share of one leg. */
function poseAt({ legs }, { phase, at }) {
  const { points } = legs.find(l => l.phase === phase), along = at * (points.length - 1), i = Math.min(points.length - 2, Math.floor(along))
  return between(points[i], points[i + 1], along - i)
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
