/**
 * robotTool (domain) — the tool rigidly mounted on the arm's flange (ADR-150 D4).
 *
 * ## Why this exists
 *
 * Until ADR-150 nothing in the app knew the arm carried a tool. `core/`'s IK put
 * the FLANGE on the grasp point, and the gripper the viewer saw was a screen-size
 * glyph floating at that point — attached to nothing. The dogfooder's report
 * ("ツールがフランジに取り付いてない") was right on both counts: the drawn tool was
 * not on the flange, and the solved arm had no tool to put there.
 *
 * ## One fact, three readers (§1.1)
 *
 * The fact is the tool MOUNT — the edge `tool0 → tcp`. Since ADR-151 it is
 * stored once per robot, as the transform of that robot's `tcp` frame (the
 * interface the robot and the gripper share), and read by:
 *
 *   - the grasp request, as `robot.toolLength` (GraspController —
 *     `core/` then puts the flange this far back from the TCP and sweeps the
 *     flange→TCP segment for interference);
 *   - the client-side closed form (ADR-147), through the same declaration, so
 *     the unverified preview lands the tool tip where `core/` would;
 *   - `RobotStage`, which draws the tool AND the TCP marker on `wrist_3_link`
 *     from this mount, so what the viewer sees is the tool that was solved.
 *
 * It is a property of the MOUNT, not of the hand kind: the parallel jaw and the
 * suction cup share one TCP for now (dogfooder decision, 2026-09-23), and the
 * tool is declared whether or not the `gripper` graspability gate is switched on
 * — turning the gate off does not unbolt the tool.
 *
 * Pure module (no THREE) so `node --test` and the view read the same number.
 *
 * @module domain/robotTool
 */

import { mToMM, mmToM } from './worldUnits.js'
import { GRIPPER_KIND } from '../context/GraspDeclarationCatalog.js'
import { hasShape, bodyLength, cupMiddles, furthestShift, tipShift, HAND_BODY_KIND } from './robotHand.js'
import { isFlangeMountedTcp, isRobotFlangeFrame } from './robotFrames.js'

/**
 * The DEFAULT flange (tool0) → TCP distance along the flange +Z, in METERS (the
 * wire unit — `robot.toolLength`). 150 mm: a typical parallel-jaw gripper's
 * length, agreed with the dogfooder for both hand kinds.
 *
 * Since ADR-151 this is a default, not the source: the source is each robot's
 * `tcp` frame, whose stored transform IS the tool mount (`tool0 → tcp`). This
 * number only seeds that transform when a robot is added (`DEFAULT_TOOL_MOUNT`).
 */
export const TOOL_LENGTH_M = 0.15

/**
 * The tool mount a newly added robot's `tcp` frame is born with (ADR-151): the
 * `tool0 → tcp` edge, in the SCENE's units (mm, ADR-136) and the flange frame.
 * Straight out of the flange face, no rotation.
 */
export const DEFAULT_TOOL_MOUNT = Object.freeze({
  translation: Object.freeze({ x: 0, y: 0, z: mToMM(TOOL_LENGTH_M) }),
  rotation:    Object.freeze({ x: 0, y: 0, z: 0, w: 1 }),
})

/**
 * Where the flange is for a TCP approaching along `approachDir` with an axial
 * tool of length `toolLengthMm`: `TCP − approachDir · L` — the same rule `core/`
 * uses to place the flange (see `axialToolLengthM`). The ONE copy on the front:
 * the hand preview (`GraspDeclarationMath.handPreview`) and the sample lines
 * (`GraspSampleMath.sampleLines`) both call it, so the two overlays cannot put
 * the flange in two places (ADR-155).
 * @param {number[]} tcp          [x, y, z]
 * @param {number[]} approachDir  unit [x, y, z], pointing INTO the part
 * @param {number} toolLengthMm
 * @returns {[number, number, number]}
 */
export function flangeOf(tcp, approachDir, toolLengthMm) {
  return [
    tcp[0] - approachDir[0] * toolLengthMm,
    tcp[1] - approachDir[1] * toolLengthMm,
    tcp[2] - approachDir[2] * toolLengthMm,
  ]
}

/** Tolerance for "this mount is straight along +Z" (mm for offsets, unitless for the quaternion). */
const AXIAL_EPS = 1e-6

/**
 * The tool length a mount declares, in METERS — or `null` when the mount is not
 * straight along the flange +Z (an offset TCP, or a rotated one).
 *
 * WHY null rather than a projection (ADR-151 stage 1): the request can only say
 * `robot.toolLength` today, and `core/` places the flange at `TCP − z·L`. A
 * sideways or rotated mount would be SOLVED as if it were straight, and the arm
 * would put the wrong point on the grasp — silently. So a non-axial mount is a
 * state the caller must REFUSE with a reason until the wire and `core/` learn
 * the full 6-DOF mount — 未実装 (stage 2, DEF-045).
 *
 * @param {{translation:{x:number,y:number,z:number}, rotation:{x:number,y:number,z:number,w:number}}|null|undefined} mount  mm
 * @returns {number|null}
 */
export function axialToolLengthM(mount) {
  if (!mount) return null
  const { translation: t, rotation: q } = mount
  if (Math.abs(t.x) > AXIAL_EPS || Math.abs(t.y) > AXIAL_EPS || !(t.z > 0)) return null
  // q and −q are the same rotation.
  if (Math.abs(q.x) > AXIAL_EPS || Math.abs(q.y) > AXIAL_EPS || Math.abs(q.z) > AXIAL_EPS ||
      Math.abs(Math.abs(q.w) - 1) > AXIAL_EPS) return null
  return mmToM(t.z)
}

/**
 * A robot's axial tool length in the SCENE unit (mm), or null when it has no
 * flange-mounted tcp or the mount is not straight along +Z — the one reading
 * the grasp overlays share (the declaration's hand preview and the sample
 * lines, ADR-155 D3), so they cannot disagree about how long the tool is.
 * @param {{tcpFrame?: object|null}|null|undefined} robot
 * @returns {number|null}
 */
export function axialToolLengthMm(robot) {
  const mount = toolMountOf(robot)
  return axialToolLengthM(mount) === null ? null : mount.translation.z
}

/**
 * Why a flange-mounted TCP cannot be moved, rotated or re-parented by hand
 * (ADR-151 stage 1). The mount is the gripper's geometry, and editing it is only
 * worth offering once every reader can take a full 6-DOF mount (stage 2).
 * Quest-phrased — the reason names what WILL move it, not only the refusal.
 */
export const TOOL_MOUNT_EDIT_DEFERRED_REASON =
  'The TCP is set by the tool mount (tool0 → tcp). Editing the mount is not supported yet — the TCP moves with the arm.'

/** Why a robot's flange is not moved, re-parented or deleted by hand: the arm holds it (ADR-275). */
export const FLANGE_HELD_REASON =
  'The flange is the end of the arm, so the arm says where it is. To move it, move the robot.'

/** Why a grasp cannot be solved for a mount that is not straight along the flange +Z (stage 1). */
export const TOOL_MOUNT_NOT_AXIAL_REASON =
  'The TCP is offset or rotated from the flange axis. Grasp search supports only a tool mounted straight along the flange +Z for now.'

/**
 * @typedef {{part: 'body'|'finger'|'cup'|'rod', shape: 'cylinder'|'box',
 *   size: number[], center: [number, number, number], look?: string, swung?: {in: number, out: number}}} ToolPart  `look` = how the housing is drawn (ADR-265), `swung` = how far the fingers on it have come in and out since they were open; no check reads either
 */

/**
 * Radius of the rod drawn for a hand whose SHAPE is not declared (m). The rod is
 * what core/ judges in that case — the flange→TCP segment (ADR-150) — so the arm
 * shows it rather than a gripper nobody declared (ADR-152 D3: a shape that is not
 * judged is not drawn). Thin but visible; it is a drawing of a line.
 */
export const UNDECLARED_HAND_ROD_RADIUS_M = 0.004

/**
 * The drawn tool, as pure primitive specs in the FLANGE frame (`wrist_3_link`,
 * meters: +Z out of the flange face, jaws closing along ±X — the candidate
 * frame's x, which ADR-150 D5 fixed to the flange). `RobotStage` turns these
 * into meshes; nothing here knows THREE.
 *
 * **Drawn from the declared hand (ADR-152 D3), the same numbers the wire's
 * `gripper` carries** — so the housing and fingers on screen are the ones core/
 * tests for interference. The fingers stand OPEN, inner faces `maxOpening`
 * apart, as they are while approaching. With no shape declared the tool is a
 * rod from the flange to the TCP: exactly the segment core/ then judges.
 *
 * (Until ADR-152 every dimension was a FRACTION of the tool length — the housing
 * was `0.4 · L`, the palm `0.6 · L` wide — so the drawn hand was a function of the
 * mount and matched nothing the solver knew.)
 *
 * @param {object|null} hand  a resolved hand (mm), or null when undeclared
 * @param {number} toolLength  meters, > 0 — the mount (only the rod uses it)
 * @returns {ToolPart[]}
 *   cylinder size = [radius, length] along +Z; box size = [x, y, z].
 */
export function toolParts(hand, toolLength) {
  if (!(toolLength > 0) || !Number.isFinite(toolLength)) {
    throw new Error(`robotTool: toolLength must be a finite number > 0 (got ${toolLength})`)
  }
  if (!hasShape(hand)) {
    /** @type {ToolPart} */
    const rod = { part: 'rod', shape: 'cylinder', size: [UNDECLARED_HAND_ROD_RADIUS_M, toolLength], center: [0, 0, toolLength / 2] }
    return [rod]
  }
  const b = hand.body
  const palm = mmToM(bodyLength(b))
  /** @type {ToolPart} */
  const body = b.kind === HAND_BODY_KIND.CYLINDER
    ? { part: 'body', shape: 'cylinder', size: [mmToM(b.radius), palm], center: [0, 0, palm / 2] }
    : { part: 'body', shape: 'box', size: b.size.map(mmToM), center: [0, 0, palm / 2], ...(hand.look ? { look: hand.look } : {}) }
  if (hand.kind === GRIPPER_KIND.SUCTION) {
    const h = mmToM(hand.cupHeight)
    /** @type {ToolPart[]} */
    const cups = cupMiddles(hand).map(({ x, y }) => ({ part: 'cup', shape: 'cylinder', size: [mmToM(hand.cupDiameter) / 2, h], center: [mmToM(x), mmToM(y), palm + h / 2] }))
    return [body, ...cups]
  }
  const f = hand.fingers
  const t = mmToM(f.thickness)
  const len = mmToM(f.length)
  // `opening` is where the fingers are while a cycle is shown, not a fact of the hand: on links they come out as they close (ADR-266).
  const opening = hand.opening ?? hand.maxOpening, out = mmToM(tipShift(hand, opening))
  const x = mmToM(opening) / 2 + t / 2
  const size = [t, mmToM(f.width), len]
  const z = palm + len / 2 + out
  /** @type {ToolPart[]} */
  const fingers = [
    { part: 'finger', shape: 'box', size, center: [-x, 0, z] },
    { part: 'finger', shape: 'box', size, center: [x, 0, z] },
  ]
  if (out > 0) body.swung = { in: mmToM(hand.maxOpening - opening) / 2, out }
  return [body, ...fingers]
}

/** Into so many pieces the way of a closing finger is cut. */
const CLOSING_PIECES = 3
/**
 * The tool over the whole of its closing on something this wide (ADR-266): beside the housing, boxes that hold every place
 * a finger on links has on the way, from the housing to the tip. On a rail the open hand is all there is: nothing comes further out.
 * @param {object} hand  with a shape @param {number} toolLength  meters @param {number} width  mm
 * @returns {ToolPart[]}
 */
export function closingParts(hand, toolLength, width) {
  const [body, ...open] = toolParts(hand, toolLength)
  if (!hand.swing) return [body, ...open]
  const { length, thickness, width: wide } = hand.fingers, palm = bodyLength(hand.body), step = (hand.maxOpening - width) / CLOSING_PIECES
  return [body, ...Array.from({ length: CLOSING_PIECES }, (_, i) => {
    const from = hand.maxOpening - step * i, to = from - step
    const inner = to / 2, outer = from / 2 + thickness, long = length + furthestShift(hand, from, to)
    return [-1, 1].map(side => /** @type {ToolPart} */ ({ part: 'finger', shape: 'box', size: [outer - inner, wide, long].map(mmToM), center: /** @type {[number, number, number]} */ ([side * (outer + inner) / 2, 0, palm + long / 2].map(mmToM)) }))
  }).flat()]
}

/**
 * Why this entity's transform cannot be edited by hand, or null when it can —
 * the ONE predicate (原則 #25) behind every CF edit entrance: grab, drag, rotate,
 * the N-panel fields, re-parent and the mobile toolbar gate. A flange-mounted
 * tcp's transform IS the tool mount (`tool0 → tcp`, ADR-151); editing it is
 * stage 2 (DEF-045). The disable and its reason come from this one return value,
 * so an entrance cannot refuse without saying why (原則 #11).
 * @param {object|null|undefined} obj
 * @returns {string|null}
 */
export function toolMountEditBlockedReason(obj) {
  return isRobotFlangeFrame(obj) ? FLANGE_HELD_REASON : isFlangeMountedTcp(obj) ? TOOL_MOUNT_EDIT_DEFERRED_REASON : null
}

/**
 * The tool mount a robot declares — its tcp frame's stored transform, read as
 * `tool0 → tcp` (ADR-151) — or null when the robot has no flange-mounted tcp
 * (the robot/gripper interface is undeclared). The ONE reader of "which mount
 * does this robot carry", shared by the grasp declaration and the stage sync so
 * the solved tool and the drawn tool cannot come from different places (§1.1).
 * Returns plain numbers (mm / unit quaternion), a snapshot the caller owns.
 *
 * @param {{tcpFrame?: {name?: string, robotRole?: string|null,
 *   translation:{x:number,y:number,z:number}, rotation:{x:number,y:number,z:number,w:number}}|null}|null|undefined} robot
 * @returns {{translation:{x:number,y:number,z:number}, rotation:{x:number,y:number,z:number,w:number}}|null}
 */
export function toolMountOf(robot) {
  const tcp = robot?.tcpFrame ?? null
  if (!isFlangeMountedTcp(tcp)) return null
  const t = tcp.translation, q = tcp.rotation
  return {
    translation: { x: t.x, y: t.y, z: t.z },
    rotation:    { x: q.x, y: q.y, z: q.z, w: q.w },
  }
}

/** Why a grasp cannot be solved for a robot with no tcp (ADR-151 D7). */
export const TOOL_MOUNT_UNDECLARED_REASON =
  'This robot has no TCP, so its tool mount (tool0 → tcp) is undeclared. Undo the deletion, or add a robot — a new robot comes with its TCP.'

/**
 * Why this robot's tool mount cannot be sent with a grasp request, or null when
 * it can — the named precondition (原則 #25) the grasp gate asks before any
 * request leaves (ADR-151 D7). Two gaps, two reasons:
 *   - no flange-mounted tcp → the interface is undeclared;
 *   - a mount that is not straight along the flange +Z → stage 1 cannot say it
 *     on the wire (DEF-045).
 * @param {{label?: string, tcpFrame?: object|null}|null|undefined} robot
 * @returns {string|null}
 */
export function toolMountGap(robot) {
  const mount = toolMountOf(robot)
  if (!mount) return TOOL_MOUNT_UNDECLARED_REASON
  if (axialToolLengthM(mount) === null) return TOOL_MOUNT_NOT_AXIAL_REASON
  return null
}

/** The TCP marker's axis length as a fraction of the mount's reach (ADR-151). */
const TCP_MARKER_FRACTION = 0.4

/**
 * Where and how big the TCP marker is drawn, in the FLANGE frame (`wrist_3_link`,
 * METERS — the URDF units `RobotStage` draws in), or null when there is no mount.
 *
 * The marker IS the mount made visible: its origin is the mount's translation
 * and its axes are the mount's rotation, so on the arm it stands at the TCP by
 * construction — at rest, in a preview, in either drawing style — with no code
 * comparing it to anything (ADR-151 D2).
 *
 * Its size is WORLD-fixed (dogfooder decision b, 2026-09-23): a fraction of the
 * mount's reach, so it scales with the tool on screen like the tool does. It is
 * part of the arm, not a screen overlay, which is why 原則 #27's screen-px target
 * is deliberately not applied here.
 *
 * @param {{translation:{x:number,y:number,z:number}, rotation:{x:number,y:number,z:number,w:number}}|null} mount  mm
 * @returns {{position:[number,number,number], quaternion:{x:number,y:number,z:number,w:number}, axisLength:number}|null}
 */
export function tcpMarkerPose(mount) {
  if (!mount) return null
  const t = mount.translation
  const position = /** @type {[number,number,number]} */ ([mmToM(t.x), mmToM(t.y), mmToM(t.z)])
  const reach = Math.hypot(...position)
  return {
    position,
    quaternion: { ...mount.rotation },
    // A mount with no reach (tcp ON the flange face) still gets a legible marker.
    axisLength: TCP_MARKER_FRACTION * (reach > 0 ? reach : TOOL_LENGTH_M),
  }
}
