/**
 * GripPreconditions — "can this robot take hold of it" and "can it put it down there
 * without letting go", each asked of ONE pose (ADR-214).
 *
 * `hand_fits` asks the stroke, `collision_free` asks a pose with the tool point ON the part.
 * Both can say yes while the hand, let down far enough to hold, meets the wall of a tray.
 * These two ask it all together:
 *
 *   can_grip  — some way to hold the part (`robotics/gripSurvey`) that fits the stroke, has the
 *               fingers `gripDepth` deep, is reached, and touches nothing; with a
 *               `preGraspDistance` also over that far straight in and out.
 *   can_place — `can_grip`, and then one of the SAME ways to hold does as much where the part
 *               is put down: a frame that carries `putPlace` (`domain/putPlace`), in its own
 *               direction or one of the `turns` it accepts.
 *
 * A hand whose shape is not declared, or no `gripDepth`, blocks: without them there is no
 * pose to ask about, and none is filled in.
 *
 * A third, `can_carry`, asks the way between the two (`CarryPreconditions`); what holds the part
 * is read here for it too.
 *
 * Not judged (said on the answer): the way between the two places and from the rest pose,
 * whether the part slips or falls over, a hold that leans across the fingers.
 *
 * Pure. As in `ArmPreconditions`, the arm's shape is handed in.
 *
 * @module context/GripPreconditions
 */

import { readTarget, waitsForValue, judgeHandFits, MalformedSensingPredicate } from './SensingPreconditions.js'
import { assertArmFields, readAround, readRobot, NO_ARM_HANDED_REASON } from './ArmPreconditions.js'
import { GRIPPER_KIND } from './GraspDeclarationCatalog.js'
import { hasShape, handMountGap, handTipZ } from '../domain/robotHand.js'
import { isPutPlace, putPlaceIssues, partPutDown } from '../domain/putPlace.js'
import { layoutWorldPose } from '../domain/lookPlace.js'
import { mToMM } from '../domain/worldUnits.js'
import { PHASE } from '../robotics/approachSurvey.js'
import { nearestStuck } from '../robotics/cannotMove.js'
import { nearestTouch, surveyGrips, waysToHold, standsInTheWay } from '../robotics/gripSurvey.js'

/** The kinds about holding a part. `can_carry` is judged by `CarryPreconditions`, `stays_held` by `CycleLoad`, `joints_keep_up` by `JointsKeepUp`, the others here. */
export const GRIP_PREDICATE_KINDS = Object.freeze(['can_grip', 'can_place', 'can_carry', 'stays_held', 'joints_keep_up'])

/**
 * What a check on holding asks about, read out of the layout, or what the layout does not say yet.
 * @param {object} p  a predicate of `GRIP_PREDICATE_KINDS`
 * @param {object|null|undefined} layout
 * @param {((modelId: string) => import('./ArmPreconditions.js').Arm)|null} armOf
 * @param {{enclosed: Array<{name: string, corners: object[]}>}} more  as in `judgeArmPredicate`
 * @returns {import('../types/one-of').OneOf<{blockedBy: string[]}|{target: object, r: object, arm: import('./ArmPreconditions.js').Arm, put: {pose: object, turns: number[], said: boolean}|null, obstacles: object[], said: object, isCup: boolean}>}
 * @throws {MalformedSensingPredicate}
 */
export function readHold(p, layout, armOf, { enclosed }) {
  const { kind } = p
  assertArmFields(p)
  if (p.gripDepth != null && !(Number.isFinite(p.gripDepth) && p.gripDepth > 0)) throw new MalformedSensingPredicate(`${kind}: gripDepth must be a number > 0 (mm) — got ${JSON.stringify(p.gripDepth)}`)
  if (kind === 'can_grip' && p.place != null) throw new MalformedSensingPredicate('can_grip: place is asked by can_place')

  const entities = Array.isArray(layout?.entities) ? layout.entities.filter(Boolean) : []
  const byRef = new Map(entities.map(e => [e.ref, e]))
  const blockedBy = []
  const t = readTarget(byRef, p.target, kind)
  if (t.blocked) blockedBy.push(t.blocked)
  const r = readRobot(byRef, entities, p.robot, kind)
  blockedBy.push(...(r.blockedBy ?? handGaps(r, p)))
  if (kind === 'can_carry' && p.preGraspDistance == null) blockedBy.push('how far the hand goes straight in and out (mm)')
  const put = kind === 'can_grip' ? null : readPutPlace(byRef, p)
  if (put?.blocked) blockedBy.push(put.blocked)
  const around = readAround(entities, p.target)
  blockedBy.push(...around.blockedBy)
  if (blockedBy.length === 0 && !armOf) blockedBy.push(NO_ARM_HANDED_REASON)
  if (blockedBy.length) return { blockedBy }

  const arm = armOf(r.modelId)
  const { target } = t
  const { obstacles, said } = around.of(p, r, arm, enclosed, Math.hypot(target.size.x, target.size.y, target.size.z))
  return { target, r, arm, put: /** @type {any} */ (put), obstacles, said, isCup: r.hand.kind === GRIPPER_KIND.SUCTION }
}

/**
 * @param {object} p  a predicate of `GRIP_PREDICATE_KINDS`:
 *   `{kind, robot, target, gripDepth, preGraspDistance?, clearance?, peopleClearance?}`, and `place` for all but `can_grip`
 * @param {object|null|undefined} layout
 * @param {((modelId: string) => import('./ArmPreconditions.js').Arm)|null} armOf
 * @param {{enclosed: Array<{name: string, corners: object[]}>, holds?: number[]}} [more]  as in `judgeArmPredicate`; `holds`: which of `waysToHold` are asked, null = all
 * @returns {import('../types/one-of').OneOf<{blockedBy: string[]}|{pass: boolean, violations: object[], detail: object}>}
 * @throws {MalformedSensingPredicate}
 */
export function judgeHolds(p, layout, armOf, { enclosed, holds } = { enclosed: [] }) {
  const read = readHold(p, layout, armOf, { enclosed })
  if (read.blockedBy) return /** @type {any} */ (read)
  const { kind } = p
  const { target, r, arm, put, obstacles, said, isCup } = read
  const all = waysToHold(r.hand, target.size, p.gripDepth ?? 0), grips = holds ? holds.map(i => all[i]) : all
  const ask = (/** @type {object[]} */ ways, /** @type {{center: object, rotation: object}} */ at) => surveyGrips(placeAsked(p, /** @type {any} */ (read), ways, at))
  const asked = p.preGraspDistance == null ? [PHASE.AT_PART] : [PHASE.AT_PART, PHASE.LINE]
  /** What both answers say; `ok` / `okAt` / `example` / `stopped` are of the place the answer is about. */
  const detailOf = (/** @type {object} */ survey, more = {}) => ({ ways: grips.length, asked, isCup, ...survey, ...said, ...more })

  const fits = handFitsFor(p, { r, target, isCup })
  if (!fits.pass) return { pass: false, violations: fits.violations, detail: { ...detailOf(NOTHING_ASKED), at: AT.PICK } }

  const pick = ask(grips, target)
  if (kind === 'can_grip' || pick.ok === 0) return { ...answer(pick, AT.PICK, p), detail: detailOf(pick, { at: AT.PICK }) }

  const shared = pick.okAt.map(i => grips[i])
  let best = null
  for (const turn of put.turns) {
    const { position, rotation } = partPutDown(put.pose, target.size, turn)
    const at = { center: position, rotation }
    const inTheWay = standsInTheWay({ ...at, size: target.size }, obstacles)
    const survey = inTheWay.length ? NOTHING_ASKED : ask(shared, at)
    const tried = { turn, at, inTheWay, survey }
    if (best === null || survey.ok > best.survey.ok || (best.survey.ok === 0 && survey.reached > best.survey.reached)) best = tried
    if (survey.ok > 0) break
  }
  const { turn, survey, inTheWay, at } = best
  const detail = detailOf(survey, { at: AT.PUT, gripped: pick.ok, turn, turnsAsked: put.turns, turnsSaid: put.said })
  if (survey.ok > 0) return { pass: true, violations: [], detail }
  if (inTheWay.length) return { pass: false, detail, violations: inTheWay.map(by => ({ kind: 'no_room_to_put_down', target: p.target, place: p.place, by })) }
  // Would another way to hold it do? Then it is the change of hands that is missing, not the room.
  const other = ask(grips.filter((_, i) => !pick.okAt.includes(i)), at).ok
  const failed = answer(survey, AT.PUT, p)
  return { pass: false, detail, violations: other > 0
    ? [{ kind: 'no_shared_grip', robot: p.robot, target: p.target, place: p.place, atPick: pick.ok, atPlace: other }, ...failed.violations] : failed.violations }
}

/** What two checks about holding have to ask alike for the answer to one to say something about the other. */
const ASKED_ALIKE = Object.freeze(['robot', 'target', 'gripDepth', 'preGraspDistance', 'clearance', 'peopleClearance'])
/**
 * Does a yes to this carrying say yes to this check as well? The carrying is found with a way to hold that works at both ends, each
 * asked as `can_grip` and `can_place` ask it. Left to ask is `handTakes`, which the carrying does not. @param {object} p @param {object} carry
 */
export const isPartOfCarry = (p, carry) => (p.kind === 'can_grip' || (p.kind === 'can_place' && p.place === carry.place)) && carry.kind === 'can_carry' &&
  ASKED_ALIKE.every(key => JSON.stringify(p[key]) === JSON.stringify(carry[key]))

/** The first thing `judgeHolds` asks: does the hand open wide enough, with fingers long enough? @param {object} p @param {object} layout @param {(modelId: string) => import('./ArmPreconditions.js').Arm} armOf */
export function handTakes(p, layout, armOf) {
  const read = readHold(p, layout, armOf, { enclosed: [] })
  return !read.blockedBy && handFitsFor(p, /** @type {any} */ (read)).pass
}
const handFitsFor = (p, { r, target, isCup }) => judgeHandFits({ hand: { ref: r.tcpRef, ...r.hand }, target, gripDepth: isCup ? null : p.gripDepth })

/** One of the two places, as the survey is asked about it. */
const placeAsked = (p, { target, r, arm, obstacles }, grips, { center, rotation }) => ({
  arm, base: r.base, tool: r.tool, handLength: handTipZ(r.hand), closedOn: r.closedOn, grips, part: { ref: p.target, size: target.size, center, rotation },
  obstacles, clearance: p.clearance ?? 0, straight: p.preGraspDistance ?? null,
})

/**
 * A "no" of a check on holding, with the way that came nearest to working (`detail.nearest`, ADR-255 D8),
 * for whoever shows it. It costs several surveys, so it is asked of the answers that are shown and never
 * in a search. Every other answer comes back as it is.
 * @param {object} p  the predicate it is the answer to
 * @param {object|null|undefined} layout @param {((modelId: string) => import('./ArmPreconditions.js').Arm)|null} armOf
 * @param {Map<string, import('../robotics/gripSurvey.js').Nearly|null>} known  what is found for this layout: `can_grip`, `can_place` and `can_carry` fail at the same place alike
 * @template {{status: string, detail?: any}} A @param {A} answer @returns {A}
 */
export function withNearest(p, layout, armOf, known, answer) {
  const d = answer.detail
  // A way that holds the part and only cannot go on came nearer than one that touches something (`nearestStuck`).
  if (answer.status !== 'fail' || !GRIP_PREDICATE_KINDS.includes(p.kind) || !Number.isFinite(d?.ways) || !d.stopped.some(s => s.by !== null) || nearestStuck(d)?.joints) return answer
  const key = JSON.stringify([d.at, p.robot, p.target, p.gripDepth, p.preGraspDistance, p.clearance, p.peopleClearance, ...(d.at === AT.PUT ? [p.place, d.turn] : [])])
  if (!known.has(key)) {
    // A "no" is of the document alone: what only the screen shows turns a yes into "cannot tell".
    const read = /** @type {any} */ (readHold(p, layout, armOf, { enclosed: [] })), { target, r, put } = read
    const all = waysToHold(r.hand, target.size, p.gripDepth ?? 0), pick = placeAsked(p, read, all, target)
    if (d.at === AT.PICK) known.set(key, nearestTouch(pick))
    else {
      const { position: center, rotation } = partPutDown(put.pose, target.size, d.turn)
      known.set(key, nearestTouch(placeAsked(p, read, surveyGrips(pick).okAt.map(i => all[i]), { center, rotation })))
    }
  }
  return { ...answer, detail: { ...d, nearest: known.get(key) } }
}

/** Which of the two places an answer is about. */
export const AT = Object.freeze({ PICK: 'pick', PUT: 'put' })

const NOTHING_ASKED = Object.freeze({ reached: 0, ok: 0, okAt: Object.freeze([]), example: null, stopped: Object.freeze([]), unreached: Object.freeze([]) })

function answer(survey, at, p) {
  if (survey.ok > 0) return { pass: true, violations: [] }
  if (survey.reached === 0) return { pass: false, violations: [{ kind: 'no_way_to_hold_reaches', robot: p.robot, target: p.target, at }] }
  return { pass: false, violations: survey.stopped.map(s => ({
    kind: s.by === null ? 'line_not_followed' : 'touches', robot: p.robot, target: p.target, at,
    phase: s.phase, ...(s.by === null ? {} : { by: s.by, part: s.part }), ways: s.directions,
  })) }
}

/** What the hand still has to say before there is a pose to ask about. */
function handGaps(r, p) {
  if (!r.hand) return [`"${r.tcpRef}" declares no hand`]
  if (!hasShape(r.hand)) return [`the hand on "${r.tcpRef}" does not say its shape — how far it goes in cannot be told without its housing and fingers`]
  const gap = handMountGap(r.hand, mToMM(r.toolLength))
  if (gap) return [`the hand on "${r.tcpRef}": ${gap}`]
  if (r.hand.kind === GRIPPER_KIND.SUCTION) return p.gripDepth == null ? [] : [`the check asks a grip depth (${p.gripDepth} mm), but the hand on "${r.tcpRef}" is a suction cup — take gripDepth off the check, or use a jaw`]
  return p.gripDepth == null ? ['how deep the fingers must hold (grip depth, mm)'] : []
}

function readPutPlace(byRef, p) {
  if (typeof p.place !== 'string' || p.place === '') throw new MalformedSensingPredicate(`${p.kind}: place must name a frame that says parts are put down there`)
  const place = byRef.get(p.place)
  if (!place) throw new MalformedSensingPredicate(`${p.kind}: place "${p.place}" is not an entity of specification.layout`)
  if (!isPutPlace(place)) throw new MalformedSensingPredicate(`${p.kind}: "${p.place}" does not say that parts are put down there (putPlace)`)
  const issues = putPlaceIssues(place.putPlace)
  if (issues.length) return { blocked: `"${p.place}": ${issues.join('; ')}` }
  for (let e = place, left = byRef.size; e && left > 0; e = byRef.get(e.parentRef), left--) {
    if (e.ref === p.target) return { blocked: `“${place.name}” hangs from "${p.target}", the part to be put down — hang it from what the part is put on` }
  }
  const at = layoutWorldPose(byRef, place)
  if (at.stops) {
    return { blocked: waitsForValue(`"${at.stops.ref}"`, at.stops.position)
      ?? `“${place.name}” hangs from "${at.stops.ref}", which has no place in the world written in the layout` }
  }
  const more = place.putPlace.turns
  return { pose: at.pose, turns: [0, ...(more ?? [])], said: more !== undefined }
}
