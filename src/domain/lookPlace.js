/**
 * lookPlace (domain) — a PLACE TO LOOK AT on a workpiece: the mark, hole or corner a
 * camera recognises the part by, when the whole part does not have to be seen (ADR-208).
 *
 * It is a coordinate frame under the part that carries `lookArea: {size?}` — as a camera
 * is a frame that carries `camera`. The frame is the place: its origin is the centre, its
 * +Z points out of the surface, and it moves and turns with the part because it hangs from
 * it. `size` is the rectangle to be seen, [along the frame's X, along its Y], mm; absent =
 * not said yet, and a check waits for it.
 *
 * mm and not a share of a face: a 30 mm mark stays 30 mm. A place is not a body: it
 * collides with nothing, is not grasped, and is not sent to the grasp search.
 *
 * Pure (no THREE / no DOM).
 * @module domain/lookPlace
 */

import { rotateVec3, quatMul } from './rotateVec3.js'

/** @typedef {{position: {x:number,y:number,z:number}, rotation: {x:number,y:number,z:number,w:number}}} Pose */

const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })
const AXES = Object.freeze(['x', 'y', 'z'])
const isNum = (v) => typeof v === 'number' && Number.isFinite(v)

/**
 * True for a layout entity that is a place to look at.
 * @param {any} entity
 * @returns {boolean}
 */
export const isLookPlace = (entity) => entity?.type === 'CoordinateFrame' && entity.lookArea != null

/**
 * Why a stored `lookArea` cannot be read; empty = readable.
 * @param {any} raw
 * @returns {string[]}
 */
export function lookAreaIssues(raw) {
  if (typeof raw !== 'object' || Array.isArray(raw)) return ['lookArea must be an object']
  const { size } = raw
  if (size === undefined) return []
  return Array.isArray(size) && size.length === 2 && size.every(v => isNum(v) && v > 0) ? []
    : ['lookArea.size must be [x, y] in mm, both more than 0']
}

/** The frame turned so that its +Z is this face's outward normal; on a side its +Y is up the part. */
const S = Math.SQRT1_2
const TURN_TO_FACE = Object.freeze({
  '+z': IDENTITY,
  '-z': Object.freeze({ x: 1, y: 0, z: 0, w: 0 }),
  '+x': Object.freeze({ x: 0.5, y: 0.5, z: 0.5, w: 0.5 }),
  '-x': Object.freeze({ x: 0.5, y: -0.5, z: -0.5, w: 0.5 }),
  '-y': Object.freeze({ x: S, y: 0, z: 0, w: S }),
  '+y': Object.freeze({ x: 0, y: S, z: S, w: 0 }),
})

/**
 * Where a frame stands for a point touched on a box: on the face the point lies on,
 * looking out of it, at whole mm (a finger is no finer).
 *
 * @param {{x:number,y:number,z:number}} point  in the box's own frame, mm (origin = its centre)
 * @param {{x:number,y:number,z:number}} size   of the box, mm
 * @returns {Pose}  local to the box
 */
export function poseOnFace(point, size) {
  const depth = (a) => Math.abs(size[a] / 2 - Math.abs(point[a]))
  const axis = AXES.reduce((best, a) => (depth(a) < depth(best) ? a : best))
  const position = { x: 0, y: 0, z: 0 }
  for (const a of AXES) position[a] = Math.max(-size[a] / 2, Math.min(size[a] / 2, Math.round(point[a])))
  position[axis] = (point[axis] < 0 ? -1 : 1) * size[axis] / 2
  return { position, rotation: { ...TURN_TO_FACE[`${point[axis] < 0 ? '-' : '+'}${axis}`] } }
}

/**
 * The way the face of a box looks that faces a point outside it.
 * @param {{x:number,y:number,z:number}} point  in the box's own frame, mm
 * @param {{x:number,y:number,z:number}} size   of the box, mm
 * @returns {{x:number,y:number,z:number,w:number}}  its +Z out of the face, X and Y along its edges
 */
export function faceTowards(point, size) {
  const outside = a => Math.abs(point[a]) - size[a] / 2
  const axis = AXES.reduce((best, a) => (outside(a) > outside(best) ? a : best))
  return { ...TURN_TO_FACE[`${point[axis] < 0 ? '-' : '+'}${axis}`] }
}

/**
 * The rectangle a stroke draws on a box: on the face where the stroke started, from corner to
 * corner, at whole mm and never over the edge of the face.
 *
 * @param {{x:number,y:number,z:number}} from  where the stroke started, in the box's own frame, mm
 * @param {{x:number,y:number,z:number}} to    where it is now
 * @param {{x:number,y:number,z:number}} size  of the box, mm
 * @returns {{pose: Pose, size: [number, number]}}  `size` along the frame's X and Y; a 0 is a line, not a rectangle
 */
export function rectOnFace(from, to, size) {
  const { position: a, rotation } = poseOnFace(from, size)
  const normal = rotateVec3({ x: 0, y: 0, z: 1 }, rotation)
  const b = { ...a }
  for (const k of AXES) if (Math.abs(normal[k]) < 0.5) b[k] = Math.max(-size[k] / 2, Math.min(size[k] / 2, Math.round(to[k])))
  const along = way => Math.round(Math.abs(AXES.reduce((sum, k) => sum + rotateVec3(way, rotation)[k] * (b[k] - a[k]), 0)) * 1000) / 1000
  return {
    pose: { position: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 }, rotation },
    size: [along({ x: 1, y: 0, z: 0 }), along({ x: 0, y: 1, z: 0 })],
  }
}

/**
 * The world pose a layout gives an entity: its own, under each parent up to one that
 * stands in the world. Null when one of them has no position written, or hangs from a
 * robot's arm, whose pose the layout does not hold.
 *
 * @param {Map<string, any>} byRef  the layout's entities
 * @param {any} entity
 * @returns {import('../types/one-of').OneOf<{pose: Pose}|{stops: any}>}  `stops` = the entity that gives no pose
 */
export function layoutWorldPose(byRef, entity) {
  /** @type {Pose} */
  let pose = { position: { x: 0, y: 0, z: 0 }, rotation: { ...IDENTITY } }
  for (let e = entity, left = byRef.size + 1; e; e = e.parentRef == null ? null : byRef.get(e.parentRef)) {
    const at = e.position
    if (left-- === 0 || e.robotRole != null || !at || !AXES.every(a => isNum(at[a]))) return { stops: e }
    const turn = e.rotation ?? IDENTITY
    const moved = rotateVec3(pose.position, turn)
    pose = { position: { x: at.x + moved.x, y: at.y + moved.y, z: at.z + moved.z }, rotation: quatMul(turn, pose.rotation) }
  }
  return { pose }
}

/**
 * The four corners of the rectangle in the world, in order around it, and the way it
 * faces. THE one definition: the check judges these corners and the 3D frame draws them.
 *
 * @param {number[]} size  mm
 * @param {Pose} pose      of the place, in the world
 * @param {number} [grow]  mm wider on all four sides
 */
export function lookRectangle(size, { position, rotation }, grow = 0) {
  const [hx, hy] = size.map(s => s / 2 + grow)
  const corners = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]].map(([x, y]) => {
    const w = rotateVec3({ x, y, z: 0 }, rotation)
    return { x: position.x + w.x, y: position.y + w.y, z: position.z + w.z }
  })
  return { corners, normal: rotateVec3({ x: 0, y: 0, z: 1 }, rotation) }
}
