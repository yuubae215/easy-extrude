/**
 * ArmPreconditions — "does this robot reach it" and "does it touch anything there",
 * asked of a robot and a part BY NAME and measured from the layout (ADR-197 S2).
 *
 * `robot_reach` and `collision_free` have two forms, never mixed in one check:
 *
 *   recorded — `targets` / `contacts`: numbers somebody measured elsewhere and wrote
 *              down (ADR-053). They do not change when a thing is moved.
 *   named    — `robot` + `target` (refs), optionally `preGraspDistance` (mm), and for
 *              `collision_free` a `clearance` and a `peopleClearance` (mm). Judged here, from where the
 *              things are, each time the document is read.
 *
 * What is asked: the pose with the tool point at the part, from any direction. With
 * a `preGraspDistance`, also the MOVL over that distance to the part and — for
 * `collision_free` — the MOVJ from the rest pose to where it starts. See `robotics/approachSurvey`.
 *
 * As in `SensingPreconditions`: a missing declaration is `blockedBy` (sentences that
 * say what to declare), never a default; a ref that names nothing throws.
 *
 * `collision_free` keeps the arm out of where people walk too (ADR-197 D11): one question,
 * because equipment missed from above and people missed from the side is no motion that
 * misses both.
 *
 * This is the front's answer, not the solver's: `core/` judges grasp candidates, with
 * an arm of zero thickness, and may pass what is stopped here.
 *
 * Pure. The arm's shape is handed in (`armOf`), because reading a file is not this
 * module's to do — the CLI reads it from disk, the browser bundles it.
 *
 * @module context/ArmPreconditions
 */

import { resolveBodies } from '../domain/graspTargets.js'
import { routeTrafficOf, floorStrips, ROUTE_USE } from '../domain/traffic.js'
import { isContainer, hollowBodyGap, shellParts } from '../domain/hollowBody.js'
import { isRobotBaseFrame, isRobotTcpFrame, isTcpMountedOn } from '../domain/robotFrames.js'
import { isRobotModelId, robotModelById, UNDECLARED_ROBOT_MODEL_REASON } from '../domain/robotModel.js'
import { ROBOT_REST_POSE } from '../domain/robotConfig.js'
import { jointSpeedLimitsFromUrdf, kinematicsDeclarationFromUrdf } from '../domain/robotKinematics.js'
import { axialToolLengthM, closingParts, toolParts, TOOL_MOUNT_NOT_AXIAL_REASON } from '../domain/robotTool.js'
import { handTipZ, hasShape, resolveHand, tipShift, HAND_STATE } from '../domain/robotHand.js'
import { rotateVec3 } from '../domain/rotateVec3.js'
import { armBodyFromUrdf, toolBody, axesOf, farthestOf } from '../robotics/armBody.js'
import { surveyApproaches, moveToReach, PHASE } from '../robotics/approachSurvey.js'
import { readTarget, waitsForValue, MalformedSensingPredicate } from './SensingPreconditions.js'

/** The kinds that have a named form. */
export const ARM_PREDICATE_KINDS = Object.freeze(['robot_reach', 'collision_free'])

/** Per kind: the fields that belong to the recorded form only. */
const RECORDED_FIELDS = Object.freeze({ robot_reach: Object.freeze(['targets', 'marginMin']), collision_free: Object.freeze(['contacts', 'scope']) })

/**
 * True when the check names a robot and a part, false when it carries recorded numbers.
 * @param {object} p  a predicate
 * @returns {boolean}
 * @throws {MalformedSensingPredicate} when it does both
 */
export function isNamedArmPredicate(p) {
  if (!ARM_PREDICATE_KINDS.includes(p?.kind)) return false
  if (p.robot == null && p.target == null && p.preGraspDistance == null) return false
  const recorded = RECORDED_FIELDS[p.kind].filter(f => p[f] != null)
  if (recorded.length) {
    throw new MalformedSensingPredicate(`${p.kind}: names a robot and a part, and also carries ${recorded.join(' and ')} — a check is measured from the layout or holds recorded numbers, not both`)
  }
  return true
}

/**
 * @typedef {{x: number, y: number, z: number}} Vec3
 * @typedef {{dh: object, jointLimits: object[]|null, jointSpeedLimits?: number[]|null, body: object}} Arm
 * The arm of a robot model, from its skeleton URDF.
 * @param {string} modelId
 * @param {string} urdfText
 * @returns {Arm}
 */
export function armFromUrdf(modelId, urdfText) {
  const kin = kinematicsDeclarationFromUrdf(urdfText)
  if (!kin) throw new Error(`armFromUrdf: the URDF of "${modelId}" is not an arm the closed form can solve`)
  return { dh: kin.dh, jointLimits: kin.jointLimits ?? null, jointSpeedLimits: jointSpeedLimitsFromUrdf(urdfText), body: armBodyFromUrdf(urdfText, ROBOT_REST_POSE) }
}

/**
 * The fields every check that names a robot shares: who, how far straight, how far away.
 * @param {object} p  a predicate
 * @throws {MalformedSensingPredicate}
 */
export function assertArmFields(p) {
  const { kind } = p
  const isDistance = (/** @type {unknown} */ n) => typeof n === 'number' && Number.isFinite(n)
  if (typeof p.robot !== 'string' || p.robot === '') throw new MalformedSensingPredicate(`${kind}: robot must name a robot base of specification.layout`)
  if (p.preGraspDistance != null && !(isDistance(p.preGraspDistance) && p.preGraspDistance > 0)) throw new MalformedSensingPredicate(`${kind}: preGraspDistance must be a number > 0 (mm) — got ${JSON.stringify(p.preGraspDistance)}`)
  for (const field of ['clearance', 'peopleClearance']) {
    if (p[field] == null) continue
    if (kind === 'robot_reach') throw new MalformedSensingPredicate(`robot_reach: ${field} is asked by collision_free, not by the reach`)
    if (!(isDistance(p[field]) && p[field] >= 0)) throw new MalformedSensingPredicate(`${kind}: ${field} must be a number ≥ 0 (mm) — got ${JSON.stringify(p[field])}`)
  }
}

/**
 * Judge a named `robot_reach` / `collision_free`.
 * @param {object} p  a predicate for which `isNamedArmPredicate` holds
 * @param {object|null|undefined} layout  `specification.layout`
 * @param {((modelId: string) => Arm)|null} armOf  null where the arm's shape is not at hand
 * @param {{enclosed: Array<{name: string, corners: Vec3[]}>, only: number[]|null}} [more]
 *   more things for `collision_free` to miss, each known only by corners of a box
 *   around it, asked of the directions `only` (`detail.okAt` of the answer without them)
 * @returns {import('../types/one-of').OneOf<{blockedBy: string[]}|{pass: boolean, violations: object[], detail: object}>}
 * @throws {MalformedSensingPredicate}
 */
export function judgeArmPredicate(p, layout, armOf, { enclosed, only } = { enclosed: [], only: null }) {
  const { kind } = p
  assertArmFields(p)
  const entities = Array.isArray(layout?.entities) ? layout.entities.filter(Boolean) : []
  const byRef = new Map(entities.map(e => [e.ref, e]))
  const blockedBy = []

  const t = readTarget(byRef, p.target, kind)
  if (t.blocked) blockedBy.push(t.blocked)
  const r = readRobot(byRef, entities, p.robot, kind)
  if (r.blockedBy) blockedBy.push(...r.blockedBy)
  const asksHits = kind === 'collision_free'
  const around = asksHits ? readAround(entities, p.target) : null
  if (around) blockedBy.push(...around.blockedBy)
  if (blockedBy.length === 0 && !armOf) blockedBy.push(NO_ARM_HANDED_REASON)
  if (blockedBy.length) return { blockedBy }

  const surroundings = around ? around.of(p, r, armOf(r.modelId), enclosed) : null
  const asked = {
    arm: armOf(r.modelId), base: r.base, toolLength: r.toolLength, tool: r.tool,
    target: { ...t.target, box: boxOf(t.target.center, t.target.rotation, t.target.size) },
    obstacles: surroundings?.obstacles ?? null,
    only,
    clearance: p.clearance ?? 0,
    preGraspDistance: p.preGraspDistance ?? null,
  }
  const survey = surveyApproaches(asked)
  const detail = {
    directions: survey.directions,
    rolls: survey.rolls,
    reached: survey.reached,
    ok: survey.ok,
    okAt: survey.okAt,
    example: survey.example,
    // The reach asks no obstacle, and a joint move with nothing in the way always works.
    asked: p.preGraspDistance == null ? [PHASE.AT_PART] : asksHits ? [PHASE.AT_PART, PHASE.LINE, PHASE.JOINT_MOVE] : [PHASE.AT_PART, PHASE.LINE],
    unreached: survey.unreached,
    ...(surroundings ? surroundings.said : {}),
    stopped: survey.stopped,
  }
  if (survey.reached === 0) {
    if (asksHits) return { blockedBy: [`robot "${p.robot}" does not reach "${p.target}" — whether it touches something there can be asked once it does`] }
    return { pass: false, detail: { ...detail, toReach: moveToReach(asked) }, violations: [{ kind: 'no_direction_reaches', robot: p.robot, target: p.target, directionsTried: survey.directions }] }
  }
  if (survey.ok > 0) return { pass: true, violations: [], detail }
  return { pass: false, detail, violations: survey.stopped.map(s => ({
    kind: s.by === null ? 'line_not_followed' : 'touches', robot: p.robot, target: p.target,
    phase: s.phase, ...(s.by === null ? {} : { by: s.by, part: s.part }), directions: s.directions,
  })) }
}

/** A reading that was handed no arm (a draft being typed, the compiler) judges none. */
export const NO_ARM_HANDED_REASON = 'the arm\'s shape, which this reading of the file was not given'

/**
 * "Touches nothing" about a scene that shows more than the document holds (ADR-197 D9):
 * a pass becomes blocked, naming what nobody looked at. A fail stays — more things
 * cannot make the arm fit. Every other check comes back as it was.
 *
 * An imported shape cannot enter the document, so it is judged by the box around it.
 * The box holds the whole shape: missing the box is missing the shape, and the pass
 * stands. Meeting the box says nothing about the shape, so that is blocked, never a fail.
 *
 * @template {{status: string, detail?: any}} R
 * @param {R} result  one of `validateContext().checkResults`
 * @param {Array<{name: string, writable: boolean, corners?: Vec3[], unsaid?: boolean}>} unseen
 *   bodies, and Routes people may walk on, only on the screen; `unsaid` = a Route nobody
 *   said it of, which the answer names and does not wait for; `writable` = it could enter the document, otherwise
 *   `corners` are of a box around it (none = its shape has not arrived)
 * @param {(more: {enclosed: Array<{name: string, corners: Vec3[]}>, only: number[]|null}) => {pass?: boolean, blockedBy?: string[], violations?: object[], detail?: object}} judgeWith
 *   the same check, asked again with these things added
 * @returns {R & {needs?: string[], takeIn?: boolean}}
 */
export function withUnseenBodies(result, unseen, judgeWith) {
  // `within` is on the answers that looked at what is around, whichever check gave them.
  if (result.status !== 'pass' || unseen.length === 0 || !result.detail?.within) return result
  const unsaid = unseen.filter(b => b.unsaid).map(b => b.name)
  const said = unsaid.length ? { ...result, detail: { ...result.detail, unsaid: [...(result.detail?.unsaid ?? []), ...unsaid] } } : result
  return withUnseenThings(said, unseen.filter(b => !b.unsaid), judgeWith)
}

function withUnseenThings(result, unseen, judgeWith) {
  if (unseen.length === 0) return result
  const writable = unseen.filter(b => b.writable)
  const imported = unseen.filter(b => !b.writable)
  const enclosed = imported.flatMap(b => (b.corners?.length ? [{ name: b.name, corners: b.corners }] : []))
  const needs = [
    ...writable.map(b => `"${b.name}" is only on the screen — add it to the requirements so the arm is checked against it`),
    ...imported.filter(b => !b.corners?.length).map(b => `the shape of "${b.name}", which has not arrived yet`),
  ]
  const ball = result.detail?.within
  const near = enclosed.filter(e => !ball || distanceToBox(ball.center, e.corners) <= ball.radius)
  const judged = near.length ? judgeWith({ enclosed: near, only: result.detail?.okAt ?? null }) : null
  if (judged && !judged.pass) {
    const met = new Set((judged.violations ?? []).map(v => v.by))
    // A box beside the pick can cost the holds the put needs: the answer then names other things.
    const inTheWay = near.filter(e => met.has(e.name))
    needs.push(...(inTheWay.length ? inTheWay : near).map(e =>
      `the box around the imported shape "${e.name}" is in the way, and only that box is judged — move it, or delete it and put boxes in its place`))
  }
  if (needs.length) return { ...result, status: 'blocked', takeIn: writable.length > 0, needs }
  // The counts are the new ones; what was reached and asked before stays.
  const { ok, okAt, example, gripped, turn, carry } = (judged ?? result).detail
  return { ...result, detail: { ...result.detail, ok, okAt, example, ...(gripped === undefined ? {} : { gripped, turn }), ...(carry ? { carry } : {}), asBox: enclosed.map(e => e.name) } }
}

/** From a point to the axis-aligned box around these corners. */
function distanceToBox(p, corners) {
  return Math.hypot(...['x', 'y', 'z'].map(a => {
    const along = corners.map(c => c[a])
    return Math.max(Math.min(...along) - p[a], 0, p[a] - Math.max(...along))
  }))
}

/** The layout names its frames by `ref`/`parentRef`; the frame predicates read the scene's words. */
const asFrame = (e) => (e?.type === 'CoordinateFrame' ? { ...e, parentId: e.parentRef ?? null } : null)

const isPlace = (v) => !!v && ['x', 'y', 'z'].every(a => Number.isFinite(v[a]))
const isTurn = (q) => isPlace(q) && Number.isFinite(q.w)
const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })

export function readRobot(byRef, entities, ref, kind) {
  const base = byRef.get(ref)
  if (!base) throw new MalformedSensingPredicate(`${kind}: robot "${ref}" is not an entity of specification.layout`)
  if (!isRobotBaseFrame(asFrame(base))) throw new MalformedSensingPredicate(`${kind}: "${ref}" is not a robot base (a CoordinateFrame with robotRole "base")`)
  const blockedBy = []
  if (!isRobotModelId(base.robotModel)) blockedBy.push(`robot "${ref}": ${UNDECLARED_ROBOT_MODEL_REASON}`)
  if (base.parentRef != null) blockedBy.push(`robot "${ref}" stands on frame "${base.parentRef}" — only a base placed in the world is judged yet`)
  if (!isPlace(base.position)) blockedBy.push(waitsForValue(`robot "${ref}"`, base.position) ?? `robot "${ref}" has no position written in the layout`)
  const rotation = base.rotation ?? IDENTITY
  if (!isTurn(rotation)) blockedBy.push(`robot "${ref}" has a rotation that is not a quaternion`)

  const tcp = entities.find(e => e.parentRef === ref && isRobotTcpFrame(asFrame(e)))
  if (!tcp) return { blockedBy: [...blockedBy, `robot "${ref}" has no tcp — the tool's length is read from it; add one to the robot`] }
  if (!isTcpMountedOn(tcp.mountedOn) || !isPlace(tcp.position)) {
    return { blockedBy: [...blockedBy, `the tcp "${tcp.ref}" does not say where it sits on the flange (mountedOn: "flange" and its position) — write it in the file`] }
  }
  const toolLength = axialToolLengthM({ translation: tcp.position, rotation: tcp.rotation ?? IDENTITY })
  if (toolLength === null) blockedBy.push(`"${tcp.ref}": ${TOOL_MOUNT_NOT_AXIAL_REASON}`)
  const hand = resolveHand(tcp.hand)
  if (hand.state === HAND_STATE.MALFORMED) blockedBy.push(`the hand on "${tcp.ref}": ${hand.errors.join('; ')}`)
  if (blockedBy.length) return { blockedBy }
  return { modelId: robotModelById(base.robotModel).id, base: { position: base.position, rotation }, toolLength,
    tcpRef: tcp.ref, hand: hand.hand, tool: toolBody(toolParts(hand.hand, toolLength)), closedOn: closingOf(hand.hand, toolLength) }
}

/**
 * The hand as it takes something this wide: the room its fingers go through as they close, and how far from the flange the tips then are (ADR-266).
 * @returns {((width: number) => {tool: object[], handLength: number})|null}  null = nothing comes further out on closing: it is the open hand
 */
function closingOf(hand, toolLength) {
  if (!hand?.swing || !hasShape(hand)) return null
  const known = new Map()
  return width => {
    if (!known.has(width)) known.set(width, { tool: toolBody(closingParts(hand, toolLength, width)), handLength: handTipZ(hand) + tipShift(hand, width) })
    return known.get(width)
  }
}
/** The same for any hand that has a shape. @param {any} r  of `readRobot` @param {number} width  of the part between the fingers, mm */
export const handOn = (r, width) => r.closedOn?.(width) ?? { tool: r.tool, handLength: handTipZ(r.hand) }

/**
 * Everything an arm must miss around a part, read once for every check that asks it.
 * @param {object[]} entities  of the layout
 * @param {string} targetRef   the part, which is not one of them
 * @returns {{blockedBy: string[], of: (p: object, r: object, arm: Arm, enclosed: Array<{name: string, corners: Vec3[]}>, held?: number) => {obstacles: object[], said: object}}}
 *   `of` — for the check `p` and its robot `r`: the boxes, and what the answer says about them;
 *   `held` = how far a part in the hand can stand out beyond it, mm
 */
export function readAround(entities, targetRef) {
  const bodies = bodiesOf(entities, targetRef)
  const routes = readRoutes(entities)
  return {
    blockedBy: [...bodies.blockedBy, ...routes.blockedBy],
    of: (p, r, arm, enclosed, held = 0) => {
      const farthest = farthestOf(arm.body, r.closedOn?.(r.hand.minOpening ?? 0).tool ?? r.tool) + held
      const people = whereArmMeets(routes.people, r.base.position, farthest, p.peopleClearance ?? p.clearance ?? 0)
      return {
        // People first: where one pose meets both, that is the one to be told.
        obstacles: [...people, ...bodies.obstacles, ...enclosed.map(e => ({ ref: e.name, box: enclosingBox(e.corners) }))],
        said: {
          obstacles: bodies.refs,
          // No pose puts any of the arm, or what it holds, outside this ball: what lies beyond needs no survey.
          within: { center: r.base.position, radius: farthest + (p.clearance ?? 0) },
          // `within` = of those, the ones some pose of the arm might reach.
          people: { routes: routes.people.map(w => w.ref), within: [...new Set(people.map(w => w.ref))] },
          unsaid: routes.unsaid,
          // Said, not skipped: an arm is not a Solid, so nothing above stands for it.
          notJudged: entities.filter(e => isRobotBaseFrame(asFrame(e)) && e.ref !== p.robot).map(e => `the arm of robot "${e.ref}"`),
        },
      }
    },
  }
}

/**
 * Every body except the part. A tray is its floor and four walls. A Solid whose size
 * or place is not known blocks the check: leaving it out would say "touches nothing"
 * about a thing nobody looked at.
 */
export function bodiesOf(entities, targetRef) {
  const others = entities.filter(e => e.type === 'Solid' && e.ref !== targetRef)
  const bodies = resolveBodies(others)
  const known = new Set(bodies.map(b => b.ref))
  const blockedBy = others.filter(e => !known.has(e.ref)).map(e => `"${e.ref}" has no size or no position written in the layout — it cannot be told whether the arm touches it; move it once, or write them`)
  const obstacles = bodies.flatMap(b => {
    if (!isContainer(b)) return [{ ref: b.ref, box: boxOf(b.position, b.rotation, b.dimensions) }]
    const gap = hollowBodyGap(b.dimensions, b.innerDimensions)
    if (gap) { blockedBy.push(`"${b.ref}": ${gap}`); return [] }
    return shellParts(b.dimensions, b.innerDimensions).map(({ center, half }) => {
      const c = rotateVec3(center, b.rotation)
      return { ref: b.ref, box: boxOf({ x: b.position.x + c.x, y: b.position.y + c.y, z: b.position.z + c.z }, b.rotation,
        { x: half.x * 2, y: half.y * 2, z: half.z * 2 }) }
    })
  })
  return { obstacles, blockedBy, refs: bodies.map(b => b.ref) }
}

/**
 * The Routes people walk on, and those nobody said it of. A people Route without a width
 * or a place blocks: leaving it out would say "keeps out of where people walk" unlooked.
 */
function readRoutes(entities) {
  const people = [], unsaid = [], blockedBy = []
  for (const e of entities) {
    const route = e.type === 'AnnotatedLine' ? routeTrafficOf(e) : null
    if (route?.use === ROUTE_USE.UNSAID) unsaid.push(e.ref)
    if (route?.use !== ROUTE_USE.PEOPLE) continue
    if (route.width === null) { blockedBy.push(`the width of "${e.ref}", where people walk`); continue }
    const points = Array.isArray(e.vertices) ? e.vertices : []
    const strips = points.every(v => Number.isFinite(v?.x) && Number.isFinite(v?.y)) ? floorStrips(points, route.width) : []
    if (strips.length === 0) blockedBy.push(`"${e.ref}", where people walk, has no line written in the layout`)
    else people.push({ ref: e.ref, strips })
  }
  return { people, unsaid, blockedBy }
}

/**
 * Where people walk, as boxes the arm must miss: each floor strip, up and down as far as
 * the arm goes. A strip farther than any of its poses is left out.
 */
function whereArmMeets(people, base, farthest, clearance) {
  const reach = farthest + clearance
  return people.flatMap(({ ref, strips }) => strips.flatMap(s => {
    const dx = base.x - s.x, dy = base.y - s.y
    const outside = Math.hypot(
      Math.max(0, Math.abs(dx * s.along.x + dy * s.along.y) - s.halfLength),
      Math.max(0, Math.abs(dy * s.along.x - dx * s.along.y) - s.halfWidth))
    if (outside > reach) return []
    return [{ ref, clearance, box: { center: [s.x, s.y, base.z], half: [s.halfLength, s.halfWidth, reach],
      axes: [[s.along.x, s.along.y, 0], [-s.along.y, s.along.x, 0], [0, 0, 1]] } }]
  }))
}

function enclosingBox(corners) {
  const along = a => corners.map(c => c[a])
  const min = { x: Math.min(...along('x')), y: Math.min(...along('y')), z: Math.min(...along('z')) }
  const max = { x: Math.max(...along('x')), y: Math.max(...along('y')), z: Math.max(...along('z')) }
  return boxOf({ x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 }, IDENTITY,
    { x: max.x - min.x, y: max.y - min.y, z: max.z - min.z })
}

function boxOf(center, rotation, size) {
  return { center: [center.x, center.y, center.z], axes: axesOf(rotation), half: [size.x / 2, size.y / 2, size.z / 2] }
}
