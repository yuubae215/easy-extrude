/**
 * putPlace (domain) — WHERE A PART IS PUT DOWN: a coordinate frame that carries
 * `putPlace: {turns?}` (ADR-214), as a camera is a frame that carries `camera`.
 *
 * The frame is the place: the part stands on the frame's origin, along its +Z, with the
 * part's own X along the frame's X. That one direction is what is asked. `turns` are the
 * other directions the next step accepts, in degrees about +Z; absent = nobody has said
 * that another direction is fine, and the answer says so.
 *
 * Not a body: it touches nothing and is not sent to the grasp search.
 *
 * Pure (no THREE / no DOM).
 * @module domain/putPlace
 */

import { rotateVec3, quatMul } from './rotateVec3.js'

/** The directions a place may accept besides its own, degrees about +Z. A box has no others that stand square. */
export const PUT_TURNS = Object.freeze([90, 180, 270])

/**
 * True for a layout entity that is a place to put a part down.
 * @param {any} entity
 * @returns {boolean}
 */
export const isPutPlace = (entity) => entity?.type === 'CoordinateFrame' && entity.putPlace != null

/**
 * Why a stored `putPlace` cannot be read; empty = readable.
 * @param {any} raw
 * @returns {string[]}
 */
export function putPlaceIssues(raw) {
  if (typeof raw !== 'object' || Array.isArray(raw)) return ['putPlace must be an object']
  const { turns } = raw
  if (turns === undefined) return []
  return Array.isArray(turns) && turns.every(t => PUT_TURNS.includes(t)) && new Set(turns).size === turns.length ? []
    : [`putPlace.turns must list each of ${PUT_TURNS.join(', ')} (degrees) at most once`]
}

/**
 * Where the part stands when it is put down here.
 * @param {import('./lookPlace.js').Pose} place  of the frame, in the world
 * @param {{x:number,y:number,z:number}} size    of the part, mm
 * @param {number} turn                          degrees about the place's +Z
 * @returns {import('./lookPlace.js').Pose}      of the part's centre
 */
export function partPutDown(place, size, turn) {
  const half = turn * Math.PI / 360
  const up = rotateVec3({ x: 0, y: 0, z: size.z / 2 }, place.rotation)
  return {
    position: { x: place.position.x + up.x, y: place.position.y + up.y, z: place.position.z + up.z },
    rotation: quatMul(place.rotation, { x: 0, y: 0, z: Math.sin(half), w: Math.cos(half) }),
  }
}
