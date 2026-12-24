/**
 * UIStateManager — N-panel, mobile toolbar, and status bar updates.
 *
 * Reads AppController state via ctrl.* and pushes to ctrl._uiView.
 * No state ownership — all state lives on AppController.
 *
 * Owned by AppController as this._uiStateMgr.
 */

import * as THREE from 'three'
import { Solid }           from '../domain/Solid.js'
import { Profile }         from '../domain/Profile.js'
import { ImportedMesh }    from '../domain/ImportedMesh.js'
import { MeasureLine }     from '../domain/MeasureLine.js'
import { CoordinateFrame } from '../domain/CoordinateFrame.js'
import { isOriginFrame } from '../domain/originFrame.js'
import { AnnotatedLine }   from '../domain/AnnotatedLine.js'
import { AnnotatedRegion } from '../domain/AnnotatedRegion.js'
import { isZone }          from '../domain/zone.js'
import { AnnotatedPoint }  from '../domain/AnnotatedPoint.js'
import { sizeOfCorners } from '../domain/hollowBody.js'
import { flowNodeOf } from '../domain/flowNode.js'
import { routeTrafficOf } from '../domain/traffic.js'
import { SpatialLink }     from '../domain/SpatialLink.js'
import { getCentroid }     from '../model/CuboidModel.js'
import { ICONS }           from '../view/UIView.js'
import { frameParentOptions } from './frameParentOptions.js'
import {
  gateGrab, gateEdit, gateStack, gateDelete,
  gateFrameTransform, gateFrameDelete, gateExtrudeRect,
} from '../view/ChromeGates.js'
import { createDeleteSpatialLinkCommand }     from '../command/DeleteSpatialLinkCommand.js'
import { createCreateCoordinateFrameCommand } from '../command/CreateCoordinateFrameCommand.js'
import {
  S_GRAB_ACTIVE, S_ROTATE_ACTIVE,
  S_MEASURE_PLACING, S_FRAME_PLACEMENT, S_LINK_MODE, S_MOUNT_PICKING,
} from '../core/editorStates.js'
import { npanelBodyFor } from '../view/SelectionKinds.js'

/**
 * The row ends an operation (Confirm / Cancel / Done). On a touch device it is
 * the only way out — a finger's release does not confirm (ADR-023 §6) — so it is
 * drawn at any width (`toolbarPresence`, Issue #491). Every other row is the
 * narrow layout's standing action row and is drawn only there.
 */
const EXIT_ROW = Object.freeze({ exit: true })

export class UIStateManager {
  /** @param {import('./AppController.js').AppController} ctrl */
  constructor(ctrl) {
    this._ctrl = ctrl
  }

  /**
   * The N panel's content, chosen by the SELECTION KIND (ADR-107 D6).
   *
   * The branch is a declaration table (`NPANEL_BY_SELECTION_KIND`), not an `if`
   * chain: an undeclared kind throws here rather than falling through to the
   * entity body, because a fall-through makes "the declared default" and "the
   * kind nobody thought about" indistinguishable (原則 #31).
   */
  updateNPanel() {
    const ctrl = this._ctrl
    if (!ctrl._uiView.nPanelVisible) return

    const body = npanelBodyFor(ctrl._selMgr.selection.kind).body
    if (body === 'variable') { this._updateNPanelForVariables(); return }
    // A grasp relation (ADR-164 D2): the body names WHICH relation; its rows are
    // read from the derived projection the panel subscribes to (the relation's
    // state can change under a still selection — a side deleted, re-pointed).
    if (body === 'relation') {
      ctrl._uiView.updateNPanelForRelation({ objectRef: [...ctrl._selMgr.relationRefs][0] ?? null })
      return
    }

    const obj = ctrl._activeObj
    if (!obj) return

    if (obj instanceof CoordinateFrame) {
      const frameLinks = ctrl._service.getLinksOf(obj.id)
      const frameUnreferenced = frameLinks.length === 0
      // The row says only that a frame is linked; which way each link runs is here.
      const linkOpts = {
        spatialLinks: frameLinks.length > 0 ? frameLinks : null,
        currentEntityId: obj.id,
        onDeleteSpatialLink: (linkId) => this._deleteLinkFromPanel(linkId),
        getEntityName: (id) => ctrl._scene.getObject(id)?.name ?? id,
      }
      if (isOriginFrame(obj)) {
        const wp = ctrl._service.worldPoseOf(obj.id)?.position ?? obj.translation
        ctrl._uiView.updateNPanelForFrame(
          { x: wp.x, y: wp.y, z: wp.z },
          { x: 0, y: 0, z: 0 },
          obj.name,
          true, null, null, frameUnreferenced,
          null, null, null, linkOpts,
        )
        return
      }
      const euler = new THREE.Euler().setFromQuaternion(obj.rotation, 'ZYX')
      const parentOptions = frameParentOptions(ctrl._scene, ctrl._service, obj)
      const childFrames = [...ctrl._scene.objects.values()]
        .filter(o => o instanceof CoordinateFrame && o.parentId === obj.id)
        .map(f => ({ id: f.id, name: f.name, unreferenced: ctrl._service.getLinksOf(f.id).length === 0 }))
      ctrl._uiView.updateNPanelForFrame(obj.translation, {
        x: THREE.MathUtils.radToDeg(euler.x),
        y: THREE.MathUtils.radToDeg(euler.y),
        z: THREE.MathUtils.radToDeg(euler.z),
      }, obj.name, false, parentOptions, obj.parentId, frameUnreferenced,
        childFrames,
        () => ctrl._promptAddFrame(obj.id),
        (fid) => ctrl._selMgr.selectOnly(fid),
        {
          ...linkOpts,
          robotRole: obj.robotRole ?? null,
          entityId:  obj.id,
          // The tcp's own declaration — what this robot grasps with (ADR-164 D1:
          // the HAND domain lives on the tcp's panel). null on any other frame.
          hand: ctrl._graspCtrl?.handDeclarationsOf(obj.id) ?? null,
          // The camera's own declaration (ADR-164 D3 — the VISION domain lives
          // on the camera's panel). null when the frame is not a camera.
          camera: ctrl._graspCtrl?.cameraDeclarationsOf(obj.id) ?? null,
        },
      )
      return
    }

    if (obj instanceof SpatialLink) {
      const src = ctrl._scene.getObject(obj.sourceId)
      const tgt = ctrl._scene.getObject(obj.targetId)
      const srcName = src?.name ?? obj.sourceId
      const tgtName = tgt?.name ?? obj.targetId
      ctrl._uiView.updateNPanelForSpatialLink(obj, srcName, tgtName, () => {
        const link = ctrl._scene.getLink(obj.id)
        if (!link) return
        ctrl._service.detachSpatialLink(obj.id)
        ctrl._commandStack.push(createDeleteSpatialLinkCommand(link, ctrl._service))
        ctrl._uiView.showToast('Link deleted')
        ctrl._updateNPanel()
      })
      return
    }

    if (obj instanceof Profile && obj.sketchRect) {
      const { p1, p2 } = obj.sketchRect
      const centroid = new THREE.Vector3((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, 0)
      const dims = new THREE.Vector3(Math.abs(p2.x - p1.x), Math.abs(p2.y - p1.y), 0)
      ctrl._uiView.updateNPanel(centroid, dims, obj.name, obj.description ?? '')
      return
    }

    const corners = ctrl._corners
    if (!corners.length) return
    const centroid = getCentroid(corners)
    const bMin = new THREE.Vector3(Infinity, Infinity, Infinity)
    const bMax = new THREE.Vector3(-Infinity, -Infinity, -Infinity)
    corners.forEach(c => { bMin.min(c); bMax.max(c) })
    const dims = new THREE.Vector3().subVectors(bMax, bMin)
    const locationEditable = typeof obj.move === 'function' && !(obj instanceof CoordinateFrame)
    const showIfcClass    = obj instanceof Solid || obj instanceof ImportedMesh
    const showPlaceType   = obj instanceof AnnotatedLine || obj instanceof AnnotatedRegion || obj instanceof AnnotatedPoint
    const placeTypeGeometry = obj instanceof AnnotatedLine   ? 'line'
      : obj instanceof AnnotatedRegion ? 'region'
      : obj instanceof AnnotatedPoint  ? 'point'
      : null
    const spatialLinks    = ctrl._service.getLinksOf(obj.id)
    const onDeleteSpatialLink = (linkId) => this._deleteLinkFromPanel(linkId)

    const showFrames = obj instanceof Solid || obj instanceof AnnotatedLine ||
      obj instanceof AnnotatedRegion || obj instanceof AnnotatedPoint
    let frames = null
    let onAddFrame = null
    let onSelectFrame = null
    if (showFrames) {
      frames = [...ctrl._scene.objects.values()]
        .filter(o => o instanceof CoordinateFrame && o.parentId === obj.id)
        .map(f => {
          const linksToFrame = ctrl._service.getLinksOf(f.id)
          return { id: f.id, name: f.name, unreferenced: linksToFrame.length === 0 }
        })
      onAddFrame = () => {
        const frame = ctrl._service.createCoordinateFrame(obj.id)
        if (!frame) return
        ctrl._commandStack.push(createCreateCoordinateFrameCommand(
          frame, ctrl._service,
          () => { ctrl._updateNPanel() },
          (id) => { ctrl._updateNPanel() },
        ))
        ctrl._uiView.showToast(`Frame "${frame.name}" added`)
        ctrl._updateNPanel()
      }
      onSelectFrame = (frameId) => {
        ctrl._selMgr.selectOnly(frameId)
      }
    }

    ctrl._uiView.updateNPanel(centroid, dims, obj.name, obj.description ?? '', {
      // A Solid's own size in its BODY frame, read as W/D/H (ADR-155 D4) — the
      // world box above is not W/D/H once the body is turned. A tray adds its cavity.
      bodySize:  obj instanceof Solid ? sizeOfCorners(obj.localCorners) : null,
      innerSize: obj instanceof Solid ? (obj.innerDimensions ?? null) : null,
      locationEditable,
      showIfcClass,
      ifcClass: showIfcClass ? (obj.ifcClass ?? null) : undefined,
      showPlaceType,
      placeType:        showPlaceType ? (obj.placeType ?? null) : undefined,
      placeTypeGeometry,
      spatialLinks:        spatialLinks.length > 0 ? spatialLinks : null,
      currentEntityId:     obj.id,
      onDeleteSpatialLink,
      getEntityName:       (id) => ctrl._scene.getObject(id)?.name ?? id,
      frames,
      onAddFrame,
      onSelectFrame,
      // What this object declares about itself — mass and centre of mass (ADR-164
      // D1: the WORKPIECE domain lives on the object's own panel). null when it is not
      // something a grasp can be for.
      work: obj instanceof Solid ? (ctrl._graspCtrl?.workDeclarationsOf(obj.id) ?? null) : null,
      // The cameras and hands this part can be asked about (ADR-197 S1b).
      sensing: obj instanceof Solid ? (ctrl._graspCtrl?.sensingDevicesFor(obj.id) ?? null) : null,
      // This Solid as a node of the material flow (ADR-181 S1). `declared: null` =
      // not declared a node (the editor offers to declare it). null for anything
      // that is not a Solid — only a Solid declares itself a node (Q1).
      flowNode: obj instanceof Solid ? { id: obj.id, declared: flowNodeOf(obj) } : null,
      // What passes along a Route (ADR-197 D11). null for anything that is not one.
      route: obj instanceof AnnotatedLine && routeTrafficOf(obj) ? { id: obj.id, ...routeTrafficOf(obj) } : null,
      // A zone's owner and the zones it overlaps (ADR-170 S3). null for anything
      // that is not a zone — a memo Region is not a place.
      zone: isZone(obj) ? (ctrl._zoneOwnershipCtrl?.panelFor(obj.id) ?? null) : null,
    })
  }

  /** The ✕ of a link listed in Properties: one undo step, then the list again. */
  _deleteLinkFromPanel(linkId) {
    const ctrl = this._ctrl
    const link = ctrl._scene.getLink(linkId)
    if (!link) return
    ctrl._service.detachSpatialLink(linkId)
    ctrl._commandStack.push(createDeleteSpatialLinkCommand(link, ctrl._service))
    ctrl._uiView.showToast('Link deleted')
    ctrl._updateNPanel()
  }

  /**
   * The panel body for a `variables` selection (ADR-107 D6) — what the floor's
   * matrix cell only summarises: who staked what, where the gap is, and which
   * scene entities the number is about.
   *
   * `shape` is the honest report of the 3-D answer this selection produced:
   * `band` (an undecided band was drawn), `entities` (no footprint, but the
   * constrained entities are dimmed in view), or `none`. The last one is a
   * legal outcome for a variable nothing spatial hangs off yet, and the panel
   * SAYS it — an unanswered gesture must never be silent (原則 #11), and the
   * three cases are declared rather than collapsed into a falsy default
   * (原則 #31).
   */
  _updateNPanelForVariables() {
    const ctrl = this._ctrl
    const svc  = ctrl._ctxService
    const doc  = svc?.getDoc?.() ?? null
    const matrix = svc?.loaded ? svc.projectMatrix() : null
    const ghostVars = new Set((svc?.loaded ? svc.projectGhosts() : []).map(g => g.variable))

    const variables = [...ctrl._selMgr.variableRefs].map(ref => {
      const decl     = (doc?.variables ?? []).find(v => v.ref === ref) ?? null
      const claims   = (doc?.requirements ?? [])
        .filter(r => (r.constrains ?? []).includes(ref))
        .map(r => ({
          requirement:   r.ref,
          actor:         r.by ?? null,
          negotiability: r.negotiability ?? null,
          admissible:    r.admissible?.interval ?? r.admissible?.region ?? null,
        }))
      const entityIds = svc?.entitiesConstrainedBy(ref) ?? []
      const entities  = entityIds.map(id => ({ id, name: ctrl._scene.getObject(id)?.name ?? id }))
      const shape = ghostVars.has(ref) ? 'band' : (entities.length > 0 ? 'entities' : 'none')
      return {
        ref,
        description: decl?.description ?? null,
        unit:        decl?.unit ?? null,
        summary:     matrix?.variableSummary?.[ref] ?? null,
        claims,
        entities,
        shape,
        onSelectEntity: (id) => ctrl._selMgr.selectOnly(id),
      }
    })

    ctrl._uiView.updateNPanelForVariable({ variables })
  }

  refreshUndoRedoState() {
    const ctrl = this._ctrl
    ctrl._uiView.setUndoRedoEnabled(
      ctrl._commandStack.canUndo,
      ctrl._commandStack.canRedo,
    )
    ctrl._retireStaleDeleteUndo()
  }

  updateMobileToolbar() {
    const ctrl = this._ctrl
    this.refreshUndoRedoState()
    const mode     = ctrl._scene.selectionMode
    const substate = ctrl._scene.editSubstate

    // A place tool is armed (ADR-103): the only extra affordance a drawing
    // gesture needs is a way OUT of it. Fixed slots — the row keeps its shape
    // (原則 #15).
    if (ctrl._placeToolCtrl.hasTool) {
      ctrl._uiView.setMobileToolbar([
        { icon: ICONS.cancel, label: 'Done', onClick: () => ctrl._placeToolCtrl.cancel(), danger: true },
        { spacer: true },
        { spacer: true },
        { spacer: true },
      ], EXIT_ROW)
      return
    }

    if (ctrl._opState.is(S_MEASURE_PLACING)) {
      ctrl._uiView.setMobileToolbar([
        { icon: ICONS.cancel, label: 'Cancel', onClick: () => ctrl._measureHandler.cancel(), danger: true },
        { spacer: true },
        { spacer: true },
        { spacer: true },
      ], EXIT_ROW)
      return
    }

    // Picking a link's target / a mount's frame. Esc was the only named way out,
    // and the row kept offering Grab / Edit / Delete, which do nothing here (#490).
    if (ctrl._opState.is(S_LINK_MODE) || ctrl._opState.is(S_MOUNT_PICKING)) {
      const cancel = ctrl._opState.is(S_LINK_MODE)
        ? () => ctrl._linkHandler.cancel()
        : () => ctrl._cancelMountPicking()
      ctrl._uiView.setMobileToolbar([
        { icon: ICONS.cancel, label: 'Cancel', onClick: cancel, danger: true },
        { spacer: true },
        { spacer: true },
        { spacer: true },
      ], EXIT_ROW)
      return
    }

    if (ctrl._opState.is(S_FRAME_PLACEMENT)) {
      ctrl._uiView.setMobileToolbar([
        { icon: ICONS.cancel, label: 'Cancel', onClick: () => ctrl._framePlacementHandler.cancel(), danger: true },
        { spacer: true },
        { spacer: true },
        { spacer: true },
      ], EXIT_ROW)
      return
    }

    if (ctrl._opState.is(S_ROTATE_ACTIVE)) {
      ctrl._uiView.setMobileToolbar([
        { icon: ICONS.cancel,  label: 'Cancel',  onClick: () => ctrl._rotateHandler.cancel(), danger: true },
        { icon: 'X', label: 'X', onClick: () => ctrl._rotateHandler.setAxis('x'), active: ctrl._rotateHandler.axis === 'x' },
        { icon: 'Y', label: 'Y', onClick: () => ctrl._rotateHandler.setAxis('y'), active: ctrl._rotateHandler.axis === 'y' },
        { icon: 'Z', label: 'Z', onClick: () => ctrl._rotateHandler.setAxis('z'), active: ctrl._rotateHandler.axis === 'z' },
        { icon: ICONS.confirm, label: 'Confirm', onClick: () => ctrl._rotateHandler.confirm() },
      ], EXIT_ROW)
      return
    }

    if (ctrl._opState.is(S_GRAB_ACTIVE)) {
      ctrl._uiView.setMobileToolbar([
        { icon: ICONS.cancel,  label: 'Cancel',  onClick: () => ctrl._grabHandler.cancel(), danger: true },
        { icon: 'X', label: 'X', onClick: () => ctrl._grabHandler.setAxis('x'), active: ctrl._grabHandler.axis === 'x' },
        { icon: 'Y', label: 'Y', onClick: () => ctrl._grabHandler.setAxis('y'), active: ctrl._grabHandler.axis === 'y' },
        { icon: 'Z', label: 'Z', onClick: () => ctrl._grabHandler.setAxis('z'), active: ctrl._grabHandler.axis === 'z' },
        // The face snap's own switch for touch (ADR-185 D1 — Alt on a keyboard).
        // A fixed 6th slot in this state, a spacer when the grabbed thing has no
        // faces to lay flat (原則 #15 — the slot count does not shift).
        ctrl._activeObj instanceof Solid
          ? { icon: ICONS.stack, label: ctrl._grabHandler.state.faceSnapOff ? 'No snap' : 'Snap', onClick: () => ctrl._grabHandler.toggleFaceSnap(), active: !ctrl._grabHandler.state.faceSnapOff }
          : { spacer: true },
        { icon: ICONS.confirm, label: 'Confirm', onClick: () => ctrl._grabHandler.confirm() },
      ], EXIT_ROW)
      return
    }

    if (mode === 'object') {
      const hasObj = ctrl._objSelected

      if (hasObj && ctrl._activeObj instanceof CoordinateFrame) {
        // disabled-as-quest (ADR-065 named rule 5): the disable flag and the
        // rendered reason both come from ONE gate-predicate return value.
        const gFrame  = gateFrameTransform(ctrl._activeObj)
        const gDelete = gateFrameDelete(ctrl._activeObj)
        ctrl._uiView.setMobileToolbar([
          { icon: ICONS.frame,  label: 'Add Frame', onClick: () => ctrl._promptAddFrame(ctrl._scene.activeId) },
          { icon: ICONS.grab,   label: 'Move',      onClick: () => ctrl._grabHandler.start(),                                              disabled: !gFrame.enabled, reason: gFrame.reason },
          { spacer: true },
          { icon: ICONS.delete, label: 'Delete',    onClick: () => ctrl._deleteObject(ctrl._scene.activeId), danger: gDelete.enabled, disabled: !gDelete.enabled, reason: gDelete.reason },
          { icon: ICONS.rotate, label: 'Rotate',    onClick: () => ctrl._rotateHandler.start(true),                                              disabled: !gFrame.enabled, reason: gFrame.reason },
        ])
        return
      }

      const _isAnnotated = o => o instanceof AnnotatedLine || o instanceof AnnotatedRegion || o instanceof AnnotatedPoint
      const _isSpatialLink = o => o instanceof SpatialLink
      if (hasObj && _isSpatialLink(ctrl._activeObj)) {
        ctrl._uiView.setMobileToolbar([
          { spacer: true }, { spacer: true },
          { icon: ICONS.delete, label: 'Delete', onClick: () => ctrl._deleteObject(ctrl._scene.activeId), danger: true },
          { spacer: true }, { spacer: true },
        ])
        return
      }
      if (hasObj && _isAnnotated(ctrl._activeObj)) {
        ctrl._uiView.setMobileToolbar([
          { icon: ICONS.grab,   label: 'Grab',   onClick: () => ctrl._grabHandler.start() },
          { spacer: true },
          { icon: ICONS.delete, label: 'Delete', onClick: () => ctrl._deleteObject(ctrl._scene.activeId), danger: true },
          { spacer: true },
        ])
        return
      }

      // disabled-as-quest (ADR-065 named rule 5): each button's disable flag
      // and rendered reason derive from the SAME gate-predicate return value
      // (ChromeGates — the type-capability contracts, PHILOSOPHY #2/#25).
      const sel       = hasObj ? ctrl._activeObj : null
      const gGrab     = gateGrab(sel)
      const gEdit     = gateEdit(sel)
      const gDelete   = gateDelete(sel)
      const gStack    = gateStack(sel)
      const canRotate = hasObj && ctrl._activeObj instanceof Solid
      ctrl._uiView.setMobileToolbar([
        {
          icon: ICONS.add, label: 'Add',
          onClick: () => {
            const canAddFrame = ctrl._objSelected && !(ctrl._activeObj instanceof MeasureLine) && !(ctrl._activeObj instanceof ImportedMesh)
            ctrl._uiView.showAddMenu(
              window.innerWidth / 2, window.innerHeight / 2, {
                onBox:        () => ctrl._addObject('box'),
                onSketch:     () => ctrl._addObject('sketch'),
                onMeasure:    () => ctrl._addObject('measure'),
                onImportStep: () => ctrl._triggerStepImport(),
                onFrame:      canAddFrame ? () => ctrl._addObject('frame') : undefined,
                onRobot:      (modelId) => ctrl._addRobot(modelId),
                onCamera:     () => ctrl._addObject('camera'),
                onPlace:      (type) => ctrl._placeToolCtrl.setTool(type),
                // Parametric assets (ADR-106 D3): shaping a jig / conveyor / cell floor
                // is modelling, so its entrance is the same one every other object uses.
                onAsset:      (assetId) => ctrl._ctxCtrl.openAssetViewer(assetId),
              })
          },
        },
        { icon: ICONS.grab,      label: 'Grab',   onClick: () => ctrl._grabHandler.start(),                                        disabled: !gGrab.enabled,   reason: gGrab.reason },
        { icon: ICONS.edit,      label: 'Edit',   onClick: () => ctrl.setMode('edit'),                                             disabled: !gEdit.enabled,   reason: gEdit.reason },
        { icon: ICONS.delete,    label: 'Delete', onClick: () => ctrl._deleteObject(ctrl._scene.activeId), danger: hasObj,         disabled: !gDelete.enabled, reason: gDelete.reason },
        canRotate
          ? { icon: ICONS.rotate, label: 'Rotate', onClick: () => ctrl._rotateHandler.start(true) }
          // Stack assist is ON by default (ADR-071); the button is the DISABLE
          // toggle — its label names the current mode so the escape state is
          // legible ('Free' = assist off, tap to restore).
          : { icon: ICONS.stack,  label: ctrl._grabHandler.stackMode ? 'Stack' : 'Free', onClick: () => { ctrl._grabHandler.toggleStackMode(); this.updateMobileToolbar() }, active: ctrl._grabHandler.stackMode, disabled: !gStack.enabled, reason: gStack.reason },
      ])
      return
    }

    if (substate === '2d-sketch') {
      const hasRect = ctrl._sketch.p1 && ctrl._sketch.p2 &&
        (Math.abs(ctrl._sketch.p2.x - ctrl._sketch.p1.x) > 0.01 ||
         Math.abs(ctrl._sketch.p2.y - ctrl._sketch.p1.y) > 0.01)
      const gExtrude = gateExtrudeRect(hasRect)
      ctrl._uiView.setMobileToolbar([
        { icon: ICONS.back,    label: 'Object',  onClick: () => ctrl.setMode('object') },
        { spacer: true },
        { spacer: true },
        { icon: ICONS.extrude, label: 'Extrude', onClick: () => ctrl._enterExtrudePhase(), disabled: !gExtrude.enabled, reason: gExtrude.reason },
      ], EXIT_ROW)
      return
    }

    if (substate === '2d-extrude') {
      ctrl._uiView.setMobileToolbar([
        { icon: ICONS.cancel,  label: 'Cancel',  onClick: () => ctrl._cancelExtrudePhase(), danger: true },
        { spacer: true },
        { spacer: true },
        { icon: ICONS.confirm, label: 'Confirm', onClick: () => ctrl._confirmExtrudePhase() },
      ], EXIT_ROW)
      return
    }

    if (substate === '3d') {
      const em = ctrl._editSelectMode
      ctrl._uiView.setMobileToolbar([
        { icon: ICONS.back,   label: 'Object', onClick: () => ctrl.setMode('object') },
        { icon: ICONS.vertex, label: 'Vertex', onClick: () => ctrl._editSelHandler.setEditSelectMode('vertex'), active: em === 'vertex' },
        { icon: ICONS.edge,   label: 'Edge',   onClick: () => ctrl._editSelHandler.setEditSelectMode('edge'),   active: em === 'edge' },
        { icon: ICONS.face,   label: 'Face',   onClick: () => ctrl._editSelHandler.setEditSelectMode('face'),   active: em === 'face' },
      ])
    }

    if (substate === '1d') {
      ctrl._uiView.setMobileToolbar([
        { icon: ICONS.back, label: 'Object', onClick: () => ctrl.setMode('object') },
        { spacer: true },
        { spacer: true },
        { spacer: true },
      ])
    }
  }

  refreshObjectModeStatus() {
    const ctrl = this._ctrl
    if (!ctrl._objSelected || !ctrl._activeObj) {
      ctrl._uiView.setStatus('')
      return
    }
    const isReadOnly = ctrl._activeObj instanceof ImportedMesh
    const parts = [
      { text: ctrl._activeObj.name, bold: true, color: '#e8e8e8' },
      { text: 'selected', color: '#888' },
    ]
    if (isReadOnly) {
      parts.push({ text: 'read-only', color: '#ff9800' })
    }
    ctrl._uiView.setStatusRich(parts)
    ctrl._uiView.appendInfoHint(
      ctrl._activeObj instanceof CoordinateFrame ? 'R' : null,
      'Rotate',
    )
  }

  refreshEditMode1DStatus() {
    const ctrl = this._ctrl
    ctrl._uiView.setStatusRich([
      { text: 'Edit Mode · 1D', bold: true, color: '#e8e8e8' },
      { text: 'Drag an endpoint to reposition', color: '#555' },
    ])
  }

  updateExtrudePhaseStatus() {
    const ctrl = this._ctrl
    const parsed = parseFloat(ctrl._extrudePhase.inputStr)
    const height = ctrl._extrudePhase.hasInput
      ? (isNaN(parsed) ? 0 : parsed)
      : ctrl._extrudePhase.height
    const parts = [{ text: 'Extrude', bold: true, color: '#ffffff' }]
    if (ctrl._extrudePhase.hasInput) {
      parts.push({ text: ctrl._extrudePhase.inputStr + '_', color: '#ffeb3b' })
    } else {
      parts.push({ text: `H: ${height.toFixed(3)}`, color: '#ffeb3b' })
    }
    ctrl._uiView.setStatusRich(parts)
  }
}
