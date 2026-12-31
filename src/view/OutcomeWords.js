/**
 * OutcomeWords — what the results screen says (ADR-254). Pure.
 */
import { OUTCOME_BASIS, OUTCOME_STAGE } from '../context/Outcomes.js'

export const STAGE_WORD = Object.freeze({ [OUTCOME_STAGE.DECIDED]: 'When decided', [OUTCOME_STAGE.RAN]: 'After running' })
export const BASIS_WORD = Object.freeze({ [OUTCOME_BASIS.DERIVED]: 'calculated', [OUTCOME_BASIS.DECLARED]: 'entered', [OUTCOME_BASIS.MEASURED]: 'measured' })

const OP = Object.freeze({ '<=': '≤', '>=': '≥', '==': '=', '<': '<', '>': '>' })

/** @param {number} n */
export const numberWords = n => n.toLocaleString('en-US', Math.abs(n) >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 3 })

/** `≤ 5.8 s`, and whose it is where several people expect something. */
export function expectedWords(number) {
  const all = number.expected ?? []
  return all.map(e => `${OP[e.op] ?? e.op} ${numberWords(e.value)}${number.unit ? ` ${number.unit}` : ''}${all.length > 1 && e.by ? ` (${e.by})` : ''}`)
}

/** `3 of 4 met · 2 blank` */
export function metWords({ met, missed, blank }) {
  const asked = met + missed
  if (asked + blank === 0) return 'Nothing was expected in numbers'
  return [asked ? `${met} of ${asked} met` : null, blank ? `${blank} blank` : null].filter(Boolean).join(' · ')
}

/** `production eng`: a job as words. @param {string|undefined} role */
export const jobWords = role => (role ? role.replace(/[A-Z]/g, c => ` ${c.toLowerCase()}`) : 'job not said')

/** What was typed into a box: a number, nothing, or something that is no number (NaN). */
export function typedNumber(text) {
  const t = text.normalize('NFKC').replace(/,/g, '').trim()
  return t === '' ? null : /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN
}
