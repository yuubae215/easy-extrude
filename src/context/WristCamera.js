/**
 * WristCamera — `camera_sees` for a camera that hangs from a robot's tcp (ADR-214 D4). Such a
 * camera has no place of its own: it is wherever the arm holds it. The check says from how
 * far the picture is taken (`lookDistance`, mm, lens to surface), and this looks for a pose of
 * the arm that takes it.
 *
 * The camera looks straight at the place to look at, or, for a whole part, straight down onto
 * the face that is on top. It is turned to `LOOK_TURNS` angles about its line of sight, and
 * each turn is asked four things in order: does the camera see it (`judgeCameraSees`, the same
 * judge as for a camera that stands still), is the robot's own hand out of the picture, does
 * the arm reach there, does it touch nothing. One turn that answers yes four times is a yes.
 *
 * Not judged (said on the answer): the camera's own housing, which nobody declares, and the way
 * there. Everything `SensingPreconditions` leaves out is left out here too.
 *
 * `detail.look` is where the lens stood in the turn that got furthest, so that what the check judged
 * can be drawn (`KpiPicture`).
 *
 * Pure. As in `ArmPreconditions`, the arm's shape is handed in.
 *
 * @module context/WristCamera
 */

import { resolveSensingOperands, judgeCameraSees, MalformedSensingPredicate } from './SensingPreconditions.js'
import { readAround, readRobot, NO_ARM_HANDED_REASON } from './ArmPreconditions.js'
import { isRobotTcpFrame, isTcpMountedOn } from '../domain/robotFrames.js'
import { lookRectangle } from '../domain/lookPlace.js'
import { rotateVec3, quatMul } from '../domain/rotateVec3.js'
import { quaternionFromBasis } from '../domain/visionCamera.js'
import { mToMM } from '../domain/worldUnits.js'
import { posedParts, selfHit } from '../robotics/armBody.js'
import { firstHit } from '../robotics/approachSurvey.js'
import { solutionsForFlange } from '../robotics/gripSurvey.js'
import { convexMeet, sightOf, solidOf } from '../robotics/convexMeet.js'

export const LOOK_TURNS = 8
/** How far a picture got, in order. */
export const STAGE = Object.freeze({ SEEN: 0, HAND: 1, REACHED: 2, CLEAR: 3, YES: 4 })

const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })
const conj = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w })
const plus = (a, b, t = 1) => ({ x: a.x + b.x * t, y: a.y + b.y * t, z: a.z + b.z * t })
const crossOf = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })
const arr = (v) => /** @type {[number, number, number]} */ ([v.x, v.y, v.z])

/** The tcp a check's camera hangs from, or null: the camera stands in the world, or on something else. */
export function tcpUnder(p, layout) {
  if (p?.kind !== 'camera_sees') return null
  const entities = layout?.entities ?? []
  const camera = entities.find(e => e?.ref === p.camera)
  const parent = camera?.parentRef == null ? null : entities.find(e => e?.ref === camera.parentRef)
  return parent && isRobotTcpFrame({ ...parent, parentId: parent.parentRef ?? null }) && isTcpMountedOn(parent.mountedOn) ? parent : null
}

/** Does this check ask a camera on a robot's wrist? */
export const asksWristCamera = (p, layout) => tcpUnder(p, layout) !== null

/** The first check of a document that asks a camera on this robot's wrist: where a cycle of the robot begins and ends. @param {ContextDoc} doc @param {string} robot @returns {object|null} */
export const pictureCheckOf = (doc, robot) =>
  (doc.acceptance ?? []).find(c => c.predicate && typeof c.predicate === 'object' && tcpUnder(c.predicate, doc.specification?.layout)?.parentRef === robot) ?? null

/**
 * @param {object} p  a `camera_sees` predicate for which `asksWristCamera` holds
 * @param {object} layout
 * @param {((modelId: string) => import('./ArmPreconditions.js').Arm)|null} armOf
 * @param {{enclosed: Array<{name: string, corners: object[]}>}} [more]  as in `judgeArmPredicate`
 * @returns {import('../types/one-of').OneOf<{blockedBy: string[]}|{pass: boolean, violations: object[], detail: object}>}
 * @throws {MalformedSensingPredicate}
 */
export function judgeWristCamera(p, layout, armOf, { enclosed } = { enclosed: [] }) {
  const read = readWristCamera(p, layout, armOf, enclosed)
  if ('blockedBy' in read) return /** @type {any} */ (read)
  const { robot, camera, looks, said, takeFrom } = read

  let best = null
  let yes = 0
  const poses = []
  for (const look of looks) {
    const turned = takeFrom(look)
    if (turned.stage === STAGE.YES) { yes++; poses.push(...turned.clear) }
    if (best === null || turned.stage > best.stage) best = turned
  }
  return { pass: yes > 0, violations: best.violations, detail: { ...best.seen.detail, robot, lookDistance: p.lookDistance, look: best.look, turns: LOOK_TURNS, ok: yes, okAt: null,
    poses, example: best.joints && yes > 0 ? { joints: best.joints } : null, ...said, notJudged: [...said.notJudged, `the housing of “${camera.name}”`] } }
}

/**
 * Where the camera is held: at `eye`, looking along the Z of `rotation`.
 * @typedef {{eye: {x: number, y: number, z: number}, rotation: {x: number, y: number, z: number, w: number}}} Look
 * @typedef {{stage: number, seen: object, look: {position: object, rotation: object}, violations: object[], clear?: number[][], joints?: number[]}} Taken  `clear`: every pose of the arm that takes it; `stage`: how far it got, as in `STAGE`; `look`: where the camera stood, as `KpiPicture` reads it
 */

/**
 * The camera, the arm and the places the check has it look from, ready to be asked.
 * @returns {import('../types/one-of').OneOf<{blockedBy: string[]}|{robot: string, camera: object, operands: object, looks: Look[], said: object, obstacles: object[], takeFrom: (look: Look, of?: object) => Taken}>}
 *   `takeFrom`: of what the check looks at, or `of` another part with a margin of its own (`{target, margin}`)
 */
export function readWristCamera(p, layout, armOf, enclosed) {
  if (p.lookDistance != null && !(Number.isFinite(p.lookDistance) && p.lookDistance > 0)) throw new MalformedSensingPredicate(`camera_sees: lookDistance must be a number > 0 (mm) — got ${JSON.stringify(p.lookDistance)}`)
  const tcp = tcpUnder(p, layout)
  const { lookDistance, ...still } = p
  // Its declarations are read as any camera's; where it stands is filled in below, per turn.
  const read = resolveSensingOperands(still, { ...layout, entities: layout.entities.map(e => (e.ref === p.camera ? { ...e, parentRef: null } : e)) })
  const byRef = new Map(layout.entities.map(e => [e.ref, e]))
  const blockedBy = [...(read.blockedBy ?? [])]
  const r = readRobot(byRef, layout.entities, tcp.parentRef, 'camera_sees')
  if (r.blockedBy) blockedBy.push(...r.blockedBy)
  const around = readAround(layout.entities, null)
  blockedBy.push(...around.blockedBy)
  if (lookDistance == null) blockedBy.push(`from how far "${p.camera}" takes the picture (mm) — it moves with the arm, so the check has to say it`)
  if (blockedBy.length === 0 && !armOf) blockedBy.push(NO_ARM_HANDED_REASON)
  if (blockedBy.length) return { blockedBy }

  const { operands } = read
  const arm = armOf(r.modelId)
  const { obstacles, said } = around.of({ robot: tcp.parentRef }, r, arm, enclosed)
  const face = operands.target.normal ? placeFace(operands.target) : topFace(operands.target, operands.margin ?? 0)
  const eye = plus(face.center, face.normal, lookDistance)
  const mount = { position: { x: 0, y: 0, z: mToMM(r.toolLength) }, camera: byRef.get(p.camera) }
  const looks = Array.from({ length: LOOK_TURNS }, (_, k) => {
    const angle = k * 2 * Math.PI / LOOK_TURNS, z = plus({ x: 0, y: 0, z: 0 }, face.normal, -1)
    const x = plus(plus({ x: 0, y: 0, z: 0 }, face.along, Math.cos(angle)), crossOf(z, face.along), Math.sin(angle))
    return { eye, rotation: quaternionFromBasis(x, crossOf(z, x), z) }
  })
  return { robot: tcp.parentRef, camera: mount.camera, operands, looks, said, obstacles, takeFrom }

  function takeFrom(/** @type {Look} */ { eye, rotation }, of = operands) {
    const sight = sightOf(arr(eye), (of === operands ? face : topFace(of.target, of.margin ?? 0)).reach.map(arr))
    const seen = judgeCameraSees({ ...operands, ...of, camera: { ...operands.camera, position: eye, rotation } })
    const look = { position: eye, rotation }
    if (!seen.pass) return { stage: STAGE.SEEN, seen, look, violations: seen.violations }

    // The flange, back from the camera it carries.
    const local = mount.camera.rotation ?? IDENTITY
    const turn = quatMul(rotation, conj(local))
    const origin = plus(eye, rotateVec3(plus(mount.position, mount.camera.position), turn), -1)
    const flange = { origin, x: rotateVec3({ x: 1, y: 0, z: 0 }, turn), z: rotateVec3({ x: 0, y: 0, z: 1 }, turn) }
    const hides = handAt(r.tool, origin, turn).find(part => convexMeet(solidOf(part), sight))
    if (hides) return { stage: STAGE.HAND, seen, look, violations: [{ kind: 'hand_in_the_picture', camera: p.camera, target: p.target, by: null, part: hides.part }] }

    const solutions = solutionsForFlange(arm, r.base, flange)
    if (solutions.length === 0) return { stage: STAGE.REACHED, seen, look, violations: [{ kind: 'arm_does_not_get_there', camera: p.camera, target: p.target, lookDistance }] }
    let hit = null
    const clear = []
    for (const joints of solutions) {
      const posed = posedParts(arm.body, r.tool, r.base, joints)
      const last = posed.turning(0)
      const all = [...posed.fixed, ...last.arm, ...last.tool]
      const h = firstHit({ obstacles, clearance: 0, target: null }, [], all) ?? selfHit(arm.body, r.base, all)
      if (!h) clear.push(joints)
      hit ??= h
    }
    if (clear.length) return { stage: STAGE.YES, seen, look, joints: clear[0], clear, violations: [] }
    return { stage: STAGE.CLEAR, seen, look, violations: [{ kind: 'arm_touches', camera: p.camera, target: p.target, by: hit.by, part: hit.part }] }
  }
}

/** The tool on a flange that stands here. */
function handAt(tool, origin, rotation) {
  const still = { chain: { joints: [{ type: 'revolute', axis: { x: 0, y: 0, z: 1 } }] }, links: [[]] }
  return posedParts(/** @type {any} */ (still), tool, { position: origin, rotation }, [0]).turning(0).tool
}

/** A place to look at, as it was read: its centre, the way it faces, one of its edges. */
function placeFace({ corners, normal, reach }) {
  return { normal, reach, center: middle(corners), along: unitFrom(corners[0], corners[1]) }
}

/** The face of a box that is on top as it stands, grown by the margin. */
function topFace({ center, rotation, size }, margin) {
  const ways = ['x', 'y', 'z'].flatMap(axis => [1, -1].map(sign => ({ axis, sign, normal: rotateVec3({ x: 0, y: 0, z: 0, [axis]: sign }, rotation) })))
  const { axis, normal } = ways.reduce((best, w) => (w.normal.z > best.normal.z + 1e-9 ? w : best))
  const [u, v] = ['x', 'y', 'z'].filter(a => a !== axis)
  const along = rotateVec3({ x: 0, y: 0, z: 0, [u]: 1 }, rotation)
  const at = plus(center, normal, size[axis] / 2)
  const { corners } = lookRectangle([size[u], size[v]], { position: at, rotation: quaternionFromBasis(along, crossOf(normal, along), normal) }, margin)
  return { normal, along, center: at, reach: corners }
}

const middle = (/** @type {object[]} */ corners) => corners.reduce((sum, c) => plus(sum, c, 1 / corners.length), { x: 0, y: 0, z: 0 })
function unitFrom(a, b) {
  const d = plus(b, a, -1)
  const n = Math.hypot(d.x, d.y, d.z)
  return { x: d.x / n, y: d.y / n, z: d.z / n }
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
