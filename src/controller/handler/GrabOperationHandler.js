/**
 * GrabOperationHandler — manages G-key grab/move operations.
 *
 * Encapsulates all grab state and the start/apply/confirm/cancel lifecycle
 * for Solid, CoordinateFrame, and all other entity types that support grab.
 *
 * Owned by AppController as this._grabHandler.
 * Accesses parent controller via this._ctrl.
 */

import * as THREE from 'three'
import { SUPPORT_TOLERANCE } from '../../domain/placement.js'
import { CoordinateFrame } from '../../domain/CoordinateFrame.js'
import { isOriginFrame }   from '../../domain/originFrame.js'
import { middleOfBody } from '../../domain/relationBody.js'
import { Solid }           from '../../domain/Solid.js'
import { MeasureLine }     from '../../domain/MeasureLine.js'
import { gateMeasuredLine } from '../../view/ChromeGates.js'
import { ImportedMesh }    from '../../domain/ImportedMesh.js'
import { SpatialLink }     from '../../domain/SpatialLink.js'
import { AnnotatedLine }   from '../../domain/AnnotatedLine.js'
import { AnnotatedRegion } from '../../domain/AnnotatedRegion.js'
import { AnnotatedPoint }  from '../../domain/AnnotatedPoint.js'
import { RoleService }     from '../../service/RoleService.js'
import { createMoveCommand } from '../../command/MoveCommand.js'
import { S_GRAB_ACTIVE }   from '../../core/editorStates.js'
import {
  getCentroid,
  getPivotCandidates,
  getVertexPivotCandidates,
  getEdgePivotCandidates,
  getFacePivotCandidates,
  collectSnapTargets,
  collectWorldSnapTargets,
} from '../../model/CuboidModel.js'
import { resolveDragPlaneNormal } from '../dragPlaneNormal.js'
import { computeApproachWarmth, touchingSolidIds } from '../../service/SemanticInferencer.js'
import { followOffers, selectedOffer, stepOffer, takeOffer } from '../../service/OfferChoice.js'
import { projectToScreen, pickBestSnapTarget } from '../snap/SnapSystem.js'
import { boundsOf } from '../../view/CommandFeedbackMath.js'
import {
  geometrySnapshot,
  faceSnapshot,
  stackSnapshot,
  snapTransition,
  snapFlashDescriptor,
} from '../../view/SnapFeedbackMath.js'
import { COLOR } from '../../theme/tokens.js'
import { faceSnapCapture } from '../../domain/arrangementGeometry.js'
import { SUBELEMENT_COLORS } from '../../theme/semantic.js'
import { inputWords } from '../../view/InputWords.js'
import { hasFinePointer } from '../../view/Viewport.js'
import { panelNumber } from '../../view/PanelNumbers.js'

/**
 * Returns the appropriate handles array for grab/move operations.
 * Geometry entities → world-space corners; CoordinateFrame → localOffset.
 * @param {object} obj  scene entity
 * @returns {import('three').Vector3[]}
 */
function _grabHandlesOf(obj) {
  return (obj instanceof CoordinateFrame) ? obj.localOffset : obj.corners
}

export class GrabOperationHandler {
  /**
   * @param {import('../AppController.js').AppController} ctrl
   */
  constructor(ctrl) {
    this._ctrl = ctrl

    /**
     * All mutable grab state — accessed externally via .state or getters.
     * @type {object}
     */
    this.state = {
      /** World axis constraint: null = free, 'x'|'y'|'z' = world axes. */
      axis:            null,
      /** Mouse position at grab start (NDC). */
      startMouse:      new THREE.Vector2(),
      /** Grab-handle snapshots for the active object at grab start. */
      startCorners:    [],
      /** @type {Map<string, import('three').Vector3[]>} corners snapshot for all selected objects */
      /** What stands on the selection and stays where it is (`_standingBehind`). */
      behind: null,
      /** What this gesture moves: the selection, and what a zone in it carries (`movedWith`). */
      movingIds:       new Set(),
      allStartCorners: new Map(),
      /** @type {Map<string, import('three').Vector3[]>} corners at the start of the current drag segment (touch re-grab) */
      segmentStartCorners: new Map(),
      /** @type {Map<string, import('three').Vector3>} Solid._position snapshot at segment start (ADR-040) */
      segmentStartPositions: new Map(),
      /** Centroid of the grabbed selection (updated on segment re-start). */
      centroid:        new THREE.Vector3(),
      /** Custom pivot point (changes after V pivot selection). */
      pivot:           new THREE.Vector3(),
      /** Display label for the current pivot. */
      pivotLabel:      'Centroid',
      /** Camera-facing drag plane. */
      dragPlane:       new THREE.Plane(),
      /** World-space intersection point at grab start. */
      startPoint:      new THREE.Vector3(),
      /** Numeric distance string typed by the user; empty when mouse-driven. */
      inputStr:        '',
      /** True when the user has typed at least one digit. */
      hasInput:        false,
      /** True when the handler is in pivot-selection sub-mode. */
      pivotSelectMode: false,
      /** Index of the currently hovered pivot candidate, or -1. */
      hoveredPivotIdx: -1,
      /** Current pivot candidates (recomputed on pivot-select entry and mode change). */
      candidates:      [],
      /** Current candidate filter in pivot select mode: 'all'|'vertex'|'edge'|'face' */
      pivotMode:       'all',
      /** True when a snap target is currently locked. */
      snapping:        false,
      /** Set to true after G→V pivot confirm; enables auto-snap without Ctrl. */
      autoSnap:        false,
      /** The snap target currently locked to, or null. */
      snappedTarget:   null,
      /** Snap target filter: 'all'|'vertex'|'edge'|'face' */
      snapMode:        'all',
      /** All snap candidates from last _trySnapToGeometry call (for display). */
      snapTargets:     [],
      /** Grid snap unit size (Ctrl during grab). Cycled with Ctrl+Wheel. */
      gridSize:        1,
      /**
       * When true, grabbed object snaps Z so its bottom rests on the top
       * surface below (other objects OR the ground plane). Default ON —
       * ADR-071 assistive default; S / the mobile Stack button DISABLES it
       * for intentional free / below-grade placement. Reset to true at each
       * gesture boundary (start/confirm/cancel — per-gesture default).
       */
      stackMode:       true,
      /** True when stacking is actively snapping Z this frame. */
      stacking:        false,
      /** True once the below-grade warning toast fired this gesture (ADR-071, #11). */
      groundWarned:    false,
      /** How far below its ground the selection stood when the gesture began, mm. */
      startDepth:      0,
      /** The policy refusal already shown this gesture (ADR-170 D5) — shown once, not every frame. @type {string|null} */
      refusalShown:    null,
      /** Bottom-face centre at the landing surface while stacking (flash anchor). @type {{x:number,y:number,z:number}|null} */
      stackContact:    null,
      /**
       * The face snap holding this frame (ADR-185): which partner's face the
       * moved Solid lies flat on, and where the faces meet (flash anchor).
       * 0..1 per frame — null when no face is within reach or the assist is off.
       * @type {{partnerId: string, face: string, x:number, y:number, z:number}|null}
       */
      faceSnap:        null,
      /**
       * The face snap switched off for this gesture by the mobile toolbar's Snap
       * button (ADR-185 D1 revised — touch has no Alt). Reset at every gesture
       * start; nothing is stored on the entity.
       */
      faceSnapOff:     false,
      /** Last delta applied via _applyDeltaToAll; used for live coordinate display. */
      lastDelta:       new THREE.Vector3(),
      /**
       * The live offers during the G-key grab and which is selected (ADR-041
       * Phase 3 → ADR-183) — null = none showing. Tab steps it.
       * @type {import('../../service/OfferChoice.js').Choice|null}
       */
      offerChoice:     null,
      /**
       * What this gesture showed about the moved Solid's partners (ADR-182) —
       * read by the offer ranking. Exists from a gesture's start to its
       * confirm/cancel (G-key grab and mouse drag alike); null between gestures,
       * and then nothing is offered (an offer is about a move).
       * @type {import('../../service/SemanticInferencer.js').MoveEvidence|null}
       */
      moveEvidence:    null,
    }

    /**
     * Controller-local presentation history for the snap engagement flash
     * (ADR-065 Phase 2): the previous frame's per-channel snap snapshots.
     * Never a store field (same rule as grasp hover / `_ghostData`).
     * @type {{geometry: {key:string}|null, stack: {key:string}|null}}
     */
    this._snapFxPrev = { geometry: null, stack: null }
  }

  /** Grid snap sizes cycled by Ctrl+Wheel during grab. */
  static get GRID_SIZES() { return [0.1, 0.25, 0.5, 1, 2.5, 5, 10] }

  // ── Convenience getters (used by AppController toolbars / wheel handler) ───

  get axis()           { return this.state.axis }
  get stackMode()      { return this.state.stackMode }
  get pivotSelectMode(){ return this.state.pivotSelectMode }
  get hoveredPivotIdx(){ return this.state.hoveredPivotIdx }
  get isSuggesting()   { return this.state.offerChoice !== null }
  get currentSuggestion() { return selectedOffer(this.state.offerChoice) }

  /**
   * The selected live offer, if it can be taken now — null with nobody speaking
   * for a relation (ADR-183 D3: Enter then just confirms the move, and the
   * banner asks who speaks).
   * @returns {object|null}
   */
  takeableOffer() {
    const t = takeOffer(this.state.offerChoice, this._ctrl._arrangementCtrl?.speaker ?? null)
    return t.ok ? t.offer : null
  }

  /** Tab during the grab: the next live offer (Shift+Tab: the previous). */
  stepOffer(step) {
    if (!this.state.offerChoice) return
    this.state.offerChoice = stepOffer(this.state.offerChoice, step)
    this._ctrl._quickDragCtx.showDragSuggestion(this.state.offerChoice)
  }

  /**
   * Cycles the Ctrl-snap grid size through GRID_SIZES (Ctrl+Wheel during grab).
   * @param {number} deltaY  Wheel delta — positive = coarser grid, negative = finer.
   */
  cycleGridSize(deltaY) {
    const sizes = GrabOperationHandler.GRID_SIZES
    const cur   = sizes.indexOf(this.state.gridSize)
    const idx   = cur >= 0 ? cur : Math.max(sizes.findIndex(s => s >= this.state.gridSize), 0)
    const next  = deltaY > 0
      ? Math.min(idx + 1, sizes.length - 1)
      : Math.max(idx - 1, 0)
    this.state.gridSize = sizes[next]
    this.apply()
    this.updateStatus()
  }

  // ── Public operation lifecycle ─────────────────────────────────────────────

  /**
   * Starts grab mode for the currently selected entity/entities.
   * Runs all domain guards (SpatialLink, Origin CF, Role, semantic guardrail)
   * before transitioning to S_GRAB_ACTIVE.
   */
  start() {
    const { _ctrl: ctrl } = this
    ctrl._offerBanner?.close()
    if (!ctrl._objSelected) return
    // SpatialLink has no geometry — cannot be grabbed (ADR-030)
    if (ctrl._activeObj instanceof SpatialLink) {
      ctrl._uiView.showToast('SpatialLink cannot be grabbed', { type: 'warn' })
      return
    }
    const measured = gateMeasuredLine(ctrl._activeObj)
    if (!measured.enabled) { ctrl._uiView.showToast(measured.reason, { type: 'warn' }); return }
    // Origin frames are fixed at the Solid centroid — cannot be grabbed (ADR-037)
    if (ctrl._activeObj instanceof CoordinateFrame && isOriginFrame(ctrl._activeObj)) {
      ctrl._uiView.showToast('Origin frame is fixed at the centroid', { type: 'warn' })
      return
    }
    // Provenance check: block grab if frame was declared by a different role (ADR-034 §8.2)
    if (ctrl._activeObj instanceof CoordinateFrame && !RoleService.canEdit(ctrl._activeObj)) {
      ctrl._uiView.showToast(`This frame was declared by a ${ctrl._activeObj.declaredBy}. Switch to that role to edit it.`, { type: 'warn' })
      return
    }
    // Semantic guardrail: block grab when any selected entity is fastened or mounted to
    // an entity outside the selection (PHILOSOPHY #1 — One Authoritative Entry Point).
    const grabGuardrail = ctrl._service.checkMoveGuardrail(ctrl._selectedIds)
    if (grabGuardrail.blocked) {
      ctrl._uiView.showToast(grabGuardrail.message, { type: 'warn' })
      return
    }
    // All domain guards passed → mutual exclusion + state transition
    if (!ctrl._opState.send('BEGIN_GRAB')) return
    // Rubber-band: activate marching ants + tension for links connected to dragged entities.
    ctrl._service.setLinkDragging(ctrl._selectedIds, true)

    const s = this.state
    s.axis            = null
    s.inputStr        = ''
    s.hasInput        = false
    s.pivotSelectMode = false
    s.hoveredPivotIdx = -1
    s.snapMode        = 'all'
    s.snapTargets     = []
    // stackMode is NOT reset here: the mobile object-mode Stack/Free button
    // toggles it BEFORE start(), so resetting on entry would swallow that
    // choice. The gesture END (confirm/cancel) restores the assistive default
    // ON (ADR-071 per-gesture reset).
    //
    // ADR-097 §Decision 6: an entity that has DECLARED below-grade intent starts
    // in Free. Without this the per-gesture reset would turn the assist back on
    // and lift a declared footing out of its pit the next time it is grabbed —
    // the declaration has to survive the gesture on the behaviour side too, not
    // just as a stored flag.
    if ([...ctrl._selectedIds].some(id => ctrl._service.belowGradeIntentOf(id))) {
      s.stackMode = false
    }
    this.watchGround()
    s.refusalShown    = null
    s.startMouse.copy(ctrl._mouse)
    s.startCorners = ctrl._corners.map(c => c.clone())
    // Snapshot corners of every selected object for multi-object grab
    s.movingIds = ctrl._movedWith(ctrl._selectedIds)
    s.behind = ctrl._standingBehind(ctrl._selectedIds)
    s.allStartCorners = new Map()
    for (const id of s.movingIds) {
      const selObj = ctrl._scene.getObject(id)
      if (selObj) s.allStartCorners.set(id, _grabHandlesOf(selObj).map(c => c.clone()))
    }
    this.beginMoveEvidence()
    // segmentStartCorners tracks the start of each individual drag segment (touch).
    // Initially identical to allStartCorners; re-snapshotted on each touch re-down.
    s.segmentStartCorners = new Map(
      [...s.allStartCorners.entries()].map(([id, cs]) => [id, cs.map(c => c.clone())])
    )
    // Solid _position snapshots for move() — separate from corner snapshots (ADR-040)
    s.segmentStartPositions = new Map()
    for (const id of s.movingIds) {
      const selObj = ctrl._scene.getObject(id)
      if (selObj instanceof Solid) s.segmentStartPositions.set(id, selObj._position.clone())
    }
    // For CoordinateFrame, corners = [translation] (parent-relative offset).
    // Use the world position from the cache so the drag plane passes through
    // the frame's actual world location (ADR-020).
    const grabCenter = (ctrl._activeObj instanceof CoordinateFrame)
      ? (ctrl._service.worldPoseOf(ctrl._activeObj.id)?.position?.clone() ?? getCentroid(ctrl._corners))
      : (ctrl._activeObj instanceof Solid ? new THREE.Vector3().copy(middleOfBody(ctrl._activeObj._position, ctrl._activeObj)) : getCentroid(ctrl._corners))
    s.centroid.copy(grabCenter)
    s.pivot.copy(s.centroid)
    s.lastDelta.set(0, 0, 0)
    s.pivotLabel       = 'Centroid'
    s.autoSnap         = false
    s.faceSnap         = null
    s.faceSnapOff      = false
    s.offerChoice      = null
    this._snapFxPrev   = { geometry: null, stack: null } // fresh gesture — no engagement carried over

    // Drag plane follows the DECLARED PLACEMENT, not the entity's class
    // (ADR-097 §Decision 5): supported / resting slide along the support plane,
    // free entities keep the camera-facing plane.
    s.dragPlane.setFromNormalAndCoplanarPoint(
      resolveDragPlaneNormal(ctrl._activeObj, {
        camera: ctrl._camera, scene: ctrl._scene, service: ctrl._service,
      }),
      s.pivot,
    )

    ctrl._raycaster.setFromCamera(ctrl._mouse, ctrl._camera)
    const pt = new THREE.Vector3()
    if (ctrl._raycaster.ray.intersectPlane(s.dragPlane, pt)) {
      s.startPoint.copy(pt)
    } else {
      s.startPoint.copy(s.pivot)
    }

    ctrl._controls.enabled = false
    ctrl._uiView.setCursor('grabbing')
    this.updateStatus()
    ctrl._updateMobileToolbar()
  }

  // ── Move evidence (ADR-182) — one per gesture, owned here ────────────────

  /**
   * Start collecting what this gesture shows. The contacts the moved Solid has
   * NOW are what lets a later contact be told new from kept. Called at the
   * start of a G-key grab and of a mouse drag (the drag shares this state).
   */
  beginMoveEvidence() {
    const { _ctrl: ctrl } = this
    const [only] = ctrl._selectedIds.size === 1 ? ctrl._selectedIds : []
    const moved = only ? ctrl._scene.getObject(only) : null
    this.state.faceSnap = null
    this.state.moveEvidence = {
      touchingAtStart: touchingSolidIds(moved, ctrl._scene.objects.values()),
      stackPartnerId:  null,
      // E1 — the face snap holding when the gesture ends (ADR-185 D5); written
      // every frame by noteFaceSnap. The point/edge geometry snap says no face,
      // so it is not evidence.
      snapped:         null,
    }
  }

  /**
   * The stack assist landed the moved thing on a surface this frame. The last
   * landing is kept: sliding along the same top reports nothing ("already
   * resting") and must not erase where it landed.
   * @param {{entityId?: string|null}|null} stackContact
   */
  noteStackLanding(stackContact) {
    const ev = this.state.moveEvidence
    if (ev && stackContact?.entityId) ev.stackPartnerId = stackContact.entityId
  }

  /**
   * The face snap this frame (ADR-185 D5). Unlike the stack landing, the snap
   * that counts is the one holding NOW: a held snap reports itself every frame,
   * so a null here means the thing was pulled off the face — saying "snapped"
   * after that would not be what the move showed.
   * @param {{partnerId: string, face: string}|null} faceSnap
   */
  noteFaceSnap(faceSnap) {
    const s = this.state
    s.faceSnap = faceSnap ?? null
    const ev = s.moveEvidence
    if (ev) ev.snapped = faceSnap ? { partnerId: faceSnap.partnerId, face: faceSnap.face } : null
  }

  /**
   * The face snap's request for this frame (ADR-185), or null when it does not
   * apply: Alt is held or the mobile Snap button turned it off for this gesture
   * (D1 — its own switch, apart from S, which keeps meaning "stack off + below
   * grade"), Ctrl's grid or the point snap is driving, or the active thing is
   * not a Solid. The reach is on screen (FACE_SNAP_REACH_PX at the thing's
   * depth), capped in mm (D2).
   * The depth is the one of the place ASKED FOR (segment start + request), never
   * of the pose on screen: a snap moves the thing, and a reach measured after it
   * can be a hair shorter than the gap it just closed — the next apply (Confirm
   * among them) let go again (原則 #24).
   * @param {import('three').Vector3|null} along  the constrained axis, if any
   * @param {import('three').Vector3} delta  the requested move
   * @param {Map<string, import('three').Vector3>|null} [startPositions]  segment-start origins
   * @returns {{capture: number, along: {x:number,y:number,z:number}|null}|null}
   */
  faceAssist(along, delta, startPositions = this.state.segmentStartPositions) {
    const { _ctrl: ctrl } = this
    const s = this.state
    const obj = ctrl._activeObj
    if (ctrl._altHeld || s.faceSnapOff || s.autoSnap || ctrl._ctrlHeld || !(obj instanceof Solid)) return null
    const cam = ctrl._camera
    const start = startPositions?.get(obj.id)
    if (!cam?.isPerspectiveCamera || !start) return null
    const depth = cam.position.distanceTo(start.clone().add(delta))
    const screenH = ctrl._sceneView?.renderer?.domElement?.clientHeight || 0
    if (!(depth > 0) || !(screenH > 0)) return null
    const mmPerPixel = (2 * depth * Math.tan((cam.fov * Math.PI) / 360)) / screenH
    const capture = faceSnapCapture(mmPerPixel)
    return capture > 0 ? { capture, along: along ? { x: along.x, y: along.y, z: along.z } : null } : null
  }

  /**
   * The mobile toolbar's Snap button (ADR-185 D1): turn the face snap off — or
   * back on — for the rest of this gesture. Touch has no Alt to hold.
   */
  toggleFaceSnap() {
    const s = this.state
    s.faceSnapOff = !s.faceSnapOff
    this.apply()
    this.updateStatus()
    this._ctrl._updateMobileToolbar()
  }

  /** The gesture is over: its evidence goes with it. */
  endMoveEvidence() {
    this.state.moveEvidence = null
    this.state.faceSnap = null   // the snap is a fact of the gesture too (ADR-185)
  }

  /**
   * Confirms the current grab and exits grab mode.
   * Records an undo command and runs semantic inference.
   *
   * @param {{accept?: object|null}} [opts]  `accept` = the live offer the person
   *   took with Enter. It goes through the one accept entry
   *   (`AppController._acceptSuggestion`) on the record of this move, so a claim
   *   and the move come back with one undo (Issue #477 S0-1 / 決定 Q6).
   */
  confirm({ accept = null } = {}) {
    const { _ctrl: ctrl } = this
    if (!ctrl._opState.is(S_GRAB_ACTIVE)) return
    const s = this.state
    if (s.pivotSelectMode) { this.cancelPivotSelect(); return }
    // Clear approach warmth on all Solids.
    for (const obj of ctrl._scene.objects.values()) {
      if (obj instanceof Solid) obj.meshView?.setApproachWarmth(0)
    }
    this.apply()
    // Clear the live offer AFTER the last apply — apply runs the inference, and
    // clearing before it re-showed the tooltip, which then outlived the grab
    // (found by the ADR-183 e2e; Drag Suggestion Lifecycle).
    if (s.offerChoice) {
      s.offerChoice = null
      ctrl._quickDragCtx.hideDragSuggestion()
    }

    // ADR-032 §6: after grab on mounted Annotated* entities, sync local positions
    // so _updateMountedAnnotations uses the new world positions going forward.
    for (const id of s.movingIds) {
      ctrl._service.syncMountedPosition(id)
    }

    // ── Record undo snapshot (ADR-022 Phase 1) ────────────────────────────
    // Declared entities are classified here but WRITTEN at the end of confirm
    // (ADR-129 D1): the doc write tears the scene down synchronously, and the
    // teardown below still touches the views it would destroy.
    let declaredPoseIds   = new Set()
    let declaredPoseLabel = ''
    const endCornersMap = new Map()
    for (const id of s.movingIds) {
      const obj = ctrl._scene.getObject(id)
      if (obj) endCornersMap.set(id, _grabHandlesOf(obj).map(c => c.clone()))
    }
    if (endCornersMap.size > 0) {
      const label = ctrl._selectedIds.size === 1 ? 'Move' : `Move ${ctrl._selectedIds.size} objects`
      // ADR-129 D1: a CONFIRMED grab is a declaration, not a scene tweak. For
      // entities the document owns, the placement goes to the document through
      // the one doc-edit path — writing it to the SceneModel instead is what made
      // the placement die with the session while the entity outlived it.
      //
      // The intermediate poses of the drag are deliberately NOT written: a pose
      // mid-gesture is not a statement, and writing them would grow the undo
      // stack at 60fps.
      //
      // Undeclared entities keep the CommandStack path — for them the scene IS
      // the authority, so nothing is being bypassed (原則 #1: the split is by
      // what the entity is, and each kind still has exactly one writer).
      declaredPoseIds = ctrl._ctxCtrl?.declarablePoseIds?.([...endCornersMap.keys()]) ?? new Set()
      declaredPoseLabel = label

      // A mixed selection is a real case (a declared table plus a scratch box
      // moved together), so the undeclared half keeps its own undo record rather
      // than riding on the doc-edit. Two entries for one gesture is the honest
      // cost of two authorities; folding them would mean one of the two kinds
      // silently loses its undo.
      const undeclared = new Map([...endCornersMap].filter(([id]) => !declaredPoseIds.has(id)))
      if (undeclared.size > 0) {
        const cmd = createMoveCommand(label, s.allStartCorners, undeclared, ctrl._scene, ctrl._service)
        ctrl._commandStack.push(cmd)
      }
    }

    s.axis          = null
    s.autoSnap      = false
    s.snappedTarget = null
    s.faceSnap      = null
    s.stackMode     = true   // back to the assistive default (ADR-071)
    s.stacking      = false
    s.groundWarned  = false
    s.refusalShown  = null
    this._snapFxPrev = { geometry: null, stack: null }
    ctrl._meshView.clearPivotDisplay()
    ctrl._meshView.clearSnapDisplay()
    ctrl._opState.send('CONFIRM')
    // Rubber-band: end drag animation; stay highlighted since entity is still selected.
    ctrl._service.setLinkDragging(new Set(), false)
    ctrl._service.updateLinkSelectionHighlight(ctrl._selectedIds)
    ctrl._controls.enabled = true
    ctrl._uiView.setCursor('default')
    ctrl._refreshObjectModeStatus()
    ctrl._updateNPanel()
    ctrl._updateMobileToolbar()
    ctrl._hideAxisGuide()

    // ── Semantic inference (ADR-041) ─────────────────────────────────────
    // What to offer is read from the scene NOW, before the write below tears it
    // down; it is shown (or the accepted one taken) once the move is recorded.
    const offer = accept ? null : ctrl._offerAfterMove()
    const [first] = ctrl._selectedIds
    const went = endCornersMap.has(first) && s.allStartCorners.has(first) ? new THREE.Vector3().subVectors(endCornersMap.get(first)[0], s.allStartCorners.get(first)[0]) : null
    this.endMoveEvidence()

    // ── The declaration, LAST (ADR-129 D1) ───────────────────────────────
    // The write recompiles and re-imports, and `_clearScene` runs synchronously
    // inside that — so everything above would be operating on views this call
    // destroys. Placing it here is not tidiness: running it earlier crashed on
    // `clearPivotDisplay` with the meshView already gone.
    const moveRecord = ctrl._ctxCtrl?.recordConfirmedPoses?.(declaredPoseIds, declaredPoseLabel) ?? null
    if (accept) ctrl._acceptSuggestion(accept, moveRecord)
    else        ctrl._showOffer(offer, moveRecord)
    if (went) ctrl._offerTakeAlong(s.behind, went)
  }

  /**
   * Cancels the current grab, restoring all moved entities to their pre-grab positions.
   */
  cancel() {
    const { _ctrl: ctrl } = this
    if (!ctrl._opState.is(S_GRAB_ACTIVE)) return
    const s = this.state
    if (s.pivotSelectMode) { s.pivotSelectMode = false }
    if (s.offerChoice) {
      s.offerChoice = null
      ctrl._quickDragCtx.hideDragSuggestion()
    }
    this.endMoveEvidence()
    for (const obj of ctrl._scene.objects.values()) {
      if (obj instanceof Solid) obj.meshView?.setApproachWarmth(0)
    }
    // Restore all selected objects to their pre-grab positions
    for (const [id, startCorners] of s.allStartCorners) {
      const selObj = ctrl._scene.getObject(id)
      if (!selObj) continue
      if (selObj instanceof Solid) {
        // Decompose world corners back into _position + localCorners (ADR-040)
        selObj.setWorldCorners(startCorners)
        selObj.meshView.updateGeometry(selObj.corners)
      } else {
        const handles = _grabHandlesOf(selObj)
        startCorners.forEach((c, i) => handles[i].copy(c))
        selObj.meshView.updateGeometry(handles)
      }
      selObj.meshView.updateBoxHelper()
    }
    ctrl._meshView.clearPivotDisplay()
    ctrl._meshView.clearSnapDisplay()
    s.axis          = null
    s.autoSnap      = false
    s.snappedTarget = null
    s.faceSnap      = null
    s.stackMode     = true   // back to the assistive default (ADR-071)
    s.stacking      = false
    s.groundWarned  = false
    s.refusalShown  = null
    this._snapFxPrev = { geometry: null, stack: null }
    ctrl._opState.send('CANCEL')
    // Rubber-band: end drag animation; stay highlighted since entity is still selected.
    ctrl._service.setLinkDragging(new Set(), false)
    ctrl._service.updateLinkSelectionHighlight(ctrl._selectedIds)
    ctrl._controls.enabled = true
    ctrl._hideAxisGuide()
    ctrl._uiView.setCursor('default')
    ctrl._refreshObjectModeStatus()
    ctrl._updateNPanel()
    ctrl._updateMobileToolbar()
  }

  /**
   * Sets or toggles the world-axis constraint for the current grab.
   * Toggleing the same axis clears the constraint (free grab).
   * Re-snapshots segment start so accumulated movement from the prior constraint is preserved.
   * @param {'x'|'y'|'z'} axis
   */
  setAxis(axis) {
    const { _ctrl: ctrl } = this
    const s = this.state
    s.axis     = (s.axis === axis) ? null : axis
    s.inputStr = ''
    s.hasInput = false
    // Re-snapshot current positions as the new segment start so accumulated
    // movement from the previous axis constraint is preserved (e.g. X→Y keeps
    // the X offset). Mirrors the touch re-grab pattern (pointerdown in S_GRAB_ACTIVE).
    s.segmentStartCorners   = new Map()
    s.segmentStartPositions = new Map()
    for (const id of s.movingIds) {
      const selObj = ctrl._scene.getObject(id)
      if (selObj) {
        s.segmentStartCorners.set(id, _grabHandlesOf(selObj).map(c => c.clone()))
        if (selObj instanceof Solid) s.segmentStartPositions.set(id, selObj._position.clone())
      }
    }
    s.startMouse.copy(ctrl._mouse)
    // Update centroid/pivot to current position so the axis guide and
    // screen-projection track the object after accumulated movement from the
    // prior constraint. Mirrors the touch re-grab centroid update (pointerdown
    // in S_GRAB_ACTIVE). segmentStartPositions was just re-snapshotted above.
    if (ctrl._activeObj instanceof CoordinateFrame) {
      const pos = ctrl._service.worldPoseOf(ctrl._activeObj.id)?.position
      if (pos) { s.centroid.copy(pos); s.pivot.copy(pos) }
    } else if ([...ctrl._selectedIds].some(id => s.segmentStartPositions.has(id))) {
      const held = [...ctrl._selectedIds].filter(id => s.segmentStartPositions.has(id))   // not what a zone carries
      const avg = new THREE.Vector3()
      for (const id of held) avg.add(s.segmentStartPositions.get(id))
      avg.divideScalar(held.length)
      s.centroid.copy(avg)
      s.pivot.copy(avg)
    }
    if (!s.axis) {
      // Switching back to free grab: reset the 3D drag-plane anchor to the current
      // mouse position so the free-grab delta starts at zero.
      ctrl._raycaster.setFromCamera(ctrl._mouse, ctrl._camera)
      const _pt = new THREE.Vector3()
      if (ctrl._raycaster.ray.intersectPlane(s.dragPlane, _pt)) {
        s.startPoint.copy(_pt)
      }
    }
    this.apply()
    this.updateStatus()
    if (s.axis) {
      ctrl._showAxisGuide(s.axis, s.centroid.clone(), 'translate')
    } else {
      ctrl._hideAxisGuide()
    }
    if (window.matchMedia('(pointer: coarse)').matches) ctrl._updateMobileToolbar()
  }

  /**
   * Applies the current grab delta to all selected entities.
   * Called on every pointer move and on numeric input changes.
   * Also drives stack snap and live semantic inference.
   */
  apply() {
    const { _ctrl: ctrl } = this
    if (!ctrl._opState.is(S_GRAB_ACTIVE)) return
    const s = this.state
    if (s.hasInput && s.axis) {
      this._applyFromInput()
    } else if (s.axis) {
      this._applyAxisConstrained()
    } else {
      this._applyFree()
    }
    // Stack assist (ADR-071, narrowed by ADR-097): "rest it on top of that".
    // An explicit Z-axis constraint expresses vertical intent, so the assist
    // steps aside — and since ADR-097 the FLOOR does not step aside with it
    // (that is the placement policy's, applied inside the pose entry), which is
    // what symptom 2 was. The delta application in _applyDeltaToAll already ran
    // the assist and returned its outcome; this only mirrors it into the state
    // the snap FX reads.
    if (!s.stacking) {
      // Below-grade is only reachable now by declaring it (S / Free), so the
      // warning names an intentional state instead of an accident (#11).
      this.warnIfBelowGrade()
    }

    // Live inference preview during G-key grab (ADR-041 Phase 3 — mirrors QuickDragState sub-state).
    if (ctrl._selectedIds.size === 1) {
      const ctx = ctrl._quickDragCtx
      const { choice, change } = followOffers(s.offerChoice, ctx.runInference())
      s.offerChoice = choice
      if (change === 'show')   ctx.showDragSuggestion(choice)
      if (change === 'update') ctx.updateDragSuggestion(choice)
      if (change === 'hide')   ctx.hideDragSuggestion()
    }

    // Approach gradient: warm wireframe of nearby Solids before the snap threshold is reached.
    const [movedId] = ctrl._selectedIds
    const movedObj  = ctrl._scene.getObject(movedId)
    if (movedObj instanceof Solid) {
      const warmthEntries = computeApproachWarmth(movedObj, ctrl._scene.objects.values())
      const warmthMap     = new Map(warmthEntries.map(e => [e.targetId, e.warmth]))
      for (const obj of ctrl._scene.objects.values()) {
        if (obj instanceof Solid && !ctrl._selectedIds.has(obj.id)) {
          obj.meshView?.setApproachWarmth(warmthMap.get(obj.id) ?? 0)
        }
      }
    }

    this._syncSnapFx()
  }

  /**
   * Snap engagement flash (ADR-065 Phase 2): diff this frame's snap state
   * against the previous frame's controller-local snapshots and spawn at most
   * one flash per frame (geometry lock wins over stack landing). All decision
   * logic is the pure `SnapFeedbackMath`; this method only feeds it facts and
   * hands the descriptor to the controller's spawn helper. Holding a lock or
   * disengaging spawns nothing (volume design — transitions only).
   */
  _syncSnapFx() {
    const { _ctrl: ctrl } = this
    const s    = this.state
    const prev = this._snapFxPrev
    const next = {
      geometry: geometrySnapshot(s.snapping, s.snappedTarget) ?? faceSnapshot(s.faceSnap),
      stack:    stackSnapshot(s.stacking, s.stackContact),
    }
    this._snapFxPrev = next
    const geomT  = snapTransition(prev.geometry, next.geometry)
    const stackT = snapTransition(prev.stack, next.stack)
    const channel = geomT ? 'geometry' : (stackT ? 'stack' : null)
    if (!channel) return
    const radius = boundsOf(_grabHandlesOf(ctrl._activeObj))?.radius
    ctrl._spawnSnapFx(
      snapFlashDescriptor(channel, geomT ?? stackT, next[channel], radius))
  }

  /** A new gesture: the below-grade notice may fire again, for what goes lower than now. */
  watchGround() {
    const { _ctrl: ctrl } = this
    this.state.groundWarned = false
    this.state.startDepth = ctrl._service.checkGroundClearance(ctrl._selectedIds).suggestedLift
  }

  /**
   * Once-per-gesture below-grade warning (ADR-071): visible, never blocking —
   * the judgment lives in SceneService.checkGroundClearance (#25); the user
   * may keep going down (footings / piles). Shared by G-key grab and the
   * quick-drag path in AppController.
   */
  warnIfBelowGrade() {
    const { _ctrl: ctrl } = this
    const s = this.state
    if (s.groundWarned) return
    const clearance = ctrl._service.checkGroundClearance(ctrl._selectedIds)
    // A thing that already stood down there and only moved across has nothing new to say.
    if (!clearance.belowGrade || clearance.suggestedLift - s.startDepth <= SUPPORT_TOLERANCE) return
    s.groundWarned = true
    // The level is the thing's floor when it belongs to a zone, the ground plane
    // when it belongs to nothing (ADR-170 S2 — the notice stays either way, D4).
    const where = clearance.floorZ === null
      ? 'Below ground level (Z < 0)'
      : `Below its zone floor (Z < ${Math.round(clearance.floorZ)} mm)`
    ctrl._uiView.showToast(`${where} — fine for footings/piles; S re-enables stack assist`, { type: 'warn' })
  }

  /**
   * Toggles stacking assist during an active grab. Stack is ON by default
   * (ADR-071) — S / the mobile Stack button DISABLES it, as the escape hatch for
   * intentional free / overlapping / below-grade placement.
   *
   * ADR-097 §Decision 6 (G3): the escape hatch is no longer gesture-local. Since
   * the floor is now an invariant of the pose entry rather than a side effect of
   * the assist, switching the assist off would leave floored entities still
   * unable to go under — the ability the S key used to grant would vanish
   * silently (#11). So S also DECLARES below-grade intent on the selected
   * entities that have a floor, and that declaration survives the gesture:
   * footings and piles become entities that were *declared* to be under their
   * floor, and `checkGroundClearance()`'s warning regains its original meaning.
   *
   * ADR-170 S2 / O3: the floor comes from belonging to a zone. For a thing that
   * belongs to nothing there is no floor to declare it under, so S only turns
   * the assist off (`setBelowGradeIntent` declines and writes nothing).
   */
  toggleStackMode() {
    const { _ctrl: ctrl } = this
    const s = this.state
    s.stackMode = !s.stackMode
    s.stacking  = false
    // Free = "I mean to place this below grade"; Stack = "no, keep it on top".
    for (const id of ctrl._selectedIds) {
      ctrl._service.setBelowGradeIntent(id, !s.stackMode)
    }
    this.apply()
    this.updateStatus()
    ctrl._updateMobileToolbar()
  }

  /**
   * Updates the status bar text to reflect the current grab operation.
   */
  updateStatus() {
    const { _ctrl: ctrl } = this
    const s = this.state
    if (s.pivotSelectMode) {
      const MODE_LABEL = { all: 'All', vertex: 'Vertex', edge: 'Edge', face: 'Face' }
      const MODE_COLOR = { all: '#aaa', ...SUBELEMENT_COLORS }
      const m = s.pivotMode ?? 'all'
      ctrl._uiView.setStatusRich([
        { text: 'Select Pivot', bold: true, color: '#e8e8e8' },
        { text: MODE_LABEL[m], color: MODE_COLOR[m] },
        { text: 'Keys: 1 = vertex, 2 = edge, 3 = face', color: COLOR.textSecondary },
      ])
      return
    }

    const AXIS_COLORS = { x: '#e05252', y: '#6ab04c', z: '#4a9eed' }
    const parts = [{ text: 'Grab', bold: true, color: '#ffffff' }]

    if (s.axis) {
      parts.push({ text: s.axis.toUpperCase(), bold: true, color: AXIS_COLORS[s.axis] })
    }
    if (s.hasInput) {
      parts.push({ text: s.inputStr + '_', color: '#ffeb3b' })
    }
    if (s.pivotLabel !== 'Centroid') {
      parts.push({ text: s.pivotLabel, color: '#888' })
    }
    if (s.stackMode) {
      if (s.stacking) {
        parts.push({ text: 'Stack: ON', bold: true, color: '#a5d6a7' })
      } else {
        parts.push({ text: 'Stack', color: '#4caf50' })
      }
    } else {
      // Stack assist is the default (ADR-071) — the escaped state must be
      // visible, or free placement reads as a broken snap (#11).
      parts.push({ text: inputWords('STACK_OFF'), color: '#9e9e9e' })
    }
    if (s.snapping && s.snappedTarget) {
      parts.push({ text: `Snap: ${s.snappedTarget.label}`, bold: true, color: COLOR.snapTone })
    } else if (s.faceSnap) {
      // Why it moved and how not to, where it happened (原則 #16 / #11). The
      // partner-local face word stays in the offer banner, which can say it as
      // the viewers see it (ADR-184 D6) — not here (ADR-185 D1 revised).
      const partner = ctrl._scene.getObject(s.faceSnap.partnerId)
      parts.push({ text: `Snap: side of ${partner?.name ?? s.faceSnap.partnerId}`, bold: true, color: COLOR.snapTone })
      parts.push({ text: inputWords('FACE_SNAP_OFF'), color: COLOR.textSecondary })
    } else if (ctrl._altHeld && ctrl._activeObj instanceof Solid) {
      parts.push({ text: 'No snap (Alt)', color: COLOR.textSecondary })
    } else if (s.autoSnap) {
      parts.push({ text: 'Auto Snap [World]', color: '#80cbc4' })
      parts.push({ text: 'Origin / X / Y / Z', color: '#444' })
    } else if (ctrl._ctrlHeld) {
      parts.push({ text: `Grid: ${s.gridSize}`, bold: true, color: '#80cbc4' })
      parts.push({ text: 'Scroll to change', color: '#444' })
    }

    if (!s.hasInput) {
      // Where the box is drawn, not where the pointer asked: a stack or a floor moves it further
      // (Issue 613 — the bar said Z 50 beside a panel that said 150).
      const solid = ctrl._activeObj instanceof Solid ? ctrl._activeObj : null
      const d = solid ? solid._position.clone().sub(s.centroid) : s.lastDelta
      const at = solid ? getCentroid(ctrl._corners) : s.centroid.clone().add(d)
      // With a finger the screen has room for one of the two: how far it went (#622, #618).
      if (hasFinePointer()) {
        const [cx, cy, cz] = [at.x, at.y, at.z].map(v => v.toFixed(2))
        parts.push({ text: `X:${cx} Y:${cy} Z:${cz}`, color: '#546e7a' })
      }
      if (d.lengthSq() === 0 && !hasFinePointer()) {
        // Nothing moved yet: a zero Δ says less than how to move and how to end —
        // on touch the grab follows a drag and ends only at Confirm (#490).
        parts.push({ text: inputWords('CONFIRM_CANCEL'), color: COLOR.textSecondary })
      } else if (!hasFinePointer()) {
        const went = ['x', 'y', 'z'].filter(a => Math.abs(d[a]) >= 0.05).map(a => `${a.toUpperCase()} ${d[a] > 0 ? '+' : '−'}${panelNumber(Math.round(Math.abs(d[a]) * 10) / 10)}`)
        parts.push({ text: went.length ? `Moved ${went.join('  ')}` : 'Not moved', color: COLOR.textSecondary })
      } else {
        const dx = (d.x >= 0 ? '+' : '') + d.x.toFixed(2)
        const dy = (d.y >= 0 ? '+' : '') + d.y.toFixed(2)
        const dz = (d.z >= 0 ? '+' : '') + d.z.toFixed(2)
        parts.push({ text: `Δ ${dx} ${dy} ${dz}`, color: '#78909c' })
      }
    }

    ctrl._uiView.setStatusRich(parts)
  }

  // ── Pivot point selection ─────────────────────────────────────────────────

  /**
   * Enters pivot-selection sub-mode during an active grab.
   * Only available for Cuboid-based entities (Solid).
   */
  startPivotSelect() {
    const { _ctrl: ctrl } = this
    if (!ctrl._opState.is(S_GRAB_ACTIVE) || this.state.pivotSelectMode) return
    // Pivot selection uses Cuboid-specific vertex geometry — skip for non-Cuboid types.
    if (ctrl._activeObj instanceof ImportedMesh || ctrl._activeObj instanceof MeasureLine || ctrl._activeObj instanceof CoordinateFrame) return
    const s = this.state
    s.startCorners.forEach((c, i) => ctrl._corners[i].copy(c))
    ctrl._meshView.updateGeometry(ctrl._corners)
    ctrl._meshView.updateBoxHelper()
    s.pivotSelectMode = true
    s.pivotMode       = 'all'
    s.hoveredPivotIdx = -1
    s.candidates = getPivotCandidates(s.startCorners)
    ctrl._meshView.showPivotCandidates(s.candidates)
    this.updateStatus()
  }

  /**
   * Filters pivot candidates by sub-element type and refreshes the display.
   * @param {'all'|'vertex'|'edge'|'face'} mode
   */
  setPivotCandidateMode(mode) {
    const { _ctrl: ctrl } = this
    const s = this.state
    s.pivotMode = mode
    const corners = s.startCorners
    const candidates =
      mode === 'vertex' ? getVertexPivotCandidates(corners) :
      mode === 'edge'   ? getEdgePivotCandidates(corners)   :
      mode === 'face'   ? getFacePivotCandidates(corners)   :
                          getPivotCandidates(corners)
    s.candidates      = candidates
    s.hoveredPivotIdx = -1
    ctrl._meshView.showPivotCandidates(candidates)
    ctrl._meshView.setHoveredPivot(null)
    this.updateStatus()
  }

  /**
   * Updates the hovered pivot candidate based on the current mouse position.
   * Called on every pointer move when pivotSelectMode is active.
   */
  updatePivotHover() {
    const { _ctrl: ctrl } = this
    const s = this.state
    const SNAP_PX = 30
    let minDist    = Infinity
    let closestIdx = -1
    const mx = (ctrl._mouse.x + 1) / 2 * innerWidth
    const my = (-ctrl._mouse.y + 1) / 2 * innerHeight
    s.candidates.forEach((c, i) => {
      const ndc = c.position.clone().project(ctrl._camera)
      const sx  = (ndc.x + 1) / 2 * innerWidth
      const sy  = (-ndc.y + 1) / 2 * innerHeight
      const d   = Math.hypot(sx - mx, sy - my)
      if (d < minDist) { minDist = d; closestIdx = i }
    })
    if (minDist <= SNAP_PX && closestIdx >= 0) {
      s.hoveredPivotIdx = closestIdx
      const cand = s.candidates[closestIdx]
      ctrl._meshView.setHoveredPivot(cand)
      ctrl._uiView.setStatusRich([
        { text: 'Pivot', color: '#aaa' },
        { text: cand.label, bold: true, color: '#ffeb3b' },
      ])
    } else {
      s.hoveredPivotIdx = -1
      ctrl._meshView.setHoveredPivot(null)
      ctrl._uiView.setStatusRich([
        { text: 'Select Pivot', bold: true, color: '#e8e8e8' },
        { text: 'Click to confirm', color: '#aaa' },
        { text: 'Esc to cancel', color: '#666' },
      ])
    }
  }

  /**
   * Cancels pivot-select sub-mode and returns to regular grab mode.
   */
  cancelPivotSelect() {
    const { _ctrl: ctrl } = this
    const s = this.state
    s.pivotSelectMode = false
    s.hoveredPivotIdx = -1
    ctrl._meshView.clearPivotDisplay()
    this.updateStatus()
  }

  /**
   * Resets the drag plane and start point to the current pivot position.
   * Called after a pivot is confirmed via pivot select (G→V).
   */
  restartFromPivot() {
    const { _ctrl: ctrl } = this
    const s = this.state
    const pivot = s.pivot
    // Same policy as start() — a pivot change must not silently swap a resting
    // entity back onto the camera plane (this path had no entity branch at all).
    s.dragPlane.setFromNormalAndCoplanarPoint(
      resolveDragPlaneNormal(ctrl._activeObj, {
        camera: ctrl._camera, scene: ctrl._scene, service: ctrl._service,
      }),
      pivot,
    )
    s.startPoint.copy(pivot)
    s.axis     = null
    s.inputStr = ''
    s.hasInput = false
    s.startMouse.copy(ctrl._mouse)
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  /**
   * Returns a THREE.Vector3 for the given axis letter.
   * @param {'x'|'y'|'z'} axis
   * @returns {THREE.Vector3}
   */
  _getAxisVec(axis) {
    return new THREE.Vector3(
      axis === 'x' ? 1 : 0,
      axis === 'y' ? 1 : 0,
      axis === 'z' ? 1 : 0,
    )
  }

  /**
   * Applies `delta` to the active object and all other selected objects.
   * Uses each object's own startCorners snapshot from `state.allStartCorners`.
   * @param {import('three').Vector3} delta
   */
  _applyDeltaToAll(delta, faceAssist = null) {
    const { _ctrl: ctrl } = this
    const s = this.state
    // The handler asks; the entry decides. Every clamp this method used to run
    // afterwards now lives inside applyPreviewTranslation (ADR-097 §Decision 3).
    // The face snap is asked for only by the hand's paths (ADR-185 D1).
    const { stacking, stackContact, refused, faceSnap } = ctrl._service.applyPreviewTranslation(
      s.segmentStartCorners,
      s.segmentStartPositions,
      delta,
      { stackAssist: s.stackMode && s.axis !== 'z', activeId: ctrl._activeObj?.id ?? null, faceAssist },
    )
    // The coordinate readout shows where the thing went, snap included.
    s.lastDelta.copy(delta)
    if (faceSnap) {
      const start = s.segmentStartPositions?.get(ctrl._activeObj?.id)
      if (start && ctrl._activeObj instanceof Solid) s.lastDelta.copy(ctrl._activeObj._position).sub(start)
    }
    s.stacking = stacking
    if (stackContact) s.stackContact = stackContact
    this.noteStackLanding(stackContact)
    this.noteFaceSnap(faceSnap)
    // The entry kept part of the request from happening (a zone height that
    // would put a member on two floors — ADR-170 D5): say why, once per
    // gesture, never a silent stop (原則 #11).
    if (refused && s.refusalShown !== refused) {
      s.refusalShown = refused
      ctrl._uiView.showToast(refused, { type: 'warn' })
    }
  }

  /**
   * Applies grab when the user has typed a numeric distance along the axis.
   */
  _applyFromInput() {
    const { _ctrl: ctrl } = this
    const s = this.state
    s.snapping = false
    const parsed = parseFloat(s.inputStr)
    if (s.inputStr && isNaN(parsed)) {
      ctrl._uiView.showToast('Invalid number')
      return
    }
    const dist    = isNaN(parsed) ? 0 : parsed
    const axisVec = this._getAxisVec(s.axis)
    this._applyDeltaToAll(axisVec.clone().multiplyScalar(dist))
  }

  /**
   * Applies free (camera-facing plane) grab based on raycaster intersection.
   */
  _applyFree() {
    const { _ctrl: ctrl } = this
    const s = this.state
    ctrl._raycaster.setFromCamera(ctrl._mouse, ctrl._camera)
    const pt = new THREE.Vector3()
    if (!ctrl._raycaster.ray.intersectPlane(s.dragPlane, pt)) return
    let delta = pt.clone().sub(s.startPoint)
    if (s.autoSnap) {
      delta = this._trySnapToGeometry(delta)
    } else if (ctrl._ctrlHeld) {
      delta = this._applyGridSnapToDelta(delta)
      s.snapping      = false
      s.snappedTarget = null
    } else {
      s.snapping      = false
      s.snappedTarget = null
      const _fgTension = ctrl._service.getLinkDragTension()
      if (_fgTension > 0) delta.multiplyScalar(Math.max(0.15, 1.0 - Math.min(_fgTension, 1.0) * 0.85))
    }
    this._applyDeltaToAll(delta, this.faceAssist(null, delta))
  }

  /**
   * Applies axis-constrained grab: projects mouse movement onto the world axis
   * using the analytic Jacobian of the perspective projection (immune to
   * behind-camera sign-flip that the old pivot+axisVec NDC approach had).
   */
  _applyAxisConstrained() {
    const { _ctrl: ctrl } = this
    const s = this.state
    const axisVec = this._getAxisVec(s.axis)

    // Compute the screen-space direction of the world axis using the analytic
    // Jacobian of the perspective projection, evaluated at the grab pivot.
    //
    // The previous approach projected (pivot + axisVec) to NDC and subtracted
    // project(pivot). When the camera is close to the object, (pivot + axisVec)
    // can land behind the camera. THREE.js perspective division by a negative W
    // flips the NDC sign, reversing the apparent axis direction and causing the
    // object to move opposite to the cursor.
    //
    // The Jacobian d(ndc)/dt at t=0 is computed entirely at the pivot point
    // (always in front of the camera), so it is immune to this sign-flip.
    //
    // Derivation for perspective projection  ndc.x = x_c * f_x / (−z_c):
    //   dx_ndc/dt = f_x * (v_x * (−z_c) − x_c * v_z) / z_c²
    //   dy_ndc/dt = f_y * (v_y * (−z_c) − y_c * v_z) / z_c²
    // where (x_c, y_c, z_c) = pivot in camera space, (v_x, v_y, v_z) = axis
    // in camera space, and z_c < 0 for points in front of the camera.
    const P_c = s.pivot.clone().applyMatrix4(ctrl._camera.matrixWorldInverse)
    const v_c = axisVec.clone().transformDirection(ctrl._camera.matrixWorldInverse)
    const f_y = 1 / Math.tan(THREE.MathUtils.degToRad(ctrl._camera.fov * 0.5))
    const f_x = f_y / ctrl._camera.aspect
    const z   = P_c.z    // negative for in-front points

    const dx        = f_x * (v_c.x * (-z) - P_c.x * v_c.z) / (z * z)
    const dy        = f_y * (v_c.y * (-z) - P_c.y * v_c.z) / (z * z)
    const screenLen = Math.sqrt(dx * dx + dy * dy)
    if (screenLen < 1e-4) return

    const axisNormX = dx / screenLen
    const axisNormY = dy / screenLen

    const mdx  = ctrl._mouse.x - s.startMouse.x
    const mdy  = ctrl._mouse.y - s.startMouse.y
    const dist = (mdx * axisNormX + mdy * axisNormY) / screenLen

    if (s.autoSnap) {
      const delta        = new THREE.Vector3().addScaledVector(axisVec, dist)
      const snappedDelta = this._trySnapToGeometry(delta)
      this._applyDeltaToAll(snappedDelta)
    } else if (ctrl._ctrlHeld) {
      s.snapping      = false
      s.snappedTarget = null
      const g           = s.gridSize
      const snappedDist = Math.round(dist / g) * g
      this._applyDeltaToAll(axisVec.clone().multiplyScalar(snappedDist))
    } else {
      s.snapping      = false
      s.snappedTarget = null
      const _acTension = ctrl._service.getLinkDragTension()
      const _acDist    = _acTension > 0 ? dist * Math.max(0.15, 1.0 - Math.min(_acTension, 1.0) * 0.85) : dist
      const delta = axisVec.clone().multiplyScalar(_acDist)
      this._applyDeltaToAll(delta, this.faceAssist(axisVec, delta))
    }
  }

  /**
   * Snaps `delta` to the nearest geometry snap target within SNAP_PX pixels.
   * Returns a corrected delta pointing at the snap target, or the original delta.
   */
  _trySnapToGeometry(delta) {
    const { _ctrl: ctrl } = this
    const s = this.state
    const pivotAfter = s.pivot.clone().add(delta)
    const pScreen    = projectToScreen(pivotAfter, ctrl._camera)

    const grabbedIds   = new Set(s.allStartCorners.keys())
    const geoTargets   = collectSnapTargets(ctrl._scene.objects, s.snapMode, grabbedIds)
    const worldTargets = collectWorldSnapTargets(pivotAfter)
    const targets      = [...geoTargets, ...worldTargets]
    s.snapTargets      = targets
    const bestTarget   = pickBestSnapTarget(targets, pScreen.x, pScreen.y, ctrl._camera)

    if (bestTarget) {
      s.snapping      = true
      s.snappedTarget = bestTarget
      return bestTarget.position.clone().sub(s.pivot)
    }
    s.snapping      = false
    s.snappedTarget = null
    return delta
  }

  /** Rounds each component of `delta` to the current grid size. */
  _applyGridSnapToDelta(delta) {
    const g = this.state.gridSize
    return new THREE.Vector3(
      Math.round(delta.x / g) * g,
      Math.round(delta.y / g) * g,
      Math.round(delta.z / g) * g,
    )
  }
}
