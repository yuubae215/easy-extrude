/**
 * FrameOrigin — a coordinate frame as a measurement sees it: one point, its
 * origin, and what it is called (ADR-220 D11).
 *
 * A frame keeps only its offset from its parent; where it stands is the scene's
 * to say. So the scene makes one of these on asking (`SceneService.measurableObject`),
 * and a measurement names it as the frame's first and only vertex.
 */
import { isOriginFrame } from './originFrame.js'

export class FrameOrigin {
  /**
   * @param {import('./CoordinateFrame.js').CoordinateFrame} frame
   * @param {import('three').Vector3} position  where its origin is in the world
   * @param {{name: string}|null|undefined} parent
   */
  constructor(frame, position, parent) {
    this.id = frame.id
    /** A box's own Origin sits inside the box: it is for a point that was asked for, not in front of the faces. */
    this.ofBody = isOriginFrame(frame)
    /** Whose origin it is: a box's own Origin is the box's. */
    this.name = this.ofBody && parent ? parent.name : frame.name
    this.vertices = Object.freeze([Object.freeze({ position: position.clone() })])
  }
}
