/**
 * OpeningMath — the picture and the words for a size read against a 3D thing
 * (ADR-195 D2/D3, Issue #518: decide the gripper opening against the workpiece).
 *
 * Pure: no THREE, no DOM. `OpeningPreviewView` draws `jawsFor`; the question card
 * says `openingWords` and moves its slider over `openingRange`.
 *
 * This is presentation derived on the client (principle #29): it says how the
 * opening compares with the thing, in millimetres, and judges nothing — the
 * check `a_gripper_env` is still judged by the engine from the answered value.
 *
 * @module view/OpeningMath
 */

/** Jaw plate thickness in mm (a picture, not a gripper spec). */
export const JAW_THICKNESS_MM = 6

/**
 * The slider's range for a thing `across` mm wide: from closed to well past the
 * thing, so both "too narrow" and "plenty of room" can be seen.
 * @param {number} across — the thing's size along the axis, mm
 * @returns {{min: number, max: number, step: number}}
 */
export function openingRange(across) {
  if (!(across > 0)) throw new Error(`openingRange: not a size: ${across}`)
  return { min: 0, max: Math.ceil(Math.max(across * 2, across + 50) / 10) * 10, step: 1 }
}

/**
 * Two jaw plates in the thing's own frame (origin at its centre): one on each
 * side along `axis`, their inner faces `opening` mm apart, each as large as the
 * thing's other two sides.
 * @param {{size: {x:number,y:number,z:number}, axis: 'x'|'y'|'z', opening: number}} p
 * @returns {Array<{offset: {x:number,y:number,z:number}, dims: {x:number,y:number,z:number}}>}
 */
export function jawsFor({ size, axis, opening }) {
  if (!['x', 'y', 'z'].includes(axis)) throw new Error(`jawsFor: unknown axis: ${axis}`)
  const half = Math.max(0, opening) / 2 + JAW_THICKNESS_MM / 2
  const dims = { ...size, [axis]: JAW_THICKNESS_MM }
  return [-1, 1].map(sign => ({ offset: { x: 0, y: 0, z: 0, [axis]: sign * half }, dims }))
}

/** How the opening stands to the thing — the three cases have different words and tones. */
export const OPENING_FIT = Object.freeze({ WIDER: 'wider', EXACT: 'exact', NARROWER: 'narrower' })

/**
 * @param {number} opening — mm
 * @param {number} across — mm
 * @returns {string} an `OPENING_FIT` value
 */
export function openingFit(opening, across) {
  if (opening > across) return OPENING_FIT.WIDER
  if (opening === across) return OPENING_FIT.EXACT
  return OPENING_FIT.NARROWER
}

/**
 * The card's words: the thing's size, the opening, and the difference.
 * @param {{opening: number, across: number, name: string, axis: string}} p
 * @returns {{thing: string, compare: string, fit: string}}
 */
export function openingWords({ opening, across, name, axis }) {
  const fit = openingFit(opening, across)
  const diff = Math.abs(opening - across)
  const compare = fit === OPENING_FIT.WIDER ? `Opening ${opening} mm — ${diff} mm wider than the ${name.toLowerCase()}`
    : fit === OPENING_FIT.EXACT ? `Opening ${opening} mm — exactly as wide, no room to spare`
    : `Opening ${opening} mm — ${diff} mm narrower: it cannot open around the ${name.toLowerCase()}`
  return { thing: `${name} is ${across} mm across (${axis})`, compare, fit }
}

/**
 * Whether the thing a size is read against is in the 3D view now (PR #520
 * review). The slider draws jaws beside that thing, so with the thing gone
 * (deleted — the scene may be empty, ADR-189) the card offers no slider: it
 * says why and keeps the number box. Asked when the card is drawn, not on each
 * slider step.
 * @param {{objectId: string}} against
 * @param {Array<{id: string}>} sceneItems — the outliner's items (one per 3D object)
 * @returns {boolean}
 */
export function againstInView(against, sceneItems) {
  if (typeof against?.objectId !== 'string') throw new Error('againstInView: against.objectId is required')
  return sceneItems.some(i => i.id === against.objectId)
}

/** What the card says when the thing is not in 3D. */
export function againstMissingWords(name) {
  return `${name} is not in the 3D view, so the opening cannot be shown against it — type the value below.`
}
