/**
 * LineStance — what "provisional" and "final" mean for an end user's criteria
 * (ADR-196 D3, Issue #518).
 *
 * The person chose not to add a provisional mark to values: the line's existing
 * states already are the distinction. While the line is being heard, every saved
 * answer is **provisional** — anyone may move it, and a value pulled on a slider
 * or a radar is as provisional as a typed one. Once every end user agrees, the
 * line is **final**, and it moves only by a proposal the others approve
 * (ADR-165 D5). This module only gives those states their words, in one place,
 * for the hearing steps and the line section alike.
 *
 * @module view/LineStance
 */
import { LINE_STATUS } from '../context/CriteriaLine.js'

export const LINE_STANCE = Object.freeze({ PROVISIONAL: 'provisional', FINAL: 'final' })

/** @type {Readonly<Record<string, string>>} — every line status declares its stance (原則 #31). */
const STANCE_BY_STATUS = Object.freeze({
  [LINE_STATUS.HEARING]:         LINE_STANCE.PROVISIONAL,
  [LINE_STATUS.AGREED]:          LINE_STANCE.FINAL,
  [LINE_STATUS.CHANGE_PROPOSED]: LINE_STANCE.FINAL,
})

/** @param {string} status — a `LINE_STATUS` value */
export function stanceOfStatus(status) {
  const s = STANCE_BY_STATUS[status]
  if (!s) throw new Error(`[LineStance] no stance declared for line status "${status}"`)
  return s
}

/** The words of each stance. */
export const STANCE_WORDS = Object.freeze({
  [LINE_STANCE.PROVISIONAL]: Object.freeze({
    label:  'Provisional',
    detail: 'Saved values are provisional until every end user agrees — set them roughly now and change them freely.',
  }),
  [LINE_STANCE.FINAL]: Object.freeze({
    label:  'Final',
    detail: 'Agreed — a change now is a proposal the other end users approve.',
  }),
})
