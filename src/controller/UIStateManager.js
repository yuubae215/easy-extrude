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
import { isRobotBaseFrame, isRobotTcpFrame, robotNameOf } from '../domain/robotFrames.js'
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
  gateGrab, gateRotate, gateEdit, gateStack, gateDelete, gateExtrudeRect, gateMeasureFilter, gateMeasureKeep,
} from '../view/ChromeGates.js'
import { toolbarRow } from '../view/ToolbarRow.js'
import { createCreateCoordinateFrameCommand } from '../command/CreateCoordinateFrameCommand.js'
import {
  S_FACE_EXTRUDE, S_GRAB_ACTIVE, S_ROTATE_ACTIVE,
  S_MEASURE_PLACING, S_FRAME_PLACEMENT, S_LOOK_AREA_DRAW, S_LINK_MODE, S_MOUNT_PICKING,
} from '../core/editorStates.js'
import { npanelBodyFor } from '../view/SelectionKinds.js'

/**
 * The row ends an operation (Confirm / Cancel / Done). On a touch device it is
 * the only way out — a finger's release does not confirm (ADR-023 §6) — so it is
 * drawn at any width (`toolbarPresence`, Issue #491). Every other row is the
 * narrow layout's standing action row and is drawn only there.
 */
const EXIT_ROW = Object.freeze({ exit: true })

/** How something is turned, in degrees about X, Y and Z, as the panel reads and takes it. @param {THREE.Quaternion} turn */
const degreesOf = (turn) => {
  const { x, y, z } = new THREE.Euler().setFromQuaternion(turn, 'ZYX'), degrees = THREE.MathUtils.radToDeg
  return { x: degrees(x), y: degrees(y), z: degrees(z) }
}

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

    // Nothing selected, nothing said: the numbers of a thing that is gone, or no longer
    // selected, are not left standing (Issue 609). Edit Mode selects parts of the active
    // entity, so there the panel is about that entity.
    const edited = body === 'editedEntity' && ctrl._scene.selectionMode === 'edit'
    const obj = body === 'activeEntity' || edited ? ctrl._activeObj : null
    if (!obj) { ctrl._uiView.clearNPanel(); return }

    if (obj instanceof CoordinateFrame) {
      const frameLinks = ctrl._service.getLinksOf(obj.id)
      const frameUnreferenced = frameLinks.length === 0
      // The row says only that a frame is linked; which way each link runs is here.
      const linkOpts = {
        spatialLinks: frameLinks.length > 0 ? frameLinks : null,
        currentEntityId: obj.id,
        onDeleteSpatialLink: (linkId) => this._ctrl._linkHandler.disconnect(linkId),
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
      const parentOptions = frameParentOptions(ctrl._scene, ctrl._service, obj)
      const childFrames = [...ctrl._scene.objects.values()]
        .filter(o => o instanceof CoordinateFrame && o.parentId === obj.id)
        .map(f => ({ id: f.id, name: f.name, unreferenced: ctrl._service.getLinksOf(f.id).length === 0 }))
      ctrl._uiView.updateNPanelForFrame(obj.translation, degreesOf(obj.rotation), obj.name, false, parentOptions, obj.parentId, frameUnreferenced,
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
          // What a camera has to see here (ADR-208), and the cameras it can be asked of.
          // Both null when the frame is a plain one.
          ...ctrl._ctxCtrl?.placePanel(obj.id),
          // Which of its numbers a value decides (ADR-238).
          numberValues: ctrl._ctxCtrl?.numberValuesOf(obj.id) ?? null,
        },
      )
      return
    }

    if (obj instanceof SpatialLink) {
      const src = ctrl._scene.getObject(obj.sourceId)
      const tgt = ctrl._scene.getObject(obj.targetId)
      const srcName = src?.name ?? obj.sourceId
      const tgtName = tgt?.name ?? obj.targetId
      ctrl._uiView.updateNPanelForSpatialLink(obj, srcName, tgtName, () => ctrl._linkHandler.disconnect(obj.id))
      return
    }

    if (obj instanceof Profile && obj.sketchRect) {
      const { p1, p2 } = obj.sketchRect
      const centroid = new THREE.Vector3((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, 0)
      const dims = new THREE.Vector3(Math.abs(p2.x - p1.x), Math.abs(p2.y - p1.y), 0)
      ctrl._uiView.updateNPanel(centroid, dims, obj.name, obj.description ?? '', { sketchSize: { x: dims.x, y: dims.y } })
      return
    }

    const corners = ctrl._corners
    if (!corners.length) { ctrl._uiView.clearNPanel(); return }   // a sketch with nothing drawn yet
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
    const onDeleteSpatialLink = (linkId) => this._ctrl._linkHandler.disconnect(linkId)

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
      turnedBy:  obj instanceof Solid || obj instanceof ImportedMesh ? degreesOf(obj.orientation) : null,
      // Typed, its faces are pulled, and a tray's walls go along (#621).
      sizeEditable: obj instanceof Solid,
      innerSize: obj instanceof Solid ? (obj.innerDimensions ?? null) : null,
      locationEditable,
      // The frame it is placed from (ADR-231); null when only the screen holds it.
      // Which of its numbers a value decides (ADR-238).
      numberValues: obj instanceof Solid ? (ctrl._ctxCtrl?.numberValuesOf(obj.id) ?? null) : null,
      // What stands on it, and whether a move takes it along (ADR-170 S6).
      standing: obj instanceof Solid ? ctrl.standingPanel(obj.id) : null,
      tray: obj instanceof Solid && obj.innerDimensions ? (ctrl._ctxCtrl?.trayPanelOf(obj.id) ?? null) : null,
      placedOn: obj instanceof Solid ? (ctrl._ctxCtrl?.placedOnPanel(obj.id) ?? null) : null,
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

    const show = (row, opts) => ctrl._uiView.setMobileToolbar(toolbarRow(row), opts)
    const cancelButton = onClick => ({ icon: ICONS.cancel, label: 'Cancel', onClick, danger: true })
    const confirmButton = onClick => ({ icon: ICONS.confirm, label: 'Confirm', onClick, primary: true })
    const backButton = { icon: ICONS.back, label: 'Back', onClick: () => ctrl.setMode('object') }

    // A place tool is armed (ADR-103). It stays armed after each thing is drawn,
    // so the way out is "Done" and discards nothing that was drawn.
    if (ctrl._placeToolCtrl.hasTool) {
      show({ last: { icon: ICONS.confirm, label: 'Done', onClick: () => ctrl._placeToolCtrl.cancel(), primary: true } }, EXIT_ROW)
      return
    }

    if (ctrl._opState.is(S_MEASURE_PLACING)) {
      const h = ctrl._measureHandler
      const only = (kind, icon, label) => {
        const { enabled, reason } = gateMeasureFilter(kind, h.first)
        return { icon, label, onClick: () => h.toggleFilter(kind), active: h.filter === kind, disabled: !enabled, reason }
      }
      const keep = gateMeasureKeep(h.measured)
      // Closing the tool discards nothing that was kept, so the way out is "Done" (as with a place tool).
      show({
        tools: [
          only('vertex', ICONS.vertex, 'Vertex'),
          only('edge',   ICONS.edge,   'Edge'),
          only('face',   ICONS.face,   'Face'),
          { icon: ICONS.keep, label: 'Keep', onClick: () => h.keep(), disabled: !keep.enabled, reason: keep.reason },
        ],
        last: { icon: ICONS.confirm, label: 'Done', onClick: () => h.close(), primary: true },
      }, EXIT_ROW)
      return
    }

    // Picking a link's target / a mount's frame. Esc was the only named way out,
    // and the row kept offering Grab / Edit / Delete, which do nothing here (#490).
    if (ctrl._opState.is(S_LINK_MODE)) {
      show({ first: cancelButton(() => ctrl._linkHandler.cancel()) }, EXIT_ROW)
      return
    }
    if (ctrl._opState.is(S_MOUNT_PICKING)) {
      show({ first: cancelButton(() => ctrl._cancelMountPicking()) }, EXIT_ROW)
      return
    }

    if (ctrl._opState.is(S_FRAME_PLACEMENT)) {
      show({ first: cancelButton(() => ctrl._framePlacementHandler.cancel()) }, EXIT_ROW)
      return
    }

    if (ctrl._opState.is(S_LOOK_AREA_DRAW)) {
      show({ first: cancelButton(() => ctrl._lookAreaDrawHandler.cancel()) }, EXIT_ROW)
      return
    }

    // What a keyboard types during these four, a finger types into the field above the row (#621).
    const typed = (label, unit, state, refresh) => ({
      ...EXIT_ROW,
      number: { label, unit, start: state.inputStr, onText: (/** @type {string} */ text) => {
        state.inputStr = text
        state.hasInput = Number.isFinite(parseFloat(text))
        refresh()
      } },
    })

    if (ctrl._opState.is(S_FACE_EXTRUDE)) {
      const h = ctrl._faceExtrudeHandler
      show({ first: cancelButton(() => h.cancel()), last: confirmButton(() => h.confirm()) },
        typed('Pull the face by', 'mm', h.state, () => { h.applyFromInput(); h.updateStatus() }))
      return
    }

    if (ctrl._opState.is(S_ROTATE_ACTIVE)) {
      const h = ctrl._rotateHandler
      const around = (axis, icon, label) => ({ icon, label, onClick: () => h.setAxis(axis), active: h.axis === axis })
      show({
        first: cancelButton(() => h.cancel()),
        tools: [
          around('x', ICONS.turnX, 'Turn X'),
          around('y', ICONS.turnY, 'Turn Y'),
          around('z', ICONS.turnZ, 'Turn Z'),
        ],
        last: confirmButton(() => h.confirm()),
      }, typed(h.axis ? `Turn about ${h.axis.toUpperCase()} by` : 'Turn by', '°', h.state, () => { h.apply(); h.updateStatus() }))
      return
    }

    if (ctrl._opState.is(S_GRAB_ACTIVE)) {
      const h = ctrl._grabHandler
      const along = (axis, icon, label) => ({ icon, label, onClick: () => h.setAxis(axis), active: h.axis === axis })
      const snapOff = h.state.faceSnapOff
      show({
        first: cancelButton(() => h.cancel()),
        tools: [
          along('x', ICONS.alongX, 'Along X'),
          along('y', ICONS.alongY, 'Along Y'),
          along('z', ICONS.alongZ, 'Along Z'),
          // The face snap's own switch for touch (ADR-185 D1 — Alt on a keyboard).
          // Empty when the grabbed thing has no faces to lay flat.
          ctrl._activeObj instanceof Solid
            ? { icon: snapOff ? ICONS.snapOff : ICONS.snap, label: snapOff ? 'No snap' : 'Snap', onClick: () => h.toggleFaceSnap(), active: !snapOff }
            : null,
        ],
        last: confirmButton(() => h.confirm()),
      }, h.axis ? typed(`Move along ${h.axis.toUpperCase()} by`, 'mm', h.state, () => { h.apply(); h.updateStatus() }) : EXIT_ROW)
      return
    }

    if (mode === 'object') {
      // disabled-as-quest (ADR-065 named rule 5): each button's disable flag
      // and rendered reason derive from the SAME gate-predicate return value
      // (ChromeGates — the type-capability contracts, PHILOSOPHY #2/#25). One row
      // for every kind of thing: what a kind cannot do is locked in its own
      // place and says why, so nothing moves when the selection changes (ADR-204).
      const sel       = ctrl._objSelected ? ctrl._activeObj : null
      const gated     = ({ enabled, reason }) => ({ disabled: !enabled, reason })
      const gDelete   = gateDelete(sel)
      const stackMode = ctrl._grabHandler.stackMode
      show({
        first: sel instanceof CoordinateFrame
          ? { icon: ICONS.frame, label: '+ Frame', onClick: () => ctrl._promptAddFrame(ctrl._scene.activeId) }
          : { icon: ICONS.add, label: 'Add', onClick: () => ctrl._openAddMenu(window.innerWidth / 2, window.innerHeight / 2) },
        tools: [
          { icon: ICONS.translate, label: 'Grab',   onClick: () => ctrl._grabHandler.start(),       ...gated(gateGrab(sel)) },
          { icon: ICONS.rotate,    label: 'Rotate', onClick: () => ctrl._rotateHandler.start(true), ...gated(gateRotate(sel)) },
          { icon: ICONS.delete,    label: 'Delete', onClick: () => ctrl._deleteObject(ctrl._scene.activeId), danger: gDelete.enabled, ...gated(gDelete) },
          // Stack assist is ON by default (ADR-071); the button turns it off for
          // the next Grab, and its word and icon name the current mode.
          { icon: stackMode ? ICONS.stack : ICONS.stackOff, label: stackMode ? 'Stack' : 'No stack', onClick: () => ctrl._grabHandler.toggleStackMode(), active: stackMode, ...gated(gateStack(sel)) },
        ],
        last: { icon: ICONS.edit, label: 'Edit', onClick: () => ctrl.setMode('edit'), ...gated(gateEdit(sel)) },
      })
      return
    }

    if (substate === '2d-sketch') {
      const hasRect = ctrl._sketch.p1 && ctrl._sketch.p2 &&
        (Math.abs(ctrl._sketch.p2.x - ctrl._sketch.p1.x) > 0.01 ||
         Math.abs(ctrl._sketch.p2.y - ctrl._sketch.p1.y) > 0.01)
      const gExtrude = gateExtrudeRect(hasRect)
      show({
        first: backButton,
        last: { icon: ICONS.extrude, label: 'Extrude', onClick: () => ctrl._enterExtrudePhase(), disabled: !gExtrude.enabled, reason: gExtrude.reason },
      }, EXIT_ROW)
      return
    }

    if (substate === '2d-extrude') {
      show({
        first: cancelButton(() => ctrl._cancelExtrudePhase()),
        last: confirmButton(() => ctrl._confirmExtrudePhase()),
      }, typed('Height', 'mm', ctrl._extrudePhase, () => { ctrl._applyExtrudePreview(); ctrl._updateExtrudePhaseStatus() }))
      return
    }

    if (substate === '3d') {
      const em = ctrl._editSelectMode
      const pick = (kind, icon, label) => ({ icon, label, onClick: () => ctrl._editSelHandler.setEditSelectMode(kind), active: em === kind })
      show({
        first: backButton,
        tools: [
          pick('vertex', ICONS.vertex, 'Vertex'),
          pick('edge',   ICONS.edge,   'Edge'),
          pick('face',   ICONS.face,   'Face'),
        ],
      })
      return
    }

    if (substate === '1d') show({ first: backButton })
  }

  refreshObjectModeStatus() {
    const ctrl = this._ctrl
    if (!ctrl._objSelected || !ctrl._activeObj) {
      ctrl._uiView.setStatus('')
      return
    }
    const parts = [
      // The tcp carries the hand, and the hand is what was pressed (ADR-274); the point's own name stands beside it.
      ...(isRobotTcpFrame(ctrl._activeObj) ? [{ text: 'Hand', bold: true, color: '#e8e8e8' }, { text: ctrl._activeObj.name, color: '#888' }] : [{ text: ctrl._activeObj.name, bold: true, color: '#e8e8e8' }]),
      // The list calls the robot by its arm, the selected thing is its base frame: said together (Issue 614).
      ...(isRobotBaseFrame(ctrl._activeObj) && robotNameOf(ctrl._activeObj) !== ctrl._activeObj.name ? [{ text: `base of ${robotNameOf(ctrl._activeObj)}`, color: '#888' }] : []),
      { text: 'selected', color: '#888' },
    ]
    ctrl._uiView.setStatusRich(parts)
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
