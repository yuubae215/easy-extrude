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

/**
 * What is on screen. A drawer (Properties / the left list) lies over the 3D view
 * on a narrow layout, so the panel stands folded while one is open — derived, not
 * written, so closing the drawer gives back the size the person picked.
 *
 * The tutorial's Inspector shares the address but has no size to pick: always half.
 *
 * @param {{ context: {active: boolean, floorSize: string}, demo: {inspectorTab: string|null},
 *           nPanelVisible: boolean, outlinerDrawerOpen: boolean }} state  the uiStore state
 * @param {boolean} narrow
 * @returns {string} a `FLOOR_STANCE`
 */
export function floorStance(state, narrow) {
  if (!state.context.active) return state.demo.inspectorTab ? FLOOR_STANCE.HALF : FLOOR_STANCE.CLOSED
  if (!narrow) return FLOOR_STANCE.HALF
  if (state.nPanelVisible || state.outlinerDrawerOpen) return FLOOR_STANCE.FOLDED
  return floorSizeOrThrow(state.context.floorSize)
}

/** Does the panel show its contents? A folded one gives the Add / Grab row its place back. */
export const floorShowsContents = stance =>
  stance === FLOOR_STANCE.HALF || stance === FLOOR_STANCE.LARGE
