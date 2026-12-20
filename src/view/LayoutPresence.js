/**
 * LayoutPresence — how many things a requirements file puts in the 3D view, and
 * the words for it (ADR-194 D3).
 *
 * A requirements file's 3D contents are derived from its own layout (ADR-049
 * invariant 9): Robot Cell — Simple has none, Multi-party Conflict has one zone,
 * Robotics Checks has a whole cell. Nothing on screen said so, so a blank 3D view
 * after loading Simple read as "the 3D stopped working" (2026-12-20). The count
 * is a fact of the compiled file; the card and the view say the same words from
 * this one place.
 */

/**
 * The number of things the compiled file puts in the 3D view.
 * @param {{layoutDsl?: {entities?: unknown[]}}|null|undefined} compiled — `compileContext()` output
 * @returns {number}
 */
export function layoutCountOf(compiled) {
  return compiled?.layoutDsl?.entities?.length ?? 0
}

/**
 * The card's line: what loading this file shows in 3D.
 * @param {number} n
 * @returns {string}
 */
export function layoutWords(n) {
  if (!Number.isInteger(n) || n < 0) throw new Error(`layoutWords: not a count: ${n}`)
  if (n === 0) return 'No 3D layout — requirements only'
  return n === 1 ? '3D: 1 thing to show' : `3D: ${n} things to show`
}

/** The 3D view's note when a loaded file has no layout and nothing is in the scene. */
export const NO_LAYOUT_NOTE = Object.freeze({
  headline: 'Nothing to show in 3D',
  detail:   'This requirements file has no 3D layout — its requirements are in the panel below. '
          + 'Add things with + Add, or choose a template with a layout (Robotics Checks has a whole cell).',
})

/**
 * Whether the 3D view says the note: a file is loaded, it brings no layout, and
 * the scene holds nothing (things added by hand make the note untrue).
 * @param {{docLayoutCount: number|null|undefined, itemCount: number}} facts
 * @returns {boolean}
 */
export function noLayoutNoteVisible({ docLayoutCount, itemCount }) {
  return docLayoutCount === 0 && itemCount === 0
}
