/**
 * FaceExtrudeHandler — manages E-key face extrusion in Edit Mode · 3D.
 *
 * Encapsulates all face-extrude state and the start/applyPreview/confirm/cancel
 * lifecycle. Snap-to-geometry is handled via trySnap().
 *
 * Owned by AppController as this._faceExtrudeHandler.
 * Accesses parent controller via this._ctrl.
 *
 * State machine: S_FACE_EXTRUDE ∈ AppController._opState.
 * Triggered by: E key (keyboard), tap on face (touch auto-start).
 */

import * as THREE from 'three'
import { Solid }                    from '../../domain/Solid.js'
import { S_FACE_EXTRUDE, S_OBJECT_IDLE } from '../../core/editorStates.js'
import { computeOutwardFaceNormal, collectSnapTargets } from '../../model/CuboidModel.js'
import { ExtrudeFrontView }         from '../../view/ExtrudeFrontView.js'
import { prefersReducedMotion }     from '../../theme/motion.js'
import { mm }                       from '../../domain/worldUnits.js'
import { isContainer, sizeOfCorners, trayAfterTyping } from '../../domain/hollowBody.js'
import { inputWords } from '../../view/InputWords.js'
import { COLOR } from '../../theme/tokens.js'

/** The face of a body on the `side` (1 / -1) of its own `axis`: the one whose corners all lie furthest that way. */
const faceTowards = (solid, axis, side) => {
  const reach = face => face.vertices.reduce((sum, v) => sum + side * solid.localCorners[solid.vertices.indexOf(v)][axis], 0)
  return solid.faces.reduce((far, face) => (reach(face) > reach(far) ? face : far))
}

/**
 * Face-extrude snap radius — **15 mm** (ADR-137 D1/D2「宣言された物理長」).
 *
 * How far the pointer-driven extrude distance may sit from a target's aligned
 * distance and still snap to it. Compared against a WORLD distance along the
 * face normal (`|snappedDist - rawDist|`), so it carries a unit and must declare
 * it — before ADR-137 it was a bare `0.15` labelled only "world units".
 *
 * **Why 15 and not 150.** The old `0.15` was authored when the boot cube was
 * `±1` and its own comment called that "a 1 m cube", i.e. 15% of the default
 * object. Reading `0.15` as an absolute 0.15 m would give 150 mm — larger than
 * the whole 100 mm default cube, so every drag would snap. But that reading was
 * never coherent for the scene content either: Layout DSL geometry has always
 * been mm, so for those objects the threshold was 0.15 mm and snapping was
 * already dead. What users actually experienced when this worked was "15% of the
 * default object", and that is what is preserved here.
 *
 * Not screen-space (`*_PX`, the kind `SnapSystem` / `GrabOperationHandler` use):
 * that would be the better long-term shape, but it needs the projection at this
 * call site, which this ADR does not undertake.
 */
const SNAP_THRESHOLD = mm(15)

export class FaceExtrudeHandler {
  /**
   * @param {import('../AppController.js').AppController} ctrl
   */
  constructor(ctrl) {
    this._ctrl = ctrl

    /**
     * All mutable face-extrude state — mirrors the old AppController._faceExtrude.
     * @type {object}
     */
    this.state = {
      /** @type {import('../../graph/Face.js').Face|null} The face being extruded. */
      face:          null,
      /** World-space face corner snapshots at drag start (for snap display). */
      savedCorners:  [],
      /** Body-frame face corner snapshots at drag start (for extrudeFace call). ADR-040 */
      savedLocalFaceCorners: [],
      /** World face normal — used for drag-plane dot product. @type {THREE.Vector3} */
      normal:        new THREE.Vector3(),
      /** Body-frame face normal — passed to Solid.extrudeFace(). @type {THREE.Vector3} */
      localNormal:   new THREE.Vector3(),
      /** Current signed extrusion distance (world units) the pointer asks for. */
      dist:          0,
      /** The distance actually applied after the floor (ADR-169) — what is drawn. */
      appliedDist:   0,
      /** Drag plane aligned with the face normal; mouse ray intersects this. */
      dragPlane:     new THREE.Plane(),
      /** World-space drag start point (ray × dragPlane at operation start). */
      startPoint:    new THREE.Vector3(),
      /** Numeric distance string typed by the user; empty when mouse-driven. */
      inputStr:      '',
      /** True when the user has typed at least one digit. */
      hasInput:      false,
      /** True when the current dist is locked to a snap target. */
      snapping:      false,
      /** @type {{position: THREE.Vector3, type: string}|null} The locked snap target, or null. */
      snappedTarget: null,
      /** @type {{position: THREE.Vector3, type: string}[]} All snap candidates from last trySnap(). */
      snapTargets:   [],
    }

    /**
     * Growth-front rim of the face being extruded (ADR-080 Phase 2, Tier A).
     * Lifetime is owned HERE (start → confirm/cancel via _resetState) — a
     * tracked persistent view, deliberately NOT a MotionGovernor transient.
     * @type {ExtrudeFrontView|null}
     */
    this._front = null
    /** Committed dist at the previous preview step (velocity derivation). */
    this._lastDist = 0
    /** performance.now() ms of the previous preview step, or null. */
    this._lastMoveMs = null
  }

  // ── Convenience getters ───────────────────────────────────────────────────

  get hasInput() { return this.state.hasInput }

  // ── Public operation lifecycle ────────────────────────────────────────────

  /**
   * Starts face extrude for the given face.
   * Initialises the drag plane, saves corner snapshots, collects snap targets.
   * @param {import('../../graph/Face.js').Face} face
   */
  start(face) {
    const { _ctrl: ctrl } = this
    const obj = ctrl._activeObj
    if (!(obj instanceof Solid)) return
    if (!ctrl._opState.send('BEGIN_FACE_EXTRUDE')) return

    const s = this.state
    s.face         = face
    s.dist         = 0
    s.inputStr     = ''
    s.hasInput     = false
    s.snapping     = false
    s.snappedTarget = null

    // Snapshot world-space face corners (for snap display centroid computation)
    s.savedCorners = face.vertices.map(v => v.position.clone())

    // Snapshot body-frame face corners (ADR-040: Solid mutation uses localCorners)
    const vIdx = face.vertices.map(v => obj.vertices.indexOf(v))
    s.savedLocalFaceCorners = vIdx.map(i => obj.localCorners[i].clone())

    // Compute world face normal (for drag distance dot product)
    const worldNormal = computeOutwardFaceNormal(obj.corners, face.index)
    s.normal.copy(worldNormal)

    // Compute body-frame face normal (for Solid.extrudeFace)
    // Body-frame normal = worldNormal rotated by the inverse of Solid orientation
    const invQ = obj.orientation.clone().conjugate()
    s.localNormal.copy(worldNormal).applyQuaternion(invQ)

    // Drag plane: passes through the face center, normal = camera direction
    // projected onto the face normal plane (allows Z variation along normal).
    const faceCenter = s.savedCorners
      .reduce((a, c) => a.add(c), new THREE.Vector3())
      .divideScalar(s.savedCorners.length)
    const camDir = new THREE.Vector3()
    ctrl._camera.getWorldDirection(camDir)
    // Use a plane whose normal is perpendicular to both the face normal and camDir,
    // so that horizontal mouse movement maps cleanly to extrusion distance.
    // Fallback: if camDir is nearly parallel to face normal, use camDir directly.
    let planeNormal = new THREE.Vector3().crossVectors(s.normal, camDir).cross(s.normal)
    if (planeNormal.lengthSq() < 0.001) planeNormal = camDir.clone()
    else planeNormal.normalize()
    s.dragPlane.setFromNormalAndCoplanarPoint(planeNormal, faceCenter)

    // Capture the ray intersection on drag plane as the start point
    ctrl._raycaster.setFromCamera(ctrl._mouse, ctrl._camera)
    const pt = new THREE.Vector3()
    if (ctrl._raycaster.ray.intersectPlane(s.dragPlane, pt)) {
      s.startPoint.copy(pt)
    } else {
      s.startPoint.copy(faceCenter)
    }

    // Collect snap targets from all other objects in the scene
    s.snapTargets = collectSnapTargets(ctrl._scene.objects, 'all', new Set([ctrl._scene.activeId]))

    // Growth front: rim the face for the whole operation (reduced-motion is
    // sampled once per spawn from the single boundary — per-spawn discipline).
    this._front?.dispose()
    this._front = new ExtrudeFrontView(ctrl._sceneView.scene, { reduced: prefersReducedMotion() })
    this._front.update(s.savedCorners)
    this._lastDist = 0
    this._lastMoveMs = null

    ctrl._controls.enabled = false
    this.updateStatus()
    if (window.matchMedia('(pointer: coarse)').matches) ctrl._updateMobileToolbar()
  }

  /**
   * A finger comes down again while the face is held: the pull goes on from where it stands,
   * in place of a number typed before.
   */
  resume() {
    const { _ctrl: ctrl } = this
    const s = this.state
    s.dist     = s.appliedDist
    s.inputStr = ''
    s.hasInput = false
    ctrl._raycaster.setFromCamera(ctrl._mouse, ctrl._camera)
    const pt = new THREE.Vector3()
    if (ctrl._raycaster.ray.intersectPlane(s.dragPlane, pt)) s.startPoint.copy(pt).addScaledVector(s.normal, -s.dist)
    ctrl._updateMobileToolbar()
  }

  /**
   * Applies the current extrusion distance to the active Solid.
   * Uses the mouse-driven dist (state.dist) — not the typed input.
   */
  applyPreview() {
    const { _ctrl: ctrl } = this
    const s   = this.state
    const obj = ctrl._activeObj
    if (!ctrl._opState.is(S_FACE_EXTRUDE)) return
    if (!(obj instanceof Solid) || !s.face) return
    // The service applies the floor (ADR-169) and says what it applied.
    s.appliedDist = ctrl._service.applyPreviewFaceExtrude(obj, s.face, s.savedLocalFaceCorners, s.localNormal, s.dist)
    this._syncFront(s.appliedDist)
  }

  /**
   * Applies the current extrusion distance from the typed input string.
   * Falls back to applyPreview() if the input is invalid.
   */
  applyFromInput() {
    const { _ctrl: ctrl } = this
    const s   = this.state
    const obj = ctrl._activeObj
    if (!ctrl._opState.is(S_FACE_EXTRUDE)) return
    if (!(obj instanceof Solid) || !s.face) return
    const parsed = parseFloat(s.inputStr)
    const dist   = isNaN(parsed) ? 0 : parsed
    s.appliedDist = ctrl._service.applyPreviewFaceExtrude(obj, s.face, s.savedLocalFaceCorners, s.localNormal, dist)
    this._syncFront(s.appliedDist)
  }

  /**
   * Confirms the extrusion, records an undo command, and exits face-extrude mode.
   */
  confirm() {
    const { _ctrl: ctrl } = this
    if (!ctrl._opState.is(S_FACE_EXTRUDE)) return
    const s   = this.state
    const obj = ctrl._activeObj

    // Apply final distance from input or mouse
    const requested = s.hasInput ? (parseFloat(s.inputStr) || 0) : s.dist

    if (obj instanceof Solid && s.face) {
      // Commit what the floor allowed (ADR-169), so undo/redo replay exactly
      // the shape the user saw — restoration does not re-clamp.
      const dist = ctrl._service.applyPreviewFaceExtrude(obj, s.face, s.savedLocalFaceCorners, s.localNormal, requested)

      // Record undo snapshot — store corner delta as a post-hoc command
      const endCorners = obj.corners.map(c => c.clone())
      // Reconstruct start corners from savedLocalFaceCorners being at dist=0
      const startLocalCorners = [...obj.localCorners]  // current localCorners ARE the committed ones
      // Use a simple inline undo command: re-extrude with saved data
      const face              = s.face
      const savedLocalFC      = s.savedLocalFaceCorners.map(c => c.clone())
      const localNormal       = s.localNormal.clone()
      const commitDist        = dist
      const service           = ctrl._service
      const cmd = {
        label: 'Face Extrude',
        execute() {
          service.restoreFaceExtrude(obj, face, savedLocalFC, localNormal, commitDist)
        },
        undo() {
          service.restoreFaceExtrude(obj, face, savedLocalFC, localNormal, 0)
        },
      }
      this._finish()
      this._record(obj, cmd)
      return
    }
    this._finish()
  }

  /** Keep a change of size: as a step, or in the document for a body it holds. */
  _record(obj, cmd) {
    const { _ctrl: ctrl } = this
    // A body the document holds has its size there (ADR-240). Writing it makes the body anew, so
    // its faces are let go of first, and offered again after.
    const recorded = ctrl._ctxCtrl?.pulledSizeOf?.(obj.id) ?? null
    if (recorded === null) { ctrl._commandStack.push(cmd); return }
    if (!recorded.write) { cmd.undo(); return }
    const editing = ctrl._scene.selectionMode === 'edit'
    if (editing) ctrl.setMode('object')
    recorded.write().then(() => { if (editing && ctrl._activeObj?.id === obj.id && ctrl._scene.selectionMode === 'object') ctrl.setMode('edit') })
  }

  /**
   * Give the selected body the size that was typed (#621): the same faces are pulled, so the same
   * floor, step and document are asked. What stays is what a tied size keeps first (ADR-240 D1):
   * the bottom for its height, the middle for its width and depth. A tray's inside goes with it
   * (`trayAfterTyping`), or is what was typed.
   * @param {'x'|'y'|'z'} axis  of the body  @param {number} size  mm, more than 0
   * @param {{inside?: boolean}} [which]  the size of a tray's inside
   */
  typeSize(axis, size, { inside = false } = {}) {
    const { _ctrl: ctrl } = this, obj = ctrl._activeObj
    if (!(obj instanceof Solid) || !ctrl._opState.is(S_OBJECT_IDLE)) return
    const outer = sizeOfCorners(obj.localCorners), inner = obj.innerDimensions
    if (inside && !isContainer(obj)) return
    const grow = inside ? 0 : size - outer[axis]
    if (inside ? size === inner[axis] : grow === 0) return
    const tray = inner && trayAfterTyping({ outer, inner }, axis, size, inside)
    if (tray?.refusal) { ctrl._uiView.showToast(tray.refusal, { type: 'warn' }); ctrl._updateNPanel(); return }
    const pulls = (inside ? [] : axis === 'z' ? [[1, grow]] : [[1, grow / 2], [-1, grow / 2]]).map(([side, by]) => {
      const face = faceTowards(obj, axis, side), normal = new THREE.Vector3()
      normal[axis] = side
      return { face, normal, by, start: face.vertices.map(v => obj.localCorners[obj.vertices.indexOf(v)].clone()) }
    })
    for (const p of pulls) p.by = ctrl._service.applyPreviewFaceExtrude(obj, p.face, p.start, p.normal, p.by)
    // What the floor allowed is what the inside goes along with.
    const inside1 = tray && (inside ? tray.inner : { ...inner, [axis]: inner[axis] + pulls.reduce((sum, p) => sum + p.by, 0) })
    const put = share => {
      pulls.forEach(p => ctrl._service.restoreFaceExtrude(obj, p.face, p.start, p.normal, p.by * share))
      if (tray) ctrl._service.setInnerDimensions(obj, share ? inside1 : inner)
    }
    put(1)
    this._record(obj, { label: 'Size', execute: () => { put(1); ctrl._updateNPanel() }, undo: () => { put(0); ctrl._updateNPanel() } })
    ctrl._updateNPanel()
  }

  _finish() {
    const { _ctrl: ctrl } = this
    // Clear snap display
    if (ctrl._meshView) ctrl._meshView.clearSnapDisplay()

    this._resetState()
    ctrl._opState.send('CONFIRM')
    ctrl._controls.enabled = true
    ctrl._refreshObjectModeStatus()
    if (window.matchMedia('(pointer: coarse)').matches) ctrl._updateMobileToolbar()
  }

  /**
   * Cancels the face extrusion, restoring the Solid to its pre-extrude shape.
   */
  cancel() {
    const { _ctrl: ctrl } = this
    if (!ctrl._opState.is(S_FACE_EXTRUDE)) return
    const s   = this.state
    const obj = ctrl._activeObj

    // Restore original shape by re-extruding at dist = 0
    if (obj instanceof Solid && s.face) {
      ctrl._service.restoreFaceExtrude(obj, s.face, s.savedLocalFaceCorners, s.localNormal, 0)
    }

    // Clear snap display
    if (ctrl._meshView) ctrl._meshView.clearSnapDisplay()

    this._resetState()
    ctrl._opState.send('CANCEL')
    ctrl._controls.enabled = true
    ctrl._refreshObjectModeStatus()
    if (window.matchMedia('(pointer: coarse)').matches) ctrl._updateMobileToolbar()
  }

  /**
   * Updates the status bar text to reflect the current face-extrude operation.
   */
  updateStatus() {
    const { _ctrl: ctrl } = this
    const s = this.state
    const parts = [{ text: 'Extrude Face', bold: true, color: '#ffffff' }]
    if (s.hasInput) {
      parts.push({ text: s.inputStr + '_', color: '#ffeb3b' })
    } else {
      parts.push({ text: `D: ${s.appliedDist.toFixed(3)}`, color: '#ffeb3b' })
    }
    if (s.snapping && s.snappedTarget) {
      parts.push({ text: `Snapped: ${s.snappedTarget.type}`, color: '#69f0ae' })
    }
    parts.push({ text: inputWords('FACE_DRAG_END'), color: COLOR.textSecondary })
    ctrl._uiView.setStatusRich(parts)
  }

  /**
   * Tries to snap `rawDist` to the nearest relevant snap target on the face normal axis.
   * Updates state.snapping and state.snappedTarget.
   * @param {number} rawDist  Unsnapped distance from startPoint along face normal
   * @returns {number}        Snapped (or unchanged) distance
   */
  trySnap(rawDist) {
    const { _ctrl: ctrl } = this
    const s   = this.state
    const obj = ctrl._activeObj
    if (!(obj instanceof Solid) || !s.face) return rawDist

    // Face center after applying rawDist
    const faceCenter = s.savedCorners
      .reduce((a, c) => a.add(c), new THREE.Vector3())
      .divideScalar(s.savedCorners.length)
    const projectedCenter = faceCenter.clone().addScaledVector(s.normal, rawDist)

    // Test each snap target: project its position onto the face normal axis
    // and check if the distance is within the snap threshold.
    let bestDist  = rawDist
    let bestSnap  = null
    let bestDelta = Infinity

    for (const t of s.snapTargets) {
      // Project the target onto the face normal: signed dist from face center
      const snappedDist = t.position.clone().sub(faceCenter).dot(s.normal)
      const screenDelta = Math.abs(snappedDist - rawDist)
      if (screenDelta < SNAP_THRESHOLD && screenDelta < bestDelta) {
        bestDelta = screenDelta
        bestDist  = snappedDist
        bestSnap  = t
      }
    }

    s.snapping     = bestSnap !== null
    s.snappedTarget = bestSnap
    return bestDist
  }

  /**
   * Per-frame hook from `AppController._animate`: lets the growth-front glow
   * decay while the drag is still (P2 余韻). No-op outside face extrude.
   * @param {number} t loop clock, seconds
   */
  tick(t) {
    this._front?.tick(t)
  }

  // ── Private ──────────────────────────────────────────────────────────────

  /**
   * Repositions the rim onto the face's current world corners and feeds the
   * velocity of this preview step into the intensity dynamics.
   * @param {number} dist the extrusion distance just applied
   */
  _syncFront(dist) {
    if (!this._front) return
    const s = this.state
    if (s.face) this._front.update(s.face.vertices.map(v => v.position))
    const now = performance.now()
    if (this._lastMoveMs !== null) {
      const dt = (now - this._lastMoveMs) / 1000
      if (dt > 0) this._front.bump((dist - this._lastDist) / dt, dt)
    }
    this._lastDist = dist
    this._lastMoveMs = now
  }

  _resetState() {
    this._front?.dispose()
    this._front = null
    this._lastDist = 0
    this._lastMoveMs = null
    const s = this.state
    s.face                  = null
    s.savedCorners          = []
    s.savedLocalFaceCorners = []
    s.normal.set(0, 0, 0)
    s.localNormal.set(0, 0, 0)
    s.dist                  = 0
    s.appliedDist           = 0
    s.inputStr              = ''
    s.hasInput              = false
    s.snapping              = false
    s.snappedTarget         = null
    s.snapTargets           = []
  }
}
