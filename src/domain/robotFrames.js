/**
 * Robot identity + roster resolution (ADR-090; supersedes ADR-084 §2's
 * "1-robot scope, resolve by name" premise).
 *
 * A robot's placement geometry is a first-class part of the scene: a CHAIN of
 * CoordinateFrame entities carries the single source of truth (§1.1) that
 * grasp-search declares against. They form the robotics TF tree
 * world → base → (arm joints) → flange (tool0) → tcp, and everything in it is an
 * ordinary parent and child (ADR-275):
 *
 *   role 'base' — world-parented (root). Where the arm stands (the edge
 *     `world → base`).
 *   role 'flange' — the face the hand is bolted to. Exactly one per robot, child of
 *     its base, made and deleted with it. Its pose is the ARM's to say (the URDF at
 *     rest), so it is written each time the poses are computed and never read from a file.
 *   role 'tcp'  — the point the hand works with (ADR-151). It hangs under the
 *     flange, so its stored transform IS the tool mount `tool0 → tcp`: the
 *     gripper's own fact. Its world quaternion becomes `robot.tcpOrientation`.
 *
 * A hand camera hangs under the flange, or under the tcp, the same way.
 *
 * Older files have no flange: their tcp is a child of the base that says
 * `mountedOn: 'flange'` (ADR-151), or says nothing at all (before it). `seatOnFlanges`
 * and the scene-entry upgrade put a flange between the two.
 *
 * ## Identity is the entity, not the name (ADR-090 Decision 1)
 *
 * The frames carry a DECLARED `robotRole` ('base' | 'flange' | 'tcp'); a robot's identity is
 * its base frame's entity **id**. Names are labels — renaming a robot, or adding
 * a second one, no longer changes what anything resolves to. `ROBOT_BASE_FRAME_NAME`
 * / `TCP_FRAME_NAME` survive as (a) the seed names and (b) the BACKWARD-COMPATIBLE
 * resolution path for scenes / `.ctx.json` / Layout DSL written before the role
 * field existed. Legacy scenes get their roles stamped on scene entry
 * (SceneService.ensureRobotFrames), so the name path is a migration ramp, never
 * the steady state.
 *
 * ## This module is the single resolution point (§1.1)
 *
 * `resolveRobots()` is the ONE place that answers "which entities are robots".
 * Callers (SceneService seed, GraspController declaration, HitTestService,
 * AppController stage sync / visibility) consume the typed `Robot` aggregates it
 * returns and branch on those — never on `name === 'robot_base'`. The duplicate
 * duck-typing this replaces is guarded by `src/IdentityContainment.test.js`.
 *
 * Cardinality is an explicit state: 0 / 1 / N are all legal and named
 * (`ROBOT_CARDINALITY`) — see `docs/STATE_TRANSITIONS.md` §Robot roster. A scene
 * with zero robots is valid and stable; nothing silently repairs it to one, and
 * nothing solves a grasp against a robot that is not there (ADR-090 §力学(3)).
 *
 * Pure module (no THREE / no DOM) so SceneService (view side) and GraspController
 * (THREE-free test lane) share the same definitions.
 */

import { MM_PER_METER } from './worldUnits.js'
import { isRobotModelId, robotModelById } from './robotModel.js'

/** @type {'robot_base'} */
export const ROBOT_BASE_FRAME_NAME = 'robot_base'

/** @type {'tcp'} */
export const TCP_FRAME_NAME = 'tcp'

/** What the flange of a robot is called when nobody named it. */
export const FLANGE_FRAME_NAME = 'Flange'

/**
 * Declared role of a CoordinateFrame inside a robot's TF tree — the field that
 * moved identity from the name to the entity (ADR-090 Decision 1). Serialized
 * with the frame (scene JSON + Layout DSL) so it round-trips like any other
 * declared fact. Read in exactly one place: this module's resolution below,
 * which turns it into the typed `Robot` aggregate every caller branches on
 * (原則 #2 — the tag never leaks into caller-side dispatch).
 */
export const ROBOT_ROLE = Object.freeze({ BASE: 'base', FLANGE: 'flange', TCP: 'tcp' })

/**
 * How a file from before ADR-275 said that a tcp under the BASE is measured from the
 * flange (ADR-151). Read, never written: now the tcp hangs under the flange itself.
 * A tcp under the base WITHOUT it is the pre-ADR-151 shape (its transform was the
 * rest-pose forward kinematics), which the scene-entry upgrade replaces.
 */
export const TCP_MOUNTED_ON = Object.freeze({ FLANGE: 'flange' })

/**
 * True when `value` is a mount this vocabulary defines — the deserializers'
 * guard, so what counts as a mount is decided here and not re-listed per reader.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isTcpMountedOn(value) {
  return value === TCP_MOUNTED_ON.FLANGE
}

/**
 * True when `obj` is the tcp of a robot on the scene: its stored transform IS the tool
 * mount (`tool0 → tcp`, ADR-151) and it is drawn by the arm, never by its own frame view.
 * The DECLARED role only: an ordinary frame somebody called `tcp` is moved like any other.
 * @param {{robotRole?: string|null}|null|undefined} obj
 * @returns {boolean}
 */
export function isFlangeMountedTcp(obj) {
  return obj?.robotRole === ROBOT_ROLE.TCP
}

/** True when `obj` is the face of an arm the hand is bolted to (ADR-275). @param {{robotRole?: string|null}|null|undefined} obj */
export function isRobotFlangeFrame(obj) {
  return obj?.robotRole === ROBOT_ROLE.FLANGE
}

/**
 * True when `tcp` is still in the pre-ADR-151 shape: it hangs under the base (or nowhere)
 * and does not say that it is measured from the flange. The scene-entry upgrade
 * (`SceneService._upgradeLegacyRobotFrames`) is its only reader.
 * @param {{name?: string, robotRole?: string|null, mountedOn?: string|null}|null|undefined} tcp
 * @param {object|null|undefined} parent  what it hangs from
 * @returns {boolean}
 */
export function isLegacyBaseRelativeTcp(tcp, parent) {
  return isRobotTcpFrame(tcp) && (parent == null || isRobotBaseFrame(parent)) && !isTcpMountedOn(tcp.mountedOn)
}

/**
 * The roster's cardinality, as a named state rather than a bare count
 * (原則 #31 — 0 and N are states that do not look like states):
 *   'none'   — no robot in the scene. Legal and stable; grasp is gated off.
 *   'single' — exactly one; it is selected implicitly (no selection UI).
 *   'multi'  — N robots; a grasp needs an EXPLICIT choice, or it is gated off.
 */
export const ROBOT_CARDINALITY = Object.freeze({ NONE: 'none', SINGLE: 'single', MULTI: 'multi' })

/**
 * True when `obj` is a robot base frame — the world-parented root of a robot's TF
 * tree, whose geometry is the robot skeleton and whose Outliner eye owns that
 * skeleton's visibility (ADR-087).
 *
 * Primary test: the DECLARED role. The name+parentId duck-type is the legacy
 * fallback for entities written before `robotRole` existed (ADR-090 Decision 1)
 * — it is why exactly one legacy robot still resolves, and why it can never
 * identify a second one (the name is not unique). Callers that need a hard type
 * guard pair this with `instanceof CoordinateFrame`.
 *
 * @param {{name?: string, parentId?: string|null, robotRole?: string|null}|null|undefined} obj
 * @returns {boolean}
 */
export function isRobotBaseFrame(obj) {
  if (!obj) return false
  if (obj.robotRole === ROBOT_ROLE.BASE) return true
  if (isRobotRole(obj.robotRole)) return false
  return obj.parentId === null && obj.name === ROBOT_BASE_FRAME_NAME
}

/**
 * True when `value` is a role this vocabulary defines — the guard deserializers use
 * before trusting a persisted field, so "what counts as a robot role" is decided
 * here and not re-listed at every read site (§1.1). An unknown / missing value is
 * not a role: the entity is then an ordinary frame and the legacy name path
 * decides (never a default role, 原則 #31 — no filling a required declaration in).
 * @param {unknown} value
 * @returns {boolean}
 */
export function isRobotRole(value) {
  return value === ROBOT_ROLE.BASE || value === ROBOT_ROLE.FLANGE || value === ROBOT_ROLE.TCP
}

/**
 * True when `obj` is a robot TCP frame (declared role, or the legacy `tcp` name).
 * Pairing to a particular base is by `parentId` — see `resolveRobots`.
 * @param {{name?: string, robotRole?: string|null}|null|undefined} obj
 * @returns {boolean}
 */
export function isRobotTcpFrame(obj) {
  if (!obj) return false
  if (obj.robotRole === ROBOT_ROLE.TCP)  return true
  if (isRobotRole(obj.robotRole)) return false
  return obj.name === TCP_FRAME_NAME
}

/** `robot_base`, `robot_base_2`: the name a base frame gets when nobody named it. */
const GIVEN_BASE_NAME = new RegExp(`^${ROBOT_BASE_FRAME_NAME}(?:_(\\d+))?$`)

/**
 * What a robot is called wherever the screen speaks of it (Issue 614). A name somebody
 * gave its base frame is said as it is. The name the app gave says nothing about the
 * robot, so the arm's own name (or `Robot`, while no arm is chosen) stands in its place, with the same number behind it.
 * @param {{name?: string, robotModel?: string|null}} base  a base frame, or its entity in a document
 * @returns {string}
 */
export function robotNameOf(base) {
  const name = base.name ?? ROBOT_BASE_FRAME_NAME
  const given = GIVEN_BASE_NAME.exec(name)
  if (!given) return name
  const arm = isRobotModelId(base.robotModel) ? robotModelById(/** @type {string} */ (base.robotModel)).name : 'Robot'
  return given[1] ? `${arm} ${given[1]}` : arm
}

/**
 * One robot: the typed aggregate that IS the answer to "which robot" (ADR-090
 * Decision 1). Identity is `baseFrame.id` — a stable entity id, not a name — so
 * a rename is a label change and a second robot is just another aggregate.
 *
 * Holds entity references only; poses are read through SceneService
 * (`worldPoseOf`), keeping this class pure and THREE-free. `tcpFrame` may be null
 * (the tcp was deleted, or a loaded scene never declared one): that is a real
 * state — the robot/gripper interface is UNDECLARED — and the grasp gate reports
 * it rather than inventing a tool mount (ADR-151 D7, 原則 #11/#31).
 */
export class Robot {
  /**
   * @param {{id: string, name?: string}} baseFrame
   * @param {{id: string, name?: string}|null} tcpFrame
   * @param {{id: string, name?: string}|null} [flangeFrame]  null only until the scene-entry upgrade has run
   */
  constructor(baseFrame, tcpFrame, flangeFrame = null) {
    this.baseFrame = baseFrame
    this.tcpFrame  = tcpFrame ?? null
    this.flangeFrame = flangeFrame ?? null
    Object.freeze(this)
  }

  /** Stable identity — the base frame's entity id. */
  get id() { return this.baseFrame.id }

  /** Display label: what `robotNameOf` calls it (duplicates are allowed). */
  get label() { return robotNameOf(this.baseFrame) }

  /** A complete TF tree (base + tcp) — what a grasp declaration needs. */
  get hasTcp() { return this.tcpFrame !== null }
}

/**
 * THE resolution point (§1.1): scene entities → the robot roster, in insertion
 * order (so the roster's order is the scene's, stable across calls).
 *
 * Each base frame is paired with its flange, and with the first TCP frame that hangs
 * under it, however many frames lie between (an attachment — ADR-275). The legacy
 * ramp: a single base with no TCP child adopts a stray world-parented `tcp`
 * frame, which is the pre-ADR-085 shape that `ensureRobotFrames` re-homes on
 * scene entry (resolution must work BEFORE that upgrade runs, since the upgrade
 * itself asks this module which frames are robots).
 *
 * @param {Iterable<{id: string, name?: string, parentId?: string|null, robotRole?: string|null}>} objects
 * @returns {Robot[]}
 */
export function resolveRobots(objects) {
  const all   = [...(objects ?? [])]
  const bases = all.filter(isRobotBaseFrame)

  return bases.map((base) => {
    const childrenOf = (id) => all.filter(o => o !== base && o.parentId === id)
    const flange = childrenOf(base.id).find(isRobotFlangeFrame) ?? null
    let tcp = tcpBelow(base.id, childrenOf)
    if (!tcp && bases.length === 1) {
      // Legacy pre-TF-tree scene: tcp saved as a world-parented sibling.
      tcp = all.find(o => o !== base && o.parentId == null && isRobotTcpFrame(o)) ?? null
    }
    return new Robot(base, tcp, flange)
  })
}

/**
 * The first tcp under something, nearest first — THE walk from a robot down to its hand
 * (ADR-275), the same for the scene's frames and for a document's entities.
 * @template T
 * @param {string} id
 * @param {(id: string) => T[]} childrenOf
 * @returns {T|null}
 */
export function tcpBelow(id, childrenOf) {
  const seen = new Set([id])
  for (let level = childrenOf(id); level.length > 0;) {
    const tcp = level.find(isRobotTcpFrame)
    if (tcp) return tcp
    const next = level.map(o => /** @type {any} */ (o)).map(o => o.id ?? o.ref).filter(at => !seen.has(at))
    for (const at of next) seen.add(at)
    level = next.flatMap(childrenOf)
  }
  return null
}

/**
 * The base of the robot a frame of the scene hangs from, or null (ADR-275).
 * @template T
 * @param {{parentId?: string|null}|null|undefined} frame
 * @param {(id: string) => T|null|undefined} getObject
 * @returns {T|null}
 */
export function robotBaseAbove(frame, getObject) {
  const seen = new Set()
  for (let id = frame?.parentId; id != null && !seen.has(id);) {
    seen.add(id)
    const above = /** @type {any} */ (getObject(id))
    if (isRobotBaseFrame(above)) return above
    id = above?.parentId
  }
  return null
}

/**
 * "The selected frame belongs to WHICH robot?" — the named predicate (原則 #25)
 * behind ADR-130 D2, owned here for the same reason `resolveRobots` is: a robot's
 * identity is an entity id, and re-deriving "is this the base or the tcp of that
 * robot" at the call site is how a second robot silently breaks every caller.
 *
 * Every frame of the TF tree answers with the SAME robot — selecting `tcp` is
 * selecting the robot, exactly as `EntityScopeChecks` already treats either role
 * as a valid grasp subject.
 *
 * @param {Robot[]} robots
 * @param {string|null|undefined} frameId — a scene entity id (base or tcp frame)
 * @returns {Robot|null} the robot that frame belongs to, or null (not a robot frame)
 */
export function robotForFrameId(robots, frameId) {
  if (!frameId) return null
  return (robots ?? []).find(r =>
    r.baseFrame?.id === frameId || r.flangeFrame?.id === frameId || r.tcpFrame?.id === frameId) ?? null
}

/**
 * The roster's cardinality state (0 / 1 / N).
 * @param {Robot[]} robots
 * @returns {'none'|'single'|'multi'}
 */
export function robotCardinality(robots) {
  const n = robots?.length ?? 0
  if (n === 0) return ROBOT_CARDINALITY.NONE
  if (n === 1) return ROBOT_CARDINALITY.SINGLE
  return ROBOT_CARDINALITY.MULTI
}

/**
 * The named selection predicate (原則 #25) — "which robot is this operation
 * about?", owned here so no caller re-derives it:
 *
 *   0 robots            → null  (nothing to select; the caller must gate)
 *   1 robot             → that robot, whatever `selectedId` says (implicit
 *                         selection: the single-robot case needs no UI, 原則 #15)
 *   N robots, id matches → that robot
 *   N robots, no match   → null  (an EXPLICIT choice is required — never a
 *                         silent "first one wins", which would solve for a robot
 *                         the user did not pick)
 *
 * @param {Robot[]} robots
 * @param {string|null|undefined} selectedId
 * @returns {Robot|null}
 */
export function selectRobot(robots, selectedId) {
  if (!robots?.length) return null
  if (robots.length === 1) return robots[0]
  return robots.find(r => r.id === selectedId) ?? null
}

/**
 * Next free base-frame name for a newly added robot: `robot_base`, then
 * `robot_base_2`, `robot_base_3`, … Names are labels only (identity is the
 * entity id), but keeping them distinct keeps the Outliner readable and the
 * legacy name path unambiguous for the first robot.
 *
 * @param {Iterable<{name?: string}>} objects
 * @returns {string}
 */
export function nextRobotBaseName(objects) {
  const taken = new Set([...(objects ?? [])].map(o => o?.name))
  if (!taken.has(ROBOT_BASE_FRAME_NAME)) return ROBOT_BASE_FRAME_NAME
  for (let i = 2; ; i++) {
    const candidate = `${ROBOT_BASE_FRAME_NAME}_${i}`
    if (!taken.has(candidate)) return candidate
  }
}

/** Next free name for a flange (`Flange`, `Flange_2`, …). @param {Iterable<{name?: string}>} objects @returns {string} */
export function nextRobotFlangeName(objects) {
  const taken = new Set([...(objects ?? [])].map(o => o?.name))
  for (let i = 1; ; i++) {
    const candidate = i === 1 ? FLANGE_FRAME_NAME : `${FLANGE_FRAME_NAME}_${i}`
    if (!taken.has(candidate)) return candidate
  }
}

/**
 * Next free TCP-frame name, paired with the base name above (`tcp`, `tcp_2`, …).
 * @param {Iterable<{name?: string}>} objects
 * @returns {string}
 */
export function nextRobotTcpName(objects) {
  const taken = new Set([...(objects ?? [])].map(o => o?.name))
  if (!taken.has(TCP_FRAME_NAME)) return TCP_FRAME_NAME
  for (let i = 2; ; i++) {
    const candidate = `${TCP_FRAME_NAME}_${i}`
    if (!taken.has(candidate)) return candidate
  }
}

/**
 * Default placement of a seeded / added robot's frames (ADR-084 §2, silent
 * auto-generation per ADR-073).
 *
 * The base keeps ADR-083's default WORLD position, offset from the origin so
 * the arm does not spawn buried inside the origin-centred starter cube — now
 * expressed in mm (world-unit, ADR-136) rather than the pre-ADR-136 `[-2,2,0]`
 * that silently meant meters. It stays world-parented (the same world frame
 * the world gizmo and the starter cube share). `ROBOT_ADD_OFFSET` shifts each
 * ADDITIONAL robot along +Y so a second arm does not spawn inside the first
 * (ADR-090: N台 must be visibly distinct on arrival).
 *
 * The `tcp` frame's default transform is not here: it is the tool mount, whose
 * default lives with the tool (`domain/robotTool.js` → `DEFAULT_TOOL_MOUNT`,
 * ADR-151). The flange it is measured from is DERIVED from the URDF at the rest
 * pose and injected into `SceneService` (`view/robotSkeleton.js` →
 * `FLANGE_REST_POSE`) — never stored in the scene.
 */
export const ROBOT_FRAME_DEFAULTS = Object.freeze({
  [ROBOT_BASE_FRAME_NAME]: Object.freeze({
    position: Object.freeze({ x: -2 * MM_PER_METER, y: 2 * MM_PER_METER, z: 0 }),
    rotation: Object.freeze({ x: 0, y: 0, z: 0, w: 1 }),
  }),
})

/** World-space offset applied per already-present robot when adding another. */
export const ROBOT_ADD_OFFSET = Object.freeze({ x: 0, y: -2 * MM_PER_METER, z: 0 })

/**
 * Default world pose for the `n`-th robot added to a scene (n = robots already
 * present). Pure: the offset rule lives here, not in the service.
 * @param {number} existingCount
 * @returns {{position: {x:number,y:number,z:number}, rotation: {x:number,y:number,z:number,w:number}}}
 */
export function robotBaseSeedPose(existingCount = 0) {
  const base = ROBOT_FRAME_DEFAULTS[ROBOT_BASE_FRAME_NAME]
  const n    = Math.max(0, existingCount)
  return {
    position: {
      x: base.position.x + ROBOT_ADD_OFFSET.x * n,
      y: base.position.y + ROBOT_ADD_OFFSET.y * n,
      z: base.position.z + ROBOT_ADD_OFFSET.z * n,
    },
    rotation: { ...base.rotation },
  }
}
