/**
 * VariableStanding — one word for where a shared variable stands, in every panel
 * (#483 / #514, ADR-193).
 *
 * The same variable used to read differently in each panel: nothing in the
 * Document tab, `✕ conflict` / `◐ proposed` in the Matrix, `No overlap` /
 * `◐ awaiting approval` / `✓ resolved by` in Properties. This table is the one
 * place those words live; the Document tab, Properties and the Matrix all read
 * it (`src/view/VariableStanding.test.js` asks that they do).
 *
 * Pure and THREE-free. The reading goes through `isSettled` (the one completion
 * predicate — #483), so a Decision that is only proposed is never read as done.
 */
import { isSettled, RESOLUTION } from '../context/PersonaProjection.js'
import { COLOR } from '../theme/tokens.js'

/** Where a variable stands. Four values; an undeclared one throws on read. */
export const STANDING = Object.freeze({
  IN_CONFLICT:       'in-conflict',
  AWAITING_APPROVAL: 'awaiting-approval',
  RESOLVED:          'resolved',
  NO_CONFLICT:       'no-conflict',
})

/**
 * The words and mark of each standing. `open` = there is still something to
 * decide in the requirements panel (the Matrix badge and the Document tab's
 * count both count these).
 */
export const STANDING_WORDS = Object.freeze({
  [STANDING.IN_CONFLICT]:       Object.freeze({ mark: '✕', word: 'in conflict',       tone: COLOR.dangerTone,    open: true }),
  [STANDING.AWAITING_APPROVAL]: Object.freeze({ mark: '◐', word: 'awaiting approval', tone: COLOR.cautionTone,   open: true }),
  [STANDING.RESOLVED]:          Object.freeze({ mark: '✓', word: 'resolved',          tone: COLOR.factTone,      open: false }),
  [STANDING.NO_CONFLICT]:       Object.freeze({ mark: '·', word: 'no conflict',       tone: COLOR.textSecondary, open: false }),
})

/**
 * @param {{inConflict: boolean, resolution: string|null, ref?: string}|null|undefined} summary
 *   one entry of `projectConflictMatrix().variableSummary`; absent = not in conflict
 * @returns {string} a STANDING value
 */
export function variableStanding(summary) {
  if (!summary?.inConflict) return STANDING.NO_CONFLICT
  if (isSettled(summary)) return STANDING.RESOLVED   // throws on an undeclared resolution
  return summary.resolution === RESOLUTION.PROPOSED ? STANDING.AWAITING_APPROVAL : STANDING.IN_CONFLICT
}

/**
 * @param {string} standing a STANDING value
 * @returns {{mark: string, word: string, tone: string, open: boolean}}
 * @throws {Error} on an undeclared standing
 */
export function standingWords(standing) {
  const w = STANDING_WORDS[standing]
  if (!w) throw new Error(`[VariableStanding] undeclared standing ${JSON.stringify(standing)} — add a row to STANDING_WORDS`)
  return w
}

/**
 * Every variable's standing, keyed by ref.
 * @param {Object<string, object>|null|undefined} variableSummary
 * @returns {Object<string, string>}
 */
export function standingsOf(variableSummary) {
  const out = {}
  for (const [ref, s] of Object.entries(variableSummary ?? {})) out[ref] = variableStanding(s)
  return out
}

/**
 * How many variables still have something to decide — the one count the
 * Matrix tab's badge and the Document tab's headline both show.
 * @param {Object<string, string>} standings  `standingsOf()` output
 * @returns {number}
 */
export function openVariableCount(standings) {
  return Object.values(standings ?? {}).filter(s => standingWords(s).open).length
}

/**
 * The variable count in words — the Document tab's headline and the
 * requirements panel's top line both say it this way, so the two numbers on
 * screen name what they count (PR #517 review — 原則 #33).
 * @param {number} n  `openVariableCount()` output
 * @returns {string}
 */
export function variablesToDecideWords(n) {
  if (n === 0) return 'no variable to decide'
  return n === 1 ? '1 variable to decide' : `${n} variables to decide`
}
