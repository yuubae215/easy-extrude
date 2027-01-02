/**
 * LayoutPresence — how many things a requirements file puts in the 3D view, and
 * the words for it (ADR-194 D3).
 *
 * A requirements file's 3D contents are derived from its own layout (ADR-049
 * invariant 9): a blank document has none, Robot Cell — Simple has a workpiece,
 * Robotics Checks has a whole cell. Nothing on screen said so, so a blank 3D view
 * after loading a file without one read as "the 3D stopped working" (2026-12-20). The count
 * is a fact of the compiled file; the card and the view say the same words from
 * this one place.
 */

import { isRobotFlangeFrame } from '../domain/robotFrames.js'
import { TOOLBAR } from './ToolbarPresence.js'
import { FLOOR_STANCE } from './FloorSheet.js'

/**
 * The number of things the compiled file puts in the 3D view.
 * @param {{layoutDsl?: {entities?: unknown[]}}|null|undefined} compiled — `compileContext()` output
 * @returns {number}
 */
export function layoutCountOf(compiled) {
  // A flange is a point of its arm (ADR-275): the arm is counted, by its base.
  return compiled?.layoutDsl?.entities?.filter((/** @type {any} */ e) => !isRobotFlangeFrame(e)).length ?? 0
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

/**
 * The 3D view's note when a loaded file has no layout and nothing is in the scene.
 * Where to find + Add follows how the toolbar stands (PR #519 review): on a phone
 * the Add row yields to the open requirements panel (ADR-194 D1), so the note
 * must not point at a row that is not drawn — it says how to get it back. The
 * words come from the toolbar's presence, so if ADR-194's open decision
 * (PhoneHidesAddWhileThePanelIsOpen) changes, the note follows the screen.
 * @param {string} toolbar — a `TOOLBAR` value
 * @returns {{headline: string, detail: string}}
 */
export function noLayoutNote(toolbar) {
  if (!Object.values(TOOLBAR).includes(toolbar)) throw new Error(`noLayoutNote: unknown toolbar presence: ${toolbar}`)
  const add = toolbar === TOOLBAR.YIELDED
    ? 'Close the requirements panel to get + Add back'
    : 'Add things with + Add'
  return {
    headline: 'Nothing to show in 3D',
    detail:   'This requirements file has no 3D layout — its requirements are in the panel below. '
            + `${add}, or choose a template with a layout (Robotics Checks has a whole cell).`,
  }
}

/**
 * Whether the 3D view says the note: a file is loaded, it brings no layout, the
 * scene holds nothing (things added by hand make the note untrue), and no
 * document drawer is over the view (the Document intake covers the 3D view on a
 * phone, and the note showed through it — found on 2026-12-21's phone shots).
 * A large requirements panel (ADR-200) leaves only the view gizmo's strip, which
 * has no room for the note: it lay over the panel's tabs.
 * @param {{docLayoutCount: number|null|undefined, itemCount: number, docIntakeOpen: boolean,
 *          floor: string}} facts  `floor` is a `FLOOR_STANCE`
 * @returns {boolean}
 */
export function noLayoutNoteVisible({ docLayoutCount, itemCount, docIntakeOpen, floor }) {
  if (typeof docIntakeOpen !== 'boolean') throw new Error('noLayoutNoteVisible: docIntakeOpen must be declared (true/false)')
  if (!Object.values(FLOOR_STANCE).includes(floor)) throw new Error(`noLayoutNoteVisible: unknown panel stance: ${floor}`)
  return docLayoutCount === 0 && itemCount === 0 && !docIntakeOpen && floor !== FLOOR_STANCE.LARGE
}
