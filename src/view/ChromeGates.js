/**
 * ChromeGates — the gate predicates behind every disable-able chrome control
 * (ADR-065 Phase 3, named rule 5 "disabled-as-quest").
 *
 * Each gate returns ONE object `{enabled, reason}`: the caller derives BOTH
 * the disabled flag AND the rendered reason from the same returned value, so
 * the "same function reference" discipline (ADR-058, PHILOSOPHY #25) is
 * structural — a disable can never drift apart from its explanation, and a
 * silent disabled (#11) is unrepresentable: a locked gate always carries a
 * non-empty reason, an open gate always carries `reason: null`.
 *
 * The reasons are quest-phrased: they name the UNMET condition ("Select an
 * object first"), not the refusal — the locked control tells the user what
 * to do next, mirroring the ADR-058 GapNote / wizard-gate wording.
 *
 * Capability follows the entity's runtime type (PHILOSOPHY #2) — these gates
 * restate the type contracts already listed in CODE_CONTRACTS §1 "Entity
 * Capability Contracts"; they must stay in lockstep with them.
 *
 * Pure: no side effects, no view/store access. Consumed by
 * UIStateManager (mobile toolbar descriptors) and Header (undo/redo).
 */
import { ImportedMesh }    from '../domain/ImportedMesh.js'
import { Solid }           from '../domain/Solid.js'
import { MeasureLine }     from '../domain/MeasureLine.js'
import { MEASURE_KIND }    from '../domain/measurement.js'
import { PICK_AS, filterFits } from '../domain/measurePick.js'
import { CoordinateFrame } from '../domain/CoordinateFrame.js'
import { AnnotatedLine }   from '../domain/AnnotatedLine.js'
import { AnnotatedRegion } from '../domain/AnnotatedRegion.js'
import { AnnotatedPoint }  from '../domain/AnnotatedPoint.js'
import { SpatialLink }     from '../domain/SpatialLink.js'
import { isOriginFrame }   from '../domain/originFrame.js'
import { toolMountEditBlockedReason } from '../domain/robotTool.js'

const OPEN = Object.freeze({ enabled: true, reason: null })
const locked = (reason) => ({ enabled: false, reason })

const isAnnotated = (o) =>
  o instanceof AnnotatedLine || o instanceof AnnotatedRegion || o instanceof AnnotatedPoint

/**
 * The line of an edge's length or a gap is drawn where its things are (ADR-213):
 * moving it by itself would part the number from what it measures.
 * @returns {{enabled: boolean, reason: string|null}}
 */
export function gateMeasuredLine(obj) {
  if (!(obj instanceof MeasureLine) || obj.measures.kind === MEASURE_KIND.DISTANCE) return OPEN
  return locked('This line follows what it measures — move that instead')
}

/** Grab/Move availability for the selected entity (null = no selection). */
export function gateGrab(obj) {
  if (!obj) return locked('Select an object first')
  if (obj instanceof ImportedMesh) return locked('Imported geometry is read-only')
  if (obj instanceof SpatialLink) return locked('A link follows the things it joins — move one of them')
  if (obj instanceof CoordinateFrame) return gateFrameTransform(obj)
  return gateMeasuredLine(obj)
}

/** Rotate availability (`RotationHandler.start` turns Solids and frames only). */
export function gateRotate(obj) {
  if (!obj) return locked('Select an object first')
  if (obj instanceof ImportedMesh) return locked('Imported geometry is read-only')
  if (obj instanceof CoordinateFrame) return gateFrameTransform(obj)
  if (obj instanceof Solid) return OPEN
  return locked('Rotate works on Solids and frames — select one')
}

/** Edit-mode availability (Solid / Profile / MeasureLine carry editable geometry). */
export function gateEdit(obj) {
  if (!obj) return locked('Select an object first')
  if (obj instanceof ImportedMesh) return locked('Imported geometry is read-only')
  if (obj instanceof CoordinateFrame) return locked('Frames have no editable geometry — select a Solid or Sketch')
  if (isAnnotated(obj) || obj instanceof SpatialLink) return locked('This entity has no editable geometry')
  return gateMeasuredLine(obj)
}

/**
 * Whether a running measurement can be narrowed to one kind (ADR-213 D5): a
 * point goes with a point, a face with a face.
 * @param {'vertex'|'edge'|'face'} kind
 * @param {import('../controller/snap/MeasurePicking.js').Pick|null} first
 */
export function gateMeasureFilter(kind, first) {
  if (filterFits(kind, first)) return OPEN
  return locked(first.as === PICK_AS.FACE ? 'A face is measured to another face' : 'A point is measured to another point')
}

/**
 * Whether there is a finished measurement to keep (ADR-216 D2).
 * @param {object|null} measured
 */
export const gateMeasureKeep = (measured) => measured ? OPEN : locked('Measure something first')

/** Stack-snap availability. */
export function gateStack(obj) {
  if (!obj) return locked('Select an object first')
  if (obj instanceof ImportedMesh) return locked('Imported geometry is read-only')
  if (obj instanceof MeasureLine || obj instanceof CoordinateFrame || isAnnotated(obj) || obj instanceof SpatialLink) {
    return locked('Stack works on Solids and Sketches — select one')
  }
  return OPEN
}

/** Delete availability. */
export function gateDelete(obj) {
  if (!obj) return locked('Select an object first')
  if (obj instanceof CoordinateFrame) return gateFrameDelete(obj)
  return OPEN
}

/**
 * Move/Rotate availability for a selected CoordinateFrame: the auto-created
 * Origin frame is pinned to its Solid (ADR-037), and a flange-mounted tcp's
 * transform is the tool mount, not editable yet (ADR-151 stage 1).
 */
export function gateFrameTransform(frame) {
  if (!frame) return locked('Select a frame first')
  if (isOriginFrame(frame)) return locked('The Origin frame is fixed to its Solid')
  const mountLocked = toolMountEditBlockedReason(frame)   // ADR-151: the tcp is the tool mount
  if (mountLocked) return locked(mountLocked)
  return OPEN
}

/**
 * Delete availability for a selected CoordinateFrame. Narrower than
 * `gateFrameTransform`: a tcp's MOUNT cannot be edited yet (ADR-151 stage 1),
 * but the tcp itself can be removed — a robot with no tcp is a declared state
 * (its gripper interface is undeclared, and grasp search says so).
 */
export function gateFrameDelete(frame) {
  if (!frame) return locked('Select a frame first')
  if (isOriginFrame(frame)) return locked('The Origin frame is fixed to its Solid')
  return OPEN
}

/** Extrude availability in the 2D sketch phase. */
export function gateExtrudeRect(hasRect) {
  if (!hasRect) return locked('Drag a rectangle on the grid first')
  return OPEN
}

/** Undo availability (fed by CommandStack.canUndo). */
export function gateUndo(canUndo) {
  return canUndo ? OPEN : locked('Nothing to undo yet')
}

/** Redo availability (fed by CommandStack.canRedo). */
export function gateRedo(canRedo) {
  return canRedo ? OPEN : locked('Nothing to redo')
}
