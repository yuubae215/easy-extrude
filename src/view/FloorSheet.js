/**
 * FloorSheet — how much of the bottom edge the requirements panel (the floor)
 * takes on a narrow layout (ADR-200). Pure: the chosen size is stored
 * (`uiStore.context.floorSize`), what is on screen is derived from it here.
 *
 * On a phone the panel had one height, so looking at the 3D view meant closing
 * it, and reading the questions meant doing with one item at a time (#492).
 *
 * A wide layout has one height and ignores the size: the panel leaves enough of
 * the 3D view there.
 *
 * On a narrow layout Document intake stands in the same place with the same three
 * heights (ADR-202): it used to cover the whole 3D view, where its sliders draw.
 * Two sheets share the place and one is in front (`sheetInFront`). The bar that tries a value
 * (ADR-209) stands there too, on a wide layout as well, with one height of its own.
 */

/** The size a person picks. */
export const FLOOR_SIZE = Object.freeze({
  /** The title row only. */
  FOLDED: 'folded',
  /** The height the panel opens at. */
  HALF:   'half',
  /** Up to just below the view gizmo — the 3D view is never covered whole (ADR-106 D1). */
  LARGE:  'large',
})

/** What the bottom edge holds: a size, or nothing. */
export const FLOOR_STANCE = Object.freeze({ CLOSED: 'closed', ...FLOOR_SIZE })

/** Small to large — the order the ▾ / ▴ buttons and the drag step through. */
const ORDER = Object.freeze([FLOOR_SIZE.FOLDED, FLOOR_SIZE.HALF, FLOOR_SIZE.LARGE])

/** @param {string} size @returns {string} the same size; throws on an undeclared one (原則 #31) */
export function floorSizeOrThrow(size) {
  if (!ORDER.includes(size)) throw new Error(`FloorSheet: undeclared panel size "${size}"`)
  return size
}

/**
 * The size one step up (+1) or down (-1); the same size at the end.
 * @param {string} size
 * @param {1 | -1} step
 */
export function steppedSize(size, step) {
  const at = ORDER.indexOf(floorSizeOrThrow(size))
  return ORDER[Math.min(ORDER.length - 1, Math.max(0, at + step))]
}

/** A tap on the title row: folded opens to half, anything else folds. @param {string} size */
export function toggledSize(size) {
  return floorSizeOrThrow(size) === FLOOR_SIZE.FOLDED ? FLOOR_SIZE.HALF : FLOOR_SIZE.FOLDED
}

/** Faster than this at release (px/ms) is a flick, not a placement. */
const FLICK_SPEED = 0.4

/**
 * The height a dragged sheet settles at when the finger lifts (ADR-200 D5): the nearest
 * one, or — on a flick — the next one the way the finger was going.
 *
 * @param {{ at: number, speed: number, tops: Record<string, number> }} p  `at` = the sheet's
 *   top edge above the window's bottom (px), `speed` = upwards, px/ms, `tops` = the top edge of each `FLOOR_SIZE`
 * @returns {string} a `FLOOR_SIZE`
 */
export function sizeOnRelease({ at, speed, tops }) {
  if (speed > FLICK_SPEED)  return ORDER.find(size => tops[size] > at) ?? FLOOR_SIZE.LARGE
  if (speed < -FLICK_SPEED) return ORDER.findLast(size => tops[size] < at) ?? FLOOR_SIZE.FOLDED
  return ORDER.reduce((best, size) => Math.abs(tops[size] - at) < Math.abs(tops[best] - at) ? size : best)
}

/** Who can stand at the bottom edge of a narrow layout. */
export const SHEET = Object.freeze({ REQUIREMENTS: 'requirements', INTAKE: 'intake', VALUE: 'value', STEP: 'step' })

/**
 * The sheet in front on a narrow layout, or null when neither is open. The one behind
 * stays mounted with what was typed in it, and is in front again when the other closes.
 *
 * @param {{ stepImport?: object|null, context: {active: boolean, valueBar?: object|null}, docIntake: object|null, docIntakeSheet: {behind: boolean} }} state
 * @returns {string|null} a `SHEET`
 */
export function sheetInFront(state) {
  if (state.stepImport) return SHEET.STEP
  if (state.context.valueBar) return SHEET.VALUE
  if (state.docIntake && !(state.docIntakeSheet.behind && state.context.active)) return SHEET.INTAKE
  return state.context.active ? SHEET.REQUIREMENTS : null
}

/**
 * Is this sheet open but behind another one? On a wide layout the sheets stand apart, except
 * that a STEP file being imported stands in the requirements panel's place (ADR-217 D2).
 */
export function sheetIsBehind(state, sheet, narrow) {
  const front = sheetInFront(state)
  if (front === null || front === sheet) return false
  return narrow || (front === SHEET.STEP && sheet === SHEET.REQUIREMENTS)
}

/**
 * What is on screen. A drawer (Properties / the left list) lies over the 3D view
 * on a narrow layout, so the panel stands folded while one is open — derived, not
 * written, so closing the drawer gives back the size the person picked.
 *
 * The guided story shares the address but has no size to pick: half from its first step to its last.
 *
 * @param {{ stepImport?: object|null, context: {active: boolean, floorSize: string, valueBar?: object|null, lookDrawing?: boolean}, demo: {active: boolean},
 *           docIntake: object|null, docIntakeSheet: {size: string, behind: boolean},
 *           nPanelVisible: boolean, outlinerDrawerOpen: boolean }} state  the uiStore state
 * @param {boolean} narrow
 * @returns {string} a `FLOOR_STANCE`
 */
export function floorStance(state, narrow) {
  const front = narrow || state.context.valueBar || state.stepImport ? sheetInFront(state) : state.context.active ? SHEET.REQUIREMENTS : null
  if (!front) return state.demo.active ? FLOOR_STANCE.HALF : FLOOR_STANCE.CLOSED
  if (!narrow) return FLOOR_STANCE.HALF
  if (state.nPanelVisible || state.outlinerDrawerOpen) return FLOOR_STANCE.FOLDED
  if (front === SHEET.STEP) return FLOOR_STANCE.HALF
  // The part is drawn on with a finger: the bar leaves it the screen (ADR-210 D3).
  if (front === SHEET.VALUE) return state.context.lookDrawing ? FLOOR_STANCE.FOLDED : FLOOR_STANCE.HALF
  return floorSizeOrThrow(front === SHEET.INTAKE ? state.docIntakeSheet.size : state.context.floorSize)
}

/** Does the panel show its contents? A folded one gives the Add / Grab row its place back. */
export const floorShowsContents = stance =>
  stance === FLOOR_STANCE.HALF || stance === FLOOR_STANCE.LARGE
