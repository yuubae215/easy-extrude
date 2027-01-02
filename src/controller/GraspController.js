// @ts-nocheck
/**
 * GraspController — grasp-search verification overlay coordinator (ADR-057).
 *
 * Splits the grasp walkthrough out of ContextController (single responsibility,
 * §1.1) into a dedicated persistent-overlay coordinator parallel to
 * ContextController / PlaceToolController. It is NOT a `setMode()` FSM state
 * (ADR-057 §H / ADR-047 §2.1): orbit / select / grab stay live underneath while
 * the user reads candidates.
 *
 * It consumes a Layout DSL resolved at ONE point (`domain/searchGeometry.js`) and
 * reads / writes ONLY the `context.grasp` uiStore slice. The grasp request is a
 * **query** (geometry is invariant), so it never touches the CommandStack (ADR-054).
 *
 * **Where that DSL comes from changed in ADR-132.** It used to be
 * `ContextService.getCompiled().layoutDsl` and nothing else, on the reading that a
 * scene reverse-compile was out of scope (ADR-054/055). That reading was too wide:
 * ADR-055 BUILT the inverse (`decompileLayout`) and named the non-Context authoring
 * path as its purpose — what it forbids is treating a derived scene as the source of
 * the *document*, not asking the scene where the bodies are. So geometry now comes
 * from the live scene (the same source the robot half always used) and the
 * document's `graspFeature` declarations are joined onto it by `ref`. Two subjects,
 * one source; declarations still owned by the document.
 *
 * The grasp panel lives as the `'grasp'` tab inside the production `ContextLayer`
 * (ADR-057 §B), so the entry is a tab selection — the old top-level
 * `graspPanelOpen` modal flag is gone. `openGrasp()` ensures negotiate mode (the
 * tab's host) then selects the tab.
 *
 * State machine (ADR-057 §State machine — designed before this class): one grasp
 * request's lifecycle is a linear BPMN flow declare→compile→solve→render. The
 * `context.grasp` slice is a discriminated union on `status`
 * (idle / no-layout / compiling / solving / results / error) so illegal states are
 * unrepresentable; this controller is the sole author of every transition
 * (PHILOSOPHY #5). `pose` stays opaque — scoring is built from the contract's
 * `score.objectiveScores` only (ADR-057 §F / §1.3 black box).
 *
 * The uiStore is **injected** (not statically imported) so the FSM transitions
 * unit-test THREE- and dependency-free with a fake store (the `test:context` lane
 * loads with no `node_modules`); AppController passes the real `useUIStore`.
 *
 * Stage-1 spatial ghost (ADR-059): this controller is the **sole owner** of the
 * `GraspGhostView` (PHILOSOPHY #4/#9) — created lazily via the injected
 * `createGhostView` factory (the view imports THREE, so the class itself is never
 * statically imported here, keeping the `test:context` lane THREE-free), updated on
 * candidate hover/select, and disposed on overlay exit / new run. The capability
 * gate (`renderableEndEffectorFrame`) is the pure THREE-free check — a candidate
 * whose pose fails it gets NO ghost and the panel shows an honest caption instead
 * (PHILOSOPHY #11: never fabricate a pose). Hover is a transient view concern kept
 * controller-local — it is deliberately NOT part of the `context.grasp` union
 * (ADR-059 §C: the ghost is a derived projection, not a new FSM).
 */
import { renderableEndEffectorFrame, nearestTargetIndex } from '../view/GraspGhostMath.js'
import { defaultObjectiveWeights } from '../context/GraspDeclarationCatalog.js'
import {
  resolveCameras, selectCamera, cameraCardinality, cameraDeclarationOf, cameraSensingOf, wireCameraOf, withFieldOfView,
  cameraPoseFromViewport, CAMERA_STATE,
} from '../domain/visionCamera.js'
import { createSetCameraCommand } from '../command/SetCameraCommand.js'
import { armCheckPose } from '../context/SensingCheckOffers.js'
import { resolveRobots, selectRobot, robotCardinality, robotForFrameId } from '../domain/robotFrames.js'
import {
  resolveGraspTargets, resolveBodies, selectTarget, targetProjection,
  surfaceSamplesFor, obstaclesExcluding, obstacleLabelsExcluding, facesForGripperKind,
  graspSpecsFor, sendsDerivedSamples,
} from '../domain/graspTargets.js'
import { graspFeatureGaps, GRASP_FEATURE_STATE } from '../domain/graspFeature.js'
import { graspRelationsOf, nameableTcpsOf, relationHandGap, relationCensus, GRASP_RELATION_STATE } from '../domain/graspRelation.js'
import { relationRef } from '../domain/selection.js'
import { massDeclarationGaps } from '../domain/targetMass.js'
import { liftDeclarationGaps } from '../domain/targetLift.js'
import { analysisAvailability } from '../view/GraspPhaseMath.js'
import {
  replayFor, phaseTimeline, replayFrame, replayCaption,
  REPLAY_SUBJECT, returnedSubject, rejectedSubject, sameSubject, subjectLabel,
  struckObstacles, stepStop, sampleStops, playheadAt,
} from '../view/GraspReplayMath.js'
import { prefersReducedMotion } from '../theme/motion.js'
import { wireTargetFor, wireObstacle } from '../domain/graspWire.js'
import { resolveSearchLayout, SOURCE } from '../domain/searchGeometry.js'
import { declarationPicture } from '../view/GraspDeclarationMath.js'
import { mmPointToM, mPointToMM, mToMM } from '../domain/worldUnits.js'
import { needsClientSolvedPreview, previewPayloadFor } from '../domain/robotConfig.js'
import { flangeTargetInBaseFrame } from '../robotics/graspPoseGauge.js'
import { axialToolLengthM, axialToolLengthMm, toolMountOf, toolMountGap } from '../domain/robotTool.js'
import { handOf, handMountGap, wireGripperFromHand, HAND_STATE } from '../domain/robotHand.js'
import { createSetTcpHandCommand } from '../command/SetTcpHandCommand.js'
import { createSetRobotModelCommand } from '../command/SetRobotModelCommand.js'
import { createSetRobotTransfersCommand } from '../command/SetRobotTransfersCommand.js'
import { Solid } from '../domain/Solid.js'
import { createSetFlowNodeCommand } from '../command/SetFlowNodeCommand.js'
import { normalizeFlowNode, withFlowNodeField } from '../domain/flowNode.js'
import { resolveTransfers, transferEndpointRefusal, transferEstimates } from '../domain/transfer.js'
import { carriesThings } from '../domain/flowGraph.js'
import { estimateLine } from '../view/ThroughputEstimateMath.js'
import { taskNameLine } from '../view/TransferTaskMath.js'
import { swingArcPicture, swingArcSignature } from '../view/SwingArcMath.js'
import { isOriginFrame } from '../domain/originFrame.js'
import { CoordinateFrame } from '../domain/CoordinateFrame.js'
import { MeasureLine } from '../domain/MeasureLine.js'
import { robotModelOf, ROBOT_MODEL_STATE } from '../domain/robotModel.js'
import {
  CLIENT_ANALYTIC, dhFromDeclaration, inverseKinematics, representativeSolution,
} from '../robotics/urKinematics.js'
import { glossary, TERM } from '../view/Glossary.js'
import { toastReason } from '../view/ToastReason.js'
import { inputWords } from '../view/InputWords.js'

export class GraspController {
  /**
   * @param {import('./AppController.js').AppController} ctrl
   * @param {{ getState: () => any }} store  injected uiStore (useUIStore)
   * @param {{ createGhostView?: () => import('../view/GraspGhostView.js').GraspGhostView,
   *           robotArms?: Record<string, object>|null }} [deps]
   *        `createGhostView` — lazy GraspGhostView factory (THREE side; absent in
   *        the THREE-free test lane, where the ghost path degrades to a no-op).
   *        `robotArms` — what is derived from each model's bundled URDF
   *        (`robotSkeleton.js` `ROBOT_ARMS`: the `robot.kinematics` declaration —
   *        ADR-127 / DEF-030 —, the label and the reach envelope — ADR-141), keyed
   *        by model id (ADR-179 D4). INJECTED rather than imported because its
   *        source module reads the URDFs through Vite's `?raw`, which the
   *        THREE-free `node --test` lane cannot execute (ADR-088's browser-only
   *        boundary). Absent ⇒ no kinematics key ⇒ ADR-127 D3's naive cone
   *        judgement, exactly as before.
   */
  constructor(ctrl, store, deps = {}) {
    this._ctrl  = ctrl
    this._store = store
    this._createGhostView = deps.createGhostView ?? null
    /**
     * WHICH ARM each model is (ADR-141 / ADR-179 D4) — `ROBOT_ARMS` rows keyed by
     * model id, or null when not injected. Which row a robot reads is decided by
     * its base frame (`_armOf`), never by a global "the arm": with two models in
     * one scene, the arm the search is told about has to be the subject's.
     * @type {Record<string, {id: string, label: string, kinematics: object|null, reach: object|null}>|null}
     */
    this._robotArms = deps.robotArms ?? null
    this._createSampleView = deps.createSampleView ?? null
    /**
     * The 3D swing arcs (ADR-178 S3b) — THREE side, so a factory; absent in the
     * unit lane. Sole owner here; the per-frame reader `_followSwings` feeds it.
     */
    this._createSwingArcView = deps.createSwingArcView ?? null
    /** @type {object|null} */
    this._swingView = null
    /** What the transfers' geometry looked like on the last frame (estimate re-read on change). */
    this._swingSig = null
    /** What the drawn arcs looked like (redraw on change only). */
    this._arcSig = null
    /**
     * Whether this build answers grasp searches with the stub (ADR-117). The
     * all-phase analysis is offered only against the real backend (ADR-157 D6),
     * so the gate needs to know — injected because the build-time flag is read
     * by AppController, the one place that owns it.
     */
    this._stubLane = deps.stubLane === true
    /** @type {object|null} sole-owned grasp-location overlay (ADR-128) */
    this._sampleView = null
    this._createDeclarationView = deps.createDeclarationView ?? null
    /** @type {object|null} sole-owned declaration picture (ADR-152 D2/D6) */
    this._declView = null
    /** focused spec index / hovered face chip — view inputs, never FSM state */
    this._focusedSpec = null
    this._hoverFace = null
    /** @type {object|null} sole-owned spatial ghost (ADR-059) */
    this._ghost = null
    /** transient hovered rank (never in the grasp FSM slice — ADR-059 §C) */
    this._hoverRank = null
    /** where a play started — `{t0 (ms), at0}`; the playhead is a function of the clock (ADR-158 R2) */
    this._playAnchor = null
    /** last loop clock (ms) — a play starts from it */
    this._lastTickMs = 0
    /** the axis position last drawn — a paused replay is not re-written each frame */
    this._appliedAt = null
    /**
     * Which robot a grasp is solved for (ADR-090 Decision 3). The user's CHOICE
     * lives here (the scene owns the roster; this owns the pick), and it is only
     * meaningful with N robots — `selectRobot` resolves 0/1 without it, so the
     * panel shows no selector below two robots (原則 #15).
     * @type {string|null}
     */
    this._selectedRobotId = null
    /** last published `context.robots` signature — change detection, not a source */
    this._robotsSignature = null
    /**
     * Which OBJECT this run is about (ADR-117). The twin of `_selectedRobotId`:
     * the SCENE owns the roster of graspable solids (ADR-132 D1), this owns the pick, and
     * it is only meaningful with N targets (`selectTarget` resolves 0/1 without
     * it, so the panel shows no selector below two — 原則 #15).
     * @type {string|null}
     */
    this._selectedTargetRef = null
    /** last published `context.graspTargets` signature — change detection, not a source */
    this._targetsSignature = null
    /** last published `context.graspRelations` signature — change detection, not a source */
    this._relationsSignature = null
    /**
     * Which CAMERA this search asks "can it be seen" from (ADR-164 D3). The scene
     * owns the roster (a camera is a frame carrying a `camera` declaration); this
     * owns the pick, meaningful only with N cameras — 0 asks nothing, 1 is
     * implicit (`selectCamera`, the robot rule).
     * @type {string|null}
     */
    this._selectedCameraId = null
    /** last published `context.cameras` signature — change detection, not a source */
    this._camerasSignature = null

    const { registerCallback } = store.getState().actions
    registerCallback('onOpenGrasp',          ()       => this.openGrasp())
    registerCallback('onRunGraspSearch',      (params) => this.runGraspSearch(params))
    registerCallback('onRunInterferenceAnalysis', () => this.runInterferenceAnalysis())
    registerCallback('onSelectGraspCandidate', (rank)  => this.selectCandidate(rank))
    registerCallback('onHoverGraspCandidate',  (rank)  => this.hoverCandidate(rank))
    registerCallback('onShowArmCheck',         (ref)   => this.showArmCheck(ref))
    registerCallback('onShowHiddenRobot',      (id)    => this._ctrl._setObjectVisible(id, true))
    registerCallback('onReplayPlay',           ()      => this.playReplay())
    registerCallback('onReplayPause',          ()      => this.pauseReplay())
    registerCallback('onReplayScrub',          (at)    => this.scrubReplay(at))
    registerCallback('onReplayStep',           (dir)   => this.stepReplay(dir))
    registerCallback('onReplayClose',          ()      => this.closeReplay())
    registerCallback('onReplayRejected',       (phase, obstacleIndex) => this.openRejectedReplay(phase, obstacleIndex))
    registerCallback('onSelectCamera',         (id)    => this.selectCamera(id))
    registerCallback('onSetCamera',            (id, camera) => this.setCamera(id, camera))
    registerCallback('onCopyViewToCamera',     (id)    => this.copyViewToCamera(id))
    registerCallback('onSelectRobot',          (id)    => this.selectRobot(id))
    registerCallback('onSelectGraspTarget',    (ref)   => this.selectGraspTarget(ref))
    registerCallback('onSetGraspFeature',      (ref, feature) => this.setGraspFeature(ref, feature))
    registerCallback('onSetMassDeclaration',   (ref, key, value) => this.setMassDeclaration(ref, key, value))
    registerCallback('onPreviewGraspSamples',  () => this.previewGraspSamples())
    registerCallback('onSetRobotHand',         (id, hand) => this.setRobotHand(id, hand))
    registerCallback('onSetRobotModel',        (id, modelId) => this.setRobotModel(id, modelId))
    registerCallback('onSetRobotTransfers',    (id, transfers) => this.setRobotTransfers(id, transfers))
    registerCallback('onSetFlowNodeField',     (id, field, value) => this.setFlowNodeField(id, field, value))
    registerCallback('onFocusGraspSpec',       (i) => this.focusGraspSpec(i))
    registerCallback('onHoverGraspFace',       (face) => this.hoverGraspFace(face))
    registerCallback('onSelectGraspRelation',  (ref) => this.selectRelation(ref))
    registerCallback('onSetGraspTcp',          (ref, tcpRef) => this.setGraspTcp(ref, tcpRef))
    registerCallback('onSetGraspLift',         (ref, lift) => this.setGraspLift(ref, lift))
    registerCallback('onRemoveGraspRelation',  (ref) => this.removeGraspRelation(ref))
    this.refreshRobots()
    this.refreshCameras()
  }

  // ── Camera roster + selection (ADR-164 D3) ───────────────────────────────────

  /** The live camera roster, resolved by the domain's one resolution point. */
  _cameras() {
    const objects = this._ctrl._scene?.objects
    return objects ? resolveCameras(objects.values()) : []
  }

  /** The camera this run asks from, or null (0 cameras, or N with no pick). */
  _selectedCamera() {
    return selectCamera(this._cameras(), this._selectedCameraId)
  }

  /**
   * Publish the camera roster as a DERIVED projection (`context.cameras` — sole
   * writer). Refreshed from the entity lifecycle events and `frameCameraChanged`
   * (AppController); a pick whose camera left the scene is dropped here.
   */
  refreshCameras() {
    const cameras = this._cameras()
    if (this._selectedCameraId && !cameras.some(c => c.id === this._selectedCameraId)) {
      this._selectedCameraId = null
    }
    const selected = selectCamera(cameras, this._selectedCameraId)
    const projection = {
      list:        cameras.map(c => ({ id: c.id, label: c.label, state: cameraDeclarationOf(c.frame).state })),
      selectedId:  selected?.id ?? null,
      cardinality: cameraCardinality(cameras),
      // What the selected camera declares — the grasp panel's ▸ line reads this.
      selected:    selected ? this.cameraDeclarationsOf(selected.id) : null,
    }
    const signature = JSON.stringify(projection)
    if (signature === this._camerasSignature) return
    this._camerasSignature = signature
    this._store.getState().actions.contextSetCameras?.(projection)
  }

  /**
   * Pick the camera the search asks from (panel picker / the camera's own panel).
   * @param {string|null} id
   */
  selectCamera(id) {
    this._selectedCameraId = id ?? null
    this.refreshCameras()
  }

  /**
   * The camera panel's read-model (the VISION domain — ADR-164 D1/D3). `null`
   * when the frame is not a camera.
   *
   * @param {string|null|undefined} frameId
   */
  cameraDeclarationsOf(frameId) {
    const frame = frameId ? this._ctrl._scene?.objects?.get(frameId) : null
    const declaration = cameraDeclarationOf(frame)
    if (!declaration) return null
    const cameras = this._cameras()
    const pose = this._ctrl._service?.worldPoseOf?.(frameId) ?? null
    return {
      id: frameId,
      label: frame.name ?? 'camera',
      ...declaration,
      // What it can sense (ADR-197 D1), and the declaration as stored — an edit of
      // one fact is written over it, so the others stay.
      sensing: cameraSensingOf(frame),
      stored: { ...frame.camera },
      // "Copy the current view" writes a WORLD pose; a parented camera's pose is
      // local to its parent, so the button says why it is off instead (原則 #11).
      parented: frame.parentId != null,
      // Whether the search asks from THIS camera, and how many there are to pick from.
      inSearch: selectCamera(cameras, this._selectedCameraId)?.id === frameId,
      cardinality: cameraCardinality(cameras),
      // What the wire would carry — shown, so the derived viewAxis is checkable.
      wire: wireCameraOf(pose ? { position: pose.position, quaternion: pose.quaternion } : null, declaration),
    }
  }

  /**
   * Declare (or remove) a frame's camera — the field of view, or `null` to make
   * it an ordinary frame again. A frame the DOCUMENT knows is declared there (one
   * doc-edit); a scene-only frame through the scene's writer with an undo record
   * (the ADR-129 split, as `setRobotHand`).
   *
   * @param {string} frameId
   * @param {object|null} camera
   * @returns {boolean}
   */
  setCamera(frameId, camera) {
    return this._writeCamera(frameId, camera, null, camera == null ? 'Remove camera' : 'Set camera')
  }

  /**
   * "Copy the current view" (ADR-081 §5 → the camera's panel, ADR-164 D3): put
   * the camera where the viewport is, looking where it looks, seeing the
   * viewport's rectangle — ONE undoable act. An orthographic viewport has no fov: the
   * camera keeps its declared one and the toast says so. Refused (and said) for a
   * parented camera or when no viewport camera is readable.
   *
   * @param {string} frameId
   * @returns {boolean}
   */
  copyViewToCamera(frameId) {
    const ui = this._ctrl._uiView
    const frame = this._ctrl._scene?.objects?.get(frameId)
    const declaration = cameraDeclarationOf(frame)
    if (!declaration) return false
    if (frame.parentId != null) {
      ui?.showToast?.('This camera hangs from another frame — copy the view onto a world-placed camera, or unparent it first.', { type: 'warn' })
      return false
    }
    const cam = this._ctrl._sceneView?.activeCamera
    cam?.updateMatrixWorld?.()
    const view = cam ? cameraPoseFromViewport({
      position: cam.position ? { x: cam.position.x, y: cam.position.y, z: cam.position.z } : null,
      matrixWorldElements: cam.matrixWorld?.elements ? [...cam.matrixWorld.elements] : null,
      fovDeg: typeof cam.fov === 'number' ? cam.fov : null,
      aspect: typeof cam.aspect === 'number' ? cam.aspect : null,
    }) : null
    if (!view) {
      ui?.showToast?.('The viewport camera cannot be read — nothing was copied.', { type: 'warn' })
      return false
    }
    const camera = view.fov !== null ? withFieldOfView(frame.camera, view.fov) : { ...frame.camera }
    if (view.fov === null) {
      ui?.showToast?.('Map view has no field of view — the pose was copied, the declared field of view is kept.', { type: 'info' })
    }
    return this._writeCamera(frameId, camera, { position: view.position, rotation: view.quaternion }, 'Copy view to camera')
  }

  /** The one write path behind setCamera / copyViewToCamera (the ADR-129 split). */
  _writeCamera(frameId, camera, pose, label) {
    const frame = this._ctrl._scene?.objects?.get(frameId)
    if (!frame) return false
    const declared = this._ctrl._ctxCtrl?.declareFrameCamera?.(frameId, camera, pose) ?? null
    if (declared) {
      Promise.resolve(declared).then(() => this.refreshCameras())
      return true
    }
    const service = this._ctrl._service
    if (typeof service?.setFrameCamera !== 'function') return false
    const before = {
      camera: frame.camera ?? null,
      ...(pose ? { pose: {
        position: { x: frame.translation.x, y: frame.translation.y, z: frame.translation.z },
        rotation: { x: frame.rotation.x, y: frame.rotation.y, z: frame.rotation.z, w: frame.rotation.w },
      } } : {}),
    }
    const after = { camera, ...(pose ? { pose } : {}) }
    const cmd = createSetCameraCommand(frameId, before, after, service, label)
    cmd.execute()
    this._ctrl._commandStack?.push(cmd)
    this.refreshCameras()
    return true
  }

  // ── Robot roster + selection (ADR-090) ───────────────────────────────────────

  /**
   * The live roster, resolved through the domain's single resolution point
   * (§1.1 — this controller never asks "is this frame a robot base?" itself).
   * @returns {import('../domain/robotFrames.js').Robot[]}
   */
  _robots() {
    const objects = this._ctrl._scene?.objects
    return objects ? resolveRobots(objects.values()) : []
  }

  /**
   * The robot this run is about, or null when the cardinality forbids an answer
   * (0 robots, or N with no explicit pick). The rule itself is the domain's named
   * predicate — resolved here, decided there (原則 #25).
   * @returns {import('../domain/robotFrames.js').Robot|null}
   */
  _selectedRobot() {
    return selectRobot(this._robots(), this._selectedRobotId)
  }

  /**
   * WHICH ARM a robot is (ADR-179 D4): its base frame's declaration → the model
   * row → the arm derived from that model's URDF. `arm` is null when no arms were
   * injected (headless) — the model is still declared, only its URDF-derived
   * facts are not available here.
   * @param {import('../domain/robotFrames.js').Robot} robot
   * @returns {{state: 'undeclared', reason: string} | {state: 'declared', model: object, arm: object|null}}
   */
  _armOf(robot) {
    const r = robotModelOf(robot.baseFrame)
    if (r.state === ROBOT_MODEL_STATE.UNDECLARED) return r
    return { ...r, arm: this._robotArms?.[r.model.id] ?? null }
  }

  /**
   * The DH lengths and joint limits the client solves with for ONE robot,
   * DERIVED from the very declaration its request carries (ADR-147 / ADR-179 D4).
   * Null when nothing was declared — then no preview is attempted. A MALFORMED
   * declaration throws rather than degrading to null (原則 #11).
   * @param {import('../domain/robotFrames.js').Robot} robot
   * @returns {{dh: object, jointLimits: {min:number,max:number}[]|null}|null}
   */
  _solverArmOf(robot) {
    const a = this._armOf(robot)
    const kinematics = a.state === ROBOT_MODEL_STATE.DECLARED ? (a.arm?.kinematics ?? null) : null
    const dh = dhFromDeclaration(kinematics)
    return dh ? { dh, jointLimits: kinematics.jointLimits ?? null } : null
  }

  /**
   * The panel's read-model of a robot's model (ADR-179): which arm, its label and
   * envelope — or the reason there is none.
   * @param {import('../domain/robotFrames.js').Robot} robot
   */
  _modelProjection(robot) {
    const a = this._armOf(robot)
    if (a.state === ROBOT_MODEL_STATE.UNDECLARED) return { state: a.state, reason: a.reason }
    return { state: a.state, id: a.model.id, label: a.model.label, reach: a.arm?.reach ?? null }
  }

  /**
   * The arm panel's read-model of a robot's transfers (ADR-178 S2): each
   * declared transfer resolved against the scene (broken ends say which), and
   * the scene objects that may be chosen as an end — every placed thing except
   * a measuring line, a Solid's own origin frame, and what
   * `transferEndpointRefusal` refuses (robot frames, things riding this robot).
   * @param {import('../domain/robotFrames.js').Robot} robot
   */
  _transfersProjection(robot) {
    const objects = [...(this._ctrl._scene?.objects?.values() ?? [])]
    const endpoints = objects
      .filter(o => !(o instanceof MeasureLine) && !(o instanceof CoordinateFrame && isOriginFrame(o)))
      .filter(o => transferEndpointRefusal(o, robot, objects) === null)
      .map(o => ({ id: o.id, label: (typeof o.name === 'string' && o.name) ? o.name : o.id }))
    const estimates = new Map(this._transferEstimates(robot, objects).map(e => [e.key, e]))
    return {
      list: resolveTransfers(robot.baseFrame, objects).map(t => ({
        key: t.key, from: t.from, to: t.to, steps: t.steps, state: t.state,
        missing: [...t.missing], fromLabel: t.fromLabel, toLabel: t.toLabel,
        // ADR-181 S3/S4: the task name derived from the two nodes, worded —
        // and, when they cannot name it yet, the names still possible
        taskName: taskNameLine(t),
        // ADR-178 S3a: the front's estimate, worded (never the cycleTime Fact,
        // never on the contract — D6). null only when the scene cannot be read.
        // …and, under it, whether the azimuth may misread this arm's J1 here
        // (ADR-178 D3 — owner 2026-12-11 chose to say so, not to change the input).
        estimate: estimates.has(t.key)
          ? estimateLine(estimates.get(t.key).estimate, { azimuthError: estimates.get(t.key).azimuthError })
          : null,
      })),
      endpoints,
    }
  }

  /**
   * Per-transfer estimates from the scene as it stands (ADR-178 S3a). Read at
   * each roster refresh — on a landed command, and (S3b, owner 2026-12-11 Q4)
   * on any frame whose swing geometry changed (`_followSwings`), so the number
   * follows a drag — nothing here is cached (原則 #24).
   */
  _transferEstimates(robot, objects) {
    const geo = this._swingGeometry(robot)
    if (!geo) return []
    // The arm's shoulder offset (DH d4, metres) from the kinematics its model
    // declares — the measure of how far the azimuth misses J1 (ADR-178 D3).
    const d4 = this._solverArmOf(robot)?.dh?.d4 ?? null
    return transferEstimates(robot, objects, { ...geo, shoulderOffsetM: d4 })
  }

  /**
   * Where a robot's swings are read from: its base's world pose and each end's
   * world position — the one read both the estimate and the arc use (ADR-178
   * S3b — so the number and the picture are of the same angle).
   * @returns {null|{basePose: object, positionOf: (id: string) => object|null}}
   */
  _swingGeometry(robot) {
    const service = this._ctrl._service
    const pose = service?.worldPoseOf?.(robot.baseFrame.id) ?? null
    if (!pose || !service?.entityWorldPosition) return null
    return {
      basePose: {
        position:   { x: pose.position.x, y: pose.position.y, z: pose.position.z },
        quaternion: { x: pose.quaternion.x, y: pose.quaternion.y, z: pose.quaternion.z, w: pose.quaternion.w },
      },
      positionOf: (id) => service.entityWorldPosition(id),
    }
  }

  /** What the swing arcs show right now (debug / e2e read — ADR-178 S3b). */
  swingArcState() {
    return this._swingView ? this._swingView.state() : { level: 0, arcs: [] }
  }

  /**
   * The per-frame reader of the swings (ADR-178 S3b; owner 2026-12-11 Q4: the
   * arc and the estimate follow a drag, not only its landing).
   *
   * Each frame it reads every robot's transfers' geometry into a short
   * signature. Only when that changes does anything else run:
   *   - the roster (and with it the panel's estimate line) is re-read — the
   *     landing still re-reads too; the per-frame path adds the drag frames,
   *     and nothing heavier than the roster (no grasp search) runs on them;
   *   - the arcs are redrawn: every transfer of the SELECTED robot (its base or
   *     tcp is the active object — Q2), or, when the active object is a
   *     transfer's end, only the transfers that end belongs to (owner
   *     2026-12-11 — so dragging the pallet shows the swing it changes).
   * The arcs' presence rides the selection cue inside the view (Tier F).
   * Nothing here is cached beyond "what did the last frame look like" (原則 #24:
   * every frame re-derives from the scene, never from the last answer).
   * @param {number} t loop clock (seconds)
   */
  _followSwings(t) {
    const scene = this._ctrl._scene
    if (!scene?.objects) return
    const all = [...scene.objects.values()]
    const robots = resolveRobots(all)
    const activeId = scene.activeId ?? null
    const active = robotForFrameId(robots, activeId)
    const parts = []
    const items = []
    for (const robot of robots) {
      const geo = this._swingGeometry(robot)
      if (!geo) continue
      for (const tr of resolveTransfers(robot.baseFrame, all)) {
        const pic = swingArcPicture(
          geo.basePose,
          tr.missing.includes('from') ? null : geo.positionOf(tr.from),
          tr.missing.includes('to') ? null : geo.positionOf(tr.to),
        )
        const key = `${robot.id}/${tr.key}`
        parts.push(`${key}:${swingArcSignature(pic)}`)
        // The selected robot's every transfer, or — with one of its ends
        // selected — only the transfers that end belongs to (owner 2026-12-11).
        const shown = robot === active || (activeId !== null && (tr.from === activeId || tr.to === activeId))
        if (shown && pic) items.push({ key, pic })
      }
    }
    const sig = parts.join(';')
    if (sig !== this._swingSig) {
      const first = this._swingSig === null
      this._swingSig = sig
      if (!first) this.refreshRobots()
    }
    if (!this._createSwingArcView) return
    if (!this._swingView) {
      if (items.length === 0) return
      this._swingView = this._createSwingArcView()
    }
    if (items.length > 0) {
      const arcSig = items.map(i => `${i.key}:${swingArcSignature(i.pic)}:${i.pic.caption}`).join(';')
      if (arcSig !== this._arcSig) { this._arcSig = arcSig; this._swingView.show(items) }
    } else {
      this._arcSig = null   // the fade runs on the last picture; the next one is drawn afresh
    }
    this._swingView.setPresent(items.length > 0, t)
    this._swingView.tick(t)
  }

  /**
   * Declare what a robot, or a person (ADR-248 D3), moves — the whole list (ADR-178 S2). A base the
   * DOCUMENT knows is declared there (one doc-edit, undoable; every end must be
   * an entity the document knows); a scene-only robot is written through the
   * scene's one writer as ONE undoable command. A refusal is said, never silent.
   * @param {string} robotId  base-frame id
   * @param {Array<{from: string, to: string, task?: string|null}>} transfers  ends are scene ids
   * @returns {boolean} whether it was written
   */
  setRobotTransfers(robotId, transfers) {
    const person = this._ctrl._scene?.objects?.get(robotId)
    const robot = this._robots().find(r => r.id === robotId) ?? (carriesThings(person) ? { baseFrame: person } : null)
    if (!robot) return false
    const ui = this._ctrl._uiView
    try {
      // Both writers refuse an end that cannot be one, through the domain's one
      // check (`assertTransferEndpoints`); a refusal throws to the toast below.
      const declared = this._ctrl._ctxCtrl?.declareRobotTransfers?.(robot.baseFrame.id, transfers) ?? null
      if (declared) {
        Promise.resolve(declared).then(() => this.refreshRobots())
        return true
      }
      const service = this._ctrl._service
      if (typeof service?.setRobotTransfers !== 'function') return false
      const before = robot.baseFrame.transfers ? robot.baseFrame.transfers.map(t => ({ ...t })) : null
      if (!service.setRobotTransfers(robot.baseFrame.id, transfers)) return false
      const after = robot.baseFrame.transfers ? robot.baseFrame.transfers.map(t => ({ ...t })) : null
      this._ctrl._commandStack?.push(createSetRobotTransfersCommand(robot.baseFrame.id, before, after, service))
      this.refreshRobots()
      return true
    } catch (e) {
      ui?.showToast?.(`Transfer not set — ${e.message.replace(/^transfers: /, '')}`, { type: 'warn' })
      return false
    }
  }

  /**
   * Set one field of a Solid's node declaration (ADR-181 S1) — or the whole
   * declaration: `field === null` with `value` an object / null (null = not a
   * node). A Solid the DOCUMENT knows is declared there (one doc-edit,
   * undoable); a scene-only Solid is written through the scene's one writer as
   * ONE undoable command. A refusal is said, never silent.
   * @param {string} solidId
   * @param {'kind'|'arrangement'|'moving'|null} field
   * @param {string|boolean|object|null} value
   * @returns {boolean} whether it was written
   */
  setFlowNodeField(solidId, field, value) {
    const solid = this._ctrl._scene?.objects?.get(solidId)
    if (!(solid instanceof Solid)) return false
    const ui = this._ctrl._uiView
    try {
      const before = solid.flowNode ?? null
      const after = field == null ? normalizeFlowNode(value) : withFlowNodeField(before, field, value)
      const declared = this._ctrl._ctxCtrl?.declareFlowNode?.(solidId, after) ?? null
      if (declared) return true
      const service = this._ctrl._service
      if (typeof service?.setFlowNode !== 'function') return false
      if (!service.setFlowNode(solidId, after)) return false
      this._ctrl._commandStack?.push(createSetFlowNodeCommand(solidId, before, solid.flowNode ?? null, service))
      return true
    } catch (e) {
      ui?.showToast?.(`Node not set — ${e.message}`, { type: 'warn' })
      return false
    }
  }

  /**
   * Declare (or clear) WHICH ARM a robot is (ADR-179 D1). A base the DOCUMENT
   * knows is declared there (one doc-edit, undoable); a scene-only robot is
   * written through the scene's one writer as ONE undoable command. The roster
   * re-publishes from `robotModelChanged` / the document edit.
   * @param {string} robotId  base-frame id
   * @param {string|null} modelId
   * @returns {boolean} whether it was written
   */
  setRobotModel(robotId, modelId) {
    const robot = this._robots().find(r => r.id === robotId)
    if (!robot) return false
    const declared = this._ctrl._ctxCtrl?.declareRobotModel?.(robot.baseFrame.id, modelId) ?? null
    if (declared) {
      Promise.resolve(declared).then(() => this.refreshRobots())
      return true
    }
    const service = this._ctrl._service
    if (typeof service?.setRobotModel !== 'function') return false
    const before = robot.baseFrame.robotModel ?? null
    if (!service.setRobotModel(robot.baseFrame.id, modelId)) return false
    this._ctrl._commandStack?.push(createSetRobotModelCommand(robot.baseFrame.id, before, modelId, service))
    this.refreshRobots()
    return true
  }

  /**
   * Publish the roster as a DERIVED projection for the panel
   * (`context.robots` — sole writer, 原則 #4/#5). The scene stays the authority;
   * this is a read-model refreshed from entity lifecycle events (AppController
   * calls it on objectAdded / objectRemoved / objectRenamed), never a second
   * source anything writes back to (§1.1).
   *
   * A selection that no longer resolves (its robot was deleted) is dropped here,
   * so a stale id can never make the gate think a robot is chosen.
   */
  refreshRobots() {
    const robots = this._robots()
    // Drop a dangling selection BEFORE resolving, so the id we keep and the id we
    // publish can never disagree.
    if (this._selectedRobotId && !robots.some(r => r.id === this._selectedRobotId)) {
      this._selectedRobotId = null
    }
    const selected = selectRobot(robots, this._selectedRobotId)
    const projection = {
      // `tcpId` (ADR-164 D1): where this robot's hand is declared — the grasp
      // panel links to the tcp's own N panel instead of editing it.
      // `model` (ADR-179 D4): WHICH ARM each robot is — per row, because two
      // robots in one scene can be different arms.
      list:        robots.map(r => ({ id: r.id, label: r.label, hasTcp: r.hasTcp, tcpId: r.tcpFrame?.id ?? null, model: this._modelProjection(r),
        // ADR-178 S2: what each robot moves, from where to where — per row,
        // because each robot declares its own.
        transfers: this._transfersProjection(r) })),
      // What the SELECTED robot grasps with (ADR-152 D3) — resolved from its tcp,
      // with the contradiction against its mount (if any) already worded. The
      // Grasped card is a view of this; it holds no copy (§1.1).
      hand:        selected ? this._handProjection(selected) : null,
      selectedId:  selected?.id ?? null,
      cardinality: robotCardinality(robots),
    }
    // Publish only on an actual change: this is called from every entity
    // lifecycle event, and a bulk removal (scene clear / reload) would otherwise
    // re-render the panel once per entity with an identical roster.
    const signature = JSON.stringify(projection)
    if (signature === this._robotsSignature) return
    this._robotsSignature = signature
    this._store.getState().actions.contextSetRobots?.(projection)
  }

  /**
   * The panel's read-model of a robot's hand: its resolved state, the hand (mm),
   * the reasons it is unreadable, and the mount contradiction (ADR-152 D3).
   * @param {import('../domain/robotFrames.js').Robot} robot
   */
  _handProjection(robot) {
    const r = handOf(robot)
    const mount = toolMountOf(robot)
    const lengthMm = mount ? (axialToolLengthM(mount) === null ? null : mount.translation.z) : null
    return {
      state: r.state,
      hand: r.hand,
      errors: r.errors,
      mountGap: r.hand ? handMountGap(r.hand, lengthMm) : null,
      toolLengthMm: lengthMm,
    }
  }

  /**
   * Declare (or clear) what the SELECTED robot grasps with (ADR-152 D3). The
   * hand belongs to the robot's tcp, so this goes through the scene's one writer
   * (`SceneService.setTcpHand`) as ONE undoable command, and the panel re-reads
   * the roster from the `tcpHandChanged` event — nothing here keeps a copy.
   *
   * @param {string|null} robotId  null = the search subject
   * @param {object|null} hand  mm; null clears it back to undeclared
   * @returns {boolean} whether it was written
   */
  setRobotHand(robotId, hand) {
    const robots = this._robots()
    const robot = robotId ? robots.find(r => r.id === robotId) : this._selectedRobot()
    const tcp = robot?.tcpFrame ?? null
    if (!tcp) return false
    // A tcp the DOCUMENT knows is declared there (one doc-edit, undoable), or the
    // next document edit would recompile it away (ADR-129's split, by what the
    // entity is). Only a scene-only tcp is written straight to the scene.
    const declared = this._ctrl._ctxCtrl?.declareTcpHand?.(tcp.id, hand) ?? null
    if (declared) {
      Promise.resolve(declared).then(() => this.refreshRobots())
      return true
    }
    const service = this._ctrl._service
    if (typeof service?.setTcpHand !== 'function') return false
    const before = tcp.hand ?? null
    if (!service.setTcpHand(tcp.id, hand)) return false
    this._ctrl._commandStack?.push(createSetTcpHandCommand(tcp.id, before, hand, service))
    this.refreshRobots()
    return true
  }

  /**
   * Pick the robot a grasp search is solved for (panel selector). Only the choice
   * changes — no request is re-run, since the pick is an input to the NEXT run.
   * @param {string|null} id  base-frame entity id
   */
  selectRobot(id) {
    this._selectedRobotId = id ?? null
    this.refreshRobots()
    // Whether the target's grasp is declared for THIS robot's hand changed
    // (ADR-164 D2) — the relation projection carries that gap.
    this.refreshGraspTargets()
  }

  // ── Grasp target roster + selection (ADR-117) ────────────────────────────────

  /**
   * The graspable solids of the LOADED LAYOUT, resolved through the domain's
   * single resolution point (§1.1 — this controller never asks "is this entity
   * graspable?" itself).
   *
   * The roster comes from the Layout DSL — which since ADR-132 D1 is derived from
   * the LIVE SCENE, with the document's declarations joined onto it. This closes
   * the asymmetry this comment used to describe and defer:
   *
   * > the DSL is the canonical extraction point … a solid dragged around in the
   * > viewport does not move its target samples until the doc is recompiled — the
   * > same asymmetry `robot.base` does NOT have (it resolves through `worldPoseOf`).
   * > Noted rather than silently split: closing it means deciding which side owns
   * > object geometry, which is an ADR, not a patch.
   *
   * ADR-132 is that ADR, and the answer is *both, on different halves*: bodies are
   * the scene's, `graspFeature` is the document's (`domain/searchGeometry.js`).
   *
   * The DSL is passed in wherever a caller already has one, so a single run
   * resolves the scene exactly ONCE. Re-deriving per call would let the geometry
   * shift underneath a request between its gate and its payload — the same
   * "input read at two different times" shape ADR-101 removed from pose.
   *
   * @param {object|null} [dsl]
   * @returns {import('../domain/graspTargets.js').GraspTarget[]}
   */
  _graspTargets(dsl = this._loadedLayoutDsl()) {
    return resolveGraspTargets(dsl?.entities)
  }

  /**
   * The object this run is about, or null when the cardinality forbids an answer
   * (0 solids, or N with no explicit pick). Resolved here, decided in the domain
   * (原則 #25).
   * @param {import('../domain/graspTargets.js').GraspTarget[]} [targets]
   * @returns {import('../domain/graspTargets.js').GraspTarget|null}
   */
  _selectedTarget(targets = this._graspTargets()) {
    return selectTarget(targets, this._selectedTargetRef)
  }

  /**
   * Publish the target roster as a DERIVED projection for the panel
   * (`context.graspTargets` — sole writer, 原則 #4/#5). The layout DSL stays the
   * authority; nothing writes back here (§1.1). A pick that no longer resolves
   * (its solid left the layout) is dropped BEFORE resolving, so the ref we keep
   * and the ref we publish can never disagree.
   *
   * Takes the already-resolved layout when the caller has one (a run does), so the
   * projection the panel shows and the payload the run sends come from ONE
   * resolution of the scene rather than two (ADR-132 D1) — two resolutions is how
   * a panel ends up describing geometry the request did not carry, which is the
   * ADR-117 defect in a different costume.
   *
   * @param {{dsl: object|null, refOf?: ReadonlyMap<string,string>|null}} [layout]
   */
  refreshGraspTargets(layout = this._searchLayout()) {
    // One resolution of the scene for both the bodies and their scene ids, so a
    // row's link and its body cannot come from two different reads (ADR-132 D1).
    this._endSearchOnEmptyScene(layout)
    const targets = this._graspTargets(layout?.dsl ?? null)
    if (this._selectedTargetRef && !targets.some(t => t.ref === this._selectedTargetRef)) {
      this._selectedTargetRef = null
    }
    const sceneIdByRef = layout?.refOf
      ? new Map([...layout.refOf].map(([id, ref]) => [ref, id]))
      : null
    const projection = targetProjection(targets, this._selectedTargetRef, sceneIdByRef)
    this._publishRelations(layout, sceneIdByRef, projection.selectedRef)
    const signature  = JSON.stringify(projection)
    if (signature === this._targetsSignature) return
    this._targetsSignature = signature
    this._store.getState().actions.contextSetGraspTargets?.(projection)
  }

  /**
   * A search on screen ends when the scene it was about becomes empty (ADR-189 D6).
   *
   * The results, the ghost and the replay describe objects that are no longer on
   * the screen, and the interference analysis re-checks the results' own request —
   * so without this, "Interference analysis ready" came back for a scene with
   * nothing in it. The slice goes to the same `no-layout` a Run would reach now;
   * the analysis needs `results`, so it stops being offered (its freshness is
   * derived from the request, nothing else to clear). Only an EMPTIED scene
   * (geometry source = scene, no dsl — ADR-189 D5), never the document lane.
   * Called from `refreshGraspTargets`, which every add / remove burst and every
   * document edge already run (the event owns the refresh — 原則 #32).
   *
   * @param {{dsl: object|null, geometrySource?: string}|null|undefined} layout
   */
  _endSearchOnEmptyScene(layout) {
    if (layout?.dsl || layout?.geometrySource !== SOURCE.SCENE) return
    const cur = this._store.getState().context.grasp
    if (!cur || cur.status === 'no-layout') return
    this._clearGhost()
    this._endReplay()
    this._store.getState().actions.contextSetGrasp({ status: 'no-layout' })
  }

  /**
   * Another scene was opened (Issue 609): a search on screen was about the one before, and its
   * candidates name things that are gone.
   */
  endSearch() {
    this._sceneTurn = (this._sceneTurn ?? 0) + 1   // an answer still on its way is for the old scene
    this._clearGhost()
    this._endReplay()
    this._selectedTargetRef = null
    this._store.getState().actions.contextSetGrasp(null)
    this._store.getState().actions.contextSetGraspAnalysis?.(null)
  }

  // ── Grasp relations (ADR-164 D2) ─────────────────────────────────────────────
  //
  // The relation (object × tcp) is DERIVED from the document's grasp declaration
  // and the live scene — never stored. These readers resolve it from the same one
  // resolution of the scene the search uses (`_searchLayout`), so the Outliner
  // row, the relation's panel, its 3-D pair and the Run gate cannot describe two
  // different scenes (ADR-132 D1).

  /**
   * @param {{dsl: object|null}} layout  one `_searchLayout()` result
   * @returns {import('../domain/graspRelation.js').GraspRelation[]}
   */
  _relations(layout) {
    return graspRelationsOf({
      docDsl:   this._ctrl._ctxService?.getCompiled?.()?.layoutDsl ?? null,
      sceneDsl: layout?.dsl ?? null,
    })
  }

  /**
   * The layout ref of the search subject's tcp, or null when there is no subject
   * or the geometry did not come from the scene (no ref reading to ask).
   * @param {{refOf?: ReadonlyMap<string,string>|null}} layout
   */
  _subjectTcpRef(layout) {
    const tcpId = this._selectedRobot()?.tcpFrame?.id ?? null
    return tcpId ? (layout?.refOf?.get(tcpId) ?? null) : null
  }

  /** Publish `context.graspRelations` (sole writer — 原則 #4). */
  _publishRelations(layout, sceneIdByRef, targetRef) {
    const relations = this._relations(layout)
    const idOf = (ref) => (ref ? (sceneIdByRef?.get(ref) ?? null) : null)
    const target = relations.find(r => r.objectRef === targetRef) ?? null
    const projection = {
      list: relations.map(r => ({
        ...r,
        // A broken side has no scene id — and must not borrow one by ref from an
        // entity of another kind (the ref of a tcp that became a plain frame).
        objectSceneId: r.state === GRASP_RELATION_STATE.BROKEN_OBJECT ? null : idOf(r.objectRef),
        tcpSceneId:    r.state === GRASP_RELATION_STATE.OK ? idOf(r.tcpRef) : null,
      })),
      ...relationCensus(relations),
      tcps: nameableTcpsOf(layout?.dsl).map(t => ({ ...t, sceneId: idOf(t.ref) })),
      targetHandGap: relationHandGap(target, this._subjectTcpRef(layout)),
    }
    const signature = JSON.stringify(projection)
    if (signature === this._relationsSignature) return
    this._relationsSignature = signature
    this._store.getState().actions.contextSetGraspRelations?.(projection)
  }

  /**
   * The scene entities a relation relates — its object and its named tcp, as far
   * as each is still on the screen. What `SelectionManager` lights and claims
   * when the relation is selected. Fresh on every call (原則 #23): the painter
   * runs on a selection change, which need not follow any refresh.
   *
   * @param {string} objectRef
   * @returns {string[]} scene ids (0, 1 or 2)
   */
  relationSceneIds(objectRef) {
    const layout = this._searchLayout()
    if (!layout.refOf) return []
    const idByRef = new Map([...layout.refOf].map(([id, ref]) => [ref, id]))
    const rel = this._relations(layout).find(r => r.objectRef === objectRef)
    // Not declared yet (reached by ▸ to declare a first grasp): the object alone
    // is the honest pair — the hand side does not exist.
    if (!rel) return [idByRef.get(objectRef)].filter(Boolean)
    const ids = []
    if (rel.state !== GRASP_RELATION_STATE.BROKEN_OBJECT) ids.push(idByRef.get(rel.objectRef))
    if (rel.state === GRASP_RELATION_STATE.OK) ids.push(idByRef.get(rel.tcpRef))
    return ids.filter(Boolean)
  }

  /**
   * Select a grasp relation (the Outliner's relation row — ADR-164 D2). The
   * relation's object also becomes the object the search is about: the
   * relation's panel edits HOW that object is grasped, and the 3-D declaration
   * picture draws the search target — two subjects here would let the panel edit
   * one object while the viewport draws another (the entrance writes the subject
   * — the ADR-130 D2 precedent).
   *
   * @param {string} objectRef
   */
  selectRelation(objectRef) {
    if (!objectRef) return
    const layout = this._searchLayout()
    if (this._graspTargets(layout.dsl).some(t => t.ref === objectRef)) {
      this.selectGraspTarget(objectRef)
    }
    // The same rule for the other side: a relation that names a hand on the
    // screen makes that hand's robot the subject, so the spec editor judges
    // usability against the hand the grasp is FOR, and the Run gate's "declared
    // for another robot" cannot fire for the relation the user just picked.
    const rel = this._relations(layout).find(r => r.objectRef === objectRef)
    if (rel?.state === GRASP_RELATION_STATE.OK && layout.refOf) {
      const tcpId = [...layout.refOf].find(([, ref]) => ref === rel.tcpRef)?.[0] ?? null
      const robot = robotForFrameId(this._robots(), tcpId)
      if (robot && robot.id !== this._selectedRobotId) this.selectRobot(robot.id)
    }
    this._ctrl._selMgr?.selectOnly(relationRef(objectRef))
  }

  /**
   * Name (or re-point, or un-name) the tcp a grasp is for (ADR-164 D2). The
   * document owns it — handed to the one doc-edit entry point, re-derived after.
   *
   * @param {string} objectRef
   * @param {string|null} tcpRef
   */
  setGraspTcp(objectRef, tcpRef) {
    const ctxCtrl = this._ctrl._ctxCtrl
    if (typeof ctxCtrl?.setGraspTcp !== 'function') return
    return Promise.resolve(ctxCtrl.setGraspTcp(objectRef, tcpRef))
      .then(() => this.refreshGraspTargets())
  }

  /**
   * Declare (or clear) how the relation's object is lifted out (ADR-164 D4) —
   * the relation's own field, through the one doc-edit entry point.
   *
   * @param {string} objectRef
   * @param {{along:string, distance:number}|null} lift
   */
  setGraspLift(objectRef, lift) {
    const ctxCtrl = this._ctrl._ctxCtrl
    if (typeof ctxCtrl?.setGraspLift !== 'function') return
    return Promise.resolve(ctxCtrl.setGraspLift(objectRef, lift))
      .then(() => this.refreshGraspTargets())
  }

  /**
   * Remove a whole grasp relation from the document (ADR-164 D4) — the exit of a
   * relation whose object is gone. Clearing only the where (`setGraspFeature`
   * null) would leave a relation that still names its hand or lift.
   *
   * @param {string} objectRef
   */
  removeGraspRelation(objectRef) {
    const ctxCtrl = this._ctrl._ctxCtrl
    if (typeof ctxCtrl?.removeGraspRelation !== 'function') return
    return Promise.resolve(ctxCtrl.removeGraspRelation(objectRef))
      .then(() => this.refreshGraspTargets())
  }

  /**
   * Pick the object a grasp search is solved for (panel selector). Only the choice
   * changes — the pick is an input to the NEXT run, never a re-run trigger.
   * @param {string|null} ref  Layout DSL entity ref
   */
  selectGraspTarget(ref) {
    this._selectedTargetRef = ref ?? null
    this.refreshGraspTargets()
  }

  /**
   * Declare (or clear) WHERE the target should be grasped (ADR-119 D2 / ADR-128).
   *
   * The declaration belongs to the DOCUMENT, so this does not keep a copy: it
   * hands the change to `ContextController.setGraspFeature` — the one doc-edit
   * entry point (原則 #1) — and re-derives the roster projection once the
   * recompile has produced a new Layout DSL. Reading the projection back out of
   * the recompiled document rather than optimistically writing what we just sent
   * is what keeps this a projection and not a second source (§1.1): if the edit
   * fails, the panel shows what the document still says, not what we hoped.
   *
   * @param {string} ref  Layout DSL entity ref of the Solid
   * @param {object|null} feature  the declaration, or null to clear it
   */
  setGraspFeature(ref, feature) {
    const ctxCtrl = this._ctrl._ctxCtrl
    if (typeof ctxCtrl?.setGraspFeature !== 'function') return
    // The declaration belongs to a DOCUMENT (ADR-119). An object only on the
    // screen — with or without a document loaded — is brought into it by this
    // same press (ADR-159); the path that decides is `ContextController`'s.
    return Promise.resolve(ctxCtrl.setGraspFeature(ref, feature))
      .then(() => this.refreshGraspTargets())
  }

  /**
   * Declare (or clear) what the target weighs / where its weight sits
   * (ADR-121 / ADR-156). Same path as `setGraspFeature`: the document owns it,
   * this keeps no copy and re-derives the roster after the recompile.
   *
   * @param {string} ref  Layout DSL entity ref of the Solid
   * @param {'mass'|'centerOfMass'} key
   * @param {number|object|null} value  null clears it (undeclared — never a default)
   */
  setMassDeclaration(ref, key, value) {
    const ctxCtrl = this._ctrl._ctxCtrl
    if (typeof ctxCtrl?.setMassDeclaration !== 'function') return
    return Promise.resolve(ctxCtrl.setMassDeclaration(ref, key, value))
      .then(() => this.refreshGraspTargets())
  }

  // ── Declarations by OWNER (ADR-164 D1) ───────────────────────────────────────
  //
  // The N panel shows, for the entity you selected, the declarations that entity
  // owns. These two readers are what it asks — read on demand from the same one
  // resolution of the scene the search uses (`_searchLayout`), so the panel and
  // the request can never describe two different objects (ADR-132 D1). Neither
  // keeps a copy: the document (mass) and the tcp (hand) stay the authorities.

  /**
   * What the object with this scene id declares about itself — its mass and
   * centre of mass (the WORKPIECE domain). `null` when the entity is not a body the
   * search can express (not a Solid, a zero-extent one, or a scene the
   * decompiler could not read): there is then nothing to declare on it, which is
   * different from "declared nothing" (原則 #31).
   *
   * @param {string|null|undefined} sceneId
   * @returns {{ref:string, massProperties:object, hand:object|null}|null}
   */
  workDeclarationsOf(sceneId) {
    if (!sceneId) return null
    const { dsl, refOf } = this._searchLayout()
    const ref = refOf?.get(sceneId) ?? null
    if (!ref) return null
    // The things a grasp can be FOR (containers excluded) — the same population
    // the target picker offers, so 'this object has a mass editor' and 'this
    // object can be searched' never disagree.
    const body = resolveGraspTargets(dsl?.entities).find(t => t.ref === ref) ?? null
    if (!body) return null
    // The hand of the search subject rides along only to word what suction hold
    // is still missing (ADR-156) — it is shown, not edited, here.
    const subject = this._selectedRobot()
    return {
      ref,
      massProperties: body.massProperties,
      hand: subject ? handOf(subject).hand : null,
    }
  }

  /**
   * What can be asked of this part — every camera ("can it see it"), every
   * robot ("can it reach it", "without touching anything"), its hand ("can it grip it") and every other box ("how much room is there", ADR-262) in the scene, by scene id with the document
   * ref when it has one (ADR-197 S1b). The panel joins them with the document's
   * checks. A camera that waits for a value is only on the document (`id: null`); it can be
   * asked before the value is decided (ADR-208). An empty list is "no camera and no robot", which the panel says.
   *
   * @param {string} partId  scene id of a Solid, or of a place to look at — which only a
   *   camera is asked about (ADR-208)
   */
  sensingDevicesFor(partId) {
    const ctxService = this._ctrl._ctxService
    const refOf = id => this._ctrl._ctxCtrl?.refForSceneId?.(id) ?? null
    const cameras = [
      ...this._cameras().map(c => ({ kind: 'camera_sees', id: c.id, ref: refOf(c.id), label: c.label, wrist: c.frame.parentId != null && this._robots().some(r => [r.flangeFrame?.id, r.tcpFrame?.id].includes(c.frame.parentId)) })),
      ...(ctxService?.camerasNotDrawn?.() ?? []).map(c => ({ kind: 'camera_sees', id: null, ...c })),
    ]
    const putPlaces = (ctxService?.putPlaces?.() ?? []).map(({ ref, name }) => ({ ref, name }))
    const about = { partId, partRef: refOf(partId) }
    const places = ctxService?.lookPlaces?.() ?? []
    if (places.some(p => p.id === partId)) return { ...about, isPlace: true, places: [], devices: cameras }
    return {
      ...about,
      isPlace: false,
      places: places.filter(p => p.id !== null && p.partRef !== null && p.partRef === about.partRef).map(({ id, ref, name }) => ({ id, ref, name })),
      devices: [
        ...cameras,
        ...this._robots().flatMap(r => ['robot_reach', 'collision_free'].map(kind => ({ kind, id: r.baseFrame.id, ref: refOf(r.baseFrame.id), label: r.label }))),
        ...this._robots().filter(r => r.hasTcp).map(r => ({ kind: 'hand_fits', id: r.tcpFrame.id, ref: refOf(r.tcpFrame.id), label: r.label })),
        ...this._robots().filter(r => r.hasTcp).flatMap(r => {
          const robot = { id: r.baseFrame.id, ref: refOf(r.baseFrame.id), label: r.label }
          return [{ kind: 'can_grip', ...robot }, ...putPlaces.flatMap(place => ['can_place', 'can_carry', 'stays_held', 'joints_keep_up'].map(kind => ({ kind, ...robot, place })))]
        }),
        ...[...this._ctrl._scene.objects.values()].filter(o => o instanceof Solid && o.id !== partId).map(o => ({ kind: 'gap_between', id: o.id, ref: refOf(o.id), label: o.name })),
      ],
    }
  }

  /**
   * What the robot whose tcp has this scene id grasps with (the HAND domain).
   * `null` when the frame is not a robot's tcp.
   *
   * @param {string|null|undefined} frameId
   * @returns {{robotId:string, label:string, state:string, hand:object|null,
   *            errors:string[], mountGap:string|null, toolLengthMm:number|null}|null}
   */
  handDeclarationsOf(frameId) {
    const robot = robotForFrameId(this._robots(), frameId)
    if (!robot || robot.tcpFrame?.id !== frameId) return null
    return { robotId: robot.id, label: robot.label, ...this._handProjection(robot) }
  }

  /**
   * Draw the points this run WOULD send, on the object itself (ADR-128).
   *
   * Driven by the panel (it knows when the object, its declaration or the hand
   * changed). The hand kind is read from the search subject's tcp (ADR-152 D3),
   * so the overlay answers "what would Run send right now".
   *
   * Deliberately draws the SAMPLES rather than a highlight of the declared faces:
   * a picture of the intent could drift from the payload, and a picture that
   * drifts from the payload is how ADR-117 shipped a panel describing geometry
   * the request never carried.
   *
   */
  previewGraspSamples() {
    // The hand kind is the search subject's declared hand (ADR-152 D3) — the
    // same source the request reads, not a panel form value.
    const gripperKind = handOf(this._selectedRobot()).hand?.kind ?? null
    const target = this._selectedTarget()
    if (!target || !this._createSampleView) { this._sampleView?.clear(); return }

    let samples
    try {
      // What Run would send: every usable spec's approach grid, plus the derived
      // faces only when they ride too (ADR-152 D1 — `sendsDerivedSamples`).
      samples = [
        ...graspSpecsFor(target, gripperKind ?? null).flatMap(sp => sp.samples),
        ...(sendsDerivedSamples(target.feature) ? surfaceSamplesFor(target, gripperKind ?? null) : []),
      ]
    } catch {
      // An undeclared hand kind throws by design (ADR-118) — the panel's gap list
      // already says so, and an overlay is not the place to learn it.
      this._sampleView?.clear()
      return
    }
    if (!this._sampleView) this._sampleView = this._createSampleView()
    const d = target.dimensions
    this._sampleView.show(samples, {
      declared: target.feature?.state === GRASP_FEATURE_STATE.DECLARED_SPECS,
      extent:   Math.min(d.x, d.y, d.z),
      // The line on each sample is the subject's tool, so the flange's height
      // against a bin's rim is visible before Run (ADR-155 D3).
      toolLengthMm: axialToolLengthMm(this._selectedRobot()),
    })
    this._showDeclaration()
  }

  /**
   * Which spec the panel is editing (ADR-152 D6: 3D draws the ONE focused spec;
   * N arrows at once bury the words). A view input, not FSM state (ADR-059 §C).
   * @param {number|null} index
   */
  focusGraspSpec(index) {
    this._focusedSpec = Number.isInteger(index) ? index : null
    this._showDeclaration()
  }

  /**
   * The face chip under the pointer (ADR-152 D2 "指す前に光る") — painted on
   * the object so "+x" is answered before anything is run. The reverse — clicking
   * a face in 3D to DECLARE it — is 未実装 (DEF-047: it widens the selection owner,
   * ADR-099, from entities to faces).
   * @param {string|null} face
   */
  hoverGraspFace(face) {
    this._hoverFace = face ?? null
    this._showDeclaration()
  }

  /**
   * Redraw the declaration picture from the RESOLVED values (the ones the
   * request is built from — ADR-128 D1): the selected target and its specs, the
   * search subject's hand and mount. Pure picture in `GraspDeclarationMath`;
   * this only chooses the inputs and hands them to the sole-owned view.
   */
  _showDeclaration() {
    const target = this._selectedTarget()
    if (!target || !this._createDeclarationView) { this._declView?.clear(); return }
    const robot = this._selectedRobot()
    const hand = handOf(robot).hand
    const toolLengthMm = axialToolLengthMm(robot)
    const specs = target.feature?.specs ?? []
    const spec = this._focusedSpec != null ? (specs[this._focusedSpec] ?? null) : null
    let picture
    try {
      picture = declarationPicture({ target, spec, specs, hand, toolLengthMm, hoverFace: this._hoverFace ?? null })
    } catch {
      this._declView?.clear()
      return
    }
    if (!this._declView) this._declView = this._createDeclarationView()
    this._declView.show(picture)
    this._lastPicture = picture
  }

  /**
   * Read-only summary of the declaration picture now on screen — the e2e's way to
   * ask "is +x answered on the object" without reading pixels (ADR-152 D2/D6).
   * @returns {{labels: string[], hover: boolean, focused: string[]}|null}
   */
  declarationSnapshot() {
    const p = this._declView ? this._lastPicture : null
    if (!p) return null
    return {
      labels: p.faceLabels.map(l => l.text),
      hover: !!p.hover,
      focused: p.focused ? Object.keys(p.focused).filter(k => p.focused[k] != null) : [],
    }
  }

  /** Dispose the sample and declaration overlays (panel close / context end — 原則 #9). */
  disposeSampleView() {
    if (this._sampleView) {
      this._sampleView.dispose()
      this._sampleView = null
    }
    if (this._declView) {
      this._declView.dispose()
      this._declView = null
    }
  }

  // ── Entry: the grasp panel, beside the robot it is about (ADR-105 D5 / ADR-106 D3) ──

  /**
   * Open the grasp panel. Guarded on a renderable layout — a blank /
   * requirements-only doc has none, so we guide the user instead of seeding a
   * panel that can never Run (PHILOSOPHY #11).
   *
   * **No longer opens the floor first (ADR-106 D3).** The panel used to be the
   * `'grasp'` tab of the negotiation overlay, so reaching it meant entering a
   * negotiation — "can this robot pick this up" is a question with ONE owner
   * (the solver answers it) routed through the room built for questions with
   * several. It lives in the N panel now, next to the selected robot, which is
   * what closes the `place → see if it reaches → place again` loop.
   *
   * **No longer auto-loads a starter example (ADR-132 D4).** This method used to
   * treat "no context loaded" as "nothing to lose" and quietly load
   * `cell_robotics`, which goes through `loadContext` — a FULL scene replacement
   * (ADR-131 D3 keeps the full clear there, correctly, because loading a document
   * IS a replacement). The premise was wrong: `loaded` is a fact about the
   * DOCUMENT, and the user's work lives in the SCENE. Anyone who modelled a robot
   * and an object without starting a Context lost all of it by pressing the button
   * that was supposed to search it, and the starter's own entities (「TCP 教示点
   * pick / place」) appeared in its place — a scene swap that read as a crash.
   *
   * The auto-load existed only because the search could not see a scene that no
   * document had produced. D1 removed that constraint, so the branch is gone
   * rather than guarded: a guarded destructive path is still a destructive path
   * one condition away, and the starter loader on `ContextController` is deleted
   * with it so the next entrance cannot reach for it (the ADR-102 move — take the
   * verb out of the vocabulary, name included).
   */
  openGrasp() {
    // The entrance WRITES the subject (ADR-130 D2). Until it did, the gate above
    // the button demanded a robot selection and this method never read one: with
    // N robots the panel then asked "which one?" about a robot the user had just
    // picked in the Outliner. Two sources for one premise, and the one the run
    // consults was not the one the user was told to set (原則 #1 / §1.1).
    //
    // ADR-130 needed this to run before a branch that could replace the scene;
    // ADR-132 D4 removed that branch, so there is only one path now. The order is
    // still deliberate — `_openGraspPanel` publishes the roster projection, and it
    // must publish the subject this line just adopted, not the previous one.
    this._adoptSelectionAsSubject()
    this._openGraspPanel()
  }

  /**
   * Take the selected frame's robot as this search's subject, if the selection
   * names one (ADR-130 D2).
   *
   * A selection that is NOT a robot frame leaves the current subject alone
   * rather than clearing it: the entrance is only reachable from a robot
   * selection or from an already-live search, and clearing on anything else
   * would make "click the object you want to grasp" silently un-pick the robot —
   * the very coupling this ADR removes.
   *
   * Which robot a frame belongs to is the domain's named predicate
   * (`robotForFrameId`); this method only supplies the id (原則 #25).
   */
  _adoptSelectionAsSubject() {
    const selectedId = this._ctrl._activeObj?.id ?? null
    const robot = robotForFrameId(this._robots(), selectedId)
    if (robot) this._selectedRobotId = robot.id
  }

  /**
   * Guard on a renderable layout, then seed the idle FSM slice and surface the N
   * panel that hosts it.
   *
   * "Renderable" now means the LIVE SCENE has bodies (ADR-132 D1), so the guidance
   * below fires only on a genuinely empty scene — not, as before, on every scene
   * that happened to have no Context document behind it.
   */
  _openGraspPanel() {
    const layout = this._layoutMeta()
    if (!layout) {
      this._ctrl._uiView.showToast(this._nothingToSearchMessage(this._searchLayout()), { type: 'warn' })
      return
    }

    this._clearGhost()   // idle carries no candidate to ghost (ADR-059 §B-5)
    this.refreshRobots() // the panel's selectors read fresh rosters on open
    this.refreshGraspTargets()
    const ui = this._store.getState().actions
    ui.contextSetGrasp({ status: 'idle', layout })
    // The seeded slice IS the panel's availability (NPanel renders it while
    // `context.grasp` is non-null), so the only thing left is to make sure the
    // host panel is on screen — an entrance that lands nowhere visible is a
    // silent no-op (原則 #11).
    ui.setNPanelVisible(true)
  }

  // ── Run: declare → compile (round-trip verify) → solve (BFF delegates) ────────

  /**
   * Run the UI → DSL → BFF → grasp-search walkthrough as a linear FSM:
   *   compiling  — BFF reproduces the scene from the same DSL (round-trip verify)
   *   solving    — BFF stamps contractVersion + delegates to the external solver
   *   results    — ranked candidates returned (empty array = no feasible pose, OK)
   *   error      — stage('compile'|'solve'|'bff') with httpStatus + details
   * Not a doc mutation (a query — geometry invariant), so it never touches the
   * CommandStack. Failures surface their *reason* (400/502/503) — never a silent
   * no-op (PHILOSOPHY #11).
   *
   * @param {{ weights?: Record<string,number>, topN?: number,
   *           gripper?: object|null }} [params]
   */
  async runGraspSearch(params = {}) {
    const ctrl = this._ctrl
    const ui   = this._store.getState().actions

    // Guard: Run is disabled mid-flight (no overlapping requests — §State machine).
    const cur = this._store.getState().context.grasp
    if (cur?.status === 'compiling' || cur?.status === 'solving') return

    // Keep the outgoing run's funnel so the next results can show the delta
    // ("did my tweak work?") — an explicitly derived carry-over, not a second
    // source: the wire truth for the new run is res.diagnostics below.
    const prevDiagnostics = cur?.status === 'results' ? (cur.diagnostics ?? null) : null

    // A new run invalidates the previous run's ghost (ADR-059 §B-5).
    this._clearGhost()

    // Resolve the search geometry ONCE for this run (ADR-132 D1). Every gate and
    // the payload below read this same snapshot, so the scene cannot shift between
    // "we checked there was a target" and "here is that target's geometry".
    const resolved = this._searchLayout()
    const dsl = resolved.dsl
    if (!dsl) {
      ui.contextSetGrasp({ status: 'no-layout' })
      ctrl._uiView.showToast(this._nothingToSearchMessage(resolved), { type: 'warn' })
      return
    }
    const layout = {
      version:  dsl.version,
      entities: (dsl.entities ?? []).length,
      geometrySource:    resolved.geometrySource,
      declarationSource: resolved.declarationSource,
      unconvertible:     resolved.warnings.length,
    }

    // Guard: a grasp is solved FOR a robot (ADR-090 Decision 4). With no robot in
    // the scene — or N robots and no explicit pick — there is no premise to solve
    // against, and omitting `robot` from the request would let core/ fall back to
    // its default `Robot(base=(0,0,0), reach_max=inf, wrist_cone=π)`: an infinite-
    // reach ghost standing at the origin, whose "candidates" are unexecutable on
    // any real cell (ADR-090 §力学(3)). Stop with the reason instead (#11) — the
    // input is never consumed silently.
    const robotEntity = this._selectedRobot()
    const robot = robotEntity ? this._resolveRobotDeclaration(robotEntity) : {}
    if (!robotEntity || robot.base === undefined) {
      const robots = this._robots()
      const reason = robots.length === 0
        ? `No robot in the scene — add one (${inputWords('ADD_ROBOT')}) before searching for a grasp.`
        : !robotEntity
          ? `${robots.length} robots in the scene — pick which one to solve for.`
          : `Robot "${robotEntity.label}" has no resolvable base pose — place it in the scene first.`
      ui.contextSetGrasp({ status: 'no-robot', layout, reason, robotCount: robots.length })
      ctrl._uiView.showToast(reason, { type: 'warn' })
      return
    }

    // Guard: WHICH ARM the subject is must be declared (ADR-179 D2). An older
    // document has no model, and solving it as a UR5e would be the default the
    // ADR refuses ("declared UR5e" and "nobody wrote it" stay distinct — 原則 #31).
    // Stop with the reason instead (#11).
    const subjectArm = this._armOf(robotEntity)
    if (subjectArm.state === ROBOT_MODEL_STATE.UNDECLARED) {
      const reason = `Robot "${robotEntity.label}": ${subjectArm.reason}`
      ui.contextSetGrasp({ status: 'no-robot', layout, reason, robotCount: this._robots().length })
      ctrl._uiView.showToast(reason, { type: 'warn' })
      return
    }
    const subjectKinematics = subjectArm.arm?.kinematics ?? null

    // Guard: the robot/gripper interface must be declared (ADR-151 D7). The tool
    // length is derived from the robot's tcp — its tool mount — so a robot with
    // no tcp has no tool to solve for, and a mount that is not straight along
    // the flange +Z cannot be said on the wire yet (stage 1). Filling in 150 mm
    // or 0 here would make "declared" and "nobody thought about it" the same
    // number (原則 #31); stop with the reason instead (#11).
    const mountGap = toolMountGap(robotEntity)
    if (mountGap) {
      ui.contextSetGrasp({ status: 'no-robot', layout, reason: mountGap, robotCount: this._robots().length })
      ctrl._uiView.showToast(mountGap, { type: 'warn' })
      return
    }

    // Guard: the robot's HAND (ADR-152 D3). It is read from the tcp — the one
    // source the drawn tool also reads — never from the panel's form. Undeclared
    // is a legitimate state (no gripper rides; the grasp gate passes everything,
    // and the arm draws the bare rod core/ then judges). Unreadable, or
    // contradicting the mount, stops here with the reason (原則 #11) — correcting
    // either fact would hide which one was meant.
    const handProj = this._handProjection(robotEntity)
    const handGap = handProj.state === HAND_STATE.MALFORMED
      ? `The hand declared on "${robotEntity.label}" cannot be read — ${handProj.errors[0]}`
      : handProj.mountGap
    if (handGap) {
      ui.contextSetGrasp({ status: 'no-robot', layout, reason: handGap, robotCount: this._robots().length })
      ctrl._uiView.showToast(handGap, { type: 'warn' })
      return
    }
    const hand = handProj.hand
    const gripperKind = hand?.kind ?? null

    // Guard: a grasp is solved for a robot AND an object (ADR-117). Sending no
    // `target` is what made every run through the UI dead-but-green: core/'s
    // adapter defaults an absent target to zero surface samples, so
    // `generate_candidates` yields nothing and the answer is always
    // `candidatesGenerated: 0` — a number that looks like a legitimate verdict
    // (原則 #31). Worse, the panel's 0-candidate copy then tells the user to fix
    // the layout's geometry, which the request never carried. Stop with the real
    // reason instead of shipping a search that cannot succeed (#11).
    this.refreshGraspTargets(resolved)
    const targets      = this._graspTargets(dsl)
    const targetEntity = this._selectedTarget(targets)
    if (!targetEntity) {
      const reason = targets.length === 0
        ? 'Nothing to pick up — no solid in the scene has graspable geometry.'
        : `${targets.length} graspable objects in the scene — pick which one to grasp.`
      ui.contextSetGrasp({ status: 'no-target', layout, reason, targetCount: targets.length })
      ctrl._uiView.showToast(reason, { type: 'warn' })
      return
    }

    // Guard: the WHERE-to-grasp declaration must be readable and usable by the
    // declared hand (ADR-119 D2/D3, ADR-128). Two failures live here and both
    // would otherwise come back as a well-formed `candidatesGenerated: 0`:
    //   · an unreadable declaration — degrading it to the derived faces would be
    //     "you declared and we ignored you", the exact lie D3 forbids;
    //   · a single face under a parallel jaw — `core/` measures the opening from
    //     these very samples, so one face reports almost no width and the gate
    //     passes hands that cannot close (the ADR-118 defect, re-entered through
    //     the declaration's front door).
    const featureGaps = graspFeatureGaps(targetEntity.feature, gripperKind)
    if (featureGaps.length > 0) {
      const reason = featureGaps[0]
      ui.contextSetGrasp({ status: 'no-target', layout, reason, targetCount: targets.length })
      ctrl._uiView.showToast(reason, { type: 'warn' })
      return
    }

    // Guard: WHICH hand the grasp is declared for (ADR-164 D2). A grasp declared
    // for another robot's tcp is not this run's grasp — solving it with the
    // subject's hand would swap the hand silently (原則 #11). An undeclared hand
    // is not a gap: the run uses its subject, as every older document did.
    const relation = this._relations(resolved).find(r => r.objectRef === targetEntity.ref) ?? null
    const relationGap = relationHandGap(relation, this._subjectTcpRef(resolved))
    if (relationGap) {
      ui.contextSetGrasp({ status: 'no-target', layout, reason: relationGap, targetCount: targets.length })
      ctrl._uiView.showToast(relationGap, { type: 'warn' })
      return
    }

    // Guard: what the object weighs and where (ADR-121 / ADR-156). Undeclared is a
    // state — nothing rides and `suction_hold` reads "not measured". Unreadable
    // stops here: dropping it would look exactly like undeclared (原則 #11).
    const massGaps = massDeclarationGaps(targetEntity)
    if (massGaps.length > 0) {
      const reason = `The object "${targetEntity.label}": ${massGaps[0]}`
      ui.contextSetGrasp({ status: 'no-target', layout, reason, targetCount: targets.length })
      ctrl._uiView.showToast(reason, { type: 'warn' })
      return
    }

    // Guard: how the object is lifted out (ADR-157 D5). Undeclared is a state —
    // the lift phase is then reported "not judged". Unreadable stops here with the
    // reason: dropping it would read exactly like undeclared (原則 #11).
    const liftGaps = liftDeclarationGaps(targetEntity)
    if (liftGaps.length > 0) {
      const reason = `The object "${targetEntity.label}": ${liftGaps[0]}`
      ui.contextSetGrasp({ status: 'no-target', layout, reason, targetCount: targets.length })
      ctrl._uiView.showToast(reason, { type: 'warn' })
      return
    }

    // Ensure a JWT'd BffClient (the routes are protected). connectBff fetches a dev
    // token and nulls _bff when the BFF itself is unreachable.
    let bff = ctrl._service.bff
    if (!bff) {
      await ctrl._service.connectBff()
      bff = ctrl._service.bff
    }
    if (!bff) {
      ui.contextSetGrasp({ status: 'error', stage: 'bff', httpStatus: null, message: glossary(TERM.SERVER_VERSION).explain, details: [] })
      ctrl._uiView.showToast(`Grasp search is not available here. ${glossary(TERM.SERVER_VERSION).explain}`, { type: 'error' })
      return
    }

    // Guard: WHICH camera "can it be seen" is asked from (ADR-164 D3). 0 cameras
    // is a state — the request omits `camera` and the visibility stage passes
    // everything. N with no pick stops here: asking from a camera nobody chose
    // is the ADR-090 ghost again. A malformed declaration stops with its reason.
    const cameras = this._cameras()
    const cameraEntity = this._selectedCamera()
    let camera = null
    if (cameras.length > 0) {
      const cameraGap = !cameraEntity
        ? `${cameras.length} cameras in the scene — pick which one "can it be seen" is asked from.`
        : (() => {
            const d = cameraDeclarationOf(cameraEntity.frame)
            if (d.state === CAMERA_STATE.MALFORMED) return `The camera "${cameraEntity.label}" cannot be read — ${d.errors[0]}`
            const pose = ctrl._service?.worldPoseOf?.(cameraEntity.id) ?? null
            camera = wireCameraOf(pose ? { position: pose.position, quaternion: pose.quaternion } : null, d)
            return camera ? null : `The camera "${cameraEntity.label}" has no resolvable pose.`
          })()
      if (cameraGap) {
        ui.contextSetGrasp({ status: 'no-camera', layout, reason: cameraGap, cameraCount: cameras.length })
        ctrl._uiView.showToast(cameraGap, { type: 'warn' })
        return
      }
    }

    // Default weights use core/'s REGISTERED objective names (ADR-117). The old
    // `{ reach, clearance }` defaults matched nothing in the solver's registry,
    // which drops unknown names without complaint — so every score came back
    // empty and every candidate tied at 0.0.
    const objectiveWeights = params.weights ?? defaultObjectiveWeights(gripperKind)
    const topN = Number.isFinite(params.topN) && params.topN > 0 ? Math.floor(params.topN) : 5
    // Vision / grasp domain declarations (ADR-081 Decision 5) are DERIVED from
    // entities — the camera from the camera entity (resolved above), the gripper
    // from the tcp's hand — never from panel form state (ADR-164 D3 / ADR-152 D3).
    // Declaration only: visibility / grasp judgment stays in core/; an absent one
    // omits the key and that gate passes everything (vacuously-true contract).
    // The bodies the obstacles come from, resolved once so the wire obstacles and
    // their names (ADR-157 D6 — the analysis names an obstacle by its index) are
    // cut from the same list.
    const bodies = resolveBodies(dsl?.entities)
    const obstacleLabels = obstacleLabelsExcluding(bodies, targetEntity.ref)
    const request = {
      layoutVersion: dsl.version,
      graspSearch: {
        objectiveWeights, topN,
        // Robot geometry (ADR-084 §2): the world pose of the SELECTED robot's
        // base / tcp entities (the single geometry source — §1.1). Still exactly
        // the ADR-084 shape — one robot, no id — because identity is a front-side
        // concern (ADR-090 Decision 3): the contract and core/ are untouched by
        // multi-robot support. The gate above guarantees `base` is present, so
        // core/'s ghost-robot default is unreachable from here.
        // The arm's KINEMATIC STRUCTURE (ADR-127 D1, DEF-030). Merged into the
        // resolved geometry rather than sent beside it because `kinematics` is a
        // property of the same robot the base pose describes. Present only when
        // the bundled URDF is UR-shaped; absent keeps ADR-127 D3's naive cone
        // judgement, which is why wiring this changes answers only where a real
        // structure is actually declared. It is the SUBJECT's arm (ADR-179 D4).
        robot: subjectKinematics ? { ...robot, kinematics: subjectKinematics } : robot,
        // The object being grasped and the bodies around it (ADR-117). Both are
        // DECLARATIONS derived from the same Layout DSL the rest of the request
        // comes from — where the surface is, how big the other bodies are. Every
        // judgement about them (can the gripper close on this sample, does the
        // approach clip that body) stays solved in core/ behind the contract.
        // Which FACES are sampled follows the declared hand (ADR-118): jaws close
        // across opposed sides, a cup seals on the top. Sampling the wrong face is
        // not a fidelity loss — core/ measures the object width from these very
        // samples, so a top-only grid told the jaw gate the box was half as wide.
        // Both are DOCUMENT-derived (mm, ADR-119) — converted to meters here, the
        // same wire-boundary conversion `base` gets above (ADR-136). `normal` is
        // a unit direction, not a length, so it rides unconverted.
        // ADR-152 D4: with grasp specs declared the target also carries them (in
        // priority order, only those the declared hand can use), the strategy, and
        // the object's own box — and the derived samples ride only for a declared
        // `fallback: 'derived'`. One wire-shaping function for all of it
        // (`graspWire.js`), so the units are converted in exactly one place.
        target: wireTargetFor(targetEntity, gripperKind),
        // Obstacles are BOXES since ADR-133 D5. This line used to map them as
        // spheres (`radius: mmToM(o.radius)` of a box = NaN), so every obstacle
        // reached core/ without a shape — the hand shape judged against them
        // (ADR-152 D5) would have had nothing to hit.
        // Obstacles come from every BODY, containers included — the pick list
        // (`targets`) leaves trays out, the walls must still stop the hand (ADR-155 D2).
        obstacles: obstaclesExcluding(bodies, targetEntity.ref).map(wireObstacle),
        // Reach judgement params ride plan{} (ADR-084 §4). The panel now COLLECTS
        // these (ADR-128): until it did, `reach_margin` had no absolute basis and
        // came back permanently unmeasured — which ADR-120 correctly refuses to
        // draw as a zero score, so a weight slider sat on screen controlling an
        // objective nothing could ever evaluate. An undeclared range still omits
        // the key entirely: core/ keeps its own defaults and nothing is invented
        // here (kernel §5), and "not declared" stays visibly different from
        // "declared as zero margin" (原則 #31).
        ...(params.plan ? { plan: params.plan } : {}),
        // The vision camera, DERIVED from the camera entity's world pose and
        // declaration (ADR-164 D3) — never from a panel form. Absent with no
        // camera in the scene (the visibility stage passes everything).
        ...(camera ? { camera } : {}),
        // The hand, derived from the tcp's declaration (ADR-152 D3): kind + gate
        // params + shape, mm → m. Absent when undeclared (vacuously-true gate).
        ...(hand ? { gripper: wireGripperFromHand(hand) } : {}),
      },
    }

    // Step A — round-trip verify the DSL compiles to a scene on the BFF.
    ui.contextSetGrasp({ status: 'compiling', layout })
    const turn = this._sceneTurn
    let compiledObjects = 0
    try {
      const scene = await bff.compileLayout(dsl)
      if (turn !== this._sceneTurn) return
      compiledObjects = (scene.objects ?? []).length
    } catch (err) {
      if (turn !== this._sceneTurn) return
      return this._graspError(err, 'compile')
    }

    // Step B — declare the grasp request (UI never sets contractVersion; the BFF
    // stamps the canonical value — ADR-054 §3).
    ui.contextSetGrasp({ status: 'solving', layout, request })
    try {
      const res = await bff.graspSearch(request)
      if (turn !== this._sceneTurn) return
      const candidates = res.candidates ?? []
      // diagnostics is the contract-v3 rejection funnel — passed through as a
      // wire fact (presentation derives from it in GraspFunnelMath / the panel).
      const diagnostics = res.diagnostics ?? null
      ui.contextSetGrasp({
        status: 'results', layout, request, candidates,
        diagnostics, prevDiagnostics,
        compiledObjects, selectedRank: null,
        obstacleLabels,
      })
      ctrl._uiView.showToast(`grasp-search: ${candidates.length} candidate(s)`, { type: 'info' })
    } catch (err) {
      if (turn !== this._sceneTurn) return
      return this._graspError(err, 'solve')
    }
  }

  // ── All-phase interference analysis (ADR-157 D6) ────────────────────────────

  /**
   * Re-check the search on screen with every motion phase judged to the end, in
   * the BACKGROUND: the request is the results' own request object plus
   * `interferenceAnalysis: 'allPhases'`, and the state lives in its own slot
   * (`context.graspAnalysis`), so the search, its candidates, the ghost and the
   * selection are untouched while it runs and the user keeps working. A search
   * re-run meanwhile makes the result stale (derived from request identity —
   * `analysisFreshness`), never discarded or silently re-applied.
   *
   * Backend only: the gate is the same named predicate the panel renders
   * (`analysisAvailability`), so the button's reason and this refusal agree.
   */
  async runInterferenceAnalysis() {
    const ctrl  = this._ctrl
    const state = this._store.getState()
    const ui    = state.actions
    const grasp = state.context.grasp
    const gate  = analysisAvailability({
      stubLane: this._stubLane, bffConnected: state.bffConnected === true,
      grasp, analysisState: state.context.graspAnalysis,
    })
    if (!gate.enabled) {
      ctrl._uiView.showToast(gate.reason, { type: 'warn' })
      return
    }
    const bff = ctrl._service.bff
    if (!bff) {
      ctrl._uiView.showToast(`Grasp search is not available here. ${glossary(TERM.SERVER_VERSION).explain}`, { type: 'error' })
      return
    }
    const searched = grasp.request
    const obstacleLabels = grasp.obstacleLabels ?? []
    // A new analysis replaces the samples the replay is drawing (原則 #32 — the
    // obligation sits on the event that fires it).
    this._endReplay()
    ui.contextSetGraspAnalysis({ status: 'running', request: searched })
    const turn = this._sceneTurn
    try {
      const res = await bff.graspSearch({
        ...searched,
        graspSearch: { ...searched.graspSearch, interferenceAnalysis: 'allPhases' },
      })
      if (turn !== this._sceneTurn) return
      const analysis = res?.diagnostics?.interferenceAnalysis
      if (analysis?.kind !== 'allPhases') {
        // Not silently "no hits": a backend that ignored the ask is a failure to say.
        throw new Error('the backend returned no all-phase analysis')
      }
      ui.contextSetGraspAnalysis({ status: 'done', request: searched, analysis, obstacleLabels })
      ctrl._uiView.showToast('Interference analysis ready', { type: 'info' })
    } catch (err) {
      if (turn !== this._sceneTurn) return
      const message = err?.message ?? String(err)
      ui.contextSetGraspAnalysis({ status: 'failed', request: searched, message })
      ctrl._uiView.showToast(`Interference analysis failed — ${message}`, { type: 'error' })
    }
  }

  // ── The pose behind an arm check's answer (ADR-197 D10) ─────────────────────

  /**
   * Show the pose behind one arm check's answer, or put the arm back (`null`). The
   * last thing asked of the arm wins: this ends a replay, and pointing at a
   * candidate ends this.
   * @param {string|null} ref  the check
   */
  showArmCheck(ref) {
    if (ref !== null) { this._endReplay(); this._hoverRank = null; this._ctrl._ctxCtrl?.endKpiPicture?.() }
    this._store.getState().actions.contextSetArmCheck?.(ref === null ? null : { ref, hiddenRobotId: null })
    this.syncArmCheck()
    this._syncGhost()
  }

  /** What is shown, read from the check as it stands now: `pose` is null while its answer has none. */
  _shownArmCheck() {
    const { armCheck, checks, valueBar, kpiShown } = this._store.getState().context
    const cycle = this._ctrl._ctxCtrl?.cyclePose?.() ?? null
    if (cycle) return { pose: cycle, robotId: this._robotNamed(cycle.robot) }
    // A KPI's picture asked for in the panel has the arm that takes it (ADR-226).
    if (kpiShown?.pose) return { pose: kpiShown.pose, robotId: this._robotNamed(kpiShown.pose.robot) }
    // Values being tried together have the arm while their bar is open (ADR-215 D4).
    const check = valueBar?.kind === 'many' ? valueBar.checks.find(c => c.ref === valueBar.shown)
      : armCheck && (checks ?? []).find(c => c.ref === armCheck.ref)
    if (!check) return null
    const pose = armCheckPose(check)
    // By the robot the CHECK names, not the one the search is about: with two arms they differ.
    const robotId = pose && this._robotNamed(pose.robot)
    return { pose: robotId ? pose : null, robotId }
  }

  /** How wide the fingers of this arm stand in the pose it is shown with, mm; null = open (ADR-266). @param {string} robotId @returns {number|null} */
  shownOpening(robotId) {
    const shown = this._shownArmCheck()
    return shown?.robotId === robotId ? shown.pose?.width ?? null : null
  }

  /** The robot a document ref names, by scene id, or null. */
  _robotNamed(ref) { return robotForFrameId(this._robots(), this._ctrl._ctxService?.sceneIdForRef?.(ref))?.id ?? null }

  /**
   * Bring the arm to what the shown check says now — called when the checks were
   * read again, an arm was rebuilt, or a robot's eye was pressed.
   */
  syncArmCheck() {
    const { armCheck } = this._store.getState().context
    if (!armCheck) return
    const shown = this._shownArmCheck()
    if (!shown) { this._endArmCheck(); this._syncGhost(); return }
    const hiddenRobotId = shown.robotId && this._ctrl._sceneView?.robotStages?.isVisible?.(shown.robotId) === false ? shown.robotId : null
    if (hiddenRobotId !== armCheck.hiddenRobotId) this._store.getState().actions.contextSetArmCheck({ ...armCheck, hiddenRobotId })
    this._syncArmPreview(this._shownCandidate())
  }

  /** Bring the arm to the pose behind what the values tried together answer, or back when their bar closed. */
  syncTriedPose() { this._syncArmPreview(this._shownCandidate()) }

  /** Something else than this part is selected: the row that shows it is gone, so is the pose. */
  endArmCheckUnless(selectedRefs) {
    const { armCheck, checks } = this._store.getState().context
    if (!armCheck) return
    const target = (checks ?? []).find(c => c.ref === armCheck.ref)?.predicate?.target
    if (selectedRefs.length === 1 && selectedRefs[0] === target) return
    this.showArmCheck(null)
  }

  _endArmCheck() {
    if (this._store.getState().context.kpiShown?.pose) this._ctrl._ctxCtrl?.endKpiPicture?.()
    if (this._store.getState().context.armCheck) this._store.getState().actions.contextSetArmCheck(null)
  }

  /** The candidate the ghost is about: the hovered one, else the selected one, or null. */
  _shownCandidate() {
    const cur = this._store.getState().context.grasp
    if (cur?.status !== 'results') return null
    const rank = this._hoverRank ?? cur.selectedRank
    return rank == null ? null : (cur.candidates ?? []).find(c => c.rank === rank) ?? null
  }

  // ── Replay of the judged samples (ADR-158 replay stage R2) ───────────────────

  /**
   * The selected candidate's replay and its time line, or null when there is
   * none — `replayFor` is the ONE place that says why (fresh analysis, a
   * selection, samples for that rank), shared with the panel.
   */
  _replayContext() {
    const { grasp, graspAnalysis, graspReplay } = this._store.getState().context
    const subject = this._replaySubject(graspReplay, grasp)
    const r = replayFor(graspAnalysis ?? null, grasp ?? null, subject)
    if (r.kind !== 'ready') return { ready: false, reason: r.reason }
    return {
      ready: true, subject, grasp, replay: r.replay, pose: r.pose,
      timeline: phaseTimeline(r.replay, grasp.diagnostics?.interferencePhases ?? null),
    }
  }

  /**
   * What the replay is of (ADR-158 R3): an open replay of a rejected
   * representative stays on it; otherwise it is the selected candidate. The
   * ONE place the subject is resolved — play / step / scrub never decide it.
   */
  _replaySubject(state, grasp) {
    if (state?.subject?.kind === REPLAY_SUBJECT.REJECTED) return state.subject
    return returnedSubject(grasp?.selectedRank ?? null)
  }

  /**
   * Open the replay of a rejected group's representative (ADR-158 R3) — the
   * best candidate this obstacle stopped. Plays from the start (or opens on the
   * first sample under reduced motion), like ▶ on a returned candidate.
   */
  openRejectedReplay(phase, obstacleIndex) {
    const { grasp, graspAnalysis } = this._store.getState().context
    const subject = rejectedSubject(phase, obstacleIndex)
    const r = replayFor(graspAnalysis ?? null, grasp ?? null, subject)
    if (r.kind !== 'ready') { this._ctrl._uiView?.showToast?.(r.reason, { type: 'warn' }); return }
    this._playAnchor = null
    this._writeReplay({ subject, at: 0, playing: false })
    this.playReplay()
  }

  /**
   * Play the replay from where it stands (from the start when it ended or was
   * not open). Under reduced motion there is no play — the frame-by-frame step
   * is the replay (ADR-158 D5 / S5); the panel offers no ▶ then, and this path
   * opens the replay on its first sample instead of moving.
   */
  playReplay() {
    const cx = this._replayContext()
    if (!cx.ready) { this._ctrl._uiView?.showToast?.(cx.reason, { type: 'warn' }); return }
    const cur = this._store.getState().context.graspReplay
    const same = sameSubject(cur?.subject, cx.subject)
    const resume = same && cur.at < cx.timeline.total ? cur.at : 0
    if (prefersReducedMotion()) {
      this._writeReplay({ subject: cx.subject, at: same ? cur.at : (sampleStops(cx.timeline)[0] ?? 0), playing: false })
      return
    }
    this._playAnchor = { t0: this._lastTickMs, at0: resume }
    this._writeReplay({ subject: cx.subject, at: resume, playing: true })
  }

  pauseReplay() {
    const cur = this._store.getState().context.graspReplay
    if (!cur) return
    this._playAnchor = null
    this._writeReplay({ ...cur, playing: false })
  }

  /** Move the playhead to `at` on the time line's axis (a scrub stops a play). */
  scrubReplay(at) {
    const cx = this._replayContext()
    if (!cx.ready) { this._ctrl._uiView?.showToast?.(cx.reason, { type: 'warn' }); return }
    this._playAnchor = null
    const x = Math.min(cx.timeline.total, Math.max(0, Number(at) || 0))
    this._writeReplay({ subject: cx.subject, at: x, playing: false })
  }

  /** Step to the next / previous judged sample (dir = +1 / −1). */
  stepReplay(dir) {
    const cx = this._replayContext()
    if (!cx.ready) { this._ctrl._uiView?.showToast?.(cx.reason, { type: 'warn' }); return }
    const cur = this._store.getState().context.graspReplay
    const at = sameSubject(cur?.subject, cx.subject)
      ? stepStop(cx.timeline, cur.at, dir)
      : (sampleStops(cx.timeline)[0] ?? 0)
    this._playAnchor = null
    this._writeReplay({ subject: cx.subject, at, playing: false })
  }

  /** Close the replay; the ghost and the arm go back to the selected candidate. */
  closeReplay() {
    this._endReplay()
    this._syncGhost()
  }

  _writeReplay(next) {
    this._endArmCheck()
    this._store.getState().actions.contextSetGraspReplay?.(next)
    this._appliedAt = null
    this._tickReplay(this._lastTickMs)
  }

  /** End the replay (idempotent). Called from the events that end it (#32). */
  _endReplay() {
    this._playAnchor = null
    this._appliedAt = null
    if (this._store.getState().context.graspReplay != null) {
      this._store.getState().actions.contextSetGraspReplay?.(null)
    }
    this._ghost?.showReplayFrame(null)
  }

  /**
   * Advance a playing replay from the clock and draw its frame. A replay whose
   * analysis went stale, or whose candidate is no longer the selected one, ends
   * here — derived, so none of the many ways a search can be replaced has to
   * remember it (原則 #23).
   */
  _tickReplay(tMs) {
    const state = this._store.getState().context.graspReplay
    if (!state) return
    const cx = this._replayContext()
    if (!cx.ready || !sameSubject(cx.subject, state.subject)) {
      this._endReplay()
      this._syncGhost()
      return
    }
    let at = state.at
    if (state.playing && this._playAnchor) {
      const head = playheadAt(this._playAnchor, tMs, cx.timeline.total)
      at = head.at
      if (head.ended) this._playAnchor = null
      this._store.getState().actions.contextSetGraspReplay?.({ ...state, at, playing: !head.ended })
    }
    if (at === this._appliedAt) return
    this._appliedAt = at
    this._applyReplayFrame(cx, replayFrame(cx.timeline, at))
  }

  /** Perform the writes for one derived frame: the arm, then the glyph (原則 #3 — the frame is pure). */
  _applyReplayFrame(cx, frame) {
    const stages = this._ctrl._sceneView?.robotStages
    const robotEntity = this._selectedRobot()
    if (stages) stages.previewSolution(robotEntity?.id ?? null, frame.arm)
    const armShown = frame.arm != null && robotEntity != null && stages?.isVisible?.(robotEntity.id) === true

    // The pose comes with the subject (`replayFor`) — a rejected representative
    // is not among the candidates, so it is never looked up by rank here.
    const wireFrame = cx.pose ? renderableEndEffectorFrame(cx.pose) : null
    if (!wireFrame) { this._ghost?.showReplayFrame(null); return }
    if (!this._ghost) {
      if (!this._createGhostView) return
      this._ghost = this._createGhostView()
    }
    const tcp = frame.tcp ?? wireFrame.position
    const obstacles = cx.grasp.request?.graspSearch?.obstacles ?? []
    const struck = struckObstacles(frame, obstacles)
      .filter(s => s.shape)
      .map(({ judged, shape }) => ({
        judged,
        shape: shape.kind === 'sphere'
          ? { kind: 'sphere', center: mPointToMM(shape.center), radius: mToMM(shape.radius) }
          : { kind: 'box', center: mPointToMM(shape.center),
            halfExtents: mPointToMM(shape.halfExtents), orientation: shape.orientation },
      }))
    const radius = this._sceneRadius()
    this._ghost.setWorldCap(radius > 0 ? radius * 0.5 : Infinity)
    this._ghost.setTargetGeometry(null)
    this._ghost.showReplayFrame({
      position: mPointToMM(tcp), orientation: wireFrame.orientation,
      kind: frame.kind, closure: frame.closure, struck,
      caption: `${subjectLabel(cx.subject, this._store.getState().context.graspAnalysis?.obstacleLabels ?? [])} · ${replayCaption(frame, cx.timeline)}`,
    })
    this._ghost.setHandOnArm(armShown)
  }

  // ── Select / hover: drive the stage-1 spatial ghost (ADR-057 §5 seat, ADR-059) ─

  /**
   * Mark a candidate selected (`selectedRank`) and re-project the spatial ghost —
   * a click plays the committed approach animation when the candidate's pose
   * passes the capability gate. Only meaningful in the `results` state.
   *
   * @param {number} rank
   */
  selectCandidate(rank) {
    const cur = this._store.getState().context.grasp
    if (cur?.status !== 'results') return
    // Selecting another candidate ends the replay of the previous one (#32).
    if (!sameSubject(this._store.getState().context.graspReplay?.subject, returnedSubject(rank))) this._endReplay()
    this._endArmCheck()
    this._store.getState().actions.contextSetGrasp({ ...cur, selectedRank: rank })
    this._syncGhost()
  }

  /**
   * Candidate-row hover preview (ADR-059 §B-3): the hovered candidate's ghost
   * fades in at preview opacity; leaving reverts to the selected candidate (or
   * clears). Hover never touches the `context.grasp` union — it is a derived,
   * transient view input (ADR-059 §C).
   *
   * @param {number|null} rank
   */
  hoverCandidate(rank) {
    if (this._store.getState().context.grasp?.status !== 'results') return
    if (rank === this._hoverRank) return
    this._hoverRank = rank
    if (rank != null) this._endArmCheck()
    this._syncGhost()
  }

  /**
   * Per-frame ghost animation, driven by AppController's loop (same seat as
   * ContextController.tick). `t` arrives in seconds (the loop's animation clock);
   * the view's fade/approach constants are in ms.
   *
   * @param {number} t — elapsed seconds
   */
  tick(t) {
    this._lastTickMs = t * 1000
    this._followSwings(t)
    this._tickReplay(this._lastTickMs)
    if (!this._ghost) return
    const sv = this._ctrl._sceneView
    this._ghost.tick(t * 1000, sv?.activeCamera, sv?.renderer)
  }

  /** Fully dispose the ghost (overlay exit / contextEnd — PHILOSOPHY #9). */
  disposeGhost() {
    this._endReplay()
    this._hoverRank = null
    if (this._ghost) {
      this._ghost.dispose()
      this._ghost = null
    }
    // The arm preview dies with the overlay (ADR-135). Written HERE, on the exit
    // event, not next to the preview: the skeleton knows it should stop being
    // posed, but not that the moment has come (原則 #32). The ghost is disposed,
    // so nothing else will run and rest it.
    this._syncArmPreview(null)
  }

  /**
   * Project the current (hover ?? selected) candidate into the ghost. The pure
   * capability gate decides renderability — anything that fails it (opaque /
   * jointSpace / malformed) clears the ghost and the panel's caption explains why
   * (PHILOSOPHY #11: no heuristic interpretation of poses).
   */
  _syncGhost() {
    const cur = this._store.getState().context.grasp
    if (cur?.status !== 'results') return this._clearGhost()

    // While a replay is open it owns the ghost and the arm (one writer — 原則 #4);
    // hovering another row does not pull them away from the frame on screen.
    if (this._store.getState().context.graspReplay) { this._appliedAt = null; return this._tickReplay(this._lastTickMs) }

    const rank = this._hoverRank ?? cur.selectedRank
    const candidate = this._shownCandidate()

    // ADR-135 D4 — BEFORE any early return below. The skeleton and the ghost
    // answer different questions ("does the arm reach it" vs "where is the
    // hand"), so a pose the ghost declines to draw (opaque / jointSpace /
    // malformed) must still rest the arm rather than leave it in the previous
    // candidate's solution. Returning early past this call is exactly the
    // one-frame-stale bug of ADR-098/101: the input changes every hover, so a
    // test that hovers once cannot see it.
    const armHoldsTool = this._syncArmPreview(candidate)

    const wireFrame = candidate ? renderableEndEffectorFrame(candidate.pose) : null
    // The wire's cartesianFrame.position is meters; the scene it gets placed in
    // and compared against (below, and inside `showCandidate`) is mm (ADR-136).
    // Converted once here so both consumers agree.
    const frame = wireFrame ? { ...wireFrame, position: mPointToMM(wireFrame.position) } : null
    if (!frame) { this._ghost?.clear(); return }

    if (!this._ghost) {
      if (!this._createGhostView) return   // THREE-free lane: ghost path degrades to no-op
      this._ghost = this._createGhostView()
    }

    // Hovering an unselected row previews; everything else is the committed select.
    const mode = (this._hoverRank != null && this._hoverRank !== cur.selectedRank) ? 'hover' : 'select'
    const radius = this._sceneRadius()
    this._ghost.setWorldCap(radius > 0 ? radius * 0.5 : Infinity)
    this._ghost.showCandidate({ frame, score: candidate.score, mode, rank })
    // ADR-150 D4: when the arm is posed into this candidate, the tool bolted to
    // its flange IS the hand — its fingertips end at this TCP. Drawing the
    // glyph's own screen-sized gripper on top would show two hands, one of them
    // attached to nothing (the dogfooder's report). The approach arrow and the
    // target outline stay: they say where and how, the arm says with what.
    this._ghost.setHandOnArm(armHoldsTool)

    // Grasped-target outline: nearest scene solid to the TCP (display-only
    // proximity — permitted by "Centroid Is Validation-Only" for display).
    const objs = [...(this._ctrl._scene?.objects?.values() ?? [])]
      .filter(o => o.meshView?.cuboid?.geometry && o.corners?.length > 0)
    const centers = objs.map(o => o._position
      ? [o._position.x, o._position.y, o._position.z]
      : this._displayCenter(o.corners))
    const maxDist = radius > 0 ? radius * 0.5 : Infinity
    const idx = nearestTargetIndex(frame.position, centers, maxDist)
    this._ghost.setTargetGeometry(idx != null ? objs[idx].meshView.cuboid.geometry : null)
  }

  /**
   * Pose the SEARCH SUBJECT's arm into this candidate's solution, and rest every
   * other arm (ADR-135 D4).
   *
   * Reads `score.reachSolution`, the closed kind union the solver decided
   * (contract v6): `solved` hands over its six joint angles. `undeclared` means
   * nobody computed a configuration — since ADR-144 the CLIENT may then offer an
   * FK-sampled approximation, handed over as a payload that says `approximate`
   * so the view can draw it as the unverified thing it is. When even that finds
   * nothing within tolerance the answer stays `null`, and so it is for no
   * candidate at all (hover cleared, nothing selected): the arm rests rather than
   * being posed into a configuration nobody produced.
   *
   * The subject is `selectRobot`'s answer, NOT the viewport selection: the arm
   * that shows a solution must be the arm the search solved for (ADR-130).
   *
   * @param {object|null} candidate  the hovered-or-selected candidate, if any
   * @returns {boolean} whether a VISIBLE arm now holds this candidate's pose —
   *   i.e. whether the tool on its flange is showing the hand (ADR-150 D4)
   */
  _syncArmPreview(candidate) {
    const stages = this._ctrl._sceneView?.robotStages
    if (!stages) return false        // THREE-free lane: no skeletons to pose
    // An arm check on screen has the arm until something else is asked of it (ADR-197 D10).
    const shown = this._shownArmCheck()
    if (shown?.pose) {
      stages.previewSolution(shown.robotId, { authority: 'checked', joints: shown.pose.joints })
      return false
    }
    const reach = candidate?.score?.reachSolution
    // `_selectedRobot()` is the ONE place the subject is resolved (原則 #25 /
    // §1.1) — re-deriving `selectRobot(...)` here would be a second source that
    // drifts the day the 0/1/N rule changes.
    const robotEntity = this._selectedRobot()
    // ADR-144 D3: the gate is the wire fact `core/` already decided, read through
    // the one named predicate. Nothing here asks "are we on GitHub Pages" — that
    // environment is simply where `undeclared` is permanent.
    const clientSolved = needsClientSolvedPreview(reach)
      ? this._clientSolvedArmPose(candidate, robotEntity)
      : null
    const payload = previewPayloadFor(reach, clientSolved)
    stages.previewSolution(robotEntity?.id ?? null, payload)
    return payload != null && robotEntity != null && stages.isVisible?.(robotEntity.id) === true
  }

  /**
   * The client's own, NON-AUTHORITATIVE joint configuration for a candidate
   * `core/` returned without one (ADR-147, replacing ADR-144's sampling search).
   *
   * **The pose is exact, the verdict is not.** This runs the same closed-form UR
   * solution `core/` runs — same 8 branches, same representative rule — so the
   * hand lands where the candidate says, orientation included. What is missing is
   * everything that is not kinematics: interference, visibility, graspability and
   * the score are `core/`'s alone, which is why the result is drawn as an
   * unverified ghost rather than as an answer.
   *
   * The joint limits come from the same declaration the request was built from,
   * so an arm that cannot legally reach the pose yields `null` rather than a
   * configuration nobody would allow.
   *
   * Returns `null` for every case where the answer would be invented: no declared
   * UR kinematics, no robot, no resolvable base, an unrenderable pose, a pose the
   * arm cannot reach, or no solution inside the declared limits.
   *
   * @param {object|null} candidate
   * @param {object|null} robotEntity  the search subject
   * @returns {{origin: string, joints: number[], branches: number}|null}
   */
  _clientSolvedArmPose(candidate, robotEntity) {
    if (!robotEntity) return null
    const solverArm = this._solverArmOf(robotEntity)   // その対象ロボットの機種の腕 (ADR-179 D4)
    if (!solverArm) return null                // 運動学が宣言されていない = 解かない
    const { dh } = solverArm
    const wireFrame = candidate ? renderableEndEffectorFrame(candidate.pose) : null
    if (!wireFrame) return null
    const declaration = this._resolveRobotDeclaration(robotEntity)
    if (!declaration.base) return null
    // No declared tool mount → no TCP to put on the candidate (ADR-151 D7). Never
    // `?? 0`: that would silently solve for the FLANGE, a tool nobody declared.
    if (declaration.toolLength === undefined) return null
    // ワイヤの候補 frame をフランジ目標へ写し、ベース座標系へ戻す — `core/` の
    // `UniversalRobotsIkSolver.solve` と同じ手順を同じ gauge で踏む (§1.1 の写し)。
    const target = flangeTargetInBaseFrame(
      wireFrame, declaration.base, declaration.baseOrientation, declaration.toolLength,
    )
    if (!target) return null
    // **最大 8 解**。代表の選び方 (関節総移動量最小) は ADR-127 D5 と同じ規則で、
    // 違う代表を選ぶと画面の腕と探索が解いた腕が「どちらも正しい解」でありながら
    // 別物になる (ADR-141 の再演)。
    const branches = inverseKinematics(dh, target)
    const joints = representativeSolution(branches, solverArm.jointLimits)
    if (!joints) return null
    return { origin: CLIENT_ANALYTIC, joints, branches: branches.length }
  }

  /** Hide the ghost and drop the transient hover (state transitions out of results). */
  _clearGhost() {
    this._endReplay()
    this._hoverRank = null
    this._ghost?.clear()
    // Leaving `results` ends the preview too — the obligation belongs to the
    // event that fires it (原則 #32), not to a later hover that may never come.
    this._syncArmPreview(null)
  }

  /** Scene bounding radius (world-cap input — PHILOSOPHY #27 pair rule). */
  _sceneRadius() {
    let r = 0
    for (const o of this._ctrl._scene?.objects?.values() ?? []) {
      for (const c of o.corners ?? []) {
        const d = c.length()
        if (d > r) r = d
      }
    }
    return r
  }

  /** Display-only centre of world corners (never fed back into state — #24). */
  _displayCenter(corners) {
    let x = 0, y = 0, z = 0
    for (const c of corners) { x += c.x; y += c.y; z += c.z }
    const n = corners.length
    return [x / n, y / n, z / n]
  }

  // ── Helpers ───────────────────────────────────────────────────────────────────

  /**
   * Resolve ONE robot's declared geometry — its base frame's world position and
   * its tcp child's world quaternion (ADR-084 §2, TF tree ADR-085).
   *
   * Which robot is decided upstream (`_selectedRobot()` → the domain's
   * `selectRobot`); this method only reads the poses of the aggregate it is
   * handed, so the "which one" question has exactly one owner (ADR-090
   * Decision 3). World pose comes from `SceneService.worldPoseOf` — the SAME
   * resolution the service runs each frame (so the tcp's world quaternion is
   * already composed through the base; a rotated base rotates the wrist-cone
   * reference axis), reused rather than re-implemented (§1.1). The composition to
   * world space stays on the front (light deterministic math) while core/ gets
   * only the resolved position / quaternion and never sees the entity — which is
   * exactly why the wire stays SINGULAR and the contract untouched: the id is a
   * front-side concern (原則 #29 / ADR-090 Decision 3).
   *
   * Returns a sparse object: keys are present only when their frame resolves. An
   * absent `base` is what the caller's gate reads as "not solvable" — it never
   * ships a robot-less request for core/ to fill with defaults.
   *
   * `baseOrientation` (ADR-129 D2) rides along whenever the base frame resolves:
   * the frame always HAS an orientation, so sending it is not an invention — it is
   * the same fact `worldPoseOf` already resolves for the TCP. What stays undeclared
   * is the case where the base frame itself does not resolve, and there the whole
   * request is gated off anyway.
   *
   * @param {import('../domain/robotFrames.js').Robot} robot
   * @returns {{ base?: [number,number,number], baseOrientation?: [number,number,number,number],
   *            tcpOrientation?: [number,number,number,number],
   *            toolLength?: number }}
   */
  _resolveRobotDeclaration(robot) {
    const service = this._ctrl._service
    if (!robot || typeof service?.worldPoseOf !== 'function') return {}

    const basePose = service.worldPoseOf(robot.baseFrame.id)
    const tcpPose  = robot.tcpFrame ? service.worldPoseOf(robot.tcpFrame.id) : null

    /** @type {{ base?: [number,number,number], baseOrientation?: [number,number,number,number],
     *           tcpOrientation?: [number,number,number,number] }} */
    const declaration = {}
    if (basePose) {
      const p = basePose.position
      // worldPoseOf() resolves the mm-scale scene (ADR-136); the wire's `base`
      // is meters (matching `plan.reachMin/reachMax`), so it converts here, once.
      declaration.base = mmPointToM([p.x, p.y, p.z])
      // 据付姿勢 (ADR-129 D2)。ベースフレームの**世界四元数**をそのまま載せる —
      // これは `worldPoseOf` が毎フレーム解いているのと同じ解決で、ここで別の
      // 合成を書くと第二の源になる (§1.1)。
      const q = basePose.quaternion
      if (q) declaration.baseOrientation = [q.x, q.y, q.z, q.w]
    }
    // The TCP's world orientation. Since ADR-151 the tcp stores only the tool
    // mount (`tool0 → tcp`) and `worldPoseOf` composes it as base ∘ flange-at-rest
    // ∘ mount — so this is DERIVED from the mount, not read off a stored pose.
    if (tcpPose) {
      const q = tcpPose.quaternion
      declaration.tcpOrientation = [q.x, q.y, q.z, q.w]
    }
    // The tool bolted to this arm's flange (ADR-150 D4), read from the robot's
    // OWN mount (ADR-151) on the ONE path both the request and the client-side
    // closed form read, so the solved tool and the previewed tool cannot have
    // different lengths (§1.1). Declared gripper gate on or off — switching the
    // graspability gate off does not unbolt the tool. Absent when there is no
    // tcp (the interface is undeclared) or the mount is not straight along +Z
    // (stage 1): the gate in `runGraspSearch` refuses both with a reason rather
    // than sending a length nobody declared.
    const toolLength = axialToolLengthM(toolMountOf(robot))
    if (basePose && toolLength !== null) declaration.toolLength = toolLength
    return declaration
  }

  /** Record a walkthrough failure and toast its reason (status-aware). */
  _graspError(err, stage) {
    const ui         = this._store.getState().actions
    const httpStatus = err?.status ?? null
    const details    = (err?.details && err.details.length) ? err.details : (err?.message ? [err.message] : [])
    // A genuine BFF network failure (BffUnavailableError) is stage 'bff' regardless
    // of which step raised it (ADR-057 §State machine: any BFF outage → error{bff}).
    const finalStage = err?.name === 'BffUnavailableError' ? 'bff' : stage
    ui.contextSetGrasp({ status: 'error', stage: finalStage, httpStatus, message: err.message, details })

    // The stage names stay in the store (`stage`) for the panel and tests; the
    // toast says what failed in the user's words (#481).
    const label = finalStage === 'compile' ? 'Layout compile'
      : finalStage === 'solve' ? 'Grasp search'
      : 'Server connection'
    const hint =
      finalStage === 'bff' ? ` — ${glossary(TERM.SERVER_VERSION).explain}` :
      httpStatus === 503 ? ' (the grasp search service is not reachable)' :
      httpStatus === 502 ? ' (the server sent an answer this app does not understand)' :
      httpStatus === 400 ? ' (the request did not match what the server expects)' : ''
    this._ctrl._uiView.showToast(`${label} failed: ${toastReason(err)}${hint}`, { type: 'error' })
  }

  /**
   * WHAT this search is about, resolved through the domain's single resolution
   * point (ADR-132 D1/D2 — `resolveSearchLayout`; this controller supplies the two
   * inputs and decides nothing, 原則 #25).
   *
   * Geometry comes from the LIVE SCENE (ADR-055's φ⁻¹, wired here for the first
   * time), so the request describes what is on the screen — the same source the
   * robot half has always used. Declarations (`graspFeature`) come from the loaded
   * document and are joined on by `ref`, because the scene does not carry them and
   * dropping them would be "you declared and we ignored you" (ADR-119 D3).
   *
   * `_service.decompileToLayoutDsl` is called defensively: the THREE-free unit lane
   * drives this controller with a fake service, and there the document IS the
   * geometry — a named outcome (`SOURCE.DOCUMENT`), not a silent degrade.
   *
   * @returns {import('../domain/searchGeometry.js').SearchLayout}
   */
  _searchLayout() {
    const service = this._ctrl._service
    let sceneDsl = null
    let warnings = []
    let refOf = null
    if (typeof service?.decompileToLayoutDsl === 'function') {
      try {
        const out = service.decompileToLayoutDsl()
        sceneDsl = out?.dsl ?? null
        warnings = out?.warnings ?? []
        refOf = out?.refOf ?? null
      } catch (err) {
        // A scene the decompiler cannot express is a fact, not a crash: fall to
        // the document and say what happened (原則 #11 — never a silent no-op).
        console.warn('[GraspController] scene → Layout DSL failed; using the document', err)
        sceneDsl = null
      }
    }
    const layout = resolveSearchLayout({
      sceneDsl,
      docDsl: this._ctrl._ctxService.getCompiled()?.layoutDsl ?? null,
      warnings,
    })
    // The scene id → ref reading of the SAME decompile (ADR-163), so an owner's
    // panel can find its row without re-deriving refs (ADR-164 D1). Absent when
    // the geometry came from the document instead of the scene.
    return { ...layout, refOf: layout.geometrySource === SOURCE.SCENE ? (refOf ?? null) : null }
  }

  /**
   * Why there is nothing to search, from the same resolution that found nothing.
   * A scene whose only bodies the search cannot read (imported meshes …) is not
   * "empty" to the user, who can see them — so it is said differently (原則 #11).
   * An emptied scene never falls back to the document's bodies (ADR-189).
   *
   * @param {import('../domain/searchGeometry.js').SearchLayout} resolved
   * @returns {string}
   */
  _nothingToSearchMessage(resolved) {
    const unreadable = resolved?.warnings?.length ?? 0
    if (unreadable > 0) {
      return `Nothing to search — the grasp search cannot read the ${unreadable === 1 ? 'object' : `${unreadable} objects`} on the screen. Add a solid (${inputWords('ADD_SOLID')}).`
    }
    return `Nothing to search — the scene is empty. Add a solid (${inputWords('ADD_SOLID')}) or load a project first.`
  }

  /** The Layout DSL this search is built from, or null when nothing is renderable. */
  _loadedLayoutDsl() {
    return this._searchLayout().dsl
  }

  /**
   * Lightweight layout meta for the panel header: version + entity count, plus
   * WHERE each half came from and what could not be expressed.
   *
   * The sources ride the header rather than staying an implementation detail
   * because they are a state (原則 #31): "the document declares no grasp location
   * here" and "no document was consulted" produce identical targets, and only the
   * source distinguishes them. The warnings are the same rule applied to bodies —
   * an ImportedMesh the user can see but the search cannot must be said out loud.
   */
  _layoutMeta() {
    const { dsl, geometrySource, declarationSource, warnings } = this._searchLayout()
    if (!dsl) return null
    return {
      version:  dsl.version,
      entities: (dsl.entities ?? []).length,
      geometrySource,
      declarationSource,
      unconvertible: warnings.length,
    }
  }
}
