/**
 * MeasurePlacementHandler — manages M-key / Add→Measure placement flow.
 *
 * Encapsulates all measure placement state and the start/confirmPoint/cancel
 * lifecycle for the two-phase MeasureLine creation (click p1, click p2).
 *
 * Owned by AppController as this._measureHandler.
 * Accesses parent controller via this._ctrl.
 */

import * as THREE from 'three'
import { MeasureLine }     from '../../domain/MeasureLine.js'
import { CoordinateFrame } from '../../domain/CoordinateFrame.js'
import { collectSnapTargets } from '../../model/CuboidModel.js'
import { S_MEASURE_PLACING } from '../../core/editorStates.js'
import { pickBestSnapTarget } from '../snap/SnapSystem.js'
import { COLOR, hexNumber } from '../../theme/tokens.js'
import { inputWords } from '../../view/InputWords.js'
import { axisDifferenceText } from '../../view/MeasureWords.js'
import { lengthText } from '../../view/PanelNumbers.js'
import { MEASURE_KIND } from '../../domain/measurement.js'

/** The element a snapped point stands for, or null for a point that follows nothing (an imported shape, the ground). */
const refOf = (target) => (target?.objectId && Number.isInteger(target.index))
  ? Object.freeze({ objectId: target.objectId, type: target.type, index: target.index })
  : null

export class MeasurePlacementHandler {
  /**
   * @param {import('../AppController.js').AppController} ctrl
   */
  constructor(ctrl) {
    this._ctrl = ctrl

    /**
     * All mutable measure placement state — mirrored from AppController._measure.
     * AppController._measure must point to this.state after construction.
     * @type {object}
     */
    this.state = {
      /** @type {import('three').Vector3|null} fixed first endpoint */
      p1:            null,
      /** @type {import('three').Vector3|null} live cursor position (snapped) */
      p2:            null,
      /** @type {{label:string, position:import('three').Vector3, type:string, objectId:string, index:number}[]} */
      snapTargets:   [],
      snapping:      false,
      /** @type {{label:string, position:import('three').Vector3, type:string, objectId:string, index:number}|null} */
      snappedTarget: null,
      /** Anchor reference captured when p1 was confirmed (ADR-028).
       *  @type {{ objectId:string, type:string, index:number }|null} */
      p1Anchor:      null,
      /** Three.js Line for preview before entity is created */
      previewLine:   null,
      /** True while the user is holding a pointer down to snap a point */
      pressing:      false,
      /** MeshView used for snap candidate display (may differ from _meshView when active obj is MeasureLine) */
      snapMeshView:  null,
    }
  }

  // ── Public operation lifecycle ─────────────────────────────────────────────

  /**
   * Enters measure placement mode: click p1, then p2 to create a MeasureLine.
   * Exits edit mode if active, disables orbit on touch devices.
   */
  start() {
    const { _ctrl: ctrl } = this
    if (ctrl._scene.selectionMode === 'edit') ctrl.setMode('object')
    ctrl._opState.send('BEGIN_MEASURE')
    const s = this.state
    s.p1            = null
    s.p2            = null
    s.p1Anchor      = null
    s.snapTargets   = []
    s.snapping      = false
    s.snappedTarget = null
    // Snap display requires a MeshView with THREE.Points infrastructure.
    // MeasureLineView and CoordinateFrameView have no snap display infrastructure.
    // Fall back to any real MeshView-backed object for snap candidate rendering.
    const activeObj = ctrl._scene.activeObject
    const _isSnapCapable = o => !(o instanceof MeasureLine) && !(o instanceof CoordinateFrame)
    s.snapMeshView = (activeObj && _isSnapCapable(activeObj))
      ? activeObj.meshView
      : ([...ctrl._scene.objects.values()].find(_isSnapCapable)?.meshView ?? null)
    // On touch devices, disable orbit so single-finger touch places measure
    // points instead of orbiting the camera.  Use (pointer: coarse) rather
    // than innerWidth so that tablets and landscape phones are also covered.
    if (window.matchMedia('(pointer: coarse)').matches) ctrl._controls.enabled = false
    ctrl._uiView.setCursor('crosshair')
    this.updateStatus()
    ctrl._updateMobileToolbar()
  }

  /**
   * Cancels measure placement and restores normal view state.
   */
  cancel() {
    const { _ctrl: ctrl } = this
    if (!ctrl._opState.is(S_MEASURE_PLACING)) return
    const s = this.state
    s.p1            = null
    s.p2            = null
    s.p1Anchor      = null
    s.snapping      = false
    s.snappedTarget = null
    s.snapTargets   = []
    s.pressing      = false
    if (s.previewLine) {
      ctrl._sceneView.scene.remove(s.previewLine)
      s.previewLine.geometry.dispose()
      s.previewLine.material.dispose()
      s.previewLine = null
    }
    s.snapMeshView?.clearSnapDisplay()
    s.snapMeshView = null
    ctrl._opState.send('CANCEL')
    if (window.matchMedia('(pointer: coarse)').matches) ctrl._controls.enabled = true
    ctrl._uiView.setCursor('default')
    ctrl._refreshObjectModeStatus()
    ctrl._updateMobileToolbar()
  }

  /**
   * Confirms the current snapped cursor position as a measure point.
   * Phase 1: sets p1. Phase 2: creates the MeasureLine entity.
   * Called from _onPointerUp so mobile users can hold-to-snap before releasing.
   */
  confirmPoint() {
    const { _ctrl: ctrl } = this
    const s  = this.state
    const pt = this.pickPoint()
    if (!pt) return
    if (!s.p1) {
      // Phase 1 → Phase 2: record start point and its anchor (ADR-028)
      s.p1 = pt.clone()
      s.p1Anchor = refOf(s.snappedTarget)
      this.updateStatus()
    } else {
      // Phase 2: record end point → create entity
      const p2 = pt.clone()
      // Capture anchor refs before clearing state (ADR-028)
      const p2Anchor = refOf(s.snappedTarget)
      const p1Anchor = s.p1Anchor
      if (s.previewLine) {
        ctrl._sceneView.scene.remove(s.previewLine)
        s.previewLine.geometry.dispose()
        s.previewLine.material.dispose()
        s.previewLine = null
      }
      s.snapMeshView?.clearSnapDisplay()
      s.snapMeshView  = null
      ctrl._opState.send('CONFIRM')
      const p1            = s.p1
      s.p1            = null
      s.p2            = null
      s.p1Anchor      = null
      s.snapTargets   = []
      s.snapping      = false
      s.snappedTarget = null
      const obj = ctrl._service.createMeasureLine(
        p1, p2,
        ctrl._camera,
        ctrl._sceneView.renderer,
        document.body,
        { kind: MEASURE_KIND.DISTANCE, from: p1Anchor, to: p2Anchor },
      )
      ctrl._selMgr.selectOnly(obj.id)
      if (window.matchMedia('(pointer: coarse)').matches) ctrl._controls.enabled = true
      ctrl._uiView.setCursor('default')
      ctrl._refreshObjectModeStatus()
      ctrl._updateMobileToolbar()
    }
  }

  /**
   * Updates the status bar text to reflect the current measure placement phase.
   */
  updateStatus() {
    const { _ctrl: ctrl } = this
    if (!ctrl._opState.is(S_MEASURE_PLACING)) return
    const s = this.state
    if (!s.p1) {
      ctrl._uiView.setStatusRich([
        { text: 'Measure', bold: true, color: COLOR.measure },
        { text: inputWords('MEASURE_START'), color: COLOR.textSecondary },
        { text: inputWords('CANCEL'), color: COLOR.textSecondary },
      ])
    } else {
      const parts = [
        { text: 'Measure', bold: true, color: COLOR.measure },
        { text: inputWords('MEASURE_END'), color: COLOR.textSecondary },
      ]
      if (s.p2) {
        parts.push({ text: lengthText(s.p1.distanceTo(s.p2)), bold: true, color: COLOR.measure })
        parts.push({ text: axisDifferenceText(s.p1, s.p2), color: COLOR.textSecondary })
      }
      if (s.snapping && s.snappedTarget) {
        parts.push({ text: `Snap: ${s.snappedTarget.label}`, color: '#ff9800' })
      }
      parts.push({ text: inputWords('CANCEL'), color: COLOR.textSecondary })
      ctrl._uiView.setStatusRich(parts)
    }
  }

  /**
   * Finds the nearest V/E/F snap target to the current mouse cursor.
   * Returns the snapped world position (or ground-plane fallback).
   * Also updates this.state.snapping / snappedTarget / snapTargets.
   * @returns {import('three').Vector3|null}
   */
  pickPoint() {
    const { _ctrl: ctrl } = this
    const s  = this.state
    const mx = (ctrl._mouse.x + 1) / 2 * innerWidth
    const my = (-ctrl._mouse.y + 1) / 2 * innerHeight

    const targets = collectSnapTargets(ctrl._scene.objects, 'all')
    s.snapTargets = targets

    const bestTarget = pickBestSnapTarget(targets, mx, my, ctrl._camera)

    if (bestTarget) {
      s.snapping      = true
      s.snappedTarget = bestTarget
      return bestTarget.position.clone()
    }

    // Fallback: intersect ground plane (Z=0)
    s.snapping      = false
    s.snappedTarget = null
    ctrl._raycaster.setFromCamera(ctrl._mouse, ctrl._camera)
    const pt = new THREE.Vector3()
    if (ctrl._raycaster.ray.intersectPlane(ctrl._groundPlane, pt)) return pt
    return null
  }

  /**
   * Builds or updates the dashed preview line shown during measure placement phase 2.
   * @param {import('three').Vector3} p1
   * @param {import('three').Vector3} p2
   */
  updatePreview(p1, p2) {
    const { _ctrl: ctrl } = this
    const s   = this.state
    const pts = [p1.x, p1.y, p1.z, p2.x, p2.y, p2.z]
    if (!s.previewLine) {
      const geo = new THREE.BufferGeometry()
      const mat = new THREE.LineDashedMaterial({
        color: hexNumber(COLOR.measure), dashSize: 0.15, gapSize: 0.08, depthTest: false,
      })
      s.previewLine = new THREE.Line(geo, mat)
      s.previewLine.renderOrder = 1
      ctrl._sceneView.scene.add(s.previewLine)
    }
    const geo = s.previewLine.geometry
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    geo.attributes.position.needsUpdate = true
    s.previewLine.computeLineDistances()
  }
}
