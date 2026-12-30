/**
 * FrameOrigin — a coordinate frame as a measurement sees it: its origin, and
 * what it is called (ADR-220 D11). The base of a robot also has the flange of
 * its arm (D12), which is no frame of the scene.
 *
 * A frame keeps only its offset from its parent; where it stands is the scene's
 * to say. So the scene makes one of these on asking (`SceneService.measurableObject`),
 * and a measurement names its points as vertices: 0 = the origin, 1 = the flange.
 */
import { isOriginFrame } from './originFrame.js'
import { isRobotBaseFrame, isRobotTcpFrame, robotNameOf } from './robotFrames.js'

/** What a point of a frame is. */
export const FRAME_POINT = Object.freeze({
  ORIGIN: 'origin',
  BASE:   'base',     // the origin of a robot's base
  TCP:    'tcp',      // the origin of its tool centre point
  FLANGE: 'flange',   // where the hand is bolted on
})

export class FrameOrigin {
  /**
   * @param {import('./CoordinateFrame.js').CoordinateFrame} frame
   * @param {import('three').Vector3} position  where its origin is in the world
   * @param {{name: string}|null|undefined} parent
   * @param {import('three').Vector3|null} [flange]  where the flange of its arm is, for a robot's base
   */
  constructor(frame, position, parent, flange = null) {
    this.id = frame.id
    /** A box's own Origin sits inside the box: it is for a point that was asked for, not in front of the faces. */
    this.ofBody = isOriginFrame(frame)
    const tcp = isRobotTcpFrame(frame)
    /** Whose point it is: a box's own Origin is the box's, a tcp is its robot's. */
    this.name = tcp && parent ? robotNameOf(parent) : isRobotBaseFrame(frame) ? robotNameOf(frame) : this.ofBody && parent ? parent.name : frame.name
    const at = (p) => Object.freeze({ position: p.clone() })
    this.vertices = Object.freeze(flange ? [at(position), at(flange)] : [at(position)])
    this._origin = isRobotBaseFrame(frame) ? FRAME_POINT.BASE : tcp ? FRAME_POINT.TCP : FRAME_POINT.ORIGIN
  }

  /** What vertex `index` is. @param {number} index */
  pointAt(index) { return index === 0 ? this._origin : FRAME_POINT.FLANGE }

  /** The same frame while its flange cannot be pointed at. @returns {FrameOrigin} */
  withoutFlange() {
    return Object.assign(Object.create(FrameOrigin.prototype), this, { vertices: Object.freeze([this.vertices[0]]) })
  }
}
