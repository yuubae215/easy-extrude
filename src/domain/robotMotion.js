/**
 * robotMotion (domain): how fast an arm is told to move, declared on the robot's base
 * (`motion`, ADR-228). It is what the program sets, not what the arm could do at most; that is said
 * by one number of its own, `jointAccelerationLimit` (ADR-254), for no data sheet of these arms gives it.
 *
 * Every number may be missing on its own, and a missing one stays missing: whoever needs it
 * says which (原則 #31). Never filled in from the robot's model, for the model does not know the program.
 *
 * Pure.
 *
 * @module domain/robotMotion
 */

/** Each number, as it is asked for. */
const NEEDED = Object.freeze({
  jointSpeed:        'how fast the leading joint turns (°/s)',
  jointAcceleration: 'how fast the leading joint speeds up (°/s²)',
  lineSpeed:         'how fast the hand goes on a straight line (mm/s)',
  lineAcceleration:  'how fast the hand speeds up on a straight line (mm/s²)',
  pictureTime:       'how long the arm stands still for the picture (s)',
  jointAccelerationLimit: 'how fast a joint of this arm may speed up at most (°/s²)',
})
const MAY_BE_ZERO = 'pictureTime'

/** @typedef {{jointSpeed: number, jointAcceleration: number, lineSpeed: number, lineAcceleration: number, pictureTime: number, jointAccelerationLimit: number}} RobotMotion */

/**
 * @param {any} raw  the base entity's `motion`, its markers resolved
 * @returns {{motion: Partial<RobotMotion>, missing: Record<string, string>}}  `missing`: in words, by name; what is no usable number is missing too
 */
export function readMotion(raw) {
  const motion = {}, missing = /** @type {Record<string, string>} */ ({})
  for (const [key, words] of Object.entries(NEEDED)) {
    const value = raw?.[key]
    if (typeof value === 'number' && Number.isFinite(value) && (value > 0 || (key === MAY_BE_ZERO && value === 0))) motion[key] = value
    else missing[key] = words
  }
  return { motion, missing }
}
