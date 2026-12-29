/**
 * TrayLean: how far the tray leans and to which side, read and written (ADR-235). It is no field of its own: it is the
 * tray's `rotation`, told the way a person sees it on the map. What lies in the tray goes with it (ADR-231).
 *
 * Pure. Degrees; the sides are those of the map, X to the right, Y up.
 *
 * @module context/TrayLean
 */

import { axesOf } from '../robotics/armBody.js'
import { quatMul, rotateVec3 } from '../domain/rotateVec3.js'

const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 })
const DEG = Math.PI / 180
/** The side that is low. */
export const LOW_SIDE = Object.freeze({ LEFT: 'left', RIGHT: 'right', TOP: 'top', BOTTOM: 'bottom' })
/** The steepest that is asked: beyond it nothing lies in a tray. */
export const MOST_LEAN = 60
const TURN = Object.freeze({ [LOW_SIDE.RIGHT]: ['y', 1], [LOW_SIDE.LEFT]: ['y', -1], [LOW_SIDE.TOP]: ['x', -1], [LOW_SIDE.BOTTOM]: ['x', 1] })

/** @typedef {{degrees: number, low: string|null}} Lean  `low`: one of `LOW_SIDE`, the lowest of them; null = it is level */

/** @param {object|null|undefined} rotation @returns {Lean} */
export function leanOf(rotation) {
  const q = rotation ?? IDENTITY, down = rotateVec3({ x: 0, y: 0, z: -1 }, { x: -q.x, y: -q.y, z: -q.z, w: q.w })
  const degrees = Math.round(Math.atan2(Math.hypot(down.x, down.y), -down.z) / DEG * 100) / 100
  if (degrees === 0) return { degrees: 0, low: null }
  return { degrees, low: Math.abs(down.x) >= Math.abs(down.y) ? (down.x > 0 ? LOW_SIDE.RIGHT : LOW_SIDE.LEFT) : (down.y > 0 ? LOW_SIDE.TOP : LOW_SIDE.BOTTOM) }
}

/** Can the lean be written? Not where the place is a value of its own, or where what the tray stands on leans already. @param {object|undefined} written  as in the document @param {object|undefined} inWorld  the same, resolved */
export function canLean(written, inWorld) {
  const numbers = (/** @type {object} */ o, /** @type {string[]} */ keys) => keys.every(k => Number.isFinite(o?.[k]))
  if (!numbers(written?.position, ['z']) || !(written.rotation == null || numbers(written.rotation, ['x', 'y', 'z', 'w']))) return false
  const [a, b] = [leanOf(written.rotation), leanOf(inWorld?.rotation)]
  return Math.abs(a.degrees - b.degrees) < 0.02 && a.low === b.low
}

/**
 * The tray leaned so far to that side, still turned about the upright as it was, its lowest corner as high as before.
 * @param {{position: object, rotation?: object|null, dimensions: {x: number, y: number, z: number}}} tray @param {Lean} lean
 */
export function withLean(tray, { degrees, low }) {
  const was = tray.rotation ?? IDENTITY, long = Math.hypot(was.z, was.w)
  const upright = long < 1e-9 ? IDENTITY : { x: 0, y: 0, z: was.z / long, w: was.w / long }
  const [axis, sign] = TURN[low ?? LOW_SIDE.RIGHT], half = degrees * DEG / 2
  const rotation = quatMul(upright, { x: 0, y: 0, z: 0, [axis]: sign * Math.sin(half), w: Math.cos(half) })
  const below = (/** @type {object} */ q) => axesOf(q).reduce((sum, a, i) => sum + Math.abs(a[2]) * tray.dimensions[['x', 'y', 'z'][i]] / 2, 0)
  const { rotation: _was, ...rest } = tray, position = { ...tray.position, z: Math.round((tray.position.z - below(was) + below(rotation)) * 1000) / 1000 }
  return Math.abs(rotation.w) === 1 ? { ...rest, position } : { ...rest, position, rotation }
}
