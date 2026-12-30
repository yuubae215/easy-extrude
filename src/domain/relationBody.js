/**
 * relationBody (domain) — WHAT SHAPE a thing is read as when two things are
 * related (ADR-184). The one owner of "the body of a thing" for the relation
 * vocabulary: the offers after a move (`service/SemanticInferencer`) and the
 * status of a declared relation (`layout/ArrangementReport`) both ask here, so
 * what is offered is what the relation's status will read (§1.1 — before
 * ADR-184 the two kept the same arithmetic in two places).
 *
 * Two kinds of thing have a body:
 *
 *   Solid             a box: its centre, its size (from its local corners), its
 *                     orientation and — for a container — its inner dimensions.
 *   robot base frame  ONE POINT: its origin (ADR-184 D2). The placement table
 *                     already declares a robot base's footprint to be its origin
 *                     point and its bottom to be the origin's z (`placement.js`
 *                     `SUPPORT_PROBE_BY_KIND` — `ORIGIN_POINT` / `ORIGIN_Z`), so
 *                     reading it as anything wider would be a second answer to
 *                     "where does the robot stand". Only a world-parented base
 *                     has a body: its translation IS its world pose (ADR-084).
 *
 * Every other thing has none (`null`) — a frame, a camera, a measure line and,
 * until it has a name in the document, an imported mesh (ADR-184 D4 — DEF-093).
 * `null` is the declared answer, never a fallback to a default shape (原則 #31).
 *
 * Reads a live scene entity and a compiled layout object alike: the live Solid
 * keeps its origin in `_position`, the compiled one in `position`; a live frame
 * is a `CoordinateFrame`, a compiled one says `type: 'CoordinateFrame'`.
 *
 * @module domain/relationBody
 */
import { Solid } from './Solid.js'
import { CoordinateFrame } from './CoordinateFrame.js'
import { isRobotBaseFrame } from './robotFrames.js'
import { rotateVec3 } from './rotateVec3.js'
import { sizeOfCorners, middleOfCorners } from './hollowBody.js'

const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })
const POINT = Object.freeze({ x: 0, y: 0, z: 0 })

/** @param {{x:number,y:number,z:number}} v */
const vec = (v) => ({ x: v.x, y: v.y, z: v.z })
/** @param {{x:number,y:number,z:number,w:number}|null|undefined} q */
const quat = (q) => (q ? { x: q.x, y: q.y, z: q.z, w: q.w } : { ...IDENTITY })

/**
 * Is this a frame (live or compiled)? Frames are told by type, not by a role
 * value — the role is asked of `isRobotBaseFrame` after.
 * @param {any} entity
 */
function isFrame(entity) {
  return entity instanceof CoordinateFrame || entity?.type === 'CoordinateFrame'
}

/**
 * Where the middle of a box is when its origin stands at `origin`. The origin is not the
 * middle once a face was pulled in Edit Mode (ADR-040: `_position` stays, the corners move),
 * so whoever asks for the middle asks here and never reads `_position` as one.
 * @param {{x:number,y:number,z:number}} origin
 * @param {{localCorners: ReadonlyArray<{x:number,y:number,z:number}>, orientation?: any}} box
 */
export function middleOfBody(origin, box) {
  const off = rotateVec3(middleOfCorners(box.localCorners), quat(box.orientation))
  return { x: origin.x + off.x, y: origin.y + off.y, z: origin.z + off.z }
}

/**
 * The body a relation reads `entity` as, or null when it has none.
 *
 * @param {any} entity  a live scene entity or a compiled layout object
 * @returns {{center: {x:number,y:number,z:number}, size: {x:number,y:number,z:number},
 *            rotation: {x:number,y:number,z:number,w:number}, inner: object|null}|null}
 */
export function relationBodyOf(entity) {
  if (entity instanceof Solid) {
    return {
      center:   middleOfBody(entity._position, entity),
      size:     sizeOfCorners(entity.localCorners),
      rotation: quat(entity.orientation),
      inner:    entity.innerDimensions ?? null,
    }
  }
  if (entity?.type === 'Solid' && entity.position && entity.localCorners) {
    return {
      center:   middleOfBody(entity.position, entity),
      size:     sizeOfCorners(entity.localCorners),
      rotation: quat(entity.orientation),
      inner:    entity.innerDimensions ?? null,
    }
  }
  if (isFrame(entity) && isRobotBaseFrame(entity) && (entity.parentId ?? null) === null && entity.translation) {
    // A point: no extent, so no orientation to read either.
    return { center: vec(entity.translation), size: { ...POINT }, rotation: { ...IDENTITY }, inner: null }
  }
  return null
}

/**
 * The plan footprint of a thing for belonging to a zone (ADR-170 D1), as corners
 * (`domain/zone.js` `overlapsZone` reads `thing.corners`): a Solid's 8 corners,
 * a robot base's one origin point (ADR-184 D5). Null when it has no body.
 * @param {any} entity  a live scene entity
 * @returns {{corners: ReadonlyArray<{x:number,y:number,z:number}>}|null}
 */
export function relationFootprintOf(entity) {
  if (entity instanceof Solid) return entity
  const body = relationBodyOf(entity)
  return body ? { corners: [body.center] } : null
}
