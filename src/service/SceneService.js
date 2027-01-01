// @ts-nocheck — the screen's side: views and three.js are not under the type check yet (ADR-245 D4).
/**
 * SceneService - Application Service layer (DDD Phase 3).
 *
 * Owns the SceneModel aggregate root and orchestrates domain use-cases:
 * creating entities, disposing them, and delegating mutations to the
 * domain entities themselves.
 *
 * DDD Phase 4: SceneService extends EventEmitter and emits domain events
 * whenever scene state changes. Subscribers (e.g. OutlinerBridge) react to
 * these events instead of being called directly by AppController.
 *
 * BFF Phase A (ADR-015): optional BFF integration via `connectBff()`.
 * When connected, `saveScene()` / `loadScene()` / `listScenes()` delegate to
 * the BFF REST API. All existing local operations remain unchanged —
 * disconnected (BFF unavailable) mode works exactly as before.
 *
 * BFF Phase B (ADR-017): WebSocket geometry streaming via `openGeometryChannel()`.
 * When connected, geometry.update messages from the Geometry Service are applied
 * to the matching scene object's MeshView automatically.
 *
 * Events emitted:
 *   'objectAdded'               (obj: SceneObject)
 *   'objectRemoved'             (id: string)
 *   'objectRenamed'             (id: string, name: string)
 *   'objectIfcClassChanged'     (id: string, ifcClass: string|null)
 *   'innerDimensionsRejected'   (id: string, reason: string, name: string) — a tray's cavity did not fit its outer size (ADR-155 D2)
 *   'routeTrafficChanged'       (id: string, traffic: object|null) — what passes along a Route (ADR-197 D11)
 *   'flowNodeChanged'           (id: string, flowNode: object|null) — a Solid's node declaration (ADR-181 S1)
 *   'objectPlaceTypeChanged'    (id: string, placeType: string|null)
 *   'activeChanged'             (id: string|null)
 *   'spatialLinkAdded'          (link: SpatialLink)
 *   'spatialLinkRemoved'        (id: string)
 *
 * Rules:
 *  - SceneService is the ONLY place that calls new Solid / new Profile / new MeshView.
 *  - SceneService is the ONLY place that calls SceneModel.addObject / removeObject.
 *  - Callers (AppController) interact with domain state through `service.scene`
 *    for reads and through service methods for writes.
 */
import { Vector3, Quaternion, Raycaster } from 'three'
import { EventEmitter } from '../core/EventEmitter.js'
import { SceneModel } from '../model/SceneModel.js'
import { MeshView } from '../view/MeshView.js'
import { Solid }   from '../domain/Solid.js'
import { relationBodyOf, middleOfBody } from '../domain/relationBody.js'
import { faceSnapDelta } from '../domain/arrangementGeometry.js'
import { Profile } from '../domain/Profile.js'
import { createInitialCorners } from '../model/CuboidModel.js'
import { Vertex } from '../graph/Vertex.js'
import { Edge }   from '../graph/Edge.js'
import { BffClient, BffUnavailableError, WsChannel } from './BffClient.js'
import { serializeScene, base64ToF32, base64ToU32 } from './SceneSerializer.js'
import { decompileLayout } from '../layout/LayoutDecompiler.js'
import { ImportedMesh } from '../domain/ImportedMesh.js'
import { isTurnable } from '../domain/turnable.js'
import { ImportedMeshView } from '../view/ImportedMeshView.js'
import { MeasureLine } from '../domain/MeasureLine.js'
import { readMeasurement, measuresFromDto, measuredRefs, MEASURE_KIND } from '../domain/measurement.js'
import { FrameOrigin } from '../domain/FrameOrigin.js'
import { measuredPoints } from '../domain/measuredPoint.js'
import { MeasureLineView } from '../view/MeasureLineView.js'
import { CoordinateFrame } from '../domain/CoordinateFrame.js'
import { CoordinateFrameView } from '../view/CoordinateFrameView.js'
import {
  CONTEXTUAL, VISIBILITY_ENTRY,
  visibilityKindOf, defaultExplicit, composeVisibility,
} from '../view/VisibilityAxes.js'
import {
  ROBOT_ROLE, TCP_MOUNTED_ON, Robot, isRobotRole, isRobotBaseFrame, isTcpMountedOn,
  isFlangeMountedTcp, isLegacyBaseRelativeTcp, isRobotTcpFrame,
  resolveRobots, robotBaseSeedPose, nextRobotBaseName, nextRobotTcpName,
} from '../domain/robotFrames.js'
import { isRobotModelId, robotModelById } from '../domain/robotModel.js'
import { normalizeTransfers, assertTransferEndpoints } from '../domain/transfer.js'
import { normalizeFlowNode } from '../domain/flowNode.js'
import { normalizeTraffic } from '../domain/traffic.js'
import { DEFAULT_TOOL_MOUNT, toolMountEditBlockedReason } from '../domain/robotTool.js'
import { DEFAULT_HAND_BY_KIND } from '../domain/robotHand.js'
import {
  isCameraFrame, resolveCameras, nextCameraName, cameraSeedPose, DEFAULT_CAMERA_DECLARATION,
  cameraDeclarationOf,
} from '../domain/visionCamera.js'
import { FRAME_ROLE, isFrameRole, isViewerFrame, nextPersonName, personSeedPose } from '../domain/viewerFrame.js'
import { carriesThings, hubSeedPoint } from '../domain/flowGraph.js'
import { GRIPPER_KIND } from '../context/GraspDeclarationCatalog.js'
import {
  ORIGIN_FRAME_NAME, isOriginFrame, isOriginFrameName, findOriginFrame,
} from '../domain/originFrame.js'
import { AnnotatedLine }   from '../domain/AnnotatedLine.js'
import { AnnotatedRegion } from '../domain/AnnotatedRegion.js'
import { pointInPolygonXY } from '../domain/planar.js'
import { AnnotatedPoint }  from '../domain/AnnotatedPoint.js'
import { AnnotatedLineView }   from '../view/AnnotatedLineView.js'
import { AnnotatedRegionView } from '../view/AnnotatedRegionView.js'
import { AnnotatedPointView }  from '../view/AnnotatedPointView.js'
import { SpatialLink, migrateLinkType } from '../domain/SpatialLink.js'
import { migrateSceneRelations, isSameUnclaimed } from '../layout/LegacyRelations.js'
import { SCENE_JSON_VERSION } from '../layout/LayoutDslSchema.js'
import { SpatialLinkView } from '../view/SpatialLinkView.js'
import { RoleService } from './RoleService.js'
import { constraintSolver } from './ConstraintSolver.js'
import { fixedJointFollowers, drivesSourcePose } from '../domain/fixedJointFollowers.js'
import { keptTogether } from '../domain/placedOnFrame.js'
import { carriedByZones } from '../domain/zoneCarry.js'
import { getIFCClassEntry } from '../domain/IFCClassRegistry.js'
import { hollowBodyGap, sizeOfCorners } from '../domain/hollowBody.js'
import {
  PLACEMENT, SUPPORT_TOLERANCE,
  placementOf, restsOnSurfaces, resolvePlacementDelta, resolveFaceExtrudeDistance, supportUnder, landingGroundZ,
  stackAssistApplies, supportProbeOf, footprintSamplesFor, bottomZFor,
  probeNeedsWorldOrigin, providesSupportSurface,
} from '../domain/placement.js'
import {
  containsRefusal, elevationChangeRefusal, placeTypeRefusal, plateElevationOf, floorOf, isZone,
} from '../domain/zone.js'

/**
 * Minimum 2D (XY-projected) distance from any polyline segment to any point.
 * Used for clearance evaluation of bounded_by SpatialLinks.
 * @param {import('three').Vector3[]} linePoints  ordered polyline vertices
 * @param {import('three').Vector3[]} testPoints  points to test against
 * @returns {number} minimum distance in world units
 */
function _minDistPolylineToPoints(linePoints, testPoints) {
  let minDist = Infinity
  for (let i = 0; i < linePoints.length - 1; i++) {
    const ax = linePoints[i].x,     ay = linePoints[i].y
    const bx = linePoints[i + 1].x, by = linePoints[i + 1].y
    const dx = bx - ax,             dy = by - ay
    const segLen2 = dx * dx + dy * dy
    for (const pt of testPoints) {
      const px = pt.x, py = pt.y
      let t = 0
      if (segLen2 > 1e-10) {
        t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / segLen2))
      }
      const cx2 = ax + t * dx, cy2 = ay + t * dy
      const dist = Math.sqrt((px - cx2) ** 2 + (py - cy2) ** 2)
      if (dist < minDist) minDist = dist
    }
  }
  return minDist
}

/** Where a look down begins when nothing says otherwise (mm). */
const ABOVE_EVERYTHING = 10000

/** Whether a ray met the side of a body that faces up, as it stands in the world. */
const facesUp = (hit) => hit.face.normal.clone().transformDirection(hit.object.matrixWorld).z > 0

/**
 * The flange pose used when no arm model is injected (headless / node tests):
 * the flange coincides with the base. Declared rather than defaulted inline so
 * "no arm" is a named answer, not an accident of `?? identity` (原則 #31).
 */
const NO_ARM_FLANGE_POSE = Object.freeze({
  position:   Object.freeze({ x: 0, y: 0, z: 0 }),
  quaternion: Object.freeze({ x: 0, y: 0, z: 0, w: 1 }),
})

/** A body's `placedOn` as the scene holds it, from its JSON. */
const placedOnFrom = (json, idOf) => (json ? {
  frameId: idOf(json.frameId),
  position: new Vector3(json.position.x, json.position.y, json.position.z),
  rotation: new Quaternion(json.rotation.x, json.rotation.y, json.rotation.z, json.rotation.w),
} : null)

export class SceneService extends EventEmitter {
  /**
   * @param {import('three').Scene} threeScene  Three.js scene used for MeshView creation/disposal
   * @param {{ flangeRestPoseByModel?: Record<string, {position:{x:number,y:number,z:number},
   *   quaternion:{x:number,y:number,z:number,w:number}}>|null }} [opts]  ADR-151: the
   *   flange (tool0) pose at the shared rest pose in the robot BASE frame (mm),
   *   DERIVED from the URDF FK and injected by the browser composition root
   *   (AppController ← view/robotSkeleton.js) — ONE PER MODEL (ADR-179 D4): each
   *   robot's tcp is composed through the flange of the arm ITS base declares.
   *   Each tcp stores only its tool mount (`tool0 → tcp`). A robot whose model is
   *   undeclared draws no arm (ADR-179 D2), and headless/test contexts inject no
   *   table: the flange is then DECLARED to coincide with the base
   *   (`NO_ARM_FLANGE_POSE`) — the same "no arm" answer the pre-ADR-151 seed
   *   gave. Never a hand-copied constant.
   */
  constructor(threeScene, opts = {}) {
    super()
    this._threeScene = threeScene
    this._model      = new SceneModel()
    this._flangeRestPoseByModel = opts.flangeRestPoseByModel ?? null
    /** @type {BffClient|null} */
    this._bff        = null
    /** Server-assigned scene id when synced with the BFF. */
    this._remoteId   = null
    /** @type {WsChannel|null} */
    this._wsChannel  = null
    /** Unsubscribe functions for active WS handlers. */
    this._wsUnsubs   = []
    /**
     * World pose cache for CoordinateFrame entities (ADR-020).
     * Populated by _updateWorldPoses() each animation frame.
     * Source of truth for world position; never stored on the entity itself.
     * @type {Map<string, { position: import('../types/spatial.js').WorldVector3, quaternion: import('three').Quaternion }>}
     */
    this._worldPoseCache = new Map()
    /** Where a body placed from a frame and that frame were last seen (ADR-231). @type {WeakMap<Solid, {frame: object, body: object}>} */
    this._placedSeen = new WeakMap()
    /**
     * SpatialLink rendering views (ADR-030 Phase 3).
     * Keyed by SpatialLink.id. Parallel to _model.links.
     * @type {Map<string, SpatialLinkView>}
     */
    this._linkViews = new Map()
    /**
     * The `explicit` visibility axis (ADR-096) — "the user said always show
     * this". Only entities whose value was actually DECLARED appear here; an
     * absent entry means "nobody has said anything yet" and reads back as the
     * declared default for its kind (`VisibilityAxes.defaultExplicit`). That
     * distinction is the whole point: the defect this replaces was a row seeded
     * with `true` that could not be told apart from a stated `true` (原則 #31).
     *
     * Keyed by the ENTITY, not by id, so it (a) cannot leak — a deleted entity
     * takes its axis with it (原則 #9) — and (b) survives the detach/reattach
     * an undo of a delete performs, which keeps the same instance. An eye closed
     * before an undo is still closed after the redo (ADR-090's requirement).
     *
     * Session state on purpose: NOT serialized. Presentation state does not go
     * on the wire (原則 #29 / ADR-096 §Consequences); if a requirement for
     * persisting it appears, that is a new ADR, not a quiet extra field.
     * @type {WeakMap<object, boolean>}
     */
    this._explicitVisible = new WeakMap()
    /**
     * The `contextual` visibility axis (ADR-096) — "show this for now, because
     * of what is selected". Replaced WHOLESALE by `setContextualFrames()`; no
     * caller adds or removes single entries, which is what makes "the context
     * forgot to hide one of them" unrepresentable rather than merely unlikely.
     * @type {Map<string, string>}  entityId → CONTEXTUAL member
     */
    this._contextualFrames = new Map()
    /**
     * Local-space vertex positions for mounted Annotated* entities (ADR-032 Phase H-2).
     * Keyed by SpatialLink.id (mounts link).
     * Populated by mountAnnotation(); cleared by unmountAnnotation().
     * _updateMountedAnnotations() reads this every frame and writes world positions
     * back to vertex.position so the rest of the app continues to see world coords.
     * @type {Map<string, { sourceId: string, localPositions: import('three').Vector3[] }>}
     */
    this._mountLocalPositions = new Map()
    /**
     * Relative transforms for fixed-joint CoordinateFrame pairs (ADR-038, jointType='fixed').
     * Keyed by SpatialLink.id. Populated by fastenFrame(); cleared by unfastenFrame() / detachSpatialLink().
     * _updateFixedJointFrames() reads this every frame and drives the source CF's
     * world pose to match targetPose × relativeTransform.
     * @type {Map<string, { sourceId: string, relativeOffset: import('three').Vector3, relativeQuat: import('three').Quaternion }>}
     */
    this._fixedJointTransforms = new Map()
    /**
     * Set of fastened linkIds detected as part of a cycle in the previous frame.
     * Used to debounce the constraintCycleDetected event so it fires only when
     * the cyclic set changes (ADR-035 §2).
     * @type {Set<string>}
     */
    this._prevCyclicLinkIds = new Set()

    // ── Rubber-band link highlight state ──────────────────────────────────────
    /** Entity IDs currently selected (not dragging). Drives link opacity. */
    this._linkSelectedIds = new Set()
    /** Entity IDs currently being grabbed. Drives marching ants + tension. */
    this._dragEntityIds   = new Set()
    /** Loop clock when the current grab began (NaN = no grab) — the marching ants read elapsed time from it (ADR-166 M4d1). */
    this._grabClockStart  = NaN
    /** Last animation-loop clock (seconds) — read by `_updateSpatialLinkViews` (ADR-166 M4b). */
    this._linkClock       = NaN
    /**
     * View context for HTML label rendering (camera, renderer, container).
     * Set by AppController.setViewContext() after construction.
     * @type {{ camera: import('three').Camera|null, renderer: import('three').WebGLRenderer|null, container: HTMLElement|null }}
     */
    this._viewContext = { camera: null, renderer: null, container: null }
  }

  /**
   * Provides the camera/renderer/container needed for HTML label projection on
   * CoordinateFrameView. Called once by AppController after construction.
   * @param {{ camera: import('three').Camera, renderer: import('three').WebGLRenderer, container: HTMLElement }} ctx
   */
  setViewContext(ctx) {
    this._viewContext = ctx
  }

  /**
   * Constructs a MeshView wired with the label view context (ADR-070) —
   * the single construction point so no creation path forgets the deps.
   * @returns {MeshView}
   */
  _newMeshView() {
    const { camera = null, renderer = null, container = null } = this._viewContext
    return new MeshView(this._threeScene, camera, renderer, container)
  }

  /** ImportedMeshView twin of _newMeshView (ADR-070). */
  _newImportedMeshView() {
    const { camera = null, renderer = null, container = null } = this._viewContext
    return new ImportedMeshView(this._threeScene, camera, renderer, container)
  }

  /**
   * Pushes the entity's identity (name + IFC classification) into its mesh
   * view — floating label text/accent and base-colour tint (ADR-070).
   * Call after any creation/deserialization path and after setIfcClass.
   * Views without the label interface are skipped via optional calls.
   * @param {object} obj  scene entity
   */
  _syncIdentityVisuals(obj) {
    obj.meshView?.setLabelText?.(obj.name)
    obj.meshView?.setIfcTint?.(getIFCClassEntry(obj.ifcClass ?? null))
  }

  // ── BFF integration (ADR-015, Phase A) ────────────────────────────────────

  /**
   * Initialises the BFF client. Safe to call before/after object operations.
   * Attempts to fetch a dev token; silently skips on network error.
   * @param {string} [baseUrl]  defaults to '/api'
   */
  async connectBff(baseUrl = '/api', { fetchImpl } = {}) {
    // Remember the transport, so the reconnect paths that call `connectBff()`
    // with no arguments (GraspController, when it finds `bff` null) rebuild the
    // SAME client rather than silently falling back to the network. One owner of
    // "which transport this session speaks over" (§1.1) — without this, a stubbed
    // static build would work until the first reconnect and then start failing
    // against a BFF that is not there (ADR-117).
    if (fetchImpl) this._fetchImpl = fetchImpl
    this._bff = new BffClient(baseUrl, { fetchImpl: this._fetchImpl })
    try {
      await this._bff.fetchToken()
    } catch {
      // BFF unreachable — stay in local-only mode
      this._bff = null
    }
  }

  /** true when BFF connection is active. */
  get bffConnected() { return this._bff !== null }

  /** The connected BffClient, or null (ADR-054 grasp walkthrough reads this). */
  get bff() { return this._bff }

  // ── WebSocket Geometry Service (ADR-017, Phase B) ──────────────────────────

  /**
   * Opens a WebSocket channel to the BFF Geometry Service.
   * On `session.ready`, sends `session.resume` with the current remote scene id
   * so the server restores graph state from the DB.
   *
   * `geometry.update` messages are automatically applied to matching MeshView instances.
   * Callers can also subscribe to the underlying WsChannel via `sceneService.wsChannel`.
   *
   * No-ops if BFF is not connected or WS is already open.
   * @returns {WsChannel|null}
   */
  openGeometryChannel() {
    if (!this._bff) return null
    if (this._wsChannel?.isOpen) return this._wsChannel
    this._wsChannel = this._bff.openWs()

    const unsubReady = this._wsChannel.on('session.ready', () => {
      if (this._remoteId) {
        this._wsChannel.send('session.resume', { sceneId: this._remoteId })
      }
    })

    const unsubGeom = this._wsChannel.on('geometry.update', (payload) => {
      this._applyGeometryUpdate(payload)
    })

    const unsubClose = this._wsChannel.on('close', () => {
      console.warn('[SceneService] WS channel closed')
      this.emit('wsDisconnected')
    })

    this._wsUnsubs = [unsubReady, unsubGeom, unsubClose]
    this.emit('wsConnected')
    return this._wsChannel
  }

  /** Closes the WebSocket channel and cleans up handlers. */
  closeGeometryChannel() {
    this._wsUnsubs.forEach(fn => fn())
    this._wsUnsubs = []
    this._bff?.closeWs()
    this._wsChannel = null
  }

  /** Returns the active WsChannel, or null if not opened. */
  get wsChannel() { return this._wsChannel }

  /** true when the geometry WebSocket channel is open. */
  get wsConnected() { return this._wsChannel?.isOpen ?? false }

  /**
   * Applies a geometry.update message from the Geometry Service to the matching
   * scene object's MeshView.
   *
   * Accepts both the legacy plain-array format and the base64 binary format
   * (positionsB64 / normalsB64 / indicesB64) introduced to reduce WS payload size.
   *
   * Phase C: If the objectId is not yet registered in the SceneModel, an
   * ImportedMesh is auto-created (thin-client entity for server-side geometry).
   *
   * @param {{ objectId: string,
   *           positionsB64?: string, normalsB64?: string, indicesB64?: string,
   *           positions?: number[], normals?: number[], indices?: number[] }} payload
   */
  _applyGeometryUpdate({ objectId, positionsB64, normalsB64, indicesB64, positions, normals, indices }) {
    const pos = positionsB64 ? base64ToF32(positionsB64) : positions
    const nrm = normalsB64  ? base64ToF32(normalsB64)   : normals
    const idx = indicesB64  ? base64ToU32(indicesB64)   : indices
    if (!objectId || !pos?.length) return

    let obj = this._model.getObject(objectId)

    // Auto-create an ImportedMesh when the server references an unknown object
    if (!obj) {
      obj = this.createImportedMesh(objectId, `Import_${objectId}`)
    }

    if (obj instanceof ImportedMesh) {
      try {
        obj.meshView.updateGeometryBuffers(pos, nrm, idx)
        // Initialise synthetic AABB corners so grab/move operations work.
        obj.initCorners(obj.meshView.getInitialCorners8())
        obj.setMesh(pos, idx)
        this.emit('geometryApplied', { objectId })
      } catch (err) {
        console.error('[SceneService] Failed to apply geometry update:', err)
        this.emit('geometryError', { objectId, message: err.message })
      }
      return
    }

    // Cuboid path: convert flat position array to corner Vector3 array
    const corners = _positionsToCorners(pos)
    if (corners) {
      obj.meshView.updateGeometry(corners)
    }
  }

  /**
   * Saves the current scene to the BFF.
   * Creates a new scene record on the first call; updates it on subsequent calls.
   * No-ops gracefully when BFF is not connected.
   * @param {string} [name]  scene name (defaults to 'Untitled')
   * @returns {Promise<string|null>}  server-assigned scene id, or null on error
   */
  async saveScene(name = 'Untitled') {
    if (!this._bff) return null
    const data = serializeScene(this._model)
    try {
      if (this._remoteId) {
        await this._bff.updateScene(this._remoteId, { name, data })
        return this._remoteId
      }
      const result = await this._bff.saveScene({ name, data })
      this._remoteId = result.id
      return result.id
    } catch (err) {
      if (err instanceof BffUnavailableError) {
        console.warn('[SceneService] BFF unavailable — save skipped:', err.cause)
        return null
      }
      throw err
    }
  }

  /**
   * Loads a scene from the BFF and replaces the current scene.
   * All existing objects are disposed first. Emits objectAdded for each loaded entity.
   * @param {string} sceneId
   * @param {{ camera?: import('three').Camera, renderer?: import('three').WebGLRenderer, container?: HTMLElement }} [viewContext]
   *   Required only when the scene contains MeasureLine objects (for label rendering).
   * @returns {Promise<boolean>}  true on success
   */
  async loadScene(sceneId, viewContext = {}) {
    if (!this._bff) return false
    try {
      const remote = await this._bff.getScene(sceneId)
      const { scene: data } = migrateSceneRelations(remote.data, SCENE_JSON_VERSION)   // ADR-168 S2-2
      this._clearScene()
      const entities = this._deserializeEntities(data, viewContext)
      for (const entity of entities) {
        this._model.addObject(entity)
        this.emit('objectAdded', entity)
      }
      for (const dto of (data.links ?? [])) {
        try {
          // Migrate old linkType field (v1.2) to jointType/semanticType (v1.3)
          const [jt, st] = dto.jointType !== undefined
            ? [dto.jointType ?? null, dto.semanticType]
            : migrateLinkType(dto.linkType)
          const link = new SpatialLink(dto.id, dto.sourceId, dto.targetId, jt, st, dto.properties ?? {})
          this._model.addLink(link)
          this._createLinkView(link)
          this.emit('spatialLinkAdded', link)
        } catch (err) {
          console.warn('[SceneService] loadScene: skipping link', dto.id, err)
        }
      }
      this._adoptUnclaimed(data.unclaimedRelations, (id) => id)
      this._remoteId = sceneId

      // Rebuild Solid geometry in parallel via Wasm worker (ADR-027 Phase 2).
      const solids = entities.filter(e => e instanceof Solid)
      await this.batchRebuildSolids(solids)

      // Migration: ensure every Solid has an Origin CF (ADR-037 §6).
      this._ensureOriginFrames(solids)

      // Robot frames (ADR-084 §2 / ADR-090 Decision 2): UPGRADE only — stamp the
      // declared roles / re-home a legacy tcp on a scene that predates them. No
      // seeding: a loaded scene with no robot legitimately has none, and
      // re-seeding here would let the seed rule overrule the stored scene (§1.1).
      this.ensureRobotFrames()

      // One synchronous world-pose pass so _worldPoseCache is populated, then
      // reactivate geometric constraints (_fixedJointTransforms / _mountLocalPositions).
      this._updateWorldPoses()
      this._reactivateLiveLinks()
      // Honour what was saved: below-grade geometry becomes a declaration rather
      // than being clamped away (ADR-097 §Consequences / #11).
      this._adoptBelowGradeIntent()

      return true
    } catch (err) {
      if (err instanceof BffUnavailableError) {
        console.warn('[SceneService] BFF unavailable — load skipped:', err.cause)
        return false
      }
      throw err
    }
  }

  /**
   * Returns the list of scenes stored on the BFF (metadata only).
   * @returns {Promise<{ id, name, created_at, updated_at }[]>}
   */
  async listScenes() {
    if (!this._bff) return []
    try {
      return await this._bff.listScenes()
    } catch (err) {
      if (err instanceof BffUnavailableError) return []
      throw err
    }
  }

  /**
   * Reconstructs live domain entities from a plain-JSON scene DTO.
   * Kept in SceneService so entity creation (new Solid/Profile/MeshView)
   * stays within the service boundary (ADR-011).
   * @param {object} data  Parsed `data` field from BFF
   * @param {{ camera?: import('three').Camera, renderer?: import('three').WebGLRenderer, container?: HTMLElement }} viewContext
   * @returns {(Solid|Profile|MeasureLine|CoordinateFrame)[]}
   */
  _deserializeEntities(data, viewContext = {}) {
    const entities = []
    for (const dto of (data.objects ?? [])) {
      // Accept both new ('Solid') and legacy ('Cuboid') type strings
      if (dto.type === 'Solid' || dto.type === 'Cuboid') {
        let solid
        if (dto.position && dto.orientation && dto.localCorners) {
          // v1.3+ format: restore primary triple directly via setPose (ADR-040)
          const vertices = Array.from({ length: 8 }, (_, i) => new Vertex(`${dto.id}_v${i}`, new Vector3()))
          solid = new Solid(dto.id, dto.name, vertices, this._newMeshView())
          solid.setPose(
            new Vector3(dto.position.x, dto.position.y, dto.position.z),
            new Quaternion(dto.orientation.x, dto.orientation.y, dto.orientation.z, dto.orientation.w),
            dto.localCorners.map(lc => new Vector3(lc.x, lc.y, lc.z))
          )
        } else {
          // Legacy format: vertices are world corners; bodyRotation may be non-identity
          const vertices = dto.vertices.map(v => new Vertex(v.id, new Vector3(v.x, v.y, v.z)))
          solid = new Solid(dto.id, dto.name, vertices, this._newMeshView())
          if (dto.bodyRotation) {
            // _initFromWorldCorners stored localCorners as (worldCorner - centroid), which is the
            // world-space offset, not the body-frame offset. De-rotate to fix them (ADR-040).
            const q    = new Quaternion(dto.bodyRotation.x, dto.bodyRotation.y, dto.bodyRotation.z, dto.bodyRotation.w)
            const invQ = q.clone().invert()
            for (let i = 0; i < 8; i++) solid.localCorners[i].applyQuaternion(invQ)
            // _position is already correct (centroid from _initFromWorldCorners).
            // restorePose() sets orientation and rebuilds world corners via the public API.
            solid.restorePose(solid._position, q)
          }
        }
        solid.description = dto.description ?? ''
        solid.ifcClass    = dto.ifcClass    ?? null
        if (dto.innerDimensions) this.setInnerDimensions(solid, dto.innerDimensions)
        if (dto.look) this.setLook(solid, dto.look)
        // ADR-181 S1: restored AS DECLARED; a malformed one is refused with the reason.
        solid.flowNode = normalizeFlowNode(dto.flowNode)
        solid.placedOn = placedOnFrom(dto.placedOn, id => id)
        this._syncIdentityVisuals(solid)
        // Geometry is rebuilt asynchronously by batchRebuildSolids() after all
        // entities are created — see loadScene() / importFromJson().
        entities.push(solid)
      // Accept both new ('Profile') and legacy ('Sketch') type strings
      } else if (dto.type === 'Profile' || dto.type === 'Sketch') {
        const meshView = this._newMeshView()
        meshView.setVisible(false)
        const profile = new Profile(dto.id, dto.name, meshView)
        profile.description = dto.description ?? ''
        if (dto.sketchRect) {
          const p1 = new Vector3(dto.sketchRect.p1.x, dto.sketchRect.p1.y, dto.sketchRect.p1.z)
          const p2 = new Vector3(dto.sketchRect.p2.x, dto.sketchRect.p2.y, dto.sketchRect.p2.z)
          profile.setRect(p1, p2)
        }
        this._syncIdentityVisuals(profile)
        entities.push(profile)
      } else if (dto.type === 'MeasureLine') {
        const { camera, renderer, container = document.body } = viewContext
        if (!camera || !renderer) continue  // skip if no view context
        const p1 = new Vector3(dto.p1.x, dto.p1.y, dto.p1.z)
        const p2 = new Vector3(dto.p2.x, dto.p2.y, dto.p2.z)
        const measures = measuresFromDto(dto)   // before the view: a refused entry leaves nothing behind
        const v0 = new Vertex(`${dto.id}_v0`, p1)
        const v1 = new Vertex(`${dto.id}_v1`, p2)
        const e0 = new Edge(`${dto.id}_e0`, v0, v1)
        const meshView = new MeasureLineView(this._threeScene, container, camera, renderer, measures.kind === MEASURE_KIND.DISTANCE)
        const entity   = new MeasureLine(dto.id, dto.name, [v0, v1], [e0], meshView, measures)
        meshView.update(entity.p1, entity.p2)
        entities.push(entity)
      } else if (dto.type === 'ImportedMesh') {
        const meshView  = this._newImportedMeshView()
        const entity    = new ImportedMesh(dto.id, dto.name, meshView)
        entity.ifcClass = dto.ifcClass ?? null
        entity.original = dto.original ?? null
        const positions = base64ToF32(dto.positions)
        const normals   = dto.normals  ? base64ToF32(dto.normals)  : null
        const indices   = dto.indices  ? base64ToU32(dto.indices)  : null
        meshView.updateGeometryBuffers(positions, normals, indices)
        meshView.place(dto.offset, dto.rotation)
        entity.orientation.copy(meshView.cuboid.quaternion)
        entity.initCorners(meshView.getInitialCorners8())
        entity.setMesh(positions, indices)
        this._syncIdentityVisuals(entity)
        entities.push(entity)
      } else if (dto.type === 'CoordinateFrame') {
        const { camera: cfCam = null, renderer: cfRnd = null, container: cfCnt = null } = viewContext
        const meshView = new CoordinateFrameView(this._threeScene, cfCam, cfRnd, cfCnt)
        meshView.setLabelText(dto.name)
        const frame    = new CoordinateFrame(dto.id, dto.name, dto.parentId, meshView)
        if (dto.translation) {
          frame.translation.set(dto.translation.x, dto.translation.y, dto.translation.z)
        }
        if (dto.rotation) {
          frame.rotation.set(dto.rotation.x, dto.rotation.y, dto.rotation.z, dto.rotation.w)
        }
        // Restore provenance field (ADR-034 §8.4, backward-compatible: null on missing key)
        if (dto.declaredBy === 'modeller' || dto.declaredBy === 'integrator') {
          frame.declaredBy = dto.declaredBy
        }
        _restoreRobotRole(frame, dto)
        entities.push(frame)
      } else if (dto.type === 'AnnotatedLine') {
        const { camera = null, renderer = null, container = document.body } = viewContext
        const points  = dto.vertices.map(v => new Vector3(v.x, v.y, v.z))
        const meshView = new AnnotatedLineView(this._threeScene, points, dto.placeType ?? null, renderer, camera, container, dto.name ?? '', dto.id)
        const entity   = AnnotatedLine.fromPoints(dto.id, dto.name, points, meshView)
        entity.description = dto.description ?? ''
        entity.placeType   = dto.placeType   ?? null
        if (entity.placeType) meshView.setPlaceType(entity.placeType)
        entity.traffic = normalizeTraffic(dto.traffic)
        if (entity.traffic) meshView.setTraffic(entity.traffic)
        entities.push(entity)
      } else if (dto.type === 'AnnotatedRegion') {
        const { camera = null, renderer = null, container = document.body } = viewContext
        const points  = dto.vertices.map(v => new Vector3(v.x, v.y, v.z))
        const meshView = new AnnotatedRegionView(this._threeScene, points, dto.placeType ?? null, renderer, camera, container, dto.name ?? '', dto.id)
        const entity   = AnnotatedRegion.fromPoints(dto.id, dto.name, points, meshView)
        entity.description = dto.description ?? ''
        entity.placeType   = dto.placeType   ?? null
        if (entity.placeType) meshView.setPlaceType(entity.placeType)
        entities.push(entity)
      } else if (dto.type === 'AnnotatedPoint') {
        const { camera = null, renderer = null, container = document.body } = viewContext
        const point  = new Vector3(dto.vertex.x, dto.vertex.y, dto.vertex.z)
        const meshView = new AnnotatedPointView(
          this._threeScene, camera, container, renderer, point, dto.name, dto.placeType ?? null, dto.id,
        )
        const entity  = AnnotatedPoint.fromPoint(dto.id, dto.name, point, meshView)
        entity.description = dto.description ?? ''
        entity.placeType   = dto.placeType   ?? null
        if (entity.placeType) meshView.setPlaceType(entity.placeType, entity.name)
        entities.push(entity)
      }
    }
    return entities
  }

  /**
   * Imports a parsed scene JSON (from SceneImporter.parseImportJson) into the scene.
   *
   * - clear=true  → clears the current scene first (replaces it)
   * - clear=false → merges into the current scene; all IDs are remapped to avoid collisions
   *
   * CoordinateFrames that appear as standalone objects in the export JSON are
   * imported; the `attachedFrames` arrays inside each parent entry are ignored
   * (they are informational duplicates).
   *
   * An ImportedMesh without its buffers (a v1.0 file) is skipped, and counted as skipped.
   *
   * Emits: 'objectAdded' for each successfully reconstructed entity.
   *
   * @param {{ version: string, objects: object[], unread?: number }} source  output of parseImportJson() or a compiled scene
   * @param {{ camera?: import('three').Camera, renderer?: import('three').WebGLRenderer, container?: HTMLElement }} viewContext
   * @param {{ clear?: boolean }} [options]
   * @returns {{ imported: number, skipped: number }}
   */
  async importFromJson(source, viewContext = {}, { clear = true, preserve = null } = {}) {
    // A retired relation word (`above` / `adjacent`) never becomes a link: it
    // moves into an unclaimed relation first (ADR-168 S2-2). Throws, before the
    // scene is touched, on an old link that also has a joint.
    const { scene: parsed } = migrateSceneRelations(source, SCENE_JSON_VERSION)
    // `preserve` narrows the clear to the previous projection (ADR-131). Ids are
    // still reused (the `clear` branch below), which is what keeps `_refToId`
    // valid across a regeneration — the preserved entities carry generated ids
    // that cannot collide with ref-derived ones.
    if (clear) this._clearScene(preserve)

    // When merging, build an id-remap table so imported IDs never collide.
    // When clearing first, reuse original IDs (simpler undo story).
    const idMap = new Map()   // originalId → newId
    const remapId = (origId) => {
      if (clear) return origId
      if (!idMap.has(origId)) idMap.set(origId, `imp_${idMap.size}_${Date.now()}`)
      return idMap.get(origId)
    }

    // Filter out standalone CoordinateFrame entries — process them after their parents
    const nonFrames = parsed.objects.filter(o => o.type !== 'CoordinateFrame')
    const frames    = orderFramesParentFirst(parsed.objects.filter(o => o.type === 'CoordinateFrame'))

    let imported = 0
    let skipped  = source.unread ?? 0   // what `parseImportJson` left out is not here either
    const solids = []

    for (const dto of [...nonFrames, ...frames]) {
      try {
        const entity = this._reconstructEntity(dto, viewContext, remapId)
        if (!entity) { skipped++; continue }
        this._model.addObject(entity)
        this.emit('objectAdded', entity)
        if (entity instanceof Solid) solids.push(entity)
        imported++
      } catch (err) {
        console.warn('[SceneService] importFromJson: skipping entry', dto.id, err)
        skipped++
      }
    }

    // Rebuild Solid geometry in parallel via Wasm worker (ADR-027 Phase 2).
    await this.batchRebuildSolids(solids)

    // Migration: ensure every Solid has an Origin CF (ADR-037 §6).
    this._ensureOriginFrames(solids)

    // Robot frames (ADR-084 §2 / ADR-090 Decision 2): UPGRADE only — an imported
    // .ctx.json / compiled layout carrying no robot stays at zero robots (a
    // first-class state), instead of the entry path silently repairing it to one.
    this.ensureRobotFrames()

    // Import SpatialLinks (v1.2+); silently skip on older exports.
    for (const dto of (parsed.links ?? [])) {
      try {
        // Migrate old linkType field (v1.2) to jointType/semanticType (v1.3)
        const [jt, st] = dto.jointType !== undefined
          ? [dto.jointType ?? null, dto.semanticType]
          : migrateLinkType(dto.linkType)
        const link = new SpatialLink(
          remapId(dto.id),
          remapId(dto.sourceId),
          remapId(dto.targetId),
          jt,
          st,
          dto.properties ?? {},
        )
        this._model.addLink(link)
        this._createLinkView(link)
        this.emit('spatialLinkAdded', link)
        imported++
      } catch (err) {
        console.warn('[SceneService] importFromJson: skipping link', dto.id, err)
        skipped++
      }
    }
    this._adoptUnclaimed(parsed.unclaimedRelations, remapId)

    // One synchronous world-pose pass so _worldPoseCache is populated, then
    // reactivate geometric constraints for any imported fastened / mounts links.
    this._updateWorldPoses()
    this._reactivateLiveLinks()
    this._adoptBelowGradeIntent()

    // The composition runs ONCE over the loaded scene (ADR-143). Every other
    // entry into the scene reaches `applyEntityVisibility` — attach, the eye,
    // the selection axis — but the import loop only called `addObject`, so a
    // view that constructs hidden (`CoordinateFrameView`: "hidden until
    // explicitly shown") stayed hidden no matter what its kind DECLARED. The
    // declared default was authoritative for the row and unreachable by the
    // pixel, which is the exact disagreement ADR-096 exists to remove (症状 1).
    // It surfaced the day ADR-142 flipped `ROBOT_BASE_SEEDED` to `true`: before
    // that, every imported kind happened to declare `false`, so "never composed"
    // and "composed to hidden" were indistinguishable (原則 #31 — the agreement
    // was a coincidence of the values, not a property of the path).
    //
    // The sweep is over the WHOLE model rather than the imported ids: frames
    // that `_ensureOriginFrames` / `ensureRobotFrames` create above are also
    // new, and a merge import (`clear:false`) leaves earlier entities whose
    // composition is idempotent — `_explicitVisibleOf` reads the user's own
    // `explicit` writes before it ever falls back to a default, so re-composing
    // cannot overwrite a choice the user made.
    for (const obj of this._model.objects.values()) this.applyEntityVisibility(obj.id)

    return { imported, skipped }
  }

  /**
   * Rebuilds cuboid geometry for multiple Solid objects in parallel using the
   * Wasm worker (ADR-027 Phase 2).  Falls back to the synchronous JS path
   * automatically when the Wasm worker is unavailable.
   *
   * Emits progress events so the UI can display a spinner when N > BATCH_PROGRESS_THRESHOLD:
   *   'batchRebuildStart'    { total: number }
   *   'batchRebuildProgress' { done: number, total: number }
   *   'batchRebuildEnd'
   *
   * @param {import('../domain/Solid.js').Solid[]} solids
   * @returns {Promise<void>}
   */
  async batchRebuildSolids(solids) {
    const BATCH_PROGRESS_THRESHOLD = 3
    const total = solids.length
    if (total === 0) return

    const showProgress = total > BATCH_PROGRESS_THRESHOLD
    if (showProgress) this.emit('batchRebuildStart', { total })

    let done = 0
    await Promise.all(solids.map(async (solid) => {
      await solid.meshView.rebuildGeometry(solid.corners)
      done++
      if (showProgress) this.emit('batchRebuildProgress', { done, total })
    }))

    if (showProgress) this.emit('batchRebuildEnd')
  }

  /**
   * Reconstructs a single domain entity from an export-format DTO.
   * Returns null when the entry should be skipped (e.g. ImportedMesh without geometry).
   * @private
   */
  _reconstructEntity(dto, viewContext, remapId) {
    const newId = remapId(dto.id)

    if (dto.type === 'Solid') {
      let solid
      if (dto.position && dto.orientation && dto.localCorners) {
        // v1.3+ format (e.g. compileLayout output): restore the primary triple
        // directly via setPose (ADR-040) — mirrors _deserializeEntities.
        const vertices = Array.from({ length: 8 }, (_, i) => new Vertex(`${newId}_v${i}`, new Vector3()))
        solid = new Solid(newId, dto.name ?? 'Solid', vertices, this._newMeshView())
        solid.setPose(
          new Vector3(dto.position.x, dto.position.y, dto.position.z),
          new Quaternion(dto.orientation.x, dto.orientation.y, dto.orientation.z, dto.orientation.w),
          dto.localCorners.map(lc => new Vector3(lc.x, lc.y, lc.z))
        )
      } else {
        // Legacy format: vertices are world corners
        const vertices = dto.vertices.map((v, i) =>
          new Vertex(remapId(v.id) || `${newId}_v${i}`, new Vector3(v.x, v.y, v.z))
        )
        solid = new Solid(newId, dto.name ?? 'Solid', vertices, this._newMeshView())
      }
      solid.description = dto.description ?? ''
      solid.ifcClass    = dto.ifcClass    ?? null
      if (dto.innerDimensions) this.setInnerDimensions(solid, dto.innerDimensions)
      if (dto.look) this.setLook(solid, dto.look)
      solid.flowNode = normalizeFlowNode(dto.flowNode)   // ADR-181 S1
      solid.placedOn = placedOnFrom(dto.placedOn, remapId)
      this._syncIdentityVisuals(solid)
      // Geometry is rebuilt asynchronously by batchRebuildSolids() — see importFromJson().
      return solid
    }

    if (dto.type === 'Profile') {
      const meshView = this._newMeshView()
      meshView.setVisible(false)
      const profile = new Profile(newId, dto.name ?? 'Profile', meshView)
      profile.description = dto.description ?? ''
      if (dto.sketchRect) {
        const p1 = new Vector3(dto.sketchRect.p1.x, dto.sketchRect.p1.y, dto.sketchRect.p1.z)
        const p2 = new Vector3(dto.sketchRect.p2.x, dto.sketchRect.p2.y, dto.sketchRect.p2.z)
        profile.setRect(p1, p2)
      }
      this._syncIdentityVisuals(profile)
      return profile
    }

    if (dto.type === 'MeasureLine') {
      const { camera, renderer, container = document.body } = viewContext
      if (!camera || !renderer) return null
      const p1 = new Vector3(dto.p1.x, dto.p1.y, dto.p1.z)
      const p2 = new Vector3(dto.p2.x, dto.p2.y, dto.p2.z)
      const measures = measuresFromDto(dto, remapId)   // before the view: a refused entry leaves nothing behind
      const v0 = new Vertex(`${newId}_v0`, p1)
      const v1 = new Vertex(`${newId}_v1`, p2)
      const e0 = new Edge(`${newId}_e0`, v0, v1)
      const meshView = new MeasureLineView(this._threeScene, container, camera, renderer, measures.kind === MEASURE_KIND.DISTANCE)
      const entity   = new MeasureLine(newId, dto.name ?? 'Measure', [v0, v1], [e0], meshView, measures)
      meshView.update(entity.p1, entity.p2)
      return entity
    }

    if (dto.type === 'ImportedMesh') {
      const buffers = dto.geometry ?? dto   // an exported file before ADR-242 kept them one level down
      if (!buffers.positions) return null   // v1.0 export — no buffers, skip
      const meshView  = this._newImportedMeshView()
      const entity    = new ImportedMesh(newId, dto.name ?? 'ImportedMesh', meshView)
      entity.ifcClass = dto.ifcClass ?? null
      entity.original = dto.original ?? null
      const positions = base64ToF32(buffers.positions)
      const normals   = buffers.normals ? base64ToF32(buffers.normals) : null
      const indices   = buffers.indices ? base64ToU32(buffers.indices) : null
      meshView.updateGeometryBuffers(positions, normals, indices)
      meshView.place(dto.offset, dto.rotation)
      entity.orientation.copy(meshView.cuboid.quaternion)
      entity.initCorners(meshView.getInitialCorners8())
      entity.setMesh(positions, indices)
      this._syncIdentityVisuals(entity)
      return entity
    }

    if (dto.type === 'CoordinateFrame') {
      // `parentId == null` means WORLD-PARENTED, not "parent missing" (ADR-117).
      // Conflating the two dropped every root frame on import: a robot base is
      // world-parented by construction (the TF tree is world → robot_base → tcp,
      // ADR-084 §2 / ADR-085), so `getObject(null)` came back undefined and the
      // base was skipped — silently, as a `skipped++` nobody reads. Its tcp child
      // then lost its parent and was skipped too, so a layout that declared a
      // robot produced a scene with none, and grasp reported "no robot in the
      // scene" about a robot the document plainly declares.
      const newParentId = dto.parentId == null ? null : remapId(dto.parentId)
      // Only a frame that NAMES a parent the scene does not have is an orphan
      // (e.g. a child of an ImportedMesh that was itself skipped).
      if (newParentId !== null && !this._model.getObject(newParentId)) return null
      const { camera: cfCam = null, renderer: cfRnd = null, container: cfCnt = null } = viewContext
      const meshView = new CoordinateFrameView(this._threeScene, cfCam, cfRnd, cfCnt)
      const cfName   = dto.name ?? 'Frame'
      meshView.setLabelText(cfName)
      const frame    = new CoordinateFrame(newId, cfName, newParentId, meshView)
      if (dto.translation) {
        frame.translation.set(dto.translation.x, dto.translation.y, dto.translation.z)
      }
      if (dto.rotation) {
        frame.rotation.set(dto.rotation.x, dto.rotation.y, dto.rotation.z, dto.rotation.w)
      }
      if (dto.declaredBy === 'modeller' || dto.declaredBy === 'integrator') {
        frame.declaredBy = dto.declaredBy
      }
      _restoreRobotRole(frame, dto, remapId)
      return frame
    }

    if (dto.type === 'AnnotatedLine') {
      const { camera = null, renderer = null, container = document.body } = viewContext
      const lineName = dto.name ?? 'Line'
      const points   = dto.vertices.map(v => new Vector3(v.x, v.y, v.z))
      const meshView = new AnnotatedLineView(this._threeScene, points, dto.placeType ?? null, renderer, camera, container, lineName, newId)
      const entity   = AnnotatedLine.fromPoints(newId, lineName, points, meshView)
      entity.description = dto.description ?? ''
      entity.placeType   = dto.placeType   ?? null
      if (entity.placeType) meshView.setPlaceType(entity.placeType)
      entity.traffic = normalizeTraffic(dto.traffic)
      if (entity.traffic) meshView.setTraffic(entity.traffic)
      return entity
    }

    if (dto.type === 'AnnotatedRegion') {
      const { camera = null, renderer = null, container = document.body } = viewContext
      const regionName = dto.name ?? 'Region'
      const points   = dto.vertices.map(v => new Vector3(v.x, v.y, v.z))
      const meshView = new AnnotatedRegionView(this._threeScene, points, dto.placeType ?? null, renderer, camera, container, regionName, newId)
      const entity   = AnnotatedRegion.fromPoints(newId, regionName, points, meshView)
      entity.description = dto.description ?? ''
      entity.placeType   = dto.placeType   ?? null
      if (entity.placeType) meshView.setPlaceType(entity.placeType)
      return entity
    }

    if (dto.type === 'AnnotatedPoint') {
      const { camera = null, renderer = null, container = document.body } = viewContext
      const point    = new Vector3(dto.vertex.x, dto.vertex.y, dto.vertex.z)
      const meshView = new AnnotatedPointView(
        this._threeScene, camera, container, renderer, point, dto.name ?? 'Point', dto.placeType ?? null, newId,
      )
      const entity   = AnnotatedPoint.fromPoint(newId, dto.name ?? 'Point', point, meshView)
      entity.description = dto.description ?? ''
      entity.placeType   = dto.placeType   ?? null
      if (entity.placeType) meshView.setPlaceType(entity.placeType, entity.name)
      return entity
    }

    return null
  }

  /** Disposes all objects and links, then resets the model (local). */
  /**
   * Tear the scene down, optionally KEEPING a declared set of entities
   * (ADR-131).
   *
   * `preserve` exists because a context regeneration is a **projection swap**,
   * not a scene wipe: the document owns the entities it projects and nothing
   * else. Without it, every doc-edit destroyed entities the document never
   * created — a box added with Shift+A, an imported mesh, a measure line — and
   * did it silently, because deletion emits the same events an intentional
   * delete does (原則 #31: the loss has no state of its own to notice).
   *
   * `preserve == null` keeps the wholesale behaviour (scene load / clear), which
   * is the honest meaning there: nothing is being projected, everything goes.
   *
   * @param {Set<string>|null} [preserve] entity ids to keep, or null to clear all
   */
  _clearScene(preserve = null) {
    if (!preserve || preserve.size === 0) {
      for (const [id, obj] of this._model.objects) {
        obj.meshView.dispose(this._threeScene)
        this.emit('objectRemoved', id, obj)
      }
      for (const [id] of this._model.links) {
        this._linkViews.get(id)?.dispose(this._threeScene)
        this.emit('spatialLinkRemoved', id)
      }
      this._linkViews.clear()
      this._worldPoseCache.clear()
      this._mountLocalPositions.clear()
      this._fixedJointTransforms.clear()
      const hadUnclaimed = this._model.unclaimedRelations.length > 0
      this._model = new SceneModel()
      if (hadUnclaimed) this.emit('unclaimedRelationsChanged', this._model.unclaimedRelations)
      return
    }

    // Partial teardown: remove exactly what is NOT preserved, through the
    // aggregate's own verbs so the mounts indices stay consistent (§1.1 — the
    // model owns its bookkeeping; this method never touches the maps directly).
    // A link survives only when BOTH endpoints do: a link with one end gone is
    // not a weaker link, it is a broken one.
    // An unclaimed relation (ADR-168 S2-2) survives on the same terms as a link.
    this._model.setUnclaimedRelations(
      this._model.unclaimedRelations.filter(u => preserve.has(u.subject) && preserve.has(u.of)))
    for (const [id, link] of [...this._model.links]) {
      if (preserve.has(link.sourceId) && preserve.has(link.targetId)) continue
      this._linkViews.get(id)?.dispose(this._threeScene)
      this._linkViews.delete(id)
      this._model.removeLink(id)
      this.emit('spatialLinkRemoved', id)
    }
    for (const [id, obj] of [...this._model.objects]) {
      if (preserve.has(id)) continue
      obj.meshView.dispose(this._threeScene)
      this._model.removeObject(id)
      this._worldPoseCache.delete(id)
      this._mountLocalPositions.delete(id)
      this._fixedJointTransforms.delete(id)
      this.emit('objectRemoved', id, obj)
    }
  }

  /**
   * Add the unclaimed relations a loaded scene carries (ADR-168 S2-2), ids
   * remapped like the links'. One that says the same as one already held is
   * not doubled (`isSameUnclaimed`). Emits `unclaimedRelationsChanged`.
   * @param {object[]|undefined} incoming
   * @param {(id: string) => string} remapId
   */
  _adoptUnclaimed(incoming, remapId) {
    const held = [...this._model.unclaimedRelations]
    for (const u of incoming ?? []) {
      const next = { ...u, subject: remapId(u.subject), of: remapId(u.of) }
      if (!held.some(h => isSameUnclaimed(h, next))) held.push(next)
    }
    this._model.setUnclaimedRelations(held)
    this.emit('unclaimedRelationsChanged', this._model.unclaimedRelations)
  }

  /** Relations nobody has claimed yet, by scene id (ADR-168 S2-2). */
  getUnclaimedRelations() { return this._model.unclaimedRelations }

  // ── Aggregate root access ──────────────────────────────────────────────────

  /** Read access to the aggregate root (SceneModel). */
  get scene() { return this._model }

  // ── World pose query (ADR-020) ─────────────────────────────────────────────

  /**
   * Returns the world pose for a CoordinateFrame.
   * On a cache miss (empty cache or unknown id), eagerly runs _updateWorldPoses()
   * so callers that run synchronously before the animation loop — Outliner selection,
   * _promptAddFrame, pointer-down handlers, etc. — always get a valid pose instead
   * of null.  Redundant calls within a single frame are cheap (O(frames) recompute).
   * @param {string} frameId
   * @returns {{ position: import('three').Vector3, quaternion: import('three').Quaternion }|null}
   */
  worldPoseOf(frameId) {
    if (!this._worldPoseCache.has(frameId)) this._updateWorldPoses()
    return this._worldPoseCache.get(frameId) ?? null
  }

  /**
   * The world position of any scene entity, mm — the public read of
   * `_entityWorldCentroid` (ADR-178 S3a: where a transfer's end is). A frame
   * goes through `worldPoseOf` so a cold cache is filled rather than read as
   * absent; a Solid reads its primary `_position` (ADR-040); anything else
   * averages its corners.
   * @param {string} id
   * @returns {{x: number, y: number, z: number}|null}  null when unknown or without geometry
   */
  entityWorldPosition(id) {
    const obj = this._model.getObject(id)
    if (!obj) return null
    const p = obj instanceof CoordinateFrame ? this.worldPoseOf(id)?.position : this._entityWorldCentroid(id)
    return p ? { x: p.x, y: p.y, z: p.z } : null
  }

  /**
   * Returns the world-space quaternion of a CoordinateFrame's parent.
   * For a Solid parent: Solid.bodyRotation.
   * For a CF parent: cache entry quaternion (world).
   * @param {import('../domain/CoordinateFrame.js').CoordinateFrame} frame
   * @returns {import('three').Quaternion}
   */
  _getParentWorldQuat(frame) {
    const parent = this._model.getObject(frame.parentId)
    if (!parent) return new Quaternion()
    if (parent instanceof CoordinateFrame) {
      const cached = this._worldPoseCache.get(parent.id)
      if (!cached) return new Quaternion()
      return this._throughFlange(frame, parent, cached.position.clone(), cached.quaternion.clone()).quaternion
    }
    // Solid parent
    return parent.orientation.clone()
  }

  /**
   * Returns the world-space position of a CoordinateFrame's parent origin.
   * For a Solid parent: _position (authoritative, exact — PHILOSOPHY #24).
   * For a CF parent: cache entry position.
   * @param {import('../domain/CoordinateFrame.js').CoordinateFrame} frame
   * @returns {import('three').Vector3}
   */
  _getParentWorldPos(frame) {
    const parent = this._model.getObject(frame.parentId)
    if (!parent) return new Vector3()
    if (parent instanceof CoordinateFrame) {
      const cached = this._worldPoseCache.get(parent.id)
      if (!cached) return new Vector3()
      return this._throughFlange(frame, parent, cached.position.clone(), cached.quaternion.clone()).position
    }
    // Solid parent: ADR-040 _position is the authoritative exact centroid (PHILOSOPHY #24).
    // Never use avg(corners) — FP rounding accumulates each frame and causes slow divergence.
    return parent._position.clone()
  }

  /**
   * The frame a child's stored transform is measured FROM, given its parent's
   * world pose (ADR-151). For every frame but one that is the parent itself. A
   * flange-mounted tcp stores the TOOL MOUNT (`tool0 → tcp`), so it is measured
   * from its robot's flange: base ∘ flange-at-rest. The arm's joint edges are not
   * in the scene tree, and their rest-pose composition enters it here and only
   * here — derived from the injected URDF pose on every call, never stored.
   *
   * Pure over its arguments (returns new objects; mutates nothing it is handed
   * beyond the clones the callers pass in).
   *
   * @param {CoordinateFrame} frame
   * @param {object} parent
   * @param {import('three').Vector3} parentWorldPos
   * @param {import('three').Quaternion} parentWorldQuat
   * @returns {{position: import('three').Vector3, quaternion: import('three').Quaternion}}
   */
  _throughFlange(frame, parent, parentWorldPos, parentWorldQuat) {
    if (!isFlangeMountedTcp(frame) || !isRobotBaseFrame(parent)) {
      return { position: parentWorldPos, quaternion: parentWorldQuat }
    }
    // The flange of the arm THIS robot is (ADR-179 D4) — no arm (undeclared
    // model, or no table injected) composes the tcp at the base.
    const f = this._flangeAtRest(parent) ?? NO_ARM_FLANGE_POSE
    const offset = new Vector3(f.position.x, f.position.y, f.position.z).applyQuaternion(parentWorldQuat)
    const flangeQuat = new Quaternion(f.quaternion.x, f.quaternion.y, f.quaternion.z, f.quaternion.w)
    return {
      position:   parentWorldPos.clone().add(offset),
      quaternion: parentWorldQuat.clone().multiply(flangeQuat),
    }
  }

  /**
   * Recomputes and caches the world pose for every CoordinateFrame in the scene.
   * Must be called once per animation frame (from AppController animation loop).
   *
   * Position model (ROS TF): worldPos = parentWorldPos + parentWorldQuat * localTranslation
   *
   * Frames are processed in topological order (shallow before deep) so nested
   * frame chains (ADR-019) propagate correctly in a single pass.
   * Since move() now directly updates `translation`, no grabbed/not-grabbed
   * branching is needed — worldPos is always derived from translation.
   */
  _updateWorldPoses(t) {
    // The loop clock for the link lines' motion (ADR-166 M4b). Off-loop calls
    // (eager cache refills) carry none and reuse the last frame's clock, so a
    // line's follow segment is never re-stamped by a call outside the loop.
    if (Number.isFinite(t)) this._linkClock = t
    // Purge stale entries from removed entities before recomputing (PHILOSOPHY #24).
    this._worldPoseCache.clear()

    const allFrames = [...this._model.objects.values()].filter(o => o instanceof CoordinateFrame)

    // Topological sort: parents before children (by depth). A body placed from a frame
    // (ADR-231) comes after that frame and before the frames on the body itself.
    const placed = [...this._model.objects.values()].filter(o => o instanceof Solid && o.placedOn)
    const depthCache = new Map()
    const getDepth = (obj) => {
      if (depthCache.has(obj.id)) return depthCache.get(obj.id)
      depthCache.set(obj.id, 0)
      const parent = this._model.getObject(obj instanceof Solid ? obj.placedOn?.frameId : obj.parentId)
      const d = parent instanceof CoordinateFrame || parent?.placedOn ? getDepth(parent) + 1 : 0
      depthCache.set(obj.id, d)
      return d
    }

    for (const frame of [...allFrames, ...placed].sort((a, b) => getDepth(a) - getDepth(b))) {
      if (frame instanceof Solid) { this._carryPlacedSolid(frame); continue }
      const parent = this._model.getObject(frame.parentId)
      if (!parent) {
        // World-parented frame (parentId null — ADR-084 §2, e.g. robot_base / tcp):
        // it IS a root of the TF tree, so its stored translation / rotation ARE
        // its world pose (no parent transform to compose). Grasp-search resolves
        // these via worldPoseOf() (§1.1 single geometry source).
        this._worldPoseCache.set(frame.id, {
          position:   frame.translation.clone(),
          quaternion: frame.rotation.clone(),
        })
        frame.meshView?.updatePosition?.(frame.translation)
        frame.meshView?.updateRotation?.(frame.rotation)
        continue
      }

      // ROS TF forward kinematics: worldPose = parentWorldPose * localTransform
      // worldPos  = parentWorldPos  + parentWorldQuat * frame.translation
      // worldQuat = parentWorldQuat * frame.rotation
      // (PHILOSOPHY #21, CODE_CONTRACTS architecture.md)
      /** @type {import('../types/spatial.js').WorldVector3|null} */
      let parentWorldPos  = null
      let parentWorldQuat = null
      if (parent instanceof CoordinateFrame) {
        const cached = this._worldPoseCache.get(parent.id)
        if (!cached) continue               // parent not yet resolved (shouldn't happen after sort)
        // A flange-mounted tcp is measured from the flange, not the base (ADR-151).
        const from = this._throughFlange(frame, parent, cached.position.clone(), cached.quaternion.clone())
        parentWorldPos  = from.position
        parentWorldQuat = from.quaternion
      } else {
        // Solid parent: ADR-040 _position is the authoritative exact centroid (PHILOSOPHY #24).
        // Clone so that downstream applyQuaternion / add calls never mutate the Solid's own Vector3.
        parentWorldPos  = /** @type {any} */ (parent._position.clone())
        parentWorldQuat = parent.orientation.clone()
      }

      // Local translation expressed in parent frame → rotate into world space
      /** @type {import('../types/spatial.js').WorldVector3} */
      const worldPos  = /** @type {any} */ (parentWorldPos.clone().add(
        frame.translation.clone().applyQuaternion(parentWorldQuat)
      ))
      const worldQuat = parentWorldQuat.clone().multiply(frame.rotation)

      // Cache was cleared at start of this method — always set fresh entries.
      this._worldPoseCache.set(frame.id, { position: worldPos, quaternion: worldQuat })

      // Update view
      frame.meshView.updatePosition(worldPos)
      frame.meshView.updateRotation(worldQuat)
      frame.meshView.updateConnectionLine(parentWorldPos)
    }

    // Measurements follow what they measure (ADR-028 / ADR-213).
    this._updateMeasurements()

    // Reposition mounted Annotated* entities (ADR-032 Phase H-2).
    // Must run after all CoordinateFrame poses are resolved.
    this._updateMountedAnnotations()

    // Drive fastened CoordinateFrame pairs (ADR-032 §2, 'fastened').
    // Must run after all CoordinateFrame poses are resolved.
    this._updateFixedJointFrames()

    // Reposition SpatialLink dashed lines between entity world centroids (ADR-030).
    this._updateSpatialLinkViews()
  }

  /**
   * Keep a body and the frame it is placed from together (ADR-231, `keptTogether`).
   * @param {Solid} solid
   */
  _carryPlacedSolid(solid) {
    const at = this._worldPoseCache.get(solid.placedOn.frameId)
    if (!at) return   // the frame is gone: the body stays where it was
    const plain = (p, q) => ({ position: { x: p.x, y: p.y, z: p.z }, rotation: { x: q.x, y: q.y, z: q.z, w: q.w } })
    const { placedOn } = solid, frame = plain(at.position, at.quaternion)
    const next = keptTogether({
      frame, body: plain(solid._position, solid.orientation), on: plain(placedOn.position, placedOn.rotation), seen: this._placedSeen.get(solid),
    })
    if (!next) return
    if ('body' in next) {
      const { position: p, rotation: q } = next.body
      solid.restorePose(new Vector3(p.x, p.y, p.z), new Quaternion(q.x, q.y, q.z, q.w).normalize())
      solid.meshView.updateGeometry(solid.corners)
      if (solid.meshView.boxHelper?.visible) solid.meshView.updateBoxHelper()
    } else {
      placedOn.position.copy(next.on.position)
      placedOn.rotation.copy(/** @type {any} */ (next.on.rotation))
    }
    this._placedSeen.set(solid, { frame, body: plain(solid._position, solid.orientation) })
  }

  /**
   * Things came back under other ids: what is measured of them, or carried from or to them, is
   * said of the new ones (ADR-243, ADR-250 D3). What names anything else is not touched.
   * @param {ReadonlyMap<string, string>} idNow  old id → new id
   */
  renameNamed(idNow) {
    for (const obj of this._model.objects.values()) {
      if (obj instanceof CoordinateFrame && obj.transfers?.some(t => idNow.has(t.from) || idNow.has(t.to))) {
        obj.transfers = obj.transfers.map(t => ({ ...t, from: idNow.get(t.from) ?? t.from, to: idNow.get(t.to) ?? t.to }))
        this.emit('robotTransfersChanged', obj.id)
      }
      if (!(obj instanceof MeasureLine) || !measuredRefs(obj.measures).some(r => idNow.has(r.objectId))) continue
      obj.measures = measuresFromDto({ measures: obj.measures }, id => idNow.get(id) ?? id)
    }
  }

  /**
   * Reads every measurement anew, once per animation frame at the end of
   * _updateWorldPoses(): the endpoints go where the line is drawn now, and the
   * view shows what it reads (ADR-213).
   */
  _updateMeasurements() {
    for (const obj of this._model.objects.values()) {
      if (!(obj instanceof MeasureLine) || measuredRefs(obj.measures).length === 0) continue
      this._readMeasurementInto(obj)
    }
  }

  /**
   * What a measurement reads for `id`: the object itself, or for a coordinate
   * frame its origin where it stands now (ADR-220 D11). Null when it is gone.
   * @param {string} id
   */
  measurableObject(id) {
    const obj = this._model.getObject(id)
    if (!(obj instanceof CoordinateFrame)) return obj ?? null
    // Asked from inside _updateWorldPoses() too, so a missing pose is not computed here.
    const pose = this._worldPoseCache.get(id)
    if (!pose) return null
    const f = isRobotBaseFrame(obj) ? this._flangeAtRest(obj) : null
    const flange = f && new Vector3(f.position.x, f.position.y, f.position.z).applyQuaternion(pose.quaternion).add(pose.position)
    return new FrameOrigin(obj, pose.position, this._model.getObject(obj.parentId), flange)
  }

  /** Where the flange of the arm on `base` is at rest, from the base; null without an arm (ADR-179 D4). */
  _flangeAtRest(base) {
    return (base.robotModel && this._flangeRestPoseByModel?.[base.robotModel]) || null
  }

  /** @param {MeasureLine} line */
  _readMeasurementInto(line) {
    const objectOf = (id) => this.measurableObject(id)
    const reading = readMeasurement(line, objectOf)
    line.p1.copy(reading.p1)
    line.p2.copy(reading.p2)
    line.meshView.show(reading)
    line.meshView.setPoints(measuredPoints(line, objectOf))
  }

  // ── Geometric Host Binding — mounts coordinate transform (ADR-032 Phase H-2) ─

  /**
   * Recomputes world-space vertex positions for all mounted Annotated* entities.
   * Called once per animation frame at the end of _updateWorldPoses(), after all
   * CoordinateFrame poses have been resolved into _worldPoseCache.
   *
   * For each mounts link:
   *   vertex.position[i] = H × localPositions[i]
   * where H is the host CoordinateFrame's world pose (position + quaternion).
   *
   * This keeps vertex.position in world coords at all times — the local positions
   * are stored separately in _mountLocalPositions.
   */
  _updateMountedAnnotations() {
    for (const [linkId, { sourceId, localPositions }] of this._mountLocalPositions) {
      const source = this._model.getObject(sourceId)
      const link   = this._model.getLink(linkId)
      if (!source || !link) continue

      const pose = this._worldPoseCache.get(link.targetId)
      if (!pose) continue  // host CF not yet resolved — skip this frame

      // Pack pose + local points into flat array for Wasm.
      // Layout: [px,py,pz, qx,qy,qz,qw, lx0,ly0,lz0, ...] = 7 + 3*n f32
      const n = localPositions.length
      const inputFlat = new Float32Array(7 + n * 3)
      inputFlat[0] = pose.position.x;    inputFlat[1] = pose.position.y;    inputFlat[2] = pose.position.z
      inputFlat[3] = pose.quaternion.x;  inputFlat[4] = pose.quaternion.y;  inputFlat[5] = pose.quaternion.z;  inputFlat[6] = pose.quaternion.w
      for (let j = 0; j < n; j++) {
        const lp = localPositions[j]
        inputFlat[7 + j * 3] = lp.x;  inputFlat[8 + j * 3] = lp.y;  inputFlat[9 + j * 3] = lp.z
      }

      // worldPos = H × localPos = q.rotate(localPos) + position  (Wasm or JS fallback)
      const worldPts = constraintSolver.applyPoseToPoints(inputFlat)

      // Build corners array and write world coords back to vertex.position
      const corners = []
      for (let j = 0; j < n; j++) {
        corners.push(new Vector3(worldPts[j * 3], worldPts[j * 3 + 1], worldPts[j * 3 + 2]))
      }

      // ADR-097 §Decision 4 — Z has ONE writer (PHILOSOPHY #4).
      //
      // Symptom 5 was this loop and the drag-time re-seating fighting over the
      // same Z every frame, with this one running last and therefore winning: an
      // annotation mounted to a CF floating in the air followed it into the air,
      // in defiance of the invariant that a map object is never floating.
      //
      // For a `supported` source the mount now carries XY only, and Z always
      // yields to the derived support. A host in the air still drags the
      // annotation across the ground — it just cannot lift it off.
      if (placementOf(source) === PLACEMENT.SUPPORTED) {
        const seatZ = this.highestSurfaceAt(
          corners.map(c => ({ x: c.x, y: c.y })), [sourceId]).z
        corners.forEach(c => { c.z = seatZ })
      } else if (placementOf(source) === PLACEMENT.LEVEL) {
        // A zone's Z is its declared elevation (ADR-170): a host carries it
        // across the plane but never up or down — the same one-writer rule.
        const keepZ = plateElevationOf(source.corners)
        if (keepZ !== null) corners.forEach(c => { c.z = keepZ })
      }

      source.vertices.forEach((v, i) => { if (corners[i]) v.position.copy(corners[i]) })
      source.meshView.updateGeometry(corners)
      if (source.meshView.boxHelper?.visible) source.meshView.updateBoxHelper()
    }
  }

  // ── Geometric Host Binding — mount / unmount operations (ADR-032 H-2/H-3) ──

  /**
   * Mounts an Annotated* entity onto a CoordinateFrame target.
   *
   * Coordinate transform (one-time):
   *   localPos = H⁻¹ × worldPos   (H = host frame's current world pose)
   * The local positions are stored in _mountLocalPositions and are used
   * every frame by _updateMountedAnnotations() to recompute world positions.
   *
   * Returns the created SpatialLink and the world positions before mounting
   * (needed by MountAnnotationCommand for undo).
   *
   * @param {string} sourceId   ID of an Annotated* entity
   * @param {string} targetCFId ID of a CoordinateFrame entity
   * @returns {{ link: SpatialLink, worldPositionsBefore: import('three').Vector3[] }|null}
   */
  mountAnnotation(sourceId, targetCFId) {
    const source = this._model.getObject(sourceId)
    const target = this._model.getObject(targetCFId)
    if (!source || !(target instanceof CoordinateFrame)) return null
    if (!(source instanceof AnnotatedLine) && !(source instanceof AnnotatedRegion) && !(source instanceof AnnotatedPoint)) return null

    const pose = this._worldPoseCache.get(targetCFId)
    if (!pose) return null  // host pose unknown — refuse to mount

    // Snapshot world positions before transform
    const worldPositionsBefore = source.vertices.map(v => v.position.clone())

    // H⁻¹: conjugate quaternion + adjusted translation
    const invQ = pose.quaternion.clone().conjugate()
    const localPositions = worldPositionsBefore.map(wp =>
      wp.clone().sub(pose.position).applyQuaternion(invQ),
    )

    // Create the mounts link
    const link = this.createSpatialLink(sourceId, targetCFId, 'fixed', 'mounts')

    // Store local positions for per-frame update
    this._mountLocalPositions.set(link.id, { sourceId, localPositions })

    return { link, worldPositionsBefore }
  }

  /**
   * Reverses a mount operation (undo / unmount UI).
   * Removes the local-position entry and the SpatialLink, then restores the
   * entity's vertex positions to the given world coords.
   *
   * @param {SpatialLink} link                      The mounts SpatialLink to remove
   * @param {import('three').Vector3[]} worldPositionsBefore  World positions before mount
   */
  unmountAnnotation(link, worldPositionsBefore) {
    const source = this._model.getObject(link.sourceId)
    this._mountLocalPositions.delete(link.id)
    this.detachSpatialLink(link.id)
    if (source) {
      source.vertices.forEach((v, i) => { if (worldPositionsBefore[i]) v.position.copy(worldPositionsBefore[i]) })
      source.meshView.updateGeometry(source.corners)
      if (source.meshView.boxHelper?.visible) source.meshView.updateBoxHelper()
    }
  }

  /**
   * Re-applies a mount after undo (redo path).
   * The entity's vertices are expected to be back at worldPositionsBefore.
   *
   * @param {SpatialLink} link                      The original mounts SpatialLink
   * @param {import('three').Vector3[]} worldPositionsBefore  World positions to re-transform from
   */
  remountAnnotation(link, worldPositionsBefore) {
    const target = this._model.getObject(link.targetId)
    if (!(target instanceof CoordinateFrame)) return

    const pose = this._worldPoseCache.get(link.targetId)
    if (!pose) return

    const invQ = pose.quaternion.clone().conjugate()
    const localPositions = worldPositionsBefore.map(wp =>
      wp.clone().sub(pose.position).applyQuaternion(invQ),
    )

    // Re-attach the link
    this.reattachSpatialLink(link)
    this._mountLocalPositions.set(link.id, { sourceId: link.sourceId, localPositions })
  }

  /**
   * Recomputes the mount local positions for a mounted entity from its current
   * world-space vertex positions.  Must be called after any direct modification
   * of vertex.position (e.g. MoveCommand undo/redo) to keep _mountLocalPositions
   * consistent with the entity's new world location.
   *
   * No-op if the entity has no mounts link or if the host pose is unknown.
   * @param {string} sourceId
   */
  syncMountedPosition(sourceId) {
    const mountLink = this._model.getMountsLink(sourceId)
    if (!mountLink) return
    const pose = this._worldPoseCache.get(mountLink.targetId)
    if (!pose) return
    const source = this._model.getObject(sourceId)
    if (!source) return
    const invQ = pose.quaternion.clone().conjugate()
    const localPositions = source.vertices.map(v =>
      v.position.clone().sub(pose.position).applyQuaternion(invQ),
    )
    this._mountLocalPositions.set(mountLink.id, { sourceId, localPositions })
  }

  // ── Geometric Host Binding — fastened constraint (ADR-032 §2, 'fastened') ──

  /**
   * Drives each fastened CoordinateFrame's world pose every animation frame.
   * Called after all parentId-chain poses are resolved in _updateWorldPoses().
   *
   * For each fastened link (source CF → target CF):
   *   sourceWorldPos  = targetPos + targetQuat.apply(relativeOffset)
   *   sourceWorldQuat = targetQuat × relativeQuat
   *
   * The derived world pose is written back to source.translation and source.rotation
   * so the existing cache / view update path remains correct.
   *
   * Limitation: if the source CF has CoordinateFrame children in the parentId tree,
   * those children's poses were already computed with the pre-constraint values.
   * Single-level fastening (no CF-of-CF chains) is the expected use case.
   */
  /**
   * Walks up the CoordinateFrame parent chain from the given CF and returns the
   * root Solid (first non-CF ancestor that has corners) and the ordered list of
   * intermediate CFs from the root-side child down to the CF's direct parent.
   *
   * chain[0] = direct child of rootSolid, chain[last] = direct parent of cfId CF.
   * When cfId's parent is directly the rootSolid, chain is empty.
   * rootSolid is null if the chain leads to an object without corners.
   *
   * @param {string} cfId
   * @returns {{ rootSolid: import('../domain/Solid.js').Solid|null, chain: CoordinateFrame[] }}
   */
  _findAncestorChain(cfId) {
    const cf = this._model.getObject(cfId)
    const chain = []
    let node = this._model.getObject(cf.parentId)
    while (node instanceof CoordinateFrame) {
      chain.unshift(node)
      node = this._model.getObject(node.parentId)
    }
    const rootSolid = (node instanceof Solid) ? node : null
    return { rootSolid, chain }
  }

  /**
   * Detects cycles in the Solid-to-Solid fastened constraint graph (ADR-035 §2).
   * Each fastened link is projected to an edge between root Solids; a DFS finds
   * back-edges and returns their linkIds.
   *
   * @param {Array<[string, {sourceId: string}]>} entries  validated fastened entries
   * @returns {Set<string>} linkIds that form back-edges (cyclic)
   */
  _detectFastenedCycles(entries) {
    const adj = new Map()  // solidId → [{to: solidId, linkId}]
    for (const [linkId, { sourceId }] of entries) {
      const link = this._model.getLink(linkId)
      if (!link) continue
      const { rootSolid: srcRoot } = this._findAncestorChain(sourceId)
      const { rootSolid: tgtRoot } = this._findAncestorChain(link.targetId)
      if (!srcRoot || !tgtRoot || srcRoot.id === tgtRoot.id) continue
      if (!adj.has(srcRoot.id)) adj.set(srcRoot.id, [])
      adj.get(srcRoot.id).push({ to: tgtRoot.id, linkId })
    }

    const visited = new Set()
    const stack   = new Set()
    const cyclic  = new Set()

    const dfs = (nodeId) => {
      if (visited.has(nodeId)) return
      visited.add(nodeId)
      stack.add(nodeId)
      for (const { to, linkId } of (adj.get(nodeId) || [])) {
        if (stack.has(to)) {
          cyclic.add(linkId)
        } else {
          dfs(to)
        }
      }
      stack.delete(nodeId)
    }

    for (const nodeId of adj.keys()) {
      if (!visited.has(nodeId)) dfs(nodeId)
    }
    return cyclic
  }

  _updateFixedJointFrames() {
    // Filter to valid, solvable constraints
    const entries = []
    for (const entry of this._fixedJointTransforms.entries()) {
      const [linkId, { sourceId }] = entry
      const link   = this._model.getLink(linkId)
      const source = this._model.getObject(sourceId)
      if (!link || !(source instanceof CoordinateFrame)) continue
      if (!this._worldPoseCache.has(link.targetId)) continue
      entries.push(entry)
    }
    if (entries.length === 0) return

    // § 2 — Cycle detection (ADR-035): skip cyclic links and notify once per change
    const cyclic = this._detectFastenedCycles(entries)
    const cyclicChanged =
      cyclic.size !== this._prevCyclicLinkIds.size ||
      [...cyclic].some(id => !this._prevCyclicLinkIds.has(id))
    if (cyclicChanged) {
      this._prevCyclicLinkIds = new Set(cyclic)
      if (cyclic.size > 0) {
        this.emit('constraintCycleDetected')
      }
    }
    const acyclicEntries = cyclic.size > 0 ? entries.filter(([id]) => !cyclic.has(id)) : entries
    if (acyclicEntries.length === 0) return

    // Pack math inputs into a flat Float32Array for Wasm (or JS fallback).
    // Layout per constraint: [relOffXYZ, relQxyzw, targetPosXYZ, targetQxyzw] = 14 f32
    const inputFlat = new Float32Array(acyclicEntries.length * 14)
    for (let i = 0; i < acyclicEntries.length; i++) {
      const [linkId, { relativeOffset, relativeQuat }] = acyclicEntries[i]
      const targetPose = this._worldPoseCache.get(this._model.getLink(linkId).targetId)
      const b = i * 14
      inputFlat[b]     = relativeOffset.x;    inputFlat[b + 1]  = relativeOffset.y;    inputFlat[b + 2]  = relativeOffset.z
      inputFlat[b + 3] = relativeQuat.x;      inputFlat[b + 4]  = relativeQuat.y;      inputFlat[b + 5]  = relativeQuat.z;     inputFlat[b + 6]  = relativeQuat.w
      inputFlat[b + 7] = targetPose.position.x; inputFlat[b + 8] = targetPose.position.y; inputFlat[b + 9] = targetPose.position.z
      inputFlat[b + 10] = targetPose.quaternion.x; inputFlat[b + 11] = targetPose.quaternion.y
      inputFlat[b + 12] = targetPose.quaternion.z; inputFlat[b + 13] = targetPose.quaternion.w
    }

    // Solve all constraint poses — pure math, no allocations inside
    const poses = constraintSolver.solveFixedJoints(inputFlat)

    // Apply results: view updates and parent mutations stay in JS
    for (let i = 0; i < acyclicEntries.length; i++) {
      const [, { sourceId }] = acyclicEntries[i]
      const o = i * 7
      const wpx = poses[o], wpy = poses[o + 1], wpz = poses[o + 2]
      const wqx = poses[o + 3], wqy = poses[o + 4], wqz = poses[o + 5], wqw = poses[o + 6]

      const source = this._model.getObject(sourceId)
      const parent = this._model.getObject(source.parentId)
      if (!parent) {
        if (source.parentId != null) continue
        // A frame that is part of nothing (a robot base on its stand) has its world pose for
        // its own: what is part of it reads the new one at the next pass.
        source.translation.set(wpx, wpy, wpz)
        source.rotation.set(wqx, wqy, wqz, wqw)
        this._worldPoseCache.set(sourceId, { position: source.translation.clone(), quaternion: source.rotation.clone() })
        source.meshView.updatePosition(source.translation)
        source.meshView.updateRotation(source.rotation)
        continue
      }

      // § 1 — Chain propagation (ADR-035): walk up to the root Solid, move it by
      // the delta, then re-propagate the intermediate CF chain so every cached
      // world pose stays consistent.  When source's direct parent is the root Solid
      // (chain is empty), this is identical to the previous Solid-parent branch.
      const { rootSolid, chain } = this._findAncestorChain(sourceId)

      let parentWorldPos
      if (rootSolid) {
        // Accumulate body-frame → sourceCF offset using each CF's invariant local data.
        //   new_Q_s = W_cf_quat × solidLocalQuat⁻¹
        //   new_P_s = W_cf_pos  − new_Q_s × solidLocalOffset
        // PHILOSOPHY #24: start from exact zero — body-frame centroid IS _position by definition.
        // avg(localCorners) ≈ 0 but not exactly; seeding from it feeds FP error back each frame.
        const sourceCf         = this._model.getObject(sourceId)
        const fullChain        = [...chain, sourceCf]
        const solidLocalOffset = new Vector3()
        const solidLocalQuat   = new Quaternion()
        for (const cf of fullChain) {
          solidLocalOffset.add(cf.translation.clone().applyQuaternion(solidLocalQuat))
          solidLocalQuat.multiply(cf.rotation)
        }

        const newSolidQuat = new Quaternion(wqx, wqy, wqz, wqw)
          .multiply(solidLocalQuat.clone().conjugate())
          .normalize()
        const newSolidPos = new Vector3(wpx, wpy, wpz)
          .sub(solidLocalOffset.clone().applyQuaternion(newSolidQuat))

        rootSolid.restorePose(newSolidPos, newSolidQuat)
        rootSolid.meshView.updateGeometry(rootSolid.corners)
        if (rootSolid.meshView.boxHelper?.visible) rootSolid.meshView.updateBoxHelper()

        // Re-propagate intermediate CFs via ROS TF forward kinematics.
        // Local translations/rotations are UNCHANGED; recompute world poses from orientation.
        // PHILOSOPHY #24: clone _position/_orientation so the in-place loop never mutates the Solid.
        let pWorldPos  = rootSolid._position.clone()
        let pWorldQuat = rootSolid.orientation.clone()
        for (const cf of chain) {
          const cfWorldPos  = pWorldPos.clone().add(cf.translation.clone().applyQuaternion(pWorldQuat))
          const cfWorldQuat = pWorldQuat.clone().multiply(cf.rotation)
          // Always set a fresh entry — _worldPoseCache was cleared at the top of _updateWorldPoses,
          // then re-populated; any entry here was set by this method, so .copy() and .set() are both
          // safe.  Use .set() with clones to keep references isolated (PHILOSOPHY #24).
          this._worldPoseCache.set(cf.id, { position: cfWorldPos.clone(), quaternion: cfWorldQuat.clone() })
          cf.meshView.updatePosition(cfWorldPos)
          cf.meshView.updateRotation(cfWorldQuat)
          cf.meshView.updateConnectionLine(pWorldPos)
          pWorldPos  = cfWorldPos
          pWorldQuat = cfWorldQuat
        }

        parentWorldPos = pWorldPos
      } else {
        // Fallback: CF chain has no root Solid (orphaned chain); slide source within its parent CF
        const parentCached = this._worldPoseCache.get(parent.id)
        if (!parentCached) continue
        parentWorldPos = parentCached.position
      }

      const sourceWorldPos  = new Vector3(wpx, wpy, wpz)
      const sourceWorldQuat = new Quaternion(wqx, wqy, wqz, wqw)

      // When rootSolid was moved as a rigid body above, local coords (translation/rotation)
      // are invariant — skipping back-conversion prevents FP error from accumulating each frame.
      // For orphaned chains (no rootSolid), back-convert so the source CF slides within its parent.
      if (!rootSolid) {
        const parentWorldQuat = this._getParentWorldQuat(source)
        const invParentQuat   = parentWorldQuat.clone().conjugate()
        source.translation.copy(sourceWorldPos.clone().sub(parentWorldPos).applyQuaternion(invParentQuat))
        source.rotation.copy(invParentQuat.clone().multiply(sourceWorldQuat))
      }

      // Update cache with world pose — always set fresh to keep references isolated.
      this._worldPoseCache.set(sourceId, { position: sourceWorldPos.clone(), quaternion: sourceWorldQuat.clone() })

      // Update view
      source.meshView.updatePosition(sourceWorldPos)
      source.meshView.updateRotation(sourceWorldQuat)
      source.meshView.updateConnectionLine(parentWorldPos)
    }
  }

  /**
   * Rigidly fastens a source CoordinateFrame to a target CoordinateFrame.
   *
   * Computes the relative transform (source in target's local frame) once and
   * stores it in _fixedJointTransforms.  _updateFixedJointFrames() then drives the
   * source CF's world pose every animation frame.
   *
   * Returns the created link and the pre-bind state needed by the undo command.
   *
   * @param {string} sourceCFId  ID of the CoordinateFrame to constrain
   * @param {string} targetCFId  ID of the CoordinateFrame to bind to
   * @param {string} [semanticType='fastened']  Semantic annotation ('fastened'|'aligned')
   * @returns {{ link: SpatialLink, translationBefore: import('three').Vector3, rotationBefore: import('three').Quaternion, relativeOffset: import('three').Vector3, relativeQuat: import('three').Quaternion } | null}
   */
  fastenFrame(sourceCFId, targetCFId, semanticType = 'fastened') {
    const source = this._model.getObject(sourceCFId)
    const target = this._model.getObject(targetCFId)
    if (!(source instanceof CoordinateFrame) || !(target instanceof CoordinateFrame)) return null

    const sourcePose = this._worldPoseCache.get(sourceCFId)
    const targetPose = this._worldPoseCache.get(targetCFId)
    if (!sourcePose || !targetPose) return null

    // Snapshot pre-bind state for undo
    const translationBefore = source.translation.clone()
    const rotationBefore    = source.rotation.clone()

    // Relative transform: source expressed in target's local frame
    const invTargetQuat  = targetPose.quaternion.clone().conjugate()
    const relativeOffset = sourcePose.position.clone().sub(targetPose.position).applyQuaternion(invTargetQuat)
    const relativeQuat   = invTargetQuat.clone().multiply(sourcePose.quaternion)

    const link = this.createSpatialLink(sourceCFId, targetCFId, 'fixed', semanticType)
    this._fixedJointTransforms.set(link.id, { sourceId: sourceCFId, relativeOffset, relativeQuat })

    return { link, translationBefore, rotationBefore, relativeOffset, relativeQuat }
  }

  /**
   * Removes a fastened constraint and restores the source CF to the given pre-bind pose.
   *
   * For undo: pass the translationBefore / rotationBefore captured at bind time.
   * For forward unfasten ("stay in place"): pass the current translation / rotation.
   *
   * @param {SpatialLink}                link               The fastened SpatialLink to remove
   * @param {import('three').Vector3}    translationBefore  Translation to restore
   * @param {import('three').Quaternion} rotationBefore     Rotation to restore
   */
  unfastenFrame(link, translationBefore, rotationBefore) {
    this._fixedJointTransforms.delete(link.id)
    this.detachSpatialLink(link.id)
    const source = this._model.getObject(link.sourceId)
    if (source instanceof CoordinateFrame) {
      source.translation.copy(translationBefore)
      source.rotation.copy(rotationBefore)
      this._worldPoseCache.delete(link.sourceId)  // force recompute on next frame
    }
  }

  /**
   * Re-applies a fastened constraint (redo path).
   * Uses the previously computed relativeOffset / relativeQuat rather than
   * recomputing from current world poses (which may have changed during undo).
   *
   * @param {SpatialLink}                link           The fastened SpatialLink to restore
   * @param {import('three').Vector3}    relativeOffset Relative offset in target's local frame
   * @param {import('three').Quaternion} relativeQuat   Relative rotation in target's local frame
   */
  refastenFrame(link, relativeOffset, relativeQuat) {
    this.reattachSpatialLink(link)
    // Override the recomputed transform with the original one from bind time
    this._fixedJointTransforms.set(link.id, {
      sourceId: link.sourceId,
      relativeOffset: relativeOffset.clone(),
      relativeQuat:   relativeQuat.clone(),
    })
  }

  /**
   * Returns the stored relative transform for a fastened link, or null if unknown.
   * Used by the unfasten UI to reconstruct the undo command.
   * @param {string} linkId
   * @returns {{ relativeOffset: import('three').Vector3, relativeQuat: import('three').Quaternion } | null}
   */
  getFastenedTransform(linkId) {
    const entry = this._fixedJointTransforms.get(linkId)
    return entry ? { relativeOffset: entry.relativeOffset, relativeQuat: entry.relativeQuat } : null
  }

  // ── SpatialLink view helpers (ADR-030 Phase 3) ───────────────────────────

  /**
   * Computes the world-space centroid of any scene entity.
   * For CoordinateFrame: reads from _worldPoseCache.
   * For all others: averages the `corners` (WorldVector3[]).
   * Returns null when the entity is unknown or has no geometry yet.
   * @param {string} id
   * @returns {import('three').Vector3|null}
   */
  _entityWorldCentroid(id) {
    const obj = this._model.getObject(id)
    if (!obj) return null

    if (obj instanceof CoordinateFrame) {
      return this._worldPoseCache.get(id)?.position?.clone() ?? null
    }

    // Solid: use ADR-040 primary triple — never avg(corners) which accumulates FP error
    // (centroid is Validation-only; _position is the authoritative Verification source)
    if (obj instanceof Solid) {
      return obj._position.clone()
    }

    const corners = obj.corners
    if (!corners || corners.length === 0) return null

    const sum = new Vector3()
    for (const c of corners) sum.add(c)
    return sum.divideScalar(corners.length)
  }

  /**
   * Creates a SpatialLinkView and stores it in _linkViews.
   * @param {import('../domain/SpatialLink.js').SpatialLink} link
   */
  _createLinkView(link) {
    const src = this._entityWorldCentroid(link.sourceId) ?? new Vector3()
    const tgt = this._entityWorldCentroid(link.targetId) ?? new Vector3()
    const view = new SpatialLinkView(this._threeScene, src, tgt, link.semanticType, { id: link.id })
    this._linkViews.set(link.id, view)
    // Apply current selection/drag highlight to the newly created view.
    const highlighted =
      this._dragEntityIds.has(link.sourceId) ||
      this._dragEntityIds.has(link.targetId) ||
      this._linkSelectedIds.has(link.sourceId) ||
      this._linkSelectedIds.has(link.targetId)
    view.setHighlighted(highlighted)
  }

  /**
   * Shows/hides a single SpatialLinkView. `_linkViews` is service-private, so
   * external staging (e.g. the Context DSL demo reveal) goes through this method.
   * @param {string} linkId
   * @param {boolean} visible
   */
  setLinkViewVisible(linkId, visible) {
    this._linkViews.get(linkId)?.setVisible(visible)
  }

  /**
   * Updates the line endpoints of every SpatialLinkView to follow entity centroids.
   * Drives rubber-band animation: marching ants dash scroll + tension color shift.
   * Called once per animation frame at the end of _updateWorldPoses().
   */
  _updateSpatialLinkViews() {
    const hasDrag = this._dragEntityIds.size > 0
    // Marching ants run on the loop clock from the grab's start, not per call
    // (ADR-166 M4d1). The start is stamped at the first frame with a known clock.
    if (hasDrag && !Number.isFinite(this._grabClockStart)) this._grabClockStart = this._linkClock
    const grabElapsed = this._linkClock - this._grabClockStart

    for (const [id, view] of this._linkViews) {
      const link = this._model.getLink(id)
      if (!link) continue
      const src = this._entityWorldCentroid(link.sourceId)
      const tgt = this._entityWorldCentroid(link.targetId)
      if (!src || !tgt) continue

      const isDragging = hasDrag && (
        this._dragEntityIds.has(link.sourceId) ||
        this._dragEntityIds.has(link.targetId)
      )

      let elapsed = NaN
      let tension = 0
      if (isDragging) {
        elapsed = grabElapsed
        const currentDist = src.distanceTo(tgt)
        // tension: 0 at rest, ramps to 1 at 50% stretch beyond rest distance
        tension = Math.max(0, (currentDist / view.restDistance) - 1) / 0.5
      }

      const severity = link.semanticType === 'bounded_by'
        ? (link.properties?.severity ?? 0) : 0
      view.update(src, tgt, elapsed, tension, severity, this._linkClock)
    }

    this._evaluateClearanceLinks()
  }

  /**
   * Evaluates runtime SpatialLink constraints each animation frame:
   *  - bounded_by: min 2D XY distance from polyline/polygon to Solid corners vs. clearance (mm)
   *  - contains: point-in-polygon test for all Solid corners inside AnnotatedRegion boundary
   *  - connects (with deadline): Route polyline length / speed vs. deadline (tact-time; ADR-043 Phase 3)
   * Pure computation: reads corners, writes link.violated / link.errorMessage / view violation state.
   */
  _evaluateClearanceLinks() {
    // Aggregate contains-link targets so multiple links to the same Solid compose correctly.
    const containsTargetIds   = new Set()
    const violatedContainsIds = new Set()
    // Bilateral: also track source Regions that have violated contains-links.
    const containsSourceIds         = new Set()
    const violatedContainsSourceIds = new Set()
    // Aggregate tact-time-link targets so Hub visual state is OR-composed across multiple routes.
    const tactTimeHubIds     = new Set()
    const violatedTactHubIds = new Set()
    // Bilateral: also track source Routes that have violated tact-time links.
    const tactTimeRouteIds     = new Set()
    const violatedTactRouteIds = new Set()
    // Aggregate tolerance-references targets (Anchor → CF) for OR-composed Anchor visual state.
    const toleranceAnchorIds        = new Set()
    const violatedToleranceAnchorIds = new Set()
    // Conflict detection: track all tolerances assigned to each CF by different Anchors.
    const cfToleranceMap = new Map()   // cfId → Set<number>

    for (const link of this._model.links.values()) {
      if (link.semanticType === 'bounded_by') {
        const source = this._model.getObject(link.sourceId)
        const target = this._model.getObject(link.targetId)
        if (!source || !target) { link.violated = false; continue }

        const srcCorners = source.corners
        const tgtCorners = target.corners
        if (!srcCorners?.length || !tgtCorners?.length || srcCorners.length < 2) {
          link.violated = false
          continue
        }

        const limit   = link.properties?.clearance ?? 0
        const minDist = _minDistPolylineToPoints(srcCorners, tgtCorners)

        link.violated     = minDist < limit
        link.errorMessage = link.violated
          ? `Clearance too small: ${minDist.toFixed(0)}mm (required: ${limit}mm)`
          : ''
        link.properties.currentClearance = minDist
        // Severity: 0 at 2× clearance, 0.5 at 1.5×, 1.0 at threshold and beyond (one-frame lag is intentional).
        link.properties.severity = link.violated
          ? 1.0
          : (limit > 0 ? Math.max(0, 1 - (minDist / limit - 1)) : 0)

        this._linkViews.get(link.id)?.setViolated?.(link.violated)

      } else if (link.semanticType === 'contains') {
        const source = this._model.getObject(link.sourceId)
        const target = this._model.getObject(link.targetId)
        if (!source || !target) { link.violated = false; continue }

        const regionCorners = source.corners
        const solidCorners  = target.corners
        if (!regionCorners?.length || !solidCorners?.length || regionCorners.length < 3) {
          link.violated = false
          continue
        }

        const allInside = solidCorners.every(c => pointInPolygonXY(c.x, c.y, regionCorners))
        link.violated     = !allInside
        // Said in the place words (ADR-170 S3): belonging is declared and does
        // not lapse outside — only a zone is a place; a memo Region keeps the old line.
        link.errorMessage = !link.violated ? ''
          : isZone(source) ? `Belongs to "${source.name}", but is outside it`
          : 'Escaped outside the Region'

        this._linkViews.get(link.id)?.setViolated?.(link.violated)

        if (target instanceof Solid) {
          containsTargetIds.add(link.targetId)
          if (link.violated) violatedContainsIds.add(link.targetId)
        }
        // Bilateral: track Zone source for reverse alarm.
        containsSourceIds.add(link.sourceId)
        if (link.violated) violatedContainsSourceIds.add(link.sourceId)

      } else if (link.semanticType === 'connects' && link.properties?.deadline !== undefined) {
        // Tact-time evaluation: Route (AnnotatedLine) → Hub (AnnotatedPoint).
        // Checks whether route polyline length / speed exceeds the deadline.
        const source = this._model.getObject(link.sourceId)
        const target = this._model.getObject(link.targetId)
        if (!source || !target) { link.violated = false; continue }

        const routeCorners = source.corners
        if (!routeCorners?.length || routeCorners.length < 2) { link.violated = false; continue }

        let routeLength = 0
        for (let i = 1; i < routeCorners.length; i++) {
          routeLength += routeCorners[i - 1].distanceTo(routeCorners[i])
        }

        const speed       = link.properties.speed ?? 1.5          // m/s
        const deadline    = link.properties.deadline               // seconds
        const transitTime = routeLength / 1000 / speed             // mm → m → seconds

        link.violated     = transitTime > deadline
        link.errorMessage = link.violated
          ? `Cycle time exceeded: ${transitTime.toFixed(1)}s (limit: ${deadline}s)`
          : ''
        link.properties.currentTransitTime = transitTime

        this._linkViews.get(link.id)?.setViolated?.(link.violated)

        tactTimeHubIds.add(link.targetId)
        if (link.violated) violatedTactHubIds.add(link.targetId)
        // Bilateral: track Route source for reverse alarm.
        tactTimeRouteIds.add(link.sourceId)
        if (link.violated) violatedTactRouteIds.add(link.sourceId)

      } else if (link.semanticType === 'references' && link.properties?.tolerance !== undefined) {
        // ADR-043 Phase 4: Anchor tolerance check — Anchor (AnnotatedPoint) → CoordinateFrame.
        // Validates that the CF world position is within `tolerance` mm of the Anchor position.
        const source = this._model.getObject(link.sourceId)
        const target = this._model.getObject(link.targetId)
        if (!source || !target || !(source instanceof AnnotatedPoint) || !(target instanceof CoordinateFrame)) {
          link.violated = false; continue
        }
        if (source.placeType !== 'Anchor') { link.violated = false; continue }

        const cfPose = this._worldPoseCache.get(link.targetId)
        if (!cfPose) { link.violated = false; continue }

        // Anchor position is in world space (mm); CF world position from the pose cache (m).
        // _worldPoseCache stores positions in the same world units as the scene (m).
        const anchorPos  = source.corners[0]
        const tolerance  = link.properties.tolerance          // mm
        const distanceM  = anchorPos.distanceTo(cfPose.position)
        const distanceMm = distanceM * 1000                   // m → mm

        link.properties.currentDistance = distanceMm
        link.violated     = distanceMm > tolerance
        link.errorMessage = link.violated
          ? `Position error: ${distanceMm.toFixed(1)}mm (tolerance: ±${tolerance}mm)`
          : ''

        this._linkViews.get(link.id)?.setViolated?.(link.violated)

        toleranceAnchorIds.add(link.sourceId)
        // Store cfId on the anchor view so it can draw the error bridge line.
        const anchorObj = this._model.getObject(link.sourceId)
        if (anchorObj) anchorObj._toleranceCfId = link.violated ? link.targetId : null
        if (link.violated) violatedToleranceAnchorIds.add(link.sourceId)

        // Track all tolerances that reference this CF (for conflict detection).
        if (!cfToleranceMap.has(link.targetId)) cfToleranceMap.set(link.targetId, new Set())
        cfToleranceMap.get(link.targetId).add(tolerance)
      }
    }

    // Detect anchor-tolerance conflicts: same CF constrained by multiple Anchors with differing tolerances.
    const conflictingCfIds = new Set()
    for (const [cfId, tolerances] of cfToleranceMap) {
      if (tolerances.size > 1) conflictingCfIds.add(cfId)
    }
    if (conflictingCfIds.size > 0 && !this._lastConflictingCfIds) {
      this._lastConflictingCfIds = new Set()
    }
    if (this._lastConflictingCfIds) {
      const added = [...conflictingCfIds].filter(id => !this._lastConflictingCfIds.has(id))
      if (added.length > 0) {
        this.emit('anchorToleranceConflict', { cfIds: conflictingCfIds })
      }
      this._lastConflictingCfIds = conflictingCfIds
    }

    // Propagate violation tint to Solid targets of contains links.
    for (const id of containsTargetIds) {
      const obj = this._model.getObject(id)
      obj?.meshView?.setConstraintViolated?.(violatedContainsIds.has(id))
    }
    // Bilateral: propagate violation state to Zone sources of contains links.
    for (const id of containsSourceIds) {
      const obj = this._model.getObject(id)
      obj?.meshView?.setContainsViolated?.(violatedContainsSourceIds.has(id))
    }

    // Propagate tact-time violation state to Hub targets of connects links.
    for (const id of tactTimeHubIds) {
      const obj = this._model.getObject(id)
      obj?.meshView?.setTactTimeViolated?.(violatedTactHubIds.has(id))
    }
    // Bilateral: propagate tact-time violation state to Route sources of connects links.
    for (const id of tactTimeRouteIds) {
      const obj = this._model.getObject(id)
      obj?.meshView?.setTactViolated?.(violatedTactRouteIds.has(id))
    }

    // Propagate tolerance violation state to Anchor sources of references links (ADR-043 Phase 4).
    for (const id of toleranceAnchorIds) {
      const obj = this._model.getObject(id)
      const cfId = obj?._toleranceCfId ?? null
      obj?.meshView?.setToleranceViolated?.(violatedToleranceAnchorIds.has(id), cfId)
    }
  }

  // ── Rubber-band highlight API (called by AppController) ────────────────────

  /**
   * Updates which entity IDs are "selected" (but not dragging).
   * Link views connecting these entities are highlighted (full opacity, larger dashes).
   * @param {Set<string>} entityIds
   */
  updateLinkSelectionHighlight(entityIds) {
    this._linkSelectedIds = new Set(entityIds)
    this._applyLinkHighlights()
  }

  /**
   * Marks entities as actively being grabbed or released.
   * On drag start: snapshots rest distances for tension computation.
   * @param {Iterable<string>} entityIds
   * @param {boolean}          active
   */
  setLinkDragging(entityIds, active) {
    this._dragEntityIds.clear()
    if (active) {
      for (const id of entityIds) this._dragEntityIds.add(id)
      // Snapshot rest distances for all links connected to dragged entities.
      for (const [linkId, view] of this._linkViews) {
        const link = this._model.getLink(linkId)
        if (!link) continue
        if (this._dragEntityIds.has(link.sourceId) || this._dragEntityIds.has(link.targetId)) {
          const src = this._entityWorldCentroid(link.sourceId)
          const tgt = this._entityWorldCentroid(link.targetId)
          if (src && tgt) view.setRestDistance(src, tgt)
        }
      }
    } else {
      this._grabClockStart = NaN
    }
    this._applyLinkHighlights()
  }

  /** Applies highlight / idle opacity to all link views based on current selection/drag state. */
  _applyLinkHighlights() {
    for (const [id, view] of this._linkViews) {
      const link = this._model.getLink(id)
      if (!link) continue
      const highlighted =
        this._dragEntityIds.has(link.sourceId) ||
        this._dragEntityIds.has(link.targetId) ||
        this._linkSelectedIds.has(link.sourceId) ||
        this._linkSelectedIds.has(link.targetId)
      view.setHighlighted(highlighted)
    }
  }

  /**
   * Returns the maximum tension across all SpatialLinks connected to dragged entities.
   * Tension is 0 at rest distance and reaches 1 at 50% stretch beyond rest distance.
   * Used by AppController to compute drag-damping resistance during free movement.
   * @returns {number}
   */
  getLinkDragTension() {
    if (this._dragEntityIds.size === 0) return 0
    let maxTension = 0
    for (const [id, view] of this._linkViews) {
      const link = this._model.getLink(id)
      if (!link) continue
      if (!this._dragEntityIds.has(link.sourceId) && !this._dragEntityIds.has(link.targetId)) continue
      // Links with no kinematic joint have no physical resistance — skip tension (PHILOSOPHY #11).
      if (link.jointType === null) continue
      const src = this._entityWorldCentroid(link.sourceId)
      const tgt = this._entityWorldCentroid(link.targetId)
      if (!src || !tgt) continue
      const currentDist = src.distanceTo(tgt)
      const tension = Math.max(0, (currentDist / view.restDistance) - 1) / 0.5
      if (tension > maxTension) maxTension = tension
    }
    return maxTension
  }

  /**
   * Returns a snapshot of the full scene connectivity graph (ADR-028).
   *
   * Nodes: every scene object (geometry + frames + annotations).
   * Edges:
   *   'frame'  — CoordinateFrame parentId chain (frame hierarchy)
   *   'anchor' — a geometry element that a MeasureLine measures
   *
   * Use this for connectivity analysis: build an undirected adjacency list
   * from edges and run BFS/DFS to find connected components (clusters).
   *
   * @returns {{
   *   nodes: { id: string, name: string, type: string, parentId: string|null }[],
   *   edges: { from: string, to: string, relation: string, vertexId?: string }[]
   * }}
   */
  /**
   * Changes the parent of a CoordinateFrame, maintaining its world position.
   *
   * The frame's `translation` is recomputed so that the frame stays at its
   * current world position relative to the new parent's centroid.
   * On undo, pass `forcedTranslation` to restore the exact prior translation
   * instead of recomputing from the current world pose cache.
   *
   * No-ops (returns false) when:
   *   - frameId is not a CoordinateFrame
   *   - the frame is a Solid's Origin CF (locked to its geometry object)
   *   - newParentId is unknown, a MeasureLine, or an ImportedMesh
   *   - newParentId === frameId (self-reference)
   *   - newParentId is a descendant of frameId (would create a cycle)
   *
   * Emits: 'frameReparented' { id, newParentId }
   *
   * @param {string} frameId
   * @param {string} newParentId
   * @param {import('three').Vector3|null} [forcedTranslation]
   *   Undo path only — sets translation directly instead of recomputing.
   * @returns {boolean}
   */
  reparentFrame(frameId, newParentId, forcedTranslation = null) {
    const frame = this._model.getObject(frameId)
    if (!(frame instanceof CoordinateFrame)) return false
    if (isOriginFrame(frame)) return false
    // The tool mount is measured from its robot's flange (ADR-151): moving the
    // tcp under another parent would re-read the mount against a different frame.
    if (this.toolMountEditBlockedReason(frame)) return false

    const newParent = this._model.getObject(newParentId)
    if (!newParent) return false
    if (newParent instanceof MeasureLine || newParent instanceof ImportedMesh) return false
    if (newParentId === frameId) return false
    if (this._isDescendant(frameId, newParentId)) return false

    if (forcedTranslation) {
      // Undo path: restore previously saved local translation directly
      frame.translation.copy(forcedTranslation)
    } else {
      // Maintain world position across reparent:
      // newLocalTranslation = newParentWorldQuat^-1 * (worldPos - newParentCentroid)
      const framePose = this._worldPoseCache.get(frameId)
      const worldPos  = framePose?.position
      const worldQuat = framePose?.quaternion
      const centroid  = this._computeObjectCentroid(newParent)
      const newParentQuat = newParent instanceof CoordinateFrame
        ? (this._worldPoseCache.get(newParent.id)?.quaternion ?? new Quaternion())
        : newParent.orientation
      if (worldPos && centroid) {
        const worldOffset = worldPos.clone().sub(centroid)
        frame.translation.copy(worldOffset.applyQuaternion(newParentQuat.clone().conjugate()))
        if (worldQuat) {
          frame.rotation.copy(newParentQuat.clone().conjugate().multiply(worldQuat))
        }
      } else {
        frame.translation.set(0, 0, 0)
      }
    }

    frame.parentId = newParentId
    this.emit('frameReparented', { id: frameId, newParentId })
    return true
  }

  /**
   * Returns true if candidateId is a strict descendant of ancestorId in the
   * CoordinateFrame parent chain. Used for cycle detection before re-parenting.
   * @param {string} ancestorId
   * @param {string} candidateId
   * @returns {boolean}
   */
  _isDescendant(ancestorId, candidateId) {
    let current = this._model.getObject(candidateId)
    while (current instanceof CoordinateFrame && current.parentId) {
      if (current.parentId === ancestorId) return true
      current = this._model.getObject(current.parentId)
    }
    return false
  }

  /**
   * Returns a clone of the world-space centroid of a scene object.
   * CoordinateFrame: reads from world pose cache.
   * Geometry objects: averages corners.
   * Returns null if the centroid cannot be determined.
   * @param {object} obj
   * @returns {import('three').Vector3|null}
   */
  _computeObjectCentroid(obj) {
    if (obj instanceof CoordinateFrame) {
      return this._worldPoseCache.get(obj.id)?.position?.clone() ?? null
    }
    if (obj.corners?.length > 0) {
      const c = new Vector3()
      obj.corners.forEach(corner => c.add(corner))
      return c.divideScalar(obj.corners.length)
    }
    return null
  }

  getSceneGraph() {
    const nodes = []
    const edges = []
    for (const [id, obj] of this._model.objects) {
      nodes.push({ id, name: obj.name, type: obj.constructor.name, parentId: obj.parentId ?? null })
      if (obj.parentId) {
        edges.push({ from: obj.parentId, to: id, relation: 'frame' })
      }
      if (obj instanceof MeasureLine) {
        for (const ref of measuredRefs(obj.measures)) edges.push({ from: ref.objectId, to: id, relation: 'anchor' })
      }
    }
    for (const [, link] of this._model.links) {
      edges.push({ from: link.sourceId, to: link.targetId, relation: 'spatial', linkId: link.id, jointType: link.jointType, semanticType: link.semanticType })
    }
    return { nodes, edges }
  }

  // ── Use cases ──────────────────────────────────────────────────────────────

  /**
   * Public accessor for the next collision-free auto-name for a given prefix.
   * The single naming source: every "add" path (Solid, viewport/N-panel frame
   * placement, and the mobile Add-frame dialog seed) derives its default from
   * here, so no path invents a divergent literal that bypasses the numbering
   * (the mobile path formerly committed a bare `'Frame'`, duplicating names #9).
   * Pure derived read — scans existing names, mutates nothing (idempotent).
   * @param {string} prefix
   * @returns {string}
   */
  nextEntityName(prefix) {
    return this._nextEntityName(prefix)
  }

  _nextEntityName(prefix) {
    const literal = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')   // a file's name can hold any of these (ADR-217)
    const pattern = new RegExp(`^${literal}(?:\\.(\\d{3}))?$`)
    const used = new Set()
    for (const obj of this._model.objects.values()) {
      const m = pattern.exec(obj.name)
      if (!m) continue
      used.add(m[1] === undefined ? 0 : parseInt(m[1], 10))
    }
    if (!used.has(0)) return prefix
    for (let n = 1; ; n++) {
      if (!used.has(n)) return `${prefix}.${String(n).padStart(3, '0')}`
    }
  }

  /**
   * Creates a new Solid entity + MeshView, registers it in the scene, and returns it.
   * Without a place, offsets successive objects so they do not stack.
   * Emits: 'objectAdded'
   * @param {[number, number]|null} [at]  where its middle stands on the ground, x and y
   * @returns {import('../domain/Solid.js').Solid}
   */
  createSolid(at = null) {
    const idx  = this._model.objects.size
    const id   = `obj_${idx}_${Date.now()}`
    const name = this._nextEntityName('Cube')

    const positions = createInitialCorners()
    if (at) {
      positions.forEach(c => { c.x += at[0]; c.y += at[1] })
    } else if (idx > 0) {
      // Stagger by a quarter of the default cube's full extent (100mm — ADR-136)
      // so successive additions do not stack exactly on top of each other.
      const step = idx * 25
      positions.forEach(c => { c.x += step; c.y += step })
    }

    const vertices = positions.map((pos, i) => new Vertex(`${id}_v${i}`, pos))
    const solid    = new Solid(id, name, vertices, this._newMeshView())
    solid.meshView.updateGeometry(solid.corners)
    this._syncIdentityVisuals(solid)
    this._model.addObject(solid)
    this.emit('objectAdded', solid)
    // Body frame: Origin CF always exists at Solid centroid (ADR-037)
    this.createCoordinateFrame(solid.id, ORIGIN_FRAME_NAME, null)
    return solid
  }

  /**
   * Creates a new Profile entity + MeshView (hidden until drawn), registers it,
   * and returns it.
   * Emits: 'objectAdded'
   * @returns {import('../domain/Profile.js').Profile}
   */
  createProfile() {
    const idx  = this._model.objects.size
    const id   = `obj_${idx}_${Date.now()}`
    const name = this._nextEntityName('Sketch')

    const meshView = this._newMeshView()
    meshView.setVisible(false)  // no geometry until the profile is drawn

    const profile = new Profile(id, name, meshView)
    this._syncIdentityVisuals(profile)
    this._model.addObject(profile)
    this.emit('objectAdded', profile)
    return profile
  }

  /**
   * Disposes the entity's MeshView and removes it from the scene.
   * Child CoordinateFrames (including nested children) are cascade-deleted first.
   * No-ops if the id is unknown.
   * Emits: 'objectRemoved' (for the object and each cascaded child)
   * @param {string} id
   */
  deleteObject(id) {
    const obj = this._model.getObject(id)
    if (!obj) return

    // Cascade: recursively delete children before removing the parent.
    // Supports nested frame hierarchies (frame→frame chains, ADR-019).
    for (const child of this._model.getChildren(id)) {
      this.deleteObject(child.id)
    }

    obj.meshView.dispose(this._threeScene)
    this._model.removeObject(id)
    this._worldPoseCache.delete(id)
    this.emit('objectRemoved', id, obj)
  }

  /**
   * Renames an entity — the authoritative entry point, so the Origin CF's name
   * protection lives here rather than only in the controller that happens to be
   * calling (原則 #1).
   *
   * ADR-037 §4 listed the rename guard in ONE direction: an Origin CF cannot be
   * renamed away. The reverse was never guarded, so any frame could be renamed
   * *to* `Origin` and become a second, locked, undeletable body frame for a Solid
   * that already had its own. Both directions are the same rule, asked through
   * `domain/originFrame.js`.
   *
   * No-ops (returns false) if id is unknown, name is empty, the target is the
   * Origin CF, or the requested name is the reserved one. The caller reports the
   * refusal — a blocked rename must never look like a silent no-op (原則 #11);
   * `AppController._renameObject` asks the same predicates to word the toast.
   *
   * Emits: 'objectRenamed'
   * @param {string} id
   * @param {string} name
   * @returns {boolean} whether the rename was applied
   */
  renameObject(id, name) {
    const obj = this._model.getObject(id)
    if (!obj || !name) return false
    if (isOriginFrame(obj) || isOriginFrameName(name)) return false
    obj.rename(name)
    this.emit('objectRenamed', id, name)
    return true
  }

  /**
   * Assigns an IFC4 class to a Solid or ImportedMesh entity.
   * Pass null to clear the classification.
   * No-ops if id is unknown or the entity type does not support classification.
   * Emits: 'objectIfcClassChanged'
   * @param {string} id
   * @param {string|null} ifcClass  e.g. 'IfcWall', or null to unclassify
   */
  setIfcClass(id, ifcClass) {
    const obj = this._model.getObject(id)
    if (!obj) return
    if (!(obj instanceof Solid) && !(obj instanceof ImportedMesh)) return
    obj.ifcClass = ifcClass ?? null
    // ADR-070 決定2-A: classification is a visible declaration — retint the
    // body + refresh the label badge through the view's owner methods (#4).
    this._syncIdentityVisuals(obj)
    this.emit('objectIfcClassChanged', id, obj.ifcClass)
  }

  // ── Spatial annotation place type (ADR-029) ──────────────────────────────

  /**
   * Assigns a place type to an AnnotatedLine, AnnotatedRegion, or AnnotatedPoint.
   * Pass null to clear the classification.
   * No-ops if id is unknown or the entity type does not support place types.
   * Emits: 'objectPlaceTypeChanged'
   * @param {string} id
   * @param {string|null} placeType  e.g. 'Route', 'Zone', 'Hub', or null to unclassify
   */
  /**
   * Why `sourceId —semanticType→ targetId` may not be declared, or `null`
   * (ADR-170 D5 — only `contains` from a zone is governed: it is belonging).
   * @param {string} sourceId
   * @param {string} targetId
   * @param {string} semanticType
   * @returns {string|null}
   */
  spatialLinkRefusal(sourceId, targetId, semanticType) {
    if (semanticType !== 'contains') return null
    return containsRefusal({
      zone:      this._model.getObject(sourceId),
      thing:     this._model.getObject(targetId),
      links:     this._model.links.values(),
      getObject: id => this._model.getObject(id),
    })
  }

  /**
   * Why the zone `obj` may not stand at `newZ`, or `null` (ADR-170 D5).
   * @param {*} obj
   * @param {number} newZ
   * @returns {string|null}
   */
  zoneElevationRefusal(obj, newZ) {
    return elevationChangeRefusal({
      zone: obj, newZ,
      links:     this._model.links.values(),
      getObject: id => this._model.getObject(id),
    })
  }

  /**
   * Why entity `id` may not take `placeType`, or `null` — becoming a zone makes
   * what the region contains belong to it (ADR-170 D5). Asked by the user
   * entry; `setPlaceType` itself stays the plain write that undo/redo replay.
   * @param {string} id
   * @param {string|null} placeType
   * @returns {string|null}
   */
  placeTypeRefusal(id, placeType) {
    return placeTypeRefusal({
      region: this._model.getObject(id), newPlaceType: placeType,
      links:     this._model.links.values(),
      getObject: oid => this._model.getObject(oid),
    })
  }

  setPlaceType(id, placeType) {
    const obj = this._model.getObject(id)
    if (!obj) return
    if (!(obj instanceof AnnotatedLine)   &&
        !(obj instanceof AnnotatedRegion) &&
        !(obj instanceof AnnotatedPoint)) return
    obj.placeType = placeType ?? null
    this.emit('objectPlaceTypeChanged', id, obj.placeType)
  }

  /**
   * Say what passes along a line — the one entry that writes a line's `traffic`
   * (ADR-197 D11). A line the DOCUMENT knows is declared there instead.
   * Emits `routeTrafficChanged`.
   * @param {string} id
   * @param {{kind?: string, width?: number}|null} traffic
   * @returns {boolean} whether it was written (false: not a line)
   * @throws when the value is malformed — with the reason
   */
  setRouteTraffic(id, traffic) {
    const line = this._model.getObject(id)
    if (!(line instanceof AnnotatedLine)) return false
    line.traffic = normalizeTraffic(traffic)
    this.emit('routeTrafficChanged', id, line.traffic)
    return true
  }

  /**
   * Creates an AnnotatedLine from an ordered array of points and adds it to the scene.
   * Emits: 'objectAdded'
   * @param {import('three').Vector3[]} points  N ≥ 2 ordered points
   * @param {string} [name]
   * @param {{ camera?: import('three').Camera, renderer?: import('three').WebGLRenderer, container?: HTMLElement }} [viewContext]
   * @returns {AnnotatedLine}
   */
  createAnnotatedLine(points, name, viewContext = {}) {
    const id      = `annot_line_${Date.now()}`
    const lineName = name ?? 'Line'
    const { camera = null, renderer = null, container = document.body } = viewContext
    const meshView = new AnnotatedLineView(this._threeScene, points, null, renderer, camera, container, lineName, id)
    const obj     = AnnotatedLine.fromPoints(id, lineName, points, meshView)
    this._model.addObject(obj)
    this.emit('objectAdded', obj)
    return obj
  }

  /**
   * Creates an AnnotatedRegion from an ordered ring of points and adds it to the scene.
   * The polygon is implicitly closed; do NOT repeat the first point at the end.
   * Emits: 'objectAdded'
   * @param {import('three').Vector3[]} points  N ≥ 3 points in ring order
   * @param {string} [name]
   * @param {{ camera?: import('three').Camera, renderer?: import('three').WebGLRenderer, container?: HTMLElement }} [viewContext]
   * @returns {AnnotatedRegion}
   */
  createAnnotatedRegion(points, name, viewContext = {}) {
    const id      = `annot_region_${Date.now()}`
    const regionName = name ?? 'Region'
    const { camera = null, renderer = null, container = document.body } = viewContext
    const meshView = new AnnotatedRegionView(this._threeScene, points, null, renderer, camera, container, regionName, id)
    const obj     = AnnotatedRegion.fromPoints(id, regionName, points, meshView)
    this._model.addObject(obj)
    this.emit('objectAdded', obj)
    return obj
  }

  /**
   * Creates an AnnotatedPoint at the given anchor position and adds it to the scene.
   * Emits: 'objectAdded'
   * @param {import('three').Vector3} point  anchor position
   * @param {string} [name]
   * @param {{ camera?: import('three').Camera, renderer?: import('three').WebGLRenderer, container?: HTMLElement }} [viewContext]
   * @returns {AnnotatedPoint}
   */
  createAnnotatedPoint(point, name, viewContext = {}) {
    const id      = `annot_point_${Date.now()}`
    const pointName = name ?? 'Point'
    const { camera = null, renderer = null, container = document.body } = viewContext
    const meshView = new AnnotatedPointView(
      this._threeScene, camera, container, renderer, point, pointName, null, id,
    )
    const obj = AnnotatedPoint.fromPoint(id, pointName, point, meshView)
    this._model.addObject(obj)
    this.emit('objectAdded', obj)
    return obj
  }

  // ── Spatial links (ADR-030) ───────────────────────────────────────────────

  /**
   * Creates a SpatialLink between two scene entities and registers it.
   * No-ops if sourceId and targetId are identical.
   * Emits: 'spatialLinkAdded'
   * @param {string}                                              sourceId
   * @param {string}                                              targetId
   * @param {import('../domain/SpatialLink.js').JointType|null}   jointType
   * @param {import('../domain/SpatialLink.js').SemanticType}     semanticType
   * @returns {SpatialLink}
   */
  createSpatialLink(sourceId, targetId, jointType, semanticType, properties = {}) {
    // One thing stands on one height (ADR-170 D5). Callers ask
    // `spatialLinkRefusal` first to say why; this is the backstop, not the message.
    if (this.spatialLinkRefusal(sourceId, targetId, semanticType)) return null
    const id   = `link_${Date.now()}`
    const link = new SpatialLink(id, sourceId, targetId, jointType, semanticType, properties)
    this._model.addLink(link)
    this._createLinkView(link)
    this.emit('spatialLinkAdded', link)
    return link
  }

  /**
   * Removes a SpatialLink from the model and disposes its view.
   * Used by both the hard-delete UI path and the undo/redo command path.
   * No-ops if the id is unknown.
   * For 'mounts' links: also cleans up _mountLocalPositions so the entity's
   * vertex.position (which is already in world coords thanks to the last
   * _updateMountedAnnotations() call) is used as-is going forward.
   * Emits: 'spatialLinkRemoved'
   * @param {string} id
   */
  detachSpatialLink(id) {
    const link = this._model.getLink(id)
    if (!link) return
    // Clear contains-link violation tint from the target Solid before removing the link.
    if (link.semanticType === 'contains') {
      const target = this._model.getObject(link.targetId)
      target?.meshView?.setConstraintViolated?.(false)
    }
    // Clear tact-time violation state from the Hub before removing the link.
    if (link.semanticType === 'connects' && link.properties?.deadline !== undefined) {
      const target = this._model.getObject(link.targetId)
      target?.meshView?.setTactTimeViolated?.(false)
    }
    // Clear tolerance violation state from the Anchor source before removing the link (ADR-043 Phase 4).
    if (link.semanticType === 'references' && link.properties?.tolerance !== undefined) {
      const source = this._model.getObject(link.sourceId)
      source?.meshView?.setToleranceViolated?.(false)
    }
    // Clean up mount / fasten data before removing the link record
    this._mountLocalPositions.delete(id)
    this._fixedJointTransforms.delete(id)
    this._model.removeLink(id)
    this._linkViews.get(id)?.dispose(this._threeScene)
    this._linkViews.delete(id)
    this.emit('spatialLinkRemoved', id)
  }

  /**
   * Reactivates all geometric SpatialLink constraints (fastened, mounts) for
   * every link currently in the model.  Must be called AFTER _updateWorldPoses()
   * has run so that _worldPoseCache is populated.
   *
   * Migration pass for scenes saved before ADR-037.
   * For each Solid in `solids` that has no Origin CF, creates one at the centroid
   * (translation=0, rotation=identity) — the named repair of cardinality 0, which
   * `findOriginFrame` reports rather than papering over (原則 #31).
   * @param {import('../domain/Solid.js').Solid[]} solids
   */
  _ensureOriginFrames(solids) {
    for (const solid of solids) {
      const origin = findOriginFrame(this._model.getChildren(solid.id), solid.id)
      // The type guard is the caller's, not the rule's: a non-frame child that
      // somehow carries the name must not suppress the real body frame.
      if (!(origin instanceof CoordinateFrame)) {
        this.createCoordinateFrame(solid.id, ORIGIN_FRAME_NAME, null)
      }
    }
  }

  /**
   * Import-time placement reconciliation (ADR-097 §Consequences).
   *
   * A saved scene may hold a `resting` entity below its floor — a footing that was
   * placed deliberately before the policy existed, or a robot base someone put in
   * a pit. The policy must not silently move it: rewriting loaded data without
   * saying so is the worst failure mode there is (PHILOSOPHY #11). So the load
   * honours the stored geometry and ADOPTS it as the declaration — the entity
   * comes back exactly where it was saved, now with the intent that explains it.
   *
   * This is also why `belowGradeIntent` is not serialized: geometry already
   * carries the fact, and re-deriving it keeps the scene schema unversioned
   * (§1.1 — the same fact does not get a second home on the wire).
   *
   * Never clears an intent: an entity resting on grade may still be a declared
   * footing that happens to be at Z=0 right now.
   */
  _adoptBelowGradeIntent() {
    for (const obj of this._model.objects.values()) {
      if (placementOf(obj) !== PLACEMENT.RESTING) continue
      // The floor is the one its zones give (ADR-170 S2). Belonging to nothing,
      // a thing has no floor to be under — nothing to adopt (a pre-S2 scene with
      // no zones reads as "no floors": D4).
      const floorZ = this._floorZOf(obj)
      if (floorZ === null) continue
      const bottomZ = this._bottomZOf(obj)
      if (bottomZ !== null && Number.isFinite(bottomZ) && bottomZ < floorZ - SUPPORT_TOLERANCE) {
        obj.belowGradeIntent = true
      }
    }
  }

  /**
   * Used at the end of loadScene() and importFromJson() to make constraints live
   * again after entities and links have been reconstructed from serialized data.
   */
  _reactivateLiveLinks() {
    for (const link of this._model.links.values()) {
      if (drivesSourcePose(link)) {
        const sourcePose = this._worldPoseCache.get(link.sourceId)
        const targetPose = this._worldPoseCache.get(link.targetId)
        if (!sourcePose || !targetPose) continue
        const invTargetQuat  = targetPose.quaternion.clone().conjugate()
        const relativeOffset = sourcePose.position.clone().sub(targetPose.position).applyQuaternion(invTargetQuat)
        const relativeQuat   = invTargetQuat.clone().multiply(sourcePose.quaternion)
        this._fixedJointTransforms.set(link.id, { sourceId: link.sourceId, relativeOffset, relativeQuat })
      } else if (link.semanticType === 'mounts') {
        const source = this._model.getObject(link.sourceId)
        const pose   = this._worldPoseCache.get(link.targetId)
        if (!source || !pose) continue
        const invQ = pose.quaternion.clone().conjugate()
        const localPositions = source.vertices.map(v =>
          v.position.clone().sub(pose.position).applyQuaternion(invQ),
        )
        this._mountLocalPositions.set(link.id, { sourceId: link.sourceId, localPositions })
      }
    }
  }

  /**
   * Re-inserts a previously detached SpatialLink into the model and recreates its view.
   * Used by the undo/redo command path.
   * For 'mounts' links: recomputes local positions from the source entity's current
   * vertex.position (world coords) and the host CF's current world pose.
   * Emits: 'spatialLinkAdded'
   * @param {SpatialLink} link
   */
  reattachSpatialLink(link) {
    this._model.addLink(link)
    this._createLinkView(link)
    // For mounts links, re-establish the local position mapping so _updateMountedAnnotations
    // continues to drive the entity's position from the host frame.
    if (link.semanticType === 'mounts') {
      const source = this._model.getObject(link.sourceId)
      const pose   = this._worldPoseCache.get(link.targetId)
      if (source && pose) {
        const invQ = pose.quaternion.clone().conjugate()
        const localPositions = source.vertices.map(v =>
          v.position.clone().sub(pose.position).applyQuaternion(invQ),
        )
        this._mountLocalPositions.set(link.id, { sourceId: link.sourceId, localPositions })
      }
    }
    // For fixed joints (non-mounts), recompute the relative transform from current world poses.
    if (link.jointType === 'fixed' && link.semanticType !== 'mounts') {
      const sourcePose = this._worldPoseCache.get(link.sourceId)
      const targetPose = this._worldPoseCache.get(link.targetId)
      if (sourcePose && targetPose) {
        const invTargetQuat = targetPose.quaternion.clone().conjugate()
        const relativeOffset = sourcePose.position.clone().sub(targetPose.position).applyQuaternion(invTargetQuat)
        const relativeQuat   = invTargetQuat.clone().multiply(sourcePose.quaternion)
        this._fixedJointTransforms.set(link.id, { sourceId: link.sourceId, relativeOffset, relativeQuat })
      }
    }
    this.emit('spatialLinkAdded', link)
  }

  /**
   * Puts back the links a re-projection took away with an end it then re-created under the
   * same id (ADR-207). One that is still there, whose end is gone, or that the projection
   * now says itself, is left out.
   * @param {SpatialLink[]} links
   */
  restoreLinks(links) {
    this._updateWorldPoses()
    const has = id => this._model.getObject(id) != null
    const same = (a, b) => a.sourceId === b.sourceId && a.targetId === b.targetId && a.semanticType === b.semanticType
    for (const link of links) {
      if (!has(link.sourceId) || !has(link.targetId) || this.getLinks().some(l => l.id === link.id || same(l, link))) continue
      this.reattachSpatialLink(link)
    }
  }

  /**
   * Returns all SpatialLinks where sourceId or targetId matches the given entity id.
   * @param {string} entityId
   * @returns {SpatialLink[]}
   */
  getLinksOf(entityId) {
    return [...this._model.links.values()].filter(
      l => l.sourceId === entityId || l.targetId === entityId,
    )
  }

  /** Returns all SpatialLinks in the scene as an array. */
  getLinks() {
    return [...this._model.links.values()]
  }

  /**
   * Checks whether any entity in the selection has a semantic constraint
   * (fastened or mounts) linking it to an entity outside the selection.
   * Moving selected entities independently of their linked peers violates
   * the design intent encoded in those links.
   *
   * When the linked peer is also selected the constraint is not violated —
   * moving the whole assembly together is valid.
   *
   * @param {Set<string>} selectedIds
   * @returns {{ blocked: boolean, message: string }}
   */
  checkMoveGuardrail(selectedIds) {
    for (const id of selectedIds) {
      const mountBlocked = this.toolMountEditBlockedReason(this._model.getObject(id))
      if (mountBlocked) return { blocked: true, message: mountBlocked }
      for (const link of this.getLinksOf(id)) {
        const peerId = link.sourceId === id ? link.targetId : link.sourceId
        if (selectedIds.has(peerId)) continue
        if (link.semanticType === 'fastened') {
          const name = this._model.getObject(peerId)?.name ?? 'another object'
          return {
            blocked: true,
            message: `Fastened to "${name}". Unfasten the link or include the linked object in your selection.`,
          }
        }
        if (link.semanticType === 'mounts') {
          const name = this._model.getObject(peerId)?.name ?? 'another object'
          return {
            blocked: true,
            message: `Mounted on "${name}". Remove the mount link to move independently.`,
          }
        }
      }
      // Fastened links live on child CF IDs, not the Solid ID — the link loop above misses them.
      // hasFastenedChild() walks the full CF ancestor chain so nested-CF topologies are covered.
      // Without this block, drag preview and _updateFixedJointFrames() fight every frame (oscillation).
      const obj = this._model.getObject(id)
      if (obj instanceof Solid && this.hasFastenedChild(id)) {
        return {
          blocked: true,
          message: 'This object has a fastened constraint. Unfasten the link or include the linked object in your selection.',
        }
      }
    }
    return { blocked: false, message: '' }
  }

  /**
   * Why this entity's transform cannot be edited by hand, or null (ADR-151) —
   * delegates to the one predicate in `domain/robotTool.js` so service-side
   * entrances (guardrail, re-parent) and the controller ask the same question.
   * @param {object|null|undefined} obj
   * @returns {string|null}
   */
  toolMountEditBlockedReason(obj) {
    return toolMountEditBlockedReason(obj)
  }

  /**
   * Ground clearance predicate (ADR-071): reports whether any selected
   * entity's geometry currently dips below the level it should stand on — its
   * floor when it belongs to a zone (ADR-170 S2 — the zone's elevation), the
   * ground plane (Z = 0) when it belongs to nothing (D4: no floor, but the
   * "Below ground level" notice stays). Visible, never blocking.
   *
   * Pure read over current world corners — it never mutates or clamps. The
   * caller decides how to assist (warning toast, snap offer); keeping the
   * judgment here follows PHILOSOPHY #25 (guards live in named service
   * predicates, not inline handler returns). Entities without world corners
   * (CoordinateFrame, SpatialLink) are skipped.
   *
   * @param {Iterable<string>} selectedIds
   * @param {number} [tolerance=SUPPORT_TOLERANCE]  the stack-snap rest tolerance
   *   (1 mm). It is not re-written here: the doc already said "matches the
   *   stack-snap rest tolerance", and a second copy of that number is a second
   *   source (§1.1) — which is exactly how this one silently became 1 µm when
   *   ADR-136 moved the world-unit to mm and only one of the two copies was
   *   reconsidered. Now there is one (ADR-137 D1).
   * @returns {{ belowGrade: boolean, lowestZ: number, suggestedLift: number, floorZ: number|null }}
   *   suggestedLift is the +Z delta that would rest the deepest point on its
   *   level; `floorZ` is the floor that point dipped under (null = the ground
   *   plane of a thing that belongs to nothing).
   */
  checkGroundClearance(selectedIds, tolerance = SUPPORT_TOLERANCE) {
    let worst = null   // { depth, lowestZ, floorZ }
    let lowestZ = Infinity
    for (const id of selectedIds) {
      const obj = this._model.getObject(id)
      if (!obj?.corners?.length) continue
      const floorZ = this._floorZOf(obj)
      const level = floorZ ?? 0
      let low = Infinity
      for (const c of obj.corners) if (c.z < low) low = c.z
      if (low < lowestZ) lowestZ = low
      const depth = level - low
      if (!worst || depth > worst.depth) worst = { depth, lowestZ: low, floorZ }
    }
    if (!worst) return { belowGrade: false, lowestZ: 0, suggestedLift: 0, floorZ: null }
    return {
      belowGrade:    worst.depth > tolerance,
      lowestZ,
      suggestedLift: Math.max(0, worst.depth),
      floorZ:        worst.floorZ,
    }
  }

  /**
   * BFS over jointType === 'fixed' links starting from startEntityId.
   * Returns all reachable entity IDs including the start entity itself.
   * @param {string} startEntityId
   * @returns {Set<string>}
   */
  getConnectedAssembly(startEntityId) {
    const visited = new Set([startEntityId])
    const queue = [startEntityId]
    while (queue.length > 0) {
      const currentId = queue.shift()
      for (const link of this.getLinksOf(currentId)) {
        if (link.jointType !== 'fixed') continue
        const neighborId = link.sourceId === currentId ? link.targetId : link.sourceId
        if (!visited.has(neighborId)) {
          visited.add(neighborId)
          queue.push(neighborId)
        }
      }
    }
    return visited
  }

  /**
   * Returns true if the given CoordinateFrame id is the SOURCE of any fastened link.
   * Used by AppController to block independent TC movement of constrained frames.
   * @param {string} cfId
   * @returns {boolean}
   */
  isFastenedSource(cfId) {
    for (const { sourceId } of this._fixedJointTransforms.values()) {
      if (sourceId === cfId) return true
    }
    return false
  }

  /**
   * The objects a move of `ids` carries along through fixed joints, with their
   * poses SETTLED (ADR-162 D3). Followers are driven in the world-pose pass, which
   * otherwise runs on the next animation frame — reading them right after a
   * confirm would read the pose one frame old, so this accessor runs the pass
   * itself (原則 #23 — the accessor owns freshness, the caller is not asked to).
   *
   * @param {Iterable<string>} ids  the moved objects
   * @returns {Set<string>} carried object ids (excluding `ids`)
   */
  fixedJointFollowersOf(ids) {
    this._updateWorldPoses()
    const objects = [...this._model.objects.values()].map(o => ({
      id: o.id, parentId: o.parentId ?? null, isFrame: o instanceof CoordinateFrame,
    }))
    // A body placed from a frame carries on what is fixed to it, and is not itself one that
    // follows: its place is written from the frame and stays as it is (ADR-231).
    const placed = [...this._model.objects.values()].filter(o => o instanceof Solid && o.placedOn)
    const carries = placed.map(o => ({ sourceId: o.id, targetId: o.placedOn.frameId, jointType: 'fixed' }))
    const carried = fixedJointFollowers(objects, [...this._model.links.values(), ...carries], ids)
    for (const { id } of placed) carried.delete(id)
    return carried
  }

  /**
   * What a translation of `ids` moves: the things themselves, and what a zone among them
   * carries (`carriedByZones` — ADR-170 S5). Asked once, when the gesture starts: what stands
   * on what is read from where things are, which the gesture changes.
   * With `standing`, what stands on the things themselves goes along too, and what stands on
   * that (S6): the person says so, for a bench is often moved to where it should have been.
   * @param {Iterable<string>} ids
   * @param {{standing?: boolean}} [how]
   * @returns {Set<string>}
   */
  movedWith(ids, { standing = false } = {}) {
    const moved = new Set(ids)
    if (!standing && ![...moved].some(id => isZone(this._model.getObject(id)))) return moved
    const objects = [...this._model.objects.values()].map(o => ({
      id: o.id, parentId: o.parentId ?? null, isZone: isZone(o), placedOn: o.placedOn?.frameId ?? null, carries: isZone(o) || (standing && moved.has(o.id)),
    }))
    for (const id of carriedByZones({ objects, links: [...this._model.links.values()], resting: this.restingPairs(), movedIds: moved })) moved.add(id)
    return moved
  }

  /** Returns true when any fastened-source CF has the given solid as its root ancestor. */
  hasFastenedChild(solidId) {
    for (const { sourceId } of this._fixedJointTransforms.values()) {
      const { rootSolid } = this._findAncestorChain(sourceId)
      if (rootSolid && rootSolid.id === solidId) return true
    }
    return false
  }

  /**
   * Returns true when cfId is the source CF of an active fixed joint, or is an ancestor
   * of one in the parentId chain (i.e., cfId is a JOINT_SOURCE or JOINT_SOURCE_ANCESTOR).
   *
   * Used by _startRotate() to block R-key on CFs whose rotation would conflict with
   * _updateFixedJointFrames(): that method applies a per-frame delta to the root Solid's
   * bodyRotation to enforce the constraint, but _applyRotate() reads bodyRotation live as
   * the parent world quaternion — creating a feedback loop that accumulates unboundedly.
   *
   * "Fixed joint" is the correct term (ADR-038 jointType='fixed'); this check operates
   * on _fixedJointTransforms which tracks all fixed CF-to-CF joints (not only semanticType
   * 'fastened' — any fixed joint activates the rigid body solver).
   *
   * @param {string} cfId
   * @returns {boolean}
   */
  isInFixedJointSourceChain(cfId) {
    for (const { sourceId } of this._fixedJointTransforms.values()) {
      let node = this._model.getObject(sourceId)
      while (node instanceof CoordinateFrame) {
        if (node.id === cfId) return true
        node = this._model.getObject(node.parentId)
      }
    }
    return false
  }

  /**
   * Returns true when cfId is itself a fixed-joint source, or an ancestor of one in the
   * parentId chain (JOINT_SOURCE or JOINT_SOURCE_ANCESTOR state per CF state machine).
   *
   * Used to block R-key rotation on CFs whose mutation would fight _updateFixedJointFrames()
   * every frame: _applyRotate() reads live Solid.bodyRotation, the constraint corrects it,
   * the next frame _applyRotate() reads the modified value → diverging feedback loop.
   *
   * Named after jointType='fixed' (ADR-038) — not semanticType='fastened'.
   * @param {string} cfId
   * @returns {boolean}
   */
  isInFixedJointSourceChain(cfId) {
    for (const { sourceId } of this._fixedJointTransforms.values()) {
      let node = this._model.getObject(sourceId)
      while (node instanceof CoordinateFrame) {
        if (node.id === cfId) return true
        node = this._model.getObject(node.parentId)
      }
    }
    return false
  }

  /**
   * Sets the active object id and emits 'activeChanged'.
   * Pass null to deselect.
   * Emits: 'activeChanged'
   * @param {string|null} id
   */
  setActiveObject(id) {
    this._model.setActiveId(id)
    this.emit('activeChanged', id)
  }

  // ── Ground / building-top snapping ────────────────────────────────────────

  /**
   * Highest solid surface Z under the given XY samples, clamped to the ground
   * plane (Z=0) as the implicit lowest landing surface (ADR-071). Casts a ray
   * straight down from far above the scene at each sample against visible
   * cuboid meshes (excluding `excludeIds` and MeasureLine — annotations carry
   * no cuboid, so they are never targets). The single source of "rest on the
   * building roof, else the ground" shared by the grab stack-snap
   * (GrabOperationHandler._applyStackSnap) and map-object placement/move
   * (PHILOSOPHY #1.1).
   * @param {{x:number, y:number}[]} samples2D
   * @param {Iterable<string>} [excludeIds]
   * @returns {number} max(highest hit over all samples, 0)
   */
  highestSurfaceZAt(samples2D, excludeIds = []) {
    return this.highestSurfaceAt(samples2D, excludeIds).z
  }

  /**
   * The same downward probe as `highestSurfaceZAt`, but also naming WHICH entity
   * owns the winning surface — the extra fact `supportOf()` needs to answer
   * `{kind:'entity', id}` vs `{kind:'ground'}` (ADR-097 §Decision 2).
   *
   * `entityId === null` means the ground plane won (nothing was hit above Z=0),
   * which is why the ground can be *named* without being an entity: promoting it
   * to a SpatialLink endpoint is explicitly out of scope (ADR-097 §Decision 2).
   *
   * @param {{x:number, y:number}[]} samples2D
   * @param {Iterable<string>} [excludeIds]
   * @param {number} [groundZ]  the level that catches a thing when nothing higher does:
   *   0, or lower for a thing that stands below the ground (`landingGroundZ`)
   * @param {{fromZ?: number, hiddenToo?: boolean}} [how]  look down from this height (default:
   *   above everything), and whether a body taken off the screen still counts. Looking from
   *   lower down can start inside a body, whose underside then comes first: nothing stands on
   *   that, so only a surface that faces up is taken
   * @returns {{ z: number, entityId: string|null }}
   */
  highestSurfaceAt(samples2D, excludeIds = [], groundZ = 0, { fromZ = ABOVE_EVERYTHING, hiddenToo = false } = {}) {
    const exclude = excludeIds instanceof Set ? excludeIds : new Set(excludeIds)
    // 「支える側になれるか」は種ではなく宣言が決める (ADR-102 §Decision 2)。
    // ここに在った `!(o instanceof MeasureLine)` が、載る側を方針へ移した
    // ADR-098 の後も残っていた最後の種の門である。`cuboid?.visible` は
    // 種の判定ではなく描画の事実 (見えない物には載れない) なので残す。
    const targets = [...this._model.objects.values()]
      .filter(o => !exclude.has(o.id) && providesSupportSurface(o) && (hiddenToo ? o.meshView?.cuboid : o.meshView?.cuboid?.visible))
    const meshToId = new Map(targets.map(o => [o.meshView.cuboid, o.id]))
    const targetMeshes = targets.map(o => o.meshView.cuboid)
    const downDir = new Vector3(0, 0, -1)
    const ray = new Raycaster()
    let best = null
    let bestId = null
    for (const s of samples2D) {
      ray.set(new Vector3(s.x, s.y, fromZ), downDir)
      const hits = ray.intersectObjects(targetMeshes)
      const hit = fromZ < ABOVE_EVERYTHING ? hits.find(facesUp) : hits[0]
      if (hit) {
        const hz = hit.point.z
        if (best === null || hz > best) {
          best   = hz
          bestId = meshToId.get(hit.object) ?? null
        }
      }
    }
    // The ground is the implicit lowest landing surface (ADR-071).
    if (best === null || best < groundZ) return { z: groundZ, entityId: null }
    return { z: best, entityId: bestId }
  }

  /**
   * The surface a thing with this bottom could be standing on: a body, also one
   * below Z = 0, or the thing's own ground (its floor, else Z = 0). A thing that
   * hangs below its ground over nothing gets that ground, so `supportUnder`
   * still answers "nothing holds it". It looks down from the bottom itself, so a
   * shelf above does not hide what is underneath, and a body holds what stands on
   * it whether or not it is shown.
   * @returns {{ z: number, entityId: string|null }}
   */
  _surfaceUnder(obj, samples2D, bottomZ) {
    const ground = this._floorZOf(obj) ?? 0
    const hit = this.highestSurfaceAt(samples2D, [obj.id], Math.min(ground, bottomZ),
      { fromZ: bottomZ + SUPPORT_TOLERANCE, hiddenToo: true })
    return hit.entityId === null ? { z: ground, entityId: null } : hit
  }

  // ── Placement policy (ADR-097) ────────────────────────────────────────────

  /**
   * The entity's declared placement policy. Thin delegation so callers never
   * re-derive the classification (`instanceof` chains live in one place —
   * `src/domain/placement.js`, guarded by PosePolicyOwnership.test.js).
   * @param {*} obj
   * @returns {string} a `PLACEMENT` member
   */
  placementOf(obj) {
    return placementOf(obj)
  }

  /**
   * Declares that an entity is MEANT to sit below grade (footing / pile / pit).
   * ADR-097 §Decision 6 (G3): below grade stops being an accident and becomes a
   * statement that survives the gesture, so `checkGroundClearance()`'s warning
   * regains its meaning ("an entity that never declared this went under").
   *
   * Only a `resting` entity that HAS a floor carries the flag (ADR-170 S2 / O3) —
   * the floor comes from the zones it belongs to, and below-grade means "below
   * that floor". A thing that belongs to nothing has no floor to go under, so S
   * only turns the stack assist off for it. For `supported` there is no escape
   * hatch (a map object under the ground has no support), and `free` entities
   * were never blocked.
   *
   * @param {string} id
   * @param {boolean} intent
   * @returns {boolean} true when the flag was actually written
   */
  setBelowGradeIntent(id, intent) {
    const obj = this._model.getObject(id)
    if (!obj || placementOf(obj) !== PLACEMENT.RESTING || this._floorZOf(obj) === null) return false
    obj.belowGradeIntent = Boolean(intent)
    return true
  }

  /**
   * Reads the declared below-grade intent (absent = not declared = false). A
   * flag left on a thing that has since lost its floor (its `contains` was
   * removed) says nothing — there is no floor to be under — so it reads false.
   */
  belowGradeIntentOf(id) {
    const obj = this._model.getObject(id)
    return obj?.belowGradeIntent === true && this._floorZOf(obj) !== null
  }

  /**
   * **The floor of an entity** (ADR-170 D4 / S2) — the elevation of the zones it
   * belongs to, or `null` (no floor). Thin delegation to the one decision
   * (`floorOf` in src/domain/zone.js); `src/PosePolicyOwnership.test.js` counts
   * the callers that would assemble it themselves.
   *
   * @param {*} obj
   * @param {((zone:any) => number|null)|null} [elevationOf]  how to read a zone's
   *   height — during a gesture, a zone that moves with its member is read from
   *   the segment start + the delta the policy gave it (`_gestureElevationReader`),
   *   never from the plate the gesture is writing (PHILOSOPHY #24)
   * @returns {number|null}
   */
  _floorZOf(obj, elevationOf = null) {
    return floorOf({
      thing:     obj,
      links:     this._model.links.values(),
      getObject: id => this._model.getObject(id),
      ...(elevationOf ? { elevationOf } : {}),
    })
  }

  /** Public read of the floor (`null` = none) — the e2e probe and the panels read this. */
  floorZOf(id) {
    const obj = this._model.getObject(id)
    return obj ? this._floorZOf(obj) : null
  }

  /**
   * How a translation gesture reads a zone's height: a zone in the moving set is
   * at its segment-start elevation plus the delta the policy already gave it
   * (`appliedDeltas` — zones are resolved first); any other zone is read from its
   * plate, which this gesture does not write.
   * @param {Map<string, import('three').Vector3[]>} segStartCorners
   * @param {Map<string, import('three').Vector3>} appliedDeltas
   * @returns {(zone:any) => number|null}
   */
  _gestureElevationReader(segStartCorners, appliedDeltas) {
    return (zone) => {
      const start = segStartCorners.get(zone.id)
      if (!start) return plateElevationOf(zone.corners)
      const e = plateElevationOf(start)
      const d = appliedDeltas.get(zone.id)
      return e === null ? null : e + (d ? d.z : 0)
    }
  }

  /**
   * **Support is derived, never stored** (ADR-097 §Decision 2). Geometry is the
   * source; storing it would create the same second-source drift that the
   * `mounts` double Z write causes today.
   *
   * This is the predicate form of the invariant that used to live only in prose
   * (`_isMapObject`'s "never floating" JSDoc): a `supported` entity must always
   * answer non-null here.
   *
   * Limited to horizontal support surfaces — the probe is a downward ray, so
   * walls / ceilings / slopes cannot be expressed (ADR-097 §受け入れるコスト).
   *
   * @param {string} entityId
   * @returns {{kind:'ground'}|{kind:'entity', id:string}|null}
   */
  supportOf(entityId) {
    const obj = this._model.getObject(entityId)
    if (!obj) return null
    const samples = this._footprintSamplesOf(obj)
    if (samples.length === 0) return null
    const bottomZ = this._bottomZOf(obj)
    if (bottomZ === null) return null
    const { z, entityId: surfaceId } = this._surfaceUnder(obj, samples, bottomZ)
    return supportUnder({ bottomZ, surfaceZ: z, surfaceEntityId: surfaceId })
  }

  /**
   * What stands on what right now, read from where the things are (ADR-225). A
   * thing on the ground, or in the air, is not in the answer.
   * @returns {Array<{subject: string, of: string}>}
   */
  restingPairs() {
    const pairs = []
    for (const obj of this._model.objects.values()) {
      if (!restsOnSurfaces(placementOf(obj))) continue
      const held = this.supportOf(obj.id)
      if (held?.kind === 'entity') pairs.push({ subject: obj.id, of: held.id })
    }
    return pairs
  }

  /**
   * Live geometry handed to the declared probe (ADR-098 §Decision 2).
   *
   * This is the whole of the service's part in "where is this kind's bottom":
   * gather geometry, hand it to the declaration. The `instanceof` chain that used
   * to answer that question here now lives only in `placementKindOf()` — these two
   * methods were answering the SAME question as the policy table, in a second
   * place, which is the defect ADR-098 removes (§1.1).
   *
   * The world pose is resolved only when the declaration asks for it, so a Solid
   * probe never pays for a cache lookup it does not read.
   *
   * @param {*} obj
   * @param {{footprint: string, bottom: string}} probe
   */
  _probeGeometryOf(obj, probe) {
    return {
      corners: obj?.corners ?? [],
      worldPosition: probeNeedsWorldOrigin(probe)
        ? (this.worldPoseOf(obj.id)?.position ?? null)
        : null,
    }
  }

  /**
   * Current world XY samples of the entity's footprint (probe origins), taken as
   * the entity's kind declares (`SUPPORT_PROBE_BY_KIND`).
   *
   * **This and `_bottomZOf` answer for the RENDERED state, and a pose writer may
   * not read them** (ADR-101). They resolve a frame's origin through
   * `_worldPoseCache`, which is recomputed once per animation frame — so between
   * frames they report the pose that was last drawn, not the pose just written.
   * That is the right answer for a query (the N panel, `supportOf`, the E2E
   * placement snapshot: "where is this thing now?") and the wrong one for
   * anything computing the next pose, which would be reading its own previous
   * output (PHILOSOPHY #24). Writers derive from the segment-start snapshot and
   * the requested delta instead — `_segmentStartBottomZ` / `_destinationSamples`.
   *
   * The trap is invisible for a corner-probed entity: `corners` are mutated
   * synchronously by `_applyEntityDelta`, so a live read there happens to be
   * fresh. It only bites the kinds whose declared probe is the frame origin
   * (robot_base / CF) — which is why the same code was steady for a cube and
   * oscillated for a robot.
   *
   * @returns {{x:number, y:number}[]}
   */
  _footprintSamplesOf(obj) {
    const probe = supportProbeOf(obj)
    return footprintSamplesFor(probe, this._probeGeometryOf(obj, probe))
  }

  /**
   * Lowest world Z of the entity AS RENDERED, or null when its kind declares no
   * bottom. Query-only — see `_footprintSamplesOf` for why a pose writer must
   * use `_segmentStartBottomZ` instead (ADR-101).
   */
  _bottomZOf(obj) {
    const probe = supportProbeOf(obj)
    return bottomZFor(probe, this._probeGeometryOf(obj, probe))
  }

  /**
   * Lowest world Z of the entity AT SEGMENT START, computed from the snapshot
   * rather than from live state.
   *
   * Reading the live pose here would feed a derived value back into its own
   * input every frame (PHILOSOPHY #24) — the clamp would drift downward one
   * epsilon per pointer move. For a CoordinateFrame the snapshot is a
   * PARENT-LOCAL translation, so it is lifted to world with the parent's pose
   * (the parent does not move during this entity's own drag; if it does, the
   * parent's own policy governs it).
   *
   * @param {*} obj
   * @param {import('three').Vector3[]} startCorners
   * @returns {number|null}
   */
  _segmentStartBottomZ(obj, startCorners) {
    const probe = supportProbeOf(obj)
    return bottomZFor(probe, this._snapshotGeometryOf(obj, startCorners, probe))
  }

  /**
   * Snapshot geometry handed to the declared probe — the segment-start twin of
   * `_probeGeometryOf`.
   *
   * These two used to branch on `instanceof CoordinateFrame` themselves, which
   * made FOUR places answering "where is this kind's bottom" (ADR-098 §Decision 2
   * names two of them; the segment-start pair is the same second source one
   * frame earlier). For a CoordinateFrame the snapshot is a PARENT-LOCAL
   * translation, so it is lifted to world with the parent's pose — the parent
   * does not move during this entity's own drag, and if it does, the parent's own
   * policy governs it.
   *
   * @param {*} obj
   * @param {import('three').Vector3[]} startCorners
   * @param {{footprint: string, bottom: string}} probe
   */
  _snapshotGeometryOf(obj, startCorners, probe) {
    const corners = startCorners ?? []
    if (!probeNeedsWorldOrigin(probe)) return { corners, worldPosition: null }
    const local = corners[0]
    if (!local) return { corners, worldPosition: null }
    return {
      corners,
      worldPosition: local.clone()
        .applyQuaternion(this._getParentWorldQuat(obj))
        .add(this._getParentWorldPos(obj)),
    }
  }

  /** Destination XY samples for the probe: segment-start footprint slid by the delta. */
  _destinationSamples(obj, startCorners, worldDelta) {
    const probe = supportProbeOf(obj)
    const samples = footprintSamplesFor(probe, this._snapshotGeometryOf(obj, startCorners, probe))
    return samples.map(s => ({ x: s.x + worldDelta.x, y: s.y + worldDelta.y }))
  }

  /**
   * **Applies the declared policy to a requested delta** — the enforcement point
   * ADR-097 §Decision 3 moves the clamps to. Handlers pass a delta and hold no
   * clamp of their own; this runs for EVERY entity on EVERY pose entry, so no
   * path can opt out by entity type or by axis constraint (symptoms 2 and 3).
   *
   * @param {*} obj
   * @param {import('three').Vector3[]} startCorners
   * @param {import('three').Vector3} worldDelta
   * @param {Set<string>} movingIds  entities moving together (excluded from the probe)
   * @param {string[]|null} [refusals]  collects the reasons a zone height was refused
   * @param {((zone:any) => number|null)|null} [elevationOf]  how to read the floor's zones (see `_floorZOf`)
   * @returns {import('three').Vector3} the delta the policy allows
   */
  _policyDelta(obj, startCorners, worldDelta, movingIds, refusals = null, elevationOf = null) {
    const placement = placementOf(obj)
    if (placement === PLACEMENT.LEVEL) {
      // A zone's Z changes only when asked, and never to a height that would put
      // one of its members on two floors (ADR-170 D5). The reason goes back to
      // the caller through `refusals` so the gesture can say why (原則 #11).
      const startZ = plateElevationOf(startCorners)
      const refusal = (worldDelta.z !== 0 && startZ !== null)
        ? this.zoneElevationRefusal(obj, startZ + worldDelta.z)
        : null
      if (refusal) refusals?.push(refusal)
      const d = resolvePlacementDelta({
        placement,
        requested:        { x: worldDelta.x, y: worldDelta.y, z: worldDelta.z },
        startBottomZ:     startZ ?? 0,
        elevationRefusal: refusal,
      })
      return new Vector3(d.x, d.y, d.z)
    }
    if (!restsOnSurfaces(placement)) return worldDelta.clone()

    const startBottomZ = this._segmentStartBottomZ(obj, startCorners)
    if (startBottomZ === null || !Number.isFinite(startBottomZ)) return worldDelta.clone()

    // `resting` only needs its floor (from belonging — ADR-170 S2), so the ray
    // probe is skipped — it is `supported` that has to know which surface it lands on.
    let supportZ = null
    let floorZ = null
    if (placement === PLACEMENT.SUPPORTED) {
      const samples = this._destinationSamples(obj, startCorners, worldDelta)
      supportZ = samples.length ? this.highestSurfaceAt(samples, movingIds).z : null
    } else {
      floorZ = this._floorZOf(obj, elevationOf)
    }

    const d = resolvePlacementDelta({
      placement,
      floorZ,
      belowGradeIntent: obj.belowGradeIntent === true,
      requested:        { x: worldDelta.x, y: worldDelta.y, z: worldDelta.z },
      startBottomZ,
      supportZ,
    })
    return new Vector3(d.x, d.y, d.z)
  }

  // ── Preview operations (live drag / rotate) ───────────────────────────────

  /**
   * **THE pose write entry** for translation (ADR-097 §Decision 3 / PHILOSOPHY #1).
   *
   * Every path that moves entities — free grab, axis-constrained grab, numeric
   * grab input, quick mouse drag, the N-panel Location fields — comes through
   * here, and the declared placement policy is applied to each entity on the way
   * in. Handlers pass a requested delta and hold no clamp of their own, which is
   * why an axis constraint (symptom 2) or a non-Solid entity (symptom 3) can no
   * longer step around the floor: there is nowhere left to step around it.
   *
   * The policy is applied PER ENTITY, not once for the selection. A mixed
   * selection is not moved rigidly — each entity keeps its own invariant, which
   * is the thing that must not break; rigid group motion is not.
   *
   * Dispatches by entity type for the mutation itself: CoordinateFrame receives
   * a parent-local delta; Solid uses the primary triple (_position snapshot +
   * world delta); all other entities use their corners snapshot. Mesh views are
   * updated in the same call.
   *
   * @param {Map<string, import('three').Vector3[]>} segStartCorners  per-entity snapshots
   * @param {Map<string, import('three').Vector3>|null} segStartPositions  per-Solid _position snapshots
   * @param {import('three').Vector3} worldDelta  the REQUESTED delta (pre-policy)
   * @param {{stackAssist?: boolean, activeId?: string|null}} [options]
   *   stackAssist — additionally rest the moving entities on the surface below
   *   (ADR-071's remaining value: "put it on top of that", never "make a floor").
   *   Which entities that reaches is decided by their declared policy, not by
   *   their type (ADR-098 §Decision 1).
   *   faceAssist — the face snap (ADR-185): `{capture}` in mm (the caller turns
   *   its screen-space reach into mm — it owns the camera), and `along` for an
   *   axis-constrained grab. Only the hand's gestures pass it — a typed number or
   *   the N-panel fields go exactly where they say (ADR-185 D1).
   * @returns {{stacking: boolean, stackContact: {x:number,y:number,z:number,entityId:string|null}|null, refused: string|null,
   *            stoppedAtFloorZ: number|null,
   *            faceSnap: {partnerId: string, face: string, x:number, y:number, z:number}|null}}
   *   the stack-assist outcome, for the caller's snap FX (the handler owns the
   *   feedback, the service owns the geometry), and the reason the policy kept
   *   part of the request from happening — today only a zone height that would
   *   put a member on two floors (ADR-170 D5). The caller shows it (原則 #11).
   *   `stoppedAtFloorZ` — the active thing's floor kept it above the asked height;
   *   a typed number says so, a drag shows it by stopping.
   */
  applyPreviewTranslation(segStartCorners, segStartPositions, worldDelta, options = {}) {
    const { stackAssist = false, activeId = null, faceAssist = null } = options
    const movingIds = new Set(segStartCorners.keys())
    // The face snap adjusts the REQUEST, before the policy reads it: the floor
    // and the stack assist still have their say on the snapped delta (ADR-185 D4).
    const faceSnap = faceAssist
      ? this._faceSnap(activeId, segStartPositions, worldDelta, movingIds, faceAssist)
      : null
    if (faceSnap) worldDelta = worldDelta.clone().add(faceSnap.correction)

    // What the policy actually allowed, per entity. The assist reads this rather
    // than measuring the entities afterwards: the pose it would measure is the
    // one this very method just wrote, so measuring it closes a loop from the
    // result back onto the input (PHILOSOPHY #24, ADR-101).
    /** @type {Map<string, import('three').Vector3>} */
    const appliedDeltas = new Map()
    /** @type {string[]} reasons the policy refused part of the request (ADR-170 D5) */
    const refusals = []
    /** @type {number|null} the floor that stopped the active thing short of the asked height */
    let stoppedAtFloorZ = null
    // Zones first: a member's floor is its zone's height, and when the zone moves
    // in the same gesture that height is the zone's segment start plus the delta
    // the policy gave it (ADR-170 S2) — so the zone's delta has to be known
    // before its members are asked. Never the plate being written (#24).
    const order = [...segStartCorners].sort(([a], [b]) =>
      Number(!isZone(this._model.getObject(a))) - Number(!isZone(this._model.getObject(b))))
    const elevationOf = this._gestureElevationReader(segStartCorners, appliedDeltas)
    for (const [id, startCorners] of order) {
      const obj = this._model.getObject(id)
      if (!obj) continue
      const delta = this._policyDelta(obj, startCorners, worldDelta, movingIds, refusals, elevationOf)
      appliedDeltas.set(id, delta)
      if (id === activeId && placementOf(obj) === PLACEMENT.RESTING && delta.z - worldDelta.z > SUPPORT_TOLERANCE) {
        stoppedAtFloorZ = this._floorZOf(obj, elevationOf)
      }
      this._applyEntityDelta(obj, startCorners, segStartPositions?.get(id), delta)
      // A zone kept at its height keeps what it carries there too (ADR-170 S5).
      if (refusals.length > 0) worldDelta = new Vector3(worldDelta.x, worldDelta.y, 0)
    }

    const stackContact = stackAssist
      ? this._applyStackAssist(segStartCorners, segStartPositions, appliedDeltas, activeId, movingIds, elevationOf)
      : null
    return {
      stacking: stackContact !== null, stackContact, refused: refusals[0] ?? null, stoppedAtFloorZ,
      faceSnap: faceSnap ? { partnerId: faceSnap.partnerId, face: faceSnap.face, ...faceSnap.point } : null,
    }
  }

  /**
   * The face snap for the active thing (ADR-185) — read from the segment start
   * plus the request, never from the pose the previous frame wrote (原則 #24),
   * against every Solid that is not moving in this gesture. The arithmetic is
   * `faceSnapDelta`'s (the same reading as `observeContact`); this only gathers
   * the bodies and says where the faces met (for the snap flash).
   *
   * @param {string|null} activeId
   * @param {Map<string, Vector3>|null} segStartPositions
   * @param {Vector3} worldDelta
   * @param {Set<string>} movingIds
   * @param {{capture: number, along?: {x:number,y:number,z:number}|null}} faceAssist
   * @returns {{correction: Vector3, partnerId: string, face: string, point: {x:number,y:number,z:number}}|null}
   */
  _faceSnap(activeId, segStartPositions, worldDelta, movingIds, { capture, along = null }) {
    // The shape is the relation's reading (`relationBodyOf` — ADR-184), so the
    // snap and the contact read the same body; a point (a robot base) has no
    // face, and `faceSnapDelta` declines a body without extent (ADR-185 D3).
    const active = activeId ? this._model.getObject(activeId) : null
    const origin = activeId ? segStartPositions?.get(activeId) : null
    const shape = active && origin ? relationBodyOf(active) : null
    if (!shape) return null
    // The snapshot is the body's ORIGIN; the faces lie around its MIDDLE.
    const start = middleOfBody(origin, active)
    const center = { x: start.x + worldDelta.x, y: start.y + worldDelta.y, z: start.z + worldDelta.z }
    const subject = { ...shape, center }
    const partners = []
    for (const obj of this._model.objects.values()) {
      if (movingIds.has(obj.id)) continue
      const body = relationBodyOf(obj)
      if (body) partners.push({ id: obj.id, body })
    }
    const hit = faceSnapDelta(subject, partners, { capture, along, from: { x: start.x, y: start.y, z: start.z } })
    if (!hit) return null
    // Where the faces meet: the snapped centre, stepped back toward the partner
    // by the subject's half extent along the face normal (its axes are parallel — D3).
    const q = new Quaternion(shape.rotation.x, shape.rotation.y, shape.rotation.z, shape.rotation.w)
    const outward = new Vector3(hit.outward.x, hit.outward.y, hit.outward.z)
    let half = 0
    for (const [axis, size] of [[new Vector3(1, 0, 0), shape.size.x], [new Vector3(0, 1, 0), shape.size.y], [new Vector3(0, 0, 1), shape.size.z]]) {
      half += Math.abs(axis.applyQuaternion(q).dot(outward)) * size / 2
    }
    const point = {
      x: center.x + hit.delta.x - outward.x * half,
      y: center.y + hit.delta.y - outward.y * half,
      z: center.z + hit.delta.z - outward.z * half,
    }
    return { correction: new Vector3(hit.delta.x, hit.delta.y, hit.delta.z), partnerId: hit.partnerId, face: hit.face, point }
  }

  /**
   * **Writes the pose** for one entity — the mutation ABI, dispatched by type.
   *
   * This dispatch is about HOW to write a pose (a CoordinateFrame takes a
   * parent-local delta, a Solid takes its `_position` snapshot, everything else
   * takes its corners snapshot), NOT about what policy applies — the policy was
   * already decided by `_policyDelta` before this is called. Keeping the two
   * apart is what lets ADR-098 delete the type gates from the assist without
   * duplicating this ABI knowledge: both the entry loop and the stack assist call
   * here, so neither can grow its own idea of what a "movable" entity is.
   *
   * @param {*} obj
   * @param {import('three').Vector3[]} startCorners
   * @param {import('three').Vector3|undefined} segStartPos  Solid `_position` snapshot
   * @param {import('three').Vector3} delta  post-policy delta
   */
  _applyEntityDelta(obj, startCorners, segStartPos, delta) {
    if (obj instanceof CoordinateFrame) {
      const parentWorldQuat = this._getParentWorldQuat(obj)
      const localDelta = delta.clone().applyQuaternion(parentWorldQuat.clone().conjugate())
      obj.move(startCorners, localDelta)
    } else if (obj instanceof Solid) {
      if (!segStartPos) return
      obj.move(segStartPos, delta)
    } else {
      obj.move(startCorners, delta)
    }
    const handles = (obj instanceof CoordinateFrame) ? obj.localOffset : obj.corners
    obj.meshView?.updateGeometry(handles)
    obj.meshView?.updateBoxHelper()
  }

  /**
   * Stack assist (ADR-071, narrowed by ADR-097 §Decision 3): rest the grabbed
   * Solids on top of whatever surface is under the active one.
   *
   * It no longer "makes a floor" — that duty moved to the placement policy,
   * which is why this can stay an opt-in assist that an axis constraint or the
   * S key may switch off without the floor going away with it. It also lives
   * here rather than on GrabOperationHandler because the quick-drag path used to
   * reach into `_grabHandler._applyStackSnap(...)` — a private method on another
   * handler — which was the most direct expression of "there is no one
   * authoritative entry point" (PHILOSOPHY #1).
   *
   * ADR-098 §Decision 1 took the LAST type gate out of it. It used to open with
   * `if (!(grabbed instanceof Solid)) return null` and skip every non-Solid in the
   * moving set, which meant the policy word `grounded` carried two different
   * meanings: "does not break the floor AND rests on the surface below" for a
   * Solid, "does not break the floor" only for a robot_base frame. That is what
   * the report "the cube stacks but the robot does not" was seeing — not a
   * difference in policy, but two implementations living under one policy word.
   * The exclusion is now stated by the policy (`stackAssistApplies`), so a `free`
   * entity (user CF / MeasureLine / Profile) is still passed over — for a reason
   * that is declared rather than inferred from its type.
   *
   * ADR-101 took the LIVE READ out of it. It used to measure the grabbed entity
   * with the live probes (`_bottomZOf` / `_footprintSamplesOf`) after the entry
   * loop had moved it — i.e. it measured its own output. For a Solid that reads
   * `corners`, which the entry loop had just written, so the loop closed within
   * the frame and the result happened to be right. For a frame-probed entity
   * (robot_base) it reads `_worldPoseCache`, which is only refreshed once per
   * animation frame, so the assist consumed the PREVIOUS frame's seated pose:
   * seated → "already resting" → no assist → dropped → seated → … a 2-cycle at
   * pointer-move rate ("it stacks, then it goes back"). The inputs are now the
   * segment-start snapshot and the delta the policy allowed — the same invariant
   * sources `_policyDelta` derives from, none of which this method writes.
   *
   * @param {Map<string, import('three').Vector3[]>} segStartCorners
   * @param {Map<string, import('three').Vector3>|null} segStartPositions
   * @param {Map<string, import('three').Vector3>} appliedDeltas  per-entity post-policy deltas
   * @param {string|null} activeId
   * @param {Set<string>} movingIds
   * @returns {{x:number,y:number,z:number,entityId:string|null}|null} contact point and the surface landed on, or null when not stacking
   */
  _applyStackAssist(segStartCorners, segStartPositions, appliedDeltas, activeId, movingIds, elevationOf = null) {
    const grabbed = activeId ? this._model.getObject(activeId) : null
    if (!grabbed || !stackAssistApplies(placementOf(grabbed))) return null

    const startCorners = segStartCorners.get(activeId)
    const applied      = appliedDeltas.get(activeId)
    if (!startCorners || !applied) return null

    // The footprint the assist probes with is the one the entity's kind declares,
    // so a robot_base (a single origin point) is as probeable as a cube (its
    // bottom face). `supportOf()` could already answer for both; only the seating
    // path was closed — the question and the answer now have the same reach (G3).
    const startBottomZ = this._segmentStartBottomZ(grabbed, startCorners)
    if (startBottomZ === null || !Number.isFinite(startBottomZ)) return null
    const samples = this._destinationSamples(grabbed, startCorners, applied)
    if (samples.length === 0) return null

    // The surface's id is evidence for what to offer after the move (ADR-182:
    // "landed on it by stacking") — the same probe, so not a second reading.
    const groundZ = landingGroundZ({ floorZ: this._floorZOf(grabbed, elevationOf), startBottomZ })
    const { z: highestHitZ, entityId: surfaceId } = this.highestSurfaceAt(samples, movingIds, groundZ)
    // The Z delta that would seat the grabbed entity's declared bottom on that
    // surface, measured from the segment start — an absolute target, not a
    // correction to whatever the entity's Z happens to be right now.
    const seatDeltaZ = highestHitZ - startBottomZ
    if (Math.abs(seatDeltaZ - applied.z) < SUPPORT_TOLERANCE) return null   // already resting

    // Re-apply from the segment start so the assist is a function of the request,
    // not of the previous frame's result (PHILOSOPHY #24 — no derived value
    // feeding its own input).
    const assisted = new Vector3(applied.x, applied.y, seatDeltaZ)
    for (const id of movingIds) {
      const selObj = this._model.getObject(id)
      if (!selObj || !stackAssistApplies(placementOf(selObj))) continue
      // The policy still gets the last word: an assisted delta that would push a
      // resting entity below its floor is clamped like any other request.
      const delta = this._policyDelta(selObj, segStartCorners.get(id), assisted, movingIds, null, elevationOf)
      this._applyEntityDelta(selObj, segStartCorners.get(id), segStartPositions?.get(id), delta)
    }

    // Contact point for the handler's snap FX — the centroid of the probed
    // footprint, which for an origin-point probe is that single point.
    const cx = samples.reduce((a, s) => a + s.x, 0) / samples.length
    const cy = samples.reduce((a, s) => a + s.y, 0) / samples.length
    return { x: cx, y: cy, z: highestHitZ, entityId: surfaceId }
  }

  /**
   * **THE rotation write entry** — applies a rotation delta during a live Rotate
   * preview (numeric input and confirm come through here too).
   * Dispatches by entity type: CoordinateFrame uses ROS TF local rotation;
   * Solid uses the primary triple snapshot. Mesh views are updated in the same call.
   *
   * ADR-169: the declared placement policy applies to rotation as well. A cube
   * resting on the floor and rotated 45° about X used to sink a corner 20.7mm
   * below grade, and the next grab popped it up by that much (the floor
   * clamp only ran on translation). Two rules, in this order:
   *  1. a body that RESTED at the segment start (on the floor or on another
   *     body — `supportUnder`) keeps its bottom at that height: it is lifted
   *     or lowered, so rotating back in a later gesture brings it back down
   *     instead of leaving it floating (`_restingSeatDeltaZ`);
   *  2. the placement policy then gets the last word, the same way it does for
   *     translation (`_policyDelta`): for `resting` the bottom never ends
   *     below its floor (a declared footing, and a thing with no floor, pass through).
   * The input is the pose this call just derived from (segment start, deltaQ),
   * never the previous frame's (PHILOSOPHY #24).
   * A CoordinateFrame rotates about its own origin, so its origin Z — the
   * robot_base probe — cannot change and needs no lift.
   *
   * @param {import('../domain/Solid.js').Solid|import('../domain/CoordinateFrame.js').CoordinateFrame} obj
   * @param {{ segStartOrientation: import('three').Quaternion, segStartPos?: import('three').Vector3, pivot?: import('three').Vector3 }} snap
   * @param {import('three').Quaternion} deltaQ
   */
  applyPreviewRotation(obj, { segStartOrientation, segStartPos, pivot }, deltaQ) {
    if (obj instanceof CoordinateFrame) {
      const parentWorldQuat = this._getParentWorldQuat(obj)
      const startWorldQuat  = parentWorldQuat.clone().multiply(segStartOrientation)
      const newWorldQuat    = new Quaternion().copy(startWorldQuat).premultiply(deltaQ)
      obj.rotation.copy(parentWorldQuat.clone().conjugate().multiply(newWorldQuat))
      obj.meshView?.updateRotation(newWorldQuat)
    } else if (isTurnable(obj)) {
      if (segStartOrientation && segStartPos) {
        obj.rotate(segStartOrientation, segStartPos, pivot, deltaQ)
        const rotatedCorners = obj.corners.map(c => c.clone())
        // A body that RESTED at the segment start still rests at the same bottom
        // height (it is lowered as well as lifted — rotating back brings it back
        // down); a floating one keeps its pivot. The policy gets the last word.
        const seatZ = this._restingSeatDeltaZ(obj, segStartOrientation, segStartPos, rotatedCorners) ?? 0
        const lift = this._policyDelta(obj, rotatedCorners, new Vector3(0, 0, seatZ), new Set([obj.id]))
        if (lift.lengthSq() > 0) {
          this._applyEntityDelta(obj, rotatedCorners, obj._position.clone(), lift)
        }
      }
      obj.meshView?.updateGeometry(obj.corners, obj.orientation)
      obj.meshView?.updateBoxHelper()
    }
  }

  /**
   * The Z shift that keeps a rotated body resting where it rested (ADR-169), or
   * `null` when it was not resting at the segment start (floating — rotate about
   * the pivot, the floor clamp alone applies).
   *
   * Everything is derived from the segment-start snapshot and the pose this
   * rotation just produced — never from the previous frame (PHILOSOPHY #24).
   * Other entities' surfaces are read live; they do not move during this body's
   * own rotation (the same reading `_applyStackAssist` makes).
   *
   * @param {Solid|ImportedMesh} obj
   * @param {import('three').Quaternion} segStartOrientation
   * @param {Vector3} segStartPos
   * @param {Vector3[]} rotatedCorners
   * @returns {number|null}
   */
  _restingSeatDeltaZ(obj, segStartOrientation, segStartPos, rotatedCorners) {
    if (!restsOnSurfaces(placementOf(obj))) return null
    const startCorners = obj.localCorners.map(l => l.clone().applyQuaternion(segStartOrientation).add(segStartPos))
    const startBottomZ = this._segmentStartBottomZ(obj, startCorners)
    const rotatedBottomZ = this._segmentStartBottomZ(obj, rotatedCorners)
    if (startBottomZ === null || rotatedBottomZ === null) return null
    const samples = this._destinationSamples(obj, startCorners, new Vector3())
    if (samples.length === 0) return null
    const surfaceZ = this._surfaceUnder(obj, samples, startBottomZ).z
    if (!supportUnder({ bottomZ: startBottomZ, surfaceZ })) return null
    return startBottomZ - rotatedBottomZ
  }

  /**
   * **THE face-extrude write entry** (ADR-169) — extrudes `face` of `solid` by
   * the REQUESTED distance after the placement policy has had its say, and
   * returns the distance it actually applied (the handler commits that one, so
   * undo/redo replay exactly what the user saw).
   *
   * The floor STOPS the face, as it stops a grab (`resolveFaceExtrudeDistance`):
   * pulling a bottom face down ends at Z=0 unless the solid is a declared
   * footing (S during a grab). Handlers hold no clamp of their own (ADR-097
   * §Decision 3); `src/PosePolicyOwnership.test.js` counts the `extrudeFace`
   * calls outside this module.
   *
   * @param {Solid} solid
   * @param {import('../graph/Face.js').Face} face
   * @param {Vector3[]} savedLocalFaceCorners  body-frame face corners at extrude start
   * @param {Vector3}   localNormal            body-frame face normal (unit)
   * @param {number}    requested              signed distance the gesture / input asks for
   * @returns {number} the distance applied
   */
  applyPreviewFaceExtrude(solid, face, savedLocalFaceCorners, localNormal, requested) {
    if (!(solid instanceof Solid)) return 0
    const toWorld = (l) => l.clone().applyQuaternion(solid.orientation).add(solid._position)
    const applied = resolveFaceExtrudeDistance({
      floorZ:           this._floorZOf(solid),
      belowGradeIntent: solid.belowGradeIntent === true,
      faceStartZs:      savedLocalFaceCorners.map(l => toWorld(l).z),
      normalZ:          localNormal.clone().applyQuaternion(solid.orientation).z,
      requested,
    })
    this.restoreFaceExtrude(solid, face, savedLocalFaceCorners, localNormal, applied)
    return applied
  }

  /**
   * Writes a face extrusion WITHOUT consulting the policy — restoration only:
   * cancel (distance 0), undo (0) and redo (a distance that already passed
   * `applyPreviewFaceExtrude`). Re-clamping a restoration would make undo
   * asymmetric (the same reason MoveCommand restores corners verbatim).
   * @param {Solid} solid
   * @param {import('../graph/Face.js').Face} face
   * @param {Vector3[]} savedLocalFaceCorners
   * @param {Vector3}   localNormal
   * @param {number}    dist
   */
  restoreFaceExtrude(solid, face, savedLocalFaceCorners, localNormal, dist) {
    solid.extrudeFace(face, savedLocalFaceCorners, localNormal, dist)
    solid.meshView?.updateGeometry(solid.corners)
    solid.meshView?.updateBoxHelper()
    this.invalidateWorldPose(solid.id)
  }

  /**
   * The sketch-extrude height the floor allows (ADR-169). A sketch lies on the
   * ground plane (`buildCuboidFromRect` builds from Z=0) and becomes a Solid.
   * Since ADR-170 S2 the floor comes from belonging, and the Solid a sketch
   * becomes belongs to nothing yet (the proposal to belong is S3), so it has no
   * floor and a downward extrusion is not stopped — the same as grabbing any
   * thing that belongs to nothing below Z = 0 with the assist off. The question
   * is still asked here, through the one decision, so that the day a sketch is
   * born into a zone the floor applies without a second rule. Preview and
   * confirm both read this, so what is drawn is what is made.
   * @param {number} requested  signed height the gesture / input asks for
   * @returns {number}
   */
  allowedProfileHeight(requested) {
    return resolveFaceExtrudeDistance({
      floorZ:      null,   // a sketch-born Solid belongs to nothing (ADR-170 D4)
      faceStartZs: [0],
      normalZ:     1,
      requested,
    })
  }

  /**
   * Moves a single endpoint of a MeasureLine to an absolute world position
   * during a live 1D endpoint-drag preview. Updates the mesh view in the same call.
   * Owns the entity mutation so EndpointDragState stays pure input-computation.
   * @param {import('../domain/MeasureLine.js').MeasureLine} obj
   * @param {number} endpointIndex  0 or 1
   * @param {import('three').Vector3} worldPoint  target world-space position
   */
  applyPreviewEndpointMove(obj, endpointIndex, worldPoint) {
    if (!(obj instanceof MeasureLine)) return
    obj.vertices[endpointIndex].position.copy(worldPoint)
    obj.meshView?.update(obj.p1, obj.p2)
  }

  /**
   * Extrudes a Profile into a Solid and replaces it in the scene.
   * The Profile entity is discarded; the returned Solid reuses the same id,
   * name, and MeshView so the Outliner requires no update.
   * No-ops if the id does not refer to a Profile.
   * @param {string} id
   * @param {number} height  signed extrusion height in world Z units
   * @returns {import('../domain/Solid.js').Solid|null}
   */
  extrudeProfile(id, height) {
    const profile = this._model.getObject(id)
    if (!(profile instanceof Profile)) return null
    const solid = profile.extrude(this.allowedProfileHeight(height))
    this._syncIdentityVisuals(solid)
    this._model.removeObject(id)
    this._model.addObject(solid)
    this.emit('objectRemoved', id, profile)
    this.emit('objectAdded', solid)
    // Body frame: Origin CF always exists at Solid centroid (ADR-037)
    this.createCoordinateFrame(solid.id, ORIGIN_FRAME_NAME, null)
    // The row was taken out and put back, and lost its mark on the way (Issue 609).
    if (this._model.activeId === id) this.emit('activeChanged', id)
    return solid
  }

  /**
   * Removes the cached world pose for an entity, forcing recomputation on the
   * next animation frame.  Call after directly mutating a CoordinateFrame's
   * position/rotation without going through move() or rotate() (e.g. undo/redo).
   * @param {string} id
   */
  invalidateWorldPose(id) {
    this._worldPoseCache.delete(id)
  }

  /**
   * Removes an entity from the model WITHOUT disposing its meshView.
   * Used by undo/redo to detach an entity while keeping it alive for re-insertion.
   * Emits: 'objectRemoved'
   * @param {string} id
   */
  detachObject(id) {
    const obj = this._model.getObject(id)
    if (!obj) return
    this._model.removeObject(id)
    this._worldPoseCache.delete(id)
    this.emit('objectRemoved', id, obj)
  }

  /**
   * Re-inserts a previously detached entity into the model.
   * Does NOT re-add children — caller is responsible for re-inserting children if needed.
   * Emits: 'objectAdded'
   *
   * Re-composes the entity's visibility on the way back in (ADR-096). While
   * detached, the composition could not reach it — `applyEntityVisibility()`
   * resolves through `getObject()` — so its mesh view is wherever the detaching
   * command left it. The `explicit` axis survived the round trip (it is keyed by
   * the entity, and undo/redo hands back the same instance), so an entity the
   * user had explicitly shown comes back shown instead of quietly returning at
   * its kind's default.
   *
   * @param {object} entity  A domain entity (Solid, Profile, etc.)
   */
  reattachObject(entity) {
    this._model.addObject(entity)
    this.emit('objectAdded', entity)
    this.applyEntityVisibility(entity.id)
  }

  /**
   * Declare (or clear) a Solid as a node of the material flow — **the one entry**
   * that writes a Solid's `flowNode` (ADR-181 S1, 原則 #1). A Solid the DOCUMENT
   * knows is declared there instead (`ContextController.declareFlowNode`) and
   * reaches the scene through the compiler — the ADR-129 split, as for transfers.
   * Emits `flowNodeChanged`.
   *
   * @param {string} solidId
   * @param {{kind?: string, arrangement?: string, moving?: boolean}|null} flowNode  null = not a node
   * @returns {boolean} whether it was written (false: not a Solid)
   * @throws when the value is malformed (an unknown word) — with the reason
   */
  setFlowNode(solidId, flowNode) {
    const solid = this._model.objects.get(solidId)
    if (!(solid instanceof Solid)) return false
    const next = normalizeFlowNode(flowNode)
    if (JSON.stringify(solid.flowNode ?? null) === JSON.stringify(next)) return true
    solid.flowNode = next
    this.emit('flowNodeChanged', solidId, next)
    return true
  }

  /**
   * THE writer of a Solid's cavity (ADR-155 D2, 原則 #4): validates it against the
   * body's outer size and hands the shell to the view, so the drawn tray and the
   * obstacles `core/` receives come from one declaration. A declaration
   * `hollowBodyGap` rejects is NOT applied and is reported (原則 #11) — the body
   * stays solid rather than drawing walls of thickness zero.
   * @param {Solid} solid
   * @param {{x:number,y:number,z:number}|null} inner  mm, body frame; null clears
   * @returns {string|null} the reason it was refused, or null when applied
   */
  setInnerDimensions(solid, inner) {
    if (!inner) {
      solid.innerDimensions = null
      solid.meshView?.setShell?.(null)
      return null
    }
    const outer = sizeOfCorners(solid.localCorners)
    const gap = hollowBodyGap(outer, inner)
    if (gap) {
      console.warn(`SceneService.setInnerDimensions: "${solid.name}" stays solid — ${gap}`)
      this.emit('innerDimensionsRejected', solid.id, gap, solid.name)
      return gap
    }
    solid.innerDimensions = { x: inner.x, y: inner.y, z: inner.z }
    solid.meshView?.setShell?.({ outer, inner: solid.innerDimensions })
    return null
  }

  /**
   * THE writer of what is drawn over a Solid's box (ADR-264). A name this version does not know is
   * kept and drawn as the box, so a file from a newer one loses nothing here.
   * @param {Solid} solid @param {string|null} look
   */
  setLook(solid, look) {
    solid.look = look
    solid.meshView?.setLook?.(look)
  }

  /**
   * Duplicates a Solid, giving it new ids and a slight XY offset.
   * No-ops if id is unknown or refers to a non-Solid.
   * Emits: 'objectAdded'
   * @param {string} id
   * @returns {import('../domain/Solid.js').Solid|null}
   */
  duplicateSolid(id) {
    const src = this._model.getObject(id)
    if (!(src instanceof Solid)) return null

    const idx    = this._model.objects.size
    const newId   = `obj_${idx}_${Date.now()}`
    const newName = `${src.name}.copy`

    const offset = 0.5
    const vertices = src.vertices.map((v, i) => {
      const pos = v.position.clone()
      pos.x += offset
      pos.y += offset
      return new Vertex(`${newId}_v${i}`, pos)
    })

    const solid = new Solid(newId, newName, vertices, this._newMeshView())
    // A copy of a tray is a tray (ADR-155 D2) — the cavity is part of the body.
    if (src.innerDimensions) this.setInnerDimensions(solid, src.innerDimensions)
    if (src.look) this.setLook(solid, src.look)
    // A copy of a pallet is a pallet (ADR-181 S1) — what the thing is travels with it.
    solid.flowNode = src.flowNode ?? null
    solid.meshView.updateGeometry(solid.corners)
    this._syncIdentityVisuals(solid)
    this._model.addObject(solid)
    this.emit('objectAdded', solid)
    // Body frame: Origin CF always exists at Solid centroid (ADR-037)
    this.createCoordinateFrame(solid.id, ORIGIN_FRAME_NAME, null)
    return solid
  }

  /**
   * Creates a thin-client ImportedMesh entity + ImportedMeshView and registers
   * it in the scene. Used by _applyGeometryUpdate when the server references an
   * object that does not yet exist locally.
   *
   * Emits: 'objectAdded'
   * @param {string} id    object id (matches the server-side objectId)
   * @param {string} name  display name
   * @returns {import('../domain/ImportedMesh.js').ImportedMesh}
   */
  createImportedMesh(id, name) {
    const meshView = this._newImportedMeshView()
    const entity   = new ImportedMesh(id, name, meshView)
    this._syncIdentityVisuals(entity)
    this._model.addObject(entity)
    this.emit('objectAdded', entity)
    return entity
  }

  /**
   * Adds the shape read from a file as one ImportedMesh (ADR-217). Undo goes through
   * `AddImportedMeshCommand`.
   *
   * Emits: 'objectAdded'
   * @param {string} name  wished for; numbered when taken
   * @param {{positions: Float32Array, normals: Float32Array|null, indices: Uint32Array}} mesh  world axes, mm
   * @param {import('../domain/stepImport.js').StepOriginal|null} [original]  the file it was read from
   * @returns {import('../domain/ImportedMesh.js').ImportedMesh}
   */
  addImportedShape(name, { positions, normals, indices }, original = null) {
    const id     = `imp_${this._model.objects.size}_${Date.now()}`
    const entity = new ImportedMesh(id, this._nextEntityName(name), this._newImportedMeshView())
    entity.original = original
    entity.meshView.updateGeometryBuffers(positions, normals, indices)
    entity.initCorners(entity.meshView.getInitialCorners8())
    entity.setMesh(positions, indices)
    this._syncIdentityVisuals(entity)
    this._model.addObject(entity)
    this.emit('objectAdded', entity)
    return entity
  }

  /**
   * Creates a MeasureLine entity + MeasureLineView and registers it in the scene.
   *
   * @param {THREE.Vector3} p1         start of the line (world space)
   * @param {THREE.Vector3} p2         end of the line (world space); where a ref
   *   in `measures` says otherwise, the ref wins
   * @param {THREE.Camera}  camera     used by MeasureLineView for label projection
   * @param {THREE.WebGLRenderer} renderer  used for canvas bounds
   * @param {HTMLElement}   container  DOM element for the HTML label
   * @param {import('../domain/measurement.js').Measures} [measures]
   *   What it measures. Default: the distance of two points that follow nothing.
   * @returns {import('../domain/MeasureLine.js').MeasureLine}
   */
  createMeasureLine(p1, p2, camera, renderer, container, measures = { kind: MEASURE_KIND.DISTANCE, from: null, to: null }) {
    const idx  = this._model.objects.size
    const id   = `ml_${idx}_${Date.now()}`
    const name = `Measure.${String(idx).padStart(3, '0')}`

    // Build Vertex + Edge graph before constructing the entity (ADR-021)
    const v0 = new Vertex(`${id}_v0`, p1.clone())
    const v1 = new Vertex(`${id}_v1`, p2.clone())
    const e0 = new Edge(`${id}_e0`, v0, v1)

    const meshView = new MeasureLineView(this._threeScene, container, camera, renderer, measures.kind === MEASURE_KIND.DISTANCE)
    const entity   = new MeasureLine(id, name, [v0, v1], [e0], meshView, Object.freeze(measures))
    this._readMeasurementInto(entity)
    this._model.addObject(entity)
    this.emit('objectAdded', entity)
    return entity
  }

  /**
   * Creates a CoordinateFrame entity attached to the given parent object.
   *
   * The frame is positioned at the parent's centroid on creation.  Subsequent
   * position updates are performed by the AppController animation loop so the
   * frame tracks the parent even when it is grabbed/moved.
   *
   * Phase B (ADR-019): CoordinateFrame parents are allowed, enabling nested
   * frame hierarchies (frame→frame chains).  MeasureLine and ImportedMesh
   * are not valid parents (no spatial centroid suitable for a child frame).
   *
   * No-ops (returns null) if parentObjectId is unknown or refers to a
   * MeasureLine or ImportedMesh.
   *
   * Emits: 'objectAdded'
   * @param {string} parentObjectId
   * @returns {CoordinateFrame|null}
   */
  /**
   * @param {string} parentObjectId
   * @param {string|null} [overrideName]
   * @param {import('three').Vector3|null} [placedWorldPos]  If given, sets translation so the
   *   frame's world position equals this point (pick-sub-mode placement, ADR-034 §6).
   *   When null the frame starts at the parent centroid (translation = 0,0,0).
   */
  createCoordinateFrame(parentObjectId, overrideName = null, placedWorldPos = null) {
    const parent = this._model.getObject(parentObjectId)
    if (!parent || parent instanceof MeasureLine || parent instanceof ImportedMesh) return null

    const idx  = this._model.objects.size
    const id   = `frame_${idx}_${Date.now()}`
    const name = overrideName ?? this._nextEntityName('Frame')

    const { camera, renderer, container } = this._viewContext
    const meshView = new CoordinateFrameView(this._threeScene, camera ?? null, renderer ?? null, container ?? null)
    meshView.setLabelText(name)
    const frame    = new CoordinateFrame(id, name, parentObjectId, meshView)
    // Assign provenance from current role (ADR-034 §8.1, §8.2)
    frame.declaredBy = RoleService.getRole()

    // Compute parent centroid (world space) — used for both default placement and
    // computing the translation offset when placedWorldPos is given.
    // CoordinateFrame exposes `localOffset` (LocalVector3), NOT `corners`.
    // When the parent is a CoordinateFrame, use the world pose cache instead
    // (mirrors _updateWorldPoses logic, PHILOSOPHY #21 Phase 3, CODE_CONTRACTS architecture.md).
    /** @type {import('../types/spatial.js').WorldVector3|null} */
    let parentWorldPos = null
    if (parent instanceof CoordinateFrame) {
      const cached = this._worldPoseCache.get(parent.id)
      if (cached) parentWorldPos = /** @type {any} */ (cached.position.clone())
    } else {
      const corners = parent.corners
      if (corners.length > 0) {
        const centroid = new Vector3()
        for (const c of corners) centroid.add(c)
        centroid.divideScalar(corners.length)
        parentWorldPos = /** @type {any} */ (centroid)
      }
    }

    // Convert placed world position to parent-local translation (ROS TF style).
    // localTranslation = parentWorldQuat^-1 * (worldPos - parentWorldPos)
    if (placedWorldPos && parentWorldPos) {
      const parentWorldQuat = parent instanceof CoordinateFrame
        ? (this._worldPoseCache.get(parent.id)?.quaternion ?? new Quaternion())
        : parent.orientation
      const worldOffset = placedWorldPos.clone().sub(parentWorldPos)
      frame.translation.copy(worldOffset.applyQuaternion(parentWorldQuat.clone().conjugate()))
    }

    const initialWorldPos = placedWorldPos ?? parentWorldPos
    if (initialWorldPos) {
      // Cache stores world pose; initial rotation = parent's world rotation (frame.rotation = identity)
      const parentWorldQuat = parent instanceof CoordinateFrame
        ? (this._worldPoseCache.get(parent.id)?.quaternion?.clone() ?? new Quaternion())
        : parent.orientation.clone()
      this._worldPoseCache.set(frame.id, { position: initialWorldPos.clone(), quaternion: parentWorldQuat })
      meshView.updatePosition(initialWorldPos)
      meshView.updateRotation(parentWorldQuat)
    }

    this._model.addObject(frame)
    this.emit('objectAdded', frame)
    return frame
  }

  /**
   * Creates a world-parented (root) CoordinateFrame (ADR-084 §2).
   *
   * Unlike createCoordinateFrame(), this frame has NO parent (parentId = null):
   * its `translation` / `rotation` ARE its world pose, resolved directly by
   * _updateWorldPoses() (the parentless branch). Used for the robot_base frame —
   * the world-parented root whose world geometry is the single source of truth
   * grasp-search declares against (§1.1). (tcp is seeded as robot_base's TF child
   * via createCoordinateFrame — ADR-085.) Silent auto-naming per ADR-073.
   *
   * @param {string} name
   * @param {{position?: {x:number,y:number,z:number}, rotation?: {x:number,y:number,z:number,w:number}}} [pose]
   * @returns {CoordinateFrame}
   */
  createWorldFrame(name, pose = {}) {
    const idx = this._model.objects.size
    const id  = `frame_${idx}_${Date.now()}`

    const { camera, renderer, container } = this._viewContext
    const meshView = new CoordinateFrameView(this._threeScene, camera ?? null, renderer ?? null, container ?? null)
    meshView.setLabelText(name)
    const frame = new CoordinateFrame(id, name, null, meshView)
    frame.declaredBy = RoleService.getRole()

    const p = pose.position ?? { x: 0, y: 0, z: 0 }
    const r = pose.rotation ?? { x: 0, y: 0, z: 0, w: 1 }
    frame.translation.set(p.x, p.y, p.z)
    frame.rotation.set(r.x, r.y, r.z, r.w)

    // Seed the world-pose cache + view so the frame is placed before the next
    // animation frame (mirrors createCoordinateFrame; _updateWorldPoses keeps it fresh).
    this._worldPoseCache.set(frame.id, {
      position:   frame.translation.clone(),
      quaternion: frame.rotation.clone(),
    })
    meshView.updatePosition(frame.translation)
    meshView.updateRotation(frame.rotation)

    this._model.addObject(frame)
    this.emit('objectAdded', frame)
    return frame
  }

  /**
   * The scene's robot roster (ADR-090) — resolved through the single resolution
   * point in `domain/robotFrames.js`, never re-derived here (§1.1). Cardinality
   * 0 / 1 / N are all legal states; callers gate on them explicitly.
   *
   * @returns {import('../domain/robotFrames.js').Robot[]}
   */
  getRobots() {
    return resolveRobots(this._model.objects.values())
  }

  /**
   * Scene-entry maintenance for robot frames (ADR-090 Decision 2, revising
   * ADR-084 §2's "repair to one robot at every entry").
   *
   * Two jobs, deliberately separated:
   *
   *  • **upgrade** (always) — a scene written before ADR-090 identifies its robot
   *    by the magic name only, and a scene written before ADR-085 stores `tcp` as
   *    a world-parented sibling. Stamp the declared roles and re-home the tcp so
   *    the legacy name path is a one-time ramp, not the steady state.
   *
   *  • ~~**seed**~~ — **RETIRED (ADR-132 D5).** `ensureRobotFrames({seed:true})`
   *    used to create one robot when the scene had none, and only the fresh-boot
   *    scene passed it. ADR-090 had already made zero robots a first-class state
   *    for every OTHER entry; boot was the last place that still disagreed, and it
   *    disagreed invisibly — the seeded arm's declared visibility default was
   *    `false` at the time (ADR-096 §Decision 3, "an arm standing alone reads as
   *    clutter"), so the boot scene held **cardinality 1 while presenting
   *    cardinality 0**. A user who cannot see it cannot distinguish it from the
   *    robot not being there, and an entity nobody can find is worth less than
   *    one that was never created (原則 #31 — the 0 that is really a 1). The
   *    Add ▸ Robot path creates a robot the user can actually see, because they
   *    asked for it. (This retirement is *why* `VISIBILITY_ENTRY.SEED` no longer
   *    means "boot" by the time ADR-142 revisits its default — see below.)
   *
   * The option is REMOVED rather than defaulted to false: a retired shape left in
   * the signature goes green forever (ADR-103 — `DS_PENDING` sat in an enum for
   * three releases after it was abolished), and `RobotRosterAuthority.test.js`
   * now counts that it is gone rather than counting who passes it.
   *
   * The frames are ordinary serialized entities (§1.1): they ride Scene ⇄ Layout
   * DSL round-trip (ADR-055) and .ctx.json like any other CoordinateFrame.
   */
  ensureRobotFrames() {
    this._upgradeLegacyRobotFrames()
  }

  /**
   * The live scene as a Layout DSL — ADR-055's φ⁻¹ wired to a consumer (ADR-132 D1).
   *
   * `decompileLayout` has existed since ADR-055 with **no production caller**: the
   * inverse was built, its fixpoint law was tested, and nothing ever asked it a
   * question. Grasp search is that question — "what bodies are on the screen right
   * now" — and the answer has to be the live scene, because that is already where
   * the request's OTHER subject (the robot's base / tcp pose) comes from.
   *
   * Recovers the What/How geometry layer only. `graspFeature` and everything else
   * documentary is NOT here and must not be invented here — the join happens at the
   * one resolution point (`domain/searchGeometry.js`), which is also the only place
   * that knows a document exists.
   *
   * @returns {{dsl: object, warnings: {id:string,type:string,reason:string}[]}}
   */
  decompileToLayoutDsl() {
    return decompileLayout(this.snapshotJson())
  }

  /**
   * The live scene serialized (SceneSerializer v1.3) — what `importFromJson`
   * reads back with the same ids. ADR-159's adoption plans from it and its undo
   * restores it.
   * @returns {object}
   */
  snapshotJson() {
    return serializeScene(this._model)
  }

  /**
   * One-time migration of pre-ADR-090 / pre-ADR-085 / pre-ADR-151 robot frames:
   * stamp the declared `robotRole` onto the frames the legacy name path resolves,
   * re-home a world-parented `tcp` under its base, and replace a base-relative
   * tcp transform with the tool mount.
   *
   * The ADR-151 step: before it, a tcp's stored transform was `robot_base → tcp`
   * — the rest-pose forward kinematics baked in as an edge (a derived value
   * stored as a fact). It is NOT converted: it never decided anything (`core/`
   * reads `tcpOrientation` only for an arm with no declared kinematics, and every
   * shipped arm declares them), and converting an arbitrary base-relative value
   * would manufacture an offset/rotated mount nobody declared. It is replaced by
   * `DEFAULT_TOOL_MOUNT` — the entity, its id, its name and every relation
   * pointing at it survive — and the count is announced (`robotTcpMountReset`),
   * never silent (原則 #11).
   *
   * Resolution comes from `getRobots()` — which understands both the declared
   * role and the legacy names — so this method never asks "is this robot_base?"
   * itself (§1.1: the identity rule has one owner).
   */
  /**
   * Declare (or clear) what a robot grasps with — **the one entry** that writes a
   * tcp's `hand` (ADR-152 D3, 原則 #1). The grasp panel, undo/redo and nothing else
   * go through here; the arm's drawn tool re-reads it on the next sync and the
   * grasp panel's roster is re-published from `tcpHandChanged`.
   *
   * Refuses anything that is not a flange-mounted robot tcp (returns false): a
   * hand on an ordinary frame would be a declaration nothing reads.
   * `hand === null` clears it back to UNDECLARED — not to a default.
   *
   * @param {string} frameId
   * @param {object|null} hand  mm, the `robotHand` shape (validated by readers, stored as given)
   * @returns {boolean} whether it was written
   */
  setTcpHand(frameId, hand) {
    const frame = this._model.objects.get(frameId)
    if (!isFlangeMountedTcp(frame)) return false
    frame.hand = hand == null ? null : JSON.parse(JSON.stringify(hand))
    this.emit('tcpHandChanged', frameId)
    return true
  }

  /**
   * Declare (or clear) WHICH ARM a robot is — **the one entry** that writes a
   * base's `robotModel` after it exists (ADR-179 D1, 原則 #1). The arm's panel and
   * undo/redo go through here; the drawn chain, the tcp's flange and the grasp
   * panel's roster re-read from `robotModelChanged`.
   *
   * Refuses anything that is not a robot base (returns false) and throws for an
   * id outside the catalog. `modelId === null` makes the model UNDECLARED again.
   *
   * @param {string} frameId
   * @param {string|null} modelId
   * @returns {boolean} whether it was written
   */
  setRobotModel(frameId, modelId) {
    const frame = this._model.objects.get(frameId)
    if (!(frame instanceof CoordinateFrame) || !isRobotBaseFrame(frame)) return false
    if (modelId !== null) robotModelById(modelId)
    if ((frame.robotModel ?? null) === modelId) return true
    frame.robotModel = modelId
    this.emit('robotModelChanged', frameId, modelId)
    return true
  }

  /**
   * Declare a robot's transfers — what it moves, from where to where — **the one
   * entry** that writes a base's `transfers` (ADR-178 S2, 原則 #1). The arm's
   * panel and undo/redo go through here; the robot roster re-publishes from
   * `robotTransfersChanged`.
   *
   * Refuses anything that is neither a robot base nor a person (returns false). Throws, with the
   * reason, for a malformed list (`assertTransfers`) or for an end on the scene
   * that cannot be one (a robot frame, or something that moves with this robot —
   * `transferEndpointRefusal`). An end that names nothing on the scene is NOT
   * refused: undo may restore a transfer whose end was deleted since, and it
   * reads as broken. `[]` / null = none declared.
   *
   * @param {string} frameId  the robot base
   * @param {Array<{from: string, to: string, task?: string|null}>|null} transfers  ends are scene ids
   * @returns {boolean} whether it was written
   */
  setRobotTransfers(frameId, transfers) {
    const frame = this._model.objects.get(frameId)
    if (!(frame instanceof CoordinateFrame) || !carriesThings(frame)) return false
    const next = normalizeTransfers(transfers ?? [])
    assertTransferEndpoints(next, { baseFrame: frame }, this._model.objects.values())
    const value = next.length > 0 ? next : null
    if (JSON.stringify(frame.transfers ?? null) === JSON.stringify(value)) return true
    frame.transfers = value
    this.emit('robotTransfersChanged', frameId, value)
    return true
  }

  /**
   * Declare (or clear) a frame as a vision camera — **the one entry** that writes
   * a frame's `camera` (ADR-164 D3, 原則 #1). The camera's panel, undo/redo and
   * the Add menu go through here; the grasp panel's camera roster is
   * re-published from `frameCameraChanged`, and the frame's view redraws its
   * frustum from the same event.
   *
   * Refuses a robot frame (a base or tcp is the arm's; a wrist camera is its own
   * frame under the tcp). `camera === null` makes the frame an ordinary frame
   * again — the camera stops existing, it is not reset to a default.
   *
   * @param {string} frameId
   * @param {object|null} camera  `{ fovHalfAngles? }`, stored as given (validated by readers)
   * @returns {boolean} whether it was written
   */
  setFrameCamera(frameId, camera) {
    const frame = this._model.objects.get(frameId)
    if (!(frame instanceof CoordinateFrame)) return false
    if (isRobotBaseFrame(frame) || isRobotTcpFrame(frame)) return false
    const becameCamera = !isCameraFrame(frame) && camera != null
    frame.camera = camera == null ? null : JSON.parse(JSON.stringify(camera))
    _syncCameraFrustum(frame)
    this.emit('frameCameraChanged', frameId)
    // A frame the user just declared a camera takes the CAMERA kind's declared
    // default (shown — a camera you cannot see is a judgement you cannot check),
    // exactly as Add ▸ Camera does. Clearing it leaves the eye as the user set it.
    if (becameCamera) this.declareExplicitVisible(frame, VISIBILITY_ENTRY.USER_ADDED)
    else this.applyEntityVisibility(frameId)
    return true
  }

  /**
   * Put a WORLD-PARENTED camera at a world pose (ADR-164 D3 — "copy the current
   * view"). Refuses anything else: a parented camera's stored pose is local to
   * its parent, and composing the inverse through a robot flange is not done
   * here — the caller says so instead of writing a wrong pose (原則 #11).
   *
   * @param {string} frameId
   * @param {{position: {x:number,y:number,z:number}, rotation: {x:number,y:number,z:number,w:number}}} pose  world, mm
   * @returns {boolean} whether it was written
   */
  setCameraWorldPose(frameId, pose) {
    const frame = this._model.objects.get(frameId)
    if (!isCameraFrame(frame) || frame.parentId != null) return false
    const p = pose?.position, r = pose?.rotation
    if (!p || !r) return false
    frame.translation.set(p.x, p.y, p.z)
    frame.rotation.set(r.x, r.y, r.z, r.w)
    frame.meshView.updatePosition(frame.translation)
    frame.meshView.updateRotation(frame.rotation)
    this._updateWorldPoses()
    this.emit('frameCameraChanged', frameId)
    return true
  }

  /**
   * Adds one vision camera (ADR-164 D3): a world-parented frame at the overhead
   * seed pose, carrying the DECLARED default field of view. The single way a
   * camera comes into existence from the menu (原則 #1); visible because the
   * user just asked for it (原則 #11).
   *
   * @returns {CoordinateFrame} the camera frame
   */
  addCamera() {
    const objects  = [...this._model.objects.values()]
    const existing = resolveCameras(objects).length
    const frame = this.createWorldFrame(nextCameraName(objects), cameraSeedPose(existing))
    frame.camera = { ...DEFAULT_CAMERA_DECLARATION }
    _syncCameraFrustum(frame)
    this.emit('frameCameraChanged', frame.id)
    this.declareExplicitVisible(frame, VISIBILITY_ENTRY.USER_ADDED)
    return frame
  }

  /** Adds a hub on the ground, for things to change hands at (ADR-250 D2). @param {string} [nearId] @returns {AnnotatedPoint} */
  addHub(nearId = undefined, viewContext = {}) {
    const count = [...this._model.objects.values()].filter(o => o instanceof AnnotatedPoint).length
    const { x, y } = hubSeedPoint(nearId ? this.entityWorldPosition(nearId) : null, count), at = new Vector3(x, y, 0)
    at.z = this.highestSurfaceZAt([at])
    const hub = this.createAnnotatedPoint(at, this.nextEntityName('Hub'), viewContext)
    this.setPlaceType(hub.id, 'Hub')
    return hub
  }

  /** Adds a person: a standpoint in the cell, who may say what they move (ADR-248 D3). @returns {CoordinateFrame} */
  addPerson() {
    const objects = [...this._model.objects.values()]
    const frame = this.createWorldFrame(nextPersonName(objects), personSeedPose(objects.filter(isViewerFrame).length))
    frame.frameRole = FRAME_ROLE.VIEWER
    this.declareExplicitVisible(frame, VISIBILITY_ENTRY.USER_ADDED)
    return frame
  }

  _upgradeLegacyRobotFrames() {
    let reset = 0
    for (const robot of this.getRobots()) {
      const base = robot.baseFrame
      const tcp  = robot.tcpFrame
      this._setRobotRole(base, ROBOT_ROLE.BASE)
      if (!tcp) continue
      this._setRobotRole(tcp, ROBOT_ROLE.TCP)
      if (!isLegacyBaseRelativeTcp(tcp)) continue
      // Legacy scene (tcp saved as a world-parented frame before the TF-tree
      // revision, ADR-085): re-home it under its base through the one re-parent
      // entry, so `frameReparented` reaches the Outliner (原則 #1/#18). Its pose
      // is replaced just below, so the world pose reparentFrame preserves does
      // not matter — and it must run BEFORE `mountedOn` is set, after which
      // re-parenting a tcp is refused.
      if (tcp.parentId === null && tcp.id !== base.id) this.reparentFrame(tcp.id, base.id)
      tcp.mountedOn = TCP_MOUNTED_ON.FLANGE
      tcp.translation.set(DEFAULT_TOOL_MOUNT.translation.x, DEFAULT_TOOL_MOUNT.translation.y, DEFAULT_TOOL_MOUNT.translation.z)
      tcp.rotation.set(DEFAULT_TOOL_MOUNT.rotation.x, DEFAULT_TOOL_MOUNT.rotation.y, DEFAULT_TOOL_MOUNT.rotation.z, DEFAULT_TOOL_MOUNT.rotation.w)
      this._announceTcpAxisOf(tcp)
      reset++
    }
    if (reset > 0) this.emit('robotTcpMountReset', reset)
    return reset
  }

  /**
   * Adds one robot to the scene: a world-parented base frame + its tcp child,
   * both carrying their declared `robotRole` (ADR-090 Decision 1). The single
   * authoritative way a robot comes into existence (原則 #1) — the boot seed, the
   * Add menu and undo/redo all go through here.
   *
   * The base lands at the ADR-083 default pose, offset per robot already present
   * so a second arm does not spawn inside the first. The tcp is a CHILD of the
   * base in the scene (that pairs it with its robot) and stores the TOOL MOUNT
   * (`tool0 → tcp`, ADR-151): `_updateWorldPoses` composes it through the flange
   * at rest, so the tool point defaults to the tip of the drawn tool, not the
   * flange (the pre-ADR-151 seed stood 150 mm short) and not the base.
   *
   * Every robot born here is `userAdded` and therefore VISIBLE (ADR-096
   * §Decision 3): a gesture that produces nothing visible is the worst failure
   * (原則 #11). The `entry` parameter this method used to take is gone with the
   * boot seed (ADR-132 D5) — it existed solely so the seed could ask for a HIDDEN
   * robot, and a scene that holds an entity nobody can see is holding cardinality
   * 1 while showing cardinality 0.
   *
   * `VISIBILITY_ENTRY.SEED` itself stays alive and still means what it meant: it
   * is the entry `_explicitVisibleOf` assumes for a robot that arrived inside a
   * LOADED scene (import / template). It used to default to hidden on the
   * theory that those frames are furniture of someone else's cell rather than
   * something the user just asked for — but ADR-142 points out that loading
   * THAT scene, with THAT robot in it, is itself something the user just asked
   * for, so `ROBOT_BASE_SEEDED`'s declared default is `true` too now
   * (`VisibilityAxes.EXPLICIT_DEFAULTS`). The entry split survives for the day
   * a reason to diverge the two defaults again shows up.
   *
   * @param {string|null} [modelId]  which arm it is (ADR-179 D1) — a catalog id,
   *   written as the base's declaration. Omitted = UNDECLARED, never a default
   *   chosen here (ADR-179 D2/D7): the caller that knows which arm was asked
   *   for says so.
   * @returns {import('../domain/robotFrames.js').Robot} the added robot
   */
  addRobot(modelId = null) {
    if (modelId !== null) robotModelById(modelId)   // refuse an unknown arm before anything is created
    const existing = this.getRobots().length
    const objects  = [...this._model.objects.values()]

    const base = this.createWorldFrame(nextRobotBaseName(objects), robotBaseSeedPose(existing))
    this._setRobotRole(base, ROBOT_ROLE.BASE)
    base.robotModel = modelId
    // Declared AFTER the role is stamped: the role is what makes this a robot
    // base rather than an ordinary frame, and the kind decides the default.
    this.declareExplicitVisible(base, VISIBILITY_ENTRY.USER_ADDED)

    const tcp = this.createCoordinateFrame(base.id, nextRobotTcpName(objects), null)
    if (tcp) {
      this._setRobotRole(tcp, ROBOT_ROLE.TCP)
      // The tcp is the robot/gripper interface: its transform is the TOOL MOUNT
      // (`tool0 → tcp`), measured from the flange (ADR-151).
      tcp.mountedOn = TCP_MOUNTED_ON.FLANGE
      const m = DEFAULT_TOOL_MOUNT
      tcp.translation.set(m.translation.x, m.translation.y, m.translation.z)
      tcp.rotation.set(m.rotation.x, m.rotation.y, m.rotation.z, m.rotation.w)
      // …and it carries a hand (ADR-152 D3): a DECLARED default in numbers (mm),
      // agreeing with the default mount — so a new robot's drawn gripper is the
      // gripper the search judges. A deep copy: the default table is frozen.
      tcp.hand = JSON.parse(JSON.stringify(DEFAULT_HAND_BY_KIND[GRIPPER_KIND.PARALLEL_JAW]))
      this.applyEntityVisibility(tcp.id)
      // Its row seeded at `objectAdded`, before the mount existed — as an
      // ordinary frame. Announce the derived axis (the ADR-132 shape again).
      this._announceTcpAxisOf(tcp)
    }

    return new Robot(base, tcp ?? null)
  }

  /**
   * The single writer of a frame's declared robot role (原則 #4), announcing the
   * change so the views that show it (the Outliner row's tooltip) and the read
   * models that derive from it (the roster the robot rows and the grasp panel read) update through events
   * rather than polling (原則 #5/#18 — emit the event, then swap). Idempotent: an
   * unchanged role emits nothing.
   *
   * @param {CoordinateFrame} frame
   * @param {'base'|'tcp'|null} role
   */
  _setRobotRole(frame, role) {
    if (!frame || frame.robotRole === role) return
    frame.robotRole = role
    this.emit('robotRoleChanged', frame.id, role)
  }

  // ── Visibility: two axes, one composition (ADR-096) ───────────────────────

  /**
   * The `explicit` axis of an entity — "the user asked for this to always be
   * shown". Falls back to the DECLARED default for the entity's kind when
   * nobody has said anything yet (`VisibilityAxes.EXPLICIT_DEFAULTS`); the
   * fallback throws rather than inventing a value for an unlisted kind.
   *
   * This is the accessor the Outliner row and the robot skeleton read, so both
   * show the axis rather than a copy of it that can drift (原則 #23 — the
   * accessor owns freshness; ADR-096 §G1 — the row never lies).
   *
   * @param {string} id
   * @returns {boolean}
   */
  isExplicitVisible(id) {
    const obj = this._model.getObject(id)
    return obj ? this._explicitVisibleOf(obj) : false
  }

  /**
   * Writes the `explicit` axis and re-composes. The eye's only route
   * (AppController._setObjectVisible → here), and the only writer of that axis
   * apart from `declareExplicitVisible()` at birth.
   *
   * Always writes, so a toggle always moves the axis: the old path sent
   * "hide" to something already hidden and the user saw nothing happen
   * (原則 #11 / ADR-096 §G2).
   *
   * @param {string} id
   * @param {boolean} visible
   */
  setExplicitVisible(id, visible) {
    const obj = this._model.getObject(id)
    if (!obj) return
    this._explicitVisible.set(obj, visible)
    this.applyEntityVisibility(id)
    // A robot's tcp derives its axis from the base (ADR-151): announce the
    // derived change so the tcp row follows the arm rather than a snapshot.
    this._announceTcpAxisOf(obj)
  }

  /**
   * Emit `explicitVisibilityChanged` for every flange-mounted tcp whose derived
   * axis reads through `frame` — the frame itself if it is one, else its tcp
   * children. The obligation belongs to the write that changes the answer
   * (原則 #32), not to whoever remembers to refresh the row.
   * @param {object|null|undefined} frame
   */
  _announceTcpAxisOf(frame) {
    if (!frame) return
    const tcps = isFlangeMountedTcp(frame)
      ? [frame]
      : [...this._model.objects.values()].filter(o => o.parentId === frame.id && isFlangeMountedTcp(o))
    for (const tcp of tcps) this.emit('explicitVisibilityChanged', tcp.id, this._explicitVisibleOf(tcp))
  }

  /**
   * Declares an entity's `explicit` default at birth, for the one case where
   * the default depends on WHICH ENTRY POINT it was born through rather than on
   * its kind: a robot seeded onto the boot scene stays down, a robot the user
   * just added appears (ADR-096 §Decision 3, resting on the seed/add split
   * ADR-090 already draws).
   *
   * Deliberately NOT called for every entity: an entity whose default is a pure
   * function of its kind needs no declaration here — its kind already carries
   * one, and writing it would only create a copy to drift from.
   *
   * @param {object} obj    the entity
   * @param {string} entry  a `VISIBILITY_ENTRY` member
   */
  declareExplicitVisible(obj, entry) {
    if (!obj) return
    const explicit = defaultExplicit(this._visibilityKindOf(obj, entry))
    this._explicitVisible.set(obj, explicit)
    this.applyEntityVisibility(obj.id)
    // ANNOUNCE it (原則 #18 / #32 — the obligation belongs to the event that
    // fires it). The Outliner row seeds its eye from `isExplicitVisible` at
    // `objectAdded`, and for a robot that is TOO EARLY: `addRobot` creates the
    // base frame (emitting objectAdded) before it can stamp the robot role, so at
    // seeding time the frame classifies as an ordinary CoordinateFrame — declared
    // default `false`. The axis was then corrected here and the MESH followed,
    // but nothing told the row, so a user-added robot's eye read "Show" while its
    // arm was drawn. That is ADR-096's G1 ("the row never lies") violated on the
    // add path; it stayed invisible because the boot seed was the robot everyone
    // looked at and its default really was `false`. ADR-132 D5 removed that seed,
    // which made the add path the ONLY path — the defect did not appear, it
    // stopped being hidden.
    //
    // Emitted rather than fixed by reordering `addRobot`: the row must not depend
    // on any caller remembering to refresh it after writing an axis (原則 #23 —
    // a convention that N-1 sites keep is a convention that one site breaks).
    this.emit('explicitVisibilityChanged', obj.id, explicit)
  }

  /** The entity ids the contextual axis currently claims (read-only view). */
  get contextualFrameIds() {
    return new Set(this._contextualFrames.keys())
  }

  /**
   * The contextual axis of one entity, or null when no context claims it.
   * @param {string} id
   * @returns {string|null} a `CONTEXTUAL` member, or null
   */
  contextualVisibilityOf(id) {
    return this._contextualFrames.get(id) ?? null
  }

  /**
   * THE writer of the `contextual` axis (ADR-096 §Decision 2). Replaces the
   * whole map and re-composes the UNION of the outgoing and incoming ids, so a
   * frame that dropped out of the context is re-composed rather than left
   * behind. That is why this takes a map instead of add/remove calls: the class
   * of bug where a chain-hide walked a stale id set and missed a frame cannot be
   * written.
   *
   * Callers (SelectionManager, LinkCreationHandler) own the AXIS — which frames
   * their context wants and how strongly. They do not own pixels.
   *
   * @param {Map<string, string>|Iterable<[string, string]>} [frames]  id → CONTEXTUAL member
   */
  setContextualFrames(frames = new Map()) {
    const next    = frames instanceof Map ? new Map(frames) : new Map(frames)
    const touched = new Set([...this._contextualFrames.keys(), ...next.keys()])
    this._contextualFrames = next
    for (const id of touched) this.applyEntityVisibility(id)
  }

  /**
   * THE composition (ADR-096 §Decision 2) — the single place that turns the two
   * axes into pixels (原則 #4). Every other participant writes an axis and
   * lands here; nothing else touches a mesh view's visibility for an entity
   * that is in the scene.
   *
   * The type branch is on the CLASS, not on a flag (原則 #2), and it exists
   * once: only a CoordinateFrame has a dimmed presentation and a connection
   * line to its parent, so only it takes the composed pair. Everything else has
   * the `explicit` axis alone and takes the lifecycle primitive every view
   * shares.
   *
   * @param {string} id
   */
  applyEntityVisibility(id) {
    const obj = this._model.getObject(id)
    if (!obj?.meshView) return

    const composed = composeVisibility({
      explicit:   this._explicitVisibleOf(obj),
      contextual: this._contextualFrames.get(id) ?? null,
    })

    if (!(obj instanceof CoordinateFrame)) {
      obj.meshView.setVisible(composed.visible)
      return
    }

    // A flange-mounted tcp is drawn by its ARM (RobotStage — the marker rides
    // the tool on `wrist_3_link`, in every pose), never by its own frame view:
    // the frame view can only stand at the rest-pose composition, so drawing it
    // too puts two TCPs on screen the moment the arm previews a candidate — the
    // defect ADR-151 exists to remove. One owner of the TCP's pixels (原則 #4).
    if (isFlangeMountedTcp(obj)) {
      obj.meshView.applyVisibility(composeVisibility({ explicit: false, contextual: null }))
      obj.meshView.hideConnection()
      return
    }

    obj.meshView.applyVisibility(composed)
    // The dashed line to the parent's origin follows the frame it belongs to.
    // A world-parented root (robot_base) has no parent to draw to — the segment
    // would be a degenerate origin→origin — and a link endpoint draws its own
    // relationship, so neither gets one.
    const hasParent = this._model.getObject(obj.parentId) != null
    if (composed.visible && hasParent && !this._model.isLinkEndpoint(id)) {
      obj.meshView.showConnection()   // dims with the frame (ADR-166 M4d2)
    } else {
      obj.meshView.hideConnection()
    }
  }

  /**
   * Reads the `explicit` axis, falling back to the declared default for the
   * entity's kind. Private: callers ask `isExplicitVisible(id)` so the fallback
   * rule stays in one place (§1.1).
   * @param {object} obj
   * @returns {boolean}
   */
  _explicitVisibleOf(obj) {
    // A flange-mounted tcp has no pixels of its own — its marker is part of its
    // arm (ADR-151), and the arm follows the ROBOT's axis. So the tcp's axis is
    // DERIVED from its base's rather than stored: a row that said "hidden" over
    // a drawn marker would be ADR-096 G1 broken again.
    if (isFlangeMountedTcp(obj)) {
      const base = this._model.getObject(obj.parentId)
      return base ? this._explicitVisibleOf(base) : false
    }
    if (this._explicitVisible.has(obj)) return this._explicitVisible.get(obj)
    return defaultExplicit(this._visibilityKindOf(obj, VISIBILITY_ENTRY.SEED))
  }

  /**
   * Narrows an entity to a visibility kind. The one `instanceof` for this
   * purpose (原則 #2), which is why `VisibilityAxes` itself stays free of
   * domain imports and testable as a pure table.
   * @param {object} obj
   * @param {string} entry  a `VISIBILITY_ENTRY` member
   * @returns {string} a `VISIBILITY_KIND` member
   */
  _visibilityKindOf(obj, entry) {
    const isFrame = obj instanceof CoordinateFrame
    return visibilityKindOf({
      isFrame,
      isRobotBase: isFrame && isRobotBaseFrame(obj),
      isCamera:    isFrame && isCameraFrame(obj),
      entry,
    })
  }
}

// ── Module-level helpers ──────────────────────────────────────────────────────

/**
 * Order CoordinateFrame DTOs so a frame always follows the frame it hangs from
 * (ADR-117). Frames are reconstructed one at a time and a child is skipped when
 * its parent is not in the scene yet, so import previously depended on the
 * serialized array happening to list parents first. That held for the shapes in
 * the repo and would have broken silently on the first document that did not —
 * as a `skipped++`, which is the same invisible failure that dropped root frames.
 *
 * Frames whose parent is a non-frame (a Solid's Origin) or the world are ready
 * immediately; the rest are emitted as their parents land. Anything still
 * unplaced after the fixpoint (a cycle, or a parent that genuinely is not in the
 * document) is appended unchanged, so the existing orphan guard makes that call
 * rather than this ordering silently swallowing it.
 *
 * @param {{id: string, parentId?: string|null}[]} frames
 * @returns {typeof frames} same objects, parent-before-child
 */
function orderFramesParentFirst(frames) {
  const frameIds = new Set(frames.map(f => f.id))
  const pending  = [...frames]
  const placed   = new Set()
  const ordered  = []

  // Forward passes, so siblings keep their declared order — the import order of
  // equals stays whatever the document said (a reversal here would be a second,
  // invisible source of ordering).
  let progressed = true
  while (progressed && pending.length > 0) {
    progressed = false
    const stillPending = []
    for (const f of pending) {
      // Ready when its parent is not another frame in this batch (world, or an
      // already-imported non-frame), or when that parent is already placed.
      const parentIsPeer = f.parentId != null && frameIds.has(f.parentId)
      if (!parentIsPeer || placed.has(f.parentId)) {
        ordered.push(f)
        placed.add(f.id)
        progressed = true
      } else {
        stillPending.push(f)
      }
    }
    pending.length = 0
    pending.push(...stillPending)
  }
  return [...ordered, ...pending]
}

/**
 * Restores a deserialized frame's robot TF role (ADR-090) and tcp mount (ADR-151), validating the value
 * against the declared vocabulary — an unknown / missing key leaves it null, so
 * pre-ADR-090 saves load as ordinary frames and the legacy name path in
 * `robotFrames.js` picks the single robot up. Pure (mutates only its argument).
 *
 * @param {CoordinateFrame} frame
 * @param {{robotRole?: unknown}} dto
 */
function _restoreRobotRole(frame, dto, remapId = id => id) {
  if (isRobotRole(dto.robotRole)) frame.robotRole = dto.robotRole
  // ADR-168 D2: a declared viewer. Unknown / absent stays null (原則 #31).
  if (isFrameRole(dto.frameRole)) frame.frameRole = dto.frameRole
  // ADR-151: what the tcp's transform is measured from. Absent / unknown stays
  // null — the pre-ADR-151 shape the scene-entry upgrade replaces, never a
  // silently assumed mount (原則 #31).
  if (isTcpMountedOn(dto.mountedOn)) frame.mountedOn = dto.mountedOn
  // ADR-152 D3: the hand is restored AS STORED — a malformed one stays malformed
  // (the panel says why) rather than being dropped to "undeclared", and an absent
  // one stays absent (never a default filled in on read — 原則 #31).
  if (dto.hand != null && isRobotTcpFrame(frame)) {
    frame.hand = JSON.parse(JSON.stringify(dto.hand))
  }
  // ADR-179 D1/D2: which arm the robot is. Absent stays null (UNDECLARED — an
  // older document is not read as a UR5e). An id outside the catalog is refused
  // with the reason, never dropped to "undeclared".
  if (dto.robotModel != null && isRobotBaseFrame(frame)) {
    if (!isRobotModelId(dto.robotModel)) robotModelById(dto.robotModel)   // throws, with the reason
    frame.robotModel = dto.robotModel
  }
  // ADR-178 S2: the robot's transfers. A malformed list is refused with the
  // reason (never dropped to "none declared"); a deleted end is NOT malformed —
  // it stays, and the transfer reads as broken.
  if (dto.transfers != null && carriesThings(frame)) {
    const transfers = normalizeTransfers(dto.transfers).map(t => ({ ...t, from: remapId(t.from), to: remapId(t.to) }))
    frame.transfers = transfers.length > 0 ? transfers : null
  }
  // ADR-164 D3: the camera declaration, as stored (a malformed fov stays
  // malformed and the camera's panel says why).
  if (isCameraFrame(dto)) {
    frame.camera = JSON.parse(JSON.stringify(dto.camera))
    _syncCameraFrustum(frame)
  }
}

/**
 * Draw (or remove) a frame's frustum from its camera declaration (ADR-164 D3).
 * Called by every path that writes `camera` — restore, `setFrameCamera`,
 * `addCamera` — so the pixels follow the one fact (原則 #4). A malformed or
 * fov-less declaration draws nothing (no frustum nobody declared).
 * @param {CoordinateFrame} frame
 */
function _syncCameraFrustum(frame) {
  frame.meshView?.setCameraFrustum(cameraDeclarationOf(frame)?.fov ?? null)
}

/**
 * Converts a flat positions array (from Geometry Service) to a corners array
 * compatible with MeshView.updateGeometry (expects THREE.Vector3[]).
 *
 * Only handles the 8-corner cuboid case (24 floats). For non-cuboid geometry
 * (STEP imports etc.) returns null; full BufferGeometry update is Phase C work.
 *
 * @param {number[]} positions  flat [x0,y0,z0, x1,y1,z1, ...]
 * @returns {import('three').Vector3[]|null}
 */
function _positionsToCorners(positions) {
  if (positions.length !== 24) return null
  const corners = []
  for (let i = 0; i < 8; i++) {
    corners.push(new Vector3(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]))
  }
  return corners
}
