/**
 * carriedFrames — what hangs on a robot's hand (a wrist camera, whatever hangs on it), measured
 * from the hand: wherever the arm shows its hand, these are drawn with it (ADR-214, ADR-215 D4).
 *
 * @module domain/carriedFrames
 */
import { rotateVec3, quatMul } from './rotateVec3.js'

const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })

/**
 * @typedef {{position: {x:number,y:number,z:number}, rotation: {x:number,y:number,z:number,w:number}}} Pose
 */

/** `inner`, told in the frame that `outer` is told in. @param {Pose} outer @param {Pose} inner @returns {Pose} */
export function composePose(outer, inner) {
  const p = rotateVec3(inner.position, outer.rotation)
  return {
    position: { x: outer.position.x + p.x, y: outer.position.y + p.y, z: outer.position.z + p.z },
    rotation: quatMul(outer.rotation, inner.rotation),
  }
}

/**
 * @param {string} handId
 * @param {Array<{id: string, parentId: string|null, position: Pose['position']|null|undefined, rotation?: Pose['rotation']|null}>} frames
 * @returns {Map<string, Pose>}  frame id → its pose in the hand's frame, parents first; one whose place is not known is
 *   left out with all that hangs on it
 */
export function carriedFrames(handId, frames) {
  const carried = new Map()
  const walk = (parentId, parentPose) => {
    for (const f of frames) {
      if (f.parentId !== parentId || carried.has(f.id) || ![f.position?.x, f.position?.y, f.position?.z].every(Number.isFinite)) continue
      const own = { position: f.position, rotation: f.rotation ?? IDENTITY }
      const pose = parentPose ? composePose(parentPose, own) : own
      carried.set(f.id, pose)
      walk(f.id, pose)
    }
  }
  walk(handId, null)
  return carried
}
