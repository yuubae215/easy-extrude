/**
 * KpiPicture — what a requirement's KPI counts, as something that can be pointed at in the 3D view
 * (ADR-226). THE one place that says which picture stands for a requirement:
 *
 *   view_width    — the rectangle the camera sees at the part, and how wide it is
 *   pixels_per_mm — how many of the camera's pixels lie on one millimetre of the part
 *   finger_bend   — one finger of the hand, how long it is and how far its tip gives way
 *   cycle_path    — the way the hand goes in one cycle, and how long each part of it takes; what a KPI
 *                   that is `measuredBy` a carrying is shown as, with nothing more to declare (ADR-228)
 *   hand_opens    — the three sides of the part against how wide the hand opens; what the CHECK `hand_fits` is
 *                   shown as (`checkPictureOf`): it is no KPI, it says yes or no
 *   joint_load    — how much of what it can do each joint is asked for, and where on the way it is the most; what the
 *                   CHECK `joints_keep_up` is shown as (ADR-255)
 *   ways_to_hold  — how the ways to take hold of the part, or to put it down, end, and where the arm cannot go on; what the CHECKS
 *                   `can_grip` and `can_place` are shown as, and a carrying that fails at one of the two (ADR-255 D7)
 *   things        — no picture is declared, or it cannot be drawn yet (then `reason` says why):
 *                   the things the KPI's variables place, or, where they place none, the things the
 *                   file traces the requirement to (`by` says which)
 *   none          — nothing in the 3D view stands by it
 *
 * The numbers of a picture are measured from the cell — the lens where the check has it, the declared
 * angle and pixels, the nearest point of the part — and not from the KPI's formula. Whether the
 * requirement is met stays the formula's answer; where the two are more than `AGREES_WITHIN` apart, the
 * picture says so.
 *
 * How far a finger bends nobody can measure off the cell: the length is the cell's, the bend the formula's.
 *
 * Pure. Units: mm, px.
 *
 * @module context/KpiPicture
 */
import { jawWaysOf, resolveSensingOperands } from './SensingPreconditions.js'
import { carryUnder, decisionOnVariable, entitiesUsingVariable, layoutForChecks, predicateForChecks, variablesReadIn, withoutLoads } from './LayoutReferences.js'
import { kpiWith, meetsCriterion } from './AdmissiblePromotion.js'
import { layoutWorldPose } from '../domain/lookPlace.js'
import { resolveHand, strokeTakes } from '../domain/robotHand.js'
import { GRIPPER_KIND } from './GraspDeclarationCatalog.js'
import { LEG, tipWay } from '../robotics/cyclePath.js'
import { cycleTimeOf, timePartOf } from './CycleLoad.js'
import { shareOf } from './JointsKeepUp.js'
import { nearestStuck, NO_MOVE } from '../robotics/cannotMove.js'
import { handOn } from './ArmPreconditions.js'
import { readHold } from './GripPreconditions.js'
import { measuredFrom } from './ManyTrial.js'
import { rotateVec3 } from '../domain/rotateVec3.js'

/** The formula and the cell say the same up to this share of the number: a formula carries rounded constants. */
export const AGREES_WITHIN = 0.02

/** @typedef {{x: number, y: number, z: number}} Vec */
/**
 * @typedef {{kind: 'view_width'|'pixels_per_mm', ref: string, measured: number, unit: string, needed: {op: string, value: number}|null,
 *   status: 'pass'|'fail'|null, eye: Vec, frame: Vec[], span: Vec[], neededLines: Vec[][], at: Vec, formula: number|null, agrees: boolean, seen: boolean,
 *   pose: {robot: string, joints: number[]}|null, armless: boolean}} CameraPicture
 *   `frame` — the four corners of what the camera sees, in the plane of the part's nearest point; `span` — the
 *   two ends of its width; `neededLines` — the sides the frame would have at the needed width; `at` — the middle of the
 *   part's near side; `seen` — the check says yes; `pose` — the arm that holds the camera there; `armless` — the
 *   camera hangs on an arm and no pose of it takes the picture
 * @typedef {{ref: string, name: string, position: Vec|null, rotation: object|null, size: Vec|null}} KpiThing  `position` null = the document does not say where it stands
 * @typedef {{kind: 'finger_bend', ref: string, length: number, bend: number, unit: string, needed: {op: string, value: number}|null, status: 'pass'|'fail'|null, hand: KpiThing}} FingerPicture
 * @typedef {keyof import('./CycleLoad.js').TimeParts} Move  how the arm moves, or what it stands for
 * @typedef {{name: string, seconds: number, at: Vec, moves: {move: Move, seconds: number}[]}} CyclePart  `at`: where its number stands on the way; `moves`: what its time goes into, in order
 * @typedef {{move: Move, seconds: number, times: number, each: {variable: string|null, mm: number}|null}} CycleMost  what most of the time goes into, how often it is done, and for the straight ways how long each is and the variable that says so
 * @typedef {{kind: 'cycle_path', ref: string, parts: CyclePart[], ways: {move: Move, points: Vec[]}[], most: CycleMost, seconds: number, unit: string, needed: {op: string, value: number}|null, status: 'pass'|'fail'|null}} CyclePicture
 * @typedef {{axis: 'x'|'y'|'z', width: number, fits: boolean, held: boolean}} HandSide  one side of the part: `fits` — it goes between the open jaws; `held` — and the fingers take hold as deep as asked
 * @typedef {{kind: 'hand_opens', ref: string, opening: number, least: number|null, clearance: number, sides: HandSide[], depth: {asked: number, fingers: number}|null, status: 'pass'|'fail', part: KpiThing}} HandPicture
 *   `least` — how far the jaws close, null = not said; `clearance` — room asked beside the part, both sides together; `depth` null = no depth is asked. All mm
 * @typedef {{kind: 'joint_load', ref: string, joints: {share: number, what: 'speed'|'acceleration'}[], tightest: Omit<import('./JointsKeepUp.js').Tightest, 'at'|'joints'> & {at: Vec}, ways: {points: Vec[], tight: boolean}[], status: 'pass'|'fail'}} JointPicture
 *   `share` of its limit, 1 = all of it, by `what` it is asked the most of; `ways`: `tight` = the one the tightest place lies on
 * @typedef {typeof HOLD_ENDS[number]} HoldEnd  how a way to hold ends
 * @typedef {{kind: 'ways_to_hold', ref: string, at: 'pick'|'put', ways: number, ends: {end: HoldEnd, ways: number}[], stuck: import('../robotics/cannotMove.js').Stuck|null, touch: {place: Vec, short: number|null}|null, shown: HoldEnd|null, status: 'pass'|'fail', part: KpiThing}} HoldPicture
 *   `ends` in the order of `HOLD_ENDS`, all of them; `stuck` — what the arm itself cannot do (`nearestStuck`); null = there is none, one way works, or one that touches came nearer: `touch`, where it does and how much room is missing (`Nearly` of `gripSurvey`); `shown` — which of the `ends` that is
 * @typedef {CameraPicture|FingerPicture|CyclePicture|HandPicture|JointPicture|HoldPicture|{kind: 'things', ref: string, by: 'values'|'trace', things: KpiThing[], reason: string|null}|{kind: 'none', ref: string, reason: string|null}} KpiPicture
 */

/**
 * @param {ContextDoc} doc  with the values it is asked about decided in it (`withValues`, `withTrial`)
 * @param {object} requirement
 * @param {object[]} checks  the checks' rows for that document (`ContextService._checksOf`)
 * @param {((modelId: string) => import('./ArmPreconditions.js').Arm)|null} [armOf]  the arm's shape, for the way it goes
 * @returns {KpiPicture}
 */
export function kpiPictureOf(doc, requirement, checks, armOf = null) {
  const { ref } = requirement, shows = requirement.kpi?.shows
  const check = shows && checks.find(c => c.ref === shows.check)
  const pictured = !shows ? cyclePicture(doc, requirement, checks, armOf)
    : !check ? { reason: `it is read from the check “${shows.check}”, which ${(doc.acceptance ?? []).some(c => c.ref === shows.check) ? 'has no answer yet' : 'is not in the file'}` }
      : shows.picture === 'finger_bend' ? fingerPicture(doc, requirement, check) : cameraPicture(doc, requirement, check)
  if (!('reason' in pictured)) return pictured
  const entities = doc.specification?.layout?.entities ?? [], about = new Set(requirement.constrains ?? [])
  // A speed or a force moves nothing (ADR-228); what is placed from a moved thing goes along (ADR-231).
  const along = new Set([...about].flatMap(v => entitiesUsingVariable(doc, v)))
  const placed = entities.filter(e => along.has(e) || [...variablesReadIn(withoutLoads(e), doc)].some(v => about.has(v))).map(e => e.ref)
  const traced = (doc.specification?.trace ?? []).filter(t => t.from === ref).map(t => t.to)
  const things = thingsOf(doc, placed.length ? placed : traced)
  return things.length ? { kind: 'things', ref, by: placed.length ? 'values' : 'trace', things, reason: pictured.reason } : { kind: 'none', ref, reason: pictured.reason }
}

/** The values the document has for these variables. */
const valuesIn = (/** @type {ContextDoc} */ doc, variables) => Object.fromEntries(variables.flatMap(v => {
  const d = decisionOnVariable(doc.decisions ?? [], v), value = d?.nominals?.[v] ?? d?.nominal
  return typeof value === 'number' ? [[v, value]] : []
}))

/** The formula's number for the values the document has, and whether it is what is asked for; null = it gives none. */
function saidBy(/** @type {ContextDoc} */ doc, requirement) {
  const { criterion } = requirement, formula = kpiWith(requirement, valuesIn(doc, requirement.constrains ?? []), doc.given)
  return {
    formula, needed: criterion ? { op: criterion.op, value: criterion.value } : null,
    status: /** @type {'pass'|'fail'|null} */ (formula === null || !criterion ? null : meetsCriterion(criterion, formula) ? 'pass' : 'fail'),
  }
}

/** The parts of a cycle somebody would name, and the legs each is made of. */
const CYCLE_PARTS = Object.freeze([
  { name: 'picture', legs: [LEG.PICTURE] }, { name: 'to the part', legs: [LEG.TO_PART] }, { name: 'take it', legs: [LEG.DOWN, LEG.TAKE, LEG.LIFT] },
  { name: 'carry it', legs: [LEG.CARRY] }, { name: 'put down', legs: [LEG.LOWER, LEG.LET_GO, LEG.LEAVE] }, { name: 'back', legs: [LEG.BACK] },
])

/** Why there is no time is the answer's to say, so no reason is given here. @returns {import('../types/one-of').OneOf<CyclePicture|{reason: null}>} */
function cyclePicture(/** @type {ContextDoc} */ doc, requirement, checks, armOf) {
  const from = measuredFrom(requirement, doc), row = from && checks.find(c => c.ref === from.carry.ref)
  const cycle = row?.detail?.carry?.cycle
  if (!cycle || !armOf) return { reason: null }
  const layout = layoutForChecks(doc), carry = predicateForChecks(from.carry.predicate, doc)
  const time = cycleTimeOf(carry, from.held && predicateForChecks(from.held.predicate, doc), layout, armOf, row)
  if ('blockedBy' in time) return { reason: null }
  const { r, arm } = /** @type {any} */ (readHold(carry, layout, armOf, { enclosed: [] }))
  const ways = tipWay(cycle, { body: arm.body, base: r.base, handLength: handOn(r, cycle.width).handLength })
  const moves = cycle.legs.map(l => timePartOf(l.phase))
  const parts = CYCLE_PARTS.map((/** @type {{name: string, legs: readonly string[]}} */ { name, legs }) => {
    const own = cycle.legs.flatMap((l, i) => (legs.includes(l.phase) ? [i] : []))
    // A turn is named in its middle; what is done at a place, where the hand stands still.
    const stands = ways[own.find(i => ways[i].length === 1) ?? own[0]]
    return { name, seconds: own.reduce((sum, i) => sum + time.legs[i].seconds, 0), at: stands[Math.floor(stands.length / 2)],
      moves: own.map(i => ({ move: moves[i], seconds: time.legs[i].seconds })) }
  })
  const [move, spent] = /** @type {[Move, number][]} */ (Object.entries(time.parts)).reduce((a, b) => (b[1] > a[1] ? b : a))
  const near = from.carry.predicate.preGraspDistance
  const most = { move, seconds: spent, times: moves.filter(m => m === move).length,
    each: move === 'lines' ? { variable: typeof near === 'object' ? near.$variable : null, mm: cycle.straight } : null }
  const { kpi, criterion } = requirement
  return { kind: 'cycle_path', ref: requirement.ref, parts, ways: ways.flatMap((points, i) => (points.length > 1 ? [{ move: moves[i], points }] : [])), most, seconds: time.seconds, unit: kpi.unit,
    needed: criterion ? { op: criterion.op, value: criterion.value } : null, status: criterion ? (meetsCriterion(criterion, time.seconds) ? 'pass' : 'fail') : null }
}

/** @returns {import('../types/one-of').OneOf<FingerPicture|{reason: string}>} */
function fingerPicture(/** @type {ContextDoc} */ doc, requirement, { predicate }) {
  const entity = layoutForChecks(doc)?.entities?.find(e => e.ref === predicate.hand)
  const length = resolveHand(entity?.hand).hand?.fingers?.length
  if (!(length > 0)) return { reason: `the hand of “${predicate.hand}” does not say how long its fingers are` }
  const { formula, needed, status } = saidBy(doc, requirement)
  if (formula === null) return { reason: 'its formula gives no number for these values' }
  return { kind: 'finger_bend', ref: requirement.ref, length, bend: formula, unit: requirement.kpi.unit, needed, status, hand: thingsOf(doc, [entity.ref])[0] }
}

/** @returns {import('../types/one-of').OneOf<CameraPicture|{reason: string}>} */
function cameraPicture(/** @type {ContextDoc} */ doc, requirement, check) {
  const { kpi } = requirement
  const { predicate } = check, look = check.detail?.look ?? null
  const layout = layoutForChecks(doc)
  const onArm = predicate.lookDistance != null
  if (onArm && !look) return { reason: check.needs?.[0] ?? `the check ${check.ref} has no answer yet` }
  const { lookDistance: _, minPixels: __, ...asked } = predicate
  const stood = !onArm ? layout : { ...layout, entities: layout.entities.map(e => (e.ref === predicate.camera ? { ...e, parentRef: null, ...look } : e)) }
  const read = resolveSensingOperands(asked, stood)
  if ('blockedBy' in read) return { reason: read.blockedBy[0] }
  const { camera, target } = read.operands
  const isPixels = kpi.shows.picture === 'pixels_per_mm'
  if (isPixels && !camera.resolution) return { reason: `camera "${camera.ref}" declares no resolution (width × height px)` }

  const inverse = { x: -camera.rotation.x, y: -camera.rotation.y, z: -camera.rotation.z, w: camera.rotation.w }
  const seenAt = target.corners.map(c => rotateVec3({ x: c.x - camera.position.x, y: c.y - camera.position.y, z: c.z - camera.position.z }, inverse))
  const near = Math.min(...seenAt.map(c => c.z))
  if (near <= 0) return { reason: `“${target.ref}” is not in front of the camera` }
  const world = (x, y) => {
    const w = rotateVec3({ x, y, z: near }, camera.rotation)
    return { x: camera.position.x + w.x, y: camera.position.y + w.y, z: camera.position.z + w.z }
  }
  const halfWide = Math.tan(camera.fov.horizontal) * near, halfHigh = Math.tan(camera.fov.vertical) * near
  const measured = isPixels ? camera.resolution.width / (2 * halfWide) : 2 * halfWide
  const nearest = seenAt.filter(c => c.z < near + 1)
  const mean = (axis) => nearest.reduce((sum, c) => sum + c[axis], 0) / nearest.length
  const { formula, needed, status } = saidBy(doc, requirement)
  const pose = onArm && check.status === 'pass' && check.detail.example ? { robot: check.detail.robot, joints: check.detail.example.joints } : null
  return {
    kind: kpi.shows.picture, ref: requirement.ref, measured, unit: kpi.unit, needed,
    status,
    eye: { ...camera.position },
    frame: [world(-halfWide, -halfHigh), world(halfWide, -halfHigh), world(halfWide, halfHigh), world(-halfWide, halfHigh)],
    span: [world(-halfWide, halfHigh), world(halfWide, halfHigh)],
    neededLines: isPixels || !needed ? [] : [-1, 1].map(side => [world(side * needed.value / 2, -halfHigh), world(side * needed.value / 2, halfHigh)]),
    at: world(mean('x'), mean('y')),
    formula, agrees: formula === null || Math.abs(formula - measured) <= AGREES_WITHIN * Math.abs(measured),
    seen: check.status === 'pass', pose, armless: onArm && pose === null,
  }
}

/**
 * What stands for a check in the 3D view, or null: only whether a jaw opens wide enough, whether the joints keep up, and in how many ways the part is held, have a picture of their own; the
 * others show their answer by the arm's pose. A cup has no opening, and what is not said yet the answer asks for.
 * @param {ContextDoc} doc  as in `kpiPictureOf`
 * @param {object} check  a row of it
 * @param {object[]} checks  the rows it is one of
 * @param {((modelId: string) => import('./ArmPreconditions.js').Arm)|null} [armOf]
 * @returns {HandPicture|JointPicture|HoldPicture|null}
 */
export function checkPictureOf(doc, check, checks, armOf = null) {
  if (check.predicate?.kind === 'joints_keep_up') return jointPicture(doc, check, checks, armOf)
  if (HOLDING.includes(check.predicate?.kind) && check.status !== 'blocked' && Number.isFinite(check.detail?.ways) && check.detail.carry === undefined) return holdPicture(doc, check)
  if (check.predicate?.kind !== 'hand_fits') return null
  const read = resolveSensingOperands(check.predicate, layoutForChecks(doc))
  if (read.blockedBy || read.operands.hand.kind !== GRIPPER_KIND.PARALLEL_JAW) return null
  const { hand, target, gripDepth } = read.operands, ways = jawWaysOf(hand, target.size, gripDepth)
  return {
    kind: 'hand_opens', ref: check.ref, opening: hand.maxOpening, least: hand.minOpening ?? null, clearance: hand.fingerClearance ?? 0,
    sides: /** @type {const} */ (['x', 'y', 'z']).map(axis => ({ axis, width: target.size[axis], fits: strokeTakes(hand, target.size[axis]), held: ways.some(w => w.across === axis) })),
    depth: gripDepth === null ? null : { asked: gripDepth, fingers: hand.fingers.length },
    status: ways.length ? 'pass' : 'fail', part: thingsOf(doc, [check.predicate.target])[0],
  }
}

/** The checks that look at every way to hold the part; a carrying says so only where it already fails there. */
const HOLDING = Object.freeze(['can_grip', 'can_place', 'can_carry'])
/** How a way to hold can end, in the order it is listed. */
export const HOLD_ENDS = Object.freeze(/** @type {const} */ (['works', 'reach', 'limit', 'singular', 'touches']))
/** What the arm itself cannot do, as an end. */
const END_OF = Object.freeze(/** @type {const} */ ({ [NO_MOVE.FAR]: 'reach', [NO_MOVE.NEAR]: 'reach', [NO_MOVE.LIMIT]: 'limit', [NO_MOVE.FLIPS]: 'singular' }))

/** @returns {HoldPicture} */
function holdPicture(/** @type {ContextDoc} */ doc, { ref, status, predicate, detail: d }) {
  const ways = d.at === 'put' ? d.gripped : d.ways, stuck = [...d.stopped, ...d.unreached].filter(r => r.stuck)
  const count = { works: d.ok, reach: 0, limit: 0, singular: 0, touches: ways - d.ok }
  // What is left touches something: also all of them, where something stands on the place itself.
  for (const { stuck: s, directions } of stuck) { count[END_OF[s.why]] += directions; count.touches -= directions }
  // The mark stands where the arm does: at what it touches, where that is the way that came nearest (`withNearest`).
  const touch = status === 'fail' ? d.nearest ?? null : null, nearest = status === 'fail' && !touch ? nearestStuck(d)?.stuck ?? null : null
  return { kind: 'ways_to_hold', ref, status, at: d.at, ways, ends: HOLD_ENDS.map(end => ({ end, ways: count[end] })),
    stuck: nearest, touch: touch && { place: touch.place, short: touch.short }, shown: touch ? 'touches' : nearest ? END_OF[nearest.why] : null, part: thingsOf(doc, [predicate.target])[0] }
}

/** @returns {JointPicture|null}  null = there is no answer yet, and it says what it waits for */
function jointPicture(/** @type {ContextDoc} */ doc, check, checks, armOf) {
  const rates = check.detail?.rates, carry = carryUnder(check.predicate, doc)
  const cycle = rates && checks.find(c => c.ref === doc.acceptance.find(a => a.predicate === carry)?.ref)?.detail?.carry?.cycle
  if (!cycle || !armOf) return null
  const { r, arm } = /** @type {any} */ (readHold(predicateForChecks(carry, doc), layoutForChecks(doc), armOf, { enclosed: [] }))
  const hand = { body: arm.body, base: r.base, handLength: handOn(r, cycle.width).handLength }, { joints, ...tightest } = rates.tightest
  const [[at]] = tipWay({ ...cycle, legs: [{ phase: LEG.TAKE, points: [joints] }] }, hand)
  return {
    kind: 'joint_load', ref: check.ref, status: check.status, tightest: { ...tightest, at },
    joints: rates.joints.map(({ speed, acceleration }) => (shareOf(speed) > shareOf(acceleration) ? { share: shareOf(speed), what: 'speed' } : { share: shareOf(acceleration), what: 'acceleration' })),
    ways: tipWay(cycle, hand).flatMap((points, leg) => (points.length > 1 ? [{ points, tight: leg === tightest.leg }] : [])),
  }
}

/** These things of the layout, in its order; what is traced and is no thing (a relation) is left out. */
function thingsOf(/** @type {ContextDoc} */ doc, refs) {
  const entities = layoutForChecks(doc)?.entities ?? [], byRef = new Map(entities.map(e => [e.ref, e]))
  return entities.filter(e => refs.includes(e.ref)).map(e => {
    const at = layoutWorldPose(byRef, e), d = e.dimensions
    const size = e.type === 'Solid' && [d?.x, d?.y, d?.z].every(Number.isFinite) ? d : null
    return { ref: e.ref, name: e.name ?? e.ref, position: at.pose?.position ?? null, rotation: at.pose?.rotation ?? null, size }
  })
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
