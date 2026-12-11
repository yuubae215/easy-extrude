/**
 * CoordinateFrame - a named reference frame attached to a parent object's origin.
 *
 * Represents an SE(3) coordinate frame that is a child of a geometry object.
 * Its world pose is derived by SceneService._updateWorldPoses() each frame and
 * cached in SceneService._worldPoseCache — it does NOT live on this entity.
 *
 * Domain invariants (stored on entity): parentId, translation, rotation.
 * Derived state (service-owned): world position, world quaternion.
 *
 * Type guard: instanceof CoordinateFrame
 *
 * ─── Coordinate system conventions ──────────────────────────────────────────
 *
 * World frame (ROS REP-103, right-handed):
 *   +X  forward
 *   +Y  left
 *   +Z  up
 *   Ground plane = XY plane (Z = 0)
 *   camera.up = (0, 0, 1)  (Three.js)
 *
 * Rotation representation:
 *   Stored internally as a unit quaternion (`this.rotation: THREE.Quaternion`).
 *   Right-handed convention — positive angle = counter-clockwise when the
 *   thumb points along the positive axis.
 *
 *   Displayed in the N panel as intrinsic ZYX Euler = extrinsic XYZ = ROS RPY (degrees).
 *   "Intrinsic ZYX" means: first rotate around local Z (yaw), then local Y (pitch),
 *   then local X (roll). This is the ROS RPY convention.
 *   Equivalent Three.js order string: 'ZYX'.
 *   Conversion:
 *     display → storage:  new THREE.Euler(rx, ry, rz, 'ZYX')  → quaternion
 *     storage → display:  euler.setFromQuaternion(q, 'ZYX')   → degrees
 *
 * Translation representation:
 *   `this.translation` is a world-space offset from the parent centroid.
 *   Origin frame: translation = (0,0,0) always (locked in N panel).
 *   Non-origin frames: translation can be any Vector3; edited via G key or
 *   the N panel Location (Local) fields.
 *   World pose: SceneService._worldPoseCache[id].position = parentCentroid + translation
 *
 * ─── Grab / move mechanics ───────────────────────────────────────────────────
 *   `get localOffset()` returns `[this.translation]` — a single-element array.
 *   The grab system saves `[translation.clone()]` at grab-start; on cancel it
 *   restores `translation.copy(saved)`. SceneService._updateWorldPoses() then
 *   recomputes the correct world position from the restored translation.
 *
 *   NOTE: The drag plane center in AppController._startGrab() must use
 *   SceneService.worldPoseOf(frame.id).position (not translation) so the plane
 *   passes through the frame's actual world position.
 *
 *   NOTE: CoordinateFrame intentionally does NOT have a `corners` property.
 *   Geometry entities expose `corners` (WorldVector3[]); CoordinateFrame exposes
 *   `localOffset` (LocalVector3[]) — distinct names enforce the semantic
 *   distinction at the API level (PHILOSOPHY #21, Phase 3).
 *
 * ─── Capability matrix ───────────────────────────────────────────────────────
 *   Edit Mode:         blocked (no vertex graph)
 *   Grab/Move (G key): allowed — moves the translation offset relative to parent
 *   Rotate  (R key):   allowed — modifies rotation quaternion around chosen axis
 *   Pointer drag:      blocked (no cuboid raycasting surface)
 *   Ctrl+drag rotate:  blocked
 *   Rename:            allowed
 *   Delete:            allowed (also deleted on parent deletion — cascade)
 *
 * @see ADR-020, ADR-016, ADR-018
 */
import { Vector3, Quaternion } from 'three'

export class CoordinateFrame {
  /**
   * @param {string} id
   * @param {string} name
   * @param {string} parentId  ID of the parent SceneObject (geometry object)
   * @param {import('../view/CoordinateFrameView.js').CoordinateFrameView} meshView
   */
  constructor(id, name, parentId, meshView) {
    this.id       = id
    this.name     = name
    /**
     * ID of the parent object. Normally a geometry object or another CF.
     * `null` marks a world-parented (root) frame whose translation / rotation
     * ARE its world pose (ADR-084 §2, e.g. robot_base) — resolved by
     * SceneService._updateWorldPoses()'s parentless branch. (tcp is NOT a root:
     * it is a TF child of robot_base — ADR-085 — so its parentId is set.)
     */
    this.parentId = parentId
    this.meshView = meshView

    /**
     * Relative translation from parent centroid (world units).
     * Default: zero vector (frame origin coincides with parent centroid).
     * Updated by Grab (move()), N-panel edits, and world-pose back-derivation.
     * @type {Vector3}
     */
    this.translation = new Vector3()

    /**
     * Relative rotation from parent orientation.
     * Default: identity quaternion (frame axes aligned with world axes).
     * Phase B: exposed for Node-Editor editing.
     * @type {Quaternion}
     */
    this.rotation = new Quaternion()

    /**
     * Provenance role that declared this frame (ADR-034 §8.1).
     * null  = no restriction — always editable.
     * 'modeller'   = only the geometry modeller role may edit.
     * 'integrator' = only the integrator role may edit.
     * @type {'modeller' | 'integrator' | null}
     */
    this.declaredBy = null

    /**
     * Declared role inside a robot's TF tree (ADR-090 Decision 1) — the field
     * that moved robot identity from the magic name `robot_base` onto the
     * entity, so a rename is a label change and a scene can hold N robots.
     * null = an ordinary frame, not part of any robot.
     *
     * Only `domain/robotFrames.js` reads this value (it resolves the roster into
     * typed `Robot` aggregates every other layer branches on — 原則 #2).
     * Serialized with the frame (scene JSON + Layout DSL) so it round-trips.
     * @type {'base' | 'tcp' | null}
     */
    this.robotRole = null

    /**
     * Declared role outside any robot (ADR-168 D2). `'viewer'` = a person's
     * standpoint that front/back/left/right are seen from (+X its front, +Y its
     * left). null = an ordinary frame. Only `domain/viewerFrame.js` interprets
     * it. Serialized with the frame (scene JSON + Layout DSL) so it round-trips.
     * @type {'viewer' | null}
     */
    this.frameRole = null

    /**
     * What a robot tcp's stored transform is measured FROM (ADR-151). `'flange'`
     * declares that `translation` / `rotation` ARE the tool mount (`tool0 → tcp`)
     * — the gripper's fact, and the interface the robot and the gripper share.
     * null on every other frame, and on a pre-ADR-151 tcp (whose transform was
     * the base-relative rest pose; the scene-entry upgrade replaces it).
     *
     * Only `domain/robotFrames.js` interprets the value (`isFlangeMountedTcp`).
     * Serialized with the frame (scene JSON + Layout DSL + context DSL).
     * @type {'flange' | null}
     */
    this.mountedOn = null

    /**
     * WHAT the robot grasps with (ADR-152 D3) — only on a robot tcp: the hand's
     * kind, its gate parameters and optionally its shape (housing + fingers /
     * cup), in the scene's units (mm). The tcp is the robot/gripper interface
     * (ADR-151), so the gripper's other fact lives here beside the mount.
     *
     * null = UNDECLARED (a pre-ADR-152 scene) — never filled in on read.
     * Only `domain/robotHand.js` interprets it (`resolveHand`). Serialized with the
     * frame (scene JSON + Layout DSL + context DSL). Written only through
     * `SceneService.setTcpHand` (原則 #1).
     * @type {object | null}
     */
    this.hand = null

    /**
     * WHICH ARM this robot is (ADR-179 D1) — only on a robot base
     * (`robotRole: 'base'`): a `ROBOT_MODELS` id. Exactly one per robot.
     *
     * null = UNDECLARED (a document written before ADR-179) — never filled in on
     * read (D2). Only `domain/robotModel.js` interprets it (`robotModelOf`).
     * Serialized with the frame (scene JSON + Layout DSL + context DSL). Written
     * only through `SceneService.setRobotModel` / `addRobot` (原則 #1).
     * @type {string | null}
     */
    this.robotModel = null

    /**
     * WHAT this robot moves, from where to where (ADR-178 S2) — only on a robot
     * base: `[{ from, to, task? }]` with `from` / `to` SCENE ids (the Layout DSL
     * carries refs; the compiler maps them). 0..N per robot; which one is its
     * pair of ends (`transferKey`). An end whose id names nothing is kept — the
     * transfer is broken and says so. Only `domain/transfer.js` interprets it.
     * Written only through `SceneService.setRobotTransfers` (原則 #1).
     * null = none declared.
     * @type {Array<{from: string, to: string, task?: string}> | null}
     */
    this.transfers = null

    /**
     * The vision camera's declaration (ADR-164 D3) — present only on a frame
     * that IS a camera: `{ fovHalfAngles? }` (rad — ADR-171; pre-ADR-171 `fovHalfAngle`). The frame's own pose is the
     * camera's pose (ROS optical frame: +Z is the line of sight, +Y image-down).
     *
     * null = this frame is not a camera. Only `domain/visionCamera.js`
     * interprets it (`isCameraFrame` / `cameraDeclarationOf`). Serialized with
     * the frame (scene JSON + Layout DSL + context DSL). Written only through
     * `SceneService.setFrameCamera` (原則 #1).
     * @type {object | null}
     */
    this.camera = null

    /**
     * Declared intent to sit below grade (ADR-097 §Decision 6 / G3).
     *
     * Only meaningful for frames whose declared placement is `resting` — today
     * `robot_base` — and only while it HAS a floor, i.e. belongs to a zone
     * (ADR-170 S2 / O3). `false` means "nobody has declared this", which is why it is
     * the blocking value: an entity that ends up under the floor without anyone
     * saying so is the accident this ADR separates from the intent.
     *
     * Written only through `SceneService.setBelowGradeIntent()`. Not serialized —
     * on import it is re-derived from the loaded geometry, so a scene saved with
     * a base in a pit loads back into a pit without a scene-schema version bump
     * (ADR-097 §Consequences: never silently rewrite loaded data).
     * @type {boolean}
     */
    this.belowGradeIntent = false
  }

  /** @param {string} name */
  rename(name) { this.name = name }

  /**
   * Returns [this.translation] — a single-element array holding a reference
   * to the frame's mutable translation vector.
   *
   * Used by the grab system for save/restore (cancel restores translation):
   *  - `startHandles = localOffset.map(c => c.clone())` saves [translation.clone()]
   *  - `move(startHandles, delta)` updates translation in-place
   *  - Cancel: `localOffset[0].copy(saved)` = `translation.copy(saved)` ✓
   *
   * NOTE: getCentroid(localOffset) = translation, NOT world position.
   * AppController._startGrab() uses SceneService.worldPoseOf(id).position
   * for the drag plane center.
   *
   * CONTRACT: returns LocalVector3 (local offset from parent), NOT WorldVector3.
   * Distinct property name (`localOffset`, not `corners`) enforces the semantic
   * distinction at the API level — accessing `.corners` on a CoordinateFrame
   * returns undefined (PHILOSOPHY #21 Phase 3, CODE_CONTRACTS architecture.md).
   *
   * @returns {[import('../types/spatial.js').LocalVector3]}
   */
  get localOffset() { return /** @type {[import('../types/spatial.js').LocalVector3]} */ ([this.translation]) }

  /**
   * Translates the frame by `delta` from its grab-start translation.
   * `translation` is a parent-local offset (ROS TF), so `delta` must also be
   * expressed in the parent's local frame before calling this method.
   * Callers (AppController._applyGrabDeltaToAll) convert the world delta via
   * `delta.applyQuaternion(parentWorldQuat.conjugate())`.
   *
   * SceneService._updateWorldPoses() picks up the updated translation on the
   * next frame and recomputes the world pose in the cache.
   *
   * @param {[Vector3]} startLocalOffset  saved [translation] at grab start (parent-local)
   * @param {Vector3}   delta             parent-local movement vector
   */
  move(startLocalOffset, delta) {
    this.translation.copy(startLocalOffset[0]).add(delta)
  }
}
