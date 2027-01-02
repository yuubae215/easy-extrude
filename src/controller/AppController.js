/**
 * AppController - handles user input and coordinates the animation loop.
 *
 * Connects SceneModel (domain state) with the View layer (SceneView / MeshView /
 * UIView / OutlinerBridge). Owns only transient interaction state (drag, hover,
 * grab, sketch phase, etc.) — persistent domain state lives in SceneModel.
 *
 * Side effects: event listener registration, requestAnimationFrame, SceneModel
 * and View mutations.
 */
import * as THREE from 'three'
import {
  buildCuboidFromRect,
  computeOutwardFaceNormal,
  getCentroid,
  collectSnapTargets,
} from '../model/CuboidModel.js'
import { SceneService }    from '../service/SceneService.js'
import { Solid }           from '../domain/Solid.js'
import { Profile }         from '../domain/Profile.js'
import { besideWhatHidesIt, clearSpot } from '../domain/freePlace.js'
import { ImportedMesh }      from '../domain/ImportedMesh.js'
import { isTurnable }        from '../domain/turnable.js'
import { MeasureLine }       from '../domain/MeasureLine.js'
import { transferEndpointRefusal } from '../domain/transfer.js'
import { gateMeasuredLine, gateGrab, gateRotate, gateEdit, gateDelete, gateStack } from '../view/ChromeGates.js'
import { RUNNING } from '../utils/infoBarText.js'
import { CoordinateFrame }   from '../domain/CoordinateFrame.js'
import { CONTEXTUAL }        from '../view/VisibilityAxes.js'
import { reparentBlockedReason } from './frameParentOptions.js'
import { solidsInWorld } from '../domain/placedOnFrame.js'
import { LONG_PRESS }        from '../view/LongPress.js'
import { isOriginFrame, isOriginFrameName } from '../domain/originFrame.js'
import { NO_RELATIONS } from '../view/RowRelations.js'
import { inheritsPose } from '../domain/fixedJointFollowers.js'
import { isRobotBaseFrame, isFlangeMountedTcp, isRobotTcpFrame, isRobotFlangeFrame, isLegacyBaseRelativeTcp, resolveRobots, robotBaseAbove } from '../domain/robotFrames.js'
import { carriedFrames, composePose } from '../domain/carriedFrames.js'
import { FLANGE_HELD_REASON, DEFAULT_TOOL_MOUNT, toolMountEditBlockedReason, toolMountOf } from '../domain/robotTool.js'
import { handOf } from '../domain/robotHand.js'
import { resolveDragPlaneNormal } from './dragPlaneNormal.js'
import { CLICK_TARGET_KIND } from '../domain/clickTarget.js'
import { Face }            from '../graph/Face.js'
import { ICONS }           from '../view/UIView.js'
import { NodeEditorView }  from '../view/NodeEditorView.js'
import { viewElevation }   from '../view/MapVisualMath.js'
import { CommandStack }              from '../service/CommandStack.js'
import { createExtrudeSketchCommand } from '../command/ExtrudeSketchCommand.js'
import { keyBelongsToField, takesTyping } from '../view/TypingField.js'
import { createAddSolidCommand }      from '../command/AddSolidCommand.js'
import { createAddProfileCommand }    from '../command/AddProfileCommand.js'
import { createSolidRotateCommand } from '../command/SolidRotateCommand.js'
import { createAddImportedMeshCommand } from '../command/AddImportedMeshCommand.js'
import { StepImportController } from './StepImportController.js'
import { StepPreviewView } from '../view/StepPreviewView.js'
import { readElementsAside } from '../service/MeshElementsReader.js'
import { readStepFile } from '../service/StepReader.js'
import { createDeleteCommand }        from '../command/DeleteCommand.js'
import { createRenameCommand }        from '../command/RenameCommand.js'
import { createSetIfcClassCommand }   from '../command/SetIfcClassCommand.js'
import { createSetPlaceTypeCommand }  from '../command/SetPlaceTypeCommand.js'  // N-panel place type change (post-hoc push)
import { createReparentFrameCommand } from '../command/ReparentFrameCommand.js'
import { createMoveCommand }          from '../command/MoveCommand.js'         // N-panel typed position (post-hoc push)
import { createFrameRotateCommand }   from '../command/FrameRotateCommand.js'  // N-panel typed frame rotation (post-hoc push)
import { downloadSceneJson }          from '../service/SceneExporter.js'
import { stepBytes, stepThingsOf } from '../service/StepExporter.js'
import { flowBpmn } from '../service/FlowExporter.js'
import { flowGraph } from '../domain/flowGraph.js'
import { createAddAnnotationCommand } from '../command/AddAnnotationCommand.js'
import { HELP_PLACE } from '../view/HelpTopics.js'
import { NAVIGATOR_SIDE } from '../view/NavigatorSides.js'
import { downloadBlob } from '../service/BrowserDownload.js'
import { pickFile } from '../service/BrowserFilePick.js'
import { fileTimestamp } from '../service/DownloadName.js'
import { parseImportJson }            from '../service/SceneImporter.js'
import { AnnotatedLine }   from '../domain/AnnotatedLine.js'
import { routeOnScreen }   from '../domain/traffic.js'
import { AnnotatedRegion } from '../domain/AnnotatedRegion.js'
import { AnnotatedPoint }  from '../domain/AnnotatedPoint.js'
import { getPlaceTypeEntry } from '../domain/PlaceTypeRegistry.js'
import { SpatialLink } from '../domain/SpatialLink.js'
import { createSpatialLinkCommand }           from '../command/CreateSpatialLinkCommand.js'
import { isCameraFrame } from '../domain/visionCamera.js'
import { createCreateCoordinateFrameCommand } from '../command/CreateCoordinateFrameCommand.js'
import { createAddRobotCommand }              from '../command/AddRobotCommand.js'
import { createMountAnnotationCommand }       from '../command/MountAnnotationCommand.js'
import { createFastenFrameCommand }           from '../command/FastenFrameCommand.js'
import { RoleService }                        from '../service/RoleService.js'
import { StateMachine } from '../core/StateMachine.js'
import {
  S_OBJECT_IDLE, S_GRAB_ACTIVE, S_ROTATE_ACTIVE,
  S_FACE_EXTRUDE, S_MEASURE_PLACING, S_LINK_MODE,
  S_FRAME_PLACEMENT, S_LOOK_AREA_DRAW, S_MOUNT_PICKING,
  S_QUICK_DRAG, S_RECT_SELECT,
  EO_IDLE, EO_1D_DRAG, EO_2D_SKETCH_DRAW,
} from '../core/editorStates.js'
import { EndpointDragState } from '../core/states/EndpointDragState.js'
import { SketchDrawState }   from '../core/states/SketchDrawState.js'
import { QuickDragState }    from '../core/states/QuickDragState.js'
import { RectSelectState }   from '../core/states/RectSelectState.js'
import { inferSuggestions, touchingSolidIds } from '../service/SemanticInferencer.js'
import { relationBodyOf, middleOfBody } from '../domain/relationBody.js'
import { faceCorners } from '../view/ArrangementStatusMath.js'
import { ClaimFaceEffect } from '../view/ClaimFaceEffect.js'
import { OFFER_CAP, offerPhase, selectedOffer } from '../service/OfferChoice.js'
import { SpatialLinkView, LINK_TYPE_COLORS } from '../view/SpatialLinkView.js'
import { RotateSectorPreview }        from '../view/RotateSectorPreview.js'
import { MotionGovernor }             from '../view/MotionGovernor.js'
import { BootReveal }                 from '../view/BootReveal.js'
import { MIN_FRAME_RADIUS, EMPTY_SCENE_RADIUS, BOOT_VIEW_RADIUS } from '../view/CameraMath.js'
import { PROJECTION }                 from '../view/SceneView.js'
import { CameraFlight }               from '../view/CameraFlight.js'
import { clipPlanesFor, frustumForDistance, panIntoRect, reframed, facePose, sphereIntoRect } from '../view/CameraMath.js'
import { createLandingEffect, planLandingEffect } from '../view/LandingEffects.js'
import { lifecycleShapeOf }           from './lifecycleShape.js'
import { lifecycleDescriptor, landingAnchor, boundsOf } from '../view/CommandFeedbackMath.js'
import { SnapFlash }                  from '../view/SnapFlash.js'
import { CelebrationField }           from '../view/CelebrationField.js'
import { commandMilestone, celebrationDescriptor } from '../view/CelebrationMath.js'
import { startTour, nextTourState, TOUR_ANSWER, TOUR_SELECTION } from '../view/TourMath.js'
// Launch / Home screen (ADR-089): the Layout DSL entry. The catalog is pure
// metadata; the controller owns the file → DSL import map (a static JSON import
// side effect, PHILOSOPHY #3), and the load opens the DSL as a Context
// document — the same loadContext path as any document (ADR-162, §1.1).
import { docFromLayout, createBlankDoc } from '../context/DocBuilder.js'
import { getLayoutTemplateMeta }      from '../layout/LayoutTemplateCatalog.js'
import { layoutPlanOf }               from '../view/LayoutPlanMath.js'
import layoutPickPlace                from '../../examples/layout_pick_place_cell.json'
import layoutConveyor                 from '../../examples/layout_conveyor_line.json'
import layoutPalletizing              from '../../examples/layout_palletizing.json'
import layoutFactoryCell              from '../../examples/factory_layout.json'
import { PlaceToolController }        from './place/PlaceToolController.js'
import { ContextDemoController }      from './ContextDemoController.js'
import { ContextController }          from './ContextController.js'
import { GraspController }            from './GraspController.js'
import { GraspGhostView }             from '../view/GraspGhostView.js'
import { GraspSampleView }            from '../view/GraspSampleView.js'
import { GraspDeclarationView }       from '../view/GraspDeclarationView.js'
import { LookPlaceView }              from '../view/LookPlaceView.js'
import { LookPlaceController }        from './LookPlaceController.js'
import { TrayStopsController }        from './TrayStopsController.js'
import { TrayStopsView }              from '../view/TrayStopsView.js'
import { KpiPictureView }             from '../view/KpiPictureView.js'
import { SwingArcView }               from '../view/SwingArcView.js'
import { ArrangementStatusView }      from '../view/ArrangementStatusView.js'
import { ArrangementController }      from './ArrangementController.js'
import { OfferBannerController }      from './OfferBannerController.js'
import { ZoneOwnershipController }    from './ZoneOwnershipController.js'
import { ROBOT_ARMS, judgedArmOf }     from '../view/robotSkeleton.js'
import { robotModelOf, ROBOT_MODEL_STATE, robotModelById } from '../domain/robotModel.js'
import { ContextService }             from '../service/ContextService.js'
import { useUIStore }                 from '../store/uiStore.js'
import { selectionAfterProjection } from '../domain/selectionAcrossProjection.js'
import { relationRef }               from '../domain/selection.js'
import { renderableEndEffectorFrame } from '../view/GraspGhostMath.js'
import { mPointToMM, MM_PER_METER } from '../domain/worldUnits.js'
import { SCREEN_CLAIM }               from '../view/ScreenClaim.js'
import { RotationHandler }            from './handler/RotationHandler.js'
import { GrabOperationHandler }       from './handler/GrabOperationHandler.js'
import { MeasurePlacementHandler }    from './handler/MeasurePlacementHandler.js'
import { LinkCreationHandler }        from './handler/LinkCreationHandler.js'
import { FaceExtrudeHandler }         from './handler/FaceExtrudeHandler.js'
import { FramePlacementHandler }         from './handler/FramePlacementHandler.js'
import { LookAreaDrawHandler } from './handler/LookAreaDrawHandler.js'
import { EditModeSelectionHandler }      from './handler/EditModeSelectionHandler.js'
import { ContextMenuHandler }            from './handler/ContextMenuHandler.js'
import { SelectionManager }             from './SelectionManager.js'
import { UIStateManager }               from './UIStateManager.js'
import {
  projectToScreen,
  filterNearbySnapTargets,
  findNearestSnapCandidate,
} from './snap/SnapSystem.js'
import { HitTestService } from './HitTestService.js'
import { acceptDoubleTap } from '../view/TapGesture.js'
import { TOUCH_DOF_ASSIGNMENT } from '../view/CameraGestures.js'
import { inputWords } from '../view/InputWords.js'
import { COLOR } from '../theme/tokens.js'
import { isNarrowViewport, hasFinePointer } from '../view/Viewport.js'
import { leftDockWidth, freeViewRect, rightCornerBoxes } from '../view/EdgeOccupancy.js'
import { placeEntityLabels } from '../view/EntityLabel.js'
import { stoppedAtFloorText } from '../view/FloorWords.js'
import { floorStance, floorShowsContents } from '../view/FloorSheet.js'
import { toolbarPresence } from '../view/ToolbarPresence.js'
import { isContainer, CONTAINER_EDIT_DEFERRED_REASON } from '../domain/hollowBody.js'
import { toastReason } from '../view/ToastReason.js'
import { confirmReplaceScene } from './ReplaceSceneGate.js'

// ── Module-level helpers ──────────────────────────────────────────────────────

/**
 * Whether this build serves fabricated grasp answers (ADR-117).
 *
 * Written as the bare `import.meta.env.VITE_GRASP_STUB` on purpose: Vite's
 * define substitution matches that exact expression, so in a normal build the
 * comparison folds to `false` at module scope and Rollup can prove the dynamic
 * `import('../../mocks/…')` guarded by it is unreachable. Writing it with
 * optional chaining (`import.meta.env?.…`) defeats the substitution, the branch
 * survives as a live condition, and the entire stub ships as a lazy chunk in the
 * production bundle — which is what happened on the first attempt, and what
 * `mocks/graspStub/mocks-excluded-from-build.test.js` caught.
 */
const GRASP_STUB_ENABLED = import.meta.env.VITE_GRASP_STUB === '1'

/** A finger that moved less than this between down and up tapped (px). */
const TAP_SLOP_PX = 8
/** 1 km, in mm: past it a cell is nowhere on the screen, and a typed place is a slip of the finger (Issue 613). */
const FARTHEST_PLACE = 1_000_000
/** The side of a box that is added (ADR-136), mm. */
const NEW_BOX = 100
/** From this many triangles on, writing or placing shapes can hold the page for a second. */
const isHeavy = (/** @type {number} */ triangles) => triangles > 200_000
/** Long enough for the words of `sayWhile` to have faded in. */
const WORDS_SHOWN_MS = 200

/** Field-wise equality of two TourFacts snapshots (skips a store write per event). */
function sameTourFacts(a, b) {
  return !!a && !!b && Object.keys(b).every(key => a[key] === b[key])
}

export class AppController {
  /**
   * @param {import('../view/SceneView.js').SceneView}       sceneView
   * @param {import('../view/UIView.js').UIView}             uiView
   * @param {import('../view/GizmoView.js').GizmoView}       gizmoView
   * @param {import('../view/OutlinerBridge.js').OutlinerBridge} outlinerView
   */
  constructor(sceneView, uiView, gizmoView = null, outlinerView = null) {
    this._sceneView          = sceneView
    this._uiView             = uiView
    this._gizmoView          = gizmoView
    this._outlinerView       = outlinerView
    // Route world-gizmo axis clicks through the eased, interruptible flight
    // (ADR-068) instead of the old instant teleport. The closure is lazy —
    // `flyToView` runs only at click time, after `_motion` (constructed below)
    // and `start()` are live.
    this._gizmoView?.onRequestView?.(pose => this.flyToView(pose))
    this._rotateSectorPreview = new RotateSectorPreview(sceneView.scene)

    // ── Application service (owns SceneModel aggregate root) ─────────────
    // Inject the DERIVED flange rest pose (URDF FK at the shared rest pose,
    // ADR-088/151) from the view that renders the skeleton, so the scene composes
    // each tcp — stored as its tool mount — through the drawn flange.
    this._service = new SceneService(sceneView.scene, { flangeRestPoseByModel: sceneView.robotFlangeRestPoseByModel })
    this._service.setViewContext({
      camera:    sceneView.camera,
      renderer:  sceneView.renderer,
      container: document.body,
    })

    // ── Undo / Redo command history (ADR-022) ─────────────────────────────
    this._commandStack = new CommandStack()

    // Lifecycle-effect anchors (ADR-065 Phase 2 volume revision): the bounds
    // of the last entity seen appearing / vanishing in domain events, consumed
    // by the NEXT CommandStack landing (`_spawnLandingFx`). Controller-local
    // presentation state (ADR-062 §2 — never a uiStore/wire field). Last-wins
    // is safe: frames have no corners and never override the primary entity,
    // and every landing resets both slots so stale load/boot anchors cannot
    // leak past the first committed operation.
    this._lifecycleAnchors = { added: null, removed: null }
    // Map annotations whose light is still going out after a soft delete
    // (ADR-166 M3b). A detached entity has left `_scene.objects`, which is the
    // only thing the render loop walks — without this set the exit would never
    // be ticked and the annotation would freeze on screen. Filled by the event
    // that fires the obligation (`objectRemoved` — 原則 #32), drained by the
    // loop once the view reports it is no longer drawn, and by `objectAdded`
    // (an undo mid-exit hands the entity back to the main walk).
    /** @type {Set<AnnotatedPoint|AnnotatedLine|AnnotatedRegion>} */
    this._exitingAnnotations = new Set()

    /** @type {object|null} memoized file → floor plan map for the Home cards (ADR-166 M4c) */
    this._layoutPlanCache = null

    // ── Domain event subscriptions — keep View in sync with domain state ──
    this._service.on('objectAdded',   obj       => {
      this._ctxCtrl?.noteSceneBodiesChanged()
      this._exitingAnnotations.delete(obj)
      readElementsAside(obj)
      // The lifecycle voxels are cut from the entity's declared shape
      // (ADR-166 M5 — by type, not by corner count).
      const lifecycleBounds = boundsOf(obj.corners)
      if (lifecycleBounds) this._lifecycleAnchors.added = { id: obj.id, ...lifecycleBounds, shape: lifecycleShapeOf(obj) }
      const type = obj instanceof ImportedMesh
        ? 'imported'
        : obj instanceof MeasureLine
          ? 'measure'
          : obj instanceof CoordinateFrame
            ? 'frame'
            : obj instanceof Profile
              ? 'sketch'
              : obj instanceof AnnotatedLine
                ? 'annot-line'
                : obj instanceof AnnotatedRegion
                  ? 'annot-region'
                  : obj instanceof AnnotatedPoint
                    ? 'annot-point'
                    : 'cuboid'
      // The row's eye is DECLARED at birth, from the axis itself (ADR-096 §G1).
      // It used to be a hardcoded `visible: true` the row had never derived from
      // anything: at boot the `tcp` row said "eye open" while nothing was drawn,
      // and the first click then sent `false` to something already hidden.
      outlinerView?.addObject(
        obj.id, obj.name, type, obj.parentId ?? null,
        this._service.isExplicitVisible(obj.id),
      )
      // ADR-164 D2: an entity coming back (undo of a delete) can mend a broken
      // grasp relation — re-derive once per burst, like removal.
      this._scheduleRelationRefresh()
      // Origin frames are locked — cannot be dragged to a new parent (ADR-028)
      if (obj instanceof CoordinateFrame && isOriginFrame(obj)) {
        outlinerView?.setObjectLocked(obj.id, true)
      }
      // The row's link mark comes from the links themselves. A new entity has none,
      // but one brought
      // back by undo still has its own: a deletion leaves the links in place (#495).
      this._refreshLinkBadge(obj.id)
      this._publishRowRelations()
      if (obj instanceof CoordinateFrame) {
        // Robot rows wear their DECLARED role, not their name (ADR-090), and a
        // new base/tcp changes the roster the grasp panel selects from.
        if (obj.robotRole) outlinerView?.setRobotRole(obj.id, obj.robotRole)
        // A loaded camera arrives with its declaration (ADR-164 D3).
        if (isCameraFrame(obj)) outlinerView?.setIsCamera(obj.id, true)
        this._invalidateRobotRoster()
      }
      if (obj.ifcClass) outlinerView?.setObjectIfcClass(obj.id, obj.ifcClass)
      if (obj.placeType) outlinerView?.setObjectPlaceType(obj.id, obj.placeType)
      // Onboarding tour: the entity count is a tour fact (ADR-065 Phase 6) —
      // command-less adds (scene import) advance the quest here.
      this._updateTour()
    })
    // A frame's declared robot role was set (add / legacy upgrade — ADR-090): the
    // Outliner row's tooltip is role-driven, and the roster — which the robot's own
    // row (ROBOT) and the grasp panel both read — just changed.
    this._service.on('robotRoleChanged', (id, role) => {
      outlinerView?.setRobotRole(id, role)
      this._invalidateRobotRoster()
    })
    // A loaded scene carried pre-ADR-151 tcp frames (base-relative rest poses,
    // which never decided anything) and the upgrade replaced them with the
    // default tool mount. The entities and their relations survive; the values
    // did not — say so rather than changing them silently (原則 #11).
    this._service.on('robotTcpMountReset', (count) => {
      this._uiView.showToast(
        `${count} TCP frame${count > 1 ? 's' : ''} from an older file ${count > 1 ? 'were' : 'was'} reset to the default tool mount ` +
        `(tool0 → tcp, +Z ${DEFAULT_TOOL_MOUNT.translation.z} mm). The old value was a base-relative rest pose, not a tool mount.`,
        { type: 'warn' },
      )
    })
    // An entity's `explicit` visibility axis was DECLARED at birth (ADR-096 §G1).
    // The row seeds its eye at `objectAdded`, which for a robot base runs before
    // the robot role exists — so the seed classified it as an ordinary frame and
    // the row said "Show" over a drawn arm. The declaration now announces itself
    // and the row follows the axis rather than a snapshot of it (ADR-132).
    this._service.on('explicitVisibilityChanged', (id, visible) => {
      outlinerView?.setObjectVisible(id, visible)
    })
    // Update outliner hierarchy and N panel when a frame is re-parented (ADR-028)
    this._service.on('frameReparented', ({ id, newParentId }) => {
      outlinerView?.reparentObject(id, newParentId)
      if (id === this._scene.activeId) this._updateNPanel()
    })
    this._service.on('objectRemoved', (id, obj) => {
      this._ctxCtrl?.noteSceneBodiesChanged()
      const lifecycleBounds = boundsOf(obj?.corners)
      if (lifecycleBounds) this._lifecycleAnchors.removed = { id, ...lifecycleBounds, shape: lifecycleShapeOf(obj) }
      if ((obj instanceof AnnotatedPoint || obj instanceof AnnotatedLine || obj instanceof AnnotatedRegion)
          && obj.meshView?.drawn) {
        this._exitingAnnotations.add(obj)
      }
      outlinerView?.removeObject(id)
      this._publishRowRelations()
      // Onboarding tour: the solid count words the add quest ("Add a box" /
      // "Add another box") and decides whether a box can still be selected.
      this._updateTour()
      // A removed base frame drops a robot from the roster (ADR-090) — including
      // to ZERO, which is a legal state nothing silently repairs. The entity
      // payload is additive (older emitters omit it), so an absent `obj` also
      // invalidates: guessing "not a frame" would silently keep a stale roster.
      if (!obj || obj instanceof CoordinateFrame) this._invalidateRobotRoster()
      // ADR-164 D2: a grasp relation whose object or tcp just left the scene is
      // now a BROKEN row — the row must say so the moment it happens, not at the
      // next document edit (the event owns the refresh — 原則 #32).
      this._scheduleRelationRefresh()
    })
    // ADR-152 D3: a tcp's hand changed — the grasp panel's roster carries it.
    // ADR-164 D1: the hand is edited on the tcp's own N panel, so that panel
    // re-reads too (the event, not the editor, owns the refresh — 原則 #32).
    // ADR-179 D1: which arm a robot is changed — its drawn chain (the stage set
    // rebuilds on the next sync), its flange and the grasp roster all re-read
    // (the event owns the refresh — 原則 #32).
    this._service.on('robotModelChanged', () => {
      this._publishRowRelations()
      this._invalidateRobotRoster()
      this._updateNPanel()
    })
    // ADR-178 S2: what a robot moves, from where to where, changed — the arm's
    // panel re-reads its transfers from the roster (the event owns the refresh).
    this._service.on('robotTransfersChanged', () => {
      this._publishRowRelations()
      this._graspCtrl?.refreshRobots()
      this._updateNPanel()
    })
    // ADR-181 S1: a Solid's node declaration changed — its own panel re-reads.
    this._service.on('flowNodeChanged', () => {
      this._publishRowRelations()
      this._updateNPanel()
    })
    this._service.on('routeTrafficChanged', (id, traffic) => {
      this._scene.getObject(id)?.meshView.setTraffic(traffic)
      this._ctxCtrl?.noteSceneBodiesChanged()
      this._updateNPanel()
    })
    this._service.on('tcpHandChanged', () => {
      this._graspCtrl?.refreshRobots()
      this._updateNPanel()
    })
    // ADR-164 D3: a camera was declared / moved by "copy view" / removed — the
    // grasp panel's camera roster and the camera's own N panel re-read (the
    // event owns the refresh — 原則 #32). The frustum is redrawn by the writer.
    this._service.on('frameCameraChanged', (id) => {
      outlinerView?.setIsCamera(id, isCameraFrame(this._scene.getObject(id)))
      this._graspCtrl?.refreshCameras()
      this._updateNPanel()
    })
    this._service.on('objectRenamed', (id, nm)  => {
      outlinerView?.setObjectName(id, nm)
      // A rename only changes a robot's LABEL now (identity is the entity id —
      // ADR-090), but the panel's roster shows labels, so re-publish it.
      if (this._scene.getObject(id) instanceof CoordinateFrame) this._invalidateRobotRoster()
      if (id === this._scene.activeId && this._scene.selectionMode === 'object') {
        this._refreshObjectModeStatus()
      }
      // Update floating 3D label if entity has one (CoordinateFrame, AnnotatedPoint)
      const renamedObj = this._scene.getObject(id)
      renamedObj?.meshView?.setLabelText?.(nm)
      renamedObj?.meshView?.setName?.(nm)
    })
    this._service.on('activeChanged', id        => {
      outlinerView?.setActive(id)
      // Onboarding tour: the committed selection is a tour fact (ADR-065 Phase 6).
      this._updateTour()
    })
    // A tray whose cavity does not fit its outer size stays solid — say so (原則 #11).
    // Fires during load, before the body is in the model — so the name rides the event.
    this._service.on('innerDimensionsRejected', (id, reason, name) => {
      this._uiView.showToast(`"${name}" is drawn solid: its cavity is invalid — ${reason}`, { type: 'warn' })
    })
    this._service.on('objectIfcClassChanged', (id, ifcClass) => {
      outlinerView?.setObjectIfcClass(id, ifcClass)
    })
    this._service.on('objectPlaceTypeChanged', (id, placeType) => {
      outlinerView?.setObjectPlaceType(id, placeType)
      // Update view color when place type changes
      const obj = this._scene.getObject(id)
      if (obj?.meshView?.setPlaceType) obj.meshView.setPlaceType(placeType, obj.name)
      this._ctxCtrl?.noteSceneBodiesChanged()   // a Route may be where people walk (ADR-197 D11)
      // Refresh N panel if this is the active object
      if (id === this._scene.activeId) this._updateNPanel()
    })
    // SpatialLink events — refresh outliner badges and N panel (ADR-030 Phase 4)
    this._service.on('spatialLinkAdded', (link) => {
      this._refreshLinkBadge(link.sourceId)
      this._refreshLinkBadge(link.targetId)
      if (link.sourceId === this._scene.activeId || link.targetId === this._scene.activeId) {
        this._updateNPanel()
      }
      this._publishRowRelations()
    })
    this._service.on('spatialLinkRemoved', () => {
      // Refresh all badges — a removal may drop an entity's link count to 0
      for (const obj of this._scene.objects.values()) {
        this._refreshLinkBadge(obj.id)
      }
      if (this._activeObj) this._updateNPanel()
      this._publishRowRelations()
    })

    this._service.on('geometryApplied', ({ objectId }) => {
      this._ctxCtrl?.noteSceneBodiesChanged()
      const obj = this._scene.getObject(objectId)
      const sphere = obj?.meshView?.cuboid?.geometry?.boundingSphere
      if (sphere && sphere.radius > 0) {
        this._sceneView.fitCameraToSphere(sphere.center, sphere.radius)
      }
    })
    this._service.on('geometryError', ({ message }) => {
      this._uiView.showToast(`Geometry error: ${message}`)
    })
    this._service.on('constraintCycleDetected', () => {
      this._uiView.showToast('Constraint cycle detected — some fastened links are inactive', { type: 'warn' })
    })
    this._service.on('anchorToleranceConflict', ({ cfIds }) => {
      this._uiView.showToast(`Anchor conflict: ${cfIds.size} frame(s) constrained by multiple Anchors with different tolerances`, { type: 'warn' })
    })
    // ── Wasm batch geometry rebuild progress (ADR-027 Phase 2) ────────────────
    this._service.on('batchRebuildStart', ({ total }) => {
      this._uiView.showImportProgress(0, `Building geometry… (0 / ${total})`)
    })
    this._service.on('batchRebuildProgress', ({ done, total }) => {
      const pct = Math.round((done / total) * 100)
      this._uiView.showImportProgress(pct, `Building geometry… (${done} / ${total})`)
    })
    this._service.on('batchRebuildEnd', () => {
      this._uiView.hideImportProgress()
    })

    // ── Measure placement handler (delegated to MeasurePlacementHandler) ──
    this._measureHandler  = new MeasurePlacementHandler(this)

    // ── SpatialLink creation handler (delegated to LinkCreationHandler) ───
    this._linkHandler     = new LinkCreationHandler(this)
    this._spatialLinkMode = this._linkHandler.state

    // ── Primary operation FSM (ADR-039) ──────────────────────────────────
    // Single source of truth for which Object Mode operation is currently active.
    // Replaces five separate `.active` boolean flags (grab/rotate/faceExtrude/
    // measure/spatialLink). Mutual exclusion is structural: BEGIN_X can only
    // fire from S_OBJECT_IDLE, so two operations can never be active simultaneously.
    this._opState = new StateMachine(S_OBJECT_IDLE, [
      // Grab
      { from: S_OBJECT_IDLE,    on: 'BEGIN_GRAB',          to: S_GRAB_ACTIVE },
      { from: S_GRAB_ACTIVE,    on: 'CONFIRM',              to: S_OBJECT_IDLE },
      { from: S_GRAB_ACTIVE,    on: 'CANCEL',               to: S_OBJECT_IDLE },
      // Rotate
      { from: S_OBJECT_IDLE,    on: 'BEGIN_ROTATE',         to: S_ROTATE_ACTIVE },
      { from: S_ROTATE_ACTIVE,  on: 'CONFIRM',              to: S_OBJECT_IDLE },
      { from: S_ROTATE_ACTIVE,  on: 'CANCEL',               to: S_OBJECT_IDLE },
      // Face Extrude (Edit Mode · 3D)
      { from: S_OBJECT_IDLE,    on: 'BEGIN_FACE_EXTRUDE',   to: S_FACE_EXTRUDE },
      { from: S_FACE_EXTRUDE,   on: 'CONFIRM',              to: S_OBJECT_IDLE },
      { from: S_FACE_EXTRUDE,   on: 'CANCEL',               to: S_OBJECT_IDLE },
      // Measure placement
      { from: S_OBJECT_IDLE,    on: 'BEGIN_MEASURE',        to: S_MEASURE_PLACING },
      { from: S_MEASURE_PLACING, on: 'CLOSE',               to: S_OBJECT_IDLE },
      // Spatial Link creation
      { from: S_OBJECT_IDLE,    on: 'BEGIN_LINK',              to: S_LINK_MODE },
      { from: S_LINK_MODE,      on: 'CONFIRM',                 to: S_OBJECT_IDLE },
      { from: S_LINK_MODE,      on: 'CANCEL',                  to: S_OBJECT_IDLE },
      // Frame placement pick sub-mode (ADR-034 §6)
      { from: S_OBJECT_IDLE,    on: 'BEGIN_FRAME_PLACEMENT',   to: S_FRAME_PLACEMENT },
      { from: S_FRAME_PLACEMENT, on: 'CONFIRM',                to: S_OBJECT_IDLE },
      { from: S_FRAME_PLACEMENT, on: 'CANCEL',                 to: S_OBJECT_IDLE },
      // Drawing a place to look at on a part's face (ADR-210 D3)
      { from: S_OBJECT_IDLE,    on: 'BEGIN_LOOK_AREA_DRAW',    to: S_LOOK_AREA_DRAW },
      { from: S_LOOK_AREA_DRAW, on: 'CONFIRM',                 to: S_OBJECT_IDLE },
      { from: S_LOOK_AREA_DRAW, on: 'CANCEL',                  to: S_OBJECT_IDLE },
      // Mount target picking (ADR-032 Phase H-6, Mobile)
      { from: S_OBJECT_IDLE,    on: 'BEGIN_MOUNT_PICKING',     to: S_MOUNT_PICKING },
      { from: S_MOUNT_PICKING,  on: 'CONFIRM',                 to: S_OBJECT_IDLE },
      { from: S_MOUNT_PICKING,  on: 'CANCEL',                  to: S_OBJECT_IDLE },

      { from: S_OBJECT_IDLE,   on: 'BEGIN_QUICK_DRAG',        to: S_QUICK_DRAG },
      { from: S_QUICK_DRAG,    on: 'CONFIRM',                  to: S_OBJECT_IDLE },
      { from: S_QUICK_DRAG,    on: 'CANCEL',                   to: S_OBJECT_IDLE },

      { from: S_OBJECT_IDLE,   on: 'BEGIN_RECT_SELECT',       to: S_RECT_SELECT },
      { from: S_RECT_SELECT,   on: 'CONFIRM',                  to: S_OBJECT_IDLE },
      { from: S_RECT_SELECT,   on: 'CANCEL',                   to: S_OBJECT_IDLE },
    ])

    // ── Mount picking state (ADR-032 Phase H-6, Mobile) ──────────────────
    // Entered via "Mount on frame ⊕" long-press context menu item.
    // The user taps a CoordinateFrame as the mount target.
    // Active state tracked by this._opState (S_MOUNT_PICKING).
    this._mountPicking = {
      /** @type {string|null} ID of the Annotated* entity to mount */
      sourceId: null,
    }

    // ── Annotation place tool (delegated to PlaceToolController) ─────────
    // ADR-103 retired Map Mode: what is left is a drawing TOOL, orthogonal to
    // the top-level mode and to the camera. AppController only asks
    // `.hasTool` — cardinality 0..1, and 0 means "do not intercept anything".
    this._placeToolCtrl = new PlaceToolController(this)

    // ── Context DSL demo (ADR-046/047, delegated to ContextDemoController) ─
    // Registers its own uiStore callbacks; AppController only ticks it.
    this._demoCtrl = new ContextDemoController(this)

    // ── Context-first project model (ADR-050) ─────────────────────────────
    // Owns the canonical Context DSL document and drives scene regeneration.
    // Phase 1 wires the load pipeline; UI entry points arrive in later phases.
    this._ctxService = new ContextService(this._service, {
      armOf: judgedArmOf,
      bodyOf: obj => (obj instanceof Solid ? { name: obj.name, writable: true }
        : obj instanceof ImportedMesh ? { name: obj.name, writable: false, corners: obj.corners.map(({ x, y, z }) => ({ x, y, z })) }
        : obj instanceof AnnotatedLine ? routeOnScreen(obj) : null),
    })
    this._ctxService.on('contextLoaded', ({ doc, compiled, onScreen }) => this._onContextLoaded(doc, compiled, onScreen))
    // The grasp roster is a projection of the document's declarations (ADR-129),
    // so it re-derives on the document edge — not only after the panel's own
    // setter resolves. Without this, Ctrl+Z of a declaration left the panel
    // showing what the document no longer says (原則 #5 / ADR-159).
    // ADR-164 D1: a declaration is edited on its owner's own N panel, and a doc
    // edit re-projects the scene — which drops the selection even though the same
    // ids come straight back. Without the re-select below, declaring an object's
    // mass deselected it and left its panel showing the value from BEFORE the
    // edit (a stale "not declared" — 原則 #11). The selection is captured on the
    // event that drops it and restored when the document edge lands.
    this._ctxService.on('projectionReplacing', () => {
      this._selectionBeforeProjection = this._selMgr?.selection?.kind === 'entities'
        ? this._selectionIdentity([...this._selMgr.ids], this._scene.activeId ?? null)
        : null
      // Which rows were open goes the same way (ADR-207): a parent changed in the document
      // closed every row the user had opened.
      this._openRowsBeforeProjection = useUIStore.getState().outlinerOpenRows
    })
    this._ctxService.on('contextChanged', () => {
      if (this._openRowsBeforeProjection) useUIStore.getState().actions.outlinerRestoreOpenRows(this._openRowsBeforeProjection)
      this._openRowsBeforeProjection = null
      this._restoreSelectionAfterProjection()
      this._graspCtrl?.refreshGraspTargets()
      this._reassertRelationSelection()
      this._updateNPanel()
    })
    // A newly loaded document is not the same scene: ids it reuses are not the
    // entities that were selected, so nothing is restored across it.
    this._ctxService.on('contextLoaded', () => { this._selectionBeforeProjection = null; this._openRowsBeforeProjection = null })

    // ── Declared relations on screen (ADR-168 S1b) ────────────────────────
    // Re-reads on the document edge itself; the focus follows the selection
    // through `_syncArrangementFocus` (SelectionManager step 8). App lifetime.
    const arrangement = this._arrangementCtrl = new ArrangementController({
      ctxService: this._ctxService,
      store:      useUIStore,
      createView: () => new ArrangementStatusView(this._sceneView.scene),
      scene: {
        getUnclaimedRelations: () => this._service.getUnclaimedRelations(),
        on:     (event, fn) => this._service.on(event, fn),
        nameOf: (id) => this._scene.getObject(id)?.name ?? id,
      },
      // A row names what the thing rests on (ADR-205) — on the event that
      // changed the declarations.
      onDeclarationsChanged: () => this._publishRowRelations(),
    })
    // A name in the Relations section selects that thing — through the public
    // verb (原則 #1). A ref the projection made no entity for says so (#11).
    useUIStore.getState().actions.registerCallback('onSelectRelationEntity', (ref) => {
      const id = this._ctxService.sceneIdForRef(ref)
      if (id) this._selMgr.selectOnly(id)
      else this._uiView.showToast(`"${ref}" has no object in the scene`, { type: 'warn' })
    })
    // The banner after a drop (ADR-183) — sole writer of its state. Taking an
    // offer goes through the one accept entry, on the move it was offered on.
    this._offerBanner = new OfferBannerController({
      uiView:   this._uiView,
      speakers: {
        get speaker()  { return arrangement.speaker },
        setSpeaker:    (ref) => arrangement.setSpeaker(ref),
        claimedPairs:  () => arrangement.claimedPairs(),
        choices:       () => arrangement.speakerChoices(),
        get dismissals() { return arrangement.dismissals },
      },
      onTake: (offer, moveRecord) => this._acceptSuggestion(offer, moveRecord),
    })
    // Who is speaking — the claimant a drag's offer would carry (ADR-168 S2-1).
    useUIStore.getState().actions.registerCallback('onSetRelationSpeaker', (ref) => {
      this._arrangementCtrl.setSpeaker(ref)
    })
    // Claim an unclaimed relation (ADR-168 S2-2) in the speaker's name — the
    // section offers it only while someone is speaking.
    useUIStore.getState().actions.registerCallback('onClaimUnclaimed', (key) => {
      const by = this._arrangementCtrl.speaker
      if (!by) {
        this._uiView.showToast('Choose who is speaking first — a claim is made in someone\'s name.', { type: 'warn' })
        return
      }
      this._ctxCtrl.claimUnclaimed(by, key)
    })

    // ── Production Context-first overlay (ADR-050 Phase 2) ─────────────────
    // Persistent overlay coordinator (not a setMode FSM state) consuming the
    // canonical document via ContextService. Registers its own uiStore callbacks.
    this._ctxCtrl = new ContextController(this)

    // ── Zone owners and overlaps (ADR-170 S3) ─────────────────────────────
    // Joins the live plates with the document's owners; lights the conflicted
    // plates and feeds the zone's N-panel section. Refreshed on events: the
    // document edge, scene lifecycle, and every committed operation (landing).
    this._zoneOwnershipCtrl = new ZoneOwnershipController({
      objects:    () => this._scene.objects.values(),
      ctxService: this._ctxService,
      speaker:    () => this._arrangementCtrl.speaker,
    })
    for (const ev of ['contextLoaded', 'contextChanged']) {
      this._ctxService.on(ev, () => this._zoneOwnershipCtrl.schedule())
    }
    for (const ev of ['objectAdded', 'objectRemoved', 'objectPlaceTypeChanged']) {
      this._service.on(ev, () => this._zoneOwnershipCtrl.schedule())
    }
    // The places to look at on the selected part, drawn on it (ADR-208).
    this._lookPlaceCtrl = new LookPlaceController({
      selectedId:  () => this._activeObj?.id ?? null,
      ctxService:  this._ctxService,
      worldPoseOf: id => this._service.worldPoseOf(id),
      isTrying:    () => this._ctxCtrl?.isTrying ?? false,
      createView:  () => new LookPlaceView(this._sceneView.scene),
    })

    // Where the selected tray is held (ADR-271).
    this._trayStopsCtrl = new TrayStopsController({
      selected:   () => this._activeObj,
      trayOf:     id => this._ctxCtrl?.trayRecordOf(id) ?? null,
      isTrying:   () => this._ctxCtrl?.isTrying ?? false,
      createView: () => new TrayStopsView(this._sceneView.scene),
      createLines: () => new KpiPictureView(document.body),
    })
    useUIStore.getState().actions.registerCallback('onTrayLook', (id, at) => this._trayStopsCtrl.look(id, at))

    // ── STEP import (ADR-217) ─────────────────────────────────────────────
    this._stepImportCtrl = new StepImportController({
      pickFile:      onFile => this._pickStepFile(onFile),
      read:          readStepFile,
      publish:       state => useUIStore.getState().actions.setStepImport(state),
      makeRoom:      () => this._ctxCtrl.makeRoomForBar(),
      showBar:       () => this.closeDrawers(),
      createPreview: () => new StepPreviewView(this._sceneView.scene),
      frame:         bounds => this.frameBox(bounds),
      currentView:   () => this.currentView(),
      returnToView:  view => this.flyToView(view),
      say:           words => this._uiView.showToast(words),
      placeFor:      bounds => besideWhatHidesIt(bounds, this._boxesMadeHere()),
      add:           (name, mesh, original, dx) => { this.sayWhile('Putting the shape in…', isHeavy(mesh.indices.length / 3), () => this._addImportedShape(name, mesh, original, dx)) },
    })
    useUIStore.getState().actions.registerCallback('onStepImportStart', () => this._stepImportCtrl.start())
    for (const [name, press] of Object.entries({
      onStepImportUp:     up => this._stepImportCtrl.chooseUp(up),
      onStepImportAccept: () => this._stepImportCtrl.accept(),
      onStepImportClose:  () => this._stepImportCtrl.close(),
    })) useUIStore.getState().actions.registerCallback(name, press)

    // Declare the selected zone's owner — in the speaker's name or "none" (O2).
    useUIStore.getState().actions.registerCallback('onDeclareZoneOwner', (owner) => {
      const ref = this._ctxService.refForSceneId(this._scene.activeId)
      if (!ref) {
        this._uiView.showToast('This zone is not in the document, so it has no owner to declare.', { type: 'warn' })
        return
      }
      this._ctxCtrl.declareZoneOwner(ref, owner)
    })

    // ── Grasp-search verification overlay (ADR-057) ────────────────────────
    // Dedicated coordinator (split out of ContextController) for the
    // UI→DSL→BFF→grasp-search walkthrough. The panel is the `'grasp'` tab inside
    // the negotiate overlay; the request is a query, not a doc mutation. The ghost
    // factory is injected so GraspController stays THREE-free in tests (ADR-059).
    // `robotKinematics` is injected for the same reason as the ghost factory: its
    // module reads the URDF through Vite `?raw`, which the node test lane cannot
    // execute (ADR-088's browser-only boundary). This is the seat where the arm
    // the app DRAWS becomes the arm the solver is TOLD about (ADR-127 / DEF-030).
    this._graspCtrl = new GraspController(this, useUIStore, {
      createGhostView: () => new GraspGhostView(this._sceneView.scene, document.body),
      createSampleView: () => new GraspSampleView(this._sceneView.scene),
      createDeclarationView: () => new GraspDeclarationView(this._sceneView.scene),
      // The swing each transfer of the selected robot makes (ADR-178 S3b — Tier F).
      createSwingArcView: () => new SwingArcView(this._sceneView.scene),
      // The all-phase interference analysis is offered against the real backend
      // only (ADR-157 D6) — the stub would have to fabricate it.
      stubLane: GRASP_STUB_ENABLED,
      // The same seat again (ADR-144): the FK chain of the arm on screen, so a
      // candidate `core/` left `undeclared` can still be previewed — as an
      // explicitly unverified approximation, never as a solution.
      // The same seat, for the same reason, one fact wider (ADR-141): WHICH ARM
      // each model is — kinematics, label and reach envelope, one row per model
      // (ADR-179 D4). Which row a robot reads is its base frame's declaration, so
      // the panel can no longer offer an envelope belonging to another arm.
      robotArms: ROBOT_ARMS,
    })

    // ── Sketch drawing state (Edit Mode · 2D) ──────────────────────────────
    // drawing flag removed — EO_2D_SKETCH_DRAW state in _editOpState is the authority.
    // p1/p2 are kept here (vs. inside SketchDrawState) so _enterExtrudePhase can read them.
    this._sketch = {
      p1: null,  // THREE.Vector3 ground-plane point
      p2: null,  // THREE.Vector3 ground-plane point
    }
    this._groundPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0)

    // ── Sketch-to-cuboid extrude state ─────────────────────────────────────
    this._extrudePhase = {
      dragPlane:  new THREE.Plane(),
      startPoint: new THREE.Vector3(),
      /** The height the drag started from: a drag adds to what is drawn. */
      startHeight: 0,
      height:     0,
      inputStr:   '',
      hasInput:   false,
    }

    // ── Object mode state ──────────────────────────────────────────────────
    // `_objSelected` and `_selectedIds` are GETTERS over SelectionManager's set
    // (ADR-099) — see their definitions below. They used to be two independent
    // fields, which made `_objSelected === true && _selectedIds.size === 0`
    // representable and reachable from any path that cleared one without the
    // other. Assigning to either now throws (原則 #31: the illegal state is not
    // discouraged, it is unwritable).
    this._objCtrlDrag           = false  // true during Ctrl+drag rotate within S_QUICK_DRAG
    this._objDragPlane          = new THREE.Plane()
    this._objDragStart          = new THREE.Vector3()
    this._objDragStartCorners   = []
    /** @type {Map<string, import('three').Vector3[]>} corners snapshot for each selected object at drag start */
    this._objDragAllStartCorners = new Map()
    /** @type {Map<string, import('three').Vector3>} Solid._position snapshot at mouse-drag start (ADR-040) */
    this._objDragAllStartPositions = new Map()
    /** Said by the person: a moved thing takes along what stands on it (ADR-170 S6). */
    this._takeStanding = false
    /** What will be left standing by the drag that began. */
    this._dragBehind = null
    /** The toast that offers to bring it along (`_offerTakeAlong`). @type {number|null} */
    this._takeAlongToast = null
    this._objRotateStartX           = 0
    this._objRotateCentroid         = new THREE.Vector3()
    this._objRotateStartCorners     = []
    /** ADR-040: orientation snapshot for Solid ctrl+drag rotate. @type {import('three').Quaternion|null} */
    this._objRotateStartOrientation = null
    /** ADR-040: _position snapshot for Solid ctrl+drag rotate. @type {import('three').Vector3|null} */
    this._objRotateStartPos         = null

    // ── Rectangle selection state ──────────────────────────────────────────
    this._rectSel = {
      active:    false,
      startPx:   { x: 0, y: 0 },
      currentPx: { x: 0, y: 0 },
    }
    this._rectSelEl = this._createRectSelEl()

    // ── Edit mode hover state ───────────────────────────────────────────────
    /** @type {import('../graph/Face.js').Face|null} */
    this._hoveredFace      = null

    // ── Edit mode sub-element selection state (Phase 6) ────────────────────
    /** @type {'vertex'|'edge'|'face'} */
    this._editSelectMode = 'face'
    /** @type {import('../graph/Vertex.js').Vertex|null} */
    this._hoveredVertex  = null
    /** @type {import('../graph/Edge.js').Edge|null} */
    this._hoveredEdge    = null
    /** @type {number|null} Hovered endpoint index (0 or 1) in 1D Edit Mode */
    this._hoveredEndpointIndex = null

    // ── Edit Mode operation FSM + handler (ADR-039 follow-up) ────────────
    // Mirrors _opState but scoped to Edit Mode. Currently covers 1D endpoint
    // drag; structured for future edit-mode operations (vertex grab, etc.).
    this._editOpState = new StateMachine(EO_IDLE, [
      { from: EO_IDLE,           on: 'BEGIN_1D_DRAG',    to: EO_1D_DRAG },
      { from: EO_1D_DRAG,        on: 'CONFIRM',          to: EO_IDLE },
      { from: EO_1D_DRAG,        on: 'CANCEL',           to: EO_IDLE },

      { from: EO_IDLE,           on: 'BEGIN_2D_SKETCH',  to: EO_2D_SKETCH_DRAW },
      { from: EO_2D_SKETCH_DRAW, on: 'CONFIRM',          to: EO_IDLE },
      { from: EO_2D_SKETCH_DRAW, on: 'CANCEL',           to: EO_IDLE },
    ])
    this._endpointDragHandler  = new EndpointDragState()
    this._sketchDrawHandler    = new SketchDrawState()
    this._quickDragHandler     = new QuickDragState()
    /** @type {import('../view/SpatialLinkView.js').SpatialLinkView|null} Ghost link during drag suggestion */
    this._ghostLinkView        = null
    /**
     * Single owner of transient 3D effects (ripples, landing pulses) —
     * ADR-065 Phase 1. Effects are spawned via `_motion.spawn(reduced => fx)`
     * so every transient consults the one reduced-motion boundary and shares
     * the concurrency budget (#9-symmetric eviction).
     */
    this._motion               = new MotionGovernor()
    /**
     * The boot camera fly-in (ADR-067, Tier D) while it is still animating.
     * Held so the first canvas pointerdown / wheel / context load can
     * pre-empt it via _finishBootReveal() — the user always wins.
     * @type {import('../view/BootReveal.js').BootReveal|null}
     */
    this._bootReveal           = null
    /**
     * The focus/frame fly-to-selection flight (ADR-068) while it is animating.
     * Held so the first canvas pointerdown / wheel can pre-empt it (the user
     * always wins — same contract as _bootReveal).
     * @type {import('../view/CameraFlight.js').CameraFlight|null}
     */
    this._cameraFlight         = null
    /** Entity currently under a desktop hover affordance (ADR-068). */
    this._hoveredEntity        = null
    this._rectSelHandler       = new RectSelectState()

    // ── Face extrude handler (delegated to FaceExtrudeHandler) ──────────────
    this._faceExtrudeHandler = new FaceExtrudeHandler(this)
    this._faceExtrude        = this._faceExtrudeHandler.state

    // ── Blender-style grab state ───────────────────────────────────────────
    this._grabHandler = new GrabOperationHandler(this)

    // ── Mobile axis guide (replaces TransformControls on touch devices) ──────
    /** THREE.Line for the world-axis guide shown during axis-constrained grab. @type {THREE.Line|null} */
    this._axisGuideLine = null
    /** THREE.LineLoop for the gimbal ring shown during axis-constrained rotate. @type {THREE.Line|null} */
    this._axisGuideRing = null

    // ── CoordinateFrame / Solid rotate state (R key, ADR-019 Phase B / ADR-036) ─
    this._rotateHandler = new RotationHandler(this)

    /**
     * Where what hangs on a hand was drawn this frame, by entity id. Written by `_drawCarried` alone;
     * read by what turns the view to a thing: it has to look where the thing is seen.
     * @type {Map<string, THREE.Vector3>}
     */
    this._carriedAt = new Map()

    this._ctrlHeld  = false
    /** Alt held: no face snap this frame (ADR-185 D1). */
    this._altHeld   = false

    this._raycaster = new THREE.Raycaster()
    this._mouse     = new THREE.Vector2()

    // ── Hit-testing (raycasting utilities) ───────────────────────────────────
    this._hitTest = new HitTestService(this)

    // ── Edit mode sub-element selection ──────────────────────────────────────
    this._editSelHandler = new EditModeSelectionHandler(this)

    // ── Object selection + frame-chain visibility ─────────────────────────────
    this._selMgr = new SelectionManager(this)
    this._uiStateMgr = new UIStateManager(this)
    this._contextMenuHandler = new ContextMenuHandler(this)

    // ── Pointer tracking (Pointer Events API — mouse + touch + stylus) ─────
    /** @type {number|null} pointerId of the active edit drag; null when idle */
    this._activeDragPointerId = null
    /** Where the finger came down on the face being pulled (client px), or null. */
    this._faceTapAt = null

    // ── Double-tap evidence (ADR-114 D3) ──────────────────────────────────
    // `dblclick` arrives AFTER both taps, carrying only the second one's
    // position — so whether the two taps belonged together (same spot, no orbit
    // in between) can only be answered from what was recorded at each
    // `pointerdown`. Two slots, because at dblclick time the newest slot is
    // tap 2 and the previous one is tap 1.
    /** @type {{x:number, y:number, camera:string}|null} */
    this._lastTap = null
    /** @type {{x:number, y:number, camera:string}|null} */
    this._prevTap = null

    // ── Long-press detection for touch Grab (object mode) ─────────────────
    // On touch, single-finger drag orbits the camera. A long press (≥ 400 ms
    // without significant movement) on a selected object triggers Grab mode.
    this._longPress = {
      /** @type {ReturnType<typeof setTimeout>|null} */
      timer:     null,
      pointerId: null,
      startX:    0,
      startY:    0,
    }

    // ── CoordinateFrame placement handler (delegated to FramePlacementHandler) ─
    this._framePlacementHandler = new FramePlacementHandler(this)
    this._framePlacementState   = this._framePlacementHandler.state
    this._lookAreaDrawHandler   = new LookAreaDrawHandler(this)

    // ── UI wiring ──────────────────────────────────────────────────────────
    uiView.setCanvas(sceneView.renderer.domElement)
    uiView.onModeChange(mode => this.setMode(mode))

    if (outlinerView) {
      outlinerView.onSelect(  id       => this._onOutlinerSelect(id))
      // The name of what a thing stands on, pressed: selected, and out from under the panel.
      outlinerView.onShowPartner(id    => { this._onOutlinerSelect(id); this.bringIntoView(id) })
      outlinerView.onDelete(  id       => this._deleteObject(id))
      outlinerView.onAdd(  ()          => this._addObject())
      outlinerView.onAddMenu((at)      => {
        if (this._scene.selectionMode === 'edit') this.setMode('object')   // the menu's items are Object Mode's
        this._openAddMenu(at?.x ?? innerWidth / 2, at?.y ?? innerHeight / 2)
      })
      outlinerView.onVisible( (id, v)  => this._setObjectVisible(id, v))
      outlinerView.onRename(  (id, nm) => this._renameObject(id, nm))
      // Drag-and-drop re-parent (ADR-028)
      outlinerView.onReparent((frameId, targetId) => this._reparentFrame(frameId, targetId))
      outlinerView.onMenu(     req        => this._contextMenuHandler.showRowMenu(req))
      outlinerView.onConnect(  req        => this._linkHandler.pickFromGraph(req))
      outlinerView.onStartLink(id         => { if (this._canStartFromPanel()) { this._selMgr.selectOnly(id); this._linkHandler.start(id) } })
      outlinerView.onStopLink( ()         => { if (this._opState.is(S_LINK_MODE)) this._linkHandler.cancel() })
      outlinerView.onDisconnect(linkId    => { if (this._canStartFromPanel()) this._linkHandler.disconnect(linkId) })
      outlinerView.onChangeParent((id, x, y) => { if (this._canStartFromPanel()) this._contextMenuHandler.showParentMenu(id, x, y) })
      outlinerView.onRefused(  id         => this._contextMenuHandler.refuse(id))
    }

    // N panel parent dropdown (ADR-028)
    uiView.onFrameParentChange((newParentId) => {
      if (this._activeObj instanceof CoordinateFrame) this._reparentFrame(this._activeObj.id, newParentId)
    })

    // The frame a body is placed from (ADR-231)
    uiView.onPlacedOnChange(frameId => this._ctxCtrl?.placeOnFrame(this._scene.activeId, frameId || null))

    uiView.onNameChange(name => {
      if (this._scene.activeId) this._renameObject(this._scene.activeId, name)
    })
    uiView.onDescriptionChange(desc => {
      const obj = this._activeObj
      if (!obj) return
      obj.description = desc
      this._commandStack.noteUnrecordedWork()   // no step holds it, and it is lost all the same (Issue 610)
    })
    uiView.onIfcClassChange(ifcClass => {
      const obj = this._activeObj
      if (!obj) return
      const oldClass = obj.ifcClass ?? null
      this._service.setIfcClass(obj.id, ifcClass)          // apply first (post-hoc push pattern)
      const cmd = createSetIfcClassCommand(obj.id, oldClass, ifcClass ?? null, this._service)
      this._commandStack.push(cmd)
      this._updateNPanel()
    })
    uiView.onPlaceTypeChange(placeType => {
      const obj = this._activeObj
      if (!obj) return
      const oldType = obj.placeType ?? null
      // Becoming a zone makes what the region contains belong to it (ADR-170 D5).
      const refused = this._service.placeTypeRefusal(obj.id, placeType)
      if (refused) { this._uiView.showToast(refused, { type: 'warn' }); this._updateNPanel(); return }
      if (this._ctxCtrl?.declareLinePlaceType(obj.id, placeType)) return
      this._service.setPlaceType(obj.id, placeType)        // apply first (post-hoc push pattern)
      const cmd = createSetPlaceTypeCommand(obj.id, oldType, placeType ?? null, this._service)
      this._commandStack.push(cmd)
      this._updateNPanel()
    })
    uiView.onFramePositionChange((axis, val) => {
      const frame = this._activeObj
      if (!(frame instanceof CoordinateFrame) || isOriginFrame(frame)) return
      const mountBlocked = toolMountEditBlockedReason(frame)
      if (mountBlocked) { this._uiView.showToast(mountBlocked, { type: 'warn' }); this._updateNPanel(); return }
      const start = frame.translation.clone()
      // translation is already in parent-local space (ROS TF) — set directly
      frame.translation[axis] = val
      this._service.invalidateWorldPose(frame.id)
      const newWorldPos = this._service.worldPoseOf(frame.id)?.position
      if (newWorldPos) frame.meshView.updatePosition(newWorldPos)
      if (frame.translation.equals(start)) return   // blur without an edit — nothing to record
      this._recordTypedEdit(frame, 'Move', () => createMoveCommand('Move',
        new Map([[frame.id, [start]]]),
        new Map([[frame.id, [frame.translation.clone()]]]),
        this._scene, this._service))
    })
    uiView.onFrameRotationChange((axis, val) => {
      const frame = this._activeObj
      if (!(frame instanceof CoordinateFrame) || isOriginFrame(frame)) return
      const mountBlocked = toolMountEditBlockedReason(frame)
      if (mountBlocked) { this._uiView.showToast(mountBlocked, { type: 'warn' }); this._updateNPanel(); return }
      if (this._rotateHandler.isFastenedRotationBlocked(frame)) return
      const startQuat = frame.rotation.clone()
      // rotation is already in parent-local space (ROS TF) — edit directly
      const localEuler = new THREE.Euler().setFromQuaternion(frame.rotation, 'ZYX')
      localEuler[axis] = THREE.MathUtils.degToRad(val)
      frame.rotation.setFromEuler(localEuler)
      const parentWorldQuat = this._service._getParentWorldQuat(frame)
      frame.meshView.updateRotation(parentWorldQuat.clone().multiply(frame.rotation))
      this._service.invalidateWorldPose(frame.id)
      if (frame.rotation.equals(startQuat)) return
      this._recordTypedEdit(frame, 'Rotate Frame', () => createFrameRotateCommand(
        frame, startQuat, frame.rotation.clone(), this._service, () => this._updateNPanel()))
    })
    uiView.onBodyRotationChange((axis, val) => {
      const obj = this._activeObj
      if (!obj || !isTurnable(obj)) return
      if (this._service.hasFastenedChild(obj.id)) {
        this._uiView.showToast('This object is held by a fastened constraint. Unfasten it first to turn it.', { type: 'warn' })
        this._updateNPanel()
        return
      }
      const from = obj.orientation.clone(), at = obj._position.clone()
      const angles = new THREE.Euler().setFromQuaternion(from, 'ZYX')
      angles[axis] = THREE.MathUtils.degToRad(val)
      const turn = new THREE.Quaternion().setFromEuler(angles).multiply(from.clone().invert())
      this._service.applyPreviewRotation(obj, { segStartOrientation: from, segStartPos: at, pivot: at.clone() }, turn)
      if (this._objSelected) this._selMgr.reassertHighlight()
      this._recordTypedEdit(obj, 'Rotate', () => createSolidRotateCommand(
        obj, from, obj.orientation.clone(), at, obj._position.clone(), this._service, () => this._updateNPanel()))
    })
    uiView.onSizeChange((axis, val, which) => {
      if (val > 0 && val <= FARTHEST_PLACE) {
        if (this._activeObj instanceof Profile) this._typeSketchSize(axis, val)
        else this._faceExtrudeHandler.typeSize(axis, val, which)
        return
      }
      this._uiView.showToast(`A size is more than 0 and at most ${FARTHEST_PLACE.toLocaleString('en-US')} mm.`, { type: 'warn' })
      this._updateNPanel()
    })
    uiView.onLocationChange((axis, val) => {
      const obj = this._activeObj
      if (!obj || typeof obj.move !== 'function') return
      const corners = this._corners
      if (!corners.length) return
      if (Math.abs(val) > FARTHEST_PLACE) {
        this._uiView.showToast(`${val} mm is too far to be seen here. Type a place within ${FARTHEST_PLACE.toLocaleString('en-US')} mm of the origin.`, { type: 'warn' })
        this._updateNPanel()
        return
      }
      const delta = new THREE.Vector3()
      if (obj instanceof Solid) {
        // The field shows the middle, which `_position` is not once a face was pulled.
        // `middleOfBody` gives exactly `_position` when none was, so nothing is averaged
        // back into the pose (PHILOSOPHY #24 manifestation c).
        delta[axis] = val - middleOfBody(obj._position, obj)[axis]
      } else {
        delta[axis] = val - getCentroid(corners)[axis]
      }
      // The numeric-entry path (ADR-097 §Context "数値入力"): it wrote pose
      // directly and was subject to neither the placement policy nor the stack
      // assist — the eighth site the ADR predicted, already present. It now goes
      // through the same entry as every gesture, so typing Z = -5 into an
      // entity that has a floor clamps exactly like dragging it down does.
      const behind = this._standingBehind([obj.id])
      const went = this._moveTogether([...this._movedWith([obj.id])], obj, delta, 'Move')
      if (went) this._offerTakeAlong(behind, went)
    })
    useUIStore.getState().actions.registerCallback('onTakeStandingChange', (on) => { this._takeStanding = on; this._updateNPanel() })

    // ── Mobile drawer coordination ─────────────────────────────────────────
    // Each handler moves DRAWERS ONLY and then re-derives the backdrop
    // (ADR-114 D4). Writing `showBackdrop` / `hideBackdrop` beside a toggle is
    // what made the backdrop a second source: `_toggleNPanel()` (the `N` key,
    // and the outliner's own "close the other drawer" line) moved the drawer
    // without it, so a drawer opened that way had no way out except the header
    // button — which was itself off-screen (D1). Two fields that must move
    // together get one writer (§1.1 / 原則 #4).
    uiView.onOutlinerToggle(() => {
      if (!outlinerView) return
      if (outlinerView.isDrawerOpen) {
        outlinerView.closeDrawer()
      } else {
        if (uiView.nPanelVisible) uiView.toggleNPanel()
        outlinerView.openDrawer()
      }
      this._syncDrawerBackdrop()
    })

    uiView.onNPanelToggle(() => {
      if (outlinerView?.isDrawerOpen) outlinerView.closeDrawer()
      this._toggleNPanel()
    })

    uiView.onUndoClick(() => this._stepHistory('undo'))
    uiView.onRedoClick(() => this._stepHistory('redo'))

    // ── Projection axis (ADR-103) ─────────────────────────────────────────
    // A view setting, not a mode: it never touches `setMode()` and never moves
    // the camera. Orientation stays with the gizmo, which has offered a
    // top-down snap since it was written.
    uiView.onProjectionChange(kind => {
      this._sceneView.setProjection(kind)
      this._uiView.setProjection(kind)
    })

    // ── Robot look landing (ADR-150 D3) ─────────────────────────────────────
    // A newly spawned arm stays hidden until the scene's declared style has
    // landed (no skeleton flash). The set announces the wait and any failure;
    // this only relays them to the chrome (原則 #5 — subscribe, don't poll).
    // A failed adoption leaves that arm drawn as the skeleton, and says so.
    this._sceneView.robotStages.subscribe(event => {
      if (event.type === 'loading') {
        this._uiView.setRobotAppearanceLoading(event.loading)
      } else if (event.type === 'adoptFailed') {
        this._uiView.showToast(
          `Could not draw the ${event.style} robot — showing the lightweight skeleton instead.`,
          { type: 'error' })
        // ADR-164 D5: the automatic fallback is the only way to the skeleton now
        // (the toggle is gone), so the robot's panel keeps saying it happened —
        // the toast above is gone in seconds.
        const fallbacks = useUIStore.getState().robotMeshFallbacks
        if (!fallbacks.includes(event.id)) this._uiView.setRobotMeshFallbacks([...fallbacks, event.id])
      }
    })
    this._uiView.setRobotAppearanceLoading(this._sceneView.robotStages.loading)

    // Robot skeleton visibility (ADR-087): the former header toggle is gone —
    // the skeleton is the geometry of the `robot_base` entity, so its
    // show/hide is owned by that entity's Outliner eye, routed through
    // _setObjectVisible() (原則 #4 — one owner).

    // Robot placement (ADR-084 §2): the skeleton follows the `robot_base`
    // CoordinateFrame entity's world pose (resolved by SceneService), not a
    // uiStore value — the CF is the single geometry source (§1.1). The follow
    // runs in the animation loop via _syncRobotStage().

    // The gizmo offset is owned by _updateGizmoOffset() alone (PHILOSOPHY #4).
    useUIStore.subscribe((s, prev) => {
      if (s.nPanelVisible !== prev.nPanelVisible) this._updateGizmoOffset()
      // An answer comes after the edit that asked for it, and the pose is shown by no edit at all.
      if (s.tour?.status === 'active' && (s.context.checks !== prev.context.checks || s.context.armCheck !== prev.context.armCheck)) this._updateTour()
    })

    this._bindEvents()
    this._initMobileAxisGuide()

    // Create the initial object, then tidy it into a deliberate starter (ADR-089
    // follow-up): the default cube was a 2 m box centred on the origin, so half
    // of it sank below the ground plane and it read as oversized. Rest a modest
    // 1 m cube on the ground (base at z=0) instead.
    this._seedStarterScene()
    // NO robot is seeded here (ADR-132 D5). This line used to ask the scene
    // service to seed the boot scene's one robot, and that robot was created
    // HIDDEN because "a lone arm standing 2.8 m off with nothing around it reads
    // as clutter" (ADR-096 §Decision 3). Both halves of that were true and
    // together they were the defect: the scene held cardinality **1** and
    // presented cardinality **0**, so the arm was discoverable only by a user who
    // already knew to look for a closed eye in the Outliner. ADR-090 made zero
    // robots a first-class state everywhere else; boot is now consistent with it.
    // The user adds one through Shift+A ▸ Robot, and THAT one is visible because
    // they asked for it (原則 #11). Grasp search no longer needs a pre-existing
    // robot to have something to say: it reports the empty roster as its reason.
    this.setMode('object')
    // The initial solid creation must not be undoable — the user has done nothing yet.
    this._commandStack.clear()
    // Re-sync the undo/redo UI state: setMode() above ran while the boot
    // solid's commands were still on the stack, so the store was left saying
    // "undo available" (stale until the next command; the mobile header undo
    // rendered enabled at boot — same contract as _onContextLoaded).
    this._refreshUndoRedoState()

    // ── Core-modeling landing effects (ADR-065 Phase 2) ───────────────────
    // The single fact source is the CommandStack landing: post-hoc push means
    // the operation is a COMMITTED fact (optimistic previews never land here).
    // Attached AFTER the initial clear() so the boot-created solid fires no
    // effect — initial load is not a transition. Deferred one microtask so the
    // anchor reads the POST-operation selection (e.g. _addObject pushes, then
    // switches active to the new solid synchronously).
    // Previous stack depth behind the milestone celebration (ADR-065 Phase 4).
    // Controller-local presentation history (never a uiStore/wire field —
    // ADR-062 §2); seeded AFTER clear(), so the boot solid is not a milestone.
    this._lastCommandDepth = this._commandStack.depth
    // The last committed landing is also an onboarding-tour fact (ADR-065
    // Phase 6): quest predicates read {label, phase} of the latest committed
    // operation. Controller-local snapshot, consumed by _tourFacts().
    this._tourLastLanding = null
    this._commandStack.setLandingListener(landing =>
      queueMicrotask(() => {
        // Undo / redo changes what the banner was offered on: close it, and let
        // a pair that undo parted be offered again (ADR-183 D5). A push is the
        // move the banner was opened for — it stays.
        if (landing.phase !== 'push') {
          this._offerBanner?.close()
          this._releaseDismissals()
        }
        // Not every push refreshes the history's screen state by itself.
        this._refreshUndoRedoState()
        // Whatever was made, undone or redone, the panel says what holds now (Issue 609).
        this._updateNPanel()
        this._spawnLandingFx(landing)
        this._updateTour(landing)
        // … and what stands on what (ADR-225).
        this._publishRowRelations()
        // A committed drag / undo may have moved a zone (ADR-170 S3).
        this._zoneOwnershipCtrl?.schedule()
        // … or an imported shape, which no document edit reports (ADR-197 D9).
        this._ctxCtrl?.noteSceneBodiesChanged()
        // …or a transfer's end or the robot base: re-read the throughput
        // estimates on the landing, not per drag frame (ADR-178 S3a — Q2).
        this._graspCtrl?.refreshRobots()
      }))

    // Expose console API for role-based provenance (ADR-034 §8.3)
    // + Context DSL demo entry (ADR-047)
    window.__easyExtrude = {
      setRole:     (role) => RoleService.setRole(role),
      getRole:     ()     => RoleService.getRole(),
      demoContext: ()     => this._demoCtrl.enter(),
      /** What Edit Mode marks as pickable on the active body (#498), or null for a body with no such marks. */
      pickMarks: () => this._meshView?.pickMarks?.() ?? null,
      /** How many parts of a tray are drawn beside the document's own (ADR-229): each answer's go with it. */
      traySceneParts: () => this._sceneView.scene.children.filter(o => o.name === 'cycle-part').length,
      // Swaps every robot's drawn geometry between the UR-like look
      // ('realistic', default — ADR-149, ADR-261) and the cylinders the checks
      // judge ('skeleton'). Debugging/e2e only: ADR-164 D5 removed the
      // persistent UI toggle.
      // Rejects (rather than resolving either way) when the look could not
      // be built, so the caller can tell a switch from a kept-old-style.
      setRobotAppearance: (style) => this._sceneView.robotStages.setRenderStyle(style).then(result => {
        // A switch that landed is a declaration, not a fallback: the robot
        // panel stops calling these arms "fell back" (ADR-164 D5).
        this._uiView.setRobotAppearance(this._sceneView.robotStages.renderStyle)
        this._uiView.setRobotMeshFallbacks([])
        return result
      }),
      /**
       * Read-only APPEARANCE snapshot (ADR-148) — what the scene DECLARES it
       * draws, and what each arm is actually heading for.
       *
       * Two lanes, not one, because the defect this closes was the two
       * disagreeing: a robot added after a style switch booted into the
       * bundled skeleton, so `declared: 'realistic'` sat next to an arm
       * drawing the skeleton and no field anywhere printed either number.
       * The unit lanes cannot see this at all — `RobotStage` needs a DOM to
       * parse its URDF — so this accessor is the only surface on which the
       * claim is executable (the same reason `armPreview` / `worldSpan` exist).
       */
      robotAppearance: () => ({
        declared: this._sceneView.robotStages?.renderStyle ?? null,
        drawn:    this._sceneView.robotStages?.renderStyles?.() ?? {},
        // ADR-150: what is actually on screen per arm (`null` = hidden while
        // its first look loads) and whether a load is in flight. `drawn` is
        // the style each arm is HEADING FOR, so it was 'realistic' during the
        // very frames the skeleton flashed — this lane is the one that sees it.
        shown:    this._sceneView.robotStages?.shownStyles?.() ?? {},
        loading:  this._sceneView.robotStages?.loading ?? false,
        // ADR-166 M4d3b: where an arm is coming — the waiting light per arm
        // (true while its first look is pending and until the light has gone
        // out) and whether the arm lays its ground shadow.
        beacons:  this._sceneView.robotStages?.beacons?.() ?? {},
        shadows:  this._sceneView.robotStages?.shadows?.() ?? {},
      }),
      // Read-only camera snapshot (position / orbit target / up). Console debug
      // aid and the E2E regression guard for the Map Mode camera-reset contract
      // (ADR-072: exit must return the perspective camera to its pre-map pose,
      // so the reachable orbit range is unchanged — controllers are outside
      // checkJs, so the smoke E2E is the only liveness net).
      // Read-only world → viewport-pixel projection (CSS px, page origin) for
      // the screencast recorder's `{ world: [x,y,z] }` target (ADR-160): a
      // scenario that names a world point keeps working when the boot camera
      // changes, where a canvas fraction would silently land elsewhere.
      /** Shadow-map redraws so far (ADR-166 M6 — e2e: a still scene must not grow it). */
      shadowRedraws: () => this._sceneView.shadowRedraws,
      /** Frames drawn so far (ADR-166 M7 — e2e: a still cell draws a few per second, not 60). */
      framesDrawn: () => this._sceneView.framesDrawn,
      worldToScreen: (x, y, z) => {
        const v = new THREE.Vector3(x, y, z).project(this._sceneView.camera)
        const r = this._sceneView.renderer.domElement.getBoundingClientRect()
        return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (-v.y + 1) / 2 * r.height, depth: v.z }
      },
      cameraState: () => {
        const c = this._sceneView.camera, t = this._sceneView.controls.target
        return {
          position: { x: c.position.x, y: c.position.y, z: c.position.z },
          target:   { x: t.x, y: t.y, z: t.z },
          up:       { x: c.up.x, y: c.up.y, z: c.up.z },
        }
      },
      // Read-only projection / place-tool snapshot (ADR-103) — console debug
      // aid and the E2E liveness guard for the axis being ORTHOGONAL: mode and
      // tool are reported next to the projection precisely because the defect
      // this ADR closes was the three of them being one variable. The
      // controller/view layers are outside checkJs.
      viewState: () => ({
        projection: this._sceneView.projection,
        mode:       this._scene.selectionMode,
        placeTool:  this._placeToolCtrl.state.tool,
        // Visible world height at the orbit target — the same derivation the
        // ortho frustum uses, so a "did the zoom actually change" assertion
        // reads one number in BOTH projections.
        worldHeight: (() => {
          const c = this._sceneView.camera, t = this._sceneView.controls.target
          return frustumForDistance(Math.max(c.position.distanceTo(t), 1e-3), c.fov)
        })(),
      }),
      /**
       * Read-only WORLD-SCALE snapshot (ADR-137) — the browser-side guard for
       * ADR-136's claim that one world-unit means one millimetre for EVERY
       * entity, not only the ones that cross the grasp wire.
       *
       * Reports counts, not just values, because the defect it exists to catch
       * has no value to read: an entity that is in the scene but outside the
       * camera frustum renders nothing and leaves no field behind (原則 #31 —
       * "0 個" does not look like a state). So the population is ENUMERATED by
       * kind (solids, robot skeletons) and each kind is counted against the
       * live frustum, rather than reading whatever happens to be on screen.
       *
       * `minSolidZ` is here for the same reason: "the starter cube rests ON the
       * ground" is a claim about a number nobody prints.
       */
      /**
       * Read-only ARM PREVIEW snapshot (ADR-144): what each skeleton is posed
       * into right now, and whether it is being drawn as the client's unverified
       * approximation rather than a solver's solution.
       *
       * Exists because the Goal of ADR-144 — "on GitHub Pages the arm moves, and
       * it never pretends to be a solved answer" — is a claim about pixels in a
       * browser with no `core/` behind it. No unit lane can execute it: the
       * whole point is the stub's `undeclared`, the URDF and THREE meeting in
       * one place. `authority` is reported as a flag ON THE STAGE, read back
       * after the write, so the check cannot pass on intent alone.
       */
      armPreview: () => this._sceneView.robotStages?.previewStates?.() ?? {},
      worldScale: () => {
        const cam = this._sceneView.camera
        cam.updateMatrixWorld()
        const frustum = new THREE.Frustum().setFromProjectionMatrix(
          new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse))

        const solids = [...this._scene.objects.values()].filter(o => o instanceof Solid)
        let minSolidZ = null
        let solidsOutsideView = 0
        for (const o of solids) {
          const box = new THREE.Box3()
          for (const c of o.corners ?? []) box.expandByPoint(c)
          if (box.isEmpty()) continue
          minSolidZ = minSolidZ === null ? box.min.z : Math.min(minSolidZ, box.min.z)
          if (!frustum.intersectsBox(box)) solidsOutsideView += 1
        }

        const spans = this._sceneView.robotStages?.worldSpans?.() ?? {}
        const skeletons = Object.values(spans)
        return {
          solids: solids.length,
          solidsOutsideView,
          minSolidZ,
          skeletons: skeletons.length,
          // Tallest dimension of each live skeleton, in world units. A UR5e is
          // ~0.9m of reach, so mm-consistent means hundreds, not fractions.
          skeletonHeights: skeletons.map(v => (v ? v.z : null)),
          camera: { near: cam.near, far: cam.far, distToTarget: cam.position.distanceTo(this._sceneView.controls.target) },
        }
      },
      // Read-only touch-gesture snapshot (ADR-114 D2) — the E2E guard that the
      // camera's degrees of freedom are all REACHABLE by touch. A unit test can
      // only ask the declaration table; this reports what OrbitControls actually
      // ended up holding, which is where `pan` went missing for the whole life
      // of the app (a DOF with no gesture has no line to read).
      touchGestures: () => {
        const t = this._sceneView.controls.touches
        const name = v => Object.keys(THREE.TOUCH).find(k => THREE.TOUCH[k] === v) ?? String(v)
        return {
          one: name(t.ONE),
          two: name(t.TWO),
          assignment: { ...TOUCH_DOF_ASSIGNMENT },
        }
      },
      // Read-only robot roster snapshot (ADR-090) — console debug aid and the
      // E2E guard for roster ⇄ skeleton reconciliation: which robots exist and
      // whether each one's arm is drawn. With N robots the per-robot keying is
      // the whole point (one eye must move ONE arm), and a stage created after
      // its eye was already closed must adopt that state; neither is visible to
      // aria-label assertions, and the controller/view layers are outside checkJs.
      /**
       * Read-only TCP snapshot (ADR-151) — the e2e surface for "the TCP has one
       * source and every depiction points at it". Per robot: the stored mount,
       * the scene's composed tcp (base ∘ flange-at-rest ∘ mount), and where the
       * ARM actually drew its marker (read off THREE's matrices, so intent alone
       * cannot pass). Plus the census the unit lane cannot run (SceneService does
       * not construct under node): every tcp-role frame, and how many are still
       * in the pre-ADR-151 base-relative shape — counted over the enumerated
       * role, not over what happens to resolve into a robot (原則 #31).
       */
      tcpState: () => {
        const mm = (v) => (v ? { x: v.x, y: v.y, z: v.z } : null)
        const frames = [...this._scene.objects.values()]
          .filter(o => o instanceof CoordinateFrame && isRobotTcpFrame(o))
        const cur = useUIStore.getState().context.grasp
        const rank = cur?.status === 'results' ? cur.selectedRank : null
        const cand = rank == null ? null : (cur.candidates ?? []).find(c => c.rank === rank)
        const wire = cand ? renderableEndEffectorFrame(cand.pose) : null
        return {
          robots: this._robots().map(r => ({
            id:        r.id,
            tcpId:     r.tcpFrame?.id ?? null,
            // WHICH ARM the robot declares (ADR-179 D1) — null = undeclared.
            model:     r.baseFrame.robotModel ?? null,
            flangeId:  r.flangeFrame?.id ?? null,
            tcpOn:     r.tcpFrame?.parentId ?? null,
            sceneFlange: r.flangeFrame ? mm(this._service.worldPoseOf(r.flangeFrame.id)?.position) : null,
            mount:     toolMountOf(r),
            sceneTcp:  r.tcpFrame ? mm(this._service.worldPoseOf(r.tcpFrame.id)?.position) : null,
            marker:    this._sceneView?.robotStages?.tcpMarkerWorldPosition(r.id) ?? null,
            flange:    this._sceneView?.robotStages?.flangeWorldPosition(r.id) ?? null,
            // The drawn joint origins (ADR-179 S3) — link lengths are measured off these.
            joints:    this._sceneView?.robotStages?.jointWorldPositions(r.id) ?? null,
          })),
          tcpFrames:  frames.length,
          legacyTcpFrames: frames.filter(f => isLegacyBaseRelativeTcp(f, this._scene.getObject(f.parentId))).length,
          selectedCandidateTcp: wire
            ? (([x, y, z]) => ({ x, y, z }))(mPointToMM(wire.position))
            : null,
        }
      },
      // The swing arcs on screen (ADR-178 S3b) — read-only, for the e2e:
      // which transfers have an arc, its caption, and the cue level.
      swingArcState: () => this._graspCtrl?.swingArcState() ?? null,
      robotState: () => this._robots().map(r => ({
        id: r.id,
        label: r.label,
        hasTcp: r.hasTcp,
        skeletonVisible: this._sceneView?.robotStages?.isVisible(r.id) ?? null,
      })),
      // Read-only grasp-source snapshot (ADR-132) — the E2E guard for "a search
      // is about what is on the screen". It reports the ENTITY SET beside the
      // resolved sources because the two halves of this ADR are only checkable
      // together: whether opening the entrance destroyed anything (the set), and
      // whether the search can see a scene no document produced (the sources).
      // Counting rows would not do — the defect replaced the scene wholesale, and
      // a same-sized replacement reads as "nothing lost" (ADR-131: 消滅には状態が
      // 無い, so compare the SET, not its size). `openGrasp` itself is exposed so
      // the regression can press the button without depending on which panel the
      // entrance currently lives in.
      graspSource: () => {
        const resolved = this._graspCtrl?._searchLayout?.() ?? null
        return {
          entities: [...this._scene.objects.values()].map(o => `${o.id}:${o.name}`).sort(),
          robots:   this._robots().length,
          geometrySource:    resolved?.geometrySource ?? null,
          declarationSource: resolved?.declarationSource ?? null,
          unconvertible:     resolved?.warnings?.length ?? null,
        }
      },
      openGrasp: () => this._graspCtrl?.openGrasp(),
      // Read-only: the grasp declaration picture on screen (ADR-152 D2/D6) — face
      // labels with their world words, whether a face is painted, which of the
      // focused spec's pictures are drawn. The e2e guard for "+x — where is that?".
      graspDeclaration: () => this._graspCtrl?.declarationSnapshot() ?? null,
      // ADR-168 S1b — the Relations section's model and the drawn picture.
      arrangements: () => this._arrangementCtrl?.snapshot() ?? null,
      // ADR-170 S3 — which plates are lit as an owner conflict, read from the
      // views themselves (the 3D fact), by name.
      zoneConflicts: () => [...this._scene.objects.values()]
        .filter(o => o.meshView?.ownerConflict === true).map(o => o.name).sort(),
      // Which arm is the caller's to say (ADR-179 D7 / S3 Q2): no model-less add.
      addRobot:  (modelId) => this._addRobot(modelId),
      addCamera: () => this._addCamera(),
      // Load a Layout DSL through the same path a Home template takes — so an
      // e2e can hand the app a file written BEFORE a format change (ADR-151's
      // base-relative tcp) and watch the scene-entry upgrade meet it.
      loadLayout: (dsl) => this._loadLayoutTemplateDsl(dsl),
      // Read-only (ADR-181 S1): each Solid's node declaration as the scene holds it,
      // and the live scene as a Layout DSL — the e2e saves with the second and
      // reopens it through `loadLayout`, so "survives saving" is asked of the
      // real formats, not of the panel's own state.
      flowNodes: () => [...this._scene.objects.values()]
        .filter(o => o instanceof Solid)
        .map(o => ({ name: o.name, flowNode: o.flowNode ? { ...o.flowNode } : null })),
      layoutSnapshot: () => this._service.decompileToLayoutDsl().dsl,
      // Read-only visibility snapshot (ADR-096) — the E2E guard for the claim
      // this ADR rests on: what the row says and what is DRAWN never disagree.
      // Both axes plus the pixel are reported per entity, because the defect was
      // precisely that these three could differ while every one of them looked
      // locally correct. A count over `explicit` is the "0 is a state" check the
      // unit lane cannot run (SceneService needs vite-only imports, so it does
      // not construct under `node --test`).
      visibilityState: () => [...this._scene.objects.values()].map(o => ({
        id:         o.id,
        name:       o.name,
        isFrame:    o instanceof CoordinateFrame,
        explicit:   this._service.isExplicitVisible(o.id),
        contextual: this._service.contextualVisibilityOf(o.id),
        // A flange-mounted tcp's pixels are its arm's marker (ADR-151), not its
        // own frame view — report THOSE, or the probe would call an honest row a liar.
        drawn:      isFlangeMountedTcp(o)
          ? (this._sceneView?.robotStages?.isVisible(this._robotBaseIdOf(o)) === true &&
             this._sceneView.robotStages.tcpMarkerWorldPosition(this._robotBaseIdOf(o)) !== null)
          : (o.meshView?.group?.visible ?? o.meshView?.cuboid?.visible ?? null),
      })),
      // Read-only selection snapshot (ADR-099) — the E2E guard for the round
      // trip. It reports the CARDINALITY next to the set, because the defect
      // this ADR closes lived in the gap between them: `_objSelected` was an
      // independent boolean and could say "something is selected" while the set
      // was empty (原則 #31 — 0 and N are states that do not look like states).
      // Both are derived from one representation now, so a disagreement here is
      // not merely unlikely, it is unwritable — which is exactly what makes the
      // assertion cheap to keep.
      // ADR-107 added `kind` and `variables`: the element KIND is now part of
      // the selection's state, and a snapshot that only reported entity names
      // could not tell "a variable is selected" from "nothing is selected" —
      // the same shape of blindness the count/flag pair had (原則 #31).
      // `contextualDimmed` reports the claim a variable selection makes, so the
      // regression can ask that selecting a number does NOT make the entities it
      // constrains vanish (D5) rather than merely that it did not crash.
      // The jaws drawn for a size being decided (ADR-195 D2) — a WebGL picture a
      // test cannot read off the canvas, so its one owner reports what it drew.
      openingPreviewState: () => {
        const v = this._ctxCtrl?._openingPreview
        return v ? { questionRef: v.questionRef, opening: v.opening, inScene: !!this._sceneView.scene.getObjectByName('opening-preview') } : null
      },
      selectionState: () => ({
        kind:        this._selMgr.selection.kind,
        count:       this._selMgr.count,
        objSelected: this._objSelected,
        activeId:    this._scene.activeId,
        activeName:  this._activeObj?.name ?? null,
        names:       [...this._selectedIds].map(id => this._scene.getObject(id)?.name ?? id),
        variables:   [...this._selMgr.variableRefs],
        contextualDimmed: [...this._scene.objects.values()]
          .filter(o => this._service.contextualVisibilityOf(o.id) === CONTEXTUAL.DIMMED)
          .map(o => o.name),
      }),
      // Read-only placement snapshot (ADR-097) — the E2E guard for the invariant
      // that used to live only in prose ("never floating"). `support` is DERIVED
      // on every read, so a `supported` entity answering null is the illegal
      // state itself, not a stale mirror of it. SceneService needs vite-only
      // imports and does not construct under `node --test`, so this snapshot is
      // where the scene-level invariant is actually asked (same reason as
      // visibilityState — ADR-096).
      // `footprint` (ADR-098) is the entity's probed footprint centroid — the
      // origin point for a frame, the bottom-face centroid for a geometry
      // entity, null for a kind that declares no footprint. It reports the
      // DECLARED probe rather than a second idea of "where this thing is", and
      // it lets a regression aim a gesture at another entity without going
      // through screen coordinates: the numeric grab (`G` → axis → distance)
      // takes a world delta, so a test can compute the exact distance between
      // two entities and type it. The camera-dependent form of the same test
      // would only prove that some sweep happened to land.
      placementState: () => [...this._scene.objects.values()].map(o => {
        const samples = this._service._footprintSamplesOf(o)
        return {
          id:               o.id,
          name:             o.name,
          placement:        this._service.placementOf(o),
          belowGradeIntent: this._service.belowGradeIntentOf(o.id),
          // ADR-170 S2: the floor comes from the zones it belongs to (null = none).
          floorZ:           this._service.floorZOf(o.id),
          support:          this._service.supportOf(o.id),
          bottomZ:          this._service._bottomZOf(o),
          lit:              ((o.meshView?.cuboidMat ?? o.meshView?.cuboid?.material)?.emissive?.r ?? 0) > 0,   // the light of a selected or hovered body
          look:             o.meshView?.drawnLook ?? null,   // what is drawn over its box (ADR-264)
          footprint:        samples.length === 0 ? null : {
            x: samples.reduce((a, s) => a + s.x, 0) / samples.length,
            y: samples.reduce((a, s) => a + s.y, 0) / samples.length,
          },
        }
      }),
    }
  }

  // ─── Domain state shorthand ───────────────────────────────────────────────

  /** Shorthand to access SceneModel through the ApplicationService. */
  get _scene() { return this._service.scene }

  /**
   * Every robot's skeleton follows ITS base frame's world pose (ADR-084 §2, N
   * robots per ADR-090) — the frames are the single geometry source (§1.1),
   * replacing the removed uiStore.robotBase → RobotStage.setPosition wiring. Runs
   * each frame after _updateWorldPoses().
   *
   * The roster is cached (`_robotRoster`) and re-resolved only when entity
   * lifecycle invalidates it (`_invalidateRobotRoster` on add / remove / rename),
   * so the common frame is one Map read per robot + one worldPoseOf() each. The
   * stage set reconciles create/dispose from the same roster, so a robot that
   * left the scene takes its skeleton with it (原則 #9).
   */
  _syncRobotStage() {
    const stages = this._sceneView?.robotStages
    if (!stages) return
    this._carriedAt.clear()
    const robots = this._robots()
    // Each robot is drawn as the arm its base declares (ADR-179 D4); an
    // undeclared model draws none (D2 — its panel says why).
    if (stages.sync(robots.map(r => {
      const m = robotModelOf(r.baseFrame)
      return { id: r.id, arm: m.state === ROBOT_MODEL_STATE.DECLARED ? ROBOT_ARMS[m.model.id] : null }
    }))) {
      // A skeleton that just appeared adopts its base frame's `explicit` axis,
      // so an eye toggled while the robot was absent (undo / redo) is not lost.
      // Asked of the axis' owner rather than of the Outliner row: the row is a
      // DISPLAY of the axis (ADR-096), and a display that is also consulted as
      // an authority is the second source this ADR removes (§1.1).
      for (const robot of robots) {
        if (!this._service.isExplicitVisible(robot.id)) stages.setVisible(robot.id, false)
      }
      this._graspCtrl?.syncArmCheck()   // a rebuilt arm stands at rest
    }
    for (const robot of robots) {
      const pose = this._service.worldPoseOf(robot.baseFrame.id)
      if (pose) stages.setPose(robot.id, pose.position, pose.quaternion)
      // The tool and the TCP marker are drawn from the robot's tool mount — the
      // tcp frame's stored transform (ADR-151). null = the interface is not
      // declared (no tcp): the arm draws no tool rather than a default one.
      // ADR-152 D3: and from its declared HAND — the housing and fingers drawn are
      // the ones the request's `gripper` carries (null = undeclared → a rod).
      // While values are tried together, the tool is the tried one (ADR-215 D4).
      const tried = this._ctxCtrl?.triedToolOf(robot.tcpFrame?.id) ?? null
      const hand = tried ? tried.hand : handOf(robot).hand, opening = hand?.swing ? this._graspCtrl?.shownOpening(robot.id) ?? null : null
      stages.setToolMount(robot.id, tried ? tried.mount : toolMountOf(robot), opening === null ? hand : { ...hand, opening })
      // The TCP label names the tcp ENTITY (ADR-155): `tcp_2` on a second arm, and
      // a rename reaches the screen — not a literal 'tcp' on every arm.
      stages.setTcpName(robot.id, robot.tcpFrame?.name ?? null)
      this._drawCarried(robot, tried)
    }
  }

  /** The id of the robot a frame hangs from, or null. */
  _robotBaseIdOf(frame) { return robotBaseAbove(frame, id => this._scene.getObject(id))?.id ?? null }

  /**
   * What hangs on a flange — the hand, a hand camera with its view — is drawn from the flange the arm SHOWS.
   * `_updateWorldPoses` puts it at the arm at rest, and there it stays for everything that reads a
   * pose; only the drawing follows (ADR-214, ADR-275). A hidden arm shows no flange, so nothing follows it; a
   * frame being moved stands where the move is computed.
   * @param {import('../domain/robotFrames.js').Robot} robot
   * @param {{carried: Map<string, import('../domain/carriedFrames.js').Pose>}|null} tried  while values are tried together
   */
  _drawCarried(robot, tried) {
    const stages = this._sceneView.robotStages
    const flange = robot.flangeFrame && stages.isVisible(robot.id) ? stages.flangeWorldPose(robot.id) : null
    if (!flange || this._opState.is(S_GRAB_ACTIVE) || this._opState.is(S_ROTATE_ACTIVE)) return
    robot.flangeFrame.meshView.updatePosition(flange.position)
    robot.flangeFrame.meshView.updateRotation(flange.quaternion)
    const carried = tried?.carried ?? carriedFrames(robot.flangeFrame.id, [...this._scene.objects.values()]
      .filter(o => o instanceof CoordinateFrame).map(f => ({ id: f.id, parentId: f.parentId, position: f.translation, rotation: f.rotation })))
    for (const [id, pose] of carried) {
      const frame = this._scene.getObject(id)
      if (!frame?.meshView) continue
      const { position: p, rotation: q } = composePose({ position: flange.position, rotation: flange.quaternion }, pose)
      const at = new THREE.Vector3(p.x, p.y, p.z)
      frame.meshView.updatePosition(at)
      frame.meshView.updateRotation(new THREE.Quaternion(q.x, q.y, q.z, q.w))
      frame.meshView.updateConnectionLine(this._carriedAt.get(frame.parentId) ?? flange.position)
      this._carriedAt.set(id, at)
    }
  }

  /**
   * The scene's robot roster (ADR-090), memoised per lifecycle epoch. Resolution
   * itself belongs to `SceneService.getRobots()` → `domain/robotFrames.js`; this
   * only caches it for the per-frame loop.
   * @returns {import('../domain/robotFrames.js').Robot[]}
   */
  _robots() {
    this._robotRoster ??= this._service.getRobots()
    return this._robotRoster
  }

  /**
   * Drop the memoised roster and re-publish the grasp panel's read-model. Called
   * from the entity lifecycle events that can change WHICH robots exist (add /
   * remove) or how they are labelled (rename). GraspController stays the sole
   * writer of the `context.robots` projection (原則 #4) — this only pokes it.
   */
  _invalidateRobotRoster() {
    this._robotRoster = null
    this._graspCtrl?.refreshRobots()
    // A frame add / remove / rename can change which CAMERAS exist too (ADR-164 D3).
    this._graspCtrl?.refreshCameras()
  }

  /**
   * THE default scene: one starter cube resting on the ground, framed with the
   * opening shot. Boot and the Home "Empty project" card both start here, so
   * "the default scene" has one definition — the Empty card used to just close
   * Home and keep whatever was loaded, which matched this only on first boot.
   */
  _seedStarterScene() {
    // The cube is born resting on the ground (`createInitialCorners`), so there
    // is no lift here: a lift after `objectAdded` left the lifecycle voxels
    // converging a half-extent below the cube on the Empty template.
    this._addObject()
    // Boot is a "frame the scene" entry point like any other (ADR-137). Without
    // this the camera keeps its constructed pose, which is a THIRD source for
    // "how big is the world" beside the starter cube and the unit authority —
    // and the one ADR-136 left in metres. The minimum radius keeps the opening
    // shot the one this app has always had (see BOOT_VIEW_RADIUS).
    this._frameScene(BOOT_VIEW_RADIUS)
  }

  // ─── Active-object accessors ──────────────────────────────────────────────

  /** Returns the active object entry, or null if none */
  get _activeObj() {
    return this._scene.activeObject
  }

  // ─── Selection accessors (ADR-099) ────────────────────────────────────────
  //
  // Read-only projections of the ONE representation, `SelectionManager._ids`.
  // Writing selection goes through the manager's verbs (`selectOnly` /
  // `selectMany` / `clearSelection` / `activateWithinSelection` / `forget`);
  // assigning to either of these throws, and `src/SelectionOwnership.test.js`
  // counts the mutation sites so the next window cannot quietly grow a sixth.

  /** @type {Set<string>} the currently selected entity ids (0, 1 or N) */
  get _selectedIds() { return this._selMgr.ids }

  /**
   * Whether anything is selected. DERIVED — the boolean that used to shadow the
   * set is what made "selected, but nothing is selected" writable (原則 #31).
   * @type {boolean}
   */
  get _objSelected() { return this._selMgr.count > 0 }

  /**
   * Records a value typed into the N panel as ONE committed operation — the
   * same split the grab / rotate confirm use (ADR-129 D1): an entity the
   * document owns writes its pose to the document (the doc-edit is the undo
   * record); any other entity pushes the command `makeCommand` builds, already
   * applied (post-hoc push). Either way the edit lands on the CommandStack, so
   * Ctrl+Z reverts it and the landing re-reads what depends on placement (the
   * throughput estimates — ADR-178 S3a). Before this, typed numbers landed on
   * nothing: no undo, and every dependant needed its own re-read call here.
   *
   * @param {object} obj           the entity the typed value moved / turned
   * @param {string} label         undo label for a declared entity
   * @param {(undeclared: Set<string>) => {label: string, execute(): void, undo(): void}} makeCommand  told what of it the document does not own
   * @param {object[]} [moved]     everything it moved, `obj` among them
   */
  _recordTypedEdit(obj, label, makeCommand, moved = [obj]) {
    const ids = moved.map(o => o.id)
    const declared = this._ctxCtrl?.declarablePoseIds?.(ids) ?? new Set()
    const undeclared = new Set(ids.filter(id => !declared.has(id)))
    if (undeclared.size > 0) {
      this._commandStack.push(makeCommand(undeclared))
      this._refreshUndoRedoState()
    }
    if (declared.size > 0) this._ctxCtrl.recordConfirmedPoses(declared, label)
    else this._updateNPanel()   // the rest of the panel reads the number too (ADR-238)
  }

  // ─── What stands on the moved thing (ADR-170 S6) ──────────────────────────

  /** What a move of `ids` moves: with what stands on it, when the person said so. @param {Iterable<string>} ids */
  _movedWith(ids) { return this._service.movedWith(ids, { standing: this._takeStanding }) }

  /**
   * What stands on `ids` and will stay where it is. Read before the move: the move changes
   * what stands on what.
   * @param {Iterable<string>} ids
   * @returns {{of: string, things: {id: string, ref: string|null}[]}|null}
   */
  _standingBehind(ids) {
    this._endTakeAlongOffer()
    const all = [...ids], goes = this._movedWith(all)
    const things = [...this._service.movedWith(all, { standing: true })].filter(id => !goes.has(id))
    if (things.length === 0) return null
    return {
      of: all.length === 1 ? `“${this._scene.getObject(all[0])?.name}”` : 'what you moved',
      things: things.map(id => ({ id, ref: this._ctxService.refForSceneId(id) ?? null })),
    }
  }

  /**
   * After the move: says what stayed in the air, with the press that brings it along. The press
   * is a step of its own in the history.
   * @param {ReturnType<AppController['_standingBehind']>} behind
   * @param {THREE.Vector3} delta  how far the thing under them went
   */
  _offerTakeAlong(behind, delta) {
    if (!behind || delta.lengthSq() < 1e-6) return
    const n = behind.things.length
    const id = this._uiView.showToast(`${n === 1 ? 'One thing that stood' : `${n} things that stood`} on ${behind.of} stayed where ${n === 1 ? 'it was' : 'they were'}.`, {
      type: 'warn', duration: 12000,
      action: {
        label: n === 1 ? 'Take it along' : 'Take them along',
        run: () => {
          // A move that the document holds draws its things anew, under other ids.
          const ids = behind.things.map(t => (t.ref !== null && this._ctxService.sceneIdForRef(t.ref)) || t.id).filter(one => this._scene.getObject(one))
          if (ids.length > 0) this._moveTogether(ids, this._scene.getObject(ids[0]), delta, 'Take along')
        },
      },
    })
    this._takeAlongToast = id
  }

  /** The offer is about the last move: another move, or a step of the history, ends it. */
  _endTakeAlongOffer() {
    if (this._takeAlongToast !== null) this._uiView.dismissToast(this._takeAlongToast)
    this._takeAlongToast = null
  }

  /**
   * Moves things by the same way and records it as one step.
   * @param {string[]} ids
   * @param {any} obj  the one a refusal is read from
   * @param {THREE.Vector3} delta
   * @param {string} label
   * @returns {THREE.Vector3|null} how far `obj` went, or null when it stayed
   */
  _moveTogether(ids, obj, delta, label) {
    const moving = ids.map(id => this._scene.getObject(id)).filter(Boolean)
    const cornersNow = () => new Map(moving.map(o => [o.id, _grabHandlesOf(o).map(c => c.clone())]))
    const startCorners = cornersNow()
    const startPositions = new Map(moving.filter(o => o instanceof Solid).map(o => [o.id, o._position.clone()]))
    const { refused, stoppedAtFloorZ } = this._service.applyPreviewTranslation(startCorners, startPositions, delta, { activeId: obj.id })
    if (refused) { this._uiView.showToast(refused, { type: 'warn' }); this._updateNPanel() }
    if (stoppedAtFloorZ !== null) this._uiView.showToast(stoppedAtFloorText(stoppedAtFloorZ, hasFinePointer()), { type: 'warn' })
    if (this._objSelected) this._activeObj?.meshView.updateBoxHelper()
    const endCorners = cornersNow()
    const went = new THREE.Vector3().subVectors(endCorners.get(obj.id)[0], startCorners.get(obj.id)[0])
    if (went.lengthSq() === 0) return null
    this._recordTypedEdit(obj, label, (/** @type {Set<string>} */ own) => {
      const of = (map) => new Map([...map].filter(([id]) => own.has(id)))
      return createMoveCommand(label, of(startCorners), of(endCorners), this._scene, this._service)
    }, moving)
    return went
  }

  /** How many things stand on the selected one, for its panel. Not asked anew while something moves. @param {string} id */
  standingPanel(id) {
    if (this._opState.is(S_OBJECT_IDLE) || this._standingRead?.id !== id) {
      this._standingRead = { id, count: this._service.movedWith([id], { standing: true }).size - 1 }
    }
    return this._standingRead.count > 0 ? { count: this._standingRead.count, on: this._takeStanding } : null
  }

  /** Returns the grab-handle array for the active object.
   *  Geometry → world-space corners; CoordinateFrame → localOffset. */
  get _corners() {
    const obj = this._scene.activeObject
    if (!obj) return []
    return _grabHandlesOf(obj)
  }

  /** Returns the active object's MeshView */
  get _meshView() {
    return this._scene.activeObject?.meshView ?? null
  }

  // ─── Convenience getters ──────────────────────────────────────────────────
  get _camera()   { return this._sceneView.camera }
  get _controls() { return this._sceneView.controls }

  /** Minimal context object passed to Edit Mode operation state handlers. */
  get _editCtx() {
    return {
      obj:                   this._activeObj,
      camera:                this._camera,
      mouse:                 this._mouse,
      raycaster:             this._raycaster,
      controls:              this._controls,
      commandStack:          this._commandStack,
      scene:                 this._scene,
      sceneService:          this._service,
      // Extended for SketchDrawState:
      groundPlane:           this._groundPlane,
      sketch:                this._sketch,
      meshView:              this._meshView,
      uiView:                this._uiView,
      onMobileToolbarUpdate: () => this._updateMobileToolbar(),
    }
  }

  get _quickDragCtx() {
    return {
      controls: this._controls,
      uiView:   this._uiView,
      applyMove: (e) => {
        if (this._objCtrlDrag) {
          const angle = (e.clientX - this._objRotateStartX) * 0.01
          const quat  = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), angle)
          const obj   = this._activeObj
          if (isTurnable(obj) && this._objRotateStartOrientation) {
            // The one rotation entry, so the floor applies here too (ADR-169).
            this._service.applyPreviewRotation(obj, {
              segStartOrientation: this._objRotateStartOrientation,
              segStartPos:         this._objRotateStartPos,
              pivot:               this._objRotateCentroid,
            }, quat)
          } else {
            this._objRotateStartCorners.forEach((c, i) => {
              this._corners[i].copy(c).sub(this._objRotateCentroid).applyQuaternion(quat).add(this._objRotateCentroid)
            })
            this._meshView.updateGeometry(this._corners)
          }
          if (this._objSelected) this._meshView.updateBoxHelper()
        } else {
          this._raycaster.setFromCamera(this._mouse, this._camera)
          const pt = new THREE.Vector3()
          if (this._raycaster.ray.intersectPlane(this._objDragPlane, pt)) {
            const delta = pt.clone().sub(this._objDragStart)
            const _qdTension = this._service.getLinkDragTension()
            if (_qdTension > 0) delta.multiplyScalar(Math.max(0.15, 1.0 - Math.min(_qdTension, 1.0) * 0.85))
            // Same entry, same policy as the G-key grab (ADR-097 §Decision 3).
            // This path used to reach into `_grabHandler._applyStackSnap(...)` —
            // another handler's private method — which was the most direct
            // expression of there being no one authoritative entry point (#1).
            const { stacking, stackContact, faceSnap } = this._service.applyPreviewTranslation(
              this._objDragAllStartCorners,
              this._objDragAllStartPositions,
              delta,
              { stackAssist: this._grabHandler.stackMode, activeId: this._activeObj?.id ?? null,
                faceAssist: this._grabHandler.faceAssist(null, delta, this._objDragAllStartPositions) },   // the hand's path (ADR-185 D1)
            )
            this._grabHandler.state.stacking = stacking
            if (stackContact) this._grabHandler.state.stackContact = stackContact
            this._grabHandler.noteStackLanding(stackContact)
            this._grabHandler.noteFaceSnap(faceSnap)
            if (stacking || faceSnap) {
              // Snap engagement flash: the quick-drag stack path shares the
              // handler's snap state, so it shares the same diff/spawn too.
              this._grabHandler._syncSnapFx()
            } else {
              // Below grade is reachable only by declaration now, but it is
              // still never silent (ADR-071, PHILOSOPHY #11).
              this._grabHandler.warnIfBelowGrade()
            }
          }
        }
      },
      finish: () => {
        this._uiView.setCursor(this._hitTest.hitAnyObject() ? 'pointer' : 'default')
        this._updateNPanel()
      },

      // ── Live semantic inference during drag (ADR-041 Phase 2) ────────────

      runInference: () => this._suggestionsForSelection(),
      speaker:      () => this._arrangementCtrl?.speaker ?? null,
      closeOfferBanner: () => this._offerBanner?.close(),

      // The selected one of the gesture's offers (ADR-183): Tab steps, the
      // tooltip says which of how many.
      showDragSuggestion: (choice) => {
        const suggestion = selectedOffer(choice)
        if (this._ghostLinkView) {
          this._ghostLinkView.dispose(this._sceneView.scene)
          this._ghostLinkView = null
        }
        // A relation offer has no ghost link — it is not a SpatialLink (ADR-168 S2-1);
        // the tooltip says what would be claimed and by whom.
        if (suggestion.kind === 'link') {
          const srcPos = this._dragSuggestionCentroid(suggestion.sourceId)
          const tgtPos = this._dragSuggestionCentroid(suggestion.targetId)
          if (!srcPos || !tgtPos) return
          this._ghostLinkView = new SpatialLinkView(
            this._sceneView.scene, srcPos, tgtPos, suggestion.semanticType,
          )
          this._ghostLinkView.setHighlighted(true)
        }
        this._uiView.showDragSuggestionTooltip(suggestion, {
          index: choice.selected,
          count: choice.offers.length,
          needsSpeaker: offerPhase(choice, this._arrangementCtrl?.speaker ?? null) === 'needs-speaker',
        })
      },

      updateDragSuggestion: (choice) => {
        const suggestion = selectedOffer(choice)
        if (!this._ghostLinkView || suggestion.kind !== 'link') return
        const srcPos = this._dragSuggestionCentroid(suggestion.sourceId)
        const tgtPos = this._dragSuggestionCentroid(suggestion.targetId)
        if (srcPos && tgtPos) this._ghostLinkView.update(srcPos, tgtPos)
      },

      hideDragSuggestion: () => {
        if (this._ghostLinkView) {
          this._ghostLinkView.dispose(this._sceneView.scene)
          this._ghostLinkView = null
        }
        this._uiView.hideDragSuggestionTooltip()
      },

      // Confirm the drag and take the offer on it (one undo — Issue #477 Q6).
      // Sets _activeDragPointerId=null so the subsequent pointerup is a no-op.
      acceptSuggestion: (suggestion) => {
        this._activeDragPointerId = null
        this._confirmQuickDrag({ accept: suggestion })
      },
    }
  }

  get _rectSelCtx() {
    return {
      controls:      this._controls,
      rectSel:       this._rectSel,
      rectSelEl:     this._rectSelEl,
      updateDisplay: () => this._selMgr.updateRectSelDisplay(),
      finalize:      () => this._selMgr.finalizeRectSelection(),
    }
  }

  /**
   * Returns the world-space centroid of an entity by id.
   * For Solid uses _position (authoritative ADR-040 primary triple).
   * For other entities (e.g. AnnotatedRegion) uses avg(corners).
   * Read-only display only — never feed this back into physics or state.
   * @param {string} id
   * @returns {import('three').Vector3|null}
   */
  _dragSuggestionCentroid(id) {
    const obj = this._scene.getObject(id)
    if (!obj) return null
    if (obj instanceof Solid) return obj._position.clone()
    const cs = obj.corners
    if (!cs || cs.length === 0) return null
    const sum = new THREE.Vector3()
    for (const c of cs) sum.add(c)
    return sum.divideScalar(cs.length)
  }

  /**
   * Projects a world-space position to CSS pixel coordinates.
   * @param {import('three').Vector3} position
   * @param {import('three').Camera} [camera]
   * @returns {{ x: number, y: number }}
   */
  _projectToScreen(position, camera = this._camera) {
    const v = position.clone().project(camera)
    return {
      x: (v.x + 1) / 2 * innerWidth,
      y: (-v.y + 1) / 2 * innerHeight,
    }
  }

  /**
   * What to offer once a grab / drag confirms (ADR-041 → ADR-183): the moved
   * Solid's first `OFFER_CAP` offers, with the names the banner prints. Read
   * from the scene, so a confirm calls this BEFORE writing the move — the write
   * tears the scene down (ADR-129 D1) — and shows them with `_showOffer` after.
   * @returns {{offers: object[], subject: {ref: string|null, id: string|null}}|null}
   */
  _offerAfterMove() {
    const nameOf = (id) => this._scene.getObject(id)?.name ?? '?'
    const offers = this._suggestionsForSelection().slice(0, OFFER_CAP).map(o => {
      // A link is written zone → thing, and its words are said from the thing: “Cube belongs to Cell footprint” (Issue 617).
      const [sourceId, targetId] = o.kind === 'arrangement' ? [o.subjectId, o.partnerId] : [o.targetId, o.sourceId]
      return { ...o, sourceName: nameOf(sourceId), targetName: nameOf(targetId) }
    })
    if (offers.length === 0) return null
    const [id] = this._selectedIds
    return { offers, subject: { ref: this._ctxService.refForSceneId(id) ?? null, id } }
  }

  /**
   * Open the banner on the offers `_offerAfterMove` computed. Taking one goes
   * through the one accept entry on `moveRecord`, so a claim folds into the
   * move it was offered on (Issue #477 決定 Q6).
   * @param {{offers: object[], subject: {ref: string|null, id: string|null}}|null} offer
   * @param {{command: object, beforeDoc: object, settled: Promise}|null} moveRecord
   */
  _showOffer(offer, moveRecord) {
    if (offer) this._offerBanner.open(offer.offers, moveRecord, offer.subject)
  }

  /**
   * Confirm a mouse drag (S_QUICK_DRAG) — the same record a G-key grab confirm
   * makes (ADR-129 D1): an entity the document owns writes its pose to the
   * document, any other entity gets a MoveCommand. Before Issue #477 S0-2 this
   * path recorded nothing at all, so the next doc-edit (a claim accepted on the
   * drop) re-placed the dragged thing where the document still had it.
   *
   * @param {{accept?: object|null}} [opts]  the live offer taken with Enter
   */
  _confirmQuickDrag({ accept = null } = {}) {
    this._objCtrlDrag = false
    this._quickDragHandler.confirm(this._quickDragCtx)
    this._opState.send('CONFIRM')
    this._service.setLinkDragging(new Set(), false)
    this._service.updateLinkSelectionHighlight(this._selectedIds)
    for (const obj of this._scene.objects.values()) {
      if (obj instanceof Solid) obj.meshView?.setApproachWarmth(0)
    }

    // Classify first, write LAST (ADR-129 D1 — the write tears the scene down).
    const start = this._objDragAllStartCorners
    const label = start.size === 1 ? 'Move' : `Move ${start.size} objects`
    const declaredPoseIds = this._ctxCtrl?.declarablePoseIds?.([...start.keys()]) ?? new Set()
    const undeclared = new Map()
    for (const id of start.keys()) {
      const obj = this._scene.getObject(id)
      if (obj && !declaredPoseIds.has(id)) undeclared.set(id, obj.corners.map(c => c.clone()))
    }
    if (undeclared.size > 0) {
      const undeclaredStart = new Map([...start].filter(([id]) => undeclared.has(id)))
      this._commandStack.push(createMoveCommand(label, undeclaredStart, undeclared, this._scene, this._service))
      this._refreshUndoRedoState()
    }

    const [first] = this._selectedIds, dragged = this._scene.getObject(first)
    const went = start.has(first) && dragged ? new THREE.Vector3().subVectors(dragged.corners[0], start.get(first)[0]) : null
    const offer = accept ? null : this._offerAfterMove()
    this._grabHandler.endMoveEvidence()
    const moveRecord = this._ctxCtrl?.recordConfirmedPoses?.(declaredPoseIds, label) ?? null
    if (accept) this._acceptSuggestion(accept, moveRecord)
    else        this._showOffer(offer, moveRecord)
    if (went) this._offerTakeAlong(this._dragBehind, went)
  }

  /**
   * What to offer for the single selected Solid (SemanticInferencer): relation
   * offers in the speaker's name (ADR-168 S2-1), ranked by what the gesture
   * showed (ADR-182), then `contains` links.
   * @returns {import('../service/SemanticInferencer.js').Suggestion[]}
   */
  _suggestionsForSelection() {
    // An offer is about a move: between gestures there is no evidence and
    // nothing to offer (ADR-182 — no default for "touching when grabbed").
    const evidence = this._grabHandler.state.moveEvidence
    if (!evidence) return []
    if (this._selectedIds.size !== 1) return []
    const [movedId] = this._selectedIds
    const moved = this._scene.getObject(movedId)
    // A Solid or a robot base (ADR-184) — what has a body a relation reads.
    if (!relationBodyOf(moved)) return []
    this._releaseDismissals()
    const offers = inferSuggestions(moved, this._scene.objects.values(), {
      existingPairs: new Set(this._service.getLinks().map(l => `${l.sourceId}|${l.targetId}`)),
      refOf:         (id) => this._ctxService.refForSceneId(id),
      speaker:       this._arrangementCtrl?.speaker ?? null,
      claimedPairs:  this._arrangementCtrl?.claimedPairs() ?? new Set(),
      evidence,
    })
    // What the person closed is not offered again until the two part (ADR-183 D5).
    return this._arrangementCtrl?.dismissals.filter(offers) ?? offers
  }

  /**
   * Forget the closed offers whose two things are no longer touching (ADR-183
   * D5) — asked on every inference and on undo / redo, the two ways a pair parts.
   */
  _releaseDismissals() {
    const memory = this._arrangementCtrl?.dismissals
    if (!memory || memory.size === 0) return
    const bodyOf = (ref) => {
      const obj = this._scene.getObject(this._ctxService.sceneIdForRef(ref) ?? '')
      return relationBodyOf(obj) ? obj : null
    }
    memory.releaseApart((subjectRef, partnerRef) => {
      const subject = bodyOf(subjectRef), partner = bodyOf(partnerRef)
      return !!subject && !!partner && touchingSolidIds(subject, [partner]).has(partner.id)
    })
  }

  /**
   * The one accept entry (原則 #1): a link is created; a relation is claimed
   * into the document. Every way of taking an offer — the banner, Enter during
   * a mouse drag, Enter during a G-key grab — comes here (Issue #477 S0-1).
   *
   * @param {object} suggestion
   * @param {{command: object, beforeDoc: object, settled: Promise}|null} [moveRecord]
   *   the record of the move the offer was made on (`recordConfirmedPoses`). A
   *   claim folds into it — one undo takes back both (決定 Q6). A link waits for
   *   it: the write re-imports the scene, and the link's ends are scene ids.
   */
  _acceptSuggestion(suggestion, moveRecord = null) {
    this._offerBanner.close()
    if (suggestion.kind === 'arrangement') {
      const claimed = this._ctxCtrl.claimArrangement(suggestion.by, suggestion.subjectRef, suggestion.side, { after: moveRecord })
      // Say what was claimed once it is written (ADR-183 D4) — a refusal already said why.
      Promise.resolve(claimed).then(ok => { if (ok === true) this._showClaimed(suggestion) })
      return
    }
    const link = () => this._linkHandler.createDirect(suggestion.sourceId, suggestion.targetId, suggestion)
    if (moveRecord) moveRecord.settled.then(link)
    else link()
  }

  /**
   * Say what was just claimed (ADR-183 D4): a toast in words, and the face the
   * subject rests against lit for a moment (Tier F). Read after the write, so the
   * names and the face are the re-imported scene's. A contact-only claim names
   * no face — it is said, not lit.
   * @param {object} claim  the taken relation offer (`by` filled)
   */
  _showClaimed(claim) {
    const objOf = (ref) => this._scene.getObject(this._ctxService.sceneIdForRef(ref) ?? '')
    const subject = objOf(claim.subjectRef), partner = objOf(claim.partnerRef)
    const name = (obj, ref) => obj?.name ?? ref
    this._uiView.showToast(
      `Claimed: ${name(subject, claim.subjectRef)} ${claim.label.toLowerCase()} ${name(partner, claim.partnerRef)} (${claim.by})`)
    const face = claim.side?.toward
    if (!face || !(partner instanceof Solid)) return
    const corners = faceCorners(relationBodyOf(partner), face)
    this._motion.spawn(reduced => new ClaimFaceEffect(this._sceneView.scene, corners, { reduced }))
  }

  /**
   * Duplicates the active Solid, makes the copy active, and immediately
   * starts a grab so the user can position it (Blender Shift+D behaviour).
   */
  _duplicateObject() {
    const id = this._scene.activeId
    if (!id) return
    if (this._activeObj instanceof SpatialLink) {
      this._uiView.showToast('SpatialLink cannot be duplicated', { type: 'warn' })
      return
    }
    if (this._scene.selectionMode === 'edit') this.setMode('object')
    const copy = this._service.duplicateSolid(id)
    if (!copy) return
    this._selMgr.selectOnly(copy.id)
    this._grabHandler.start()
  }

  /**
   * Deletes an entity by id with all safety guards (Origin frame protection,
   * minimum geometry count, provenance check, dangling-link confirmation).
   * @param {string} id
   */
  _deleteObject(id) {
    const target = this._scene.getObject(id)
    if (!target) return

    if (target instanceof CoordinateFrame && isOriginFrame(target)) {
      this._uiView.showToast('Origin frame cannot be deleted', { type: 'warn' })
      return
    }

    // The last object may go: an empty scene is a state of its own, and the
    // screen says what to do next (EmptyScenePrompt — Issue #482). It used to be
    // refused ("Scene must contain at least one object"), which left the empty
    // state unreachable and the first-move guidance with nothing to answer.

    if (isRobotFlangeFrame(target)) {
      this._uiView.showToast(FLANGE_HELD_REASON, { type: 'warn' })
      return
    }

    if (target instanceof CoordinateFrame && !RoleService.canEdit(target)) {
      this._uiView.showToast(
        `This frame was declared by a ${target.declaredBy}. Switch to that role to edit it.`,
        { type: 'warn' },
      )
      return
    }

    if (target instanceof CoordinateFrame) {
      // Deleting a robot's base frame deletes the ROBOT (its tcp child goes with
      // it). ADR-090 Decision 5: not forbidden — being able to remove a robot is
      // exactly what makes 0 robots a real state — but never silent either. Before
      // this, the ✕ took the arm away with no dialog and no toast, and the grasp
      // panel then quietly solved against core/'s ghost default (§力学(2)+(3)).
      const robot = this._robots().find(r => r.id === id)
      if (robot) {
        const remaining = this._robots().length - 1
        this._uiView.showConfirmDialog(
          `Delete robot "${robot.label}"?\n` +
          (robot.hasTcp ? `What is on its flange is deleted with it. ` : '') +
          (remaining === 0
            ? 'The scene will have no robot, and grasp search stays disabled until you add one.'
            : `${remaining} robot${remaining > 1 ? 's' : ''} will remain.`),
          (confirmed) => { if (confirmed) this._execDeleteObject(id, target) },
          { title: 'Delete Robot', confirmLabel: 'Delete', danger: true },
        )
        return
      }

      const links = this._service.getLinksOf(id)
      if (links.length > 0) {
        const n = links.length
        this._uiView.showConfirmDialog(
          `Frame "${target.name}" is referenced by ${n} spatial link${n > 1 ? 's' : ''}.\n` +
          `Deleting it will leave those links dangling. Delete anyway?`,
          (confirmed) => { if (confirmed) this._execDeleteObject(id, target) },
          { title: 'Delete Frame', confirmLabel: 'Delete', danger: true },
        )
        return
      }
    }

    if (this._ctxCtrl?.removePlace(id)) return
    this._execDeleteObject(id, target)
  }

  /**
   * Puts a frame under another parent, undoably — the one entry for a drag in the
   * left panel, its menu's "Change parent…" and the N panel's dropdown.
   */
  _reparentFrame(frameId, targetId) {
    const frame = this._scene.getObject(frameId)
    if (!frame) return
    const blocked = reparentBlockedReason(this._scene, this._service, frame)
    if (blocked) { this._uiView.showToast(blocked, { type: 'warn' }); return }
    const inDocument = this._ctxCtrl?.frameParentInDocument(frameId, targetId)
    if (inDocument?.refusal) { this._uiView.showToast(inDocument.refusal, { type: 'warn' }); return }
    const cmd = createReparentFrameCommand(frameId, targetId, this._service)
    if (!this._service.reparentFrame(frameId, targetId)) {
      this._uiView.showToast('Cannot re-parent: invalid target or cycle detected', { type: 'warn' })
      return
    }
    if (inDocument) this._ctxCtrl.recordFrameParent(frameId, inDocument).settled.then(ok => { if (!ok) cmd.undo() })
    else this._commandStack.push(cmd)
  }

  /** Performs the actual soft-delete after all guards in _deleteObject have passed. */
  _execDeleteObject(id, target) {
    if (!target) target = this._scene.getObject(id)
    if (!target) return

    if (id === this._scene.activeId && this._scene.selectionMode === 'edit') {
      this.setMode('object')
    }

    const wasActive = this._scene.activeId === id

    // The entity is leaving. Telling the selection so is enough: the contextual
    // claim is RECOMPUTED from the selection (ADR-099 §3), so there is no
    // per-kind release to get wrong — which is what the two branches here used
    // to be, one of them reading the claim's size to decide whether to release it.
    this._selMgr.forget(id)

    const childrenRefs = [...this._selMgr.collectAllDescendantFrames(id)]
      .map(fid => this._scene.getObject(fid)).filter(Boolean)

    // The next active object is one that stays: never the deleted object's own
    // frames, which leave with it. Before the last object could be deleted
    // (Issue #482) there was always another object to land on, so picking its
    // Origin frame went unnoticed; with the scene emptied it left the selection
    // pointing at a detached frame — "selected", with no active object — and
    // G then started a grab on nothing.
    const leaving = new Set([id, ...childrenRefs.map(c => c.id)])
    const nextId = wasActive
      ? (
          [...this._scene.objects.entries()].find(
            ([k, o]) => !leaving.has(k) && !(o instanceof CoordinateFrame),
          )?.[0]
          ?? [...this._scene.objects.keys()].find(k => !leaving.has(k))
          ?? null
        )
      : null

    for (let i = childrenRefs.length - 1; i >= 0; i--) {
      this._service.detachObject(childrenRefs[i].id)
    }
    this._service.detachObject(id)
    target.meshView.setVisible(false)

    const cmd = createDeleteCommand(
      target, childrenRefs, this._service,
      (restoredId) => this._selMgr.selectOnly(restoredId),
      (deletedId) => {
        const nxt = [...this._scene.objects.entries()]
          .find(([k, o]) => k !== deletedId && !(o instanceof CoordinateFrame))?.[0]
          ?? [...this._scene.objects.keys()].find(k => k !== deletedId)
          ?? null
        if (nxt) this._selMgr.selectOnly(nxt)
      },
    )
    this._commandStack.push(cmd)

    if (wasActive && nextId) {
      this._selMgr.selectOnly(nextId)
    }
    this._offerUndo(cmd, `Deleted "${target.name}"`)
  }

  /**
   * One step of the history — the one body behind the header buttons, the keys
   * and the delete toast's Undo.
   * @param {'undo'|'redo'} dir
   * @returns {boolean} false while an operation is in progress (nothing was done)
   */
  _stepHistory(dir) {
    if (this._opState.is(S_GRAB_ACTIVE) || this._opState.is(S_ROTATE_ACTIVE) || this._opState.is(S_FACE_EXTRUDE)) return false
    this._endTakeAlongOffer()
    const cmd = dir === 'undo' ? this._commandStack.undo() : this._commandStack.redo()
    if (cmd) this._uiView.showToast(`${dir === 'undo' ? 'Undo' : 'Redo'}: ${cmd.label}`)
    this._refreshUndoRedoState()
    return true
  }

  /**
   * Says what was deleted or disconnected, with the way back on the same toast (Issue #495).
   * The Undo is the history's own step, so it is only true while the deletion is
   * the newest entry: `_retireStaleDeleteUndo()` takes the toast away otherwise.
   */
  _offerUndo(cmd, words) {
    const id = this._uiView.showToast(words, {
      action: {
        label: 'Undo',
        run: () => {
          if (!this._stepHistory('undo')) this._uiView.showToast('Finish or cancel the current operation first', { type: 'warn' })
        },
      },
    })
    if (this._deleteUndo) this._uiView.dismissToast(this._deleteUndo.id)
    this._deleteUndo = { cmd, id }
    this._refreshUndoRedoState()
  }

  /** Called on every history refresh: push, undo, redo and clear all land there. */
  _retireStaleDeleteUndo() {
    if (!this._deleteUndo || this._commandStack.isTop(this._deleteUndo.cmd)) return
    this._uiView.dismissToast(this._deleteUndo.id)
    this._deleteUndo = null
  }

  // ─── Object management ────────────────────────────────────────────────────

  /**
   * Opens the menu of everything that can be added, at a screen point. The one
   * list behind Shift+A, the toolbar's Add and the left panel's `+ Add`: the button
   * that made a box at once said the same words and did another thing (#617).
   */
  _openAddMenu(x, y) {
    const canAddFrame = this._objSelected && !(this._activeObj instanceof MeasureLine) && !(this._activeObj instanceof ImportedMesh)
    this._uiView.showAddMenu(x, y, {
      onBox:        () => this._addObject('box'),
      onSketch:     () => this._addObject('sketch'),
      onMeasure:    () => this._addObject('measure'),
      onImportStep: () => this._stepImportCtrl.start(),
      onFrame:      canAddFrame ? () => this._addObject('frame') : undefined,
      // Robot (ADR-090): always available — this is the way OUT of the 0-robot
      // state, so it must not depend on what is currently selected.
      onRobot:      (modelId) => this._addRobot(modelId),
      // Camera (ADR-164 D3): the way out of the 0-camera state — never gated.
      onCamera:     () => this._addObject('camera'),
      onPerson:     () => this._addPerson(),
      // The five place types (ADR-103) — annotations are ordinary objects,
      // so they are added the same way everything else is.
      onPlace:      (type) => this._placeToolCtrl.setTool(type),
      // Parametric assets (ADR-106 D3): shaping a jig / conveyor / cell floor
      // is modelling, so its entrance is the same one every other object uses.
      onAsset:      (assetId) => this._ctxCtrl.openAssetViewer(assetId),
    })
  }

  /**
   * Adds a new object of the given type.
   * @param {'box'|'sketch'|'measure'|'frame'} [type='box']
   */
  _addObject(type = 'box') {
    if (type === 'sketch')  { this._addProfileObject();    return }
    if (type === 'measure') { this._measureHandler.start(); return }
    if (type === 'frame')   { this._addCoordinateFrame();  return }
    if (type === 'camera')  { this._addCamera();           return }

    // Exit Edit Mode cleanly before adding, so the previous object's visual state is cleared
    if (this._scene.selectionMode === 'edit') this.setMode('object')

    const obj = this._service.createSolid(this._clearSpot())

    // ── Record undo snapshot (ADR-022 Phase 3) ────────────────────────────
    const childrenRefs = [...this._selMgr.collectAllDescendantFrames(obj.id)]
      .map(fid => this._scene.getObject(fid)).filter(Boolean)
    const cmd = createAddSolidCommand(
      obj, childrenRefs, this._service,
      ()   => {
        // onAfterUndo: switch active to any remaining geometry object.
        // When none remains, clear selection so the toolbar reverts to the
        // empty-scene state (no stale _objSelected flag).
        this._selectAnotherThan(obj.id)
      },
      (id) => this._selMgr.selectOnly(id),
    )
    this._commandStack.push(cmd)

    this._selMgr.selectOnly(obj.id)
  }

  /** After an added thing is undone: select any other body, or nothing when none is left. @param {string} id */
  _selectAnotherThan(id) {
    const nextId = [...this._scene.objects.entries()]
      .find(([k, o]) => k !== id && !(o instanceof CoordinateFrame))?.[0] ?? null
    if (nextId) this._selMgr.selectOnly(nextId)
    else this._selMgr.clearSelection()
  }

  /** Where a new box stands free and is seen from here, not behind what is there (#617). */
  _clearSpot() {
    const { rect, view } = this._freeView(), eye = this._camera.position
    const inView = ([x, y]) => [0, NEW_BOX].every(z => {
      const p = new THREE.Vector3(x, y, z).project(this._camera)
      const at = { x: (p.x + 1) / 2 * view.width, y: (1 - p.y) / 2 * view.height }
      return p.z < 1 && at.x > rect.left && at.x < rect.right && at.y > rect.top && at.y < rect.bottom
    })
    const things = [...this._scene.objects.values()].filter(o => o instanceof Solid || o instanceof ImportedMesh).map(o => new THREE.Box3().setFromPoints(o.corners))
    // An arm has no box of its own; it stands on its base and is about as tall as a person.
    const arms = [...this._scene.objects.values()].filter(isRobotBaseFrame).flatMap(o => {
      const at = this._service.worldPoseOf(o.id)?.position
      return at ? [new THREE.Box3(new THREE.Vector3(at.x - 150, at.y - 150, 0), new THREE.Vector3(at.x + 150, at.y + 150, at.z + 1000))] : []
    })
    return clearSpot({ size: NEW_BOX, boxes: [...things, ...arms].map(b => ({ min: b.min.toArray(), max: b.max.toArray() })), eye: eye.toArray(), inView, from: [this._controls.target.x, this._controls.target.y] })
  }

  /** The boxes of the bodies made here, by name: what a shape from a file could start inside of. */
  _boxesMadeHere() {
    return [...this._scene.objects.values()].filter(o => o instanceof Solid && !o.innerDimensions).map(o => {
      const box = new THREE.Box3().setFromPoints(o.corners)
      return { name: o.name, box: { min: box.min.toArray(), max: box.max.toArray() } }
    })
  }

  /** Does the scene hold shapes big enough to make saving or writing it out take a second? */
  get isHeavy() {
    return isHeavy([...this._scene.objects.values()].reduce((n, o) => n + (o instanceof ImportedMesh ? o.triangleCount : 0), 0))
  }

  /**
   * Say what the app is busy with, and only then begin: such work holds the page, and words put
   * up with it would show when it is over (#624). Work that takes no time is done at once.
   * @param {string} words  @param {boolean} long  @param {() => any} work
   */
  async sayWhile(words, long, work) {
    if (!long) return work()
    const said = this._uiView.showToast(words, { duration: 10 * 60_000 })
    await new Promise(resolve => setTimeout(resolve, WORDS_SHOWN_MS))
    try { return await work() } finally { this._uiView.dismissToast(said) }
  }

  /** Put a shape read from a STEP file into the scene, undone in one step (ADR-217). */
  _addImportedShape(name, mesh, original, dx) {
    if (this._scene.selectionMode === 'edit') this.setMode('object')
    const obj = this._service.addImportedShape(name, mesh, original)
    // Moved, not redrawn: its triangles stay those of the file it came from.
    if (dx) this._service.applyPreviewTranslation(new Map([[obj.id, obj.corners.map(c => c.clone())]]), new Map(), new THREE.Vector3(dx, 0, 0), { activeId: obj.id })
    this._commandStack.push(createAddImportedMeshCommand(
      obj, this._service, () => this._selectAnotherThan(obj.id), id => this._selMgr.selectOnly(id)))
    this._selMgr.selectOnly(obj.id)
    const scene = this._boundingSphereOf([...this._scene.objects.keys()])
    if (scene) this._sceneView.scaleGridTo(scene.radius)
  }

  /** Let the person pick a STEP file. Side-effectful; call it from a press only. */
  _pickStepFile(onFile) {
    // Phones have no file type for STEP and grey such files out when asked for it.
    pickFile(hasFinePointer() ? '.step,.stp' : null, onFile)
  }

  /**
   * Adds a new Profile (Sketch) entity and enters Edit Mode 2D so the
   * rectangle can be dragged out immediately — one continuous flow from the
   * Add menu to drawing (PHILOSOPHY #12). Entering '2d-sketch' is also what
   * lets SketchDrawState disable OrbitControls for the draw drag, so a touch
   * one-finger drag draws the rectangle instead of orbiting (#14).
   */
  _addProfileObject() {
    // Exit Edit Mode cleanly before adding, so the previous object's visual state is cleared
    if (this._scene.selectionMode === 'edit') this.setMode('object')

    const obj = this._service.createProfile()

    // ── Record undo snapshot (ADR-022 Phase 3) ────────────────────────────
    const cmd = createAddProfileCommand(
      obj, this._service,
      () => {
        // onAfterUndo: the Profile vanishes. We are usually still in Edit
        // Mode 2D on it (add auto-enters), so leave through the single mode
        // entry point first (Mode Transition Flow contract), then switch
        // active to any remaining geometry object — same policy as AddSolid.
        if (this._scene.selectionMode === 'edit') this.setMode('object')
        this._selectAnotherThan(obj.id)
      },
      (id) => this._selMgr.selectOnly(id),
    )
    this._commandStack.push(cmd)

    this._selMgr.selectOnly(obj.id)
    // Profile dispatch in setMode('edit') lands in _enterEditMode2D → '2d-sketch'
    this.setMode('edit')
  }

  /**
   * Adds a robot to the scene (ADR-090 Decision 2): the reverse of deleting one,
   * so 0 robots is a state the user can leave — without it, "0 is legal" would be
   * a trap rather than a state (the grasp gate would tell you to add a robot with
   * no way to do it). Undoable like any other add: one command detaches / restores
   * the base + tcp pair together.
   *
   * @param {string} modelId  WHICH ARM (ADR-179 D7 / S3): the Add menu lists the
   *   catalog and the picked row's id arrives here, written as the base's
   *   declaration. Required — there is no hidden default, so a caller that does
   *   not say which arm is refused before anything is created (原則 #11/#31).
   */
  _addRobot(modelId) {
    if (typeof modelId !== 'string') {
      throw new Error('_addRobot: which arm? pass a ROBOT_MODELS id (ADR-179 D7 — no default model)')
    }
    robotModelById(modelId)   // refuse an unknown arm before leaving Edit Mode
    if (this._scene.selectionMode === 'edit') this.setMode('object')

    const robot = this._service.addRobot(modelId)
    this._commandStack.push(createAddRobotCommand(
      robot, this._service,
      () => {
        // onAfterUndo: the robot vanished — clear a selection that pointed at it
        // and let the roster/stage set converge on the next frame.
        if (this._scene.activeId === robot.id) {
          this._selMgr.clearSelection()
        }
      },
      (id) => this._selMgr.selectOnly(id),
    ))

    this._selMgr.selectOnly(robot.id)
    // A robot seeds 2.8m from the origin (ADR-083 default), which is far outside
    // a view framed on a 100mm part — and beyond the far plane of one. Framing
    // is how "added" stays visible (原則 #11: the scene holding 1 while the
    // screen shows 0 is the ADR-090/096 defect). Same class as the STEP-import
    // path, which also frames what it just brought in from outside the view.
    this._frameScene()
    // The toast names the arm too (S3 Q3): the menu row was the only place it was said.
    this._uiView.showToast(`Robot “${robot.label}” added — place it with G / R`, { type: 'info' })
  }

  /**
   * Adds a vision camera (ADR-164 D3) — the way OUT of the 0-camera state, so,
   * like Robot, it is offered whatever is selected. A camera is one frame, so
   * the frame's own add command records it.
   */
  /**
   * Adds a person (ADR-248 D3): a standpoint that may say what it moves.
   * @param {boolean} [select]  false = the panel that asked keeps what it was showing
   * @returns {string} its id
   */
  _addPerson(select = true) {
    if (this._scene.selectionMode === 'edit') this.setMode('object')
    const frame = this._service.addPerson()
    this._commandStack.push(createCreateCoordinateFrameCommand(
      frame, this._service,
      () => { if (this._scene.activeId === frame.id) this._selMgr.clearSelection() },
      (id) => { if (select) this._selMgr.selectOnly(id) },
    ))
    if (!select) return frame.id
    this._selMgr.selectOnly(frame.id)
    this._uiView.showToast(`Person "${frame.name}" added — say what they move in Scene → Flow`, { type: 'info' })
    return frame.id
  }

  /**
   * Adds a hub for the flow (ADR-250 D2). The panel that asked keeps what it was showing.
   * @param {string} [nearId]  who carries: it stands beside them until it is moved
   * @returns {string} its id
   */
  _addHub(nearId) {
    const hub = this._service.addHub(nearId, { camera: this._sceneView.camera, renderer: this._sceneView.renderer, container: document.body })
    this._commandStack.push(createAddAnnotationCommand(hub, this._service, () => { if (this._scene.activeId === hub.id) this._selMgr.clearSelection() }))
    return hub.id
  }

  _addCamera() {
    if (this._scene.selectionMode === 'edit') this.setMode('object')
    const frame = this._service.addCamera()
    this._commandStack.push(createCreateCoordinateFrameCommand(
      frame, this._service,
      () => { if (this._scene.activeId === frame.id) this._selMgr.clearSelection() },
      (id) => this._selMgr.selectOnly(id),
    ))
    this._selMgr.selectOnly(frame.id)
    this._uiView.showToast(`Camera "${frame.name}" added — place it with G / R, or copy the current view from its panel`, { type: 'info' })
  }

  /**
   * Begins the CoordinateFrame placement pick sub-mode (ADR-034 §6).
   * No-ops with a toast if no suitable parent is selected.
   */
  _addCoordinateFrame() {
    const parentId = this._scene.activeId
    const parent   = parentId ? this._scene.getObject(parentId) : null
    // MeasureLine and ImportedMesh are not valid parents (ADR-019).
    // CoordinateFrame parents are now allowed (nested frame hierarchy).
    if (!parent || parent instanceof MeasureLine || parent instanceof ImportedMesh) {
      this._uiView.showToast('Select a geometry object or frame to add a coordinate frame', { type: 'warn' })
      return
    }
    if (this._scene.selectionMode === 'edit') this.setMode('object')
    this._framePlacementHandler.start(parentId)
  }

  _setObjectVisible(id, visible) {
    // A flange-mounted tcp has no pixels of its own: its marker is part of the
    // arm and follows the ROBOT's eye (ADR-151). Writing its axis would move a
    // flag that changes nothing on screen — say where the switch is instead.
    if (isFlangeMountedTcp(this._scene.getObject(id))) {
      this._uiView.showToast('The TCP is drawn with its arm — toggle the robot to show or hide it.', { type: 'warn' })
      return
    }
    // The eye writes ONE axis — `explicit`, "always show this" (ADR-096). It no
    // longer paints: SceneService composes it with the selection-owned
    // `contextual` axis and is the only thing that touches a mesh view. Writing
    // the axis is also why a toggle now always does something: the old path sent
    // `false` to an already-hidden entity and the click evaporated (原則 #11).
    this._service.setExplicitVisible(id, visible)
    // A robot skeleton is the geometry of ITS base frame (ADR-084 §2); ADR-087
    // makes that entity's Outliner eye the single owner (原則 #4) of the skeleton's
    // visibility, replacing the removed header toggle. The CF axes are handled by
    // the composition above; here we carry the matching skeleton along — keyed
    // by robot id, so with N robots one eye moves one arm (ADR-090). The skeleton
    // follows the `explicit` axis ALONE: it is the robot's body, not context
    // furniture, so selecting something else must not make an arm appear.
    if (this._sceneView?.robotStages?.has(id)) {
      this._sceneView.robotStages.setVisible(id, visible)
      this._graspCtrl?.syncArmCheck()
    }
    // …and the Outliner row, which is where the USER reads the state off (its eye
    // glyph + grey-out). The row DISPLAYS the axis: it no longer flips its own
    // flag on click, so the glyph cannot disagree with what the axis says
    // (原則 #4/#5 — one owner, the row subscribes).
    this._outlinerView?.setObjectVisible(id, visible)
  }

  _renameObject(id, name) {
    const oldName = this._scene.getObject(id)?.name
    if (!oldName || oldName === name) return
    const obj = this._scene.getObject(id)
    // Origin frames are the body frame — renaming would strip protection (ADR-037 §4).
    // Asked WITHOUT an `instanceof CoordinateFrame` narrowing on purpose: the
    // authority (`renameObject`) refuses on the name alone, so narrowing here
    // would let a non-frame entity carrying the reserved name reach a refusal
    // with no toast behind it — a silent no-op (原則 #11). Both sides ask the
    // same question.
    if (isOriginFrame(obj)) {
      this._uiView.showToast('Origin frame cannot be renamed', { type: 'warn' })
      return
    }
    // …and the reverse: nothing may BECOME an Origin, or the Solid ends up with a
    // second locked, undeletable body frame that is not its own. `renameObject`
    // refuses this too (原則 #1 — the authority cannot be bypassed); the toast is
    // here because a refusal the user cannot see is the worst failure (原則 #11).
    if (isOriginFrameName(name)) {
      this._uiView.showToast(`"${name}" is reserved for a Solid's body frame`, { type: 'warn' })
      return
    }
    // Provenance check for CoordinateFrame (ADR-034 §8.2)
    if (obj instanceof CoordinateFrame && !RoleService.canEdit(obj)) {
      this._uiView.showToast(`This frame was declared by a ${obj.declaredBy}. Switch to that role to edit it.`, { type: 'warn' })
      return
    }
    if (this._ctxCtrl?.renamePlace(id, name)) return
    this._service.renameObject(id, name)
    if (id === this._scene.activeId) this._updateNPanel()
    // ── Record undo snapshot (ADR-022 Phase 4) ────────────────────────────
    const cmd = createRenameCommand(id, oldName, name, this._service)
    this._commandStack.push(cmd)
  }

  /**
   * Toggles N panel visibility (gizmo offset follows via the store
   * subscription). The **only** entry — every path that opens or closes the
   * panel goes through here, so the backdrop cannot fall out of step with it
   * (原則 #1 / ADR-114 D4).
   */
  _toggleNPanel() {
    this._uiView.toggleNPanel()
    this._syncDrawerBackdrop()
    this._updateNPanel()
  }

  /**
   * Closes whichever drawer lies over the 3D view — narrow layout only; on a wide
   * one both panels are docked and stay. The requirements panel stands folded under
   * an open drawer (`floorStance`), so a press that leads to the panel has to clear
   * it, or it lands on a title row (ADR-200 D3).
   */
  closeDrawers() {
    if (!isNarrowViewport()) return
    if (this._outlinerView?.isDrawerOpen) this._outlinerView.closeDrawer()
    if (this._uiView.nPanelVisible) this._toggleNPanel()
    this._syncDrawerBackdrop()
  }

  /**
   * Re-derives the drawer backdrop from **which drawer is open** — the sole
   * writer of `backdropCallback` on the controller side (原則 #4).
   *
   * The backdrop is not an independent piece of state that callers remember to
   * raise and lower; it is a function of the drawers. Deriving it also gives
   * every open drawer a way out that does not depend on the header: tapping the
   * dimmed scene closes whatever is open, however it was opened.
   *
   * Desktop has no drawers (the N panel is a docked panel and the Outliner is
   * permanent), so the backdrop is always absent there.
   */
  _syncDrawerBackdrop() {
    const outlinerOpen = !!this._outlinerView?.isDrawerOpen
    const nPanelOpen   = this._uiView.nPanelVisible
    if (!isNarrowViewport() || (!outlinerOpen && !nPanelOpen)) {
      this._uiView.hideBackdrop()
      return
    }
    // The outliner wins when both are somehow open: it is the one drawn over
    // the wider area, so dismissing it first is what a tap on the dimmed
    // remainder means.
    if (outlinerOpen) {
      this._uiView.showBackdrop(() => {
        this._outlinerView.closeDrawer()
        this._syncDrawerBackdrop()
      })
    } else {
      this._uiView.showBackdrop(() => this._toggleNPanel())
    }
  }

  /**
   * Repositions the world gizmo left of whichever right-edge panels are open.
   * Sole owner of the gizmo right offset — driven by the uiStore subscription
   * registered in the constructor; never call setRightOffset() elsewhere.
   * Desktop only: on mobile the N panel is a drawer.
   *
   * **Two terms, not three (ADR-106 D2).** The `280·[demo.active ∧ inspectorTab]`
   * term is gone because the right-edge 280px slot itself is retired: both the
   * production floor and the tutorial Inspector live at the bottom now. Moving
   * only the production floor would NOT have removed it — the term's source was
   * always the tutorial, and production never appeared in this sum at all, which
   * is exactly why the floor could quietly *cover* the gizmo instead (原則 #26
   * held for the tutorial only).
   */
  _updateGizmoOffset() {
    if (!this._gizmoView) return
    const mobile = isNarrowViewport()
    const s = useUIStore.getState()
    const nPanelOpen = !mobile && s.nPanelVisible                             // 200px
    const offset = 16 + (nPanelOpen ? 200 : 0)
    this._gizmoView.setRightOffset(offset)
    // The projection toggle sits under the gizmo and shares the same edge, so it
    // reads the SAME computation instead of repeating it (原則 #26 — a screen
    // edge is a shared resource; the occupancy offset is computed in one place).
    s.actions.setGizmoRightOffset(offset)
  }

  /** What stands on the screen's edges now, as `EdgeOccupancy` asks it. */
  _edgeOccupancy() {
    const s = useUIStore.getState()
    const floor = floorStance(s, isNarrowViewport())
    return {
      // `EdgeOccupancy` の `isMobile` は**レイアウトの幅**を意味する (ADR-114)。
      // ここは長らく入力の粗さ (`pointer: coarse`) を渡しており、粗いポインタの
      // 広いタブレットで「描かれていないモバイルツールバーの分だけ退く」、狭くした
      // デスクトップ窓で「描かれているのに退かない」が起きていた。
      isMobile:  isNarrowViewport(),
      dockWidth: leftDockWidth({ chosen: s.outlinerWidth, viewport: window.innerWidth }),
      // The operation toolbar is read as its presence, not as the width: a touch
      // grab raises it on a wide layout too (Issue #491).
      toolbar:   toolbarPresence({ narrow: isNarrowViewport(), finePointer: hasFinePointer(), exitRow: s.toolbarExit, floorOpen: floorShowsContents(floor) }),
      floor,
      viewportHeight: window.innerHeight,
    }
  }

  /** May the left panel start something now? Says why not while something else is in progress. */
  _canStartFromPanel() {
    if (this._opState.is(S_OBJECT_IDLE) && !this._placeToolCtrl.hasTool) return true
    this._uiView.showToast('Finish or cancel what you are doing first', { type: 'warn' })
    return false
  }

  /** Called when user clicks a row in the outliner */
  _onOutlinerSelect(id) {
    // During link creation: treat the clicked row as the target entity
    if (this._opState.is(S_LINK_MODE)) {
      if (id !== this._spatialLinkMode.sourceId) {
        this._linkHandler.showTypePicker(window.innerWidth / 2, window.innerHeight / 2, id)
      }
      return  // don't change active selection while in link mode
    }
    // Mode normalisation used to live HERE and only here, which is why
    // selecting from any other window while in Edit Mode behaved differently.
    // It is part of `selectOnly` now, so this window has no procedure of its own
    // left (ADR-099 §2) — and re-clicking the active row is the same call, since
    // the entry is idempotent.
    this._selMgr.selectOnly(id)
  }

  // ── Mobile axis guide ─────────────────────────────────────────────────────

  /**
   * Creates 3D axis guide visuals: a colored line (translate) and a gimbal ring
   * (rotate).  Both are invisible until _showAxisGuide() is called.
   * Called once at construction time.
   */
  _initMobileAxisGuide() {
    const lineGeom = new THREE.BufferGeometry()
    lineGeom.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3))
    const lineMat = new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.85 })
    this._axisGuideLine = new THREE.Line(lineGeom, lineMat)
    this._axisGuideLine.visible = false
    this._axisGuideLine.renderOrder = 999
    this._sceneView.scene.add(this._axisGuideLine)

    const SEG = 64
    const pts = new Float32Array((SEG + 1) * 3)
    for (let i = 0; i <= SEG; i++) {
      const t = (i / SEG) * Math.PI * 2
      pts[i * 3] = Math.cos(t); pts[i * 3 + 1] = Math.sin(t); pts[i * 3 + 2] = 0
    }
    const ringGeom = new THREE.BufferGeometry()
    ringGeom.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    const ringMat = new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.9 })
    this._axisGuideRing = new THREE.Line(ringGeom, ringMat)
    this._axisGuideRing.visible = false
    this._axisGuideRing.renderOrder = 999
    this._sceneView.scene.add(this._axisGuideRing)
  }

  /**
   * @param {'x'|'y'|'z'} axis
   * @param {THREE.Vector3} center
   * @param {'translate'|'rotate'} mode
   */
  _showAxisGuide(axis, center, mode) {
    const COLORS = { x: 0xe05252, y: 0x6ab04c, z: 0x4a9eed }
    const color = COLORS[axis] ?? 0xffffff
    const camDist = center.distanceTo(this._camera.position)
    const r = Math.max(0.5, camDist * 0.25)

    if (mode === 'translate') {
      const dir = axis === 'x' ? new THREE.Vector3(1, 0, 0)
                : axis === 'y' ? new THREE.Vector3(0, 1, 0)
                :                new THREE.Vector3(0, 0, 1)
      const attr = this._axisGuideLine.geometry.attributes.position
      const p0 = center.clone().addScaledVector(dir, -r * 2.5)
      const p1 = center.clone().addScaledVector(dir,  r * 2.5)
      attr.array[0] = p0.x; attr.array[1] = p0.y; attr.array[2] = p0.z
      attr.array[3] = p1.x; attr.array[4] = p1.y; attr.array[5] = p1.z
      attr.needsUpdate = true
      this._axisGuideLine.material.color.setHex(color)
      this._axisGuideLine.visible = true
      this._axisGuideRing.visible = false
    } else {
      this._axisGuideRing.position.copy(center)
      this._axisGuideRing.scale.setScalar(r)
      if (axis === 'x') {
        this._axisGuideRing.rotation.set(0, Math.PI / 2, 0)
      } else if (axis === 'y') {
        this._axisGuideRing.rotation.set(Math.PI / 2, 0, 0)
      } else {
        this._axisGuideRing.rotation.set(0, 0, 0)
      }
      this._axisGuideRing.material.color.setHex(color)
      this._axisGuideRing.visible = true
      this._axisGuideLine.visible = false
    }
  }

  /** Hides all axis guide visuals. */
  _hideAxisGuide() {
    if (this._axisGuideLine) this._axisGuideLine.visible = false
    if (this._axisGuideRing) this._axisGuideRing.visible = false
  }

  // ── Active object switching ────────────────────────────────────────────────
  //
  // `_switchActiveObject(id, select)` is GONE (ADR-099). It was the second entry
  // point to selection — some windows called it after `clearObjectSelection()`
  // and some instead of it, some normalised the mode and some did not, and the
  // one that did the least was the newest one. Every caller now says
  // `this._selMgr.selectOnly(id)`, which is the same procedure by construction.

  /**
   * Tell the Relations section and its picture which entity they are about
   * (ADR-168 S1b): the layout refs of every selected thing the document declares
   * (N selected = the union of their relations). The ref — not the scene id —
   * so the focus survives a re-projection.
   */
  _syncArrangementFocus() {
    const ids = this._objSelected ? [...this._selectedIds] : []
    const refs = ids.map(id => this._ctxService.refForSceneId(id))
    this._arrangementCtrl?.setFocus(refs)
    this._graspCtrl?.endArmCheckUnless(refs)
    // Selecting something else closes the banner (ADR-183). By ref, so the
    // re-selection a document write makes of the same thing does not.
    const subject = this._offerBanner?.subject
    if (subject) {
      const same = ids.length === 1 && (subject.ref ? refs[0] === subject.ref : ids[0] === subject.id)
      if (!same) this._offerBanner.close()
    }
  }

  /**
   * Push the current single-selection's Why provenance to the context overlay
   * (ADR-052 Phase 2). The single authoritative reader of selection state → the
   * controller (PHILOSOPHY #5/#23): a single selected, context-derived entity shows
   * its Why breadcrumb; anything else (multi-select, deselect, non-negotiate) clears
   * it. No-op unless the negotiation overlay is active.
   */
  _syncContextProvenance() {
    if (!this._ctxCtrl?.isNegotiation) return
    const id = (this._objSelected && this._selectedIds.size === 1) ? this._scene.activeId : null
    this._ctxCtrl.showProvenance(id)
  }

  /**
   * Walks the parentId chain from a CoordinateFrame to find the first
   * non-CF ancestor's world centroid (used for parent axes ghost ADR-034 §7).
   * @param {string} frameId
   * @returns {THREE.Vector3|null}
   */
  _geometryAncestorCentroid(frameId) {
    let obj = this._scene.getObject(frameId)
    while (obj instanceof CoordinateFrame) {
      obj = this._scene.getObject(obj.parentId)
    }
    if (!obj) return null
    const corners = obj.corners
    if (!corners || corners.length === 0) return null
    const centroid = new THREE.Vector3()
    for (const c of corners) centroid.add(c)
    centroid.divideScalar(corners.length)
    return centroid
  }

  // ── Mount picking flow (Mobile, ADR-032 Phase H-6) ────────────────────────

  /** Starts mount-picking mode for the given source Annotated* entity (mobile). */
  _startMountPicking(sourceId) {
    if (!this._opState.send('BEGIN_MOUNT_PICKING')) return
    this._mountPicking.sourceId = sourceId
    this._uiView.setStatus(inputWords('PICK_MOUNT_FRAME'))
    this._uiView.setCursor('crosshair')
    this._updateMobileToolbar()
  }

  /** Cancels mount-picking mode and restores normal status. */
  _cancelMountPicking() {
    if (!this._opState.is(S_MOUNT_PICKING)) return
    this._mountPicking.sourceId = null
    this._uiView.setCursor('default')
    this._opState.send('CANCEL')
    this._refreshObjectModeStatus()
    this._updateMobileToolbar()
  }

  /**
   * Refreshes the outliner link-role badges for an entity.
   * Passes separate source/target flags so the outliner can distinguish
   * which role (child/dependent vs parent/reference) the entity plays.
   * @param {string} entityId
   */
  _refreshLinkBadge(entityId) {
    if (!this._outlinerView) return
    const links = this._service.getLinksOf(entityId)
    const asSource = links.some(l => l.sourceId === entityId)
    const asTarget = links.some(l => l.targetId === entityId)
    // What it moves with: the panel nests it there.
    const { placedOn } = this._scene.getObject(entityId) ?? {}
    const poseFrom = [...(placedOn ? [placedOn.frameId] : []), ...links.filter(l => l.sourceId === entityId && inheritsPose(l)).map(l => l.targetId)]
    this._outlinerView.setObjectLinked(entityId, asSource, asTarget, poseFrom)
  }

  /** Tells the left panel the links and the declared supports, which it says in words and as a graph (ADR-205). */
  _publishRowRelations() {
    if (this._rowRelationsPending) return   // a scene loads many things at once: one reading for all
    this._rowRelationsPending = true
    queueMicrotask(() => { this._rowRelationsPending = false; this._readRowRelations() })
  }

  _readRowRelations() {
    const { supports: declared, contested } = this._arrangementCtrl?.supports() ?? NO_RELATIONS
    const supports = this._service.restingPairs()
    const unmet = declared.filter(d => !supports.some(s => s.subject === d.subject && s.of === d.of))
    const links = [...this._scene.links.values()]
      .map(l => ({
        id: l.id, sourceId: l.sourceId, targetId: l.targetId,
        semanticType: l.semanticType, jointType: l.jointType ?? null, posed: inheritsPose(l),
      }))
    this._outlinerView?.setRelations({ links, supports, unmet, contested })
    this._readFlow()
  }

  /** Tells the left panel who moves what from where to where (ADR-248). Written only when it changed. */
  _readFlow() {
    const objects = [...this._scene.objects.values()]
    const endpoints = objects
      .filter(o => !(o instanceof MeasureLine) && !(o instanceof CoordinateFrame && isOriginFrame(o)))
      .filter(o => transferEndpointRefusal(o, { baseFrame: { id: '' } }, objects) === null)
      .map(o => ({ id: o.id, label: o.name || o.id }))
    const flow = { ...flowGraph(objects), endpoints }, signature = JSON.stringify(flow)
    if (signature === this._flowSignature) return
    this._flowSignature = signature
    this._outlinerView?.setFlow(flow)
  }

  /** The operation that is running, as the info bar names it; null = none. */
  _runningNow() {
    switch (this._opState.state) {
      case S_GRAB_ACTIVE: {
        const gh = this._grabHandler
        if (gh.pivotSelectMode) return RUNNING.GRAB_PIVOT
        if (gh.isSuggesting) return RUNNING.GRAB_OFFER
        return gh.axis ? RUNNING.GRAB_ALONG : RUNNING.GRAB
      }
      case S_ROTATE_ACTIVE:   return RUNNING.ROTATE
      case S_FACE_EXTRUDE:    return RUNNING.PULL
      case S_QUICK_DRAG:      return RUNNING.DRAG
      case S_RECT_SELECT:     return RUNNING.RECT
      case S_MEASURE_PLACING: return RUNNING.MEASURE
      case S_LINK_MODE:       return RUNNING.LINK
      case S_FRAME_PLACEMENT: return RUNNING.FRAME
      case S_LOOK_AREA_DRAW:  return RUNNING.LOOK
      case S_MOUNT_PICKING:   return RUNNING.MOUNT
      case S_OBJECT_IDLE:     return this._placeToolCtrl.hasTool ? RUNNING.PLACE : null
      default: throw new Error(`AppController: no info-bar row for "${this._opState.state}"`)
    }
  }

  /** Tells the info bar which keys do something now (#612). Written only when it changed. */
  _readKeysNow() {
    const obj = this._objSelected ? this._activeObj : null
    const now = {
      running: this._runningNow(),
      selected: obj !== null,
      can: {
        grab: gateGrab(obj).enabled, rotate: gateRotate(obj).enabled, edit: gateEdit(obj).enabled,
        delete: gateDelete(obj).enabled, stack: gateStack(obj).enabled,
        duplicate: obj instanceof Solid, snap: obj instanceof Solid,
        pivot: obj instanceof Solid || obj instanceof Profile,
      },
    }
    const signature = JSON.stringify(now)
    if (signature === this._keysNowSignature) return
    this._keysNowSignature = signature
    this._uiView.setKeysNow(now)
  }

  // ─── Event binding ─────────────────────────────────────────────────────────
  _bindEvents() {
    // Store bound references so dispose() can remove them.
    this._handlers = {
      pointermove: e => this._onPointerMove(e),
      pointerdown: e => this._onPointerDown(e),
      pointerup:   e => this._onPointerUp(e),
      pointercancel: e => { if (this._opState.is(S_MEASURE_PLACING)) this._measureHandler.onPointerCancel(e) },
      keydown:     e => this._onKeyDown(e),
      keyup:       e => this._onKeyUp(e),
      // A key released while the window is away (Alt+Tab) never sends keyup —
      // a held Alt would silently keep the face snap off (ADR-185 D1, 原則 #11).
      blur:        () => this._setAltHeld(false),
      // Reloading or closing the page takes everything not saved with it (Issue 610). The
      // browser asks, in its own words, and only when there is something to lose.
      beforeunload: e => { if (this._commandStack.hasWorkAtStake) { e.preventDefault(); e.returnValue = true } },
      wheel:       e => this._onWheel(e),
      contextmenu: e => {
        e.preventDefault()
        if (this._contextMenuSuppressed) { this._contextMenuSuppressed = false; return }
        if (e.target !== this._sceneView.renderer.domElement) return
        // Android sends this for any held finger, also one that is working: measuring holds to see it larger (ADR-220 D7).
        if (!this._opState.is(S_OBJECT_IDLE) || this._placeToolCtrl.hasTool) return
        if (this._scene.selectionMode !== 'object') return
        this._hitTest.updateMouse(e)
        // PHILOSOPHY #22 — resolved in ONE place (ADR-140). This handler used to
        // hold its own copy of the priority chain.
        const result = this._hitTest.resolveClickTarget()
        if (!result) return
        const { obj } = result
        // Right-clicking something already selected keeps the whole selection
        // and only moves the active entity; anything else selects just it.
        if (this._selMgr.has(obj.id)) this._selMgr.activateWithinSelection(obj.id)
        else                          this._selMgr.selectOnly(obj.id)
        this._showLongPressContextMenu(e.clientX, e.clientY, obj)
      },
      dblclick: e => this._onDblClick(e),
    }
    window.addEventListener('pointermove', this._handlers.pointermove)
    window.addEventListener('pointerdown', this._handlers.pointerdown)
    window.addEventListener('pointerup',   this._handlers.pointerup)
    window.addEventListener('pointercancel', this._handlers.pointercancel)
    window.addEventListener('keydown',     this._handlers.keydown)
    window.addEventListener('keyup',       this._handlers.keyup)
    window.addEventListener('blur',        this._handlers.blur)
    window.addEventListener('beforeunload', this._handlers.beforeunload)
    window.addEventListener('wheel',       this._handlers.wheel, { passive: false })
    window.addEventListener('contextmenu', this._handlers.contextmenu)
    window.addEventListener('dblclick',    this._handlers.dblclick)
  }

  /**
   * A signature of the current camera pose. Two taps that straddle an orbit
   * produce different signatures, which is how `_onDblClick` can tell "tapped
   * twice" from "tapped, orbited, tapped" without watching the drag itself.
   * @returns {string}
   */
  _cameraSignature() {
    const cam = this._sceneView.camera
    const tgt = this._sceneView.controls.target
    const r = v => `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`
    return `${r(cam.position)}|${r(tgt)}`
  }

  /** Push one canvas press into the two-slot tap history (ADR-114 D3). */
  _recordTap(e) {
    this._prevTap = this._lastTap
    this._lastTap = { x: e.clientX, y: e.clientY, camera: this._cameraSignature() }
  }

  /**
   * Double-click a scene entity to select and frame it (ADR-068). Object mode
   * only; the flight itself is spawned by `focusSelection`. (Registered handler
   * must stay defined — the "Registered Window Handlers Must Stay Defined"
   * contract.)
   *
   * **The browser's `dblclick` is a candidate, not a decision** (ADR-114 D3).
   * On touch it groups two taps that were meant as two separate selections, and
   * it fires just as happily when the pair straddles an orbit drag. Whether the
   * pair is a deliberate double-tap is decided by the pure `acceptDoubleTap`
   * predicate (原則 #25), fed from what was recorded at each `pointerdown`.
   *
   * Empty-space double-click no longer frames the whole scene when nothing is
   * selected: that was the largest possible camera jump awarded to the least
   * deliberate gesture.
   */
  _onDblClick(e) {
    if (e.target !== this._sceneView.renderer.domElement) return
    if (this._scene.selectionMode !== 'object') return
    // Two quick taps are two things to measure.
    if (this._opState.is(S_MEASURE_PLACING)) return
    this._hitTest.updateMouse(e)
    // The same resolution every other pointer gesture uses (ADR-140). The copy
    // that lived here resolved Solid BEFORE CoordinateFrame and skipped the
    // annotation fallback entirely, so a double-click could land on a different
    // entity than the single click that opened it.
    const hit = this._hitTest.resolveClickTarget()?.obj ?? null

    const verdict = acceptDoubleTap({
      firstTap:  this._prevTap,
      secondTap: { x: e.clientX, y: e.clientY },
      // Both slots must exist to compare; a missing first tap means the pair did
      // not both land on the canvas, so there is nothing to straddle.
      cameraMovedBetween: !!(this._prevTap && this._lastTap
        && this._prevTap.camera !== this._lastTap.camera),
      hitSomething: !!hit,
      hasSelection: this._objSelected,
    })
    if (!verdict.accept) return

    if (hit && hit.id !== this._scene.activeId) this._selMgr.selectOnly(hit.id)
    this.focusSelection()
  }

  /**
   * Window wheel handler. Two consumers, in priority order:
   * 1. Rotate + Ctrl — cycles the angle snap step (RotationHandler.cycleStepSize)
   * 2. Grab + Ctrl — cycles the grid snap size (GrabOperationHandler.cycleGridSize)
   * Everything else falls through to OrbitControls' own wheel zoom — including
   * while the place tool is armed and while the ortho projection is active
   * (ADR-103: the tool consumes only the gestures it truly needs, 原則 #14).
   */
  _onWheel(e) {
    this._finishBootReveal()
    this._finishCameraFlight()
    if (this._opState.is(S_ROTATE_ACTIVE) && this._ctrlHeld) {
      e.preventDefault()
      this._rotateHandler.cycleStepSize(e.deltaY)
      return
    }
    if (this._opState.is(S_GRAB_ACTIVE) && this._ctrlHeld) {
      e.preventDefault()
      this._grabHandler.cycleGridSize(e.deltaY)
    }
  }

  dispose() {
    if (!this._handlers) return
    window.removeEventListener('pointermove', this._handlers.pointermove)
    window.removeEventListener('pointerdown', this._handlers.pointerdown)
    window.removeEventListener('pointerup',   this._handlers.pointerup)
    window.removeEventListener('pointercancel', this._handlers.pointercancel)
    window.removeEventListener('keydown',     this._handlers.keydown)
    window.removeEventListener('keyup',       this._handlers.keyup)
    window.removeEventListener('blur',        this._handlers.blur)
    window.removeEventListener('beforeunload', this._handlers.beforeunload)
    window.removeEventListener('wheel',       this._handlers.wheel)
    window.removeEventListener('contextmenu', this._handlers.contextmenu)
    window.removeEventListener('dblclick',    this._handlers.dblclick)
    this._handlers = null
  }

  /** Snap the boot fly-in (ADR-067) to its final pose — the user always wins. */
  _finishBootReveal() {
    if (!this._bootReveal) return
    this._bootReveal.finish()
    this._bootReveal = null
  }

  /** Snap the focus flight (ADR-068) to its end pose — the user always wins. */
  _finishCameraFlight() {
    if (!this._cameraFlight) return
    this._cameraFlight.finish()
    this._cameraFlight = null
  }

  /**
   * Frame the current selection (or the whole scene if nothing is selected)
   * with a smooth, interruptible camera flight (ADR-068). "Frame the selection"
   * is a distinct entry point from `fitCameraToSphere` ("frame the scene"): it
   * eases to `SceneView.focusPose` via a MotionGovernor transient and does NOT
   * rescale the ground grid (grid scale stays tied to scene radius, #27).
   * Bound to F / Home and to double-clicking an entity.
   */
  focusSelection() {
    const sphere = this._focusSphere()
    if (!sphere) return
    this.flyToSphere(sphere.center, sphere.radius)
  }

  /**
   * Slide the view just enough that a thing selected from a panel is not under that
   * panel or off the screen (#499). Direction and distance stay; a thing already in
   * sight moves nothing.
   * @param {string} id
   */
  bringIntoView(id) {
    const sphere = this._boundingSphereOf([id])
    if (!sphere) return
    const { pose, view, rect } = this._freeView()
    const moved = panIntoRect(sphere.center, pose, view, rect)
    if (moved) this.flyToView(moved)
  }

  /**
   * Make points that belong to no entity visible together with the scene (ADR-206 D4:
   * what a tried value places). All of them in sight already: nothing moves, so
   * typing the next digit does not shake the view (`reframed` says when it does).
   * @param {THREE.Vector3[]} points
   * @param {{near?: boolean, around?: number, under?: {width: number, height: number}|null, farOff?: number}} [how]  near — frame the points alone: they are looked at for a measure (ADR-226);
   *   around — how much around their middle is shown at least, mm;
   *   under — a plate top left they have to stand clear of, px: below it where the view is too narrow for beside;
   *   farOff — as in `reframed`
   */
  bringPointsIntoView(points, { near = false, around = 0, under = null, farOff = undefined } = {}) {
    const { pose, view, rect: free } = this._freeView()
    const rect = !under ? free : free.right - free.left < 2 * under.width ? { ...free, top: free.top + under.height } : { ...free, left: free.left + under.width }
    if (points.length === 0) return
    const box = new THREE.Box3().setFromPoints(points)
    const scene = near ? null : this._boundingSphereOf([...this._scene.objects.keys()])
    if (scene) box.union(new THREE.Sphere(scene.center, scene.radius).getBoundingBox(new THREE.Box3()))
    const { radius, center } = box.getBoundingSphere(new THREE.Sphere())
    const end = reframed(points, { center, radius: Math.max(radius, around, MIN_FRAME_RADIUS) }, pose, view, rect, farOff)
    if (end) this.flyToView({ ...end, ...clipPlanesFor(end.radius, end.dist, this._sceneView.camera.far) })
  }

  /** Show a box that belongs to no entity whole, clear of the panels, and nothing else (ADR-217). */
  frameBox({ min, max }) {
    const { pose, view, rect } = this._freeView()
    const sphere = new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)).getBoundingSphere(new THREE.Sphere())
    const end = sphereIntoRect(sphere.center, Math.max(sphere.radius, MIN_FRAME_RADIUS), pose, view, rect)
    this.flyToView({ ...end, ...clipPlanesFor(end.radius, end.dist, this._sceneView.camera.far) })
  }

  /** Show these points whole from the side the view is on, but from well above: what stands on a thing and how high is read from there (ADR-270). */
  lookDownOn(points, around) {
    if (points.length === 0) return
    const { pose, view, rect } = this._freeView(), { radius, center } = new THREE.Box3().setFromPoints(points).getBoundingSphere(new THREE.Sphere())
    const away = pose.position.clone().sub(pose.target).setZ(0), up = new THREE.Vector3(0, 0, 1)
    if (away.lengthSq() < 1) away.set(1, 0, 0)
    // Square to the sides, what lies behind another is hidden: a little past the corner.
    if (Math.min(Math.abs(away.x), Math.abs(away.y)) < 0.25 * away.length()) away.applyAxisAngle(up, -0.5)
    away.normalize().setZ(0.9)
    const end = sphereIntoRect(center, Math.max(radius, around), { position: pose.target.clone().add(away), target: pose.target, up }, view, rect)
    this.flyToView({ ...end, up, ...clipPlanesFor(end.radius, end.dist, this._sceneView.camera.far) })
  }

  /** The view as it is, to come back to with `flyToView`. */
  currentView() {
    const { camera, controls } = this._sceneView
    return { position: camera.position.clone(), target: controls.target.clone(), up: camera.up.clone(), near: camera.near, far: camera.far }
  }

  /** Turn the view to one face of a box, square to the screen, so that it can be drawn on (ADR-210 D3). */
  faceView(normal, edges, sphere) {
    const { pose, view, rect } = this._freeView()
    const { position, target, up, radius, dist } = facePose(normal, edges, sphere, pose, view, rect)
    const at = p => new THREE.Vector3(p.x, p.y, p.z)
    this.flyToView({ position: at(position), target: at(target), up: at(up), ...clipPlanesFor(radius, dist, this._sceneView.camera.far) })
  }

  /** The part of the screen no panel covers. */
  _freeRect() {
    const s = useUIStore.getState()
    return freeViewRect({ ...this._edgeOccupancy(), rightOffset: s.gizmoRightOffset, drawerOpen: s.outlinerDrawerOpen, viewportWidth: window.innerWidth })
  }

  /** The current pose, the canvas, and the part of it no panel covers, less a small edge. */
  _freeView() {
    const { camera, controls, projection } = this._sceneView
    const free  = this._freeRect()
    const inset = 24   // px: the centre just inside the edge still leaves most of the thing outside
    return {
      rect: { left: free.left + inset, top: free.top + inset, right: free.right - inset, bottom: free.bottom - inset },
      view: { width: window.innerWidth, height: window.innerHeight, fovDeg: camera.fov, ortho: projection === PROJECTION.ORTHOGRAPHIC },
      pose: { position: camera.position, target: controls.target, up: camera.up },
    }
  }

  /**
   * The flight `focusSelection` makes, to any sphere — for a caller that frames
   * something it is about to draw rather than the selection (ADR-195 D2: the
   * jaws of the opening being decided). Same entry, same governor, same rules.
   * @param {THREE.Vector3} center
   * @param {number} radius
   */
  flyToSphere(center, radius) {
    const end = this._sceneView.focusPose(center, radius)
    this._finishBootReveal()   // a deliberate reframe supersedes the boot fly-in
    this._finishCameraFlight() // never stack two flights
    this._cameraFlight = this._motion.spawn(reduced =>
      new CameraFlight(this._sceneView.camera, this._sceneView.controls, end, { reduced }))
  }

  /**
   * Fly the camera to a world-gizmo axis view (ADR-068 sibling of
   * `focusSelection`). The gizmo derives the destination pose; here we apply the
   * discrete orientation change (camera.up + OrbitControls' polar-axis quat —
   * NOT motion, so it applies even under reduced motion, mirroring
   * GizmoView._applyInstant), then ease only the position/target through a
   * `MotionGovernor` transient. This replaces the gizmo's old single-frame
   * teleport that bypassed the whole motion system (the "sudden jump").
   * @param {{position:THREE.Vector3, target:THREE.Vector3, up?:THREE.Vector3, near?:number, far?:number}} pose
   * @param {(() => void)|null} [onDone] additive (ADR-072): fires exactly once
   *   when the flight ends in any way — Map Mode uses it for the terminal
   *   projection swap. Existing callers (gizmo) omit it.
   */
  flyToView({ position, target, up, near, far }, onDone = null) {
    const sv = this._sceneView
    if (up) {
      sv.camera.up.copy(up)
      // Keep OrbitControls' internal spherical frame aligned with the new up so
      // the next orbit drag doesn't gimbal-lock (same sync as the gizmo's
      // instant path; OrbitControls never recomputes this from camera.up).
      sv.controls._quat.setFromUnitVectors(up, new THREE.Vector3(0, 1, 0))
      sv.controls._quatInverse.copy(sv.controls._quat).invert()
    }
    this._finishBootReveal()   // a deliberate view change supersedes the boot fly-in
    this._finishCameraFlight() // never stack two flights
    const end = { position, target, near, far }
    this._cameraFlight = this._motion.spawn(reduced =>
      new CameraFlight(sv.camera, sv.controls, end, { reduced, onDone }))
  }

  /**
   * Bounding sphere to frame: the selected entities if any, else the whole
   * scene. Returns null when there is nothing to frame (empty scene).
   * @returns {{center: THREE.Vector3, radius: number}|null}
   */
  _focusSphere() {
    const ids = (this._objSelected && this._selectedIds.size > 0)
      ? [...this._selectedIds] : [...this._scene.objects.keys()]
    return this._boundingSphereOf(ids)
  }

  /**
   * Bounding sphere of the named entities, or null when they bound nothing.
   * The ONE place scene bounds are measured (§1.1) — shared by the
   * selection-aware `_focusSphere` and the whole-scene `_frameScene`, so
   * "frame the selection" and "frame the scene" can never measure differently.
   * @param {string[]} ids
   */
  _boundingSphereOf(ids) {
    const box = new THREE.Box3()
    for (const id of ids) {
      const obj = this._scene.getObject(id)
      if (obj?.corners?.length > 0) {
        for (const c of obj.corners) box.expandByPoint(c)
      } else if (obj instanceof CoordinateFrame) {
        const at = this._carriedAt.get(obj.id) ?? this._service.worldPoseOf(obj.id)?.position
        if (at) box.expandByPoint(at)
      }
    }
    if (box.isEmpty()) return null
    return {
      center: box.getCenter(new THREE.Vector3()),
      radius: Math.max(box.getSize(new THREE.Vector3()).length() / 2, MIN_FRAME_RADIUS),
    }
  }

  /**
   * Set/clear the pointer-hover affordance on a scene Solid (ADR-068, Tier A).
   * One entity hovered at a time; sole caller of `MeshView.setHovered`. Scoped
   * to Solids (the emissive-bearing bodies) so no polymorphic no-op is owed.
   * @param {object|null} obj the hovered entity, or null to clear
   */
  _setHoveredEntity(obj) {
    const next = obj instanceof Solid ? obj : null
    if (next === this._hoveredEntity) return
    this._hoveredEntity?.meshView?.setHovered?.(false)
    this._hoveredEntity = next
    next?.meshView?.setHovered?.(true)
  }

  _updateNPanel() { this._uiStateMgr.updateNPanel() }

  /**
   * Re-select what was selected before a document edit re-projected the scene
   * (ADR-164 D1). Only entities that came back under the SAME id are restored —
   * one the edit removed or re-created under a new id (ADR-159's adoption) is
   * not guessed at. Through the public verb, so highlight and context follow.
   */
  /**
   * Re-derive the grasp relations once per burst of scene lifecycle events
   * (ADR-164 D2). A re-projection removes and adds every entity; deriving per
   * event would decompile the scene N times for one answer.
   */
  _scheduleRelationRefresh() {
    if (this._relationRefreshPending) return
    this._relationRefreshPending = true
    queueMicrotask(() => {
      this._relationRefreshPending = false
      this._graspCtrl?.refreshGraspTargets()
      this._reassertRelationSelection()
    })
  }

  /**
   * A selected grasp relation borrows its 3-D body from two entities; when they
   * are re-created (re-projection) or one leaves (the relation breaks), the pair
   * must be painted again from the relation's identity — its object ref, which
   * survives both. A relation the document no longer declares cannot stay
   * selected: there is nothing left for its panel to talk about.
   */
  _reassertRelationSelection() {
    const refs = [...(this._selMgr?.relationRefs ?? [])]
    if (refs.length === 0) return
    const ctx = useUIStore.getState().context
    // Declared relations, plus the graspable objects a first declaration can be
    // started on (the relation panel reached by ▸ before anything is declared).
    const alive = new Set([
      ...(ctx.graspRelations?.list ?? []).map(r => r.objectRef),
      ...(ctx.graspTargets?.list ?? []).map(t => t.ref),
    ])
    const kept = refs.filter(r => alive.has(r))
    if (kept.length === 0) { this._selMgr.clearSelection(); return }
    this._selMgr.selectMany(kept.map(relationRef))
  }

  _restoreSelectionAfterProjection() {
    const kept = this._selectionBeforeProjection
    this._selectionBeforeProjection = null
    // Something else was selected while the scene was made again: that is the newer choice (ADR-250 D2).
    const now = this._scene.activeId
    if (now && now !== kept?.activeId && this._scene.getObject(now)) return
    let idByRef = null
    const next = selectionAfterProjection(kept, {
      exists:      (id)  => !!this._scene.getObject(id),
      idForDocRef: (ref) => this._ctxService.sceneIdForRef?.(ref) ?? null,
      // The scene's own inverse reading — read once, only if a ref needs it.
      idForSceneRef: (ref) => {
        if (idByRef === null) {
          let refOf = new Map()
          try { refOf = this._service.decompileToLayoutDsl?.()?.refOf ?? new Map() } catch { /* inexpressible scene: no reading */ }
          idByRef = new Map([...refOf].map(([id, r]) => [r, id]))
        }
        return idByRef.get(ref) ?? null
      },
    })
    if (!next) return
    // Always re-applied, even when the ids still sit in the set: the clear drops
    // the ACTIVE entity (the N panel's subject) while the set can keep its ids.
    this._selMgr.selectMany(next.ids, { activeId: next.activeId })
  }

  /**
   * The selection as identities that survive a re-projection: each id with its
   * layout ref — the document's when it has one, else the one the scene's own
   * inverse reading gives it (the reading ADR-163's adoption names refs by).
   * @param {string[]} ids
   * @param {string|null} activeId
   */
  _selectionIdentity(ids, activeId) {
    let sceneRefOf = null
    const refOf = (id) => {
      const declared = this._ctxService.refForSceneId?.(id) ?? null
      if (declared) return declared
      if (sceneRefOf === null) {
        try { sceneRefOf = this._service.decompileToLayoutDsl?.()?.refOf ?? new Map() } catch { sceneRefOf = new Map() }
      }
      return sceneRefOf.get(id) ?? null
    }
    return { members: ids.map(id => ({ id, ref: refOf(id) })), activeId }
  }

  /**
   * Scene-side housekeeping after ContextService adopts a document (ADR-050 §3.4).
   * A context load is a project-open boundary, not a user edit — it must not
   * appear in undo history (§3.5; same contract as the demo's _start) — and the
   * mm-scale derived scene must be framed (PHILOSOPHY #27).
   * @param {ContextDoc|null} doc — null: a scene file took the place of the document (ADR-242)
   * @param {object|null} compiled — compileContext() output ({ layoutDsl, ... })
   * @param {boolean} [onScreen]  the file also put things on the screen that no layout says (ADR-243)
   */
  _onContextLoaded(doc, compiled, onScreen = false) {
    // A context load frames its own scene — the boot fly-in / focus flight yield.
    this._finishBootReveal()
    this._finishCameraFlight()
    this._commandStack.clear()
    this._refreshUndoRedoState()
    this._selMgr.clearSelection()
    this._graspCtrl?.endSearch()
    if (onScreen) { this._frameScene(); return }
    if (doc === null) return   // a scene file opens under the view as it is

    // A blank / spec-less doc (ADR-051 Entry A) adopts with `compiled: null` —
    // there is no layout to frame, so fall through to the empty-box default fit.
    this._frameLayoutDsl(solidsInWorld(compiled?.layoutDsl))
  }

  /**
   * Frame the perspective camera around the axis-aligned bounds of a Layout DSL
   * (mm-scale derived scenes need explicit framing — PHILOSOPHY #27). Shared by
   * the context load (`_onContextLoaded`) and the Home layout-template load
   * (`_loadLayoutTemplateDsl`) so the framing math has one source (§1.1).
   * Entities placed only by a strategy (no explicit `position`) are bounded by
   * any sibling region vertices; an empty box falls back to the origin fit.
   * @param {object|null|undefined} layoutDsl
   */
  _frameLayoutDsl(layoutDsl) {
    const box = new THREE.Box3()
    for (const e of layoutDsl?.entities ?? []) {
      if (e.position && e.dimensions) {
        const { x, y, z } = e.position
        const d = e.dimensions
        box.expandByPoint(new THREE.Vector3(x - d.x / 2, y - d.y / 2, z - d.z / 2))
        box.expandByPoint(new THREE.Vector3(x + d.x / 2, y + d.y / 2, z + d.z / 2))
      } else if (e.position) {
        box.expandByPoint(new THREE.Vector3(e.position.x, e.position.y, e.position.z))
      }
      if (Array.isArray(e.vertices)) {
        for (const v of e.vertices) box.expandByPoint(new THREE.Vector3(v.x ?? 0, v.y ?? 0, v.z ?? 0))
      }
    }
    if (box.isEmpty()) { this._sceneView.fitCameraToSphere(new THREE.Vector3(), EMPTY_SCENE_RADIUS); return }
    const center = box.getCenter(new THREE.Vector3())
    const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, MIN_FRAME_RADIUS)
    this._sceneView.fitCameraToSphere(center, radius)
  }

  /**
   * Frame the whole live scene — the "frame the scene" entry point for paths
   * that have OBJECTS rather than a Layout DSL (`_frameLayoutDsl` is the DSL
   * sibling; both route through `fitCameraToSphere` as CODE_CONTRACTS "Ground
   * Grid Scales With Scene Radius" requires, so the grid and the clip planes
   * are rescaled with the camera).
   *
   * Exists because BOOT was a framing entry point that never routed through
   * anything (ADR-137): the camera kept `SceneView`'s hard-coded metre-era
   * `(6,-4,3)` pose and `far = 100`, so once ADR-136 made the scene mm the
   * camera sat INSIDE the 100mm starter cube with the far plane 100mm out —
   * the scene held one solid and the screen showed none, and zooming out only
   * shrank it to a dot because the grid never rescaled either.
   *
   * Deliberately NOT a flight: at boot `BootReveal` reads the camera's final
   * pose at spawn time (`start()`, after the constructor), so framing here is
   * what the fly-in lands on. Callers that want easing use `focusSelection`.
   */
  _frameScene(minRadius = 0) {
    // Whole scene, NOT `_focusSphere()`: that one narrows to the selection, and
    // both callers here have just selected one entity. Framing the selection
    // after Add ▸ Robot would fill the screen with the base frame's 50mm floor
    // and leave the arm itself outside the view.
    const sphere = this._boundingSphereOf([...this._scene.objects.keys()])
    if (!sphere) { this._sceneView.fitCameraToSphere(new THREE.Vector3(), Math.max(EMPTY_SCENE_RADIUS, minRadius)); return }
    this._sceneView.fitCameraToSphere(sphere.center, Math.max(sphere.radius, minRadius))
  }

  // ─── Mobile toolbar ────────────────────────────────────────────────────────

  _showLongPressContextMenu(x, y, obj) { this._contextMenuHandler.showLongPressContextMenu(x, y, obj) }
  _promptAddFrame(parentId)            { this._contextMenuHandler.promptAddFrame(parentId) }
  _promptRename(id)                    { this._contextMenuHandler.promptRename(id) }

  _refreshUndoRedoState() { this._uiStateMgr.refreshUndoRedoState() }

  /** Rebuilds the mobile floating toolbar to reflect current app state. */
  _updateMobileToolbar() { this._uiStateMgr.updateMobileToolbar() }

  // ─── Status bar helpers ────────────────────────────────────────────────────

  _refreshObjectModeStatus() { this._uiStateMgr.refreshObjectModeStatus() }

  // ─── Mode management ───────────────────────────────────────────────────────
  setMode(mode) {
    // ImportedMesh, CoordinateFrame, Annotated entities, and SpatialLink have
    // no editable vertex graph — Edit Mode not supported.
    // MeasureLine supports 1D Edit Mode (endpoint drag).
    if (mode === 'edit' && (
      this._activeObj instanceof ImportedMesh ||
      this._activeObj instanceof CoordinateFrame ||
      this._activeObj instanceof AnnotatedLine   ||
      this._activeObj instanceof AnnotatedRegion ||
      this._activeObj instanceof AnnotatedPoint  ||
      this._activeObj instanceof SpatialLink
    )) {
      this._uiView.showToast('Edit Mode is not available for this object type')
      return
    }
    const measured = gateMeasuredLine(this._activeObj)
    if (mode === 'edit' && !measured.enabled) {
      this._uiView.showToast(measured.reason, { type: 'warn' })
      return
    }
    if (mode === 'edit' && isContainer(this._activeObj)) {
      // Its faces are the shell's, not the body's six — resizing a tray means
      // editing outer and inner together, which nothing decides yet (DEF-055).
      this._uiView.showToast(CONTAINER_EDIT_DEFERRED_REASON, { type: 'warn' })
      return
    }
    if (mode === 'edit' && !this._activeObj) {
      this._uiView.showToast('Select an object first')
      return
    }

    // Leaving the plain object-mode pointer surface: drop any hover cue (#4).
    this._setHoveredEntity(null)
    this._offerBanner?.close()   // an offer is about the last move (ADR-183)

    // ── Cancel all in-progress operations ──────────────────────────────────
    if (this._opState.is(S_GRAB_ACTIVE))      this._grabHandler.cancel()
    if (this._opState.is(S_ROTATE_ACTIVE))    this._rotateHandler.cancel()
    if (this._opState.is(S_FACE_EXTRUDE))     this._faceExtrudeHandler.cancel()
    if (this._opState.is(S_FRAME_PLACEMENT))  this._framePlacementHandler.cancel()
    if (this._opState.is(S_LOOK_AREA_DRAW))   this._lookAreaDrawHandler.cancel()
    if (this._opState.is(S_MEASURE_PLACING))  this._measureHandler.close()
    if (this._opState.is(S_MOUNT_PICKING))    this._cancelMountPicking()
    if (this._opState.is(S_QUICK_DRAG)) {
      this._quickDragHandler.cancel(this._quickDragCtx)
      this._grabHandler.endMoveEvidence()
      for (const obj of this._scene.objects.values()) {
        if (obj instanceof Solid) obj.meshView?.setApproachWarmth(0)
      }
      this._opState.send('CANCEL')
      this._service.setLinkDragging(new Set(), false)
      this._service.updateLinkSelectionHighlight(this._selectedIds)
    }
    if (this._opState.is(S_RECT_SELECT)) {
      this._rectSelHandler.cancel(this._rectSelCtx)
      this._opState.send('CANCEL')
    }

    // ── Clear all edit visual state on the current active object ───────────
    if (this._meshView) {
      this._meshView.setFaceHighlight(null, this._corners)
      this._meshView.clearExtrusionDisplay()
      this._meshView.clearSketchRect()
      this._meshView.clearVertexHover()
      this._meshView.clearEdgeHover()
      this._meshView.clearEditSelection()
      this._meshView.setPickable(null)
    }
    this._uiView.clearExtrusionLabel()
    this._hoveredFace   = null
    this._hoveredVertex = null
    this._hoveredEdge   = null
    this._scene.clearEditSelection()

    const sketched = this._scene.editSubstate?.startsWith('2d') ? this._activeObj : null

    // ── Substate reset and mode dispatch ───────────────────────────────────
    this._cleanupEditSubstate()
    this._scene.setSelectionMode(mode)
    this._controls.enabled = true

    // A sketch nobody drew on is nothing: left, its row goes again, with the step that made it (#612).
    if (sketched instanceof Profile && !sketched.sketchRect) this._commandStack.takeBackAdded(sketched)

    if (mode === 'object') {
      // Restore selection state when returning from Edit Mode — the active
      // object is still valid but the selection was dropped on Edit entry.
      if (this._activeObj && !this._objSelected) {
        this._selMgr.selectOnly(this._scene.activeId)
      }
      this._refreshObjectModeStatus()
      this._uiView.updateMode('object')
      this._updateMobileToolbar()
    } else {
      // edit mode — dispatch on entity type
      this._selMgr.clearSelection()
      if (this._activeObj instanceof Profile) {
        this._enterEditMode2D()
      } else if (this._activeObj instanceof MeasureLine) {
        this._enterEditMode1D()
      } else {
        this._enterEditMode3D()
      }
    }

    // Onboarding tour: the committed mode is a tour fact (ADR-065 Phase 6).
    this._updateTour()
  }

  _cleanupEditSubstate() {
    this._scene.setEditSubstate(null)
    this._extrudePhase.hasInput = false
    this._extrudePhase.inputStr = ''
    this._extrudePhase.height = 0
    // Cancel any in-progress 2D sketch draw (restores controls, clears p1/p2)
    if (this._editOpState.is(EO_2D_SKETCH_DRAW)) {
      this._sketchDrawHandler.cancel(this._editCtx)
      this._editOpState.send('CANCEL')
    }
    // Cancel any in-progress endpoint drag (restores original positions)
    if (this._editOpState.is(EO_1D_DRAG)) {
      this._endpointDragHandler.cancel(this._editCtx)
      this._editOpState.send('CANCEL')
    }
    this._hoveredEndpointIndex = null
    if (this._meshView) this._meshView.clearEndpointHover?.()
  }

  /** A drawn rectangle takes the width or depth that was typed (Issue 621). Its middle stays, as a box's does. */
  _typeSketchSize(/** @type {'x'|'y'} */ axis, /** @type {number} */ size) {
    const sketch = this._activeObj, rect = sketch.sketchRect
    if (!rect || Math.abs(rect.p2[axis] - rect.p1[axis]) === size) return
    const was = { p1: rect.p1.clone(), p2: rect.p2.clone() }, now = { p1: rect.p1.clone(), p2: rect.p2.clone() }
    const middle = (was.p1[axis] + was.p2[axis]) / 2, side = Math.sign(was.p2[axis] - was.p1[axis]) || 1
    now.p1[axis] = middle - side * size / 2
    now.p2[axis] = middle + side * size / 2
    const put = ({ p1, p2 }) => {
      sketch.setRect(p1, p2)
      sketch.meshView.showSketchRect(p1, p2)
      if (this._activeObj === sketch && this._scene.selectionMode === 'edit') {
        this._sketch.p1 = p1.clone()
        this._sketch.p2 = p2.clone()
        if (this._scene.editSubstate === '2d-extrude') this._applyExtrudePreview()
      }
      this._updateNPanel()
    }
    put(now)
    this._commandStack.push({ label: 'Size', execute: () => put(now), undo: () => put(was) })
  }

  _enterEditMode2D() {
    this._scene.setEditSubstate('2d-sketch')
    this._uiView.setStatus('')
    this._uiView.updateMode('edit', '2d')
    // Restore existing sketch rect if any
    const obj = this._activeObj
    if (obj?.sketchRect) {
      this._sketch.p1 = obj.sketchRect.p1.clone()
      this._sketch.p2 = obj.sketchRect.p2.clone()
      this._meshView.showSketchRect(this._sketch.p1, this._sketch.p2)
      this._uiView.setStatusRich([
        { text: 'Sketch', bold: true, color: '#4fc3f7' },
        { text: inputWords('SKETCH_REDRAW'), color: COLOR.textSecondary },
      ])
    } else {
      // No rect on this Profile — clear any stale p1/p2 left by a previous
      // sketch session (kept across confirm for _enterExtrudePhase), otherwise
      // the Extrude gate would open for a rectangle this Profile never drew.
      this._sketch.p1 = null
      this._sketch.p2 = null
      this._uiView.setStatusRich([
        { text: 'Sketch', bold: true, color: '#4fc3f7' },
        { text: inputWords('SKETCH_DRAW'), color: COLOR.textSecondary },
      ])
    }
    this._updateMobileToolbar()
  }

  _enterEditMode3D() {
    this._scene.setEditSubstate('3d')
    this._editSelectMode = 'face'
    this._meshView?.setPickable('face')
    this._uiView.updateMode('edit', '3d')
    this._editSelHandler.refreshStatus()
    this._updateMobileToolbar()
  }

  _enterEditMode1D() {
    this._scene.setEditSubstate('1d')
    this._hoveredEndpointIndex = null
    this._uiView.updateMode('edit', '1d')
    this._refreshEditMode1DStatus()
    this._updateMobileToolbar()
  }

  _refreshEditMode1DStatus() { this._uiStateMgr.refreshEditMode1DStatus() }

  _enterExtrudePhase() {
    if (!this._sketch.p1 || !this._sketch.p2) return
    this._scene.setEditSubstate('2d-extrude')
    this._extrudePhase.height = 1
    this._extrudePhase.inputStr = ''
    this._extrudePhase.hasInput = false

    this._anchorExtrudeDrag()

    // Show cuboid mesh for preview
    if (this._meshView) this._meshView.setVisible(true)
    this._applyExtrudePreview()
    this._uiView.updateMode('edit', '2d-extrude')
    this._updateExtrudePhaseStatus()
    this._updateMobileToolbar()
    if (!hasFinePointer()) this._controls.enabled = false
  }

  /**
   * Starts a height drag from where the pointer is now and from the height drawn
   * now, so nothing jumps when the drag begins. Called on entry (a mouse is
   * already there) and on every press: a finger has no position until it lands,
   * and lands somewhere else each time.
   */
  _anchorExtrudeDrag() {
    // Drag plane at sketch center, with horizontal normal (allows Z variation on mouse move)
    const p1 = this._sketch.p1, p2 = this._sketch.p2
    const sketchCenter = new THREE.Vector3((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, 0)
    const camDir = new THREE.Vector3()
    this._camera.getWorldDirection(camDir)
    camDir.z = 0
    if (camDir.lengthSq() < 0.001) camDir.set(1, 0, 0)
    camDir.normalize()
    this._extrudePhase.dragPlane.setFromNormalAndCoplanarPoint(camDir, sketchCenter)

    this._raycaster.setFromCamera(this._mouse, this._camera)
    const pt = new THREE.Vector3()
    if (this._raycaster.ray.intersectPlane(this._extrudePhase.dragPlane, pt)) {
      this._extrudePhase.startPoint.copy(pt)
    } else {
      this._extrudePhase.startPoint.copy(sketchCenter)
    }
    // The allowed height, not the asked one: a drag that ended under the floor
    // is continued from the floor, where the shape is drawn.
    this._extrudePhase.startHeight = this._allowedExtrudeHeight()
  }

  /**
   * The sketch-extrude height to draw and to make: what the gesture / input asks
   * for, after the floor (ADR-169 — a downward extrusion stops at Z=0). Preview
   * and confirm both read this one place, so what is drawn is what is made.
   */
  _allowedExtrudeHeight() {
    return this._service.allowedProfileHeight(this._requestedExtrudeHeight())
  }

  /** The height the gesture / typed input asks for, before the floor. */
  _requestedExtrudeHeight() {
    const parsed = parseFloat(this._extrudePhase.inputStr)
    return this._extrudePhase.hasInput
      ? (isNaN(parsed) ? 0 : parsed)
      : this._extrudePhase.height
  }

  _applyExtrudePreview() {
    const height = this._allowedExtrudeHeight()
    const corners = buildCuboidFromRect(this._sketch.p1, this._sketch.p2, height)
    this._meshView.updateGeometry(corners)
    this._meshView.showSketchRect(this._sketch.p1, this._sketch.p2)

    // Show extrusion label
    const labelPos = new THREE.Vector3(
      (this._sketch.p1.x + this._sketch.p2.x) / 2,
      (this._sketch.p1.y + this._sketch.p2.y) / 2,
      height / 2,
    )
    const screen = projectToScreen(labelPos, this._camera)
    this._uiView.setExtrusionLabel(`H ${Math.abs(height).toFixed(3)}`, screen.x, screen.y)
  }

  _confirmExtrudePhase() {
    const height = this._allowedExtrudeHeight()
    if (Math.abs(height) < 0.001) {
      // The floor turned a real request into nothing (ADR-169): say so, never a
      // silent no-op (PHILOSOPHY #11). Back to the sketch, so it can be redone.
      if (Math.abs(this._requestedExtrudeHeight()) >= 0.001) {
        this._uiView.showToast('Stopped at ground level — extrude upward, or place below grade with G then S', { type: 'warn' })
      }
      this._cancelExtrudePhase()
      return
    }

    // Capture Profile ref before the swap for undo (ADR-022 Phase 2)
    const profileRef = this._scene.getObject(this._scene.activeId)

    const cuboid = this._service.extrudeProfile(this._scene.activeId, height)
    if (!cuboid) return

    // ── Record undo snapshot ──────────────────────────────────────────────
    const cmd = createExtrudeSketchCommand(
      profileRef, height, this._service,
      (id) => { this._selMgr.selectOnly(id) },
    )
    this._commandStack.push(cmd)

    // Synchronous JS rebuild for immediate display (ADR-027: real-time path).
    this._meshView.updateGeometry(cuboid.corners)
    this._meshView.setVisible(true)
    this._meshView.clearSketchRect()
    this._uiView.clearExtrusionLabel()

    // Drawn once, by the same path as every box. A second drawing used to come from the
    // general-polygon engine, whose faces are in another order, and the pick reads the face
    // from that order: the top answered as a side and the wrong one was pulled (Issue 607).

    this._uiView.setStatusRich([
      { text: 'Extruded', color: '#6ab04c' },
      { text: 'Edit Mode · 3D', bold: true, color: '#e8e8e8' },
    ])
    this._controls.enabled = true
    this._cleanupEditSubstate()
    this._enterEditMode3D()
  }

  _cancelExtrudePhase() {
    // Return to sketch phase
    this._uiView.clearExtrusionLabel()
    if (this._meshView) {
      this._meshView.setVisible(false)
      this._meshView.clearSketchRect()
    }
    this._extrudePhase.hasInput = false
    this._extrudePhase.inputStr = ''
    this._extrudePhase.height = 0
    this._controls.enabled = true
    this._enterEditMode2D()
  }

  _updateExtrudePhaseStatus() { this._uiStateMgr.updateExtrudePhaseStatus() }

  // ─── Rectangle selection helpers ──────────────────────────────────────────

  /** Creates the CSS overlay <div> used to draw the selection rectangle. */
  _createRectSelEl() {
    const el = document.createElement('div')
    Object.assign(el.style, {
      position:       'fixed',
      pointerEvents:  'none',
      display:        'none',
      zIndex:         '50',
      boxSizing:      'border-box',
    })
    document.body.appendChild(el)
    return el
  }

  /**
   * Selects all entities reachable from the active object via fixed-joint SpatialLinks.
   * BFS traversal through jointType === 'fixed' edges (Semantic Select / assembly select).
   * Keyboard: Shift+S  Mobile: long-press context menu "Select Assembly"
   */
  _selectAssembly() {
    if (!this._objSelected || !this._activeObj) return
    if (this._activeObj instanceof SpatialLink) return

    const startId = this._activeObj.id
    const assemblyIds = this._service.getConnectedAssembly(startId)

    if (assemblyIds.size <= 1) {
      this._uiView.showToast('No fixed-linked parts found', { type: 'warn' })
      return
    }

    // The N-selection verb. The per-entity loop this replaces claimed frame
    // context once per member and each claim REPLACED the previous one, so
    // selecting an assembly showed only the last member's frames — the union is
    // computed in one place now (ADR-099 §3).
    this._selMgr.selectMany(assemblyIds, { activeId: startId })
    this._uiView.showToast(`${assemblyIds.size} objects selected`)
  }

  // ─── Pointer events (mouse + touch + stylus) ──────────────────────────────
  _onPointerMove(e) {
    // Cancel long-press grab if the finger moved more than 8 px
    if (this._longPress.timer !== null && e.pointerId === this._longPress.pointerId) {
      const dx = e.clientX - this._longPress.startX
      const dy = e.clientY - this._longPress.startY
      if (dx * dx + dy * dy > 64) {
        clearTimeout(this._longPress.timer)
        this._longPress.timer = null
        this._longPress.pointerId = null
      }
    }

    // During a drag, only process the pointer that started it. A 2nd finger now
    // reaches OrbitControls (pinch) instead of a mode-local pinch tracker —
    // ADR-103 removed the map's private multi-touch handling.
    if (this._activeDragPointerId !== null && e.pointerId !== this._activeDragPointerId) return
    this._hitTest.updateMouse(e)

    // ── Context DSL region authoring (ADR-049 Phase 3): live handle drag ─────
    if (this._demoCtrl.isAuthoring && this._demoCtrl.onAuthorPointerMove(e)) return
    if (this._ctxCtrl.isAuthoring && this._ctxCtrl.onAuthorPointerMove(e)) return

    if (this._opState.is(S_ROTATE_ACTIVE)) {
      this._rotateHandler.apply()
      this._updateNPanel()
      return
    }

    if (this._opState.is(S_GRAB_ACTIVE)) {
      const gs = this._grabHandler.state
      if (this._grabHandler.pivotSelectMode) {
        this._grabHandler.updatePivotHover()
        return
      }
      this._grabHandler.apply()
      if (gs.autoSnap) {
        const mx = (this._mouse.x + 1) / 2 * innerWidth
        const my = (-this._mouse.y + 1) / 2 * innerHeight
        this._meshView.showSnapCandidates(filterNearbySnapTargets(gs.snapTargets, this._camera))
        if (gs.snapping && gs.snappedTarget) {
          this._meshView.clearSnapNearest()
          this._meshView.showSnapLocked(
            gs.snappedTarget.position,
            gs.snappedTarget.type,
            gs.pivot,
          )
        } else {
          this._meshView.clearSnapLocked()
          const nearest = findNearestSnapCandidate(gs.snapTargets, mx, my, this._camera)
          if (nearest) this._meshView.showSnapNearest(nearest.position, nearest.type)
          else         this._meshView.clearSnapNearest()
        }
      } else {
        this._meshView.clearSnapDisplay()
      }
      this._grabHandler.updateStatus()
      this._updateNPanel()
      return
    }

    // ── Frame placement pick sub-mode hover (ADR-034 §6) ─────────────────
    if (this._opState.is(S_FRAME_PLACEMENT) && e.pointerType !== 'touch') {
      this._framePlacementHandler.updateCursorGhost()
      return
    }

    if (this._opState.is(S_LOOK_AREA_DRAW)) { this._lookAreaDrawHandler.onPointerMove(e); return }

    // ── Place tool: drawing hover (no-op when no tool is armed) ──────────
    if (this._placeToolCtrl.onPointerMove(e)) return

    // ── Measure placement hover ───────────────────────────────────────────
    if (this._opState.is(S_MEASURE_PLACING)) { this._measureHandler.onPointerMove(e); return }

    if (this._scene.selectionMode === 'object') {
      if (this._opState.is(S_RECT_SELECT)) {
        this._rectSelHandler.onPointerMove(this._rectSelCtx, e)
        return
      }
      if (this._opState.is(S_QUICK_DRAG)) {
        this._quickDragHandler.onPointerMove(this._quickDragCtx, e)
        this._updateNPanel()
        return
      }
      // What a click HERE would select — the same resolution the click itself
      // uses (ADR-140), so the cursor cannot promise a selection the click will
      // not make. The copy that lived here asked three of the four hit tests and
      // left out CoordinateFrame, so hovering a frame gizmo showed the default
      // cursor while clicking it selected the frame.
      const target = this._hitTest.resolveClickTarget()
      // Hover affordance (ADR-068, Tier A) — desktop pointers only; touch has
      // no hover (PHILOSOPHY #13), so a coarse pointer never warms a body.
      // Only a SOLID warms: the warm material is a Solid-mesh affordance, and a
      // frame or skeleton winning the click means no body is the target.
      const hoverBody = target?.kind === CLICK_TARGET_KIND.SOLID ? target.obj : null
      if (e.pointerType !== 'touch') this._setHoveredEntity(hoverBody)
      this._uiView.setCursor(target ? 'pointer' : 'default')
      return
    }

    // ── Edit mode · 2D sketch ─────────────────────────────────────────────
    if (this._scene.editSubstate === '2d-sketch') {
      if (this._editOpState.is(EO_2D_SKETCH_DRAW)) {
        this._sketchDrawHandler.onPointerMove(this._editCtx)
      }
      return
    }

    // ── Edit mode · 2D extrude ────────────────────────────────────────────
    if (this._scene.editSubstate === '2d-extrude') {
      if (!this._extrudePhase.hasInput) {
        const pt = new THREE.Vector3()
        this._raycaster.setFromCamera(this._mouse, this._camera)
        if (this._raycaster.ray.intersectPlane(this._extrudePhase.dragPlane, pt)) {
          this._extrudePhase.height = this._extrudePhase.startHeight + pt.z - this._extrudePhase.startPoint.z
        }
      }
      this._applyExtrudePreview()
      this._updateExtrudePhaseStatus()
      return
    }

    // ── Endpoint drag (1D Edit Mode) ─────────────────────────────────────
    if (this._editOpState.is(EO_1D_DRAG)) {
      this._endpointDragHandler.onPointerMove(this._editCtx)
      return
    }

    // ── 1D Edit Mode: endpoint hover detection ────────────────────────────
    if (this._scene.editSubstate === '1d') {
      const mx = (this._mouse.x + 1) / 2 * innerWidth
      const my = (-this._mouse.y + 1) / 2 * innerHeight
      const v   = this._editSelHandler.findNearestVertex(mx, my, 20)
      const idx = v ? this._activeObj.vertices.indexOf(v) : null
      if (idx !== this._hoveredEndpointIndex) {
        this._meshView.clearEndpointHover()
        this._hoveredEndpointIndex = idx
        if (idx !== null) {
          this._meshView.setEndpointHover(idx)
          this._uiView.setStatusRich([
            { text: `Endpoint ${idx + 1}`, bold: true, color: '#69f0ae' },
            { text: 'Drag to reposition', color: '#555' },
          ])
          this._uiView.setCursor('pointer')
        } else {
          this._refreshEditMode1DStatus()
          this._uiView.setCursor('default')
        }
      }
      return
    }

    // ── Face extrude mode (E key) ─────────────────────────────────────────
    if (this._opState.is(S_FACE_EXTRUDE)) {
      if (this._faceExtrude.hasInput) return
      this._raycaster.setFromCamera(this._mouse, this._camera)
      const pt = new THREE.Vector3()
      if (!this._raycaster.ray.intersectPlane(this._faceExtrude.dragPlane, pt)) return
      const rawDist = pt.clone().sub(this._faceExtrude.startPoint).dot(this._faceExtrude.normal)
      this._faceExtrude.dist = this._faceExtrudeHandler.trySnap(rawDist)
      this._faceExtrudeHandler.applyPreview()
      // snap visuals
      const fe = this._faceExtrude
      const mx = (this._mouse.x + 1) / 2 * innerWidth
      const my = (-this._mouse.y + 1) / 2 * innerHeight
      this._meshView.showSnapCandidates(filterNearbySnapTargets(fe.snapTargets, this._camera))
      if (fe.snapping && fe.snappedTarget) {
        this._meshView.clearSnapNearest()
        const faceCenterAfter = fe.savedCorners
          .reduce((a, c) => a.add(c), new THREE.Vector3())
          .divideScalar(fe.savedCorners.length)
          .addScaledVector(fe.normal, fe.dist)
        this._meshView.showSnapLocked(fe.snappedTarget.position, fe.snappedTarget.type, faceCenterAfter)
      } else {
        this._meshView.clearSnapLocked()
        const nearest = findNearestSnapCandidate(fe.snapTargets, mx, my, this._camera)
        if (nearest) this._meshView.showSnapNearest(nearest.position, nearest.type)
        else         this._meshView.clearSnapNearest()
      }
      this._faceExtrudeHandler.updateStatus()
      return
    }

    // ── Hover detection per sub-element mode ──────────────────────────────
    if (this._editSelectMode === 'face') {
      const hit  = this._hitTest.hitFace()
      const face = hit?.face ?? null
      if (face !== this._hoveredFace) {
        this._hoveredFace = face
        this._meshView.setFaceHighlight(face?.index ?? null, this._corners)
        if (face) {
          const hasSel = [...this._scene.editSelection].some(x => x instanceof Face)
          this._uiView.setStatusRich([
            { text: 'Face', color: '#888' },
            { text: face.name, color: '#e8e8e8' },
            { text: inputWords(hasSel ? 'FACE_SELECTED' : 'PICK_ELEMENT'), color: COLOR.textSecondary },
          ])
        } else {
          this._editSelHandler.refreshStatus()
        }
        this._uiView.setCursor(face ? 'pointer' : 'default')
      }
      return
    }

    const mx = (this._mouse.x + 1) / 2 * innerWidth
    const my = (-this._mouse.y + 1) / 2 * innerHeight

    if (this._editSelectMode === 'vertex') {
      const v = this._editSelHandler.findNearestVertex(mx, my)
      if (v !== this._hoveredVertex) {
        this._hoveredVertex = v
        if (v) {
          this._meshView.showVertexHover(v)
          this._uiView.setStatusRich([
            { text: 'Vertex', bold: true, color: '#69f0ae' },
            { text: inputWords('PICK_ELEMENT'), color: COLOR.textSecondary },
          ])
          this._uiView.setCursor('pointer')
        } else {
          this._meshView.clearVertexHover()
          this._editSelHandler.refreshStatus()
          this._uiView.setCursor('default')
        }
      }
      return
    }

    if (this._editSelectMode === 'edge') {
      const e = this._editSelHandler.findNearestEdge(mx, my)
      if (e !== this._hoveredEdge) {
        this._hoveredEdge = e
        if (e) {
          this._meshView.showEdgeHover(e)
          this._uiView.setStatusRich([
            { text: 'Edge', bold: true, color: '#ffd740' },
            { text: inputWords('PICK_ELEMENT'), color: COLOR.textSecondary },
          ])
          this._uiView.setCursor('pointer')
        } else {
          this._meshView.clearEdgeHover()
          this._editSelHandler.refreshStatus()
          this._uiView.setCursor('default')
        }
      }
    }
  }

  _onPointerDown(e) {
    // Ignore secondary touches while an edit drag is already active
    if (this._activeDragPointerId !== null && e.pointerType === 'touch') {
      // Second finger while rect selection is active: cancel rect sel so
      // OrbitControls can handle the two-finger orbit/dolly gesture.
      if (this._opState.is(S_RECT_SELECT)) {
        this._rectSelHandler.cancel(this._rectSelCtx)
        this._opState.send('CANCEL')
        this._activeDragPointerId = null
      }
      return
    }

    // Only process events that target the canvas. Toolbar button taps are
    // handled by the buttons' own click listeners, not via pointer events.
    // Without this guard, button taps trigger _handleEditClick which clears
    // face selection before the button's click handler fires (e.g. Extrude).
    if (e.target !== this._sceneView.renderer.domElement) return

    // A number still being typed is about what is selected NOW: take it before this press
    // selects something else (the browser moves the focus only after this handler).
    if (takesTyping(document.activeElement)) document.activeElement.blur()

    // The first canvas interaction pre-empts the boot fly-in (ADR-067) and any
    // in-flight focus flight (ADR-068) so the camera is settled BEFORE any
    // hit-test below reads it.
    this._finishBootReveal()
    this._finishCameraFlight()

    // Update _mouse from the event immediately after the canvas guard.
    // On touch devices pointermove does not fire before the first pointerdown,
    // so _mouse would otherwise hold a stale (or zero) position. Every
    // subsequent handler that calls _mapPickPoint() / _raycaster depends on
    // an up-to-date _mouse — calling _updateMouse here covers all of them.
    this._hitTest.updateMouse(e)

    // Record this tap for the double-tap predicate (ADR-114 D3). Every canvas
    // press is a candidate, and it must be recorded BEFORE the mode branches
    // below return — a tap that started a grab is still the first half of a
    // pair as far as the browser's dblclick synthesis is concerned.
    this._recordTap(e)

    // ── Context DSL region authoring (ADR-049 Phase 3): drag handles ─────────
    if (this._demoCtrl.isAuthoring && this._demoCtrl.onAuthorPointerDown(e)) return
    if (this._ctxCtrl.isAuthoring && this._ctxCtrl.onAuthorPointerDown(e)) return

    // Suppress contextmenu-triggered menu when right-click is a cancel (ADR-006)
    this._contextMenuSuppressed = e.button === 2 && (
      this._opState.is(S_ROTATE_ACTIVE) || this._opState.is(S_MOUNT_PICKING) ||
      this._opState.is(S_LINK_MODE) || this._opState.is(S_GRAB_ACTIVE) ||
      this._opState.is(S_FACE_EXTRUDE) || this._placeToolCtrl.hasTool || this._opState.is(S_MEASURE_PLACING) ||
      this._opState.is(S_FRAME_PLACEMENT) || this._opState.is(S_LOOK_AREA_DRAW)
    )

    // ── Frame placement pick sub-mode (ADR-034 §6) ────────────────────────
    if (this._opState.is(S_FRAME_PLACEMENT)) {
      if (e.button === 2) { this._framePlacementHandler.cancel(); return }
      if (e.button === 0 || e.pointerType === 'touch') {
        const pt = this._framePlacementHandler.pickPoint()
        if (pt) {
          this._framePlacementHandler.confirm(pt)
        } else {
          this._framePlacementHandler.cancel()
        }
        return
      }
      return
    }

    if (this._opState.is(S_LOOK_AREA_DRAW)) { this._lookAreaDrawHandler.onPointerDown(e); return }
    // A place in a drawn box (ADR-270) is over the things: the press is the place's, and a drag still turns the view.
    if (this._opState.is(S_OBJECT_IDLE) && this._ctxCtrl.onBoxPointerDown(e)) return

    if (this._opState.is(S_ROTATE_ACTIVE)) {
      if (e.pointerType === 'touch') {
        // Mobile: drag rotates the object; confirmation is via the toolbar button.
        // Re-snapshot segmentStart* so each new drag segment starts from current state.
        const obj = this._activeObj
        const s = this._rotateHandler.state
        if (isTurnable(obj)) {
          // Re-snapshot segment-start triple for new drag segment (ADR-040)
          s.segStartOrientation = obj.orientation.clone()
          s.segStartPos         = obj._position.clone()
          s.segStartPivot       = obj._position.clone()
        } else if (obj instanceof CoordinateFrame) {
          s.segmentStartRot.copy(obj.rotation)
        }
        s.needsStartAngle     = true
        this._activeDragPointerId = e.pointerId
        return
      }
      if (e.button === 0) { this._rotateHandler.confirm(); return }
      if (e.button === 2) { this._rotateHandler.cancel();  return }
      return
    }

    // ── Mount target selection (ADR-032 Phase H-6, Mobile) ────────────────
    if (this._opState.is(S_MOUNT_PICKING)) {
      if (e.button === 2 || e.pointerType === 'touch') {
        // Right-click or empty-tap cancels
        const hit = this._hitTest.hitAnyEntityForLink()
        if (hit) {
          const hitObj = this._scene.getObject(hit.obj.id)
          if (hitObj instanceof CoordinateFrame) {
            this._linkHandler.confirmMount(this._mountPicking.sourceId, hit.obj.id)
          } else if (hitObj instanceof Solid) {
            this._uiView.showToast('Add a frame to this object first', { type: 'warn' })
          } else {
            this._cancelMountPicking()
          }
        } else {
          this._cancelMountPicking()
        }
        return
      }
      if (e.button === 0) {
        const hit = this._hitTest.hitAnyEntityForLink()
        if (hit) {
          const hitObj = this._scene.getObject(hit.obj.id)
          if (hitObj instanceof CoordinateFrame) {
            this._linkHandler.confirmMount(this._mountPicking.sourceId, hit.obj.id)
          } else if (hitObj instanceof Solid) {
            this._uiView.showToast('Add a frame to this object first', { type: 'warn' })
          } else {
            this._cancelMountPicking()
          }
        } else {
          this._cancelMountPicking()
        }
        return
      }
      return
    }

    // ── SpatialLink target selection (ADR-030 Phase 4) ─────────────────────
    if (this._opState.is(S_LINK_MODE)) {
      if (e.button === 2) { this._linkHandler.cancel(); return }
      if (e.button === 0) {
        const hit = this._hitTest.hitAnyEntityForLink()
        if (hit) {
          this._linkHandler.showTypePicker(e.clientX, e.clientY, hit.obj.id)
        } else {
          this._linkHandler.cancel()
        }
        return
      }
      return
    }

    if (this._opState.is(S_GRAB_ACTIVE)) {
      if (this._grabHandler.pivotSelectMode) {
        if (e.button === 0) { this._confirmPivotSelect(); return }
        if (e.button === 2) { this._grabHandler.cancelPivotSelect();  return }
        return
      }
      if (e.button === 0) {
        if (e.pointerType === 'touch') {
          // On touch: checkpoint the current position as the start of a new drag
          // segment, then track the pointer. Grab stays active until Confirm is pressed.
          const gs = this._grabHandler.state
          gs.segmentStartCorners = new Map()
          gs.segmentStartPositions = new Map()
          for (const id of gs.movingIds) {
            const selObj = this._scene.getObject(id)
            if (selObj) {
              gs.segmentStartCorners.set(id, _grabHandlesOf(selObj).map(c => c.clone()))
              if (selObj instanceof Solid) gs.segmentStartPositions.set(id, selObj._position.clone())
            }
          }
          gs.startCorners = this._corners.map(c => c.clone())
          const grabCenter = (this._activeObj instanceof CoordinateFrame)
            ? (this._service.worldPoseOf(this._activeObj.id)?.position?.clone() ?? getCentroid(this._corners))
            : (this._activeObj instanceof Solid ? new THREE.Vector3().copy(middleOfBody(this._activeObj._position, this._activeObj)) : getCentroid(this._corners))
          gs.centroid.copy(grabCenter)
          gs.pivot.copy(grabCenter)
          gs.lastDelta.set(0, 0, 0)
          // Touch re-grab was a FOURTH drag-plane implementation, and the only
          // one with no entity branch at all — on touch even a mounted
          // annotation lost its host plane the moment the finger came back down.
          // Found by the entry census, not by reading (ADR-097 §Decision 5).
          gs.dragPlane.setFromNormalAndCoplanarPoint(
            resolveDragPlaneNormal(this._activeObj, {
              camera: this._camera, scene: this._scene, service: this._service,
            }),
            grabCenter,
          )
          this._raycaster.setFromCamera(this._mouse, this._camera)
          const _segPt = new THREE.Vector3()
          if (this._raycaster.ray.intersectPlane(gs.dragPlane, _segPt)) {
            gs.startPoint.copy(_segPt)
          } else {
            gs.startPoint.copy(grabCenter)
          }
          gs.startMouse.copy(this._mouse)
          this._activeDragPointerId = e.pointerId
          return
        }
        this._grabHandler.confirm()
        return
      }
      if (e.button === 2) { this._grabHandler.cancel();  return }
      return
    }

    if (this._opState.is(S_FACE_EXTRUDE)) {
      if (e.button === 0) {
        // Don't confirm immediately — let pointermove update the distance,
        // then confirm on pointerup. This allows touch-drag to set distance.
        this._activeDragPointerId = e.pointerId
        this._faceTapAt = { x: e.clientX, y: e.clientY }
        if (!hasFinePointer()) this._faceExtrudeHandler.resume()
        return
      }
      if (e.button === 2) { this._faceExtrudeHandler.cancel(); return }
      return
    }

    // ── Place tool: drawing clicks (no-op when no tool is armed) ─────────
    if (this._placeToolCtrl.onPointerDown(e)) return

    // ── Measure placement clicks ──────────────────────────────────────────
    if (this._opState.is(S_MEASURE_PLACING)) { this._measureHandler.onPointerDown(e); return }

    if (e.button !== 0) return

    // ── 2D extrude height drag ────────────────────────────────────────────
    if (this._scene.editSubstate === '2d-extrude') {
      this._anchorExtrudeDrag()
      this._activeDragPointerId = e.pointerId
      return
    }

    // ── Sketch drawing ────────────────────────────────────────────────────
    if (this._scene.editSubstate === '2d-sketch') {
      if (this._editOpState.send('BEGIN_2D_SKETCH')) {
        if (this._sketchDrawHandler.enter(this._editCtx)) {
          this._activeDragPointerId = e.pointerId
        } else {
          // Ground plane not hit — roll back FSM immediately
          this._editOpState.send('CANCEL')
        }
      }
      return
    }

    if (this._scene.selectionMode === 'object') {
      // PHILOSOPHY #22 — Narrower Scope Wins in Hit-Testing, decided in ONE
      // place (ADR-140): scope rank first (frame < body < a box's own Origin <
      // annotation, ADR-198), and within a rank the NEARER hit wins. A click on the robot skeleton
      // resolves to its `robot_base` proxy (ADR-084 §2) because the skeleton is
      // a view-only decoration; it is ranked as a body alongside solids, so the
      // pedestal it stands on no longer wins merely by being a Solid.
      const result = this._hitTest.resolveClickTarget()

      // If TC already claimed this pointer (gizmo fired dragging-changed synchronously
      if (result) {
        const { hit, obj } = result
        // Clicked an unselected object → select only it. Clicked one that is
        // already selected → keep the whole selection and just move the active
        // entity, so a multi-selection survives being grabbed by one member.
        if (this._selMgr.has(obj.id)) this._selMgr.activateWithinSelection(obj.id)
        else                          this._selMgr.selectOnly(obj.id)

        // MeasureLine, CoordinateFrame, and annotation entities cannot be pointer-dragged
        // (use G key to move them after selecting).
        // On touch, still set up the long-press timer so the context menu (including
        // "Link to...") can be triggered for these entity types on mobile.
        if (obj instanceof MeasureLine || obj instanceof CoordinateFrame ||
            obj instanceof AnnotatedLine || obj instanceof AnnotatedRegion || obj instanceof AnnotatedPoint) {
          if (e.pointerType === 'touch' && this._objSelected && this._selectedIds.has(obj.id)) {
            this._longPress.pointerId = e.pointerId
            this._longPress.startX    = e.clientX
            this._longPress.startY    = e.clientY
            this._longPress.timer = setTimeout(() => {
              this._longPress.timer = null
              if (this._longPress.pointerId === e.pointerId) {
                this._longPress.pointerId = null
                this._showLongPressContextMenu(
                  this._longPress.startX,
                  this._longPress.startY,
                  obj,
                )
              }
            }, LONG_PRESS.ms)
          }
          return
        }

        if (e.pointerType === 'touch') {
          // On touch, single-finger drag always orbits.
          // A long press (≥ 400 ms, < 8 px movement) on a selected object
          // opens a context menu with common actions (Grab, Duplicate, Delete, Rename).
          if (this._objSelected && this._selectedIds.has(obj.id)) {
            this._longPress.pointerId = e.pointerId
            this._longPress.startX    = e.clientX
            this._longPress.startY    = e.clientY
            this._longPress.timer = setTimeout(() => {
              this._longPress.timer = null
              if (this._longPress.pointerId === e.pointerId) {
                this._longPress.pointerId = null
                this._showLongPressContextMenu(
                  this._longPress.startX,
                  this._longPress.startY,
                  obj,
                )
              }
            }, LONG_PRESS.ms)
          }
          return
        }

        // Snapshot corners of every selected object for this drag (mouse only)
        this._objDragAllStartCorners   = new Map()
        this._objDragAllStartPositions = new Map()
        // Fresh gesture for the snap engagement flash (quick drag shares the
        // grab handler's stack-snap state and presentation history), and for
        // the once-per-gesture below-grade warning (ADR-071).
        this._grabHandler._snapFxPrev  = { geometry: null, stack: null }
        this._grabHandler.watchGround()
        // Ctrl+drag turns: what stands on the thing is taken along by a move alone.
        this._dragBehind = e.ctrlKey ? null : this._standingBehind(this._selectedIds)
        for (const id of e.ctrlKey ? this._selectedIds : this._movedWith(this._selectedIds)) {
          const selObj = this._scene.getObject(id)
          // CoordinateFrame uses localOffset (not corners); exclude it from mouse-drag
          // (frames are moved via G-key grab only — PHILOSOPHY #21 Phase 3).
          if (selObj && !(selObj instanceof CoordinateFrame)) {
            this._objDragAllStartCorners.set(id, selObj.corners.map(c => c.clone()))
            if (selObj instanceof Solid) this._objDragAllStartPositions.set(id, selObj._position.clone())
          }
        }

        // Ctrl+drag (rotate) works for bodies, not for a line or a frame.
        this._objCtrlDrag = e.ctrlKey && !(obj instanceof MeasureLine) && !(obj instanceof CoordinateFrame)

        // ADR-097 §Decision 5: the quick-drag plane had no entity branch at all —
        // every entity was dragged on the camera-facing plane, which is what made
        // a resting entity acquire Z from the camera and then fight the stack
        // assist for it. It now follows the same policy as the G-key grab.
        this._objDragPlane.setFromNormalAndCoplanarPoint(
          resolveDragPlaneNormal(obj, {
            camera: this._camera, scene: this._scene, service: this._service,
          }),
          hit.point,
        )
        this._objDragStart.copy(hit.point)
        this._objDragStartCorners = this._corners.map(c => c.clone())

        if (e.ctrlKey) {
          this._objRotateStartX = e.clientX
          this._objRotateCentroid.copy(obj instanceof Solid ? obj._position : getCentroid(this._corners))
          if (isTurnable(obj)) {
            // ADR-040: snapshot primary triple for snapshot-based rotate (no corner mutation)
            this._objRotateStartOrientation = obj.orientation.clone()
            this._objRotateStartPos         = obj._position.clone()
          } else {
            this._objRotateStartOrientation = null
            this._objRotateStartPos         = null
            this._objRotateStartCorners = this._corners.map(c => c.clone())
          }
        }

        // Semantic guardrail: same check as _startGrab — block independent movement of
        // fastened/mounted entities during mouse-drag (mirrors G-key grab guard).
        const dragGuardrail = this._service.checkMoveGuardrail(this._selectedIds)
        if (dragGuardrail.blocked) {
          this._uiView.showToast(dragGuardrail.message, { type: 'warn' })
          return
        }

        if (this._opState.send('BEGIN_QUICK_DRAG')) {
          this._grabHandler.beginMoveEvidence()   // the drag shares the grab's gesture state (ADR-182)
          this._quickDragHandler.enter(this._quickDragCtx)
          this._activeDragPointerId = e.pointerId
          this._service.setLinkDragging(this._selectedIds, true)
        }
      } else {
        // No object hit: touch tap → deselect; desktop → start rectangle selection.
        if (e.pointerType === 'touch') {
          this._selMgr.clearSelection()
          return
        }
        // Do NOT disable _controls here: orbit (right-click / two-finger) uses
        // separate buttons/fingers and must remain available simultaneously.
        if (this._opState.send('BEGIN_RECT_SELECT')) {
          this._rectSelHandler.enter(this._rectSelCtx, e)
          this._activeDragPointerId = e.pointerId
        }
      }
      return
    }

    // ── Edit mode · 1D: start endpoint drag ──────────────────────────────
    if (this._scene.editSubstate === '1d') {
      const isTouch = e.pointerType === 'touch'
      const mx = (this._mouse.x + 1) / 2 * innerWidth
      const my = (-this._mouse.y + 1) / 2 * innerHeight
      const v   = this._editSelHandler.findNearestVertex(mx, my, isTouch ? 30 : 15)
      if (v) {
        const obj = this._activeObj
        const idx = obj.vertices.indexOf(v)
        if (this._editOpState.send('BEGIN_1D_DRAG')) {
          this._endpointDragHandler.enter(this._editCtx, v, idx)
          this._activeDragPointerId  = e.pointerId
          this._meshView.clearEndpointHover()
          this._hoveredEndpointIndex = null
          this._uiView.setCursor('grabbing')
        }
      }
      return
    }

    // ── Edit mode: click to select sub-elements ───────────────────────────
    // Refresh hover state for touch (pointermove may not fire before pointerdown on touch devices)
    if (this._scene.editSubstate === '3d') {
      if (this._editSelectMode === 'face') {
        const hit = this._hitTest.hitFace()
        this._hoveredFace = hit?.face ?? null
        this._meshView.setFaceHighlight(this._hoveredFace?.index ?? null, this._corners)
      } else if (this._editSelectMode === 'vertex') {
        const mx = (this._mouse.x + 1) / 2 * innerWidth
        const my = (-this._mouse.y + 1) / 2 * innerHeight
        this._hoveredVertex = this._editSelHandler.findNearestVertex(mx, my)
      } else if (this._editSelectMode === 'edge') {
        const mx = (this._mouse.x + 1) / 2 * innerWidth
        const my = (-this._mouse.y + 1) / 2 * innerHeight
        this._hoveredEdge = this._editSelHandler.findNearestEdge(mx, my)
      }
    }
    this._editSelHandler.handleEditClick(e.shiftKey)

    // Mobile: auto-start face extrude immediately after a face tap, so the
    // user can drag to set the distance without pressing the Extrude button.
    // (Only fires when a face was selected without Shift — not for multi-select.)
    if (!hasFinePointer() &&
        this._scene.editSubstate === '3d' &&
        this._editSelectMode === 'face' &&
        !e.shiftKey) {
      const faces = [...this._scene.editSelection].filter(x => x instanceof Face)
      if (faces.length > 0) {
        this._faceExtrudeHandler.start(faces[0])
        this._activeDragPointerId = e.pointerId
        this._faceTapAt = { x: e.clientX, y: e.clientY }
      }
    }
  }

  _onPointerUp(e) {
    // Before the left-button guard: the right button turns the view while measuring, or cancels.
    if (this._opState.is(S_MEASURE_PLACING)) { this._measureHandler.onPointerUp(e); return }
    if (e.button !== 0) return

    // Cancel long-press timer on release (quick tap — don't start Grab)
    if (this._longPress.timer !== null && e.pointerId === this._longPress.pointerId) {
      clearTimeout(this._longPress.timer)
      this._longPress.timer = null
      this._longPress.pointerId = null
    }

    // ── Context DSL region authoring (ADR-049 Phase 3): end handle drag ─────
    if (this._demoCtrl.isAuthoring && this._demoCtrl.onAuthorPointerUp(e)) return
    if (this._ctxCtrl.isAuthoring && this._ctxCtrl.onAuthorPointerUp(e)) return

    if (this._opState.is(S_LOOK_AREA_DRAW)) { this._lookAreaDrawHandler.onPointerUp(e); return }
    if (this._ctxCtrl.onBoxPointerUp(e)) return

    // ── Place tool: drag gesture completion ──────────────────────────────
    if (this._placeToolCtrl.onPointerUp(e)) return

    // ── Endpoint drag confirmation (1D Edit Mode) ────────────────────────
    if (this._editOpState.is(EO_1D_DRAG) && this._activeDragPointerId === e.pointerId) {
      this._activeDragPointerId = null
      const obj = this._activeObj
      this._endpointDragHandler.confirm(this._editCtx)
      this._editOpState.send('CONFIRM')
      obj.meshView.updateBoxHelper()
      this._uiView.setCursor('default')
      this._refreshEditMode1DStatus()
      return
    }

    // wasDragging: a canvas drag started for this pointer (via _onPointerDown)
    const wasDragging = this._activeDragPointerId === e.pointerId
    if (wasDragging) this._activeDragPointerId = null
    if (this._opState.is(S_ROTATE_ACTIVE)) {
      // Mobile rotate: keep active after finger lift; user confirms via toolbar button.
      return
    }
    if (this._opState.is(S_GRAB_ACTIVE)) {
      // Touch grab: keep grab active after finger release.
      // The object stays at the dragged position; user confirms via the Confirm button.
      // Multiple drag segments are supported before confirming.
      return
    }
    if (this._opState.is(S_FACE_EXTRUDE)) {
      // Only confirm when a canvas drag was started; prevents double-confirm
      // when the mobile Confirm toolbar button fires both pointerup and click.
      // A tap is no pull: the face stays held, for a number or a drag, until Confirm (#621).
      const tapped = !hasFinePointer() && this._faceTapAt && Math.hypot(e.clientX - this._faceTapAt.x, e.clientY - this._faceTapAt.y) < TAP_SLOP_PX
      if (wasDragging && !tapped) this._faceExtrudeHandler.confirm()
      return
    }
    if (this._editOpState.is(EO_2D_SKETCH_DRAW) && wasDragging) {
      this._sketchDrawHandler.confirm(this._editCtx)
      this._editOpState.send('CONFIRM')
      return
    }
    if (this._opState.is(S_RECT_SELECT) && wasDragging) {
      this._rectSelHandler.confirm(this._rectSelCtx)
      this._opState.send('CONFIRM')
      return
    }
    if (this._opState.is(S_QUICK_DRAG) && wasDragging) {
      this._confirmQuickDrag()
    }
  }

  _onKeyUp(e) {
    if (e.key === 'Alt') this._setAltHeld(false, e)
    if (e.key === 'Control') {
      this._ctrlHeld = false
      if (this._opState.is(S_GRAB_ACTIVE) && !this._grabHandler.pivotSelectMode) this._grabHandler.updateStatus()
      if (this._opState.is(S_FACE_EXTRUDE)) this._faceExtrudeHandler.updateStatus()
      if (this._opState.is(S_ROTATE_ACTIVE) && !this._rotateHandler.state.hasInput) {
        this._rotateHandler.apply()
        this._rotateHandler.updateStatus()
      }
    }
  }

  /**
   * Alt held = the face snap steps aside (ADR-185 D1). Momentary: nothing is
   * stored. During a grab the browser's own Alt (menu focus) is kept out, and
   * the grab re-reads the request so the release is immediate.
   */
  _setAltHeld(held, e) {
    if (this._altHeld === held) return
    this._altHeld = held
    const grabbing = this._opState.is(S_GRAB_ACTIVE)
    if (!grabbing && !this._opState.is(S_QUICK_DRAG)) return
    e?.preventDefault?.()
    if (grabbing && !this._grabHandler.pivotSelectMode) {
      this._grabHandler.apply()
      this._grabHandler.updateStatus()
    }
  }

  _onKeyDown(e) {
    if (e.key === 'Alt') this._setAltHeld(true, e)
    if (e.key === 'Control') {
      this._ctrlHeld = true
      if (this._opState.is(S_ROTATE_ACTIVE) && !this._rotateHandler.state.hasInput) {
        this._rotateHandler.apply()
        this._rotateHandler.updateStatus()
      }
    }

    // Letters typed into a field are the field's (Issue 616). Asked here, once, for every field.
    if (keyBelongsToField(e)) return

    // ── Undo / Redo (ADR-022) ──────────────────────────────────────────────
    // Intercept Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z before any operation-specific
    // key handlers so they don't mis-fire as grab-axis or rotate-axis keys.
    if (e.ctrlKey && (e.key === 'z' || e.key === 'Z' || e.key === 'y')) {
      e.preventDefault()
      this._stepHistory(e.key === 'z' && !e.shiftKey ? 'undo' : 'redo')
      return
    }

    // ── Ctrl+S / Ctrl+O: save / open the project (ADR-244) ────────────────
    if (e.ctrlKey && !e.shiftKey && (e.key === 's' || e.key === 'S')) {
      e.preventDefault()
      if (!e.repeat) this._ctxCtrl.exportContextFile()
      return
    }
    if (e.ctrlKey && !e.shiftKey && (e.key === 'o' || e.key === 'O')) {
      e.preventDefault()
      if (!e.repeat) this._ctxCtrl.importContextFile()
      return
    }

    // ── Ctrl+E: export the model only ─────────────────────────────────────
    if (e.ctrlKey && (e.key === 'e' || e.key === 'E')) {
      e.preventDefault()
      this._exportSceneJson()
      return
    }

    // ── Ctrl+I: import a model ─────────────────────────────────────────
    if (e.ctrlKey && (e.key === 'i' || e.key === 'I')) {
      e.preventDefault()
      this._triggerImportSceneJson()
      return
    }

    // ── The offer banner after a drop (ADR-183 — docs/EVENTS.md §提案の帯) ──
    // Open only between gestures; keys it does not know fall through (G starts
    // the next grab, which closes it).
    if (this._offerBanner.isOpen && this._offerBanner.onKeyDown(e)) return

    // ── Keys active during quick drag (ADR-041 Phase 2) ───────────────────
    if (this._opState.is(S_QUICK_DRAG)) {
      if (this._quickDragHandler.onKeyDown(this._quickDragCtx, e)) return
    }

    // ── Keys active during rotate (CoordinateFrame R key, ADR-019) ────────
    if (this._opState.is(S_ROTATE_ACTIVE)) {
      switch (e.key) {
        case 'x': case 'X': this._rotateHandler.setAxis('x'); return
        case 'y': case 'Y': this._rotateHandler.setAxis('y'); return
        case 'z': case 'Z': this._rotateHandler.setAxis('z'); return
        case 'Enter':  this._rotateHandler.confirm(); return
        case 'Escape': this._rotateHandler.cancel();  return
      }
      const rs = this._rotateHandler.state
      if ((e.key >= '0' && e.key <= '9') || e.key === '.') {
        rs.inputStr += e.key
        rs.hasInput  = true
        this._rotateHandler.apply()
        this._rotateHandler.updateStatus()
        return
      }
      if (e.key === '-' && rs.inputStr.length === 0) {
        rs.inputStr = '-'
        rs.hasInput = true
        this._rotateHandler.updateStatus()
        return
      }
      if (e.key === 'Backspace') {
        rs.inputStr = rs.inputStr.slice(0, -1)
        rs.hasInput = rs.inputStr.length > 0 && rs.inputStr !== '-'
        this._rotateHandler.apply()
        this._rotateHandler.updateStatus()
        return
      }
      return
    }

    // ── Keys active during grab ────────────────────────────────────────────
    if (this._opState.is(S_GRAB_ACTIVE)) {
      const gh = this._grabHandler
      const gs = gh.state
      if (gh.pivotSelectMode) {
        if (e.key === 'Escape') gh.cancelPivotSelect()
        if (e.key === '1') { gh.setPivotCandidateMode('vertex'); return }
        if (e.key === '2') { gh.setPivotCandidateMode('edge');   return }
        if (e.key === '3') { gh.setPivotCandidateMode('face');   return }
        return
      }
      switch (e.key) {
        case 'v': case 'V': gh.startPivotSelect(); return
        case 'x': case 'X': gh.setAxis('x'); return
        case 'y': case 'Y': gh.setAxis('y'); return
        case 'z': case 'Z': gh.setAxis('z'); return
        case 's': case 'S': gh.toggleStackMode(); return
        case 'Enter':
          // The live offer goes through the one accept entry with the move's
          // record — this used to call `createDirect` with a relation offer's
          // (absent) link ends (Issue #477 S0-1).
          // Nobody speaking for a relation: Enter just confirms the move, and
          // the banner asks who speaks (ADR-183 D3).
          gh.confirm({ accept: gh.takeableOffer() })
          return
        case 'Tab':
          // Step through the live offers (ADR-183). Only while offering — Tab
          // is otherwise Object ⇄ Edit, which a grab never reaches.
          if (gh.isSuggesting) { e.preventDefault(); gh.stepOffer(e.shiftKey ? -1 : 1) }
          return
        case 'Escape':       gh.cancel();     return
        // NOTE (found while writing the ADR-098 regression): '1'/'2'/'3' used to
        // call `this._setSnapMode(...)`, a method that exists NOWHERE in src/.
        // The branch therefore threw a TypeError on every press AND returned
        // before the numeric-input branch below, so any typed grab distance
        // containing a 1, 2 or 3 silently lost those digits — the input was
        // consumed and nothing happened (原則 #11). There is no snap-MODE concept
        // in the snap subsystem to restore it to (`SnapSystem` has no modes), so
        // the dangling branch is removed and the digits reach the numeric input
        // they were always meant to reach.
      }
      if (gs.axis) {
        if ((e.key >= '0' && e.key <= '9') || e.key === '.') {
          gs.inputStr += e.key
          gs.hasInput  = true
          gh.apply()
          gh.updateStatus()
          return
        }
        if (e.key === '-' && gs.inputStr.length === 0) {
          gs.inputStr = '-'
          gs.hasInput = true
          gh.updateStatus()
          return
        }
        if (e.key === 'Backspace') {
          gs.inputStr = gs.inputStr.slice(0, -1)
          gs.hasInput = gs.inputStr.length > 0 && gs.inputStr !== '-'
          gh.apply()
          gh.updateStatus()
          return
        }
      }
      return
    }

    // ── Place tool keys (ESC disarms, Enter completes a polyline) ───────────
    if (this._placeToolCtrl.onKeyDown(e)) return

    // ── Frame placement pick sub-mode keys (ADR-034 §6) ──────────────────
    if (this._opState.is(S_FRAME_PLACEMENT)) {
      if (e.key === 'Escape') { this._framePlacementHandler.cancel(); return }
      return  // consume all other keys during frame pick
    }

    if (this._opState.is(S_LOOK_AREA_DRAW)) {
      if (e.key === 'Escape') this._lookAreaDrawHandler.cancel()
      return  // consume all other keys while drawing
    }

    // ── Measure placement keys ─────────────────────────────────────────────
    if (this._opState.is(S_MEASURE_PLACING)) { this._measureHandler.onKeyDown(e); return }

    // ── SpatialLink creation keys (ADR-030 Phase 4) ────────────────────────
    if (this._opState.is(S_LINK_MODE)) {
      if (e.key === 'Escape') { this._linkHandler.cancel(); return }
      return  // consume all other keys during link mode
    }

    // ── Mount picking keys (ADR-032 Phase H-5) ─────────────────────────────
    if (this._opState.is(S_MOUNT_PICKING)) {
      if (e.key === 'Escape') { this._cancelMountPicking(); return }
      return  // consume all other keys during mount picking
    }

    // ── Sketch phase keys ──────────────────────────────────────────────────
    if (this._scene.editSubstate === '2d-sketch') {
      if (e.key === 'Enter') {
        e.preventDefault()
        if (this._sketch.p1 && this._sketch.p2) {
          const dx = Math.abs(this._sketch.p2.x - this._sketch.p1.x)
          const dy = Math.abs(this._sketch.p2.y - this._sketch.p1.y)
          if (dx > 0.01 || dy > 0.01) this._enterExtrudePhase()
        }
        return
      }
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); this.setMode('object'); return }
      return
    }

    // ── Extrude-from-sketch phase keys ─────────────────────────────────────
    if (this._scene.editSubstate === '2d-extrude') {
      if (e.key === 'Enter') { e.preventDefault(); this._confirmExtrudePhase(); return }
      if (e.key === 'Escape') { this._cancelExtrudePhase(); return }
      if ((e.key >= '0' && e.key <= '9') || e.key === '.') {
        this._extrudePhase.inputStr += e.key
        this._extrudePhase.hasInput = true
        this._applyExtrudePreview()
        this._updateExtrudePhaseStatus()
        return
      }
      if (e.key === '-' && this._extrudePhase.inputStr.length === 0) {
        this._extrudePhase.inputStr = '-'
        this._extrudePhase.hasInput = true
        this._updateExtrudePhaseStatus()
        return
      }
      if (e.key === 'Backspace') {
        this._extrudePhase.inputStr = this._extrudePhase.inputStr.slice(0, -1)
        this._extrudePhase.hasInput = this._extrudePhase.inputStr.length > 0 && this._extrudePhase.inputStr !== '-'
        this._applyExtrudePreview()
        this._updateExtrudePhaseStatus()
        return
      }
      return
    }

    // ── Face extrude keys (Edit Mode · 3D) ────────────────────────────────
    if (this._opState.is(S_FACE_EXTRUDE)) {
      if (e.key === 'Enter')  { e.preventDefault(); this._faceExtrudeHandler.confirm(); return }
      if (e.key === 'Escape') { this._faceExtrudeHandler.cancel(); return }
      if ((e.key >= '0' && e.key <= '9') || e.key === '.') {
        this._faceExtrude.inputStr += e.key
        this._faceExtrude.hasInput  = true
        this._faceExtrudeHandler.applyFromInput()
        this._faceExtrudeHandler.updateStatus()
        return
      }
      if (e.key === '-' && this._faceExtrude.inputStr.length === 0) {
        this._faceExtrude.inputStr = '-'
        this._faceExtrude.hasInput = true
        this._faceExtrudeHandler.updateStatus()
        return
      }
      if (e.key === 'Backspace') {
        this._faceExtrude.inputStr = this._faceExtrude.inputStr.slice(0, -1)
        this._faceExtrude.hasInput = this._faceExtrude.inputStr.length > 0 && this._faceExtrude.inputStr !== '-'
        this._faceExtrudeHandler.applyFromInput()
        this._faceExtrudeHandler.updateStatus()
        return
      }
      return
    }

    // ── Sub-element mode switching (Edit Mode · 3D only) ──────────────────
    if (this._scene.selectionMode === 'edit' && this._scene.editSubstate === '3d') {
      if (e.key === '1') { this._editSelHandler.setEditSelectMode('vertex'); return }
      if (e.key === '2') { this._editSelHandler.setEditSelectMode('edge');   return }
      if (e.key === '3') { this._editSelHandler.setEditSelectMode('face');   return }
      if ((e.key === 'e' || e.key === 'E') && this._editSelectMode === 'face') {
        const selected = [...this._scene.editSelection].filter(x => x instanceof Face)
        if (selected.length > 0) this._faceExtrudeHandler.start(selected[0])
        return
      }
    }

    // ── Normal keys ────────────────────────────────────────────────────────
    if (e.key === 'Tab') {
      e.preventDefault()
      this.setMode(this._scene.selectionMode === 'object' ? 'edit' : 'object')
      return
    }
    if (e.key === '?') { e.preventDefault(); this._openHelp(); return }
    if (e.key === 'n' || e.key === 'N') {
      this._toggleNPanel()
      return
    }
    // F / Home: frame selection (or whole scene) with a smooth flight (ADR-068)
    if (e.key === 'f' || e.key === 'F' || e.key === 'Home') {
      e.preventDefault()
      this.focusSelection()
      return
    }

    if (this._scene.selectionMode === 'object') {
      // M: start measure placement
      if (e.key === 'm' || e.key === 'M') {
        this._measureHandler.start()
        return
      }
      // L: start SpatialLink creation (ADR-030 Phase 4)
      if ((e.key === 'l' || e.key === 'L') && this._objSelected) {
        if (this._activeObj instanceof SpatialLink) {
          this._uiView.showToast('SpatialLink cannot be used as a link source', { type: 'warn' })
          return
        }
        this._linkHandler.start()
        return
      }
      // Shift+S: select all fixed-joint-connected parts (Semantic Select / assembly select)
      if (e.key === 'S' && e.shiftKey && this._objSelected) {
        e.preventDefault()
        this._selectAssembly()
        return
      }
      // Shift+D: duplicate active object and immediately grab (Blender-style)
      if (e.key === 'D' && e.shiftKey && this._objSelected) {
        e.preventDefault()
        this._duplicateObject()
        return
      }
      // G: grab
      if ((e.key === 'g' || e.key === 'G') && this._objSelected) {
        this._grabHandler.start()
        return
      }
      // R: rotate (a frame or a body, ADR-019 / ADR-036 / ADR-217 D9)
      if ((e.key === 'r' || e.key === 'R') &&
          (this._activeObj instanceof CoordinateFrame || isTurnable(this._activeObj))) {
        this._rotateHandler.start()
        return
      }
      // Shift+A: show Add menu
      if (e.key === 'A' && e.shiftKey) {
        e.preventDefault()
        const screenX = (this._mouse.x + 1) / 2 * innerWidth
        const screenY = (-this._mouse.y + 1) / 2 * innerHeight
        this._openAddMenu(screenX, screenY)
        return
      }
      // F2: rename the active object
      if (e.key === 'F2' && this._objSelected) {
        e.preventDefault()
        this._promptRename(this._scene.activeId)
        return
      }
      // X / Delete: delete active object
      if ((e.key === 'x' || e.key === 'X' || e.key === 'Delete') && this._objSelected) {
        this._deleteObject(this._scene.activeId)
        return
      }
    }
  }

  // ── BFF + Node Editor initialisation (Phase B, ADR-017) ──────────────────

  /**
   * The stubbed transport, when this build was made with `VITE_GRASP_STUB=1`
   * (ADR-117); `undefined` otherwise, which leaves `BffClient` on the network.
   *
   * The scenario comes from `?graspStub=<name>`; resolving it (and refusing an
   * undeclared one visibly rather than defaulting to `solve`) is the stub's own
   * job, so none of that policy lives in `src/`.
   *
   * @returns {Promise<typeof fetch|undefined>}
   */
  async _graspStubTransport() {
    if (!GRASP_STUB_ENABLED) return undefined
    const { stubTransportForSearch } = await import('../../mocks/graspStub/index.js')
    const { fetchImpl, scenario, error } = stubTransportForSearch(globalThis.location?.search ?? '')
    if (error) console.error(`[grasp-stub] ${error}`)
    else console.info(`[grasp-stub] serving scenario "${scenario}" — responses are fabricated, not solved`)
    return fetchImpl
  }

  /**
   * Initialises BFF connection and opens the WebSocket Geometry Service channel.
   * Called asynchronously from start() — non-blocking; app works without BFF.
   */
  async _initBff() {
    // Grasp stub lane (ADR-117). `VITE_GRASP_STUB` is replaced at build time, so
    // in a normal build this whole branch — and the `mocks/` tree behind the
    // dynamic import — is statically unreachable and Rollup drops it
    // (`mocks/graspStub/mocks-excluded-from-build.test.js` proves it stayed
    // dropped). In a stub build it swaps the transport, and nothing downstream
    // knows the difference: same BffClient, same routes, same status handling.
    const fetchImpl = await this._graspStubTransport()
    await this._service.connectBff('/api', { fetchImpl })
    if (!this._service.bffConnected) return

    // The stub stands in for the GRASP lane only (ADR-118 §Consequences). It
    // answers `/auth/token` so the grasp routes are reachable, and that alone is
    // enough to make `bffConnected` true — which used to carry the app on into
    // the WebSocket Geometry Service and the Node Editor, neither of which the
    // stub serves. The result was a build that believed it had a full backend:
    // three unrelated smoke tests failed under the stub lane and passed without
    // it. Stopping here keeps the stub's claim as narrow as its implementation.
    if (GRASP_STUB_ENABLED) {
      console.info('[grasp-stub] BFF stubbed for grasp only — geometry channel and node editor stay off')
      return
    }

    // Open WebSocket geometry channel
    this._service.openGeometryChannel()

    // Wire up Node Editor (Phase S-2: topology editing callbacks)
    this._nodeEditorView = new NodeEditorView(document.body, this._service, {
      onNodeHover: (id) => {
        const obj = this._scene.getObject(id)
        obj?.meshView?.setLabelHighlighted?.(true)
      },
      onNodeHoverEnd: (id) => {
        const obj = this._scene.getObject(id)
        obj?.meshView?.setLabelHighlighted?.(false)
      },
      onLinkRequested: (sourceId, targetId, x, y) => {
        if (this._scene.getObject(sourceId) && this._scene.getObject(targetId)) this._linkHandler.pickBetween(x, y, sourceId, targetId)
      },
      onDeleteSpatialLink: linkId => this._linkHandler.disconnect(linkId),
    })
    this._uiView.onNodeEditorToggle(() => {
      const visible = this._nodeEditorView.toggle()
      // Visual feedback on header button
      const btn = this._uiView._nodeEditorBtn
      if (btn) btn.style.borderColor = visible ? '#3a7bd5' : '#3a3a3a'
    })

    // Enable Save/Load buttons now that BFF is connected
    this._uiView.enableSaveLoad(
      () => this._saveScene(),
      () => this._loadScene(),
    )
  }

  // ─── Core-modeling landing effects (ADR-065 Phase 2, volume revision) ─────

  /**
   * Render a transient lifecycle effect for a committed core-modeling
   * operation. Fired by the CommandStack landing listener — never called
   * directly from input handlers (the stack is the one authoritative landing
   * point, #1).
   *
   * VOLUME DESIGN: only entity APPEAR/VANISH transitions render (voxel
   * materialize / dissolve at the entity that changed existence); routine pose
   * ops (Move/Rotate/Face Extrude and their undo/redo) are silent — their
   * result is already visible, so a per-operation pulse is noise (#30).
   *
   * Honest degrades (#11 as silence, not fabrication): an unrecognised or
   * pose-op label, or a missing anchor (CoordinateFrame without corners)
   * spawns nothing. Anchors come from the objectAdded/objectRemoved capture
   * and are consumed (reset) on EVERY landing. Entities also come and go with no
   * command (boot, scene load), so an anchor is used only when it is the
   * command's own entity (`landingAnchor`): the first sketch must not show the
   * boot cube appearing.
   * @param {{phase: 'push'|'undo'|'redo', label: string}} landing
   */
  _spawnLandingFx(landing) {
    // ── Session command milestone (ADR-065 Phase 4) ───────────────────────
    // Every push counts (context/doc commands included — the fact is the stack
    // depth, not the label), so the milestone check runs before the label
    // filter below. The previous depth is controller-local presentation
    // history; undo never fires (commandMilestone is upward-only).
    const depth = this._commandStack.depth
    const milestone = landing?.phase === 'push'
      ? commandMilestone(this._lastCommandDepth, depth)
      : null
    this._lastCommandDepth = depth
    if (milestone !== null) this._spawnCelebrationFx(milestone)

    // ── Entity lifecycle voxel burst ──────────────────────────────────────
    const anchors = this._lifecycleAnchors
    this._lifecycleAnchors = { added: null, removed: null } // consumed per landing
    const desc = lifecycleDescriptor(landing)
    if (!desc) return
    const plan = planLandingEffect(landingAnchor(anchors, desc, landing.command), desc)
    if (!plan) return
    this._motion.spawn(reduced =>
      createLandingEffect(this._sceneView.scene, plan, desc, { reduced }))
  }

  /**
   * Render the 3D celebration burst for a crossed session-command milestone
   * (ADR-065 Phase 4, named rule 4: a fact *transition*, transient, budgeted
   * by the MotionGovernor, persisted nowhere). Anchored on the active entity —
   * a missing anchor spawns nothing (#11 as honest silence).
   * @param {number} milestone
   */
  _spawnCelebrationFx(milestone) {
    const desc = celebrationDescriptor('milestone', { milestone })
    if (!desc) return
    const bounds = boundsOf(this._activeObj?.corners)
    if (!bounds) return
    this._motion.spawn(reduced =>
      new CelebrationField(this._sceneView.scene, bounds, desc, { reduced }))
  }

  /**
   * Render the snap engagement flash for a lock transition detected by the
   * grab handler's `_syncSnapFx` (ADR-065 Phase 2, the last Phase 2
   * candidate). The descriptor is the pure `snapFlashDescriptor` output; a
   * null descriptor (malformed state, missing entity bounds) spawns nothing
   * (#11 as honest silence). Billboarding reads `sceneView.activeCamera`
   * per tick, so the ortho toggle keeps the cue legible.
   * @param {object|null} desc
   */
  _spawnSnapFx(desc) {
    if (!desc) return
    this._motion.spawn(reduced =>
      new SnapFlash(this._sceneView.scene, this._sceneView, desc, { reduced }))
  }

  // ─── Onboarding tour (ADR-065 Phase 6) ─────────────────────────────────────

  /**
   * Seed the quest tour on first run with a mouse. On touch the first run shows
   * the one-shot gesture overlay (`showOnboardingIfNeeded`) instead, and the tour
   * starts only when asked for (`_restartTour` — Issue #490). The done/dismissed flag is a persisted
   * display SETTING (localStorage, ADR-065 Widening 3); the progression
   * itself is session-local and persists nowhere.
   */
  _startTourIfNeeded() {
    useUIStore.getState().actions.registerCallback('onTourDismiss',  () => this._dismissTour())
    useUIStore.getState().actions.registerCallback('onTourRestart',  () => this._restartTour())
    if (!hasFinePointer()) return
    let flag = null
    try { flag = localStorage.getItem('ee_tour') } catch { /* storage denied */ }
    if (flag) return
    const facts = this._tourFacts()
    const tour = startTour(facts)
    if (tour) {
      useUIStore.getState().actions.setTourFacts(facts)
      useUIStore.getState().actions.setTour(tour)
    }
  }

  /**
   * Re-seed the quest tour on demand — the `Start ▾ → Quest tour` argument
   * (ADR-108 D3).
   *
   * Before ADR-108 the tour had **no entrance at all**: it was seeded once on
   * first run and `✕` persisted `dismissed`, after which nothing could bring it
   * back. Folding the five "start" doors into one is only legitimate if all five
   * are still reachable (原則 #16 — folding is not deleting), so the fifth one
   * had to be given the entrance it never had. Restarting clears the persisted
   * flag: the user asked for it, so "never re-seed" no longer holds.
   */
  _restartTour() {
    try { localStorage.removeItem('ee_tour') } catch { /* storage denied — session-only tour */ }
    const facts = this._tourFacts()
    const tour = startTour(facts)
    if (tour) {
      useUIStore.getState().actions.setTourFacts(facts)
      useUIStore.getState().actions.setTour(tour)
    } else {
      // Never a silent no-op (原則 #11): the tour predicates can decide there is
      // nothing left to quest for, and that is a fact worth printing.
      this._uiView.showToast('The quest tour has nothing left to show for this scene.', { type: 'info' })
    }
  }

  /**
   * Snapshot the committed scene facts the tour predicates read
   * (TourMath.TourFacts). Pure read — no mutation, no derivation cached.
   */
  _tourFacts() {
    let solidCount = 0
    for (const o of this._scene.objects.values()) {
      if (o instanceof Solid) solidCount++
    }
    // What is selected, by type (PHILOSOPHY #2): the tour teaches the box loop,
    // so a selected robot is not "a box is selected" (Issue #498).
    // Entering Edit Mode drops the selection; the box being edited still counts.
    const active = this._objSelected || this._scene.selectionMode === 'edit' ? this._activeObj : null
    const selection = !active ? TOUR_SELECTION.NONE
      : active instanceof Solid ? TOUR_SELECTION.BOX
      : TOUR_SELECTION.OTHER
    return {
      solidCount,
      selection,
      mode: this._scene.selectionMode,
      lastLabel: this._tourLastLanding?.label ?? null,
      lastPhase: this._tourLastLanding?.phase ?? null,
      lastAdded: this._tourLastLanding?.added ?? TOUR_SELECTION.NONE,
      ...this._tourReachFacts(selection === TOUR_SELECTION.BOX ? active : null),
    }
  }

  /**
   * What the tour reads about “can the robot reach it?” (Issue 617). The robot is the first
   * one of the scene; the answer is that of the selected box.
   * @param {Solid|null} box
   */
  _tourReachFacts(box) {
    const robot = resolveRobots(this._scene.objects.values())[0] ?? null
    const model = robot ? robotModelOf(robot.baseFrame) : null
    const reach = model?.state === ROBOT_MODEL_STATE.DECLARED ? model.model.reach.reachMax * MM_PER_METER : null
    const base = robot ? this._service.worldPoseOf(robot.id)?.position ?? null : null
    const { checks, armCheck } = useUIStore.getState().context
    const target = box ? this._ctxService.refForSceneId(box.id) : null
    const check = target == null ? null : (checks ?? []).find(c => c.kind === 'robot_reach' && c.predicate?.target === target) ?? null
    return {
      // An arm nobody chose has no reach to ask about: the scene counts as one without a robot.
      robot: reach === null ? null : robot.label,
      reach,
      outOfReach: !!box && !!base && reach !== null && Math.min(...box.corners.map(c => c.distanceTo(base))) > reach,
      reachAnswer: check?.status ?? TOUR_ANSWER.NOT_ASKED,
      poseShown: check !== null && armCheck?.ref === check.ref,
    }
  }

  /**
   * Run the pure tour transition against fresh facts and write the result —
   * AppController is the sole writer of `uiStore.tour` (PHILOSOPHY #5).
   * Called from the fact sources: CommandStack landings (with the landing),
   * objectAdded / objectRemoved, activeChanged, every selection transition
   * (`SelectionManager._apply`), and setMode. Identity-compare skips the
   * store write on the (frequent) no-change path.
   *
   * The facts are written too, even when the quest does not advance: the card's
   * words follow the scene as it is now (a detour when the step cannot be done
   * in the current mode / selection — Issue #482 / #479 / #498).
   * @param {{phase: string, label: string}|null} [landing]
   */
  _updateTour(landing = null) {
    if (landing) {
      // What the landing ADDED, by type — a box is a Solid (PHILOSOPHY #2). The
      // label is display text: an annotation or a sketch lands as `Add "…"` too
      // (PR #507 review). Only a push adds; undo / redo of an add is not the user
      // adding something new. The command itself is not kept.
      const added = landing.phase === 'push' ? landing.command?.addedEntity : null
      this._tourLastLanding = {
        label: landing.label,
        phase: landing.phase,
        added: !added ? TOUR_SELECTION.NONE : added instanceof Solid ? TOUR_SELECTION.BOX : TOUR_SELECTION.OTHER,
      }
    }
    const store = useUIStore.getState()
    const cur = store.tour
    if (!cur || cur.status !== 'active') return
    const facts = this._tourFacts()
    if (!sameTourFacts(store.tourFacts, facts)) store.actions.setTourFacts(facts)
    const next = nextTourState(cur, facts)
    if (next === cur) return
    store.actions.setTour(next)
    if (next?.status === 'done') this._persistTourFlag('done')
  }

  /** ✕ on the TourCard: hide now and never re-seed on later boots. */
  _dismissTour() {
    const wasDone = useUIStore.getState().tour?.status === 'done'
    useUIStore.getState().actions.setTour(null)
    this._persistTourFlag(wasDone ? 'done' : 'dismissed')
  }

  _persistTourFlag(value) {
    try { localStorage.setItem('ee_tour', value) } catch { /* storage denied — session-only tour */ }
  }

  // ─── Launch / Home screen (ADR-089) ────────────────────────────────────────

  /**
   * File → Layout DSL import map for the Home template catalog. Keyed by the
   * `source.file` each catalog entry declares; a missing key is surfaced by
   * `_selectLayoutTemplate`, never a silent no-op (PHILOSOPHY #11).
   */
  _layoutTemplateDsls() {
    return {
      'layout_pick_place_cell.json': layoutPickPlace,
      'layout_conveyor_line.json':   layoutConveyor,
      'layout_palletizing.json':     layoutPalletizing,
      'factory_layout.json':         layoutFactoryCell,
    }
  }

  /**
   * Open the launch Home overlay on boot unless the user skipped it
   * (localStorage `ee_home='skip'`) or the URL boots straight into the Context
   * demo (that path frames its own scene). Callbacks are registered
   * unconditionally so the header "Layouts" slot can reopen Home after a skip.
   */
  _openHomeIfNeeded() {
    const { registerCallback } = useUIStore.getState().actions
    registerCallback('onSelectLayoutTemplate', (id) => this._selectLayoutTemplate(id))
    registerCallback('onStartEmptyProject',    ()   => this._startEmptyProject())
    registerCallback('onToggleHomeSkip',       (on) => this._persistHomeFlag(on ? 'skip' : null))
    registerCallback('onCloseHome',            ()   => this._closeHome())
    registerCallback('onOpenHome',             ()   => this._openHome())
    registerCallback('onOpenHelp',             ()   => this._openHelp())
    registerCallback('onCloseHelp',            ()   => this._closeHelp())
    registerCallback('onHelpGoTo',             (place) => this._goTo(place))

    if (new URLSearchParams(location.search).get('demo') === 'context') return
    let flag = null
    try { flag = localStorage.getItem('ee_home') } catch { /* storage denied */ }
    if (flag === 'skip') return
    this._openHome()
  }

  // Taking / releasing the stage is one call each (ADR-113). Release names the
  // claim, so a late close cannot clear a claim the gallery has since taken.
  _openHome() {
    const ui = useUIStore.getState().actions
    ui.setLaunchHomePlans(this._layoutPlans())
    ui.claimStage(SCREEN_CLAIM.LAUNCH_HOME)
  }
  _closeHome() { useUIStore.getState().actions.releaseStage(SCREEN_CLAIM.LAUNCH_HOME) }

  /** The help covers the screen while it is read (ADR-249). */
  _openHelp()  { useUIStore.getState().actions.claimStage(SCREEN_CLAIM.HELP) }
  _closeHelp() { useUIStore.getState().actions.releaseStage(SCREEN_CLAIM.HELP) }

  /** Opens the place a help row is about. @param {string} place  one of `HELP_PLACE` */
  _goTo(place) {
    const ui = useUIStore.getState()
    if (place === HELP_PLACE.ADD) { this._openAddMenu(window.innerWidth / 2, window.innerHeight / 2); return }
    if (place === HELP_PLACE.PROPERTIES) { if (!ui.nPanelVisible) this._toggleNPanel(); return }
    ui.actions.outlinerSetSide(NAVIGATOR_SIDE.GEOMETRY)
    ui.actions.outlinerSetForm(place)
    if (isNarrowViewport() && !ui.outlinerDrawerOpen) ui.callbacks.onOutlinerToggle?.()
  }

  /**
   * Floor plans for the Home cards (ADR-166 M4c), keyed by example file. The
   * fact is the compiled scene a card's click would load; compiling and
   * projecting are both inside the pure `layoutPlanOf` — this controller owns
   * only the bundled DSL map (ADR-162 retired a controller-side compile). Computed once and memoized — the bundled DSLs are static
   * modules. A DSL whose derivation throws gets no plan (an honest card
   * without one, never a guessed one — #11; the TemplateGallery precedent).
   */
  _layoutPlans() {
    if (this._layoutPlanCache) return this._layoutPlanCache
    const plans = {}
    for (const [file, dsl] of Object.entries(this._layoutTemplateDsls())) {
      try {
        plans[file] = layoutPlanOf(dsl)
      } catch (err) {
        console.error(`[AppController] floor plan failed for ${file}`, err)
        plans[file] = null
      }
    }
    this._layoutPlanCache = plans
    return plans
  }

  /** Persist (or clear) the Blender-style "don't show on startup" preference. */
  _persistHomeFlag(value) {
    try {
      if (value) localStorage.setItem('ee_home', value)
      else       localStorage.removeItem('ee_home')
    } catch { /* storage denied — session-only preference */ }
  }

  /**
   * The Empty card: replace whatever is loaded with the default scene. It used
   * to only close Home, which kept the CURRENT scene — the default one on first
   * boot, but a template's cell once one had been picked, so "Empty" did not
   * mean one thing. ✕ is the "keep what is loaded" exit; this card is a
   * replacement like every other card.
   *
   * Replacing discards work, so the ADR-134 gate applies: with an edit or import
   * since the last project-open boundary the user confirms first; an unedited
   * scene has nothing to lose and proceeds without friction.
   */
  _startEmptyProject() {
    const name = getLayoutTemplateMeta('empty')?.name ?? 'Empty project'
    confirmReplaceScene(this, name, () => this._loadEmptyProject(name))
  }

  /**
   * Adopt a blank document (the one document-load path — ADR-162: a template
   * seeds the DOCUMENT, and the empty template seeds an empty one), then seed
   * the default scene on the cleared stage. Adoption is a project-open boundary
   * (`_onContextLoaded` clears undo); seeding the cube is not a user edit
   * either, so the stack is cleared again after it — same as boot.
   * @param {string} name
   * @returns {Promise<boolean>} true on success
   */
  async _loadEmptyProject(name) {
    const viewContext = {
      camera:    this._camera,
      renderer:  this._sceneView.renderer,
      container: document.body,
    }
    try {
      await this._ctxService.adoptDoc(createBlankDoc(name), viewContext)
    } catch (err) {
      this._uiView.showToast(`Empty project failed: ${toastReason(err)}`, { type: 'error' })
      console.error('[AppController] empty project', err)
      return false
    }
    this._seedStarterScene()
    this._commandStack.clear()
    this._refreshUndoRedoState()
    this._closeHome()
    return true
  }

  /**
   * Resolve a Home template id to its Layout DSL and load it (scene
   * replacement), then close the overlay. The Empty card fires
   * `onStartEmptyProject` (`_startEmptyProject`) instead, so it never reaches
   * here; an unknown id or a
   * missing DSL is surfaced, never a silent no-op (PHILOSOPHY #11). It replaces
   * the scene like every other card, so the ADR-134 gate applies.
   * @param {string} id
   */
  _selectLayoutTemplate(id) {
    const meta = getLayoutTemplateMeta(id)
    if (!meta || meta.source.kind !== 'example') { this._closeHome(); return }
    const dsl = this._layoutTemplateDsls()[meta.source.file]
    if (!dsl) {
      this._uiView.showToast(`Layout template not found: ${meta.source.file}`, { type: 'error' })
      return
    }
    confirmReplaceScene(this, meta.name, () => {
      this._loadLayoutTemplateDsl(dsl, meta.name).then(ok => { if (ok) this._closeHome() })
    })
  }

  /**
   * Load a Layout DSL as a project: the DSL becomes the specification of a Context
   * document (`docFromLayout`) and goes through the one document-load path
   * (`ContextService.loadContext` → `compileLayout` → `importFromJson(clear)`).
   *
   * ADR-162: this used to compile the DSL and drop it, so the scene was the only
   * holder of what the template said and a declaration about one of its objects
   * (mass, grasp spec) had to be re-derived from the screen (ADR-159) — which
   * refused every workpiece fastened to its bin (DEF-060), and left any document
   * opened earlier in place beside a scene it no longer described. Now the source
   * stays: a declaration is an ordinary doc edit.
   *
   * A template load is a project-open boundary, not a user edit — clearing undo,
   * selection and framing the scene is `_onContextLoaded`'s, the same as any
   * document load.
   * @param {object} dsl — a layout/1.0 DSL object
   * @param {string} [name]  the project name (the template card's title)
   * @returns {Promise<boolean>} true on success
   */
  async _loadLayoutTemplateDsl(dsl, name) {
    const viewContext = {
      camera:    this._camera,
      renderer:  this._sceneView.renderer,
      container: document.body,
    }
    try {
      await this._ctxService.loadContext(docFromLayout(dsl, name), viewContext)
    } catch (err) {
      this._uiView.showToast(`Layout load failed: ${toastReason(err)}`, { type: 'error' })
      console.error('[AppController] layout template load', err)
      return false
    }
    // A template's robot arrives through the scene, not through the user's Add
    // menu, so it carries the seeded (`ROBOT_BASE_SEEDED`) default rather than
    // the added one — but both declare `true` as of ADR-142: picking a
    // template BECAUSE it has a robot and then not seeing that robot is the
    // same silent no-op ADR-096 exists to remove (原則 #11).
    return true
  }

  // ─── Animation loop ────────────────────────────────────────────────────────
  start() {
    // Boot reveal (ADR-067, Tier D): one camera fly-in per session opening,
    // spawned through the MotionGovernor (reduced motion → the final pose is
    // the whole show). Skipped when the URL boots straight into the Context
    // demo — that path frames its own scene via fitCameraToSphere.
    if (new URLSearchParams(location.search).get('demo') !== 'context') {
      this._bootReveal = this._motion.spawn(reduced =>
        new BootReveal(this._sceneView.camera, this._sceneView.controls.target, { reduced }))
    }

    const loop = () => {
      requestAnimationFrame(loop)
      // Keep MeasureLine / AnnotatedPoint HTML labels positioned over the correct screen pixel,
      // drive per-element animations, and keep CoordinateFrame axes at constant screen size.
      const t = performance.now() * 0.001  // elapsed seconds for animation clock
      // Compute scene bounding radius once per frame: used as a fallback cap for
      // CFs that have no solid parent (otherwise they grow unboundedly when zooming out).
      let sceneRadius = 0
      for (const o of this._scene.objects.values()) {
        if (o.corners?.length > 0) {
          for (const c of o.corners) {
            const r = c.length()
            if (r > sceneRadius) sceneRadius = r
          }
        }
      }
      // Sync CoordinateFrame world poses and SpatialLink arrows BEFORE render() so that
      // link views and CF axes follow entities in the same frame as entity mesh updates.
      // (Entity meshes are updated synchronously in event handlers via applyPreviewTranslation;
      // without this ordering, link arrows lag one frame behind the entity during movement.)
      // updateLabelPosition() below also reads _group.position set here — no change needed.
      this._service._updateWorldPoses(t)
      this._syncRobotStage()   // robot skeleton follows the robot_base CF (ADR-084 §2)
      // The waiting light, the arm's arrival and its ground shadow (ADR-166 M4d3b) —
      // after the pose sync so the shadow stands under this frame's base.
      this._sceneView.robotStages?.tick(t)
      this._sceneView.render()
      this._sceneView.robotStages?.updateLabelPositions(this._sceneView.activeCamera)
      if (this._gizmoView) this._gizmoView.update()
      // How far the active camera looks down at the floor (ADR-166 M3) — read
      // once per frame from the world matrix just rendered (its local +Z is the
      // reversed view direction; the sign is discarded). Map annotations use it
      // to hand the reading between the floor light and the light curtain.
      const elevation = viewElevation(this._sceneView.activeCamera.matrixWorld.elements[10])
      for (const obj of this._scene.objects.values()) {
        if (obj instanceof MeasureLine)     obj.meshView.updateLabelPosition()
        // Entity identity labels (ADR-070): Solid/Profile/ImportedMesh carry a
        // floating name/class label, disclosed on selection/hover (view-gated).
        if (obj instanceof Solid || obj instanceof Profile || obj instanceof ImportedMesh) {
          obj.meshView.updateLabelPosition?.(this._sceneView.activeCamera)
        }
        // State cues follow their targets (ADR-166 M4a — hover / selection /
        // violation land and fade instead of swapping).
        if (obj instanceof Solid || obj instanceof Profile || obj instanceof ImportedMesh) obj.meshView.tick(t)
        if (obj instanceof AnnotatedPoint)  {
          // Constant screen-size marker, capped to 5% of the scene radius so it
          // stays proportionate; floor at the legacy 0.25-unit world radius so
          // meter-scale scenes keep their original marker size.
          obj.meshView.updateScale(this._camera, this._sceneView.renderer, Math.max(sceneRadius * 0.05, 0.25))
          obj.meshView.updateLabelPosition(this._sceneView.activeCamera)
          obj.meshView.tick(t)
          // Bilateral tolerance alarm: update error bridge line toward violated CF.
          if (obj.meshView._bridgeCfId) {
            const pose = this._service._worldPoseCache.get(obj.meshView._bridgeCfId)
            if (pose) obj.meshView.updateBridgeLine(this._sceneView.scene, pose.position)
          }
        }
        if (obj instanceof AnnotatedLine)   { obj.meshView.updateLabelPosition(this._sceneView.activeCamera); obj.meshView.tick(t, elevation) }
        if (obj instanceof AnnotatedRegion) { obj.meshView.updateLabelPosition(this._sceneView.activeCamera); obj.meshView.tick(t, elevation) }
        if (obj instanceof CoordinateFrame) {
          // Cap the frame's world size so it never visually dwarfs its parent.
          // Compute the parent object's bounding radius (max distance from centroid
          // to any corner) and allow the frame axes to grow to at most 1.5× that.
          // When no solid parent exists, fall back to a scene-wide cap (30% of the
          // furthest corner from origin) so independent CFs also stay proportional.
          let maxWS = Infinity
          // Walk up the parent chain past any CoordinateFrame ancestors to find
          // the nearest Solid (or other geometry entity with corners). This ensures
          // grandchild CFs use the same size reference as direct-child CFs.
          let solidAncestor = this._scene.getObject(obj.parentId)
          while (solidAncestor instanceof CoordinateFrame) {
            solidAncestor = this._scene.getObject(solidAncestor.parentId)
          }
          if (solidAncestor && solidAncestor.corners?.length > 0) {
            const centroid = getCentroid(solidAncestor.corners)
            let maxR = 0
            for (const c of solidAncestor.corners) {
              const r = centroid.distanceTo(c)
              if (r > maxR) maxR = r
            }
            if (maxR > 0) maxWS = maxR * 0.75
          }
          if (maxWS === Infinity) {
            // sceneRadius=0 means empty scene; use 1.0 so the CF is still visible
            maxWS = sceneRadius > 0 ? sceneRadius * 0.15 : 1.0
          }
          obj.meshView.updateScale(this._camera, this._sceneView.renderer, maxWS)
          obj.meshView.updateLabelPosition(this._sceneView.activeCamera)
          obj.meshView.tick(t)   // context dimming + active sphere follow (ADR-166 M4a)
        }
      }
      // Every name knows its own spot now: keep them clear of each other, the
      // gizmo and the PERSP button.
      placeEntityLabels(
        rightCornerBoxes({ rightOffset: useUIStore.getState().gizmoRightOffset, viewportWidth: window.innerWidth }),
        this._freeRect())
      // Map annotations still going out after a soft delete (ADR-166 M3b). A
      // view that is present again (re-shown elsewhere) or no longer drawn
      // (exit finished, or disposed) leaves the set — the exit is never ticked
      // twice and never outlives the light.
      for (const obj of this._exitingAnnotations) {
        const v = obj.meshView
        if (!v || v.visible || !v.drawn) { this._exitingAnnotations.delete(obj); continue }
        v.tick(t, elevation)
        if (!v.drawn) this._exitingAnnotations.delete(obj)
      }
      // Ambient stage: dust drift + entry fade (ADR-067 — persistent view,
      // owned by SceneView; reduced motion freezes it to a static cue).
      this._sceneView.stage.tick(t)
      // Tick and prune transient effects (ripples, landing pulses) — the
      // MotionGovernor owns their lifetime (ADR-065 Phase 1).
      this._motion.tick(t)
      if (this._bootReveal && !this._bootReveal.active) this._bootReveal = null
      if (this._cameraFlight && !this._cameraFlight.active) this._cameraFlight = null
      // Context DSL demo: ghost pulse/collapse + staggered reveal (ADR-047).
      this._demoCtrl.tick(t)
      // Production Context overlay: authoring widgets + region ghosts (ADR-050 Phase 3).
      this._ctxCtrl.tick(t)
      // Grasp candidate spatial ghost fade/approach animation (ADR-059).
      this._graspCtrl.tick(t)
      this._lookPlaceCtrl.tick()
      this._trayStopsCtrl.tick(this._sceneView.activeCamera, this._sceneView.renderer)
      // Place-tool drawing-preview idle motion: cursor breathe + snap-ring
      // settle (ADR-072 refinement, Tier A — pure MapPreviewMath curves).
      this._placeToolCtrl.tick(t)
      // Face-extrude growth-front glow decay (ADR-080 Phase 2, Tier A —
      // the rim's lifetime is owned by the handler, not the governor).
      this._faceExtrudeHandler.tick(t)
      this._measureHandler.tick()
      this._readKeysNow()
    }
    loop()

    // Launch Home screen (ADR-089): the layout-template entry, shown over the
    // boot reveal unless skipped. Registered before the tour so an open Home
    // suppresses the quest card (tourVisible) — the tour resumes when Home closes.
    this._openHomeIfNeeded()
    // Show first-run gesture hints on mobile
    this._uiView.showOnboardingIfNeeded()
    // …and the fact-driven quest tour on desktop (ADR-065 Phase 6)
    this._startTourIfNeeded()

    // Wire Export / Import JSON buttons
    this._uiView.onExportJson(() => this._exportSceneJson())
    useUIStore.getState().actions.registerCallback('onExportStep', () => this._exportStep())
    useUIStore.getState().actions.registerCallback('onExportFlow', () => this._exportFlow())
    useUIStore.getState().actions.registerCallback('onAddPersonToFlow', () => this._addPerson(false))
    useUIStore.getState().actions.registerCallback('onAddHubToFlow', (nearId) => this._addHub(nearId))
    this._uiView.onImportJson(() => this._triggerImportSceneJson())

    // Context DSL demo via URL param (?demo=context) — same path as the
    // header Demo button and window.__easyExtrude.demoContext().
    if (new URLSearchParams(location.search).get('demo') === 'context') {
      this._demoCtrl.enter()
    }

    // Non-blocking BFF + Node Editor setup (Phase B)
    this._initBff().catch(err => {
      console.warn('[AppController] BFF init failed (offline mode):', err.message)
    })
  }

  // ── Scene JSON export ─────────────────────────────────────────────────────

  /**
   * Serialises the current scene to a JSON file and triggers a browser download.
   * Includes geometry, bounding boxes, face normals, coordinate frames with world
   * poses, measurement distances, and metadata for every scene object.
   */
  _exportSceneJson() { return this.sayWhile('Writing the model…', this.isHeavy, () => this._writeSceneJson()) }

  _writeSceneJson() {
    const timestamp = fileTimestamp()
    const filename  = `model-${timestamp}.json`
    try {
      downloadSceneJson(
        this._scene,
        (id) => this._service.worldPoseOf(id),
        filename,
      )
      this._uiView.showToast(`Exported: ${filename}`)
    } catch (err) {
      console.error('[AppController] Export failed:', err)
      this._uiView.showToast('Export failed', { type: 'error' })
    }
  }

  /** The layout as one STEP file for a CAD program (ADR-246). What could not go out is said, and stays longer to be read. */
  _exportStep() { return this.sayWhile('Writing the STEP file…', this.isHeavy, () => this._writeStep()) }

  _writeStep() {
    try {
      const shown = this._sceneView.robotStages?.previewStates?.() ?? {}
      const when = new Date().toISOString(), name = this._ctxCtrl.documentName ?? 'layout'
      const what = stepThingsOf(this._scene.objects.values(), {
        poseOf: id => this._service.worldPoseOf(id), armOf: judgedArmOf, jointsOf: id => shown[id]?.joints ?? null,
      })
      const file = stepBytes(name, what, when)
      const left = (file?.left ?? what.left).map(l => `\n• ${l}`).join('')
      if (!file) { this._uiView.showToast(`Nothing here can go into a STEP file.${left}`, { type: 'warn', duration: 15000 }); return }
      const filename = downloadBlob(new Blob([file.bytes], { type: 'model/step' }), name, `-${fileTimestamp()}.step`, 'layout')
      this._uiView.showToast(`Exported: ${filename} (${file.count} ${file.count === 1 ? 'part' : 'parts'})${left && `\nLeft out:${left}`}`, left ? { type: 'warn', duration: 15000 } : {})
    } catch (err) {
      console.error('[AppController] STEP export failed:', err)
      this._uiView.showToast('The STEP file could not be made', { type: 'error' })
    }
  }

  /** What the robots move, as a diagram other people can open and change (ADR-247). */
  _exportFlow() {
    const name = this._ctxCtrl.documentName ?? 'flow', file = flowBpmn(name, flowGraph(this._scene.objects.values()))
    if (!file) {
      this._uiView.showToast('Nothing says what is moved yet. Say it in Scene → Flow.', { type: 'warn', duration: 8000 })
      return
    }
    const when = fileTimestamp()
    const filename = downloadBlob(new Blob([file.text], { type: 'application/xml' }), name, `-${when}.bpmn`, 'flow')
    const left = file.left.map(l => `\n• ${l}`).join('')
    this._uiView.showToast(`Exported: ${filename}. Open it at bpmn.io.${left && `\nLeft out:${left}`}`, { ...(left ? { type: 'warn' } : {}), duration: left ? 15000 : 6000 })
  }

  // ── Scene JSON import ─────────────────────────────────────────────────────

  /**
   * Opens a file picker for .json files, reads the selected file, then shows
   * the import confirmation modal (clear / merge choice).
   * Side-effectful; must only be called from user gestures.
   */
  _triggerImportSceneJson() {
    pickFile('.json', file => {
      const reader = new FileReader()
      reader.onload = (ev) => {
        this._handleImportJsonText(file.name, ev.target.result)
      }
      reader.readAsText(file)
    })
  }

  /**
   * Parses the JSON text and shows the import modal.
   * On confirmation, replaces the whole project with the file's scene, or merges it in.
   * @param {string} filename
   * @param {string} jsonText
   */
  async _handleImportJsonText(filename, jsonText) {
    let parsed
    try {
      parsed = parseImportJson(jsonText)
    } catch (err) {
      if (/"version"\s*:\s*"context\//.test(jsonText)) {
        this._uiView.showToast(`"${filename}" is a saved project — open it with Open ▾ → Open project.`, { type: 'warn' })
        return
      }
      this._uiView.showToast(`Import failed: ${toastReason(err)}`, { type: 'error' })
      return
    }

    const choice = await this._uiView.showImportModal(filename, { closesRequirements: this._ctxService.saysSomething })
    if (choice === null) return    // user cancelled

    const viewContext = {
      camera:    this._camera,
      renderer:  this._sceneView.renderer,
      container: document.body,
    }

    try {
      // Clearing takes the open requirements with the scene they described (ADR-242 D3);
      // `contextLoaded` clears the undo steps, which edited what is gone.
      if (choice === 'clear') this._ctxCtrl.exit()
      const { imported, skipped } = choice === 'clear'
        ? await this._ctxService.replaceWithScene(parsed, viewContext)
        : await this._service.importFromJson(parsed, viewContext, { clear: false })
      // An import is no step of its own, but it is the user's to lose (#499).
      if (imported > 0) this._commandStack.noteUnrecordedWork()
      this._refreshUndoRedoState()
      const msg = skipped > 0
        ? `Imported ${imported} objects (${skipped} skipped)`
        : `Imported ${imported} objects`
      this._uiView.showToast(msg)
    } catch (err) {
      console.error('[AppController] Import failed:', err)
      this._uiView.showToast('Import failed', { type: 'error' })
    }
  }
}

// ── Module-level helpers ──────────────────────────────────────────────────────

/**
 * Returns the mutable handle array used by the grab / move system.
 *
 * - Geometry entities (Solid, Profile, MeasureLine, ImportedMesh, Annotated*):
 *   `obj.corners` — WorldVector3[], positions in world space.
 * - CoordinateFrame: `obj.localOffset` — LocalVector3[], the translation offset
 *   relative to the parent centroid.
 *
 * Using `.corners` on a CoordinateFrame returns undefined (PHILOSOPHY #21 Phase 3).
 * This helper centralises the branching so call sites stay clean.
 *
 * @param {object} obj  scene entity
 * @returns {import('three').Vector3[]}
 */
function _grabHandlesOf(obj) {
  return (obj instanceof CoordinateFrame) ? obj.localOffset : obj.corners
}

/** @typedef {import('../types/context-file').ContextDoc} ContextDoc */
