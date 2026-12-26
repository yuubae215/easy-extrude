import { ImportedMesh } from '../domain/ImportedMesh.js'
import { isTurnable } from '../domain/turnable.js'

/**
 * SolidRotateCommand — records an R-key or TC-gizmo rotation of a Solid or an ImportedMesh for undo/redo.
 * (ADR-040, ADR-022; supersedes ADR-036 corner-snapshot approach)
 *
 * Stores start/end orientation (Quaternion) and _position (Vector3).
 * World corners are rebuilt by `restorePose()` — no corner snapshots needed.
 * Child CoordinateFrames follow automatically via ROS TF forward kinematics
 * when orientation is restored — no CF pose snapshots needed.
 *
 * @param {import('../domain/Solid.js').Solid|import('../domain/ImportedMesh.js').ImportedMesh} solidRef
 * @param {import('three').Quaternion} startOrientation  orientation before rotation
 * @param {import('three').Quaternion} endOrientation    orientation after rotation
 * @param {import('three').Vector3}   startPosition     _position before rotation
 * @param {import('three').Vector3}   endPosition       _position after rotation
 * @param {import('../service/SceneService.js').SceneService} sceneService
 * @param {() => void} onApplied  Called after each apply (e.g. _updateNPanel)
 * @returns {{label: string, execute(): void, undo(): void}}
 */
export function createSolidRotateCommand(solidRef, startOrientation, endOrientation, startPosition, endPosition, sceneService, onApplied) {
  function apply(orientation, position) {
    const obj = sceneService.scene.getObject(solidRef.id)
    if (!isTurnable(obj)) return
    obj.restorePose(position, orientation)
    obj.meshView.updateGeometry(obj.corners, obj.orientation)
    obj.meshView.updateBoxHelper()
    // Refresh all CF world poses immediately so the viewport is consistent
    sceneService._updateWorldPoses()
    sceneService.syncMountedPosition(solidRef.id)
    onApplied()
  }
  return {
    label: solidRef instanceof ImportedMesh ? 'Rotate Shape' : 'Rotate Solid',
    execute() { apply(endOrientation, endPosition) },
    undo()    { apply(startOrientation, startPosition) },
  }
}
