/**
 * TermCoach — which screen word is explained once, with a figure, the first time
 * it appears (#481 · ADR-188).
 *
 * A word like "Undecided ranges" or "Requirements panel" names something you have
 * not seen yet. The one-line `explain` (src/view/Glossary.js) and the ⓘ next to the
 * word can say it again at any time, but a first-time user needs to *see* it once:
 * a translucent range, a band with two handles, raise → decide → record. Games do
 * this — a new term gets one illustrated popup the first time it shows up.
 *
 * This module is the pure part:
 *
 *   - `COACH_BY_FLOOR_MODE` — the first appearance of each coached word is the
 *     moment its feature opens: the requirements panel opening in a mode. Every
 *     floor mode is declared (a coach or an explicit null), so a new mode cannot
 *     appear un-decided (PHILOSOPHY #31).
 *   - `COACH_FIGURE` — which figure stands for each coached word. The words
 *     themselves (label, one line) come from the glossary only (§1.1).
 *   - `parseSeen` / `serializeSeen` — the words already explained, kept as a
 *     display SETTING in localStorage (like `ee_tour` / `ee_home`).
 *   - `coachToShow` — who gets the COACH slot. The gesture hint and the term coach
 *     share one tier (ADR-113); the hint goes first and the word waits, so the slot
 *     holds 0..1 by construction, not by a close-the-other rule.
 *
 * No store, no DOM, no React (PHILOSOPHY #3).
 *
 * @see docs/adr/ADR-188-a-new-word-is-shown-once-with-a-figure.md
 * @module view/TermCoach
 */
import { glossary, TERM } from './Glossary.js'

/** localStorage key for the words already explained. */
export const SEEN_KEY = 'ee_terms_seen'

/** The floor modes (`uiStore.context.mode`, ADR-050 §4.3). */
export const FLOOR_MODE = Object.freeze({ NEGOTIATE: 'negotiate', AUTHOR: 'author', GHOST: 'ghost' })

/**
 * Floor mode → the word whose first appearance that mode is. Every mode has a row;
 * `null` would be a declared "no word to coach here".
 */
export const COACH_BY_FLOOR_MODE = Object.freeze({
  [FLOOR_MODE.NEGOTIATE]: TERM.REQUIREMENTS_PANEL,
  [FLOOR_MODE.AUTHOR]:    TERM.ADJUST_RANGES,
  [FLOOR_MODE.GHOST]:     TERM.UNDECIDED_RANGES,
})

/** Coached word → figure key (markup: components/Onboarding/TermFigures.js). */
export const COACH_FIGURE = Object.freeze({
  [TERM.REQUIREMENTS_PANEL]: 'raise-decide-record',
  [TERM.ADJUST_RANGES]:      'allowed-band',
  [TERM.UNDECIDED_RANGES]:   'undecided-range',
})

/**
 * The word whose feature is open right now, or null.
 *
 * @param {{active: boolean, mode: string|null}} floor  `uiStore.context`
 * @returns {string|null} a `TERM` value
 * @throws {Error} an open floor in an undeclared mode
 */
export function coachTermFor(floor) {
  if (!floor?.active || floor.mode == null) return null
  if (!(floor.mode in COACH_BY_FLOOR_MODE)) {
    throw new Error(`[TermCoach] undeclared floor mode "${floor.mode}" — add it to COACH_BY_FLOOR_MODE (a word or null)`)
  }
  return COACH_BY_FLOOR_MODE[floor.mode]
}

/**
 * The coach card's content: the glossary's words and the declared figure.
 *
 * @param {string} term
 * @returns {{term: string, label: string, explain: string, figure: string}}
 */
export function coachCard(term) {
  const row = glossary(term)
  const figure = COACH_FIGURE[term]
  if (!figure) throw new Error(`[TermCoach] "${term}" has no figure — add it to COACH_FIGURE`)
  return { term, label: row.label, explain: row.explain, figure }
}

/**
 * Read the stored set. Anything unreadable is an empty set — the cost is seeing an
 * explanation again, never losing one.
 *
 * @param {string|null} raw
 * @returns {Set<string>}
 */
export function parseSeen(raw) {
  if (!raw) return new Set()
  try {
    const list = JSON.parse(raw)
    return new Set(Array.isArray(list) ? list.filter(t => typeof t === 'string') : [])
  } catch {
    return new Set()
  }
}

/** @param {Set<string>} seen @returns {string} */
export function serializeSeen(seen) {
  return JSON.stringify([...seen].sort())
}

/**
 * Who holds the COACH slot now. The gesture hint goes first; a word waits for it.
 *
 * @param {{term: string|null, seen: Set<string>, gestureHintVisible: boolean}} s
 * @returns {null|{kind: 'gesture-hint'}|{kind: 'term', term: string}}
 */
export function coachToShow({ term, seen, gestureHintVisible }) {
  if (gestureHintVisible) return { kind: 'gesture-hint' }
  if (term && !seen.has(term)) return { kind: 'term', term }
  return null
}
