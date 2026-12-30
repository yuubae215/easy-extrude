/**
 * The words of the approvals on record (ADR-256).
 */
import { APPROVAL_OF } from '../context/Approvals.js'
import { decisionWords, unitOfVariable, valueWords } from './RangeWords.js'

const two = (/** @type {number} */ n) => String(n).padStart(2, '0')

/** The time of an approval on the reader's own clock, to the minute: `2026-12-31 09:30`. @param {string} at */
export function timeWords(at) {
  const t = new Date(at)
  return `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())} ${two(t.getHours())}:${two(t.getMinutes())}`
}

/**
 * What was approved.
 * @param {import('../context/Approvals.js').ApprovalEntry} entry
 * @param {{ref: string, unit?: string}[]} variables
 */
export function approvedWords({ of, decision, target }, variables) {
  if (of.kind === APPROVAL_OF.CRITERIA) return `End users' criteria v${of.version}`
  return of.kind === APPROVAL_OF.PROPOSAL ? `Proposed change to ${target}` : decisionWords(decision, variables)
}

/**
 * What a row that no longer stands was given for.
 * @param {import('../context/Approvals.js').Approval} row
 * @param {{ref: string, unit?: string}[]} variables
 */
export const beforeWords = ({ values }, variables) => values
  ? `for ${Object.entries(values).map(([ref, v]) => `${ref} = ${valueWords(v, unitOfVariable(variables, ref))}`).join(', ')}, changed since`
  : 'before the answers were changed'
