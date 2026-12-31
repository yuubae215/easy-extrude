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

/**
 * A world length standing on its own, away from a heading that names the unit
 * (a label in the 3D view, the status bar): the number and the unit together.
 *
 * @param {number} length  in world units (mm)
 */
export const lengthText = (length) => `${panelNumber(length)} ${WORLD_LENGTH_UNIT}`

/**
 * What the size fields say of the other way to change a size, by pulling a face — in the words of the
 * input the device has (原則 #13 / PR #515 review). A fine pointer has the Tab
 * and E keys; on touch, Edit and Face are toolbar buttons and a tapped face
 * starts the extrude by itself (AppController's face-tap auto-start), so the
 * drag is the whole gesture; a tap leaves it held for a number (#621).
 */
export const SIZE_CHANGE_NOTE = Object.freeze({
  fine:   'Type a size, or pull a face: Edit mode (Tab), pick a face, then Extrude (E).',
  coarse: 'Type a size, or pull a face: tap Edit, then Face, then drag it.',
})

/** What the size fields of a tray say: which of its two sizes takes the walls along (#621). */
export const TRAY_SIZE_NOTE = 'The walls and the bottom keep their thickness when an outer size changes. An inner size changes them.'

/** @param {boolean} finePointer  `hasFinePointer()` */
export const sizeChangeNote = (finePointer) => SIZE_CHANGE_NOTE[finePointer ? 'fine' : 'coarse']
