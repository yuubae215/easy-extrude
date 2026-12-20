/**
 * PanelNumbers — how a number reads in the Properties panel (#496).
 *
 * The panel printed every value with three decimals and no unit (`250.000`), so
 * a reader could not tell metres from millimetres or a whole number from a
 * rounded one. The unit is stated once, in the section heading; a number keeps
 * up to three decimals and drops trailing zeros (`250`, `12.5`).
 *
 * Pure.
 */

/** The world's length unit (ADR-136: the scene is authored in mm). */
export const WORLD_LENGTH_UNIT = 'mm'
/** Rotations are edited in degrees. */
export const ANGLE_UNIT = '°'

/**
 * @param {number} value
 * @returns {string} up to three decimals, trailing zeros dropped; never "-0"
 */
export function panelNumber(value) {
  if (!Number.isFinite(value)) return String(value)
  const rounded = Number(value.toFixed(3))
  return Object.is(rounded, -0) ? '0' : String(rounded)
}
