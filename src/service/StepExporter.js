/**
 * StepExporter — the layout as it stands, for people who open it in a CAD program (ADR-246).
 *
 * What goes out is a solid somebody can measure and edit: bodies drawn here, imported
 * shapes as the STEP file they came from, and each robot as plain cylinders. What cannot is
 * named to the person and in the file's header, never left out in silence.
 */
import { Solid } from '../domain/Solid.js'
import { Profile } from '../domain/Profile.js'
import { MeasureLine } from '../domain/MeasureLine.js'
import { ImportedMesh } from '../domain/ImportedMesh.js'
import { CoordinateFrame } from '../domain/CoordinateFrame.js'
import { isContainer, middleOfCorners, sizeOfCorners } from '../domain/hollowBody.js'
import { robotModelOf, ROBOT_MODEL_STATE } from '../domain/robotModel.js'
import { axialToolLengthM, toolMountOf, toolParts } from '../domain/robotTool.js'
import { handOf } from '../domain/robotHand.js'
import { fileUpTurn, originalText } from '../domain/stepImport.js'
import { quatMul } from '../domain/rotateVec3.js'
import { posedParts, standingParts, toolBody } from '../robotics/armBody.js'
import { resolveRobots } from '../domain/robotFrames.js'
import { stepFile } from '../step/stepFile.js'

/** @typedef {import('../step/stepFile.js').StepThing} StepThing */
/** @typedef {import('../step/stepFile.js').FlatBody} FlatBody */
/** @typedef {{x: number, y: number, z: number}} Vec3 */

/** A robot is drawn about its base: CAD data of the maker laid on that origin fits. */
const HERE_FLAT = Object.freeze({ position: Object.freeze({ x: 0, y: 0, z: 0 }), rotation: Object.freeze({ x: 0, y: 0, z: 0, w: 1 }) })
const list = (/** @type {Vec3} */ { x, y, z }) => [x, y, z]
const turn = (/** @type {import('../step/stepFile.js').Quat} */ { x, y, z, w }) => ({ x, y, z, w })

/** The four sides of a box by its corner numbers (`CuboidModel`), seen from outside. */
const SIDES = Object.freeze([[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]])
const BOTTOM = [3, 2, 1, 0], TOP = [4, 5, 6, 7]

/** Six times the room between three edges from one corner; negative for a body drawn inside out. */
function room(/** @type {Vec3[]} */ c) {
  const [a, b, d] = [c[1], c[3], c[4]].map(p => [p.x - c[0].x, p.y - c[0].y, p.z - c[0].z])
  return a[0] * (b[1] * d[2] - b[2] * d[1]) - a[1] * (b[0] * d[2] - b[2] * d[0]) + a[2] * (b[0] * d[1] - b[1] * d[0])
}

/**
 * A body drawn here, about its own origin. A tray is one solid with its cavity cut out.
 * @returns {FlatBody|null}  null when it is flat: it holds no room
 */
function bodyOf(/** @type {Solid} */ solid) {
  /** @type {Vec3[]} */
  const outer = solid.localCorners
  const space = room(outer)
  if (Math.abs(space) < 1e-6) return null
  let corners = outer, faces = [BOTTOM, ...SIDES, TOP].map(f => [f])
  if (isContainer(solid)) {
    const size = sizeOfCorners(outer), mid = middleOfCorners(outer), inner = solid.innerDimensions
    const low = mid.z + size.z / 2 - inner.z, high = mid.z + size.z / 2
    const ring = (/** @type {number} */ z) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({ x: mid.x + x * inner.x / 2, y: mid.y + y * inner.y / 2, z }))
    const within = (/** @type {number[]} */ f) => f.map(i => i + 8).reverse()
    corners = [...outer, ...ring(low), ...ring(high)]
    faces = [[BOTTOM], ...SIDES.map(f => [f]), [TOP, within(TOP)], [within(BOTTOM)], ...SIDES.map(f => [within(f)])]
  }
  return { name: solid.name, corners: corners.map(list), faces: space > 0 ? faces : faces.map(loops => loops.map(l => [...l].reverse())) }
}

/** A part of the arm or its tool (`armBody`) as a cylinder or a box. */
function armPart(/** @type {import('../robotics/armBody.js').WorldPart} */ { part, round, center, axes, half }) {
  if (round) return { name: part, center, axis: axes[2], across: axes[0], radius: half[0], length: half[2] * 2 }
  const corners = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]
    .map(s => center.map((c, k) => c + axes.reduce((sum, a, i) => sum + a[k] * s[i] * half[i], 0)))
  return { name: part, corners, faces: [BOTTOM, ...SIDES, TOP].map(f => [f]) }
}

const counted = (/** @type {number} */ n, /** @type {string} */ one) => `${n} ${one}${n === 1 ? '' : 's'}`

/**
 * What of the scene goes out, and what does not.
 *
 * @param {Iterable<any>} objects  the scene's
 * @param {{
 *   poseOf: (id: string) => {position: Vec3, quaternion: import('../step/stepFile.js').Quat}|null,
 *   armOf: (modelId: string) => import('../context/ArmPreconditions.js').Arm,
 *   jointsOf: (robotId: string) => Record<string, number>|null,
 * }} reads  `jointsOf` = the angles the arm shows on the screen; null = it stands at rest
 * @returns {{things: StepThing[], left: string[]}}  `left` = sentences for a person
 */
export function stepThingsOf(objects, { poseOf, armOf, jointsOf }) {
  const all = [...objects]
  /** @type {StepThing[]} */
  const things = [], left = []
  const flat = { sketch: 0, measurement: 0, 'floor mark': 0 }
  for (const o of all) {
    if (o instanceof Solid) {
      const body = bodyOf(o)
      if (body) things.push({ name: o.name, position: list(o._position), rotation: turn(o.orientation), bodies: [body] })
      else left.push(`"${o.name}": it has no thickness`)
    } else if (o instanceof ImportedMesh) {
      if (!o.original) { left.push(`"${o.name}": its STEP file was not kept with it. Import the STEP file again`); continue }
      const at = o.placement()
      things.push({ name: o.name, position: list(at.position), rotation: turn(quatMul(at.rotation, fileUpTurn(o.original.up))), original: originalText(o.original) })
    } else if (o instanceof Profile) flat.sketch++
    else if (o instanceof MeasureLine) flat.measurement++
    else if (!(o instanceof CoordinateFrame)) flat['floor mark']++
  }
  for (const robot of /** @type {any[]} */ (resolveRobots(all))) {
    const model = robotModelOf(robot.baseFrame), base = poseOf(robot.id)
    if (model.state !== ROBOT_MODEL_STATE.DECLARED || !base) { left.push(`robot "${robot.label}": no robot model is chosen`); continue }
    const { body } = armOf(model.model.id), shown = jointsOf(robot.id)
    const joints = body.chain.joints.filter((/** @type {any} */ j) => j.type !== 'fixed').map((/** @type {any} */ j, /** @type {number} */ i) => shown?.[j.name] ?? body.rest[i])
    const mount = toolMountOf(robot), length = mount && axialToolLengthM(mount)
    if (mount && length === null) left.push(`the tool of "${robot.label}": it is not mounted straight on the flange`)
    const posed = posedParts(body, length ? toolBody(toolParts(handOf(robot).hand, length)) : [], HERE_FLAT, joints)
    const { arm, tool } = posed.turning(0)
    things.push({
      // Named by nobody, the robot goes by its arm: said once.
      name: robot.label === model.model.name ? `${model.model.label}, approximate` : `${robot.label} (${model.model.label}, approximate)`, position: list(base.position), rotation: turn(base.quaternion),
      bodies: [...standingParts(body, HERE_FLAT), ...posed.fixed, ...arm, ...tool].map(armPart),
    })
  }
  const none = Object.entries(flat).filter(([, n]) => n > 0).map(([one, n]) => counted(n, one))
  if (none.length) left.push(`${none.join(', ')}: only solid shapes go into a STEP file`)
  return { things, left }
}

/**
 * @param {string} name  the file's and the assembly's
 * @param {{things: StepThing[], left: string[]}} what  from `stepThingsOf`
 * @param {string} when  ISO time
 * @returns {{bytes: Uint8Array, count: number, left: string[]}|null}  null when nothing can go out
 */
export function stepBytes(name, { things, left }, when) {
  const file = stepFile(name, things, when, left)
  const count = things.length - file.left.length
  if (count === 0) return null
  return { bytes: Uint8Array.from(file.text, c => c.charCodeAt(0)), count, left: file.notes }
}
