/**
 * turnedRotation — a rotation written as turns, so that an angle can be a value (ADR-241).
 *
 * A quaternion has no number that means "how far it leans", and none of its four can be decided
 * on. Written `{ from, turns: [{ about, by }] }`, it starts at `from` and is turned about its own
 * axes, one after the other, `by` degrees each; `by` is a number like any other in a layout.
 *
 * Pure (no THREE / no DOM).
 * @module domain/turnedRotation
 */
import { quatMul } from './rotateVec3.js'

/** @typedef {{x: number, y: number, z: number, w: number}} Quat */
/** @typedef {{from: Quat, turns: {about: 'x'|'y'|'z', by: any}[]}} Turned */

/** Is a rotation written as turns? @param {any} rotation @returns {rotation is Turned} */
export const isTurned = (rotation) => Array.isArray(rotation?.turns)

/** @param {'x'|'y'|'z'} about @param {number} degrees @returns {Quat} */
function turn(about, degrees) {
  const half = degrees * Math.PI / 360
  return { x: 0, y: 0, z: 0, [about]: Math.sin(half), w: Math.cos(half) }
}

/** Where the turns leave it, their angles read. No turn at all gives `from` as written. @param {Turned} rotation @returns {Quat} */
export const quatOfTurns = ({ from, turns }) => turns.reduce((q, { about, by }) => (by === 0 ? q : quatMul(q, turn(about, by))), from)
